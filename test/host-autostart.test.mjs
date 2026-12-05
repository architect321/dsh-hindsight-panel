// 离线验证 host 侧「插件加载即自检拉起」：不碰真实守护进程、不发网络请求。
// 覆盖：配置归一化、已健康不拉起、冷启动轮询到就绪、启动失败 / 端口被占 / 远程模式、
// 超时、卸载中止，以及 apply 是否按开关挂上延时任务。
// 运行：node test/host-autostart.test.mjs
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { apply, autoStartOnLoad, normalizeAutoStart, runAutoStart } from '../lib/index.js'

// 用例 1：延时默认 3 秒，截到 0–60 秒；只有显式 false 才关闭。
{
  assert.deepEqual(normalizeAutoStart({}), { enabled: true, delayMs: 3000 })
  assert.deepEqual(normalizeAutoStart({ autoStart: false }), { enabled: false, delayMs: 3000 })
  assert.deepEqual(normalizeAutoStart({ autoStart: true, autoStartDelayMs: 0 }), { enabled: true, delayMs: 0 })
  assert.deepEqual(normalizeAutoStart({ autoStartDelayMs: '2500' }), { enabled: true, delayMs: 2500 })
  assert.deepEqual(normalizeAutoStart({ autoStartDelayMs: -5 }), { enabled: true, delayMs: 0 })
  assert.deepEqual(normalizeAutoStart({ autoStartDelayMs: 10 ** 9 }), { enabled: true, delayMs: 60000 })
  assert.deepEqual(normalizeAutoStart({ autoStartDelayMs: 3.9 }), { enabled: true, delayMs: 4 })
  assert.deepEqual(normalizeAutoStart({ autoStartDelayMs: 'abc' }), { enabled: true, delayMs: 3000 })
  assert.deepEqual(normalizeAutoStart({ autoStartDelayMs: '' }), { enabled: true, delayMs: 3000 })
  assert.deepEqual(normalizeAutoStart(null), { enabled: true, delayMs: 3000 })
  console.log('ok 1 配置归一化：默认 3 秒、0–60 秒裁剪、显式 false 关闭')
}

/** 假时钟：sleep 直接推进 now，用例不真等。 */
function fakeClock() {
  let value = 0
  return {
    now: () => value,
    sleep: async (ms) => { value += ms },
  }
}

/** 按顺序返回探针结果的假 probe，最后一项重复使用。 */
function sequenceProbe(values) {
  let index = 0
  const calls = []
  const probe = async () => {
    calls.push(index)
    const value = values[Math.min(index, values.length - 1)]
    index += 1
    return { reachable: value === true }
  }
  return { probe, calls }
}

// 用例 2：已经健康时只发一次探针，不发启动请求。
{
  const { probe } = sequenceProbe([true])
  let started = 0
  const result = await runAutoStart({
    mode: 'daemon',
    probe,
    selfCheck: async () => { started += 1; return { healthy: false } },
    ...fakeClock(),
  })
  assert.equal(result.status, 'healthy')
  assert.equal(started, 0)
  console.log('ok 2 已健康时不发起动')
}

// 用例 3：冷启动从不可用到就绪，按 pollMs 轮询直到探针成功。
{
  const { probe, calls } = sequenceProbe([false, false, true])
  const clock = fakeClock()
  const result = await runAutoStart({
    mode: 'daemon',
    probe,
    selfCheck: async () => ({ healthy: false, start: { started: true, starting: true } }),
    ...clock,
    waitMs: 60000,
    pollMs: 3000,
  })
  assert.equal(result.status, 'started')
  assert.equal(calls.length, 3)
  assert.equal(clock.now(), 6000)
  console.log('ok 3 不可用 → 拉起 → 轮询到就绪')
}

// 用例 4：启动器报错原样返回 failed；端口被孤儿进程占着返回 blocked。
{
  const failed = await runAutoStart({
    mode: 'daemon',
    probe: async () => ({ reachable: false }),
    selfCheck: async () => ({ healthy: false, error: '找不到 daemon-start.js', start: { error: '找不到 daemon-start.js' } }),
    ...fakeClock(),
  })
  assert.equal(failed.status, 'failed')
  assert.equal(failed.error, '找不到 daemon-start.js')

  const blocked = await runAutoStart({
    mode: 'daemon',
    probe: async () => ({ reachable: false }),
    selfCheck: async () => ({ healthy: false, error: '端口被占', start: { blocked: 'api-unhealthy' } }),
    ...fakeClock(),
  })
  assert.equal(blocked.status, 'blocked')
  assert.equal(blocked.error, '端口被占')
  console.log('ok 4 启动失败与端口被占分别归类')
}

// 用例 5：别的进程已在启动（会话启动抢先）时只跟随，不重复 spawn，就绪后返回 started。
{
  const { probe } = sequenceProbe([false, true])
  const result = await runAutoStart({
    mode: 'daemon',
    probe,
    selfCheck: async () => ({ healthy: false, starting: true, start: { started: false, starting: true, alreadyStarting: true } }),
    ...fakeClock(),
    pollMs: 1000,
  })
  assert.equal(result.status, 'started')
  console.log('ok 5 已在启动时只跟随等待')
}

// 用例 6：等待超过 waitMs 返回 timeout；卸载后停止轮询返回 cancelled。
{
  const timeout = await runAutoStart({
    mode: 'daemon',
    probe: async () => ({ reachable: false }),
    selfCheck: async () => ({ healthy: false, start: { started: true, starting: true } }),
    ...fakeClock(),
    waitMs: 10000,
    pollMs: 1000,
  })
  assert.equal(timeout.status, 'timeout')

  let ticks = 0
  const cancelled = await runAutoStart({
    mode: 'daemon',
    probe: async () => ({ reachable: false }),
    selfCheck: async () => ({ healthy: false, start: { started: true, starting: true } }),
    ...fakeClock(),
    waitMs: 60000,
    pollMs: 1000,
    stopped: () => { ticks += 1; return ticks > 1 },
  })
  assert.equal(cancelled.status, 'cancelled')
  console.log('ok 6 超时与卸载中止')
}

// 用例 7：远程 API 模式不碰本机进程；探针抛错按不可用继续走启动。
{
  let probed = 0
  const skipped = await runAutoStart({
    mode: 'cloud',
    probe: async () => { probed += 1; return { reachable: false } },
    selfCheck: async () => { throw new Error('should not run') },
    ...fakeClock(),
  })
  assert.deepEqual(skipped, { status: 'skipped', reason: 'mode' })
  assert.equal(probed, 0)

  let checked = 0
  const result = await runAutoStart({
    mode: 'daemon',
    probe: async () => { throw new Error('fetch failed') },
    selfCheck: async () => { checked += 1; return { healthy: false, start: {} } },
    ...fakeClock(),
    waitMs: 0,
  })
  assert.equal(checked, 1)
  assert.equal(result.status, 'timeout')
  console.log('ok 7 远程模式跳过，探针异常按不可用处理')
}

// 用例 8：apply 默认挂一个延时任务，autoStart:false 时不挂；disposer 清掉定时器。
{
  const effects = []
  const ctx = {
    inject() {},
    effect(fn, label) { effects.push({ fn, label }); return { dispose: fn } },
  }
  apply(ctx, { autoStart: false })
  assert.equal(effects.filter((item) => String(item.label).includes('auto start daemon')).length, 0)

  const withAuto = []
  const ctx2 = {
    inject() {},
    effect(fn, label) {
      const dispose = fn()
      withAuto.push({ label, dispose })
      return { dispose }
    },
  }
  apply(ctx2, { autoStartDelayMs: 60000 })
  const auto = withAuto.filter((item) => String(item.label).includes('auto start daemon'))
  assert.equal(auto.length, 1)
  assert.equal(typeof auto[0].dispose, 'function')
  auto[0].dispose()
  console.log('ok 8 apply 按开关注册延时任务，卸载时清理')
}

// 用例 9：配置缺失 / 被停用 / 远程 API 模式都不碰本机进程。
{
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hsp-autostart-'))
  try {
    const missing = await autoStartOnLoad({ configFile: path.join(dir, 'missing.json') })
    assert.deepEqual(missing, { status: 'skipped', reason: 'config' })

    const disabledFile = path.join(dir, 'disabled.json')
    await writeFile(disabledFile, JSON.stringify({ serverMode: 'daemon', disabled: true }), 'utf8')
    assert.deepEqual(await autoStartOnLoad({ configFile: disabledFile }), { status: 'skipped', reason: 'disabled' })

    const cloudFile = path.join(dir, 'cloud.json')
    await writeFile(cloudFile, JSON.stringify({ serverMode: 'cloud' }), 'utf8')
    assert.deepEqual(await autoStartOnLoad({ configFile: cloudFile }), { status: 'skipped', reason: 'mode' })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  console.log('ok 9 配置缺失 / 停用 / 远程模式跳过')
}

console.log('host-autostart: all ok')
