// 离线验证「最近活动」口径：纯函数，不需 DSH、不需浏览器、不需网络。
// 覆盖默认 15 / 上限 30 / 下限 1、时间倒序、ms 缺失、非法行与截断行、bank 透传。
// 运行：node test/activity-log.test.mjs
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { normalizeActivityLimit, parseActivityLog, savePanelSettings, sessionBankMap } from '../lib/index.js'

const line = (over) => JSON.stringify(Object.assign({
  ts: '2026-12-03T00:00:00.000Z',
  event: 'retain_ok',
  ms: 62,
  bank: 'coding-agent::plugin',
  session: 'session-a',
}, over))

// 用例 1：默认 15，非数字回退默认，1–30 边界裁剪，小数取整。
{
  assert.equal(normalizeActivityLimit(undefined), 15)
  assert.equal(normalizeActivityLimit('abc'), 15)
  assert.equal(normalizeActivityLimit(0), 1)
  assert.equal(normalizeActivityLimit(-5), 1)
  assert.equal(normalizeActivityLimit(100), 30)
  assert.equal(normalizeActivityLimit('30'), 30)
  assert.equal(normalizeActivityLimit(3.9), 3)
  console.log('ok 1 默认 15，1–30 裁剪，小数取整')
}

// 用例 2：按触发时间倒序；limit 生效；超过 15 条只取最近 15 条。
{
  const lines = []
  for (let i = 0; i < 20; i += 1) {
    lines.push(line({ event: 'retain_ok', ts: '2026-12-03T00:' + String(i).padStart(2, '0') + ':00.000Z', ms: i }))
  }
  const result = parseActivityLog(lines)
  assert.equal(result.length, 15)
  assert.equal(result[0].event, 'retain_ok')
  assert.equal(result[0].at, '2026-12-03T00:19:00.000Z')
  assert.equal(result[0].durationMs, 19)
  assert.equal(result[14].at, '2026-12-03T00:05:00.000Z')
  const custom = parseActivityLog(lines, 3)
  assert.equal(custom.length, 3)
  assert.deepEqual(custom.map((item) => item.at), [
    '2026-12-03T00:19:00.000Z',
    '2026-12-03T00:18:00.000Z',
    '2026-12-03T00:17:00.000Z',
  ])
  console.log('ok 2 时间倒序与默认/自定义条数')
}

// 用例 3：无 ms / ms 非法 -> null；bank 缺失 -> 空串；event 与 ts 原样透传。
{
  const result = parseActivityLog([
    line({ event: 'inject_unchanged', ts: '2026-12-03T00:01:00.000Z', ms: undefined }),
    line({ event: 'reflect_failed', ts: '2026-12-03T00:02:00.000Z', ms: -1 }),
    line({ event: 'session_start', ts: '2026-12-03T00:03:00.000Z', ms: 4035, bank: undefined, session: undefined }),
  ])
  const byEvent = Object.fromEntries(result.map((item) => [item.event, item]))
  assert.equal(byEvent.inject_unchanged.durationMs, null)
  assert.equal(byEvent.reflect_failed.durationMs, null)
  assert.equal(byEvent.session_start.durationMs, 4035)
  assert.equal(byEvent.session_start.bank, '')
  assert.equal(byEvent.session_start.session, '')
  console.log('ok 3 无时长显示空值、bank 与 session 透传')
}

// 用例 4：非法 JSON、截断行、非对象、缺 event/ts、非法 ts 都跳过。
{
  const result = parseActivityLog([
    'not json',
    '{"ts":"2026-12-03T00:00:00.000Z"',
    'null',
    '[]',
    line({ event: '' }),
    line({ ts: '' }),
    line({ ts: 'not-a-date' }),
    line({ event: 'pages_ok', ts: '2026-12-03T00:10:00.000Z' }),
  ])
  assert.equal(result.length, 1)
  assert.equal(result[0].event, 'pages_ok')
  console.log('ok 4 非法行与截断行被跳过')
}

// 用例 5：活动没有自己的 bank 时，用 usage.jsonl 的 session -> bank 映射补上。
{
  const usage = [
    JSON.stringify({ ts: '2026-12-03T00:00:00.000Z', session: 'session-a', bank: 'coding-agent::plugin' }),
    JSON.stringify({ ts: '2026-12-03T00:00:05.000Z', session: 'session-a', bank: 'coding-agent::new-name' }),
    JSON.stringify({ ts: '2026-12-03T00:00:00.000Z', session: 'session-b' }), // 无 bank：忽略
    'not json',
  ]
  const banks = sessionBankMap(usage)
  assert.equal(banks.get('session-a'), 'coding-agent::new-name', '同一 session 取最后一条')
  assert.ok(!banks.has('session-b'))
  const result = parseActivityLog([
    line({ event: 'retain_ok', ts: '2026-12-03T00:01:00.000Z', bank: undefined, session: 'session-a' }),
    line({ event: 'pages_ok', ts: '2026-12-03T00:02:00.000Z', bank: undefined, session: undefined }),
    line({ event: 'session_start', ts: '2026-12-03T00:03:00.000Z', bank: 'coding-agent::own', session: undefined }),
    line({ event: 'inject_unchanged', ts: '2026-12-03T00:04:00.000Z', bank: undefined, session: 'session-unknown' }),
  ], 15, banks)
  const byEvent = Object.fromEntries(result.map((item) => [item.event, item]))
  assert.equal(byEvent.retain_ok.bank, 'coding-agent::new-name', '按 session 补齐 bank')
  assert.equal(byEvent.pages_ok.bank, '', '既无 bank 也无 session 时为空')
  assert.equal(byEvent.session_start.bank, 'coding-agent::own', '事件自带的 bank 优先')
  assert.equal(byEvent.inject_unchanged.bank, '', '未知 session 不回填')
  // 不传映射时行为与旧版一致（bank 只取事件自带字段）。
  const plain = parseActivityLog([line({ bank: undefined, session: 'session-a' })], 15)
  assert.equal(plain[0].bank, '')
  // 邻近推断：pages_ok 既无 bank 也无 session，5 秒内相邻事件同属一个 bank 时补齐。
  const inferred = parseActivityLog([
    line({ event: 'retain_ok', ts: '2026-12-03T00:01:00.000Z', bank: undefined, session: 'session-a' }),
    line({ event: 'pages_ok', ts: '2026-12-03T00:01:00.500Z', bank: undefined, session: undefined }),
    line({ event: 'inject_unchanged', ts: '2026-12-03T00:01:01.000Z', bank: undefined, session: 'session-a' }),
  ], 15, banks)
  assert.equal(inferred.find((item) => item.event === 'pages_ok').bank, 'coding-agent::new-name')
  // 相邻事件分属不同 bank 时保持空，避免误标。
  const ambiguous = parseActivityLog([
    line({ event: 'retain_ok', ts: '2026-12-03T00:02:00.000Z', bank: 'bank-x', session: undefined }),
    line({ event: 'pages_ok', ts: '2026-12-03T00:02:00.500Z', bank: undefined, session: undefined }),
    line({ event: 'retain_ok', ts: '2026-12-03T00:02:01.000Z', bank: 'bank-y', session: undefined }),
  ], 15)
  assert.equal(ambiguous.find((item) => item.event === 'pages_ok').bank, '')
  // 相邻事件超出 5 秒窗口时不推断。
  const far = parseActivityLog([
    line({ event: 'retain_ok', ts: '2026-12-03T00:03:00.000Z', bank: 'bank-x', session: undefined }),
    line({ event: 'pages_ok', ts: '2026-12-03T00:03:20.000Z', bank: undefined, session: undefined }),
  ], 15)
  assert.equal(far.find((item) => item.event === 'pages_ok').bank, '')
  console.log('ok 5 活动 bank 列按 session 补齐，邻近事件唯一时推断')
}

// 用例 6：保存只写入 panel.activityLogLimit，保留配置文件其他字段；非法文件不覆盖。
{
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hsp-activity-'))
  const file = path.join(dir, 'coding-agent.json')
  try {
    await writeFile(file, JSON.stringify({ apiUrl: 'http://localhost:9077', panel: { other: 1 } }), 'utf8')
    const saved = await savePanelSettings({ configFile: file }, { activityLogLimit: 99 })
    assert.equal(saved.activityLogLimit, 30)
    const values = JSON.parse(await readFile(file, 'utf8'))
    assert.equal(values.apiUrl, 'http://localhost:9077')
    assert.equal(values.panel.other, 1)
    assert.equal(values.panel.activityLogLimit, 30)
    await writeFile(file, '{ broken json', 'utf8')
    await assert.rejects(savePanelSettings({ configFile: file }, { activityLogLimit: 5 }), /配置文件不可读/)
    assert.equal(await readFile(file, 'utf8'), '{ broken json')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
  console.log('ok 6 设置写入保留其他字段且不覆盖非法配置')
}

console.log('全部通过')
