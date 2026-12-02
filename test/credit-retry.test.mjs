// 离线验证引用率卡片的「旧 host 半」自愈：首次 creditUsage 报未注册时自动重试，
// 不需要用户手动刷新整页。用 vm + 假 React 驱动 Panel 的 loader，无浏览器、无网络。
// 运行：node test/credit-retry.test.mjs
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
  return { Main: sandbox.__Main, timers, hooks }
}

async function tick() {
  await new Promise((r) => setImmediate(r))
  await new Promise((r) => setImmediate(r))
}

// 用例 1：前两次 creditUsage 报「未知的 RPC 端点」（旧 host 半），第三次成功 -> 卡片拿到数据。
{
  let attempts = 0
  const { Main, timers } = loadPanel(async function (channel, method) {
    assert.equal(channel, '/hindsight-panel')
    if (method !== 'creditUsage') return { ok: true, value: {} }
    attempts += 1
    if (attempts < 3) return { ok: false, error: { code: 'not-found', message: '未知的 RPC 端点: creditUsage' } }
    return { ok: true, value: { source: 'usage.jsonl', all: { bank: '(all)', retrievalTurns: 4, creditedTurns: 2, creditRate: 0.5 }, banks: [] } }
  })
  const element = Main()
  element.type(element.props)
  await tick()
  assert.equal(attempts, 1)
  assert.equal(timers.length, 1)
  assert.equal(timers[0].ms, 1500)
  timers[0].fn()
  await tick()
  assert.equal(attempts, 2)
  timers[1].fn()
  await tick()
  assert.equal(attempts, 3)
  console.log('ok 1 旧 host 半重试两次后自愈')
}

// 用例 2：始终失败 -> 第三次后停止重试，错误只上报一次，不无限排队。
{
  let attempts = 0
  const { Main, timers } = loadPanel(async function (channel, method) {
    if (method !== 'creditUsage') return { ok: true, value: {} }
    attempts += 1
    return { ok: false, error: { code: 'not-found', message: '未知的 RPC 端点: creditUsage' } }
  })
  const element = Main()
  element.type(element.props)
  await tick()
  assert.equal(attempts, 1)
  assert.equal(timers.length, 1)
  timers[0].fn()
  await tick()
  assert.equal(attempts, 2)
  assert.equal(timers.length, 2)
  timers[1].fn()
  await tick()
  assert.equal(attempts, 3)
  assert.equal(timers.length, 2, '第三次失败后不应再排队')
  console.log('ok 2 持续失败时最多重试两次')
}

console.log('全部通过')
