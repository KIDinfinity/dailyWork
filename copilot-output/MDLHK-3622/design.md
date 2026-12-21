## 需求分析

### 业务背景
这是一个 SIT 缺陷（SIT S202612110128），关联 Story GTO-7748 下的子任务 GTO-2217（Customer Platform Access – CPA）。当前在 OPUS 系统中创建一个 CPA 个人保险案件（Individual PI Case）后，查看交易信息（Transaction Information）时，缺少 **Current Customer Platform Access Flag** 字段的展示。

### 验收标准
1. 在 CPA 个人保险案件的政策层面（Policy Level），必须展示 **Current Customer Platform Access Flag** 字段
2. 该字段应显示在交易信息（Transaction Information）区域
3. 期望展示效果参考附件中的截图（image-20261211-093010.png）

### 技术约束
- 标签：`VenusSprint197`
- 优先级：`3-Medium`
- 当前状态：`Created`（待开始）
- 负责人：Frank Xie
- 无组件标记、无评论、无链接单据

### 依赖关系
- 依赖上游 GTO-7748 Story 的需求定义
- 可能涉及 venus-message-center、venus-misc 等微服务的模板或字典配置
- 需要确认 CPA 案件类型的数据结构和展示逻辑

## 修改方案

### 受影响模块

基于代码库探索，以下模块可能需要修改：

| 模块 | 路径 | 可能变更点 |
|------|------|------------|
| venus-message-center | `/Users/226838/Documents/company/venus-message-center` | 消息模板中可能缺少 CPA 相关字段定义 |
| venus-misc | `/Users/226838/Documents/company/venus-misc` | 字典配置（misc_dict_sub_type）可能缺少 CPA Flag 的字典项 |
| OPUS 前端/后端 | （未在给定目录中探索） | 交易信息展示接口需增加字段映射 |

### 具体修改

#### 1. 字典配置（venus-misc）
- 检查 `venus-misc.misc_dict_sub_type` 表中是否存在 “Current Customer Platform Access Flag” 的字典子类型记录
- 如不存在，需新增一条字典子类型数据，关联到合适的字典类型（如客户平台访问标记）
- 参照已有的 XML 变更脚本模式：`20240117-01-insertData-venus_misc.misc_dict_sub_type195110812.xml`

#### 2. 消息/渲染模板（venus-message-center）
- 搜索与 “Customer Platform Access” / “CPA” / “Transaction Information” 相关的模板文件
- 在政策级展示模板中添加 `Current Customer Platform Access Flag` 字段
- 确保数据源（Data Source）接口能正确获取该字段值

#### 3. OPUS 业务逻辑
- 确认 CPA 案件的数据对象（如 `CaseDTO`、`PolicyDTO`）是否已包含 `currentCustomerPlatformAccessFlag` 属性
- 若已包含但未展示，需要补充映射逻辑
- 若未包含，需要从数据源层补充字段获取逻辑

### 数据流
```
CPA Case 创建 → OPUS 数据库存储 → 查询接口(API) → 前端渲染模板(venus-message-center)
                                                              ↓
                                                字典翻译(venus-misc) → 最终展示 Flag 字段
```

### API 变更
- 如果后端接口缺少字段，需要修改 Case/Policy 详情查询接口的返回 DTO，增加 `currentCustomerPlatformAccessFlag` 字段

## 风险评估

### 风险点

#### P0 - 阻塞性风险
1. **主数据缺失**：若客户平台访问标记（Current Customer Platform Access Flag）在 CPA 案件的底层数据源（如核心系统）中不存在，则需要在数据同步层先补充字段，工作量可能较大。

#### P1 - 高影响风险
2. **字典配置遗漏**：如果只添加上游数据而忘记在 `venus-misc` 中新增字典子类型条目，可能导致字段值无法翻译或前端无法正确渲染下拉/单选控件。
3. **模板缓存**：消息模板更新后，可能存在 Redis 或本地缓存，需要确认模板刷新机制，否则修改后可能不立即生效。

#### P2 - 中等影响风险
4. **环境差异**：SIT 环境发现的问题可能与本地/开发环境的配置不同步，需要确认 SIT 专属的 `azure-pipelines-my-sit.yml` 是否已包含最新的字典和模板变更脚本。

#### P3 - 低影响风险
5. **回归测试**：添加新字段后，需要验证 CPA 案件的列表、搜索、导出等功能是否仍正常，避免因字段类型或空值处理导致的序列化异常。

### 边缘场景
- **Flag 值映射**：如果该 Flag 的值包含 `Y/N`、`true/false`、`1/0` 等多种可能格式，需要统一翻译成用户可读的中文/英文描述。
- **非 CPA 案件**：确保其他案件类型（如 Group PI 或 Non-CPA 案件）不会因此额外展示不应有的字段。
- **历史案件**：已创建的 CPA 案件如果补历史数据，字段可能为空，需处理空值展示为 “N/A” 或 “-”。

---
*设计文档已生成至 `/Users/226838/Documents/company/project_agent/dailyWork/copilot-output/MDLHK-3622/design.md`*