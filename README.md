<p align="center">
  <img alt="Hindsight 记忆洞察" src="docs/assets/logo.svg" width="200">
</p>

<h1 align="center">Hindsight 记忆洞察</h1>

<p align="center">
  <a href="https://opensource.org/licenses/MIT"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-yellow.svg"></a>
  <a href="https://github.com/deepseek-ai"><img alt="Platform: DeepSeek Harness" src="https://img.shields.io/badge/Platform-DeepSeek%20Harness-4F7CFF"></a>
  <img alt="Hindsight memory" src="https://img.shields.io/badge/Hindsight-memory-8B5CF6">
</p>

`dsh-hindsight-panel`：在左侧栏点「Hindsight 记忆洞察」图标，主区打开整页，观测本机 `hindsight-coding-agents` 插件到底记住了什么、放在哪里，并处理需要人工决定的异步整理任务。只读——不改写、不删除任何记忆。

## 快速开始

### 安装

本仓以 DSH 插件包形式发布：`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，`dsh.client` 声明 web 平台入口；不发布到 npm。

挂到 profile 的方式：在 profile 的 `package.json` 里把本仓加成依赖，然后在「插件」里启用。

```json
"dsh-hindsight-panel": "link:<本仓路径>"
```

前置条件：本机已装 `hindsight-coding-agents`（记忆库本体）并有可用的 Hindsight 守护进程；面板不调用模型，不需要为它配置模型路由。

生效方式：client 侧改动刷新页面（Ctrl+R）即可；host 侧（`lib/index.js`）的改动要重启 DSH，或在「插件」里把本插件关闭再打开（触发 profile 重组）。

离线测试：`node test/status-dot.test.mjs`、`node test/credit-usage.test.mjs`、`node test/credit-retry.test.mjs`、`node test/bank-usage.test.mjs`、`node test/activity-log.test.mjs`、`node test/activity-panel.test.mjs`、`node test/credit-bank-order.test.mjs`、`node test/host-autostart.test.mjs`、`node test/speed-tips.test.mjs`、`node test/layout-polish.test.mjs` 与 `node test/tab-scope.test.mjs`（装了 npm 的机器也可 `npm test`，它按顺序跑这十一条命令；只用 node，不需要浏览器或额外依赖）。前三条覆盖状态标点、引用率口径与 host 侧滞后时引用率卡片的自愈；第四条覆盖按 bank 的存储与 token 解析、查询只读性，以及五列表格与跨行对齐；第五条覆盖最近活动的条数边界、时间倒序、时长空值与配置写入保护；第六条覆盖面板挂载调用新 RPC、旧 host 失败重试、「未知的 RPC 端点」转成可操作提示，以及概览主卡片单列纵向排列且每行仅一份卡片的顺序（运行形态在上、引用率在下）；第七条覆盖引用率卡片按 bank 的记忆更新时间从新到旧排序（包含只在存储列出现的 bank、部分字段缺失、时间相同与全部缺失四种情况）；第八条覆盖 host 侧插件加载即自检拉起（延时开关与裁剪、已健康不拉起、冷启动探测到就绪、启动失败 / 端口被占 / 远程模式、最多 5 次探测的上限、卸载中止，以及 `apply` 是否按开关注册延时任务）；第九条覆盖速度优化建议（慢事件的阈值、时间窗口与条数上限，`skills/hindsight-speed/SKILL.md` 的解析与注册，`activityLog` 返回的慢事件汇总，以及面板自动弹窗、手动入口和中英文文案）；第十条覆盖排版约束（CSS 括号配平且颜色由 DSH 主题令牌之间或与透明色混合派生、居中壳层与标题图标、KPI 4 → 2 → 1 列响应式网格、概览主卡片单列栈且每行一份、引用率合计横条、运行形态宽屏两行并随断点换列、卡片间距 18px、两张表的内部滚动与列轨道、键盘焦点与减少动效规则）；第十一条覆盖页签范围（只保留概览、记忆、整理，文档、存储、页面与设置页签及其独占文案、state、RPC 与页面摘要不再出现，概览的文档 KPI、存放位置卡与「最近活动」卡头显示次数控件仍保留）。

插件配置默认读 `~/.hindsight/coding-agent.json`，与编码代理插件读同一个文件；可用 `HINDSIGHT_CONFIG` 指向别处。

### 侧栏入口

- 与「诊断画布」（`dsh-sleuth-canvas`）同一套注册方式：`sidebar.panellist` 注册一行图标（id `hindsight-memory`，`order: 40`，label 取「Hindsight 记忆洞察」），`main` 的 keyed 槽注册同一 id 的整页组件；选中侧栏这一行就渲染这一页，不再占用会话视图的页签。
- **状态标点**：图标右上角有一个圆点，表示记忆库当前能不能用——绿 = `/health` 可达且返回 healthy、数据库可用；红 = 不可用（守护进程没起、请求超时、数据库断开等）；灰 = 还没拿到结果（刚打开 DSH 的第一次探测，或 host 侧太旧、没有 `probe` 接口）。悬停图标会显示原因与延迟（如 `记忆库不可用 · fetch failed · ECONNREFUSED 127.0.0.1:9077`）。client 侧每 30 秒调用一次 host 的 `probe`（只请求 `/health`，3 秒超时），页签重新可见时立刻补测；面板的概览加载成功与「自检并拉起」成功后也会把同一结论写进这个标点，所以恢复后不必等下一次轮询。标点只反映**服务**健康，不代表库里有内容——新建的空库检索为空是正常现象，不会因此变红。
- 若侧栏里的入口不想看了：行内 unpin（「更多」菜单）只隐藏图标，页面注册不受影响；彻底移除要改 `lib/client.js` 里的这段注册。
- client 侧改动只需刷新页面（Ctrl+R）；host 侧（`lib/index.js`）的改动仍需重启 DSH 或在「插件」里关闭再打开本插件。

## 页签

- **整体排版（0.12.0 起，0.12.1 收紧概览卡片，0.14.0 改单列）**：页面在最大宽度 1320px 的居中壳层内排版，标题区有主题色记忆库图标与操作按钮，标签栏在窄屏可横向滚动，切换标签后会把当前标签滚入可视区。所有颜色都由 DSH 主题令牌之间或与 `transparent` 的 `color-mix` 派生，浅色与深色主题共用同一套样式；按钮、下拉框、输入框与数字框统一为 8px 圆角，键盘焦点有统一描边（标签栏用内描边避免被滚动容器裁切），并遵守 `prefers-reduced-motion`。概览顶部的四个 KPI 指标块是小型汇总指标，不属于下方的内容卡片，仍按视口宽度从 4 列收缩为 2 列（≤720px）与 1 列（≤440px）；卡片标题左侧带品牌色标记。
  - **紧凑属性网格（0.12.1 起）**：「运行形态」与「记忆统计」的标签和值同行排列、放不下时换行，每格保留 8px/10px 内边距与 10px 圆角，宽屏充分利用横向空间。运行形态在宽屏用 12 轨网格排成两行（模式 / 健康状态 / 插件禁用；库命名模板 / API / 配置文件），≤820px 改为两列（API 与配置文件各占整行），≤440px 单列；记忆统计的四项摘要横排一行，≤1280px 两列、≤440px 单列。0.14.0 起「运行形态」「引用率」在 `.hsp-card-stack` 中单列纵向排列，每行只保留一份主内容卡片，不再留有并排空档；顶部四个 KPI 指标块单独按 4 → 2 → 1 列排列，不参与主卡片单列。卡片内边距为 16px/18px，卡片间距保持 18px，存放位置等普通字段仍用标签 / 值两列网格对齐。浅色与深色主题下的实际观感需刷新页面后目视确认。
- **概览**：记忆库（bank）、运行形态（daemon / API 地址 / 健康状态 / 配置文件）与引用率（自上而下单列，每行仅一份卡片）、「记忆统计」与「最近活动」合并卡片（不设总标题）、数据库位置；顶部有「自检并拉起」按钮。合并卡片上半部是事实与观察统计，下半部是最近活动。「整理操作」一行显示**去重后**的待处理/失败/处理中数量（与「整理」页同源），并带「查看整理操作 →」跳转。
  - **引用率**：在调用过检索工具（`hindsight_search_pages` / `hindsight_list_pages` / `hindsight_read_page` / `hindsight_reflect`，以及改名前的 `*_knowledge_pages` 旧名）的轮次里，回复明确引用 hindsight（"From Hindsight memory"）的比例。口径与 `hindsight-coding-agents stats` 的 credit rate 一致：保存类工具（`ingest_document` / `capture_initiative`）与空调用不算分母；同一 `(harness, session, turn)` 在 `usage.jsonl` 与轮转文件里只取最后一条。卡片先给「全部合计」的引用率与 `引用轮次 / 检索轮次`，再按 bank 列出「按 bank 指标」。数据源是本机 `~/.hindsight/coding-agents-logs/usage.jsonl`（可用 `HINDSIGHT_USAGE_FILE` 改路径），缺失或解析失败时显示空态，不影响面板其余部分。host 侧在 DSH 启动时加载；若打开面板时 host 还没有 `creditUsage` 接口（插件刚更新、DSH 未重启），卡片会在 1.5 秒后自动重试两次——插件在「插件」里关开一次后卡片即可自愈，无需刷新整页。「按 bank 指标」是一张五列表格（bank、引用率、引用 / 检索轮次、本地存储、token）：bank 列占用剩余宽度并自动换行，四个数值列右对齐并使用等宽数字，列间距 18px；跨行对齐用共享五列网格与 subgrid 实现（与最近活动同一套做法，不支持 subgrid 时退回每行独立、使用相同轨道定义的网格，列宽按各行内容计算，不再跨行对齐）；行序按该 bank 记忆最近一次更新的时间从新到旧（取概览 `banks` 的 `lastWriteAt`，即上游字段 `last_write_at`；该字段缺失或不可解析时依次退到 `lastDocumentAt`、`createdAt`；取不到时间的 bank 排在最后并保持 host 侧原顺序）；卡片在概览中占满整行，位于「运行形态」下方；「全部合计」用单行横条展示，引用率靠左、`引用轮次 / 检索轮次` 明细靠右并在窄屏换行；表格最小宽 500px，放不下时只在卡片内部横向滚动，不撑开整页。本地存储由 host 通过 pg0 自带的 `psql` 只读查询嵌入式 PostgreSQL，按 `pg_column_size` 汇总该 bank 的数据量（白名单内带 `bank_id` 的表，外加两张关联表；不含索引与公共附件文件表）；token 取 `llm_requests` 表的 `total_tokens` 累计——Hindsight 会按保留期清理这张表，卡片底部会标出保留期。只在 daemon 模式下可用；远程 API 模式、旧 host 或本地数据库不可用时这两列显示占位符「—」，卡片底部给一条原因说明。数据库里有、但没有检索轮次的 bank 也会出现在表格里，引用率与轮次显示「—」。
  - **最近活动**（与「记忆统计」同卡片，位于其下半部）：按触发时间倒序列出 Hindsight 插件最近的活动，每条显示活动类型（如 `retain_ok`、`reflect_failed`、`inject_unchanged`、`pages_ok`、`session_start`）、触发时间、消耗时长与所属 bank 名称。bank 列按以下顺序取值：事件自带的 `bank` 字段 → `usage.jsonl` 里同一 `session` 的 `bank` → 5 秒内相邻事件唯一指向的 bank；都没有时显示「—」。没有 `ms` 字段的事件时长显示「—」。四列均左对齐、列间距 32px：时间与时长列按内容宽度，活动名与 bank 列占用剩余宽度并可换行，并用共享网格让各列跨行对齐。列表最小宽 680px，放不下时只在合并卡内部横向滚动；统计区与活动区之间用分隔线和 20px 上留白区分。活动跨所有 bank 合并，不受顶部 bank 下拉影响。数据源是本机 `~/.hindsight/coding-agents-logs/diag.jsonl`（及轮转 `.1`，可用 `HINDSIGHT_DIAG_FILE` 改路径），显示次数默认 15，可在概览「最近活动」卡头改为 1–30；保存后写入配置文件 `panel.activityLogLimit`，概览随即按新次数重新读取，只影响本面板展示，不改动任何记忆内容。旧版 host 还没有 `panelSettings` / `savePanelSettings` 接口时：读取会像其他新 RPC 一样重试两次，保存失败则直接给出与「最近活动」一致的重启提示（保存路径不重试，避免重复写入）。若 host 侧尚未加载 `activityLog` 等新接口，重试两次后显示「请重启 DSH 或在『插件』里关闭再打开本插件」的可操作提示，不再显示原始错误串。
- **记忆**：按类型（observation / world / experience）与关键字分页浏览事实，显示写入时间、标签与状态。
- **整理**：Hindsight 异步任务队列（会话回写、记忆整理、页面刷新）。顶部显示队列数量（失败 / 待处理 / 处理中）与其中需要你处理的条数；只列出**需要用户处理**的任务，可直接重试、取消或删除任务记录；无需用户处理的任务只写入日志，不在这里显示。日志路径可在卡片里复制。
- **已移除「文档」与「存储」页签（0.13.0 起）**：文档页只列截断的短 id、写入时间、字符数与记忆单元数，读不到正文也定位不到会话，文档总数仍在概览 KPI；存储页列的是日志文件清单、安装目录等运维路径，概览已显示数据库位置与大小、配置路径和 API，自检失败时也会列出日志路径与尾部内容。保留的「记忆」回答记住了什么，「整理」处理需要人工决定的任务。没有改为给文档页补正文预览，也没有把日志路径并入概览：来源正文追溯属于低频核对，Hindsight 的 `GET /v1/default/banks/{bank}/documents/{id}` 仍可取到 `original_text`，会话原文也在 DSH 会话记录里；日志路径在自检失败卡与「整理」页仍可见，无需为此保留一个页签。
- **已移除「页面」与「设置」页签（0.15.0 起）**：页签只保留概览、记忆、整理。原「页面」页签的 5 张固定页在本工作区从未播种，卡片长期只显示「页面还没有正文」的占位；同一页签下另有 2 张有正文的举措页（「概览页 hindsight 引用率指标」「概览页最近活动记录模块」），也随页签不再展示。原「设置」页签的唯一控件只读写本机配置文件，内容不来自记忆库，切换 bank 或记忆库更新都不会变化。没有改为给固定页补播种，也没有在概览保留页面清单：上游在本工作区不播种固定页，补播种要为面板新增一条上游写入路径，且不能保证页面有正文；在概览列页面只是把空占位换个位置。也没有取消可调条数：显示次数控件已迁到概览「最近活动」卡头（1–30，默认 15），`panelSettings` / `savePanelSettings` RPC 与 `panel.activityLogLimit` 配置项保留。页面仍在 Hindsight，可由 agent 的 `hindsight_search_pages` / `hindsight_list_pages` / `hindsight_read_page` 工具查看；面板不再展示页面内容及其摘要，也不再调用模型。

## 整理操作的判定与日志

「整理」页读取 `GET /v1/default/banks/{bank}/operations`（failed / pending / processing 各取最近 100 条，`exclude_parents=true` 去掉批量任务的主记录去重；有失败项时再分页读取 completed 历史用于判断“是否已被后续任务取代”，最多 5 页），按下面规则分流：

| 情况 | 处理 |
| --- | --- |
| 失败，且之后没有同一文档/页面的成功或进行中任务 | **需要处理**：可「重试」重新排队，或「删除记录」清理 |
| 失败，但之后同一目标已有成功或进行中的任务（superseded） | 无需处理，写日志 |
| 失败，但更早的完成记录未纳入检查、无法确认是否已被取代 | **需要处理**：只提供「删除记录」，避免重试造成重复写入 |
| 处理中且 15 分钟内没有进度心跳 | **需要处理**：可「取消任务」（同时清掉崩溃 worker 遗留的 processing） |
| 待处理、排队中或已排期（`next_retry_at` 在未来） | 无需处理，写日志 |
| 待处理超过 1 小时仍未开始 | **需要处理**：提示先「自检并拉起」，可「取消任务」 |

- 为避免“重试老失败任务”造成重复写入：同一 document / mental model 之后已有成功或进行中的任务时，旧失败记录判定为 superseded，只记日志。completed 历史按页读取到最老的失败项为止（最多 500 条）；没覆盖到的失败项标记为“无法确认”，不允许重试。
- 无需处理的项每条写一行 JSONL 到 `~/.hindsight/profiles/<daemonProfile>.panel-operations.log`：在**打开/刷新「整理」页拉取时写入**，同进程内按 `bank + 任务 id + 状态 + 更新时间` 去重，反复刷新不会重复追加；任务操作（retry / delete / cancel）也记一行 `event: "action"`，并在动作前读取任务详情，把任务类型、状态、文档与原始错误一起留下作为审计。
- 「记忆统计」里的整理操作数量不再直接取 `/stats` 的 `pending_operations` / `failed_operations`（那里把批量任务的主记录和子记录各算一次，会出现“失败 10”而实际只有 5 个任务），而是和「整理」页一样用 `exclude_parents=true` 的任务列表计数；两个页面的数字因此一致。`/stats` 的原始计数只在 operations 接口不可用（旧版 Hindsight）时兜底。
- 没有需要处理的项时，页面会结合队列数量直接说明原因（“队列中的 N 项任务会自动完成，或已被后续任务取代”），避免出现“待处理 1”与“没有需要你处理的任务”并列造成的语义冲突；队列本身为空时显示“当前没有排队、处理中或失败的整理任务”。
- 这些操作只作用于异步任务队列，不会删除任何记忆、页面或文档；「删除记录」仅删除终态任务行。重试会重新抽取同一份内容，可能重复写入事实；取消后该任务不会再自动执行。

## 自检与拉起

DSH 启动后，`hindsight-coding-agents` 插件在会话启动时才 spawn `daemon-start.js`；本地嵌入模型和重排模型从 `HF_HOME` 缓存加载，冷启动实测要 90–130 秒 API 才就绪。面板打开时如果 API 还不可用，会**每 5 秒自动探测一次**，就绪后自动刷新。

**插件加载时会自动拉起（0.10.0 起）**：host 侧在 `apply` 里挂一个延时任务，默认 3 秒后读配置并先探一次 `/health`；不健康才发起 `selfCheck({ start: true })`，由它 spawn 已安装插件里的 `daemon-start.js`，之后最多再探测 5 次、间隔 30 秒（共 150 秒，覆盖 90–130 秒冷启动），取到就绪或次数用完即结束。拉起失败直接结束、不重开进程、不常驻轮询，下一次 DSH 启动再试。DSH 一启动就把守护进程带起来，不必等用户打开面板或发出第一条消息。只在 `serverMode` 为 `daemon` 时执行，配置文件缺失或 `disabled: true` 时跳过；插件卸载时清掉初始定时器并中止等待循环（已在执行的 `selfCheck` 不打断）。面板页自检与插件加载自检共用同一套 pid / 启动标记判定，并在本插件进程内串行化 spawn：两者同时到达时只会有一次真正拉起，另一次得到「启动中」。会话启动的拉起由 `hindsight-coding-agents` 插件自己发起，不共享这个串行化守卫。

在插件配置里关闭或调整延时：

```yaml
# cordis.patch.yml，本插件的 insert 项里
config:
  autoStart: true        # false 时不在插件加载时拉起，只保留面板按钮与页面自愈
  autoStartDelayMs: 3000 # 0–60000，默认 3000
```

**面板打开时会自动拉起（0.4.5 起）**：守护进程由启动器以 detached 方式拉起，DSH 退出不会带走它（2026-12-06 实测：重启 DSH 后同一 pid 的 `/health` 仍 healthy）；它只在被 kill、崩溃或电脑重启后消失，那段时间面板会显示「不可用」。所以面板在概览加载后发现 API 不可用时，会等 6 秒后自己跑一次「自检并拉起」（每次打开面板最多一次）；如果发现守护进程已经在启动（例如插件刚在会话启动时拉起的），就只跟随等待、不再重复 spawn。恢复过程会显示在自检卡片里（「启动中… 已等待 Ns」→「记忆库已恢复」）。

顶部「自检并拉起」按钮提供手动兜底：

1. 检查配置文件、`/health`、pg0 数据目录与守护进程 pid；
2. API 不可用时，以离线模式（`HF_HUB_OFFLINE=1`、`TRANSFORMERS_OFFLINE=1`）spawn 已安装插件里的 `dist/daemon-start.js --harness dsh`（插件包目录从 profile 的 `node_modules` 自动定位）。启动器把进度写进 `~/.hindsight/coding-agents-logs/plugin.log` 的 `[hindsight:daemon.start]` 行；被 spawn 时的 stdout/stderr 才写到 `~/.hindsight/profiles/<daemonProfile>.panel-start.log`（node 崩溃时才非空）；
3. 每 3 秒轮询，最长 15 分钟；恢复后自动刷新概览与统计，并在自检卡片里显示最新检查项。等待超时后卡片会列出 `plugin.log` 的启动行、`<daemonProfile>.log` 与 `panel-start.log` 的最新内容——不要再让「启动超时」成为唯一线索。

冷启动耗时构成（2026-12-05 20:34 实测，从 spawn 到 `/health` 就绪共 90 秒）：`uvx` 解析工具环境并起 Python 约 27 秒；Python 导入到 LLM 客户端就绪约 15 秒；REST / MCP 装配约 7 秒；验证 LLM 连接与启动嵌入式 PostgreSQL 约 2 秒；导入 torch / sentence-transformers 到嵌入与重排模型初始化约 35 秒（冷页缓存时见过 65 秒）；模型加载约 3 秒；数据库迁移与 worker 启动约 2 秒。其中约 62 秒来自上游启动链路（`uvx` 环境解析与 torch 导入），插件侧只能把这段等待提前到 DSH 启动，不能压缩它；能压缩它的手段是复用已运行的守护进程、固定 `embedVersion` 或 `embedPackagePath` 避免每次重新解析环境。

启动前会检查 `~/.hindsight/profiles/<daemonProfile>.pid` 和本插件的启动标记；如果检测到守护进程已经在启动，只显示「启动中」，不会重复拉起。判断 pid 时不仅看进程是否存活，还会：

- 用 `tasklist` 核对镜像名：pid 被 Windows 复用给无关进程（比如某个 `chrome.exe`）时，不会再把状态误判成「启动中」而一直不拉起；
- pid 文件超过 30 分钟仍未就绪时按已卡住处理，允许重新拉起；
- 端口已监听但 `/health` 不健康时（API 进程还在、它启动的嵌入式数据库已经断开），**不会**再起一个抢端口的进程，而是直接提示先停掉占用端口的进程。

拉起时会给 `daemon-start.js` 带上 `HINDSIGHT_EMBED_DAEMON_STARTUP_TIMEOUT=1800`（已显式设置的环境变量优先）。embed CLI 默认只等 180 秒：首次启动若需要下载 `hindsight-api` 依赖（数百 MB、慢网下要十几分钟），180 秒一到就把下载中的进程杀掉，缓存永远装不完——于是每次点「自检并拉起」都在重复下载、重复失败。把等待上限抬高后，第一次能装完，之后启动恢复为 40 秒左右。

> 启动变慢/失败的一个常见原因：机器重启后 Hugging Face Hub 不可达，嵌入模型初始化会卡在 Hub 重试。`~/.hindsight/profiles/<daemonProfile>.env` 里的 `HF_HUB_OFFLINE=1` / `TRANSFORMERS_OFFLINE=1` 让模型直接从缓存加载；本插件手动拉起时也会显式带上这两个变量。
>
> 另一个常见原因是直连 PyPI 太慢。需要时可以在本插件配置里指定 PyPI 镜像（只影响拉起时的 uv 下载）：
>
> ```yaml
> # cordis.patch.yml，本插件的 insert 项里
> config:
>   uvIndex: https://mirrors.aliyun.com/pypi/simple/
> ```
>
> 注意：uv 的 tool 环境会按解析设置缓存，切镜像会让缓存重建一次；同一台机器上最好固定用一个镜像，或者不用。

## 速度优化建议与 skill

本仓库自带 agent skill `skills/hindsight-speed/SKILL.md` 与详细记录 `skills/hindsight-speed/references/optimization-plan.md`。host 侧在加载本插件时，如果 DSH 提供 `skills` 服务，会通过 `ctx.inject(['skills'], …)` 拿到注入上下文并调用 `skills.register`，把 `hindsight-speed` 注册为 runtime skill（`source: bundled`）。用户说「Hindsight 慢」「首轮等待久」「记忆注入慢」「TTFT 偏高」时，agent 可以加载这个 skill，按只读排查步骤给出优化项与代价。注册的是文件里的 skill 正文，不改变面板的只读边界。

面板在概览加载 `activityLog` 时，host 会汇总最近 24 小时、最近 50 条关键检索/注入事件（`inject_*` / `pages_*` / `reflect_*` / `recall_*`）：有事件耗时达到 2 秒或名字以 `_failed` 结尾时，`activityLog` 返回的 `slow` 字段给出慢事件数量、最大耗时与最近列表。client 侧在 `slow.count > 0` 时自动弹出可关闭的「Hindsight 速度优化建议」卡片；顶部「速度优化建议」按钮可随时打开。同一面板会话只自动弹出一次，关闭后不再自动弹出。卡片只展示建议，不修改任何 Hindsight 配置，也不写任何记忆。

建议项与 `skills/hindsight-speed/SKILL.md` 保持一致：

- 自动注入保持 `autoInject: "pages"` 与 `injectTimeoutMs: 7000`。`pages` 是纯检索，7 秒预算让新会话首轮在 1–3 秒内拿到真实记忆；实测把超时降到 2000 毫秒时，8 个新会话中有 7 个只注入页面说明，没有 `<hindsight_memory>`。
- 首轮保持同步等待。把 `preStep` 改成最多等 500 毫秒并后台刷新能让首 token 降到约 1 秒，但首轮会缺自动记忆；用户要求保留首轮记忆后，源码与运行时改动已回退。要提速只能缩短检索本身的耗时。
- 后台整理并发保持 `defaultBankConfig.consolidation_llm_parallelism: 2`；日志仍见 15–50 秒的 `consolidation` / `retain_extract_facts` 调用时，再考虑降到 1、减少批量或给后台任务换更快的模型 / 降低 reasoning effort，代价是整理与写入变慢。
- 先补只读打点：在 `hindsight-coding-agents` 的 `diag.jsonl` 给 `inject_ok` / `inject_unchanged` 补 `ms`，并记录 preStep 总耗时、来源与 session；DSH 内置 TTFT 只统计 `step/start → 首 token`，看不到 preStep 与排队。
- 守护进程冷启动约 90–130 秒。保持它常驻，依赖本插件加载时的自动拉起与 Hindsight 插件会话启动时的拉起；服务未就绪时界面显示「启动中」，不要在首轮直接跳过记忆注入。
- `maxParallelRetains` 暂不调整（默认 10）。它控制后台 retain / deepen 并发，不是首轮等待的根因；下调会拖慢写入与历史补全、让积压更久，并让退出时未完成的 `flush` 更容易被截断。只有 pages 检索持续慢、出现 429 或 retain 积压时，再降到 4–6 并同时观察队列长度与失败率。
- 轮次排队（`agent/inbox/spliced → turn/start`）属于 DSH 调度，上一轮仍在运行时新消息会等待它结束；这部分不计入 Hindsight，也不是模型首 token。
- 保持当前 deepseek-flash 模型；历史 p99 长尾来自旧 kimi 或 327k 输入长度的大上下文。需要进一步降上下文时可裁剪首轮注入的 preamble 或页面数量（当前约 6670 字符），代价是记忆召回与工具引导效果可能下降。

不做的项：不把 `preStep` 改成后台异步注入，不把 `injectTimeoutMs` 降到 2000，不在缺少观测时降低 `maxParallelRetains`，不单纯调大 `reflectTimeoutMs`（当前已不走 reflect 合成），也不把本面板改成可写插件。每一项的实测代价见 `skills/hindsight-speed/references/optimization-plan.md`。

## 数据来源

- 配置：`~/.hindsight/coding-agent.json`（可用 `HINDSIGHT_CONFIG` 覆盖），决定 `serverMode`、`apiPort`、`daemonProfile`。
- 记忆内容：本机 Hindsight API（daemon 模式为 `http://127.0.0.1:9077`），只发只读请求：
  `GET /health`、`/v1/default/banks`、`/v1/default/banks/{bank}/stats`、`/memories/list`。
- 侧栏状态标点：client 侧每 30 秒调用一次 host 的 `probe` RPC；host 只请求 `GET /health`（3 秒超时）并回报 `reachable` / `status` / `database`，不读记忆库内容。
- 整理操作：`GET /v1/default/banks/{bank}/operations`；用户点击按钮时才发写请求：
  `POST /operations/{id}/retry`（重新排队）、`DELETE /operations/{id}`（取消进行中）、`DELETE /operations/{id}/delete`（删除终态记录）。
- 自检/拉起：`~/.hindsight/profiles/<daemonProfile>.{env,pid,log}`、`~/.hindsight/profiles/<daemonProfile>.panel-start.log`、`~/.hindsight/coding-agents-logs/plugin.log`（启动器的 `[hindsight:daemon.start]` 行）；只 spawn 本机插件自带的 `daemon-start.js`，不访问外部服务。
- 整理日志：`~/.hindsight/profiles/<daemonProfile>.panel-operations.log`（本插件写的 JSONL：打开「整理」页时写入的自动跳过任务，以及用户操作审计）。
- 引用率：`~/.hindsight/coding-agents-logs/usage.jsonl`（及轮转的 `usage.jsonl.1`，可用 `HINDSIGHT_USAGE_FILE` 改路径）；host 的 `creditUsage` RPC 只读取这两个 JSONL 文件，不访问网络，也不写任何记忆。
- 按 bank 的存储与 token：host 的 `bankUsage` RPC 用 pg0 自带的 `psql` 只发只读 `SELECT`，按 `pg_column_size` 汇总嵌入式 PostgreSQL 中每个 bank 的数据量（白名单内带 `bank_id` 的表，外加两张通过归属对象计入的关联表 `unit_entities` / `entity_cooccurrences`；不含索引与公共的 `file_storage`），并从 `llm_requests` 取 `total_tokens` 累计；保留期另读一次 `GET /v1/default/banks/{bank}/llm-requests/stats`。数据库凭据只从 `~/.pg0/instances/hindsight-embed-<daemonProfile>/instance.json` 读进本机进程、在每次查询时使用；查询结果缓存 60 秒（失败结果缓存 30 秒）。只在 `serverMode` 为 `daemon` 时读取，远程 API 模式直接返回不可用。
- 最近活动：`~/.hindsight/coding-agents-logs/diag.jsonl`（及轮转的 `diag.jsonl.1`，可用 `HINDSIGHT_DIAG_FILE` 改路径）；host 的 `activityLog` RPC 读取 JSONL 并按时间倒序取最近 N 条，不访问网络、不写记忆。概览「最近活动」卡头的显示次数控件经 `panelSettings` 读、`savePanelSettings` 写配置文件的 `panel.activityLogLimit`（唯一的配置写操作）。
- 速度建议：`activityLog` 同时对 `diag.jsonl` 最近 24 小时、最近 50 条 `inject_*` / `pages_*` / `reflect_*` / `recall_*` 事件汇总慢事件（耗时 ≥ 2 秒或 `_failed`），结果放在返回值的 `slow` 字段；只读该 JSONL，不扫描其他文件。
- 数据库位置：`~/.pg0/instances/hindsight-embed-<daemonProfile>/`（C 盘目录联接会在概览显示实际位置）。

## 隐私与免责

- **只读记忆**：不新增、不改写、不删除任何记忆、页面或文档；对记忆库唯一的写请求是「整理」页的重试 / 取消 / 删除终态任务记录。唯一的本机文件写入是概览「最近活动」卡头的显示次数控件，把 `panel.activityLogLimit` 写进 `~/.hindsight/coding-agent.json`，不触碰编码代理插件的其他配置字段。
- **本地数据库只读**：按 bank 的存储与 token 由 host 在 daemon 模式下用 `psql` 对嵌入式 PostgreSQL 发只读 `SELECT`（`pg_column_size` 与 `llm_requests` 汇总），不写库、不改任何记忆；数据库凭据只从 `~/.pg0/instances/.../instance.json` 读到本机进程内、在每次查询时使用，不外发。
- **数据不出本机**：读取全部直达本机 Hindsight API（默认 `http://127.0.0.1:9077`）与 `~/.hindsight` 下的文件，不访问任何外部服务，也没有使用统计上报。
- **不调用模型**：面板不调用任何模型；「页面」页签移除后，页面与页面摘要都不再在面板展示。
- **本仓不含用户数据**：仓库里没有真实记忆内容、没有本机用户名 / 邮箱 / 主机名、没有绝对路径，也没有截图。README 里的 `~/.hindsight/...` 都是占位模板，`<daemonProfile>` 由本机配置决定。
- **本机日志**：`~/.hindsight/profiles/<daemonProfile>.panel-operations.log` 等文件只在本机生成，含任务 id、状态与错误原文，请按本机隐私要求自行保管。
- **安全边界**：面板假定 Hindsight API 只监听本机回环地址；若要暴露到网络，请自行加鉴权与访问控制。
- **风险自负**：「重试」会重新抽取同一份内容、可能重复写入事实；重要记忆库建议先备份再操作。

## 限制

- 不改记忆：不新增、不改写、不删除任何记忆、页面或文档；「整理」页只对异步任务队列做重试 / 取消 / 删除终态记录。面板不调用模型；唯一的配置写入是概览「最近活动」卡头的显示次数（`panel.activityLogLimit`）。
- 「最近活动」跨所有 bank 显示，不受顶部 bank 下拉筛选；活动类型由 `diag.jsonl` 的 `event` 字段原样呈现，没有 `ms` 的事件显示「—」。显示次数控件在概览「最近活动」卡头，限定 1–30，保存时截断到整数（例如 3.9 存为 3）。
- 记忆按 bank 隔离：一个仓库一个库，worktree 共用主库；删除 bank 不可恢复。
- 不展示 daemon 的抽取模型、外发流量等运维信息，那些看 `plugin.log`。
- 「重试」会重新抽取同一份内容，可能重复写入事实；失败任务若之后已被同一目标的成功或进行中任务取代，「整理」页不会建议重试；无法确认是否被取代的失败任务只允许「删除记录」。
- 判定阈值是启发式的（处理中 15 分钟无心跳、待处理排队超过 1 小时）；「整理」页会显示最后心跳/排队时长，取消前请确认该任务确实不会再自己完成。

## English

A full page opened from the left sidebar ("Hindsight memory insights", registered the same way as 诊断画布: one id in `sidebar.panellist` and the layout's keyed `main` slot) for the `hindsight-coding-agents` plugin: bank and runtime status, paged memory facts, the memory database location, a combined memory-stats and recent-activity card (no overall title), and an **Operations** view for the async task queue. Recent activity occupies the lower half of the combined card and lists the latest Hindsight plugin events (event type, trigger time, duration) from `~/.hindsight/coding-agents-logs/diag.jsonl` across all banks, 15 by default; the count control sits in the overview's "Recent activity" card header, accepts 1–30, and saves the value as `panel.activityLogLimit` in the local config file. When the host side has not loaded the new RPC, the card retries twice and then shows an actionable restart/toggle hint instead of the raw endpoint error. The sidebar icon carries a **status dot**: green when `/health` is healthy and the database is usable, red when the daemon is unreachable, times out, or reports an unusable database, and neutral grey until the first probe answers (or when the host side predates the `probe` RPC). It polls the host's `/health`-only `probe` RPC every 30 s, probes immediately when the tab becomes visible again, and also takes the verdict from the panel's own overview load and a successful self-check/start, so a recovery flips it without waiting for the next poll; it reflects service health, not bank contents — an empty bank is healthy. Since 0.13.0 the Documents and Storage tabs are removed: the documents list showed only truncated ids and counts (the document total stays in the overview KPI), and the storage page listed operational paths and log files (the overview still shows the database location and size, and the self-check lists log paths and tails on failure). No document preview or log-path section was added in their place: source documents remain available through the Hindsight documents API and the DSH session records, and log paths still appear in the self-check failure card and the operations card. Since 0.15.0 the Pages and Settings tabs are removed: the 5 fixed pages were never seeded in this workspace, so their cards only showed the "页面还没有正文" placeholder, and the only control on the Settings tab read and wrote the local config file without depending on the memory bank. The same tab also held 2 initiative pages with bodies, which are no longer shown either. The remaining tabs are Overview, Memories and Operations. No seeding for the fixed pages and no page list in the overview was added: upstream does not seed fixed pages in this workspace, seeding would add an upstream write path for the panel and still cannot guarantee page bodies, and a list in the overview would only move the empty placeholders. The activity count stays adjustable: its control moved to the overview's "Recent activity" card header instead of being fixed at 15, and the `panelSettings` / `savePanelSettings` RPCs and the `panel.activityLogLimit` config key are kept. Pages remain in Hindsight and are viewable by an agent through its `hindsight_search_pages`, `hindsight_list_pages` and `hindsight_read_page` tools; the panel no longer shows page content or page summaries and makes no model calls.

The Operations view lists only tasks that need a human decision — failed tasks with no later task on the same target (retry or delete the record), failed tasks whose completed-history window could not prove they were superseded (delete only), and tasks stuck in processing or queueing (cancel) — and can retry, cancel or delete those records in the local Hindsight service. Tasks that need no action (queued, deferred, running with a fresh heartbeat, or superseded by a later success) are appended as JSONL rows to `~/.hindsight/profiles/<daemonProfile>.panel-operations.log` when the view loads and are not shown. When nothing needs action the page reconciles the queue counts with the empty state ("the N queued or failed task(s) will finish on their own, or were already superseded"), so a pending count never sits beside a bare "nothing here". Memory stats and this view use the same de-duplicated operation counts (`exclude_parents=true`), so the overview and this page always agree; the raw `/stats` counters are used only when the operations endpoint is unavailable.

A **Self-check & start** action checks the config, API, database and daemon, and starts the daemon when it is down by spawning the installed `hindsight-coding-agents/dist/daemon-start.js` in offline mode (`HF_HUB_OFFLINE=1`, `TRANSFORMERS_OFFLINE=1`, and a raised `HINDSIGHT_EMBED_DAEMON_STARTUP_TIMEOUT`) and polling for up to 15 minutes. Since 0.4.5 the panel also pulls the daemon up **by itself**: the daemon is spawned detached and is not taken down by a DSH exit (verified 2026-12-06: the same pid stayed healthy across a DSH restart), so it is only missing after a kill, a crash or a machine reboot; while it is down the overview load waits 6 seconds and runs one self-check/start — following an already-running start instead of spawning a second launcher. Since 0.10.0 the host side does the same **when the plugin loads**: 3 seconds after `apply` (configurable with `autoStart` / `autoStartDelayMs`) it probes `/health` and, when the API is down, runs one self-check/start in daemon mode; it then retries at most 5 times, 30 seconds apart (150 seconds, enough for the 90–130 s cold start), so DSH brings the daemon up without waiting for the panel or a first prompt. The panel page and the plugin-load check share the pid/start-marker checks and serialize their spawns inside this plugin, so only one launcher starts from those two paths; the session-start start belongs to the `hindsight-coding-agents` plugin and does not share that guard. While the API is down it probes every 5 seconds and refreshes automatically once the daemon comes up, and on failure it lists the tail of `plugin.log`, the daemon log and `panel-start.log` instead of only reporting a timeout.

Requires the `hindsight-coding-agents` plugin and a reachable Hindsight server (local daemon by default); the panel makes no model calls, so it needs no model route. Set `HINDSIGHT_CONFIG` if the plugin config lives elsewhere. The panel-settings, self-check and operations RPCs are part of the host side, so restart DSH or toggle the plugin once after updating it.

Since 0.11.0 the repository ships the `skills/hindsight-speed/SKILL.md` agent skill (with `references/optimization-plan.md`), and the host side registers it through `ctx.skills.register` when a `skills` service is available, so an agent can load it when the user says Hindsight is slow, the first turn waits long, memory injection is slow, or TTFT is high. The overview's `activityLog` response also carries a `slow` summary over the latest 24 hours and latest 50 critical retrieval/injection events (`inject_*` / `pages_*` / `reflect_*` / `recall_*`); when an event took at least 2 seconds or failed, the panel opens a dismissible **Hindsight speed suggestions** card, and a **Speed suggestions** button opens it at any time. The card only shows suggestions and writes nothing.

Since 0.12.0 the panel uses a centered shell with a 1320px maximum width, a theme-colored memory glyph in the title area, and a horizontally scrollable tab bar on narrow screens; switching tabs scrolls the active tab into view. The four overview KPI cards form a 4 → 2 → 1 column responsive grid (two columns at ≤720px, one at ≤440px), card headings carry a brand-colored leading mark, and ordinary detail fields align labels and values in a two-column grid. The credit card's table keeps five shared columns with the bank column flexible, the four numeric columns right-aligned, an 18px column gap, and a 500px minimum width scrolled inside the card. The activity table keeps four left-aligned shared columns with a 32px gap, flexible event and bank columns, a 680px minimum width scrolled inside the merged card, and a divider plus 20px top spacing before the activity section. Controls share an 8px radius, keyboard focus outlines, hover states, and `prefers-reduced-motion` handling; tab focus outlines are drawn inward so the horizontal scroll container does not clip them. All color values are derived from DSH theme tokens, mixed with each other or with transparent, so the same rules apply to light and dark themes. Visual confirmation in both themes still requires refreshing the page.

Since 0.12.1 the runtime and memory-stats cards use compact key/value grids: labels and values sit on one line and wrap when needed, with 8px/10px cell padding and 10px cell radii. Runtime status uses a 12-track grid for two rows (mode / health / disabled; bank template / API / config path) on wide desktops, switches to two columns at ≤820px (API spans both columns, config path spans the full row) and one at ≤440px; memory stats places four summaries across one row, switching to two columns at ≤1280px and one at ≤440px. Card padding is 16px/18px, and the gap between cards stays 18px.

Since 0.14.0 the overview's main cards form a single-column stack inside `.hsp-card-stack`: runtime status sits above credit usage and only one card is placed per row, removing the empty side column. The credit summary is a compact horizontal bar with the rate on the left and turn details aligned to the right; the table below spans the card width. The four KPI tiles remain separate small summary metrics in their own 4 → 2 → 1 grid, outside the one-card-per-row main stack.

## License

MIT, see [LICENSE](LICENSE).
