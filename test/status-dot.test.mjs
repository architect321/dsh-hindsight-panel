// 离线验证侧栏状态标点：无浏览器、无额外依赖，用 vm + 假 React 渲染图标组件。
// 覆盖：绿/红/灰三态、首次探测前不误报红、悬停文案、轮询定时器随最后一个订阅者启停。
// 运行：node test/status-dot.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

function makeReact() {
  const effectCalls = []
  const disposers = []
  const react = {
    createElement(type, props, ...children) {
      return { type, props: props === null ? {} : props, children: children.flat() }
    },
    useState(init) {
      const value = typeof init === 'function' ? init() : init
      return [value, function () {}]
    },
    useEffect(fn) {
      effectCalls.push(fn)
      const dispose = fn()
      disposers.push(dispose)
      return dispose
    },
    useRef(value) {
      return { current: value }
    },
    useCallback(fn) {
      return fn
    },
  }
  return { react, effectCalls, disposers }
}

/** 每次调用都新建一份模块作用域，避免 health 状态在用例之间串味。 */
function loadClient(rpcCall) {
  const registered = []
  const timers = []
  let loaded = null
  const documentStub = {
    visibilityState: 'visible',
    listeners: new Set(),
    addEventListener(name, fn) { this.listeners.add(fn) },
    removeEventListener(name, fn) { this.listeners.delete(fn) },
  }
  const sandbox = {
    console,
    document: documentStub,
    setTimeout,
    clearTimeout,
    setInterval(fn, ms) {
      const timer = { fn, ms, cleared: false }
      timers.push(timer)
      return timer
    },
    clearInterval(timer) {
      if (timer !== null && typeof timer === 'object') timer.cleared = true
    },
    window: {
      __ModuleLoader__: {
        load(definition) { loaded = definition },
      },
    },
  }
  vm.runInNewContext(SOURCE, sandbox, { filename: 'client.js' })
  assert.equal(loaded.id, 'dsh-hindsight-panel')

  const { react, disposers } = makeReact()
  const plugin = loaded.factory(function (name) {
    if (name === 'react') return react
    throw new Error('unexpected require ' + name)
  })

  const ctx = {
    get(name) {
      if (name === 'connection') {
        return { rpc: { call: (channel, method, payload) => rpcCall(channel, method, payload) } }
      }
      return undefined
    },
    effect(fn) {
      const dispose = fn()
      return dispose
    },
    slots: {
      inject(name, register) { return register() },
      register(meta, component) {
        registered.push({ meta, component })
        return function () {}
      },
    },
  }
  plugin.apply(ctx)
  return { registered, timers, documentStub, plugin, disposers }
}

async function tick() {
  await new Promise(function (resolve) { setImmediate(resolve) })
  await new Promise(function (resolve) { setImmediate(resolve) })
}

function iconOf(registered) {
  const row = registered.find((entry) => entry.meta.name === 'sidebar.panellist')
  assert.ok(row, 'sidebar.panellist 未注册')
  assert.equal(row.meta.id, 'hindsight-memory')
  return row.component
}

function dotOf(element) {
  assert.equal(element.type, 'span')
  assert.equal(element.children.length, 2, '图标应含 svg 与状态标点两个子元素')
  assert.equal(element.children[0].type, 'svg')
  const dot = element.children[1]
  assert.equal(dot.type, 'span')
  assert.ok(String(dot.props.className).indexOf('hsp-panel-status') >= 0)
  return dot
}

// 用例 1：健康 -> 绿点 + 延迟文案 + 30s 轮询
{
  const { registered, timers } = loadClient(async function (channel, method) {
    assert.equal(channel, '/hindsight-panel')
    assert.equal(method, 'probe')
    return { ok: true, value: { reachable: true, status: 'healthy', database: 'connected', latencyMs: 7 } }
  })
  const icon = iconOf(registered)
  const element = icon({ size: 18, active: false })
  const dot = dotOf(element)
  assert.equal(element.props.style.width, 18)
  assert.equal(element.props.style.height, 18)
  // 第一次渲染时探测还没回来：灰点，不误报红。
  assert.match(dot.props.style.background, /label-tertiary/)
  assert.match(dot.props.title, /记忆库状态未知/)
  // 悬停目标是图标本身（直径 7 px 的标点不接指针事件，title 放在标点上不会弹出）。
  assert.equal(element.props.title, dot.props.title)
  assert.equal(timers.length, 1)
  assert.equal(timers[0].ms, 30000)
  await tick()
  const after = dotOf(icon({ size: 18, active: false }))
  assert.match(after.props.style.background, /state-success-primary/)
  assert.match(after.props.title, /记忆库正常/)
  assert.match(after.props.title, /7 ms/)
  console.log('ok 1 健康 -> 绿点, 轮询 30s')
}

// 用例 2：守护进程不可达 -> 红点，标题带原因
{
  const { registered } = loadClient(async function () {
    return { ok: true, value: { reachable: false, status: '', database: '', error: 'fetch failed · ECONNREFUSED 127.0.0.1:9077' } }
  })
  const icon = iconOf(registered)
  dotOf(icon({ size: 16, active: true }))
  await tick()
  const dot = dotOf(icon({ size: 16, active: true }))
  assert.match(dot.props.style.background, /state-error-primary/)
  assert.match(dot.props.title, /记忆库不可用/)
  assert.match(dot.props.title, /ECONNREFUSED/)
  assert.equal(icon({ size: 16, active: true }).props.title, dot.props.title)
  console.log('ok 2 不可达 -> 红点')
}

// 用例 3：数据库断开 -> 红点
{
  const { registered } = loadClient(async function () {
    return { ok: true, value: { reachable: true, status: 'healthy', database: 'disconnected', latencyMs: 3 } }
  })
  const icon = iconOf(registered)
  dotOf(icon({ size: 18, active: false }))
  await tick()
  const dot = dotOf(icon({ size: 18, active: false }))
  assert.match(dot.props.style.background, /state-error-primary/)
  console.log('ok 3 数据库断开 -> 红点')
}

// 用例 4：旧 host 半没有 probe -> 灰点（未知，不误报红）
{
  const { registered } = loadClient(async function () {
    return { ok: false, error: { code: 'not-found', message: '未知的 RPC 端点: probe' } }
  })
  const icon = iconOf(registered)
  dotOf(icon({ size: 18, active: false }))
  await tick()
  const dot = dotOf(icon({ size: 18, active: false }))
  assert.match(dot.props.style.background, /label-tertiary/)
  assert.match(dot.props.title, /记忆库状态未知/)
  console.log('ok 4 旧 host 半 -> 灰点')
}

// 用例 5：图标尺寸不变，且 RPC 抛错时变红
{
  const { registered } = loadClient(async function () {
    throw new Error('connection closed')
  })
  const icon = iconOf(registered)
  const element = icon({ size: 18, active: false })
  dotOf(element)
  await tick()
  const dot = dotOf(icon({ size: 18, active: false }))
  assert.match(dot.props.style.background, /state-error-primary/)
  assert.match(dot.props.title, /connection closed/)
  console.log('ok 5 RPC 抛错 -> 红点')
}

// 用例 6：最后一个订阅者卸载后停止轮询与可见性监听
{
  const { registered, timers, documentStub, disposers } = loadClient(async function () {
    return { ok: true, value: { reachable: true, status: 'healthy', database: 'connected', latencyMs: 1 } }
  })
  const icon = iconOf(registered)
  const element = icon({ size: 18, active: false })
  dotOf(element)
  assert.equal(timers.length, 1)
  assert.equal(timers[0].ms, 30000)
  assert.equal(timers[0].cleared, false)
  assert.equal(documentStub.listeners.size, 1)
  // 假 React 的 useEffect 同步执行并返回清理函数：模拟卸载。
  for (const dispose of disposers) {
    if (typeof dispose === 'function') dispose()
  }
  assert.equal(timers[0].cleared, true)
  assert.equal(documentStub.listeners.size, 0)
  console.log('ok 6 卸载后停止轮询与可见性监听')
}

// 用例 7：侧栏入口与整页标题改为「Hindsight 记忆洞察」，概览不再重复列固定页面
{
  const { registered } = loadClient(async function () {
    return { ok: true, value: { reachable: true, status: 'healthy', database: 'connected', latencyMs: 1 } }
  })
  const row = registered.find(function (entry) { return entry.meta.name === 'sidebar.panellist' })
  assert.ok(row, 'sidebar.panellist 未注册')
  assert.equal(row.meta.label, 'Hindsight 记忆洞察')
  assert.ok(SOURCE.indexOf("title: 'Hindsight 记忆洞察'") >= 0, 'client 半的中文标题未改名')
  // 概览页的「五张固定页面」卡片已删除：标题键、跳转键与交给概览页的页面状态都不应留下。
  for (const gone of ["t('overviewPages')", "overviewPages:", 'onOpenPages', 'taxonomyReady']) {
    assert.equal(SOURCE.indexOf(gone), -1, '概览页仍在引用 ' + gone)
  }
  const zh = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
  const en = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))
  assert.equal(zh.meta.title, 'Hindsight 记忆洞察')
  assert.match(zh.meta.description, /「Hindsight 记忆洞察」/)
  assert.equal(en.meta.title, 'Hindsight memory insights')
  console.log('ok 7 插件改名为「Hindsight 记忆洞察」，概览页不再列固定页面')
}

console.log('全部通过')
