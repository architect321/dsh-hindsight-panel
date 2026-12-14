---
name: hindsight-speed
description: 当用户说 Hindsight 慢、首轮等待久、记忆注入慢、TTFT 偏高或感觉卡顿时加载；按优先级给出只读排查步骤、配置建议、优化方案与已验证的代价。
---

# Hindsight 速度优化

用户对 Hindsight 的速度表达不满时使用本 skill。先只读排查，再按优先级给出优化建议；除非用户明确要求，不要修改 Hindsight 配置、源码或运行中的守护进程。

## 先说结论

Hindsight 拖慢用户感知首 token 的主要环节，不是模型首 token，而是 `agent/pre-step` 钩子同步等待记忆注入。当前建议保持首轮同步注入：`autoInject: "pages"`、`injectTimeoutMs: 7000`、`defaultBankConfig.consolidation_llm_parallelism: 2`。首轮会等 pages 检索约 1–3 秒，换来首轮一定有 `<hindsight_memory>` 注入。

本机基线与详细数据见 [references/optimization-plan.md](references/optimization-plan.md)。

## 排查顺序（只读）

1. 看 `~/.hindsight/coding-agent.json` 的 `autoInject`、`injectTimeoutMs`、`defaultBankConfig` 与 `maxParallelRetains`。配置在进程启动时读取，改动后要重启 DSH，或在插件管理里关闭再打开 `hindsight-coding-agents`。
2. 看 `~/.hindsight/coding-agents-logs/diag.jsonl` 最近事件：`inject_pages` / `inject_ok` / `inject_unchanged` / `pages_ok` / `pages_failed` / `reflect_*` 的 `ms` 与失败原因。正常命中缓存时 `pages_ok` 约几十毫秒，新会话首轮 `inject_pages` 约 0.8–3 秒。
3. 看守护进程日志 `~/.hindsight/profiles/<daemonProfile>.log`：`consolidation`、`retain_extract_facts`、`deepen` 等后台 LLM 调用是否在挤占检索；`reflect` 被 `Cancelled after 20.0s: client disconnected` 取消说明请求等满了客户端预算。
4. 区分延迟来源：DSH 会话日志里 `agent/inbox/spliced → turn/start` 是轮次排队，`turn/start → step/start` 是 preStep（含 Hindsight 注入），`step/start → 第一条流式内容` 才是模型 TTFT。轮次排队属于 DSH 调度，不计入 Hindsight。
5. 看守护进程 `/health`：服务不可用或正在冷启动时，首轮 pages 检索会失败或等满超时，先确认服务是否已就绪。

## 优化项（按优先级）

| 优先级 | 优化点 | 现状与证据 | 建议方案 | 代价与风险 |
| --- | --- | --- | --- | --- |
| P1 | 新会话首轮的 pages 检索仍同步阻塞 | 6 个新会话首轮 preStep 实测 1.10–3.36 秒，p50 约 2.89 秒；6/6 注入 `<hindsight_memory>`；同一会话后续轮次命中缓存后 preStep 约 129 毫秒 | 缩短 pages 检索本身的耗时：先补只读打点拿到真实分布，再观察后台并发降到 2 后的积压是否消化；仍慢时再评估继续降低整理并发、减少批量或给后台任务换更快的模型 | 把 preStep 改成后台异步会导致首轮没有记忆，已被用户否决；只能优化检索延迟或接受首轮等待 |
| P1 | 后台 LLM 调用拥堵 | 守护进程日志仍有 15–50 秒的 `consolidation` / `retain_extract_facts` 调用，`deepen` 有百秒到千秒级任务；`consolidation_llm_parallelism` 已从 4 降到 2 | 先观察 2 并发下的队列与 pages 延迟；仍慢再考虑降到 1、减少批量或降低后台任务的 reasoning effort / 换更快模型 | 继续降低并发会拖慢记忆整理与写入，记忆更新变旧 |
| P1 | 守护进程冷启动 | 冷启动约 90–130 秒；就绪前 pages 检索可能失败或等满 7 秒超时 | 保持守护进程常驻；依赖本面板插件加载后自动拉起与 Hindsight 插件会话启动时的拉起；服务未就绪时在界面明确显示「启动中」 | 要保留首轮记忆，服务未就绪时不能直接跳过注入；只能尽量提前就绪 |
| P2 | pages 超时或返回空结果时没有兜底 | 超时或 0 条结果时首轮只有页面说明，没有 `<hindsight_memory>`；后续提示会重试但首轮已错过 | 在 `hindsight-coding-agents` 里评估给 `pages` 模式加 `recall` 回退，或把超时/空结果策略改成可配置；先实测 `recall` 延迟与命中质量再决定 | 回退会增加最坏等待时间；阈值没定好会把首轮拖得更久 |
| P2 | 轮次排队拉高感知时延 | 历史 214 个用户轮次中 29 个 `preTurn > 1 s`，排队 p90 约 43.8 秒 | 这属于 DSH 轮次调度，不是 Hindsight：在界面标明上一轮仍在运行，或优化运行中继续投递 / steering 的体验 | 不改变模型首 token，也不减少 Hindsight 检索耗时 |
| P2 | 只读打点缺口 | `inject_ok` / `inject_unchanged` 没有耗时字段；DSH 内置 TTFT 只统计 `step/start → 首 token`，看不到 preStep 与排队 | 在 `hindsight-coding-agents` 给 `inject_ok` / `inject_unchanged` 补 `ms`，记录 preStep 总耗时、注入来源（pages / recall / reflect）与 session；在统计或面板里给出 p50 / p90 / p95 | 只增加日志，不改变注入行为，风险低 |
| P3 | 模型首 token 长尾 | 当前 deepseek-flash 正常，模型 step 级 TTFT p50 约 633 毫秒、p90 约 789 毫秒；少数超过 10 秒的样本来自旧 kimi 或 327k 输入长度的大上下文 | 保持当前模型；可选减少首轮注入的 preamble 或页面数量（当前注入约 6670 字符）以降低上下文 token | 注入内容裁剪过多会降低记忆召回与工具引导效果 |

## 不要做（已验证的取舍）

- 不要把 `preStep` 改成有界等待 + 后台异步注入（例如最多等 500 毫秒）。实测首轮首 token 降到约 1 秒，但首轮会缺自动记忆；用户明确否决「首轮自动记忆可能缺失」，相关源码与运行时改动已回退，保留同步等待。
- 不要把 `injectTimeoutMs` 降到 2000。实测 8 个新会话中有 7 个 pages 检索超时，只注入页面说明，没有真正记忆；恢复 7000 后 6 个新会话全部在首轮完成注入。
- 不要在缺少观测时降低 `maxParallelRetains`（默认 10）。它控制后台 retain / deepen 并发，不是首轮 TTFT 的根因；下调会降低写入与历史补全吞吐、让积压更久、退出时 `flush` 未完成的写入更容易被截断，而已经改为有界等待后收益更小。只有 pages 检索持续慢、出现 429 或 retain 队列堆积时，再考虑降到 4–6，并同时观察队列长度与失败率。
- 不要单纯调大 `reflectTimeoutMs`。当前 `autoInject` 已是 `pages`，不再走 LLM 合成的 reflect；调大它只会让仍在用 reflect 的配置等更久。
- 不要把本面板改成可写插件。`dsh-hindsight-panel` 对记忆只读，速度建议只展示，不写配置、不改记忆。

## 回答用户时

- 按优先级给出 3–5 条建议，每条写清收益与代价，并说明当前建议保持「首轮有记忆」优先。
- 需要改配置时给出 `~/.hindsight/coding-agent.json` 片段，并说明改完重启 DSH 或关闭再打开 `hindsight-coding-agents` 插件。
- 用户说「Hindsight 慢」时，先确认是首轮等待、检索慢，还是上一轮仍在运行造成的排队；三者处理方式不同。
- 不要声称已实施未执行的改动；只读排查结束时明确说明没有改配置或代码。
