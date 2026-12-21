# email_agent 详细设计

> 基于 [email_agent.md](./email_agent.md) 的功能描述，拆解为可在 [agent-platform](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform) 中落地的
> `tool → skill → workflow → agent` 四层结构。本文件是第一版大致设计，实现时按
> `tool → skill → workflow → agent` 的顺序逐个开发 + 测试，设计可能随调试结果微调。
>
> 👉 **想直接试用 email_agent？看 [email_agent_usage.md](./email_agent_usage.md)**（这里是设计/实现细节，不是使用说明）。

## 0. 运行时架构说明（落地前提）

现有 `agent-platform` 是纯浏览器端 Vite + React 应用：
- `packages/{tools,skills,workflows,agents}/*.json` 是资源的**声明式定义**（id/name/description/inputSchema/outputSchema/引用关系），供 LLM 规划与 Studio 页面展示。
- `src/services/toolService.ts` 是每个 tool **真正的执行逻辑**；目前只有 `jira-fetch` 等几个工具，通过 Vite dev-server 的 `/api/jira` 反向代理调用外部 HTTP API，运行在浏览器里。
- 浏览器 JS **无法**直接执行 `git checkout/pull/push`、读写本地任意文件、解析 Word/PDF 二进制。

email_agent 的 tool 大部分都要操作本地文件系统 + git + 二进制文档解析，必须跑在 Node 侧。因此设计上新增：
- 在 `vite.config.ts` 中按 `serve-agent-config` 同样的模式增加一组 **server middleware**（例如 `/api/fs/*`、`/api/git/*`、`/api/doc/*`），内部用 Node 的 `child_process`（执行 `git`）、`fs`、`mammoth`（docx 解析）、`pdf-parse`/`pdfjs-dist`（pdf 解析）实现，供浏览器端 `toolService.ts` fetch 调用。
- 所有 tool 的输入输出严格走 JSON（符合 `remark.md` 里 “tool/skill/workflow/agent 之间用 json 沟通” 的约定）。
- 路径类配置（`emailTemplatePath`/`emailRootPath`/`attachmentRootPath`/`templateBasePath`/`templateRenderPath`/region 列表）统一加到 `config/agent-config.yml` 新增的 `emailAgent:` 段，和 `gitlab`/`jira` 一样做成单一配置源。

> ⚠️ 需要确认：是否同意新增 Node 端 middleware 的方案（而不是另起一个独立的 Node 后端服务）？见文末「待确认问题」。

## 1. 全局配置（写入 `config/agent-config.yml` 的 `emailAgent` 段）

```yaml
emailAgent:
  emailTemplatePath: /Users/226838/Documents/company/email-template
  emailRootPath: page-template/{REGION}/{templateCode}.html
  attachmentRootPath: app/client/page/{REGION}/{templateCode}/
  templateBasePath: app/service/template_base.js
  templateRenderPath: app/templateRender/
  regions: [GALAXY, ID, KH, MY, PH, TH, VN, SMART]
  branchAuthor: frank          # feature/{jiraNo}_frank_{shortMsg}
  baseBranch: master
```

## 2. 输入参数（agent 入口）

| 参数 | 说明 | 必填 |
|---|---|---|
| `type` | `email` \| `attachment` | 是 |
| `templateCode` | 目标模板代码 | 是 |
| `region` | 见 regions 列表 | 是 |
| `jiraNo` | Jira 单号，用于分支命名 | 是 |
| `shortMsg` | 分支名里的简短描述（驼峰） | 是 |
| `branchType` | `feature` \| `hotfix` | 是 |
| `baseTemplate` | 可参考的相似模板代码（可选）；若与 `templateCode` 相同表示直接修改已有模板 | 否 |
| `wordPath` | 需求 Word 文档路径，作为开发/review 的内容依据 | 是 |
| `branch` | 可选，已存在的工作分支名。传了就直接 checkout 到这个分支继续改（同一个分支一次改多个 template 的场景），不再新建分支；不传则按 `feature\|hotfix/{jiraNo}_{author}_{shortMsg}` 规则新建/复用分支 | 否 |

> 分支策略（对应 `git-sync-branch` tool）：
> 1. 若传了 `branch` 且本地/远程存在 → 直接 `checkout {branch}`（不新建）。
> 2. 若传了 `branch` 但不存在 → 按传入的名字新建（允许自定义命名，不强制套用规则）。
> 3. 若未传 `branch` → 先 `checkout master && pull`，再按 `feature|hotfix/{jiraNo}_{author}_{shortMsg}` 创建/切换。
> 4. `git-push-branch` 默认 `push: false`（只允许 `git commit`，不 push 到远程），需要显式传 `push: true` 才会真正推送；且硬校验当前分支不能是 `master`。

## 3. Tool 层（最小可复用单元，输入输出均为 JSON）

| Tool id | 功能 | 关键输入 | 关键输出 |
|---|---|---|---|
| `git-sync-branch` | 若传入 `branch` 存在则直接 checkout 复用；否则 checkout master → pull → 创建/切换 `feature\|hotfix/{jiraNo}_{author}_{shortMsg}` | repoPath, branchType, jiraNo, author, shortMsg, branch? | currentBranch, created(bool), reused(bool) |
| `git-commit` | 在当前分支 `git add -A && git commit -m` | repoPath, message | committed(bool), sha |
| `git-push-branch` | push 当前分支；默认 `push:false` 只做 dry-run 校验，`push:true` 才真正推送；若当前分支为 master 直接报错拒绝 | repoPath, branch, push=false | pushed(bool), dryRun(bool), remoteUrl |
| `git-diff-status` | 获取当前 repo 的 `git status`/`git diff --stat` | repoPath | changedFiles[] |
| `fs-read-file` | 读文件文本内容（不存在返回 exists:false） | path | exists, content |
| `fs-write-file` | 创建/覆盖写文件 | path, content | written(bool) |
| `fs-copy-template` | 复制 baseTemplate 对应文件内容到新 templateCode 路径（email 用） | srcPath, destPath | created(bool) |
| `path-resolver` | 根据 region/templateCode 解析 `emailRootPath`/`attachmentRootPath` 等真实路径 | region, templateCode, pathKey | resolvedPath |
| `word-parse` | 解析 `wordPath` 的 Word 文档为结构化章节/要求文本（含图片说明） | wordPath | sections[]（title, text, images） |
| `html-diff-compare` | 比较两个 HTML 文本差异，输出差异块（变量/wording/格式分类） | contentA, contentB | diffBlocks[]（type, lineRange, before, after） |
| `attachment-structure-split` | 把 attachment 目录下的 React 组件树拆分为 header/footer/content 分块及各自版本号 | attachmentDir | header{version,path}, footer{...}, contentBlocks[]{name, version, path} |
| `template-base-map-read` | 读取 `templateBasePath` 中 templateCode → baseTemplate(Map) 的配置 | templateBasePath, templateCode? | mapping{} |
| `template-base-map-write` | 写入/新增 templateCode 的 base 映射 | templateBasePath, templateCode, baseTemplate | updated(bool) |
| `component-version-resolver` | 根据内容相似度判断 content 分块应复用现有版本还是新建 V{n} | contentBlocks[], newContent | matchedVersion \| newVersionName |
| `jsx-import-updater` | 更新 `App.jsx`，把指定分块的 import 指向新版本号 | appJsxPath, blockName, newVersion | updated(bool) |
| `template-render-scaffold` | 全新 base template 场景下，在 `templateRenderPath` 新建 `render{REGION}AttachmentV{n}` | templateRenderPath, region, index | createdPath |

> `attachment-structure-split` 与 `component-version-resolver` 是设计里特别点名“需要专用 tool，后续持续调试提升准确度”的两个 —— 先用「文件名/注释标记 + 内容相似度（行级 diff ratio）」的朴素规则起步，预留 `confidence` 字段，方便后续迭代替换成更智能的实现而不改调用方契约。

## 4. Skill 层（编排 tool，完成一个子任务）

| Skill id | 组合的 tools | 作用 |
|---|---|---|
| `repo-sync` | git-sync-branch | 步骤 0：拉到 master 最新代码，切到 feature/hotfix 分支 |
| `requirement-intake` | word-parse, path-resolver | 解析 wordPath + 解析 region/templateCode 对应的目标路径 |
| `email-template-dev` | fs-read-file, fs-copy-template, fs-write-file, html-diff-compare | email 开发：存在则 diff+改；不存在则从 baseTemplate copy 或新建 |
| `attachment-template-dev` | attachment-structure-split, template-base-map-read, template-base-map-write, component-version-resolver, fs-write-file, jsx-import-updater, template-render-scaffold | attachment 开发：拆 header/footer/content，按 base 相似度挂载或新建 render 文件，按分块比对决定新建组件版本 |
| `template-review` | html-diff-compare, attachment-structure-split, word-parse | email：整体 diff；attachment：header/footer/content 分别 diff；输出 pass/fail + 需修改点，分类标出“变量/wording 必须修”与“格式问题可忽略” |
| `branch-submit` | git-diff-status, git-push-branch | 确认分支非 master 且有改动后 push |

## 5. Workflow 层（本期先做两个：email / attachment）

### `email-workflow`
1. `repo-sync`
2. `requirement-intake`
3. `email-template-dev`
4. `template-review` → 若未通过（变量/wording 不一致）回到 3，重新按 diff 结果修改；格式类问题不阻塞
5. `branch-submit`

### `attachment-workflow`
1. `repo-sync`
2. `requirement-intake`
3. `attachment-template-dev`
4. `template-review`（header/footer/content 分别判断）→ 未通过则回到 3 对应分块重新开发
5. `branch-submit`

两个 workflow 共享 `repo-sync`/`requirement-intake`/`branch-submit` 三个 skill，差异只在开发与 review 的具体 skill，符合 `remark.md` 里“复杂任务 workflow 组合多个 skill”的约定。

## 6. Agent 层

`email-agent`：
- `availableWorkflows`: `["email-workflow", "attachment-workflow"]`
- `availableSkills` / `availableTools`：引用上面全部 id（供 LLM 在 workflow 之外做补充追问/单步调用）
- 入口先做参数校验（type/region 是否在允许列表、wordPath 是否存在），再按 `type` 选择对应 workflow。
- 严禁事项：不允许在 master 分支上直接修改/push（在 `git-sync-branch` 与 `git-push-branch` 两个 tool 里做硬校验，双保险）。

## 7. 开发与测试顺序（逐个交付）

1. 基础设施：`emailAgent` 配置段 + vite middleware（`/api/fs`, `/api/git`, `/api/doc`） + 依赖安装（`simple-git` 或直接 `child_process` 调 git、`mammoth`）。
2. Tool：先做低风险只读的（`path-resolver` → `fs-read-file` → `word-parse` → `git-diff-status`），再做有副作用的（`fs-write-file` / `fs-copy-template` / `git-sync-branch` / `git-push-branch`），每个 tool 在 Studio 的 Tester 面板里单测。
3. Tool：`attachment-structure-split` / `template-base-map-*` / `component-version-resolver` / `jsx-import-updater` / `template-render-scaffold`（依赖 email-template 真实目录结构，需要抽样真实文件验证）。
4. Skill：按上表顺序组装并在 Tester 里跑通输入输出契约。
5. Workflow：先 `email-workflow`（更简单），再 `attachment-workflow`。
6. Agent：接入两个 workflow，做端到端联调（用一个真实/模拟的 jiraNo + templateCode 跑一遍全流程，必要时用临时分支，不 push 到真实远程）。

## 8. Studio 里的调用关系图（已实现，Assets → 任意类型 → Graph 按钮）

- [src/utils/resourceGraph.ts](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/src/utils/resourceGraph.ts)：纯函数 `buildResourceGraph(resources, rootId)`，从已加载的 tool/skill/workflow/agent JSON **确定性**推导调用树（agent→availableWorkflows/Skills/Tools，workflow→steps[].skillId，skill→tools[]），**不调用 LLM**，所以每次打开都和资源定义保持同步；引用了但还没实现的 tool/skill 会以 `missing:true` 的虚线节点形式照样显示出来。
- [src/components/studio/ResourceGraph.tsx](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/src/components/studio/ResourceGraph.tsx)：按层级（Agent/Workflow/Skill/Tool）分行渲染 + SVG 曲线连线 + antd Tooltip 悬停显示该节点的 description。
- 接入位置：[AssetTable.tsx](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/src/components/studio/AssetTable.tsx) 的操作列新增 **Graph** 按钮，点击任意一行（不限于 Agent，Workflow/Skill/Tool 单条也能看自己往下的调用树）弹出 Modal 展示。
- `prompt/email_agent_graph.html` + `prompt/generate-graph.mjs` 是之前做的一份离线静态快照/演示版本，保留作为可脱离本地 dev server 分享的备份；日常查看请直接用 Studio 里的 Graph 按钮（自动跟随资源文件更新，无需手动重新生成）。

## 9. email-agent 资源 + 运行表单（已实现）

- [packages/agents/email-agent.json](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/packages/agents/email-agent.json)：正式的 agent 资源定义，`inputFields` 声明了 `type/templateCode/region/jiraNo/wordPath` 为必填，`baseTemplate/branch/branchType/shortMsg` 为选填（`branchType` 默认 `feature`，`shortMsg` 留空时从 `templateCode` 自动派生 camelCase）。
- [src/components/studio/AgentRunForm.tsx](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/src/components/studio/AgentRunForm.tsx)：根据 `inputFields` 动态渲染的 antd 表单（必填校验），接到 Assets → Agents 的 **Run** 按钮（只有定义了 `inputFields` 的 agent 才会显示这个按钮）。
- [src/services/emailAgentRunner.ts](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/src/services/emailAgentRunner.ts)：真实（非 LLM 模拟）执行 preflight 步骤 —— repo-sync → 解析目标路径 → 解析 Word 需求 → 检查目标/baseTemplate 文件是否已存在。真正的模板内容撰写/diff 需要人工 review 后再手动进行，不在表单里自动完成（避免对真实生产模板做未经审查的写入）。

### 踩过的坑（已修复）：分支安全闸门

第一次用真实参数（`jiraNo=MYNB-7127`，未传 `branch`）跑 preflight 时，`git-sync-branch` 按计算规则生成了一个**和已有工作分支不同名**的新分支名，于是直接从 master 新建了一个全新分支，使真实仓库脱离了原本的 `feature/MYNB-7127_frank_addMYNBTemplate`（当时已手动 checkout 回去、删除了误建的空分支，未丢失任何提交）。
修复：[server/git.mjs](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/server/git.mjs) 新增 `listBranchesContaining`，[server/tools.mjs](/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/server/tools.mjs) 的 `git-sync-branch` 在未传 `branch` 时，若发现其它分支已包含同一个 `jiraNo` 但命名不完全匹配，直接报错要求显式传 `branch`（或传 `confirmNewBranch:true` 明确确认要新建），不再静默新建分支。

## 10. 待确认问题

| 编号 | 问题 |
|---|---|
| Q1 | 是否同意用 Vite dev-server middleware（Node 侧）方式新增 fs/git/doc 的真实执行能力？还是你已有别的后端方案？ |
| Q2 | Word 解析用 `mammoth`（docx→html/text），PDF 比对/解析用 `pdf-parse` 或 `pdfjs-dist`，是否可以直接 `npm install`？ |
| Q3 | `branchAuthor` 固定写 `frank` 还是做成每次输入参数？ |
| Q4 | 测试时是否允许真的对 `/Users/226838/Documents/company/email-template` 执行 `git checkout/pull/push`（建议先用一个测试分支 + 不 push，或者你指定一个安全的沙盒分支）？ |
