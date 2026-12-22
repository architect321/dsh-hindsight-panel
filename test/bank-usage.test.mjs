// 离线验证「每个 bank 的本地存储与 token」：host 侧的 SQL/解析是纯函数，
// client 侧用假 React 渲染真实 OverviewTab 检查按 bank 行与说明文字。
// 不连数据库、不抓屏、不驱动界面。运行：node test/bank-usage.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { bankUsageSql, parseBankUsage, parseTableColumns, bankUsagePlan } from '../lib/index.js'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

// 用例 1：psql 的制表符输出解析；空 bank、坏行、CRLF 与负数都要按规则处理。
{
  const stdout = [
    'coding-agent::a\t4194304\t4700000',
    'coding-agent::b\t1024\t0',
    '',
    '\tcoding-agent::bad\t\t',
    'coding-agent::c\tnot-a-number\t5',
    'coding-agent::d\t-1\t-9',
  ].join('\r\n')
  assert.deepEqual(parseBankUsage(stdout), [
    { bank: 'coding-agent::a', bytes: 4194304, tokens: 4700000 },
    { bank: 'coding-agent::b', bytes: 1024, tokens: 0 },
    { bank: 'coding-agent::d', bytes: 0, tokens: 0 },
  ])
  assert.deepEqual(parseBankUsage(''), [])
  assert.deepEqual(parseBankUsage(undefined), [])
  console.log('ok 1 解析 psql 输出，跳过空 bank/坏行并截断负数')
}

// 用例 2：查询只读且覆盖存储来源与 token 来源。
{
  const sql = bankUsageSql()
  assert.match(sql, /^WITH parts AS \(/)
  // 大表与 token 表都要在查询里，否则两列会悄悄变成 0。
  assert.match(sql, /FROM memory_units t/)
  assert.match(sql, /FROM memory_links t/)
  assert.match(sql, /FROM unit_entities ue JOIN memory_units mu/)
  assert.match(sql, /sum\(coalesce\(total_tokens, 0\)\)::bigint AS tokens FROM llm_requests/)
  // 只发 SELECT，不得包含写操作。
  assert.ok(!/\b(insert|update|delete|drop|alter|truncate|create)\b/i.test(sql), 'bankUsageSql 只允许读取')
  // 每张表都按 bank 汇总。
  assert.ok((sql.match(/GROUP BY bank_id/g) || []).length >= 20, '每张表都要按 bank 汇总')
  // 旧版 schema 缺少可选表时只查实际存在的表，避免整条查询失败。
  const subset = bankUsageSql(['memory_units', 'llm_requests'], [])
  assert.match(subset, /FROM memory_units t/)
  assert.match(subset, /FROM llm_requests t/)
  assert.ok(!/FROM banks t/.test(subset))
  assert.ok(!/entity_cooccurrences/.test(subset))
  console.log('ok 2 查询只读，且覆盖存储表与 llm_requests')
}

// 用例 2b：schema 漂移时按实际存在的表与列裁剪，缺 total_tokens 时整体判失败。
{
  const full = parseTableColumns([
    'memory_units\tbank_id',
    'memory_units\tid',
    'memory_units\ttext',
    'unit_entities\tunit_id',
    'entities\tbank_id',
    'entities\tid',
    'entity_cooccurrences\tentity_id_1',
    'llm_requests\tbank_id',
    'llm_requests\ttotal_tokens',
    'kb_passages\tbank_id',
    'banks\tname',
  ].join('\n'))
  const plan = bankUsagePlan(full)
  assert.equal(plan.ok, true)
  assert.ok(plan.tables.includes('memory_units'))
  assert.ok(plan.tables.includes('llm_requests'))
  assert.ok(plan.tables.includes('kb_passages'))
  assert.ok(!plan.tables.includes('banks'), '存在但缺 bank_id 列的表要被裁掉')
  assert.equal(plan.joins.length, 2, '两张关联表都可用')
  // 旧库没有 total_tokens：不能把 token 当 0 展示，整体判失败。
  const noTokenColumn = parseTableColumns([
    'memory_units\tbank_id',
    'llm_requests\tbank_id',
  ].join('\n'))
  assert.equal(bankUsagePlan(noTokenColumn).ok, false)
  // llm_requests 缺 bank_id 也无法按 bank 分组。
  const noTokenBank = parseTableColumns([
    'memory_units\tbank_id',
    'llm_requests\ttotal_tokens',
  ].join('\n'))
  assert.equal(bankUsagePlan(noTokenBank).ok, false)
  // 关联表缺列时只保留可用的那条 join。
  const noEntities = parseTableColumns(['memory_units\tbank_id', 'llm_requests\ttotal_tokens'].join('\n'))
  assert.equal(bankUsagePlan(noEntities).joins.length, 0)
  console.log('ok 2b 缺表/缺列时裁剪查询，token 列缺失时整体降级')
}

function renderOverview(creditBanks, usage) {
  const start = SOURCE.indexOf('function OverviewTab')
  const end = SOURCE.indexOf('function MemoriesTab', start)
  assert.ok(start > 0 && end > start, '未找到 OverviewTab 组件')
  const helpersStart = SOURCE.indexOf('function fmtBytes(')
  const helpersEnd = SOURCE.indexOf('function fmtTime(', helpersStart)
  assert.ok(helpersStart > 0 && helpersEnd > helpersStart, '未找到 fmtBytes / fmtTokens')
  const h = function (type, props) {
    return {
      type,
      props: props === null || props === undefined ? {} : props,
      children: Array.prototype.slice.call(arguments, 2).flat(Infinity),
    }
  }
  const sandbox = {
    h,
    Card: function (props) { return { type: 'Card', props, children: props.children } },
    Field: function (props) { return { type: 'Field', props, children: props.children } },
    fmtTime: () => '—',
    fmtDuration: () => '—',
  }
  vm.runInNewContext(
    SOURCE.slice(helpersStart, helpersEnd) + SOURCE.slice(start, end) + '\nthis.OverviewTab = OverviewTab',
    sandbox,
  )
  return sandbox.OverviewTab({
    t: (key) => key,
    data: {
      config: null, health: null, storage: null, banks: [], banksError: '',
      generatedAt: '2026-01-01T00:00:00Z', healthError: '',
    },
    bank: '',
    stats: { status: 'idle', value: null, error: '' },
    credit: {
      status: 'ready',
      value: { all: { creditedTurns: 1, retrievalTurns: 2, creditRate: 0.5 }, banks: creditBanks },
      error: '',
    },
    activity: { status: 'idle', value: null, error: '' },
    usage,
    onRecover() {},
    onOpenOperations() {},
  })
}

function stringsOf(node, out = []) {
  if (node === null || node === undefined) return out
  if (typeof node === 'string') { out.push(node); return out }
  if (typeof node !== 'object') return out
  for (const child of node.children || []) stringsOf(child, out)
  return out
}

// 按 class 找出第一个节点，用于核对滚动容器与列表的父子关系。
function findByClass(tree, name) {
  let found = null
  const walk = function (node) {
    if (found !== null || node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(walk); return }
    const className = node.props === undefined ? '' : String(node.props.className || '')
    if (className.split(/\s+/).indexOf(name) >= 0) { found = node; return }
    ;(node.children || []).forEach(walk)
  }
  walk(tree)
  return found
}

// 取出「按 bank 指标」的表头单元格，按列返回文本。
function creditHeaderCells(tree) {
  let cells = null
  const walk = function (node) {
    if (cells !== null || node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(walk); return }
    const className = node.props === undefined ? '' : String(node.props.className || '')
    if (className.indexOf('hsp-credit-head') >= 0) {
      cells = (node.children || []).filter(function (child) {
        return child !== null && typeof child === 'object' && child.props &&
          /^hsp-credit-(bank|rate|turns|storage|tokens)$/.test(String(child.props.className))
      }).map(function (child) { return (child.children || []).join('') })
      return
    }
    ;(node.children || []).forEach(walk)
  }
  walk(tree)
  return cells
}

// 取出「按 bank 指标」的数据行（不含表头），每行按列返回单元格文本。
function creditRows(tree) {
  const rows = []
  const walk = function (node) {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(walk); return }
    const className = node.props === undefined ? '' : String(node.props.className || '')
    if (className.indexOf('hsp-credit-row') >= 0 && className.indexOf('hsp-credit-head') < 0) {
      const cells = (node.children || []).filter(function (child) {
        return child !== null && typeof child === 'object' && child.props &&
          /^hsp-credit-(bank|rate|turns|storage|tokens)$/.test(String(child.props.className))
      }).map(function (child) { return (child.children || []).join('') })
      rows.push(cells)
      return
    }
    ;(node.children || []).forEach(walk)
  }
  walk(tree)
  return rows
}

const bankRow = { bank: 'coding-agent::a', creditedTurns: 1, retrievalTurns: 2, creditRate: 0.5 }

// 用例 3：五列表格，各行按列对齐；底部说明口径与保留期。
{
  const tree = renderOverview([bankRow], {
    status: 'ready',
    value: {
      available: true,
      banks: [{ bank: 'coding-agent::a', bytes: 4194304, tokens: 4700000 }],
      retentionKnown: true,
      retentionDays: 1,
    },
    error: '',
  })
  assert.deepEqual(creditRows(tree), [['coding-agent::a', '50%', '1 / 2', '4.0 MB', '4.70M']])
  assert.deepEqual(creditHeaderCells(tree), [
    'creditBankCol', 'creditRateCol', 'creditTurnsCol', 'creditStorage', 'creditTokens',
  ])
  // 列表必须直接位于滚动容器内：反过来会让 subgrid 与横向滚动兜底同时失效。
  const scroll = findByClass(tree, 'hsp-credit-scroll')
  const list = findByClass(tree, 'hsp-credit-list')
  assert.ok(scroll !== null && list !== null, '缺少滚动容器或表格')
  assert.ok(scroll.children.indexOf(list) >= 0, '表格应直接位于滚动容器内')
  const text = stringsOf(tree).join(' | ')
  for (const key of ['creditBankCol', 'creditRateCol', 'creditTurnsCol', 'creditStorage', 'creditTokens']) {
    assert.ok(text.includes(key), '表头缺少 ' + key)
  }
  assert.ok(text.includes('bankUsageNote · bankUsageRetention 1 daysUnit'), text)
  console.log('ok 3 五列表格：bank、引用率、引用 / 检索轮次、本地存储、token')
}

// 用例 4：本地数据库不可用时两列显示占位符，列宽仍按五列对齐，并给一条可操作说明。
{
  const tree = renderOverview([bankRow], {
    status: 'ready',
    value: { available: false, reason: 'no-psql', banks: [], retentionKnown: false, retentionDays: null },
    error: '',
  })
  assert.deepEqual(creditRows(tree), [['coding-agent::a', '50%', '1 / 2', '—', '—']])
  const text = stringsOf(tree).join(' | ')
  assert.ok(text.includes('bankUsageUnavailable · bankUsageNoPsql'), text)
  console.log('ok 4 不可用时两列显示占位符并给出原因')
}

// 用例 5：数据库里有、但没有检索轮次的 bank 也要出现：引用率与轮次为占位符；
// 999,999 token 显示 1.00M，不被截成 1000.0K。
{
  const tree = renderOverview([], {
    status: 'ready',
    value: {
      available: true,
      banks: [{ bank: 'coding-agent::workspace', bytes: 19567, tokens: 999999 }],
      retentionKnown: false,
      retentionDays: null,
    },
    error: '',
  })
  assert.deepEqual(creditRows(tree), [['coding-agent::workspace', '—', '—', '19.1 KB', '1.00M']])
  console.log('ok 5 无检索轮次的 bank 也出现在表格里，token 边界值显示 1.00M')
}

// 用例 6：共享五列网格 + subgrid 的行结构；bank 列吃剩余宽度，数值列右对齐，窄屏由滚动容器兜底。
{
  const cssStart = SOURCE.indexOf('.hsp-credit-row{')
  assert.ok(cssStart >= 0, '缺少 .hsp-credit-row 样式')
  const cssRule = SOURCE.slice(cssStart, SOURCE.indexOf('}', cssStart) + 1)
  assert.match(cssRule, /display:grid/)
  assert.match(cssRule, /grid-template-columns:minmax\(150px,1fr\) max-content max-content max-content max-content/)
  assert.match(cssRule, /column-gap:18px/)
  assert.match(cssRule, /align-items:center/)
  assert.match(SOURCE, /\.hsp-credit-scroll\{max-width:100%;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;padding-bottom:2px\}/)
  assert.match(SOURCE, /\.hsp-credit-list\{display:block;min-width:500px\}/)
  assert.match(SOURCE, /\.hsp-credit-list\{display:grid;grid-template-columns:minmax\(150px,1fr\) max-content max-content max-content max-content;column-gap:18px;align-items:center\}/)
  assert.match(SOURCE, /\.hsp-credit-row\{grid-column:1 \/ -1;grid-template-columns:subgrid;justify-content:normal\}\}/)
  assert.match(SOURCE, /\.hsp-credit-rate\{font-weight:600;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap\}/)
  assert.match(SOURCE, /\.hsp-credit-turns,\.hsp-credit-storage,\.hsp-credit-tokens\{[^}]*text-align:right;font-variant-numeric:tabular-nums\}/)
  assert.match(SOURCE, /\.hsp-credit-head\+\.hsp-credit-row\{border-top:0\}/)
  assert.match(SOURCE, /className: 'hsp-credit-scroll'/)
  assert.match(SOURCE, /className: 'hsp-credit-list'/)
  console.log('ok 6 五列共享网格、bank 列自适应、数值右对齐且窄屏可横向滚动')
}
