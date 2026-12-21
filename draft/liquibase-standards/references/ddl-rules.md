## 6. DDL 规则

### 6.1 规则汇总

| # | 规则 | 级别 |
|---|---|---|
| D1 | 多地区服务中**不加** `context`，确保所有地区 schema 一致 | Blocker |
| D2 | **必须**添加 `<preConditions onFail="MARK_RAN">`，防止重复执行报错 | Blocker |
| D3 | 字段长度 / 类型变更必须与 AC 约定一致（见 §6.3） | Medium |

### 6.2 preConditions 检查条件

| 操作 | preConditions 内容 |
|---|---|
| addColumn | `tableExists` + `not columnExists` |
| dropColumn | `tableExists` + `columnExists` |
| renameColumn | `columnExists`（旧列）+ `not columnExists`（新列） |
| modifyDataType | `tableExists` + `columnExists` |
| createTable | `not tableExists` |
| dropTable | `tableExists` |
| createIndex | `tableExists` + `not indexExists` |
| dropIndex | `indexExists` |
| `<sql>` 形式的 ALTER | 按实际操作选用以上条件；无法用标签表达时使用 `sqlCheck` 查询 `information_schema` |

> **onFail 取值说明**：DDL 用 `MARK_RAN`，对象已存在 / 不存在时跳过并标记为已执行；DML 的 UPDATE 用 `HALT`，数据状态异常时终止部署（§7.4）；INSERT 不要求加 preConditions，已添加的允许保留且视为合规、无需提醒（§7.2 I4）。

### 6.3 字段长度与 AC 一致

- AC / 设计文档指定了具体长度（如 `varchar(512)`）时，使用该值。
- AC 描述为"无限制"时，优先使用 `TEXT`，或使用 `varchar(2000)` 并附注释说明。
- 不得自行以"`varchar(256)` 足够"代替"无限制"的需求；如需调整，须与需求方确认并在 ticket 中记录。

---
