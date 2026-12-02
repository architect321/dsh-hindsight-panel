// 离线验证「引用率」口径：纯函数，不需 DSH、不需浏览器、不需网络。
// 运行：node test/credit-usage.test.mjs
import assert from 'node:assert/strict'
import { aggregateCreditUsage } from '../lib/index.js'

const line = (over) => Object.assign({
  ts: '2026-12-02T12:00:00.000Z',
  harness: 'dsh',
  session: 'session-a',
  turn: 1,
  bank: 'coding-agent::a',
  calls: [],
  credited: false,
}, over)

// 用例 1：只统计调用过检索工具的轮次；保存类与空调用不算分母。
{
  const result = aggregateCreditUsage([
    line({ turn: 1, calls: [], credited: true }),                       // 无调用：排除
    line({ turn: 2, calls: ['hindsight_ingest_document'], credited: true }), // 保存类：排除
    line({ turn: 3, calls: ['hindsight_capture_initiative'], credited: true }), // 非检索：排除
    line({ turn: 4, calls: ['hindsight_search_pages'], credited: true }),  // 检索 + 引用
    line({ turn: 5, calls: ['hindsight_read_page'], credited: false }),   // 检索未引用
  ])
  assert.deepEqual(result.all, {
    bank: '(all)', retrievalTurns: 2, creditedTurns: 1, creditRate: 0.5,
  })
  assert.equal(result.banks.length, 1)
  console.log('ok 1 只统计检索轮次，保存类与空调用不计分母')
}

// 用例 2：同一 (harness, session, turn) 只取最后一条（与官方 usage 读取一致）。
{
  const result = aggregateCreditUsage([
    line({ calls: ['hindsight_search_pages'], credited: false }),
    line({ calls: ['hindsight_search_pages'], credited: true }), // 覆盖上一条
  ])
  assert.equal(result.all.retrievalTurns, 1)
  assert.equal(result.all.creditedTurns, 1)
  console.log('ok 2 同一 turn 取最后一条')
}

// 用例 3：按 bank 细分，排序按检索轮次降序，比例独立计算。
{
  const result = aggregateCreditUsage([
    line({ turn: 1, bank: 'coding-agent::b', calls: ['hindsight_search_pages'], credited: true }),
    line({ turn: 2, bank: 'coding-agent::a', calls: ['hindsight_list_pages'], credited: true }),
    line({ turn: 3, bank: 'coding-agent::a', calls: ['hindsight_reflect'], credited: false }),
    line({ turn: 4, bank: 'coding-agent::a', calls: ['hindsight_reflect'], credited: false }),
  ])
  assert.equal(result.all.retrievalTurns, 4)
  assert.equal(result.all.creditedTurns, 2)
  assert.equal(result.all.creditRate, 0.5)
  assert.deepEqual(result.banks.map((row) => row.bank), ['coding-agent::a', 'coding-agent::b'])
  assert.deepEqual(result.banks[0], {
    bank: 'coding-agent::a', retrievalTurns: 3, creditedTurns: 1, creditRate: 1 / 3,
  })
  assert.deepEqual(result.banks[1], {
    bank: 'coding-agent::b', retrievalTurns: 1, creditedTurns: 1, creditRate: 1,
  })
  console.log('ok 3 按 bank 细分与排序')
}

// 用例 4：改名前的检索工具名仍算检索；非法行被忽略；无数据时比例为 null。
{
  const result = aggregateCreditUsage([
    line({ turn: 1, calls: ['hindsight_search_knowledge_pages'], credited: true }),
    line({ turn: 2, calls: ['hindsight_read_knowledge_page'], credited: false }),
    { harness: 'dsh', calls: ['hindsight_search_pages'], credited: true }, // 缺 session/turn
    null,
  ])
  assert.equal(result.all.retrievalTurns, 2)
  assert.equal(result.all.creditedTurns, 1)
  const empty = aggregateCreditUsage([{ harness: 'dsh', session: 's', turn: 1, calls: [], credited: false }])
  assert.equal(empty.all.creditRate, null)
  assert.equal(empty.banks.length, 0)
  console.log('ok 4 旧工具名、非法行与空数据')
}

console.log('全部通过')
