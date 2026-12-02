<!-- 模板元数据（GitHub 不解析 PR 模板的 frontmatter；说明放在注释里，避免正文顶部渲染成粗体块）：
  name: dsh-hindsight-panel 通用变更
  about: 修改 lib/、locale/、test/、README.md、package.json、cordis.patch.yml 等本插件文件
  labels: 无（本仓未配置标签，按需手工打）
  PR body 正文从首个 "## " 区块开始，本注释块可留可删。
-->

## 背景与动机

<!-- 三行以内，一行一件事：先写触发（现象、读数、反馈的具体出处），再写不做会怎样，最后写做完哪一点不一样。
     不写「为了优化」「提升体验」这类空泛理由，也不写过程叙述。开工时先填，PR 时原样复制过来。 -->

- 触发：
- 不做的代价：
- 做完的变化：

## 变更内容

<!-- 先给一个视图（目录树 / diff 摘要 / 调用链任选其一），再逐项列改动对象，让 reviewer 不必回代码找。
     client 半与 host 半分开写：client 半刷新页面生效；host 半要重启 DSH，或在「插件」里关闭再打开本插件。 -->

（此处放一个视图：目录树 / diff 摘要 / 调用链）

- 改动对象：`lib/client.js` / `lib/index.js` / `locale/*.json` / `README.md` / `test/` / `package.json` / `cordis.patch.yml` / 其他
- 新增或改名的文件、标识符、RPC 方法（无则写「无」）：
- 生效方式：刷新页面（client 半）/ 重启 DSH 或关闭再打开插件（host 半）/ 不涉及

## 变更类型

<!-- 勾选本次涉及的类型；未勾的选项在对应节写「不适用」。 -->

- [ ] 功能新增或行为改变（侧栏、面板页、按钮、RPC）
- [ ] 文案与本地化（`locale/`、`README.md`）
- [ ] 测试（`test/`）或验证脚本
- [ ] 发布配置（`package.json`、`cordis.patch.yml`、`icon.svg`）
- [ ] 其他：

## 验证

<!-- 只贴 reviewer 要核的命令与真实输出，不写「已验证」。没跑的写「未跑：<原因>」。
     本机没有 npm（DSH 自带 node 与 pnpm），测试用 node 命令；package.json 的 scripts.test 是同一条命令的别名。 -->

- `node --check lib/client.js`（改了 client 半必跑）：
- `node test/status-dot.test.mjs`（改了状态标点或相关逻辑必跑）：
- 其他命令与输出：
- 未在浏览器目视验证的部分（列出，并说明判定逻辑由哪些用例覆盖）：

## 影响面与合入风险

- 是否同时改了 client 半与 host 半：
- 是否改变 RPC 契约（`probe` / `overview` / `selfCheck` 等方法的入参与返回）：
- 是否改变对外可见文案（中英文 `locale` 与 `README.md` 是否同步）：
- 标点或服务状态判定是否改变（由 `test/status-dot.test.mjs` 覆盖）：
- 回退：逐提交 revert / client 与 host 需同时回退 / 不可回退（说明原因）

## 自检清单

- [ ] 背景与动机三行已填，且不是过程叙述
- [ ] 变更对象逐个列出，未让 reviewer 回代码找
- [ ] 验证节贴的是真实输出，未把「已验证」当证据
- [ ] 中英文 `locale` 与 `README.md` 的相关描述同步
- [ ] 提交信息用 `type(scope): 中文标题` 加分段正文
- [ ] 提 PR 前本地 `main` 已快进到与 `origin/main` 一致

## Agent 预核意见（由独立 agent 产出；作者不得代填；低风险改动可留空）

<!-- 独立 = 与作者不同的会话（另起 session 或 subagent），不是外部第三方，别读成担保。
     本仓没有 CI 与 CODEOWNERS，这道是人工闸；作者自检不能替代本区块。 -->

- 结论（`MERGE_READY: yes/no`，加一句最要紧的理由）：
- 核对的版本（提交号或文件哈希；未提交写「改动前」）：
- 问题（按严重度：阻断级 / 重要级 / 建议级，每条一句 + `文件:行`；无则写「无发现」）：
- 覆盖清单（查了哪些文件、跑了什么命令、结果如何；没查到的也写明）：
- 反例与可复跑命令（脚本与机制类填；文案与配置类写「不适用」及原因）：
- 人读文本三项判定（可读性 / 逻辑性 / 黑话，各一行结论；没碰人读文本写「不适用」）：
