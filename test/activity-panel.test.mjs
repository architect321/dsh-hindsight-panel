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
  // 每次渲染重置 hook 游标，假 React 才能像真实 React 一样按序取回同一份 state。
  const Main = function () {
    hookIndex = 0
    return sandbox.__Main()
  }
  plugin.apply(ctx)
  return { Main, timers }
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

// 用例 4：未知 RPC 端点转成可操作提示，真实错误原样保留。
{
  const start = SOURCE.indexOf('function rpcErrorMessage(')
  const end = SOURCE.indexOf('\n    function relTime(', start)
  assert.ok(start > 0 && end > start, '未找到 rpcErrorMessage 函数')
  const fnSource = SOURCE.slice(start, end)
  const sandbox = { t: (key) => key }
  vm.runInNewContext(fnSource + '\nthis.rpcErrorMessage = rpcErrorMessage', sandbox)
  const hint = sandbox.rpcErrorMessage({ message: '未知的 RPC 端点: activityLog' }, sandbox.t)
  assert.equal(hint, 'rpcStaleHost')
  // 「not-found」这类真实错误不能被当成旧 host：保留原串便于诊断。
  const realNotFound = sandbox.rpcErrorMessage({ message: 'bank not-found' }, sandbox.t)
  assert.equal(realNotFound, 'bank not-found')
  const real = sandbox.rpcErrorMessage({ message: 'connection closed' }, sandbox.t)
  assert.equal(real, 'connection closed')
  // 四条错误路径都改用该辅助函数，避免某张卡片仍暴露原始错误串。
  assert.equal((SOURCE.match(/error: rpcErrorMessage\(error, t\)|message: t\('settingsSaveFailed'\) \+ rpcErrorMessage\(error, t\)/g) || []).length, 4)
  // 活动错误态只渲染 activity.error，不再拼任何前缀或原始端点串。
  assert.match(SOURCE, /h\('div', \{ className: 'hsp-error' \}, activity\.error\)/)
  assert.ok(SOURCE.indexOf('activityLoadFailed') < 0)
  console.log('ok 4 旧 host 错误转成可操作提示')
}

// 用例 5：记忆统计与最近活动在同一张卡片里，卡片不设总标题，活动时长紧跟活动名。
{
  const mergedBlock = SOURCE.slice(SOURCE.indexOf("t('stats')"), SOURCE.indexOf("t('creditUsage')"))
  assert.match(mergedBlock, /t\('recentActivity'\)/)
  // 合并块里只有一个 h(Card, null, 起始：统计与活动不再各占一张卡。
  assert.equal((mergedBlock.match(/h\(Card, null,/g) || []).length, 1)
  // 活动标题全文件只出现一次：若在别处再插一张独立活动卡，这里会变成 2。
  assert.equal((SOURCE.match(/t\('recentActivity'\)/g) || []).length, 1)
  // 删除合并卡总标题：不再有 statsAndActivity 键或渲染。
  assert.ok(SOURCE.indexOf('statsAndActivity') < 0)
  // 「记忆统计」与「最近活动」之间保留留白（marginTop 20）。
  assert.match(SOURCE, /marginTop: 20 \} \}, t\('recentActivity'\)/)
  // 消耗时长紧跟活动名：不再用 margin-left:auto 推到行尾，文字保持左对齐。
  const durationStart = SOURCE.indexOf('.hsp-activity-duration{')
  assert.ok(durationStart >= 0, '缺少 hsp-activity-duration 样式')
  const durationRule = SOURCE.slice(durationStart, SOURCE.indexOf('}', durationStart) + 1)
  assert.ok(durationRule.indexOf('margin-left:auto') < 0, '时长不应再被推到最右侧')
  assert.ok(durationRule.indexOf('text-align:right') < 0, '时长应保持左对齐')
  // 两个间距相等：都用同一个 flex gap（16px），时间戳不再用 min-width 撑大间距。
  const rowStart = SOURCE.indexOf('.hsp-activity{')
  assert.ok(rowStart >= 0, '缺少 hsp-activity 样式')
  const rowRule = SOURCE.slice(rowStart, SOURCE.indexOf('}', rowStart) + 1)
  assert.match(rowRule, /gap:16px/)
  const timeStart = SOURCE.indexOf('.hsp-activity-time{')
  assert.ok(timeStart >= 0, '缺少 hsp-activity-time 样式')
  const timeRule = SOURCE.slice(timeStart, SOURCE.indexOf('}', timeStart) + 1)
  assert.ok(timeRule.indexOf('min-width') < 0, '时间戳不应再用 min-width 撑大与活动名的间距')
  // 顺序：时间戳、活动名、时长、bank 标签，保证名称→时长之间没有别的元素。
  const rowBody = SOURCE.slice(SOURCE.indexOf('className: \'hsp-activity\''), SOURCE.indexOf('className: \'hsp-activity\'' ) + 900)
  const order = [rowBody.indexOf("'hsp-activity-time'"), rowBody.indexOf("'hsp-activity-event'"), rowBody.indexOf("'hsp-activity-duration'"), rowBody.indexOf("'hsp-chip'")]
  assert.ok(order[0] < order[1] && order[1] < order[2] && order[2] < order[3], '活动行顺序应为 时间戳 → 活动名 → 时长 → bank 标签')
  console.log('ok 5 合并卡片、无总标题、两间距相等且时长紧跟活动名')
}

console.log('全部通过')
