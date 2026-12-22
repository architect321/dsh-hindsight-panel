// 离线验证页签范围：审视后只保留「概览 / 记忆 / 整理」。
// 「文档」「存储」（0.13.0）与「页面」「设置」（0.15.0）已移除：
// 页面不再展示/生成中文摘要，设置页唯一控件迁到概览「最近活动」卡头（保留 RPC 与配置）。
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
const EN = readDict(SOURCE, 'const EN = {', 'const TASK_LABEL_KEYS = {')

const REMOVED_KEYS = [
  'tabsDocuments', 'tabsStorage', 'tabsPages', 'tabsSettings',
  'documentsIntro', 'documentsEmpty', 'docCreated', 'docChars', 'docUnits',
  'storageIntro', 'storageNotes', 'storageHint', 'logFiles', 'exists', 'missing', 'modified', 'scanTruncated',
  'storage.config', 'storage.config.note', 'storage.logs', 'storage.logs.note',
  'storage.panelLog', 'storage.panelLog.note', 'storage.database', 'storage.database.note',
  'storage.package', 'storage.package.note', 'storage.note.banks', 'storage.note.delete',
  'pagesTitle', 'pagesIntro', 'pageSource', 'pageUpdated', 'pageEmpty', 'customPages', 'customPagesIntro',
  'summaryTitle', 'summaryLoading', 'summaryFailed', 'summaryRetry', 'summaryEmpty', 'summaryUnsupported',
  'summaryModel', 'pagePurposeComponent', 'pagePurposeConcept', 'pagePurposeConvention',
  'pagePurposeDecision', 'pagePurposeInitiative', 'pagePurposeCustom', 'pageUnsupported',
  'pageEmptyHint', 'pageRefreshFailed', 'rawMarkdown', 'pagesGenerated', 'pagesMissing',
  'pageComponent', 'pageConcept', 'pageConvention', 'pageDecision', 'pageInitiative',
  'settingsTitle', 'settingsIntro',
]

const SHARED_KEYS = [
  'tabsOverview', 'tabsMemories', 'tabsOperations',
  'documents', 'storageSummary', 'database', 'size', 'filesCount', 'realPath', 'scopeNote',
  'copy', 'copied', 'copyFailed', 'shown', 'of', 'loadMore',
  'settingActivityLimit', 'settingActivityLimitHint', 'settingsSave', 'settingsSaving',
  'settingsSaved', 'settingsSaveFailed', 'settingsLoadFailed', 'settingsInvalidRange',
  'recentActivity', 'activityCount', 'operationsDocument', 'creditStorage',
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

function textOf(node) {
  if (node === null || node === undefined) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (typeof node === 'object') return (node.children || []).map(textOf).join(' ')
  return ''
}

// 用例 1：真正渲染 Panel 后，标签栏只剩保留的三个页签，且顺序固定。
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
    'overview', 'memories', 'operations',
  ], '标签栏应只保留概览、记忆、整理')
  assert.deepEqual(buttons.map(function (button) { return button.children[0] }), [
    '概览', '记忆', '整理',
  ], '三个页签的中文名应与顺序一致')
  assert.equal(buttons[0].props['aria-selected'], true)
  assert.ok(buttons.every(function (button, index) {
    return index === 0 || button.props['aria-selected'] === false
  }), '初始只选中概览')
  console.log('ok 1 标签栏只保留概览、记忆、整理三个页签')
}

// 用例 2：四个已删除页签的组件、状态、加载器、入口与页面专属样式都已移除；
// 设置次数控件已迁入概览，页签仍保留但不再是独立页签。
{
  const gone = [
    'function PagesTab', 'function SettingsTab', 'function DocumentsTab', 'function StorageTab',
    "tabButton('pages'", "tabButton('settings'", "tabButton('documents'", "tabButton('storage'",
    "setTab('pages'", "setTab('settings'", "tab === 'pages'", "tab === 'settings'",
    'function MissingPageCard', 'function PageCard', 'function summaryKeyOf', 'function purposeKeyForEntry',
    'const TAXONOMY', 'loadPages', "call('pages'", "call('summarize'", 'requestSummary',
    'summaryRequests', 'loadDocuments', "call('documents'", 'setDocuments',
    'tabsDocuments', 'tabsStorage', 'tabsPages', 'tabsSettings',
    'pageEmptyHint', 'pagesGenerated', 'pagesMissing', 'summaryEmpty', 'summaryRetry', 'summaryModel',
    'hsp-pagecard', 'hsp-summary', 'hsp-toggle', 'hsp-badge-on',
    'storage.config', 'storage.logs', 'storage.panelLog', 'storage.database', 'storage.package', 'storage.note.',
  ]
  for (const needle of gone) {
    assert.equal(SOURCE.indexOf(needle), -1, '客户端仍残留已删除页签的引用：' + needle)
  }
  assert.equal((SOURCE.match(/tabButton\('/g) || []).length, 3, '标签栏应只注册三个页签')
  assert.equal((SOURCE.match(/setTab\('/g) || []).length, 1, 'setTab 只应有概览到整理的跳转')
  // 设置控件仍在，但位于概览的活动卡内，不再有独立页签或独立卡片。
  const overviewStart = SOURCE.indexOf('function OverviewTab(')
  const overviewEnd = SOURCE.indexOf('function MemoriesTab(', overviewStart)
  assert.ok(overviewStart > 0 && overviewEnd > overviewStart, '未找到 OverviewTab 组件')
  const overviewSource = SOURCE.slice(overviewStart, overviewEnd)
  const activityAt = overviewSource.indexOf("className: 'hsp-activity-section'")
  const settingAt = overviewSource.indexOf("className: 'hsp-setting-row'")
  const introAt = overviewSource.indexOf("t('recentActivityIntro')")
  assert.ok(activityAt > 0 && settingAt > activityAt && introAt > settingAt, '显示次数控件应位于概览最近活动卡头')
  assert.match(overviewSource, /h\('input', \{\s+className: 'hsp-number',[\s\S]*?'aria-label': t\('settingActivityLimit'\)[\s\S]*?onChange: function \(event\) \{ onSettingsDraft\(event\.target\.value\) \}/)
  assert.match(overviewSource, /h\('button', \{[\s\S]*?onClick: onSettingsSave,[\s\S]*?settings\.saving === true \? t\('settingsSaving'\) : t\('settingsSave'\)/)
  assert.match(SOURCE, /settings: settingsState, settingsDraft: settingsDraft,\s+onSettingsDraft: setSettingsDraft, onSettingsSave: saveSettings,/)
  assert.match(SOURCE, /const saveSettings = React\.useCallback[\s\S]*?call\('savePanelSettings', \{ activityLogLimit: Math\.trunc\(parsed\) \}\)[\s\S]*?loadActivity\(\)/)
  console.log('ok 2 四个已删除页签的组件、状态、加载器与入口已移除，显示次数控件在概览活动卡头')
}

// 用例 3：中英文词典键一致；已删页签的独占键已移除，共享键（概览 KPI、存放位置、整理、记忆、设置控件）仍在。
{
  const zhKeys = Object.keys(ZH).sort()
  const enKeys = Object.keys(EN).sort()
  assert.deepEqual(zhKeys, enKeys, '中英文词典的键集合应保持一一对应')
  for (const key of REMOVED_KEYS) {
    assert.equal(key in ZH, false, '中文词典仍残留已删页签的键：' + key)
    assert.equal(key in EN, false, '英文词典仍残留已删页签的键：' + key)
  }
  for (const key of SHARED_KEYS) {
    assert.equal(typeof ZH[key], 'string', '中文词典缺少共享键：' + key)
    assert.equal(typeof EN[key], 'string', '英文词典缺少共享键：' + key)
  }
  assert.equal(ZH.tabsOverview, '概览')
  assert.equal(ZH.tabsMemories, '记忆')
  assert.equal(ZH.tabsOperations, '整理')
  // 所有字面量 t('key') 都必须能在词典中解析，避免删键后界面露出原始键名。
  const literalKeys = new Set([...SOURCE.matchAll(/\bt\('([A-Za-z0-9_]+)'\)/g)].map(function (match) { return match[1] }))
  assert.ok(literalKeys.size > 40, '未找到足够的 t() 调用')
  for (const key of literalKeys) {
    assert.equal(typeof ZH[key], 'string', 't() 引用了词典中不存在的键：' + key)
  }
  // 概览的显示次数文案与旧设置页解耦；旧页面/存储页文案不再指向已删除的页面。
  assert.doesNotMatch(ZH.settingActivityLimit, /概览|设置页/)
  assert.doesNotMatch(EN.settingActivityLimit, /Overview|Settings/i)
  assert.match(ZH.settingActivityLimitHint, /1–30/)
  assert.match(EN.settingActivityLimitHint, /1–30/)
  console.log('ok 3 中英文词典同步，已删页签独占键已移除，共享键与 t() 键完整')
}

// 用例 4：删除页面没有误伤概览：文档 KPI 与数据库存放位置卡仍在；
// OverviewTab 真实渲染时，最近活动卡头的显示次数控件可编辑、可保存。
{
  const startAt = SOURCE.indexOf('function OverviewTab(')
  const endAt = SOURCE.indexOf('function MemoriesTab(', startAt)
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
  assert.equal((SOURCE.match(/t\('recentActivity'\)/g) || []).length, 1, '最近活动标题只出现一次')
  assert.equal((SOURCE.match(/t\('settingActivityLimit'\)/g) || []).length, 2, '最近活动显示次数标签与 aria-label 各出现一次')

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
  const draftCalls = []
  const saveCalls = []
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
    settings: {
      status: 'ready', value: { activityLogLimit: 15, path: '/data/coding-agent.json' },
      error: '', saving: false, message: '', saved: false,
    },
    settingsDraft: '20',
    onSettingsDraft: function (value) { draftCalls.push(value) },
    onSettingsSave: function () { saveCalls.push(true) },
    onRecover: function () {},
    onOpenOperations: function () {},
  }
  const tree = overviewBox.OverviewTab(baseProps)
  const renderedText = textOf(tree)
  assert.ok(renderedText.indexOf('/data/db-path') >= 0, '概览存放位置卡应渲染数据库路径')
  assert.ok(renderedText.indexOf('/real/db-path') >= 0, '概览存放位置卡应渲染数据库实际位置')
  assert.ok(renderedText.indexOf('BYTES(12345)') >= 0, '概览存放位置卡应渲染数据库大小')
  assert.ok(renderedText.indexOf('7 filesCount') >= 0, '概览存放位置卡应渲染文件数')
  assert.ok(bytesCalls.indexOf(12345) >= 0, '存放位置卡应把 dbEntry.bytes 交给 fmtBytes')
  const input = findByClass(tree, 'hsp-number')
  assert.ok(input !== null && input.type === 'input', '最近活动卡头应有显示次数输入框')
  assert.equal(input.props.value, '20', '输入框应显示当前草稿')
  assert.equal(input.props.disabled, false, '设置读取完成后输入框应可编辑')
  input.props.onChange({ target: { value: '25' } })
  assert.deepEqual(draftCalls, ['25'], '输入应回传新草稿')
  const buttons = []
  const collectButtons = function (node) {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(collectButtons); return }
    if (node.type === 'button') buttons.push(node)
    ;(node.children || []).forEach(collectButtons)
  }
  collectButtons(tree)
  const saveButton = buttons.find(function (button) { return textOf(button) === 'settingsSave' })
  assert.ok(saveButton !== undefined, '最近活动卡头应有保存设置按钮')
  assert.equal(saveButton.props.disabled, false, '设置读取完成后保存按钮应可点击')
  saveButton.props.onClick()
  assert.equal(saveCalls.length, 1, '点击保存应调用保存回调')
  // 读取失败（旧 host）时，控件区显示可读错误；活动与其它卡片不被影响。
  const errorText = textOf(overviewBox.OverviewTab(Object.assign({}, baseProps, {
    settings: { status: 'error', value: null, error: 'rpcStaleHost', saving: false, message: '', saved: false },
  })))
  assert.ok(errorText.indexOf('settingsLoadFailed') >= 0 && errorText.indexOf('rpcStaleHost') >= 0,
    '设置读取失败时应在活动卡头显示错误')
  // 保存中：输入框与保存按钮都禁用，按钮显示「保存中…」。
  const savingTree = overviewBox.OverviewTab(Object.assign({}, baseProps, {
    settings: {
      status: 'ready', value: { activityLogLimit: 15, path: '/data/coding-agent.json' },
      error: '', saving: true, message: '', saved: false,
    },
  }))
  const savingInput = findByClass(savingTree, 'hsp-number')
  assert.equal(savingInput.props.disabled, true, '保存中应禁用显示次数输入框')
  collectButtons(savingTree)
  const savingButton = buttons.find(function (button) { return textOf(button) === 'settingsSaving' })
  assert.ok(savingButton !== undefined, '保存中按钮应显示「保存中…」')
  assert.equal(savingButton.props.disabled, true, '保存中应禁用保存按钮')
  // 越界提示与保存失败都按错误样式显示；保存成功显示成功提示。
  const invalidTree = overviewBox.OverviewTab(Object.assign({}, baseProps, {
    settings: {
      status: 'ready', value: { activityLogLimit: 15, path: '/data/coding-agent.json' },
      error: '', saving: false, message: 'settingsInvalidRange', saved: false,
    },
  }))
  assert.ok(findByClass(invalidTree, 'hsp-error') !== null, '越界提示应按错误样式显示')
  assert.ok(textOf(invalidTree).indexOf('settingsInvalidRange') >= 0, '越界时应显示 1–30 范围提示')
  const failedTree = overviewBox.OverviewTab(Object.assign({}, baseProps, {
    settings: {
      status: 'ready', value: { activityLogLimit: 15, path: '/data/coding-agent.json' },
      error: '', saving: false, message: 'settingsSaveFailedrpcStaleHost', saved: false,
    },
  }))
  assert.ok(findByClass(failedTree, 'hsp-error') !== null, '保存失败提示应按错误样式显示')
  assert.ok(textOf(failedTree).indexOf('settingsSaveFailedrpcStaleHost') >= 0, '保存失败时应显示失败信息')
  const savedTree = overviewBox.OverviewTab(Object.assign({}, baseProps, {
    settings: {
      status: 'ready', value: { activityLogLimit: 20, path: '/data/coding-agent.json' },
      error: '', saving: false, message: 'settingsSaved', saved: true,
    },
    settingsDraft: '20',
  }))
  assert.ok(findByClass(savedTree, 'hsp-notice-ok') !== null, '保存成功提示应按成功样式显示')
  assert.ok(textOf(savedTree).indexOf('settingsSaved') >= 0, '保存成功后应显示已保存提示')
  // 空数据库条目时存放位置卡仍有空态。
  const emptyText = textOf(overviewBox.OverviewTab(Object.assign({}, baseProps, {
    data: Object.assign({}, baseProps.data, { storage: { entries: [] } }),
  })))
  assert.ok(emptyText.indexOf('empty') >= 0, '数据库条目缺失时存放位置卡应显示空态')
  console.log('ok 4 概览保留文档 KPI 与存放位置卡；最近活动卡头显示次数控件可编辑、可保存')
}

// 用例 5：host 侧删除 documents/pages/summarize RPC 及对应采集/摘要实现；
// 保留页签所需 RPC 与数据来源完整，client 的调用集合与 host handler 集合一一对应。
{
  for (const gone of [
    'collectDocuments', 'collectPages', 'summarizePage', 'collectPageNodes', 'cleanPageBody',
    'SUMMARY_SYSTEM', 'SUMMARY_TIMEOUT_MS', 'PAGE_BODY_TIMEOUT_MS', 'TAXONOMY', 'shortDigest',
    "['documents'", "['pages'", "['summarize'", 'listDir',
  ]) {
    assert.equal(HOST.indexOf(gone), -1, 'host 仍残留已删除能力：' + gone)
  }
  for (const kept of [
    "['overview'", "['probe'", "['selfCheck'", "['stats'", "['creditUsage'", "['bankUsage'",
    "['activityLog'", "['panelSettings'", "['savePanelSettings'", "['operations'", "['operationAction'",
    "['memories'",
  ]) {
    assert.ok(HOST.indexOf(kept) >= 0, 'host 缺少仍被使用的 RPC：' + kept)
  }
  const clientCalls = new Set([...SOURCE.matchAll(/\bcall\('([A-Za-z]+)'/g)].map(function (match) { return match[1] }))
  const hostHandlers = new Set([...HOST.matchAll(/^\s+\['([A-Za-z]+)', async/gm)].map(function (match) { return match[1] }))
  assert.deepEqual([...clientCalls].sort(), [...hostHandlers].sort(),
    'client 的 call() 端点应与 host 的 RPC handlers 一一对应')
  assert.ok(clientCalls.has('panelSettings') && clientCalls.has('savePanelSettings'), '设置控件仍应调用原有 RPC')
  assert.equal(clientCalls.has('pages'), false)
  assert.equal(clientCalls.has('summarize'), false)
  assert.equal(clientCalls.has('documents'), false)
  const storageStart = HOST.indexOf('async function collectStorage(')
  const storageEnd = HOST.indexOf('async function collectOverview(', storageStart)
  assert.ok(storageStart > 0 && storageEnd > storageStart, '未找到 collectStorage')
  const storageSource = HOST.slice(storageStart, storageEnd)
  assert.ok(storageSource.indexOf("key: 'database'") > 0, '存放位置仍应采集数据库条目')
  assert.ok(storageSource.indexOf('realPath') > 0 && storageSource.indexOf('bytes') > 0)
  for (const gone of ["key: 'config'", "key: 'logs'", "key: 'panelOperationsLog'", "key: 'package'", 'noteKeys', 'labelKey', 'logFiles']) {
    assert.equal(storageSource.indexOf(gone), -1, 'collectStorage 仍残留存储页字段：' + gone)
  }
  assert.ok(HOST.indexOf('overview.storage = await collectStorage(raw)') > 0, '概览仍应采集数据库存放位置')
  assert.ok(HOST.indexOf('totalDocuments: Number(stats.total_documents) || 0') > 0, '文档 KPI 数据来源应保留')
  assert.ok(HOST.indexOf('collectMemories') > 0 && HOST.indexOf('collectOperations') > 0 && HOST.indexOf('collectStats') > 0,
    '记忆、整理、统计的采集函数应保留')
  console.log('ok 5 host 只保留 12 个实际使用的 RPC；页面/摘要/存储页能力已删除，共享数据源完整')
}

// 用例 6：README、locale 元数据、cordis 注释与测试清单同步到新页签范围。
{
  assert.equal(README.indexOf('**页面**：'), -1, 'README 不应再把页面列为页签')
  assert.equal(README.indexOf('**设置**：'), -1, 'README 不应再把设置列为页签')
  assert.equal(README.indexOf('## 中文摘要'), -1, 'README 不应再保留中文摘要章节')
  assert.equal(README.indexOf('`/documents`'), -1, 'README 数据来源不应再列 /documents')
  assert.equal(README.indexOf('`/pages/tree`'), -1, 'README 数据来源不应再列 /pages/tree')
  assert.equal(README.indexOf('on the Storage tab'), -1, 'README 英文不应再指向 Storage tab')
  assert.ok(README.indexOf('已移除「文档」与「存储」页签') > 0, 'README 应保留 0.13.0 的移除说明')
  assert.ok(/已移除[^\n]*页面[^\n]*设置[^\n]*页签/.test(README), 'README 应记录移除页面与设置页签的决定')
  assert.ok(README.indexOf('最近活动') > 0 && README.indexOf('panel.activityLogLimit') > 0,
    'README 应说明最近活动次数控件与配置字段')
  assert.ok(README.indexOf('test/tab-scope.test.mjs') > 0, 'README 测试清单应包含本用例')
  for (const file of ['status-dot', 'credit-usage', 'credit-retry', 'bank-usage', 'activity-log', 'activity-panel',
    'credit-bank-order', 'host-autostart', 'speed-tips', 'layout-polish', 'tab-scope']) {
    assert.ok(PKG.scripts.test.indexOf('node test/' + file + '.test.mjs') >= 0, 'package.json 缺少测试：' + file)
  }
  assert.ok(README.indexOf('这十一条命令') > 0, 'README 应仍为十一条测试')

  assert.ok(ZH_META.meta.title.indexOf('Hindsight 记忆洞察') >= 0)
  assert.ok(EN_META.meta.title.indexOf('Hindsight memory insights') >= 0)
  assert.ok(ZH_META.meta.description.indexOf('Hindsight 记忆洞察') > 0, '中文 meta 必须保留插件名')
  for (const leftover of ['中文摘要', '五张固定页面', '会话文档']) {
    assert.equal(ZH_META.meta.description.indexOf(leftover), -1, '中文 meta 仍残留：' + leftover)
  }
  for (const leftover of ['Chinese summary', 'session documents', 'on-disk locations of the config, logs and database']) {
    assert.equal(EN_META.meta.description.indexOf(leftover), -1, '英文 meta 仍残留：' + leftover)
  }
  assert.ok(ZH_META.meta.description.indexOf('panel.activityLogLimit') > 0, '中文 meta 应保留配置字段说明')
  assert.ok(EN_META.meta.description.indexOf('panel.activityLogLimit') > 0, '英文 meta 应保留配置字段说明')

  const firstLine = CORDIS.split(/\r?\n/)[0]
  assert.ok(firstLine.indexOf('页面') === -1, 'cordis 注释不应再宣称观测页面')
  assert.ok(firstLine.indexOf('记忆') > 0, 'cordis 注释应仍描述记忆观测')
  assert.equal(CORDIS.indexOf('agentDefaultModel'), -1, 'cordis 不应再保留页面摘要模型配置注释')
  assert.equal(CORDIS.indexOf('storage.config'), -1)
  console.log('ok 6 README、locale 元数据、cordis 注释与测试清单已同步')
}

console.log('全部通过')
