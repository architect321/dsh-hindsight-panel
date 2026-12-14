// 离线验证速度优化建议：慢事件判定、SKILL.md 解析与注册、面板文案与入口。
// 不抓屏、不驱动界面、不发网络请求。
// 运行：node test/speed-tips.test.mjs
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import {
  apply,
  collectActivityLog,
  loadSpeedSkill,
  parseSkillDocument,
  summarizeSlowActivity,
} from '../lib/index.js'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const now = Date.parse('2026-12-15T00:00:00.000Z')
const at = (offsetMs) => new Date(now + offsetMs).toISOString()
const line = (over) => JSON.stringify(Object.assign({
  ts: at(-60 * 1000),
  event: 'inject_pages',
  ms: 2100,
  bank: 'coding-agent::plugin',
}, over))

// 用例 1：只统计关键检索/注入事件；达到阈值或失败计为慢事件；非关键事件不触发。
{
  const summary = summarizeSlowActivity([
    line({ event: 'inject_pages', ms: 2124 }),
    line({ event: 'pages_ok', ms: 15 }),
    line({ event: 'reflect_failed', ms: undefined }),
    line({ event: 'inject_ok', ms: undefined }),
    line({ event: 'retain_ok', ms: 50000 }),
    line({ event: 'session_start', ms: 9000 }),
    line({ event: 'deepen_done', ms: 120000 }),
    'not json',
    '{"ts":',
  ], { now })
  assert.equal(summary.thresholdMs, 2000)
  assert.equal(summary.examined, 4, '只检查 inject/pages/reflect/recall 四类事件')
  assert.equal(summary.count, 2, 'inject_pages 超过 2 秒与 reflect_failed 都算慢事件')
  assert.equal(summary.maxMs, 2124)
  assert.equal(summary.events.length, 2)
  assert.ok(summary.events.some((item) => item.event === 'reflect_failed' && item.durationMs === null))
  assert.ok(summary.events.some((item) => item.event === 'inject_pages' && item.durationMs === 2124))
  console.log('ok 1 慢事件只统计关键检索/注入，耗时达阈值或失败')
}

// 用例 2：2 秒边界计入；超过 24 小时的旧事件不算；最近 50 条限制生效。
{
  const edges = summarizeSlowActivity([
    line({ event: 'pages_ok', ms: 2000 }),
    line({ event: 'pages_ok', ms: 1999, ts: at(-2 * 60 * 1000) }),
    line({ event: 'pages_ok', ms: 9000, ts: at(-25 * 60 * 60 * 1000) }),
    line({ event: 'inject_pages', ms: 9000, ts: at(-2 * 60 * 60 * 1000) }),
    line({ event: 'pages_ok', ms: 5000, ts: at(60 * 60 * 1000) }),
  ], { now })
  assert.equal(edges.count, 2, '正好 2000 毫秒计入，25 小时前与未来的事件不计入')
  assert.equal(edges.maxMs, 9000)

  const limited = summarizeSlowActivity([
    line({ event: 'inject_pages', ms: 9000, ts: at(-40 * 60 * 1000) }),
    line({ event: 'inject_pages', ms: 9000, ts: at(-30 * 60 * 1000) }),
    line({ event: 'inject_pages', ms: 9000, ts: at(-20 * 60 * 1000) }),
  ], { now, maxEvents: 2 })
  assert.equal(limited.examined, 2)
  assert.equal(limited.count, 2, '只检查最近的 maxEvents 条关键事件')
  assert.equal(limited.events.length, 2)
  console.log('ok 2 2 秒边界、24 小时窗口与最近条数上限')
}

// 用例 3：SKILL.md 可解析并登记为 bundled runtime skill；缺失或前台不合法时跳过。
{
  const skill = loadSpeedSkill()
  assert.ok(skill !== null, '应能读取 skills/hindsight-speed/SKILL.md')
  assert.equal(skill.name, 'hindsight-speed')
  assert.match(skill.description, /慢|slow/i)
  assert.match(skill.content, /autoInject/)
  assert.equal(skill.source, 'bundled')
  assert.ok(skill.path.endsWith(path.join('skills', 'hindsight-speed', 'SKILL.md')))
  assert.equal(skill.resourceBase.kind, 'directory')
  assert.ok(existsSync(path.join(skill.resourceBase.path, 'references', 'optimization-plan.md')))
  assert.equal(parseSkillDocument('no frontmatter'), null)
  assert.equal(parseSkillDocument('---\nname: Bad Name\ndescription: x\n---\nbody\n'), null)
  assert.equal(parseSkillDocument('---\nname: ok\ndescription: \n---\nbody\n'), null)
  assert.equal(parseSkillDocument('---\nname: ok\ndescription: x\n---\n'), null)
  const parsed = parseSkillDocument('---\nname: ok-skill\ndescription: test description\n---\n# body\n')
  assert.deepEqual(parsed, { name: 'ok-skill', description: 'test description', content: '# body' })
  console.log('ok 3 SKILL.md 解析与 bundled 资源目录')
}

// 用例 4：apply 在 skills 服务可用时注册 hindsight-speed；服务缺失时不报错。
{
  let registered = null
  const effects = []
  const ctx = {
    inject(names, callback) {
      if (names.includes('skills')) {
        callback({
          skills: {
            register(skill) {
              registered = skill
              return () => {}
            },
          },
          effect(fn, label) {
            effects.push(label)
            return fn()
          },
        })
      }
    },
    effect(fn, label) {
      effects.push(label)
      return fn()
    },
  }
  apply(ctx, { autoStart: false })
  assert.ok(registered !== null, '未注册 hindsight-speed skill')
  assert.equal(registered.name, 'hindsight-speed')
  assert.equal(registered.source, 'bundled')
  assert.ok(effects.some((label) => String(label).includes('register hindsight-speed skill')))

  // 旧 host 没有 skills 服务：apply 仍能完成，不抛错。
  const noSkills = {
    inject() {},
    effect(fn) { return fn() },
  }
  assert.doesNotThrow(() => apply(noSkills, { autoStart: false }))
  console.log('ok 4 apply 在 skills 可用时注册 skill，缺失时跳过')
}

// 用例 5：activityLog RPC 返回 slow 汇总；面板文案中英文齐全，自动弹窗与手动入口都在。
{
  const dir = await mkdtemp(path.join(os.tmpdir(), 'hsp-speed-'))
  const diagFile = path.join(dir, 'diag.jsonl')
  const usageFile = path.join(dir, 'usage.jsonl')
  const configFile = path.join(dir, 'coding-agent.json')
  const oldDiag = process.env.HINDSIGHT_DIAG_FILE
  const oldUsage = process.env.HINDSIGHT_USAGE_FILE
  try {
    await writeFile(diagFile, [
      line({ ts: new Date().toISOString(), event: 'inject_pages', ms: 2500 }),
      line({ ts: new Date().toISOString(), event: 'pages_ok', ms: 20 }),
    ].join('\n') + '\n', 'utf8')
    await writeFile(usageFile, '', 'utf8')
    await writeFile(configFile, JSON.stringify({ panel: { activityLogLimit: 5 } }), 'utf8')
    process.env.HINDSIGHT_DIAG_FILE = diagFile
    process.env.HINDSIGHT_USAGE_FILE = usageFile
    const result = await collectActivityLog({ configFile })
    assert.equal(result.limit, 5)
    assert.equal(result.activities.length, 2)
    assert.equal(result.slow.count, 1)
    assert.equal(result.slow.events[0].event, 'inject_pages')
  } finally {
    if (oldDiag === undefined) delete process.env.HINDSIGHT_DIAG_FILE
    else process.env.HINDSIGHT_DIAG_FILE = oldDiag
    if (oldUsage === undefined) delete process.env.HINDSIGHT_USAGE_FILE
    else process.env.HINDSIGHT_USAGE_FILE = oldUsage
    await rm(dir, { recursive: true, force: true })
  }

  const keys = [
    'speedTipsOpen', 'speedTipsTitle', 'speedTipsClose', 'speedTipsDetected', 'speedTipsMax',
    'speedTipsIntro', 'speedTipInjection', 'speedTipSync', 'speedTipBackground',
    'speedTipTelemetry', 'speedTipColdStart', 'speedTipRetains', 'speedTipQueue', 'speedTipSkillNote',
  ]
  for (const key of keys) {
    const matches = SOURCE.match(new RegExp('\\b' + key + ": '", 'g')) || []
    assert.equal(matches.length, 2, key + ' 应在中英文文案表中各出现一次')
  }
  assert.match(SOURCE, /slowActivityOf\(activityState\.value\)/)
  assert.match(SOURCE, /setSpeedTipsOpen\(true\)/)
  assert.match(SOURCE, /className: 'hsp-recover hsp-speed'/)
  assert.match(SOURCE, /onClick: function \(\) \{ setSpeedTipsOpen\(function \(open\) \{ return !open \}\) \}/)
  assert.match(SOURCE, /hsp-speed\{border-color/)
  assert.match(SOURCE, /slow\.maxMs > 0/)

  // 自动弹窗守卫：旧 host 缺 slow、count 为 0 或非数字都不弹；count > 0 才返回汇总。
  const start = SOURCE.indexOf('function slowActivityOf(')
  const end = SOURCE.indexOf('\n    function rpcErrorMessage(', start)
  assert.ok(start > 0 && end > start, '未找到 slowActivityOf 函数')
  const box = {}
  vm.runInNewContext(SOURCE.slice(start, end) + '\nthis.slowActivityOf = slowActivityOf', box)
  assert.equal(box.slowActivityOf(null), null)
  assert.equal(box.slowActivityOf({}), null)
  assert.equal(box.slowActivityOf({ slow: null }), null)
  assert.equal(box.slowActivityOf({ slow: { count: 0 } }), null)
  assert.equal(box.slowActivityOf({ slow: { count: '1' } }), null)
  const slow = { count: 1, maxMs: 0 }
  assert.equal(box.slowActivityOf({ slow }), slow)
  console.log('ok 5 activityLog slow 汇总、面板自动弹窗与手动入口、中英文文案')
}

console.log('speed-tips: all ok')
