// 离线验证页签范围：审视后只保留「概览 / 页面 / 记忆 / 整理 / 设置」，
// 移除用户无需观测的「文档」「存储」页签及其独占代码、文案、host RPC 与页面入口。
// 不抓屏、不驱动界面；运行：node test/tab-scope.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const HOST = readFileSync(new URL('../lib/index.js', import.meta.url), 'utf8')
const README = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
const CORDIS = readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8')
const PKG = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const ZH_META = JSON.parse(readFileSync(new URL('../locale/zh.json', import.meta.url), 'utf8'))
const EN_META = JSON.parse(readFileSync(new URL('../locale/en.json', import.meta.url), 'utf8'))

function readDict(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker)
  const end = source.indexOf(endMarker, start)
  assert.ok(start > 0 && end > start, '未找到词典范围：' + startMarker)
  const block = source.slice(start, end)
  const literal = block.slice(block.indexOf('{'), block.lastIndexOf('}') + 1)
  return vm.runInNewContext('(' + literal + ')')
}

const ZH = readDict(SOURCE, 'const ZH = {', 'const EN = {')
const EN = readDict(SOURCE, 'const EN = {', 'const TAXONOMY = [')

const REMOVED_KEYS = [
  'tabsDocuments', 'tabsStorage',
  'documentsIntro', 'documentsEmpty', 'docCreated', 'docChars', 'docUnits',
  'storageIntro', 'storageNotes', 'storageHint', 'logFiles', 'exists', 'missing', 'modified', 'scanTruncated',
  'storage.config', 'storage.config.note', 'storage.logs', 'storage.logs.note',
  'storage.panelLog', 'storage.panelLog.note', 'storage.database', 'storage.database.note',
  'storage.package', 'storage.package.note', 'storage.note.banks', 'storage.note.delete',
]

const SHARED_KEYS = [
  'tabsOverview', 'tabsPages', 'tabsMemories', 'tabsOperations', 'tabsSettings',
  'documents', 'storageSummary', 'database', 'size', 'filesCount', 'realPath', 'scopeNote',
  'copy', 'copied', 'copyFailed', 'shown', 'of', 'loadMore', 'pageEmptyHint',
  'operationsDocument', 'creditStorage',
]

function loadPanel(rpcCall) {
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
    setTimeout() { return 0 },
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
  const Main = function () {
    hookIndex = 0
    return sandbox.__Main()
  }
  plugin.apply(ctx)
  return { Main }
}

function findByClass(node, className) {
  if (node === null || node === undefined || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findByClass(child, className)
      if (found !== null) return found
    }
    return null
  }
  const classes = node.props === undefined ? [] : String(node.props.className || '').split(/\s+/)
  if (classes.indexOf(className) >= 0) return node
  for (const child of node.children || []) {
    const found = findByClass(child, className)
    if (found !== null) return found
  }
  return null
}

// 用例 1：真正渲染 Panel 后，标签栏只有保留的五个页签，且顺序固定。
{
  const { Main } = loadPanel(async function () { return { ok: true, value: {} } })
  const wrapper = Main()
  const tree = wrapper.type(wrapper.props)
  const tabs = findByClass(tree, 'hsp-tabs')
  assert.ok(tabs !== null, '未找到标签栏')
  const buttons = tabs.children.filter(function (child) {
    return child !== null && child !== undefined && child.type === 'button'
  })
  assert.deepEqual(buttons.map(function (button) { return button.props.key }), [
    'overview', 'pages', 'memories', 'operations', 'settings',
  ], '标签栏应只保留概览、页面、记忆、整理、设置')
  assert.deepEqual(buttons.map(function (button) { return button.children[0] }), [
    '概览', '页面', '记忆', '整理', '设置',
  ], '五个页签的中文名应与顺序一致')
  assert.equal(buttons[0].props['aria-selected'], true)
  assert.ok(buttons.every(function (button, index) {
    return index === 0 || button.props['aria-selected'] === false
  }), '初始只选中概览')
  console.log('ok 1 标签栏只保留概览、页面、记忆、整理、设置五个页签')
}

// 用例 2：文档与存储页签的组件、状态、加载器与入口都已删除。
{
  const gone = [
    'function DocumentsTab', 'function StorageTab',
    "tabButton('documents'", "tabButton('storage'",
    "setTab('documents'", "setTab('storage'",
    "tab === 'documents'", "tab === 'storage'",
    'loadDocuments', "call('documents'", 'documentsSeq', 'documentsBank', 'setDocuments',
    'tabsDocuments', 'tabsStorage', 'documentsIntro', 'docCreated', 'docChars', 'docUnits', 'documentsEmpty',
    'storageIntro', 'storageNotes', 'storageHint', 'logFiles', 'scanTruncated', 'hsp-badge-on',
    'storage.config', 'storage.logs', 'storage.panelLog', 'storage.database', 'storage.package', 'storage.note.',
  ]
  for (const needle of gone) {
    assert.equal(SOURCE.indexOf(needle), -1, '客户端仍残留已删除页签的引用：' + needle)
  }
  assert.equal((SOURCE.match(/tabButton\('/g) || []).length, 5, '标签栏应只注册五个页签')
  assert.equal((SOURCE.match(/setTab\('/g) || []).length, 1, 'setTab 只应有概览到整理的跳转')
  console.log('ok 2 文档与存储页签的组件、状态、加载器与入口已删除')
}

// 用例 3：中英文词典键一致；被删页签独占的键已移除，共享键（概览 KPI、存放位置、整理、记忆）仍在。
{
  const zhKeys = Object.keys(ZH).sort()
  const enKeys = Object.keys(EN).sort()
  assert.deepEqual(zhKeys, enKeys, '中英文词典的键集合应保持一一对应')
  for (const key of REMOVED_KEYS) {
    assert.equal(key in ZH, false, '中文词典仍残留页签独占键：' + key)
    assert.equal(key in EN, false, '英文词典仍残留页签独占键：' + key)
  }
  for (const key of SHARED_KEYS) {
    assert.equal(typeof ZH[key], 'string', '中文词典缺少共享键：' + key)
    assert.equal(typeof EN[key], 'string', '英文词典缺少共享键：' + key)
  }
  // 所有字面量 t('key') 都必须能在词典中解析，避免删键后界面露出原始键名。
  const literalKeys = new Set([...SOURCE.matchAll(/\bt\('([A-Za-z0-9_]+)'\)/g)].map(function (match) { return match[1] }))
  assert.ok(literalKeys.size > 40, '未找到足够的 t() 调用')
  for (const key of literalKeys) {
    assert.equal(typeof ZH[key], 'string', 't() 引用了词典中不存在的键：' + key)
  }
  // 页面空态与存放位置不再指向已删除的存储页。
  assert.doesNotMatch(ZH.pageEmptyHint, /存储|Storage/i)
  assert.doesNotMatch(EN.pageEmptyHint, /Storage tab/i)
  assert.match(ZH.pageEmptyHint, /自检并拉起/)
  console.log('ok 3 中英文词典同步，页签独占键已移除，共享键与 t() 键完整')
}

// 用例 4：概览的文档 KPI 与数据库存放位置卡仍在；存放位置提示不再指向存储页。
{
  const startAt = SOURCE.indexOf('function OverviewTab(')
  const endAt = SOURCE.indexOf('function PagesTab(', startAt)
  assert.ok(startAt > 0 && endAt > startAt, '未找到 OverviewTab 组件')
  const overviewSource = SOURCE.slice(startAt, endAt)
  assert.match(overviewSource, /\[t\('documents'\), value === null \? '—' : String\(value\.totalDocuments\)\]/,
    '概览应保留文档总数 KPI')
  assert.ok(overviewSource.indexOf("t('storageSummary')") > 0, '概览应保留「存放位置」卡')
  assert.ok(overviewSource.indexOf("t('database')") > 0, '存放位置卡应显示记忆数据库路径')
  assert.ok(overviewSource.indexOf('dbEntry.path') > 0, '存放位置卡应渲染 dbEntry.path')
  assert.ok(overviewSource.indexOf("t('realPath')") > 0, '存放位置卡应保留实际位置字段')
  assert.ok(overviewSource.indexOf("t('filesCount')") > 0, '存放位置卡应保留文件数字段')
  assert.equal(overviewSource.indexOf('storageHint'), -1, '概览不应再渲染指向存储页的提示')
  assert.equal(overviewSource.indexOf('logFiles'), -1, '概览不应再渲染存储页的日志文件清单')

  // 运行时断言：overview.storage 带真实 database 条目时仍渲染路径、实际位置与大小；
  // 条目缺失时退回空态，避免存放位置卡只剩源码字样、渲染分支被改坏却无人发现。
  const h = function (type, props) {
    return {
      type,
      props: props === null || props === undefined ? {} : props,
      children: Array.prototype.slice.call(arguments, 2).flat(Infinity),
    }
  }
  const bytesCalls = []
  const overviewBox = {
    h,
    Card: function (props) { return { type: 'Card', props, children: props.children } },
    Field: function (props) { return { type: 'Field', props, children: props.children } },
    fmtTime: function () { return '2026-12-22 02:00' },
    fmtBytes: function (bytes) { bytesCalls.push(bytes); return 'BYTES(' + String(bytes) + ')' },
    fmtDuration: function () { return '—' },
  }
  vm.runInNewContext(overviewSource + '\nthis.OverviewTab = OverviewTab', overviewBox)
  const baseProps = {
    t: function (key) { return key },
    data: {
      config: {
        serverMode: 'daemon', apiUrl: 'http://127.0.0.1:9077', path: '~/.hindsight/coding-agent.json',
        bankId: '', bankIdTemplate: 'coding-agent::', disabled: false, exists: true,
      },
      health: { status: 'healthy', database: 'connected' },
      storage: {
        entries: [{
          key: 'database', path: '/data/db-path', realPath: '/real/db-path',
          exists: true, bytes: 12345, files: 7, truncated: false,
        }],
      },
      banks: [{ id: 'coding-agent::plugin' }], banksError: '', generatedAt: '2026-12-22T02:00:00Z', healthError: '',
    },
    bank: 'coding-agent::plugin',
    stats: { status: 'idle', value: null, error: '' },
    credit: { status: 'idle', value: null, error: '' },
    usage: { status: 'idle', value: null, error: '' },
    activity: { status: 'idle', value: null, error: '' },
    onRecover: function () {},
    onOpenOperations: function () {},
  }
  const textOf = function (node) {
    if (node === null || node === undefined) return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(textOf).join(' ')
    if (typeof node === 'object') return (node.children || []).map(textOf).join(' ')
    return ''
  }
  const renderedText = textOf(overviewBox.OverviewTab(baseProps))
  assert.ok(renderedText.indexOf('/data/db-path') >= 0, '概览存放位置卡应渲染数据库路径')
  assert.ok(renderedText.indexOf('/real/db-path') >= 0, '概览存放位置卡应渲染数据库实际位置')
  assert.ok(renderedText.indexOf('BYTES(12345)') >= 0, '概览存放位置卡应渲染数据库大小')
  assert.ok(renderedText.indexOf('7 filesCount') >= 0, '概览存放位置卡应渲染文件数')
  assert.ok(bytesCalls.indexOf(12345) >= 0, '存放位置卡应把 dbEntry.bytes 交给 fmtBytes')
  const emptyText = textOf(overviewBox.OverviewTab(Object.assign({}, baseProps, {
    data: Object.assign({}, baseProps.data, { storage: { entries: [] } }),
  })))
  assert.ok(emptyText.indexOf('empty') >= 0, '数据库条目缺失时存放位置卡应显示空态')
  console.log('ok 4 概览保留文档 KPI 与数据库存放位置卡，不再指向存储页')
}

// 用例 5：host 侧删除 documents RPC 与 collectDocuments；collectStorage 只保留数据库位置；
// 概览、页面、记忆、整理所需 RPC 与数据来源仍在。
{
  assert.equal(HOST.indexOf('collectDocuments'), -1, 'host 不应再保留 collectDocuments')
  assert.equal(HOST.indexOf("['documents'"), -1, 'host 不应再注册 documents RPC')
  assert.equal(HOST.indexOf('listDir'), -1, 'host 不应再保留只服务存储页的 listDir')
  for (const kept of [
    "['overview'", "['probe'", "['selfCheck'", "['stats'", "['creditUsage'", "['bankUsage'",
    "['activityLog'", "['panelSettings'", "['savePanelSettings'", "['operations'", "['operationAction'",
    "['pages'", "['summarize'", "['memories'",
  ]) {
    assert.ok(HOST.indexOf(kept) >= 0, 'host 缺少仍被使用的 RPC：' + kept)
  }
  const storageStart = HOST.indexOf('async function collectStorage(')
  assert.ok(storageStart > 0, '未找到 collectStorage')
  const storageEnd = HOST.indexOf('async function collectOverview(', storageStart)
  assert.ok(storageEnd > storageStart, '未找到 collectStorage 结束边界')
  const storageSource = HOST.slice(storageStart, storageEnd)
  assert.ok(storageSource.indexOf("key: 'database'") > 0, '存放位置仍应采集数据库条目')
  assert.ok(storageSource.indexOf('realPath') > 0, '应保留实际位置字段')
  assert.ok(storageSource.indexOf('bytes') > 0, '应保留大小字段')
  for (const gone of ["key: 'config'", "key: 'logs'", "key: 'panelOperationsLog'", "key: 'package'", 'noteKeys', 'labelKey', 'logFiles']) {
    assert.equal(storageSource.indexOf(gone), -1, 'collectStorage 仍残留存储页字段：' + gone)
  }
  assert.ok(HOST.indexOf('overview.storage = await collectStorage(raw)') > 0, '概览仍应采集数据库存放位置')
  assert.ok(HOST.indexOf('totalDocuments: Number(stats.total_documents) || 0') > 0, '文档 KPI 数据来源应保留')
  assert.ok(HOST.indexOf('collectMemories') > 0 && HOST.indexOf('collectPages') > 0 && HOST.indexOf('collectOperations') > 0,
    '记忆、页面、整理的采集函数应保留')
  console.log('ok 5 host 删除 documents RPC，collectStorage 只保留数据库位置，保留页签所需 RPC 完整')
}

// 用例 6：README、locale 元数据、cordis 注释与测试清单同步。
{
  assert.equal(README.indexOf('**文档**：'), -1, 'README 不应再把文档列为页签')
  assert.equal(README.indexOf('**存储**：'), -1, 'README 不应再把存储列为页签')
  assert.equal(README.indexOf('`/documents`'), -1, 'README 数据来源不应再列 /documents')
  assert.equal(README.indexOf('on the Storage tab'), -1, 'README 英文不应再指向 Storage tab')
  assert.equal(README.indexOf('也会出现在「存储」页'), -1, 'README 不应再指向存储页')
  assert.equal(README.indexOf('与存储页等'), -1, 'README 不应再描述存储页字段')
  assert.ok(README.indexOf('已移除「文档」与「存储」页签') > 0, 'README 应记录移除决定与替代')
  assert.ok(README.indexOf('test/tab-scope.test.mjs') > 0, 'README 测试清单应包含新用例')
  assert.ok(README.indexOf('Since 0.13.0 the Documents and Storage tabs are removed') > 0, '英文 README 应同步移除说明')

  assert.ok(ZH_META.meta.title.indexOf('Hindsight 记忆洞察') >= 0)
  assert.ok(EN_META.meta.title.indexOf('Hindsight memory insights') >= 0)
  for (const leftover of ['会话文档', '配置、日志与数据库在磁盘上的位置']) {
    assert.equal(ZH_META.meta.description.indexOf(leftover), -1, '中文 meta 仍残留：' + leftover)
  }
  for (const leftover of ['session documents', 'on-disk locations of the config, logs and database']) {
    assert.equal(EN_META.meta.description.indexOf(leftover), -1, '英文 meta 仍残留：' + leftover)
  }
  assert.ok(ZH_META.meta.description.indexOf('记忆数据库在磁盘上的位置与大小') > 0)

  const firstLine = CORDIS.split(/\r?\n/)[0]
  assert.ok(firstLine.indexOf('文档') === -1, 'cordis 注释不应再宣称观测文档')
  assert.ok(firstLine.indexOf('记忆与页面') > 0, 'cordis 注释应改为记忆与页面')
  assert.equal(CORDIS.indexOf('storage.config'), -1)

  assert.ok(PKG.scripts.test.indexOf('node test/tab-scope.test.mjs') > 0, 'package.json 应接入新测试')
  for (const file of ['status-dot', 'credit-usage', 'credit-retry', 'bank-usage', 'activity-log', 'activity-panel',
    'credit-bank-order', 'host-autostart', 'speed-tips', 'layout-polish', 'tab-scope']) {
    assert.ok(PKG.scripts.test.indexOf('node test/' + file + '.test.mjs') >= 0, 'package.json 缺少测试：' + file)
  }
  console.log('ok 6 README、locale 元数据、cordis 注释与测试清单已同步')
}

console.log('全部通过')
