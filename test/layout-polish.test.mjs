// 离线校验面板排版的硬约束：只用主题令牌、布局网格、响应式断点与键盘焦点样式。
// 不启动浏览器、不抓屏、不驱动界面；实际观感仍由用户刷新页面后目视确认。
// 运行：node test/layout-polish.test.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const SOURCE = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const start = SOURCE.indexOf('const CSS = [')
const endMarker = "].join('')"
const end = SOURCE.indexOf(endMarker, start)
assert.ok(start >= 0 && end > start, '未找到内嵌的 CSS 数组')
const literal = SOURCE.slice(start + 'const CSS = '.length, end + endMarker.length)
const sandbox = {}
vm.runInNewContext('this.css = ' + literal, sandbox)
const CSS = sandbox.css

// 用例 1：拼接后的规则括号完整，颜色只由当前 DSH 主题令牌之间或与 transparent 混合派生。
{
  assert.ok(CSS.length > 5000, 'CSS 内容过短')
  const openBraces = (CSS.match(/\{/g) || []).length
  const closeBraces = (CSS.match(/\}/g) || []).length
  assert.equal(openBraces, closeBraces, 'CSS 花括号数量应一致')
  const openParens = (CSS.match(/\(/g) || []).length
  const closeParens = (CSS.match(/\)/g) || []).length
  assert.equal(openParens, closeParens, 'CSS 圆括号数量应一致')
  assert.equal(CSS.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi), null, '不得写死原始颜色值')
  // 与当前 DSH Client 主题服务返回的令牌清单一致。新增颜色只能从这些令牌派生。
  const allowedTokens = new Set([
    '--dsw-alias-bg-base',
    '--dsw-alias-bg-layer-1',
    '--dsw-alias-bg-layer-2',
    '--dsw-alias-bg-overlay',
    '--dsw-alias-border-l1',
    '--dsw-alias-border-l2',
    '--dsw-alias-brand-primary',
    '--dsw-alias-label-primary',
    '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary',
    '--dsw-alias-state-idle-primary',
    '--dsw-alias-state-success-primary',
    '--dsw-alias-state-warn-primary',
    '--dsw-specific-sidebar-fill',
  ])
  const usedTokens = [...new Set([...CSS.matchAll(/var\((--[a-z0-9-]+)/g)].map((match) => match[1]))]
  assert.ok(usedTokens.length >= 8, '排版应复用主题令牌')
  assert.deepEqual(usedTokens.filter((token) => !allowedTokens.has(token)), [], '出现主题清单之外的 CSS 变量')
  assert.ok(CSS.includes('color-mix(in srgb,var(--dsw-alias-brand-primary)'), '强调底色应由品牌令牌混合得到')
  console.log('ok 1 拼接后的 CSS 括号配平，颜色由 DSH 主题令牌之间或与透明色混合派生')
}

// 用例 2：标题区、居中壳层与标签栏有统一的层级，窄屏不会出现被挤压的单行标签。
{
  assert.match(CSS, /\.hsp-root\{height:100%;min-height:0;overflow:auto;box-sizing:border-box;background-color:var\(--dsw-alias-bg-base\);/)
  assert.match(CSS, /\.hsp-shell\{width:100%;max-width:1320px;margin:0 auto;padding:28px clamp\(16px,3\.2vw,36px\) 48px;box-sizing:border-box\}/)
  assert.match(CSS, /\.hsp-head-main\{display:flex;align-items:center;gap:12px;min-width:0\}/)
  assert.match(CSS, /\.hsp-mark\{[^}]*width:42px;height:42px;flex:0 0 42px;[^}]*color:var\(--dsw-alias-brand-primary\)/)
  assert.match(CSS, /\.hsp-title\{font-size:22px;font-weight:600;line-height:1\.3;letter-spacing:-\.01em;margin:0\}/)
  assert.match(CSS, /\.hsp-head-actions\{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:flex-end;padding-top:4px\}/)
  assert.match(CSS, /\.hsp-tabs\{display:flex;gap:4px;[^}]*margin-bottom:20px;overflow-x:auto;max-width:100%;scrollbar-width:none;scroll-padding-inline:16px\}/)
  assert.match(CSS, /\.hsp-tab\{flex:0 0 auto;[^}]*border-radius:8px 8px 0 0;white-space:nowrap;[^}]*transition:color 140ms ease,background-color 140ms ease,border-color 140ms ease\}/)
  const mobile = CSS.slice(CSS.indexOf('@media (max-width:720px){'), CSS.indexOf('@media (max-width:440px){'))
  assert.match(mobile, /\.hsp-title\{font-size:20px\}/)
  assert.match(mobile, /\.hsp-head-actions\{justify-content:flex-start;padding-top:0\}/)
  assert.match(mobile, /\.hsp-select\{max-width:100%\}/)
  console.log('ok 2 标题区有图标与层级，壳层居中，标签栏可横向滚动')
}

// 用例 3：概览主卡片单列、KPI 按 4 → 2 → 1 列收缩；卡片间距保持 18px；两个属性网格按断点换列。
{
  assert.match(CSS, /\.hsp-tiles\{display:grid;grid-template-columns:minmax\(0,1fr\);gap:12px;margin-bottom:18px\}/)
  assert.match(CSS, /\.hsp-kpis\{grid-template-columns:repeat\(4,minmax\(0,1fr\)\)\}/)
  assert.match(CSS, /\.hsp-tile\{min-width:0;padding:14px 16px;[^}]*border-radius:12px;[^}]*background:var\(--dsw-alias-bg-layer-1\)/)
  assert.match(CSS, /\.hsp-tile-v\{font-size:26px;font-weight:600;line-height:1\.2;margin-top:6px;letter-spacing:-\.02em;font-variant-numeric:tabular-nums\}/)
  assert.match(CSS, /\.hsp-credit-total\{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 14px;padding:12px 16px;border-color:color-mix\([^}]*\);background:color-mix\([^}]*\)\}/)
  assert.match(CSS, /\.hsp-credit-total \.hsp-tile-v\{font-size:28px;margin-top:0\}/)
  assert.match(CSS, /\.hsp-credit-total \.hsp-meta\{margin-top:0;margin-left:auto;align-self:center\}/)
  assert.match(CSS, /\.hsp-card\{border:1px solid var\(--dsw-alias-border-l1\);border-radius:14px;[^}]*padding:16px 18px;margin-bottom:18px;box-sizing:border-box\}/)
  assert.match(CSS, /\.hsp-card-stack\{display:grid;grid-template-columns:minmax\(0,1fr\);gap:18px;margin-bottom:18px\}/)
  assert.match(CSS, /\.hsp-card-stack>\.hsp-card\{margin-bottom:0\}/)
  assert.ok(CSS.indexOf('.hsp-cols') < 0, '旧的两列并排容器不应残留')
  assert.match(CSS, /\.hsp-card>\.hsp-card-h::before\{content:"";display:inline-block;width:3px;height:14px;[^}]*background:var\(--dsw-alias-brand-primary\)\}/)
  assert.match(CSS, /\.hsp-field\{display:grid;grid-template-columns:minmax\(88px,112px\) minmax\(0,1fr\);gap:4px 12px;align-items:start;font-size:12px;line-height:1\.65;padding:6px 0\}/)
  assert.match(CSS, /\.hsp-kv-grid\{display:grid;gap:8px;align-items:stretch\}/)
  assert.match(CSS, /\.hsp-kv-grid>\.hsp-field\{display:flex;flex-wrap:wrap;align-items:baseline;gap:3px 6px;min-width:0;padding:8px 10px;border:0;border-radius:10px;background:color-mix\(in srgb,var\(--dsw-alias-bg-base\) 55%,transparent\);font-size:12px;line-height:1\.5;box-sizing:border-box\}/)
  assert.match(CSS, /\.hsp-kv-grid>\.hsp-field\+\.hsp-field\{border-top:0\}/)
  assert.match(CSS, /\.hsp-kv-grid>\.hsp-field>\.hsp-field-k\{flex:0 0 auto;font-size:11px;font-weight:500;line-height:1\.55;letter-spacing:\.01em\}/)
  assert.match(CSS, /\.hsp-kv-grid>\.hsp-field>\.hsp-field-v\{flex:1 1 auto;min-width:0;font-size:12px;line-height:1\.55;font-variant-numeric:tabular-nums\}/)
  assert.match(CSS, /\.hsp-runtime-grid\{grid-template-columns:repeat\(12,minmax\(0,1fr\)\)\}/)
  assert.ok(CSS.indexOf('grid-auto-flow:dense') < 0, '不使用 dense 回填，视觉字段顺序应与 DOM 顺序一致')
  assert.match(CSS, /\.hsp-runtime-grid>\.hsp-field\{grid-column:span 6\}/)
  assert.match(CSS, /\.hsp-runtime-grid>\.hsp-runtime-small\{grid-column:span 3\}/)
  assert.match(CSS, /\.hsp-runtime-grid>\.hsp-runtime-half\{grid-column:span 3\}/)
  assert.match(CSS, /\.hsp-runtime-grid>\.hsp-runtime-full\{grid-column:span 6\}/)
  assert.match(CSS, /\.hsp-stats-grid\{grid-template-columns:minmax\(0,1\.45fr\) max-content max-content minmax\(0,1\.15fr\)\}/)
  assert.match(CSS, /\.hsp-chips\{display:flex;flex-wrap:wrap;gap:6px\}/)
  const fullSpanAt = CSS.indexOf('.hsp-runtime-grid>.hsp-runtime-full{grid-column:span 6}')
  const notFullReset = '.hsp-runtime-grid>.hsp-field:not(.hsp-runtime-full)'
  const ordinaryReset = '.hsp-runtime-grid>.hsp-field:not(.hsp-runtime-full):not(.hsp-runtime-half),.hsp-runtime-grid>.hsp-runtime-small{grid-column:auto}'
  const firstResetAt = CSS.indexOf(notFullReset)
  assert.ok(fullSpanAt > 0 && firstResetAt > fullSpanAt, '断点重置应放在整行规则之后')
  assert.equal((CSS.match(/\.hsp-runtime-grid>\.hsp-field:not\(\.hsp-runtime-full\)/g) || []).length, 2, '两个断点重置都应排除整行字段')
  assert.ok(CSS.indexOf('.hsp-runtime-grid>.hsp-field,.hsp-runtime-grid>') < 0, '不得用未排除整行字段的通用 auto 覆盖配置文件跨度')
  assert.ok(CSS.indexOf('grid-column:span 6}') >= 0 && fullSpanAt > CSS.indexOf('.hsp-runtime-grid>.hsp-field{grid-column:span 6}'), '整行规则应在基础半行规则之后')
  const wide = CSS.slice(CSS.indexOf('@media (max-width:1280px){'), CSS.indexOf('@media (max-width:820px){'))
  assert.match(wide, /\.hsp-stats-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}\}/)
  assert.equal(wide.indexOf('hsp-runtime-grid'), -1, '1280px 断点只收窄记忆统计，不改变单列卡片与运行形态两行网格')
  const tablet = CSS.slice(CSS.indexOf('@media (max-width:820px){'), CSS.indexOf('@media (max-width:720px){'))
  assert.match(tablet, /\.hsp-runtime-grid\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/)
  assert.ok(tablet.includes(ordinaryReset), '≤820px 重置普通字段，排除整行与 API 半行字段')
  assert.ok(tablet.indexOf('.hsp-runtime-half{grid-column:span 2}') > tablet.indexOf(ordinaryReset), '≤820px 的 auto 重置特异性不得压过 API 两行跨度')
  assert.match(tablet, /\.hsp-runtime-grid>\.hsp-runtime-half\{grid-column:span 2\}/)
  assert.ok(tablet.indexOf('.hsp-runtime-full{grid-column:1 / -1}') > tablet.indexOf(ordinaryReset), '≤820px 配置文件重新占整行')
  const mobile = CSS.slice(CSS.indexOf('@media (max-width:720px){'), CSS.indexOf('@media (max-width:440px){'))
  assert.match(mobile, /\.hsp-kpis\{grid-template-columns:repeat\(2,minmax\(0,1fr\)\)\}/)
  const narrow = CSS.slice(CSS.indexOf('@media (max-width:440px){'), CSS.indexOf('@media (prefers-reduced-motion:reduce){'))
  assert.match(narrow, /\.hsp-kpis\{grid-template-columns:minmax\(0,1fr\)\}/)
  assert.match(narrow, /\.hsp-stats-grid\{grid-template-columns:minmax\(0,1fr\)\}/)
  assert.match(narrow, /\.hsp-runtime-grid\{grid-template-columns:minmax\(0,1fr\)\}/)
  assert.ok(narrow.includes(notFullReset + ',.hsp-runtime-grid>.hsp-runtime-half{grid-column:auto}'), '≤440px 重置普通字段与 API 跨度但保留配置文件整行')
  assert.match(narrow, /\.hsp-card\{padding:15px 14px;border-radius:12px\}/)
  assert.match(narrow, /\.hsp-field\{grid-template-columns:minmax\(0,1fr\);gap:2px\}/)
  console.log('ok 3 概览主卡片单列、KPI 按 4→2→1 列响应，两个紧凑属性网格按断点换列')
}

// 用例 4：两个数据表的内部滚动、列宽分配与交互焦点均由样式约束。
{
  assert.match(CSS, /\.hsp-activity-section\{margin-top:20px;padding-top:12px;border-top:1px solid var\(--dsw-alias-border-l1\)\}/)
  assert.match(CSS, /\.hsp-activity-scroll\{max-width:100%;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin\}/)
  assert.match(CSS, /\.hsp-activity-list\{display:block;min-width:680px\}/)
  assert.match(CSS, /\.hsp-credit-scroll\{max-width:100%;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;padding-bottom:2px\}/)
  assert.match(CSS, /\.hsp-credit-list\{display:block;min-width:500px\}/)
  assert.match(CSS, /\.hsp-activity\{[^}]*grid-template-columns:max-content minmax\(160px,1fr\) max-content minmax\(140px,1fr\);column-gap:32px;[^}]*align-items:center\}/)
  assert.match(CSS, /\.hsp-credit-row\{[^}]*grid-template-columns:minmax\(150px,1fr\) max-content max-content max-content max-content;column-gap:18px;[^}]*align-items:center\}/)
  assert.match(CSS, /\.hsp-credit-head\{[^}]*padding-top:2px;padding-bottom:6px;border-bottom:1px solid var\(--dsw-alias-border-l2\)\}/)
  assert.match(CSS, /\.hsp-activity:hover\{background:color-mix\(in srgb,var\(--dsw-alias-brand-primary\) 4%,transparent\)\}/)
  assert.match(CSS, /\.hsp-credit-row:not\(\.hsp-credit-head\):hover\{background:color-mix\(in srgb,var\(--dsw-alias-brand-primary\) 4%,transparent\)\}/)
  assert.match(CSS, /\.hsp-btn:focus-visible,\.hsp-tab:focus-visible,\.hsp-link:focus-visible,\.hsp-select:focus-visible,\.hsp-input:focus-visible,\.hsp-number:focus-visible,\.hsp-toggle:focus-visible\{outline:2px solid color-mix\(in srgb,var\(--dsw-alias-brand-primary\) 60%,transparent\);outline-offset:2px\}/)
  const sharedFocusAt = CSS.indexOf('.hsp-btn:focus-visible,.hsp-tab:focus-visible')
  const tabFocusAt = CSS.indexOf('.hsp-tab:focus-visible{outline-offset:-2px}')
  assert.ok(sharedFocusAt >= 0 && tabFocusAt > sharedFocusAt, '标签获得独立的内描边覆盖，避免被滚动容器裁切')
  assert.match(CSS, /@media \(prefers-reduced-motion:reduce\)\{\.hsp-btn,\.hsp-tab,\.hsp-pagecard-h\{transition:none\}\}/)
  console.log('ok 4 两张表各有内部滚动与对齐轨道，标签焦点内描边、悬停与减少动效规则齐备')
}

// 用例 5：标签由内部操作切换后，把当前激活标签滚入标签栏可视区；缺少布局环境时安全跳过。
{
  const startAt = SOURCE.indexOf('function revealActiveTab(')
  const endAt = SOURCE.indexOf('\n    function fmtDuration(', startAt)
  assert.ok(startAt > 0 && endAt > startAt, '未找到 revealActiveTab 辅助函数')
  const sandbox = {}
  vm.runInNewContext(SOURCE.slice(startAt, endAt) + '\nthis.revealActiveTab = revealActiveTab', sandbox)
  let selector = ''
  let options = null
  const active = { scrollIntoView(value) { options = value } }
  const nav = { querySelector(value) { selector = value; return active } }
  sandbox.revealActiveTab(nav)
  assert.equal(selector, '.hsp-tab-on')
  assert.equal(options.block, 'nearest')
  assert.equal(options.inline, 'nearest')
  assert.doesNotThrow(function () { sandbox.revealActiveTab(null) })
  assert.doesNotThrow(function () { sandbox.revealActiveTab(undefined) })
  assert.doesNotThrow(function () { sandbox.revealActiveTab({}) })
  assert.doesNotThrow(function () { sandbox.revealActiveTab({ querySelector() { return null } }) })
  assert.doesNotThrow(function () { sandbox.revealActiveTab({ querySelector() { return {} } }) })
  assert.match(SOURCE, /ref: tabsRef/)
  assert.match(SOURCE, /React\.useEffect\(function \(\) \{\r?\n\s+revealActiveTab\(tabsRef\.current\)\r?\n\s+\}, \[tab\]\)/)
  console.log('ok 5 激活标签切换后滚入可视区，缺失布局环境时安全跳过')
}

console.log('layout-polish: all ok')
