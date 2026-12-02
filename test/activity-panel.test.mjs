// 离线验证面板行为：用 vm + 假 React 驱动 Panel，确认新增 RPC 被正确调用。
// 不抓屏、不驱动界面；保存边界由 test/activity-log.test.mjs 的纯函数用例覆盖。
// 运行：node test/activity-panel.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

function loadPanel(rpcCall) {
  const timers = []
  const hooks = []
  let hookIndex = 0
  const react = {
    createElement(type, props, ...children) {
      return { type, props: props === null ? {} : props, children: children.flat() }
    },
    useState(init) {
      const i = hookIndex++
      if (!(i in hooks)) hooks[i] = typeof init === 'function' ? init() : init
      return [hooks[i], function (next) {
        hooks[i] = typeof next === 'function' ? next(hooks[i]) : next
      }]
    },
    useEffect(fn) { return fn() },
    useRef(value) {
      const i = hookIndex++
      if (!(i in hooks)) hooks[i] = { current: value }
      return hooks[i]
    },
    useCallback(fn) { return fn },
  }
  const sandbox = {
    console,
    setTimeout(fn, ms) { timers.push({ fn, ms }) },
    clearTimeout() {},
    setInterval() { return {} },
    clearInterval() {},
    document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    window: { __ModuleLoader__: { load(def) { sandbox.__def = def } } },
  }
  vm.runInNewContext(SOURCE, sandbox, { filename: 'client.js' })
  const plugin = sandbox.__def.factory(function (name) {
    if (name === 'react') return react
    throw new Error('unexpected require ' + name)
  })
  const ctx = {
    get(name) {
      if (name === 'connection') return { rpc: { call: (c, m, p) => rpcCall(c, m, p) } }
      return undefined
    },
    effect(fn) { return fn() },
    slots: {
      inject(name, register) { return register() },
      register(meta, component) { if (meta.name === 'main') sandbox.__Main = component; return function () {} },
    },
  }
  plugin.apply(ctx)
  return { Main: sandbox.__Main, timers }
}

async function tick() {
  await new Promise((r) => setImmediate(r))
  await new Promise((r) => setImmediate(r))
}

// 用例 1：面板挂载后调用 activityLog 与 panelSettings，且都走 /hindsight-panel 通道。
{
  const calls = []
  const { Main } = loadPanel(async function (channel, method) {
    calls.push({ channel, method })
    return { ok: true, value: {} }
  })
  const element = Main()
  element.type(element.props)
  await tick()
  assert.ok(calls.some((c) => c.channel === '/hindsight-panel' && c.method === 'activityLog'))
  assert.ok(calls.some((c) => c.channel === '/hindsight-panel' && c.method === 'panelSettings'))
  console.log('ok 1 面板挂载调用 activityLog 与 panelSettings')
}

// 用例 2：旧 host 没有新 RPC 时，两者各重试两次后停止，不无限排队。
{
  let activity = 0
  let settings = 0
  const { Main, timers } = loadPanel(async function (channel, method) {
    if (method === 'activityLog') { activity += 1; return { ok: false, error: { code: 'not-found', message: '未知的 RPC 端点: activityLog' } } }
    if (method === 'panelSettings') { settings += 1; return { ok: false, error: { code: 'not-found', message: '未知的 RPC 端点: panelSettings' } } }
    return { ok: true, value: {} }
  })
  const element = Main()
  element.type(element.props)
  await tick()
  assert.equal(activity, 1)
  assert.equal(settings, 1)
  const retryTimers = timers.filter((t) => t.ms === 1500)
  assert.equal(retryTimers.length, 2, '两个新 RPC 各排一次重试')
  for (const timer of retryTimers) timer.fn()
  await tick()
  assert.equal(activity, 2)
  assert.equal(settings, 2)
  console.log('ok 2 新 RPC 失败各重试两次')
}

// 用例 3：设置页签与越界提示走 i18n，没有硬编码文案。
{
  assert.match(SOURCE, /tabButton\('settings', t\('tabsSettings'\)\)/)
  assert.match(SOURCE, /message: t\('settingsInvalidRange'\)/)
  assert.match(SOURCE, /settingsInvalidRange: '请输入 1–30 之间的整数。'/)
  assert.match(SOURCE, /settingsInvalidRange: 'Enter a whole number between 1 and 30\.'/)
  console.log('ok 3 设置页签与越界提示走 i18n')
}

console.log('全部通过')
