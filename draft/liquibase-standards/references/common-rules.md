# 通用规则

## 1. 适用范围

### 1.1 适用对象

- 多地区服务（`owb-nb`、`venus-*`、`owb-*`）中的 Liquibase XML changeset 文件。
- 用途：生成新的 changeset，或审查已有 changeset。

### 1.2 单地区 / 多地区

| 服务类型 | context 规则（§6.1、§7.1） | 其他规则 |
|---|---|---|
| 多地区服务 | 适用 | 全部适用 |
| 单地区服务 | 不适用 | 全部适用 |

无法确定服务类型时，按 §3 向用户确认，**不得默认按单地区处理**。

### 1.3 不在本 skill 范围

- 环境配置文件（`application-*.properties` / `application-*.yml`）的变更规范，见 §10.2 的附注。
- 业务 SQL 的性能优化。

---

## 3. 前置确认

### 3.1 必须确认的信息

| 信息 | 用途 | 缺失时的处理 |
|---|---|---|
| Jira ticket 号（如 `NBID-4224`） | `author`、`creator`、`modifier`、文件名 | **必须向用户提问确认**，严禁推断 |
| 目标地区（如 ID / MY / PH） | DML 的 `context` | 按 §3.2 由 ticket 前缀推断；`VENUS-` 开头或前缀不在表中时向用户提问 |
| 服务类型（单地区 / 多地区） | 是否适用 context 规则 | 无法从服务名判断时向用户提问 |
| 目标表及变更内容 | 生成 SQL | 不完整时向用户提问 |

> ⚠️ **严禁行为**：不得从当前打开的文件名、编辑器标签页、历史对话或其他上下文推断 ticket 号并直接使用。每次生成任务都必须使用用户**在本次请求中明确提供**的 ticket 号。

### 3.2 Ticket 前缀 → context 映射

| Ticket 前缀 | context | 处理方式 |
|---|---|---|
| `NBID` | `id` | 直接使用 |
| `CUNB` | `id` | 直接使用 |
| `MYNB` | `my` | 直接使用 |
| `PHNB`、`PHOWB` | `ph` | 直接使用 |
| `MDLTH` | `th` | 直接使用 |
| `MDLHK` | `hk` | 直接使用 |
| `VNNB` | `vn` | 直接使用 |
| `MDLJP` | `jp` | 直接使用 |
| `OPPC` | `hk,hk_pc` | 直接使用（见 §7.1 OPPC 规则） |
| `VENUS` | — | **必须向用户确认是否需要加 context**，以及加哪些地区 |
| 其他前缀 | — | 无法推断，必须向用户提问 |

- 前缀匹配不区分大小写（如 `oppc-123` 与 `OPPC-123` 相同）。
- 按映射表得出 context 后，须在回复中写明"根据 ticket 前缀 `XXX` 使用 context=`xx`"，便于用户核对。
- 仅 DML 适用本表；DDL 一律不加 context（§6.1）。

---

## 4. 变更类型判定

### 4.1 判定规则

| 写法 | 类型 |
|---|---|
| `<addColumn>`、`<dropColumn>`、`<renameColumn>`、`<modifyDataType>`、`<createTable>`、`<dropTable>`、`<createIndex>`、`<dropIndex>`、`<addUniqueConstraint>` 等结构变更标签 | DDL |
| `<insert>`、`<update>`、`<delete>`、`<loadData>` | DML |
| `<sql>` 内语句以 `ALTER` / `CREATE` / `DROP` / `TRUNCATE` / `RENAME` 开头 | DDL |
| `<sql>` 内语句以 `INSERT` / `UPDATE` / `DELETE` 开头 | DML |

> `<sql>` 标签**不得**一律视为 DML，必须按其中的语句判定。

### 4.2 禁止混合【Blocker】

同一个 changeSet **不得**同时包含 DDL 和 DML。

原因：DDL 必须不加 context，DML 必须加 context，两者混合时无法同时满足。出现混合时，必须拆分为独立的 changeSet，并按 §4.3 分别放在不同文件中（DDL 文件序号在前，DML 在后）。

### 4.3 一个文件只能有一个 changeSet【Blocker】

- 每个 Liquibase XML 文件中**只能包含一个** `<changeSet>`。
- 一次需求需要多个 changeSet 时（如 DDL + DML、不同表的变更），必须生成多个文件，每个文件一个 changeSet。
- 多个文件的执行顺序由文件名序号（§10.1）和 changelog 的 include 顺序决定，生成时须在回复中说明顺序。

---

## 5. 标识值规则

### 5.1 时间戳格式

| 格式 | 示例 | 说明 |
|---|---|---|
| `ZZZ{yyyy}{MM}{dd}{HH}{mm}{ss}` | `ZZZ20260521172401` | `ZZZ` 前缀 + 14 位数字，共 **17 位**；取生成时的本地时间，精确到秒 |

### 5.2 三值一致【Blocker】

同一个 changeSet 内，以下三个值**必须完全相同**：

```
changeSet id  =  SQL 中写入的 trans_id  =  sqlCheck 中 trans_id >= 的下限
```

目的：通过 id 直接定位对应的数据变更记录，实现 changeset 与数据行的双向追溯。

### 5.3 唯一性与递增【Blocker】

- changeSet id 在同一服务内**必须全局唯一**。
- 一次生成多个文件（每个文件一个 changeSet）时，changeSet id 从当前时间开始**按秒递增**（如 `…172401`、`…172402`），不得重复。
- 生成前应检查目标 changelog 目录中是否已存在相同 id。

### 5.4 时间字段

- `gmt_create`、`gmt_modified` 统一使用 `yyyy-MM-dd HH:mm:ss` 格式。
- 生成时**建议**取与 changeSet id 对应的时间（如 `ZZZ20260521172401` 对应 `'2026-05-21 17:24:01'`）。
- **不要求完全一致**：审查时发现 gmt 时间与 changeSet id 时间不一致，只需在结果中**提醒**，不视为违规，不阻断输出。

### 5.5 UUID 规则【Blocker】

- INSERT 的 `id` 必须是标准 UUID：`xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx`，全部为十六进制字符。
- 禁止使用自行拼接的值（如 `abc-001`、日期字符串）。
- **豁免**：目标表为 `flowable.bpm_proc_act_button`（含不带 schema 的 `bpm_proc_act_button`）时，`id` 不强制 UUID，其余必填字段规则不变。

---
