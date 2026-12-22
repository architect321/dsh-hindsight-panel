// 离线验证引用率卡片「按 bank 指标」的行序：按该 bank 记忆最近一次更新的时间
// 从新到旧，取不到时间的 bank 排最后。用 vm 直接渲染 OverviewTab，无浏览器、无网络。
// 运行：node test/credit-bank-order.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

function renderOverview(overrides) {
  const startAt = SOURCE.indexOf('function OverviewTab')
  const endAt = SOURCE.indexOf('function MemoriesTab', startAt)
  assert.ok(startAt > 0 && endAt > startAt, '未找到 OverviewTab 组件')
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
    fmtBytes: () => '—',
    fmtTokens: () => '—',
    fmtDuration: () => '—',
  }
  vm.runInNewContext(SOURCE.slice(startAt, endAt) + '\nthis.OverviewTab = OverviewTab', sandbox)
  const props = Object.assign({
    t: (key) => key,
    data: {
      config: null, health: null, storage: null, banks: [], banksError: '',
      generatedAt: '2026-01-01T00:00:00Z', healthError: '',
    },
    bank: '',
    stats: { status: 'idle', value: null, error: '' },
    credit: {
      status: 'ready',
      value: { all: { creditedTurns: 1, retrievalTurns: 2, creditRate: 0.5 }, banks: [] },
      error: '',
    },
    activity: { status: 'idle', value: null, error: '' },
    onRecover() {},
    onOpenOperations() {},
  }, overrides)
  return sandbox.OverviewTab(props)
}

/** 按渲染顺序取「按 bank 指标」各行第一列的 bank 名；表头行不在其中。 */
function bankNames(tree) {
  const names = []
  const walk = function (node) {
    if (node === null || node === undefined || typeof node !== 'object') return
    if (Array.isArray(node)) {
      for (const child of node) walk(child)
      return
    }
    if (node.props !== undefined && node.props.className === 'hsp-credit-row') {
      const cell = (node.children || []).find(function (child) {
        return child !== null && child !== undefined && typeof child === 'object' &&
          child.props.className === 'hsp-credit-bank'
      })
      names.push(cell.children[0])
      return
    }
    for (const child of node.children || []) walk(child)
  }
  walk(tree)
  return names
}

const creditRow = (bank) => ({ bank, creditedTurns: 1, retrievalTurns: 2, creditRate: 0.5 })
const creditOf = (banks) => ({
  status: 'ready',
  value: { all: { creditedTurns: 1, retrievalTurns: 2, creditRate: 0.5 }, banks },
  error: '',
})
const usageOf = (banks) => ({ status: 'ready', value: { available: true, banks, retentionKnown: false }, error: '' })

// 用例 1：host 按检索轮次给出的 a、b、c 顺序被更新时间覆盖为 b、c、a。
{
  const tree = renderOverview({
    data: {
      config: null, health: null, storage: null, banksError: '',
      generatedAt: '2026-01-01T00:00:00Z', healthError: '',
      banks: [
        { id: 'coding-agent::a', lastWriteAt: '2026-12-01T10:00:00Z' },
        { id: 'coding-agent::b', lastWriteAt: '2026-12-03T10:00:00Z' },
        { id: 'coding-agent::c', lastWriteAt: '2026-12-02T10:00:00Z' },
      ],
    },
    credit: creditOf([
      creditRow('coding-agent::a'),
      creditRow('coding-agent::b'),
      creditRow('coding-agent::c'),
    ]),
  })
  assert.deepEqual(bankNames(tree), ['coding-agent::b', 'coding-agent::c', 'coding-agent::a'])
  console.log('ok 1 行序按记忆更新时间从新到旧')
}

// 用例 2：只在存储与 token 里出现的 bank 也参与排序；lastWriteAt 缺失时退到
// lastDocumentAt，所有时间都缺失的 bank 排最后。
{
  const tree = renderOverview({
    data: {
      config: null, health: null, storage: null, banksError: '',
      generatedAt: '2026-01-01T00:00:00Z', healthError: '',
      banks: [
        { id: 'coding-agent::a', lastWriteAt: null, lastDocumentAt: null, createdAt: null },
        { id: 'coding-agent::b', lastWriteAt: null, lastDocumentAt: '2026-12-04T10:00:00Z' },
        { id: 'coding-agent::c', lastWriteAt: '2026-12-02T10:00:00Z' },
        { id: 'coding-agent::x', lastWriteAt: '2026-12-05T10:00:00Z' },
      ],
    },
    credit: creditOf([creditRow('coding-agent::a'), creditRow('coding-agent::b'), creditRow('coding-agent::c')]),
    usage: usageOf([
      { bank: 'coding-agent::x', bytes: 1024, tokens: 10 },
      { bank: 'coding-agent::a', bytes: 2048, tokens: 20 },
    ]),
  })
  assert.deepEqual(bankNames(tree), [
    'coding-agent::x',
    'coding-agent::b',
    'coding-agent::c',
    'coding-agent::a',
  ])
  console.log('ok 2 仅在存储列出现的 bank 参与排序，缺失时间退到文档时间并排最后')
}

// 用例 3：概览没给出任何时间时保持 host 侧原顺序（先按检索轮次的 credit 行，
// 再是只出现在存储列的 bank），且不丢行。
{
  const tree = renderOverview({
    data: {
      config: null, health: null, storage: null, banksError: '',
      generatedAt: '2026-01-01T00:00:00Z', healthError: '',
      banks: [
        { id: 'coding-agent::a', lastWriteAt: null },
        { id: 'coding-agent::b', lastWriteAt: null },
        { id: 'coding-agent::c', lastWriteAt: null },
      ],
    },
    credit: creditOf([creditRow('coding-agent::a'), creditRow('coding-agent::b'), creditRow('coding-agent::c')]),
    usage: usageOf([{ bank: 'coding-agent::x', bytes: 1024, tokens: 10 }]),
  })
  assert.deepEqual(bankNames(tree), [
    'coding-agent::a',
    'coding-agent::b',
    'coding-agent::c',
    'coding-agent::x',
  ])
  console.log('ok 3 无更新时间时保持 host 侧顺序')
}

// 用例 4：createdAt 回退、不可解析的时间串继续回退、时间相同保持 host 侧原顺序。
{
  const tree = renderOverview({
    data: {
      config: null, health: null, storage: null, banksError: '',
      generatedAt: '2026-01-01T00:00:00Z', healthError: '',
      banks: [
        { id: 'coding-agent::c', lastWriteAt: null, lastDocumentAt: null, createdAt: '2026-12-01T00:00:00Z' },
        { id: 'coding-agent::b', lastWriteAt: '2026-12-03T00:00:00Z' },
        { id: 'coding-agent::a', lastWriteAt: 'not-a-date', lastDocumentAt: '2026-12-04T00:00:00Z' },
        { id: 'coding-agent::f', lastWriteAt: '2026-12-02T00:00:00Z' },
        { id: 'coding-agent::e', lastWriteAt: '2026-12-02T00:00:00Z' },
      ],
    },
    credit: creditOf([
      creditRow('coding-agent::c'),
      creditRow('coding-agent::b'),
      creditRow('coding-agent::a'),
      creditRow('coding-agent::f'),
      creditRow('coding-agent::e'),
    ]),
  })
  assert.deepEqual(bankNames(tree), [
    'coding-agent::a',
    'coding-agent::b',
    'coding-agent::f',
    'coding-agent::e',
    'coding-agent::c',
  ])
  console.log('ok 4 createdAt 回退、坏时间串继续回退、相同时间保持原顺序')
}

console.log('全部通过')
