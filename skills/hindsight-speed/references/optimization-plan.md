# Hindsight 速度优化方案与实测记录

状态：已落地（确认方式：`node test/speed-tips.test.mjs` 通过；`grep -n '"autoInject"\|"injectTimeoutMs"\|"consolidation_llm_parallelism"' ~/.hindsight/coding-agent.json` 能看到 `pages` / `7000` / `2`；`skills/hindsight-speed/SKILL.md` 存在且由 `lib/index.js` 的 `loadSpeedSkill` 注册）。本记录来自 2026-12-15 的本机只读分析与用户确认后的取舍。

## 测量口径

- 模型 TTFT：DSH 会话日志里 `step/start` → 第一条非空 `text-delta` / `reasoning-delta` / `tool-call-delta` 的时间，与 DSH 统计面板一致。
- 处理 TTFT：`turn/start` → 首 token，等于 preStep + 模型 TTFT。
- 感知 TTFT：用户消息进入 inbox（`agent/inbox/spliced`）→ 首 token，额外包含上一轮仍在运行时的排队时间。
- preStep：`turn/start` → 第 1 步 `step/start`，包含 Hindsight 在 `agent/pre-step` 里的同步等待。
- Hindsight 检索事件：`~/.hindsight/coding-agents-logs/diag.jsonl` 中 `inject_*` / `pages_*` / `reflect_*` / `recall_*` 的 `ms`。

## 优化前基线（2026-12-15 之前近 7 天）

| 指标 | n | p50 | p90 | p95 | p99 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 模型 TTFT | 421 | 555 ms | 1.24 s | 1.46 s | 1.93 s |
| 处理 TTFT | 14 | 13.4 s | 27.6 s | 27.6 s | — |
| 新会话首轮 preStep | 14 | 13.0 s | — | — | — |

根因：`preStep` 同步等待 `onPrompt`，默认 `autoInject: "reflect"`，`reflectTimeoutMs = 20000`，失败后再走 pages / recall 回退，回退预算 `injectTimeoutMs = 7000`。近 30 天 `reflect_failed` 约 60 次，p50 20.0 秒，43 次是 20 秒超时；`pages_ok` n=131，p50 7 毫秒。preStep 时长与窗口内 Hindsight 事件 `ms` 之和的相关系数为 1.000；没有 Hindsight 事件的轮次 preStep 中位数只有 36 毫秒。

## 已落地（2026-12-15）

1. `~/.hindsight/coding-agent.json` 改为：

   ```json
   {
     "serverMode": "daemon",
     "apiPort": 9077,
     "daemonProfile": "coding-agent",
     "autoInject": "pages",
     "injectTimeoutMs": 7000,
     "defaultBankConfig": {
       "consolidation_llm_parallelism": 2
     }
   }
   ```

   确认：`grep -n '"autoInject"\|"injectTimeoutMs"\|"consolidation_llm_parallelism"' ~/.hindsight/coding-agent.json` 能看到 `"autoInject": "pages"`、`"injectTimeoutMs": 7000`、`"consolidation_llm_parallelism": 2`。

2. 8 个 bank 的 `consolidation_llm_parallelism` 从 4 调到 2，新建 bank 继承 `defaultBankConfig` 的 2。后台整理并发下降，代价是整理与写入变慢。

3. `maxParallelRetains` 保持默认 10，未改动。

## 已否决

- 首轮异步注入：曾在 `hindsight-coding-agents` 的 `preStep` 加 500 毫秒有界等待，后台继续 `onPrompt`，并同步到运行时 `dist`。首轮 preStep 实测 503–508 毫秒，但首轮自动记忆缺失；用户要求回退后，源码、运行时与相关打点已恢复同步等待。不选的理由是用户要求首轮必须有记忆，代价是与首轮 pages 检索的等待时间交换。
- `injectTimeoutMs: 2000`：实测 8 个新会话中 7 个只注入了页面说明，没有 `<hindsight_memory>`；恢复 7000 后 6 个新会话全部在首轮完成记忆注入。不选的理由是 2 秒预算在守护进程负载下会截断 pages 检索，首轮记忆准确率下降。
- 降低 `maxParallelRetains`：用户要求暂不进行。好处是后台 retain / deepen 并发下降，减少与 pages 检索、consolidation、模型网关的争用，降低守护进程 CPU、内存与数据库连接峰值，减少 429、超时和慢调用。坏处是会话写入、历史补全和 deepen 的吞吐下降，积压清理变慢，记忆更新时间变旧；长会话或一次导入大量历史数据时队列可能持续堆积，退出时 `flush` 没完成的写入更容易被截断。它解决的是后台吞吐与争用，不是首轮 TTFT 的根因；现有观测显示它不是当前瓶颈。

## 当前（回退后）实测

| 指标 | 结果 |
| --- | ---: |
| 6 个新会话首轮 preStep 最小 / p50 / 最大 | 1.10 s / 约 2.89 s / 3.36 s |
| 首轮注入含 `<hindsight_memory>` | 6 / 6 |
| 本会话后续轮次 preStep（命中缓存） | 129 ms |
| 本会话模型 step 首 token | p50 633 ms，p90 789 ms |

按 `preStep + 模型 TTFT` 估算，首轮处理 TTFT 约 p50 3.5 秒、p90 4.1 秒。

## 剩余优化项的执行顺序

1. 先补只读打点：给 `inject_ok` / `inject_unchanged` 补 `ms`、preStep 总耗时、来源与 session。不改变同步注入，不会让首轮缺记忆。
2. 观察 `consolidation_llm_parallelism = 2` 后的积压消化与首轮 pages 延迟；仍慢再评估降到 1、减少批量或后台任务换更快模型 / 降低 reasoning effort。
3. 评估 `pages` 超时或 0 条结果时的 `recall` 回退策略，先实测 recall 延迟与命中质量。
4. 保持守护进程常驻与提前拉起；服务未就绪时在界面显示「启动中」。
5. `maxParallelRetains` 继续观察；只有出现 pages 持续慢、429 或 retain 积压时，才按 4–6 逐步下调并同时观察队列长度与失败率。

## 面板展示

`dsh-hindsight-panel` 在概览加载 `activityLog` 后汇总最近 24 小时、最近 50 条关键检索/注入事件（`inject_*` / `pages_*` / `reflect_*` / `recall_*`）：有事件耗时达到 2 秒或失败时，弹出可关闭的「Hindsight 速度优化建议」卡片；顶部「速度优化建议」按钮可随时打开。卡片只展示建议，不修改任何配置。
