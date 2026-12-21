# email_agent 使用说明

> email_agent 目前**不是**一个可以在任意聊天窗口（比如这个 Copilot Chat）里直接对话调用的 agent。
> 它是 [agent-platform](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform) 这个独立网页应用里的一个资源，
> 必须通过 **Studio 页面的表单**来运行，才会真正去读 Word 文档、操作 email-template 仓库。
> 直接在别的聊天框里贴参数（比如 VS Code Copilot Chat）是不会触发它的——那边没有接这些 tool，只能凭常识瞎猜。

## 1. 前置条件：把 agent-platform 跑起来

```bash
cd /Users/226838/Documents/company/project_agent/dailyWork/agent-platform
npm run dev
```

默认会监听 `http://localhost:5173`。如果你已经有一个在跑（比如后台一直开着），不用重复启动，直接用浏览器打开：

```
http://localhost:5173/studio
```

## 2. 找到 Email Agent 并点 Run

1. 打开 Studio 页面后，左侧菜单选 **Assets**。
2. 顶部 Tab 切到 **Agents**。
3. 找到名叫 **Email Agent** 的那一行（只有它这一行的操作列会有一个 **▶ Run** 按钮——其它 agent 因为没配置 `inputFields` 所以不会显示这个按钮）。
4. 点击 **Run**，会弹出一个表单。

## 3. 填写表单

表单字段和 `email_agent.md` 里描述的参数一一对应：

| 字段 | 必填 | 说明 |
|---|---|---|
| Type | ✅ | `email` 或 `attachment`（**目前只有 `email` 能跑通，见下方「当前限制」**） |
| Template Code | ✅ | 目标模板代码 |
| Region | ✅ | 下拉选择，GALAXY / ID / KH / MY / PH / TH / VN / SMART |
| Jira No | ✅ | 例如 `MYNB-7127`，用来算分支名 |
| Word Requirement Path | ✅ | 需求 Word 文档的**绝对路径**（本机文件路径，不是链接） |
| Base Template | 否 | 参考的相似模板代码 |
| Existing Branch | 否 | **强烈建议：如果这个 jiraNo 已经有工作分支，一定要填这里**，否则工具会尝试按规则算一个新分支名，如果算出来的名字和你已有分支不一样，会直接报错拦住（不会帮你瞎建分支） |
| Branch Type | 否 | `feature` / `hotfix`，默认 `feature` |
| Short Message | 否 | 分支名里的简短描述，留空会自动从 Template Code 生成 |

### 用你这次的参数举例

```
Type:                   email
Template Code:          Conditional_Acceptance_Notice_Email_MHIT
Region:                 MY
Jira No:                MYNB-7127
Word Requirement Path:  /Users/226838/Documents/company/project_agent/dailyWork/draft/Conditional_Acceptance_Notice_Email_MHIT (1).docx
Existing Branch:        feature/MYNB-7127_frank_addMYNBTemplate   ← 这个 jiraNo 已经有分支了，必须填这里
```

## 4. 勾选确认框，点 Run Preflight

表单下方有一个确认勾选框：

> 我确认可以对真实的 email-template 仓库执行 `git checkout` / `git pull`（不会 push，也不会写入/修改任何模板内容）

勾上之后 **Run Preflight** 按钮才会可点。点击后会真实执行（不是模拟/不调大模型瞎编）：

1. **repo-sync** — 同步到工作分支（复用 Existing Branch，或按规则新建）
2. **requirement-intake (path)** — 解析出目标文件的真实磁盘路径
3. **requirement-intake (word)** — 真实解析 Word 文档内容（章节数、字符数、转换警告）
4. **email-template-dev (exists check)** — 真实检查目标文件是否已存在

每一步执行完会在表单下方显示 ✅/❌ 和摘要，点 "Raw output" 能展开看完整返回的 JSON。

## 5. 当前限制（务必知道）

- **这一步只做"前置准备"，不会自动写/改模板内容。** 读 Word、找路径、查文件是否存在都是真实执行的；但真正去 diff 现有模板、生成新内容、写文件——这些需要人工 review 之后手动做（我们是刻意这么设计的，不想在没人看过的情况下直接改你的生产模板文件）。
- **`type: attachment` 还跑不通。** attachment 开发需要的 5 个工具（`attachment-structure-split`、`template-base-map-read/write`、`component-version-resolver`、`jsx-import-updater`、`template-render-scaffold`）还没实现，详见 [email_agent_design.md](./email_agent_design.md) 第 3 节。
- **不会自动 push。** 即使以后接上了真正的提交/推送步骤，默认也是只 commit 不 push，需要显式确认才会推到远程。
- **没有命令行/聊天入口。** 目前只能在 Studio 网页的这个表单里跑，还没有做 CLI 或者接入某个聊天机器人的通道。

## 6. 如果表单里没看到 Email Agent 或 Run 按钮

说明你打开的 agent-platform 版本比较旧（资源文件没刷新）。确认一下：

```bash
ls /Users/226838/Documents/company/project_agent/dailyWork/agent-platform/packages/agents/email-agent.json
```

存在的话，刷新一下浏览器页面（Vite 开发服务器会自动热更新，一般不需要重启 `npm run dev`）。

## 7. 想看调用链路/能力地图

Assets 列表每一行都有 **Graph** 按钮，点 Email Agent 那一行的 Graph，能看到它下面挂了哪些 workflow/skill/tool，鼠标悬停每个节点能看到具体做什么、是否已经实现。设计细节见 [email_agent_design.md](./email_agent_design.md)。
