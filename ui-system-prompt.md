# Agent Platform UI System — 搭建提示词

## 项目概述

搭建一个 Agent 开发平台的前端 UI 系统，用于连接 LLM，实现「一句话自动处理日常开发事务」。平台核心概念为 **Agent → Workflow → Skill → Tool** 的四层调用架构。

---

## 技术栈建议

| 层面 | 推荐方案 | 备选 |
|------|---------|------|
| 框架 | React 18+ / Vue 3+ | Next.js / Nuxt |
| UI 组件库 | Ant Design / shadcn/ui | Element Plus |
| 状态管理 | Zustand / Pinia | Redux / Vuex |
| 构建工具 | Vite | Webpack |
| 语言 | TypeScript | — |

---

## 页面结构

### 1. Homepage（首页）— 主 Chat 页面

```
┌──────────────────────────────────────────────────────────┐
│  [Logo/标题]                          [⚙️ 设置齿轮]      │
├──────────────┬───────────────────────────────────────────┤
│              │                                           │
│  Chat 列表   │         主 Chat 对话区域                    │
│              │                                           │
│  ┌────────┐  │  ┌─────────────────────────────────────┐  │
│  │ Chat 1 │  │  │  User: 帮我创建一个登录页面           │  │
│  │ Chat 2 │  │  │  Agent: 好的，我来分析需求...        │  │
│  │ Chat 3 │  │  │  [调用链路可视化]                    │  │
│  │  ...   │  │  │  ...                                │  │
│  │        │  │  └─────────────────────────────────────┘  │
│  │ [+ 新] │  │  ┌─────────────────────────────────────┐  │
│  └────────┘  │  │ 输入框          [☐ 详细日志] [发送]  │  │
│              │  └─────────────────────────────────────┘  │
└──────────────┴───────────────────────────────────────────┘
```

#### 1.1 左侧 Chat 列表
- 展示所有历史对话，按时间倒序排列
- 每个 Chat 项显示：标题（自动截取首条 prompt 前 N 个字）、时间戳
- 支持点击切换当前活跃 Chat
- 底部「+ 新建对话」按钮
- 支持删除/重命名 Chat

#### 1.2 主 Chat 对话区域
- 对话气泡形式展示 user prompt 和 agent response
- Agent 回复中内嵌**调用链路可视化**（树形/流程图），展示 Agent → Workflow → Skill → Tool 的调用关系
- 支持 Markdown 渲染、代码高亮
- 支持流式输出（streaming）

#### 1.3 输入区域
- 多行文本输入框（支持 Shift+Enter 换行，Enter 发送）
- **详细日志 Checkbox**：位于输入框旁边，默认不勾选
  - 不勾选 → 仅记录简单调用链路（节点名称 + 调用关系）
  - 勾选 → 记录详细调用链路（每个节点的输入/输出 JSON + 最终自然语言总结）
- 发送按钮

#### 1.4 右上角齿轮按钮
- 点击跳转到 **Other 页面**（管理页面）

---

### 2. Other 页面 — 资源管理

```
┌──────────────────────────────────────────────────────────┐
│  [← 返回]          Tool / Skill / Workflow / Agent 管理   │
├──────────────────────────────────────────────────────────┤
│  [Tab: Tool] [Tab: Skill] [Tab: Workflow] [Tab: Agent]   │
├──────────────────────────────────────────────────────────┤
│                                                          │
│  列表区域（CRUD 表格）                                     │
│  ┌──────┬──────────┬──────────┬──────────┬────────┐     │
│  │ 名称  │  描述     │  状态     │  更新时间  │  操作   │     │
│  ├──────┼──────────┼──────────┼──────────┼────────┤     │
│  │ ...  │  ...     │  ...     │  ...     │ 编辑/删│     │
│  └──────┴──────────┴──────────┴──────────┴────────┘     │
│                                                          │
│  [+ 新增 Tool / Skill / Workflow / Agent]                │
│                                                          │
└──────────────────────────────────────────────────────────┘
```

#### 2.1 四个 Tab 页
每个 Tab 对应一种资源类型的 CRUD 管理：

| 资源类型 | 说明 | 关键字段 |
|---------|------|---------|
| **Tool** | 原子工具（如 git 操作、文件读写、API 调用） | 名称、描述、输入参数 schema、执行逻辑/命令 |
| **Skill** | 组合多个 Tool 的技能单元 | 名称、描述、关联的 Tool 列表、执行编排 |
| **Workflow** | 组合多个 Skill 的工作流 | 名称、描述、关联的 Skill 列表、流程 DAG |
| **Agent** | 顶层智能体，绑定 Workflow + LLM 配置 | 名称、描述、关联 Workflow、System Prompt |

#### 2.2 资源编辑
- 点击新增/编辑弹出 Modal 或侧边抽屉
- 支持 JSON Schema 编辑 Tool 的输入参数
- Workflow 编辑支持**可视化 DAG 编排**（拖拽 Skill 节点 + 连线）

---

## 配置文件设计

所有配置聚合到**单一配置文件**，位于项目根目录 `config.yaml`（或 `config.json`）：

```yaml
# config.yaml — 所有配置聚合文件

# ========== LLM 配置 ==========
llm:
  provider: "openai"           # openai / anthropic / local
  api_key: "${LLM_API_KEY}"    # 支持环境变量引用
  model: "gpt-4"
  base_url: "https://api.openai.com/v1"
  temperature: 0.7
  max_tokens: 4096

# ========== GitLab 凭证 ==========
gitlab:
  url: "https://gitlab.example.com"
  token: "${GITLAB_TOKEN}"
  username: "your-username"

# ========== Jira 凭证 ==========
jira:
  url: "https://jira.example.com"
  email: "your-email@example.com"
  api_token: "${JIRA_API_TOKEN}"

# ========== 其他集成凭证 ==========
integrations:
  confluence:
    url: "https://confluence.example.com"
    token: "${CONFLUENCE_TOKEN}"
  # 可扩展更多...

# ========== 日志配置 ==========
logging:
  base_dir: "./logs"           # 日志根目录
  simple_mode: true            # 默认简单模式
  retention_days: 30           # 日志保留天数

# ========== 平台配置 ==========
platform:
  name: "Agent Platform"
  port: 3000
  max_chat_history: 50
```

**要求**：
- 配置文件支持 `${ENV_VAR}` 语法引用环境变量，避免敏感信息明文存储
- 启动时校验必填字段
- 支持运行时热加载（修改配置无需重启）

---

## 日志系统设计

### 目录结构

```
项目根目录/
└── logs/
    └── 2026/                    # 年份
        └── 12/                  # 月份
            └── 02/              # 日期
                └── <chat-id>/   # Chat 目录（UUID 或时间戳命名）
                    ├── 001-simple.json     # 第1次对话 — 简单链路
                    ├── 001-detail.json     # 第1次对话 — 详细链路（仅勾选时生成）
                    ├── 002-simple.json     # 第2次对话 — 简单链路
                    ├── 002-detail.json     # 第2次对话 — 详细链路
                    └── ...
```

### 简单日志格式 (`*-simple.json`)

```json
{
  "chat_id": "abc123",
  "timestamp": "2026-12-02T17:20:53+08:00",
  "mode": "simple",
  "user_prompt": "帮我创建一个登录页面",
  "trace": [
    {
      "node_type": "agent",
      "node_name": "frontend-dev-agent",
      "children": [
        {
          "node_type": "workflow",
          "node_name": "create-page-workflow",
          "children": [
            {
              "node_type": "skill",
              "node_name": "generate-component-skill",
              "children": [
                { "node_type": "tool", "node_name": "read-template" },
                { "node_type": "tool", "node_name": "write-file" }
              ]
            },
            {
              "node_type": "skill",
              "node_name": "add-route-skill",
              "children": [
                { "node_type": "tool", "node_name": "read-file" },
                { "node_type": "tool", "node_name": "write-file" }
              ]
            }
          ]
        }
      ]
    }
  ],
  "final_response": "已为你创建登录页面，包含以下文件：..."
}
```

### 详细日志格式 (`*-detail.json`)

```json
{
  "chat_id": "abc123",
  "timestamp": "2026-12-02T17:20:53+08:00",
  "mode": "detail",
  "user_prompt": "帮我创建一个登录页面",
  "trace": [
    {
      "node_type": "agent",
      "node_name": "frontend-dev-agent",
      "input": { "prompt": "帮我创建一个登录页面", "context": {} },
      "output": { "plan": "...", "delegated_to": "create-page-workflow" },
      "children": [
        {
          "node_type": "workflow",
          "node_name": "create-page-workflow",
          "input": { "task": "创建登录页面", "framework": "react" },
          "output": { "status": "success", "files_created": ["Login.tsx"] },
          "children": [
            {
              "node_type": "skill",
              "node_name": "generate-component-skill",
              "input": { "component_name": "Login", "template": "page" },
              "output": { "code": "...", "file_path": "src/pages/Login.tsx" },
              "children": [
                {
                  "node_type": "tool",
                  "node_name": "read-template",
                  "input": { "template_path": "/templates/page.tsx" },
                  "output": { "content": "import React..." }
                },
                {
                  "node_type": "tool",
                  "node_name": "write-file",
                  "input": { "path": "src/pages/Login.tsx", "content": "..." },
                  "output": { "success": true, "bytes_written": 2048 }
                }
              ]
            }
          ]
        }
      ]
    }
  ],
  "final_response": "已为你创建登录页面，包含以下文件：\n- src/pages/Login.tsx\n..."
}
```

### 日志写入规则

| 条件 | 生成文件 |
|------|---------|
| 每次发送 prompt（无论 checkbox 状态） | `{序号}-simple.json` |
| 发送时 checkbox **已勾选** | `{序号}-simple.json` + `{序号}-detail.json` |

---

## 数据流设计

```
User Input (prompt + detail_checkbox)
        │
        ▼
┌──────────────────┐
│   Frontend UI    │
│  (React/Vue)     │
└────────┬─────────┘
         │ HTTP/WebSocket
         ▼
┌──────────────────┐
│   Backend API    │
│  (Node/Python)   │
└────────┬─────────┘
         │
    ┌────┴────┐
    ▼         ▼
┌──────┐  ┌──────────┐
│ LLM  │  │ Log      │
│ API  │  │ Writer   │
└──┬───┘  └──────────┘
   │
   ▼
┌──────────────────┐
│ Agent Orchestrator│
│  Agent → WF →    │
│  Skill → Tool    │
└──────────────────┘
```

---

## 开发阶段规划（一周内）

| 阶段 | 内容 | 预计时间 |
|------|------|---------|
| **Day 1** | 项目脚手架搭建、路由配置、基础布局（Homepage + Other 页面骨架） | 1天 |
| **Day 2** | Homepage Chat 列表 + 对话区域 UI（静态数据） | 1天 |
| **Day 3** | 输入区域 + 详细日志 Checkbox + 发送逻辑（mock） | 1天 |
| **Day 4** | Other 页面 — Tool/Skill/Workflow/Agent CRUD 管理 | 1天 |
| **Day 5** | 配置文件加载模块 + 日志系统（简单/详细两种模式） | 1天 |
| **Day 6** | 对接后端 LLM API + 调用链路可视化 + 流式输出 | 1天 |
| **Day 7** | 联调测试、Bug 修复、文档完善 | 1天 |

---

## 关键交互细节

1. **新建 Chat**：点击「+ 新建对话」→ 左侧列表新增一项 → 自动切换到新 Chat → 聚焦输入框
2. **发送消息**：Enter 发送（Shift+Enter 换行）→ 输入框禁用 → 显示 loading → 流式展示回复 → 恢复输入框
3. **详细日志 Checkbox**：每次发送后自动重置为未勾选状态（默认不选中）
4. **调用链路展示**：在 Agent 回复中以可折叠树形组件展示，节点类型用不同颜色/图标区分
5. **配置热加载**：修改 `config.yaml` 后自动生效，无需重启
6. **日志清理**：根据 `retention_days` 配置自动清理过期日志

---

## 注意事项

- 配置文件中的敏感信息（API Key、Token）必须通过环境变量注入，不可硬编码
- 日志文件按天归档，方便定位问题
- 前端 UI 先以 mock 数据跑通，再逐步对接真实后端
- 调用链路可视化建议使用轻量树形组件（如 react-flow 或自绘 SVG），避免引入过重依赖
