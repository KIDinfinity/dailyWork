我想要保持首页干净一点，把功能入口不放在首页，放在首页小齿轮点进去的页面，而且刚才加的是workflow的generate和test页面，后面还需要 tool、skill、agent的create+test页面的，我想要页面功能聚合一点比较好理解。但是 tool、skill、agent 的 create后review的东西 和test的 格式可能不太一样，但是大致都是一样的： 调用链路（tool可能没有调用链路）、是否被正常调用、输入输出（这个可能有很大区别，tool就是输入输出，skill、workflow就是完整调用链路，agent是调用什么workflow），所以页面做成tab是不是好一点（当前只做workflow，剩下三个空着先）

---

# Workflow Feature Organization - Q&A

## Q1: PlanTester（测试 Agent 选哪些 workflow / skill / tool 生成 plan）应该放在哪一级 Tab 的 Test 下？

### Answer

PlanTester 这个名称不太准确。

实际上只需要保留：

- Tool
- Skill
- Workflow
- Agent

四个层级即可。

之前的 Resource Table 可以作为跳转入口，直接跳转到对应页面。

### Options

#### Option 1

放在 Workflow 的 Test 下（保持现状）

原因：

- 当前唯一实现的测试能力就在 Workflow 层。

#### Option 2

放在 Agent 的 Test 下

原因：

- Plan 本质是在测试 Agent 的 Planning 能力。

---

## Q2: 现有的手动增删改查表格（ResourceTable）怎么处理？

### Answer

根据前一个问题的结论，这个 Table 可以作为：

- 管理页面
- 跳转目标页面

的统一入口。

### Options

#### Option 1

删除 ResourceTable

原因：

- 后续全部通过 Create（AI 生成）+ 保存 来创建资源。
- 不再手动维护资源表格。

#### Option 2

保留 ResourceTable

用途：

- Create 页面下的资源管理区域。
- 展示 AI 生成的新资源。
- 展示已有资源列表。

#### Option 3

保留 ResourceTable

用途：

- 作为一级 Tab 下独立的「Manage」页面。
- 与 Create / Test 页面并列。

---

## Q3: 是否删除独立路由：

- /workflow-designer
- /plan-tester

（迁移后仅通过齿轮页 Tab 访问）

### Answer

**True**

说明：

- 删除独立路由。
- 所有功能统一收敛到 Settings（齿轮）页面下。
- 通过 Tool / Skill / Workflow / Agent 相关 Tab 进入。

---
