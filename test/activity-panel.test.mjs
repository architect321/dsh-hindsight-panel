// 离线验证面板接线：检查 client 半把「最近活动」与「设置」接到了正确 RPC。
// 不抓屏、不驱动界面；渲染由真实浏览器完成，这里只锁住静态接线不回退。
// 运行：node test/activity-panel.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

function loadDefinition() {
  let loaded = null
  const sandbox = {
    console,
    document: { visibilityState: 'visible', addEventListener() {}, removeEventListener() {} },
    setTimeout,
    clearTimeout,
    setInterval: () => ({}),
    clearInterval() {},
    window: { __ModuleLoader__: { load(definition) { loaded = definition } } },
  }
  vm.runInNewContext(SOURCE, sandbox, { filename: 'client.js' })
  return loaded
}

// 用例 1：插件声明没变，client 仍能被模块加载器接住。
{
  const loaded = loadDefinition()
  assert.equal(loaded.id, 'dsh-hindsight-panel')
  console.log('ok 1 插件声明保持不变')
}

// 用例 2：设置页签的文案、1–30 数字输入、保存按钮与 RPC 接线齐全。
{
  assert.match(SOURCE, /tabsSettings: '设置'/)
  assert.match(SOURCE, /tabsSettings: 'Settings'/)
  assert.match(SOURCE, /min: 1,\s*max: 30/)
  assert.match(SOURCE, /call\('savePanelSettings', \{ activityLogLimit: Math\.trunc\(parsed\) \}\)/)
  assert.match(SOURCE, /tabButton\('settings', t\('tabsSettings'\)\)/)
  assert.match(SOURCE, /call\('panelSettings'\)/)
  console.log('ok 2 设置页签接线与 1–30 范围')
}

// 用例 3：概览活动卡片读取 activityLog 并渲染触发时间与时长；无 ms 显示占位。
{
  assert.match(SOURCE, /props\.activity/)
  assert.match(SOURCE, /call\('activityLog'\)/)
  assert.match(SOURCE, /activity\.value\.activities\.map/)
  assert.match(SOURCE, /fmtDuration\(item\.durationMs, t\)/)
  assert.match(SOURCE, /title: item\.at/)
  assert.match(SOURCE, /function fmtDuration/)
  assert.match(SOURCE, /recentActivity: '最近活动'/)
  console.log('ok 3 最近活动卡片接线与触发时间/时长展示')
}

console.log('全部通过')
