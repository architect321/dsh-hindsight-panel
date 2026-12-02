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
  const end = SOURCE.indexOf('function PagesTab', start)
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

const bankRow = { bank: 'coding-agent::a', creditedTurns: 1, retrievalTurns: 2, creditRate: 0.5 }

// 用例 3：可用时按 bank 行追加存储与 token，并在卡片底部说明口径与保留期。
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
  const text = stringsOf(tree).join(' | ')
  assert.ok(text.includes('50% · 1 / 2 creditRetrievalTurns · creditStorage 4.0 MB · creditTokens 4.70M'), text)
  assert.ok(text.includes('bankUsageNote · bankUsageRetention 1 daysUnit'), text)
  console.log('ok 3 按 bank 行显示存储与 token，底部说明保留期')
}

// 用例 4：本地数据库不可用时行里不出现这两列，只给一条可操作说明。
{
  const tree = renderOverview([bankRow], {
    status: 'ready',
    value: { available: false, reason: 'no-psql', banks: [], retentionKnown: false, retentionDays: null },
    error: '',
  })
  const text = stringsOf(tree).join(' | ')
  assert.ok(!text.includes('creditStorage'), '不可用时不应显示存储列')
  assert.ok(text.includes('bankUsageUnavailable · bankUsageNoPsql'), text)
  console.log('ok 4 不可用时隐藏两列并给出原因')
}

// 用例 5：数据库里有、但没有检索轮次的 bank 也要出现，只显示存储与 token；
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
  const text = stringsOf(tree).join(' | ')
  assert.ok(text.includes('creditStorage 19.1 KB · creditTokens 1.00M'), text)
  // 没有检索轮次的 bank 行不带引用率段；「全部合计」tile 自己那行不算。
  assert.ok(!text.includes('creditRetrievalTurns · creditStorage'), text)
  console.log('ok 5 无检索轮次的 bank 也显示存储与 token，token 边界值显示 1.00M')
}
