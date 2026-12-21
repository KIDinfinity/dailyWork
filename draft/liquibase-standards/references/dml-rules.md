## 7. DML 规则

### 7.1 通用规则

| # | 规则 | 级别 |
|---|---|---|
| M1 | 多地区服务中**必须**添加 `context`，值与目标地区一致；**例外**：`VENUS-` ticket 经用户确认不加 context 时，须在 changeSet 注释中写明"经用户确认不加 context" | Blocker |
| M2 | changeSet 内容只包含本 ticket 的变更，不得混入其他 ticket 的数据 | High |
| M3 | 同表相关的 DELETE / INSERT / UPDATE 放在同一个 changeSet 中 | High |

**context 取值**

| 地区 | context |
|---|---|
| Indonesia | `id` |
| Philippines | `ph` |
| Malaysia | `my` |
| Thailand | `th` |
| Vietnam | `vn` |
| Hong Kong | `hk` |
| Japan | `jp` |
| Hong Kong（OPPC 项目） | `hk,hk_pc` |

- context 值**大小写不敏感**，`th`、`TH`、`Th` 均视为同一个有效值。
- **context 大小写不构成问题，不得作为提醒输出**。审查时发现 `context="TH"` 而映射表写 `th`，判定为**通过（✅）**，不得标记为"部分通过""风格不符""建议改小写"等，也不得写入问题列表或重要提醒。
- 多个地区用英文逗号分隔、不加空格，如 `context="id,my"`。
- **OPPC 规则**：`OPPC-` 开头的 ticket，DML 必须写 `context="hk,hk_pc"`。presit 按 `hk` 执行；OPPC 环境只有带 `hk_pc` 才会执行，缺少会导致 OPPC 环境没有该数据。
- **VENUS 规则**：仅按 **ticket 前缀**判断，与所改仓库无关（如 `NBID-xxx` 的需求即使改在 `venus-bpm` 中，也按 §3.2 直接使用 `id`）。`VENUS-` 开头的 ticket，是否加 context、加哪些地区，必须先向用户确认，不得自行决定；用户确认不加 context 时，须在 changeSet 注释中写明"经用户确认不加 context"。
- 允许使用 Liquibase 条件表达式区分环境，如 `th and !omp_th_prod`（非 prod）/ `th and omp_th_prod`（prod），须在 changeSet 注释中说明原因。
- 除 VENUS 规则中用户明确确认的情况外，**需要在全部地区执行时，必须显式列出全部地区**，不得省略 context。

**ticket 污染判定（M2）**

- 视为污染：SQL 的数据值（如 `creator`、`modifier`）中出现非本 ticket 的 ticket 号。
- 不视为污染：注释中引用的关联 ticket；与 ticket 格式相似的普通字符串（如 `UTF-8`、`SHA-256`、`ISO-8859-1`）。
- **`creator` / `modifier` 与 `changeSet.author` 不一致时，只做提醒，不判违规**。详见 §7.2 的"归属字段一致性判定"。

### 7.2 INSERT 规则

| # | 规则 | 级别 |
|---|---|---|
| I1 | 必须包含全部必填字段（见下表） | Blocker |
| I2 | `id` 必须为标准 UUID（豁免见 §5.5） | Blocker |
| I4 | INSERT **不要求**添加 preConditions；已添加的允许保留。审查时**不提醒、不标记、不影响结论**，视为合规 | — |

**INSERT 必填字段**

| 字段 | 取值 |
|---|---|
| `id` | 标准 UUID（§5.5） |
| `creator` | 本次 ticket 号，与 `author` 一致 |
| `gmt_create` | 生成时间（§5.4） |
| `modifier` | 与 `creator` 一致 |
| `gmt_modified` | 与 `gmt_create` 一致 |
| `is_deleted` | `'0'` |
| `trans_id` | 与 changeSet id 一致（§5.2） |

> 以上规则同时适用于 `<sql>` 写法和 `<insert>` 标签写法。

**归属字段一致性判定（`creator` / `modifier` 与 `author`）**

审查时，`creator`、`modifier` 与 `changeSet.author` 不一致，**只做提醒，不判定为违规**，不写入问题列表，不影响审查结论。

| 情况 | 判定 | 级别 |
|---|---|---|
| 三值完全一致 | ✅ 通过 | — |
| `creator` / `modifier` 与 `author` 不一致（如 `author="liquibase_ui_editor"`、`creator="/MDLTH-7852"`） | ⚠️ 提醒（列出实际值，供用户判断是否有意为之） | 提醒 |
| `creator` / `modifier` / `author` **字段缺失** | ❌ 不通过 | Blocker |
| `creator` / `modifier` **值为空字符串或仅含空白** | ❌ 不通过 | Blocker |

提醒输出要求：

- 在自检结果中把第 9 项标为 **⚠️ 提醒**（不是 ❌），并写明 `author` / `creator` / `modifier` 的实际取值。
- 不作为问题写入「发现的问题」章节，不参与 Blocker / High 统计。
- 若同时存在字段缺失或空值，则按 Blocker 处理，此时不受本提醒规则豁免。

> 原因：`creator` / `modifier` 反映数据写入来源，可能是 UI 工具（如 `liquibase_ui_editor`）或其他 ticket 关联写入，与 `author`（changeSet 归属）在语义上不必然相同。
>
> `<loadData>`（CSV 加载）的必填列要求暂未定义。生成或审查中遇到 `<loadData>` 时，**必须向用户确认**是否按本节要求检查必填列，不得自行决定。

### 7.3 UPDATE 必填 SET 字段

| # | 规则 | 级别 |
|---|---|---|
| U1 | SET 子句必须包含 `modifier`、`gmt_modified`、`trans_id` | Blocker |

| 字段 | 取值 |
|---|---|
| `modifier` | 本次 ticket 号 |
| `gmt_modified` | 生成时间（§5.4） |
| `trans_id` | 与 changeSet id 一致（§5.2） |

> 同时适用于 `<sql>` 写法和 `<update>` 标签写法。

### 7.4 UPDATE preConditions

| # | 规则 | 级别 |
|---|---|---|
| U2 | 必须添加 `<preConditions onFail="HALT">` + `<sqlCheck expectedResult="0">` | Blocker |
| U3 | sqlCheck 的 `trans_id >=` 下限与 changeSet id 一致 | Blocker |

**sqlCheck 构造规则**

1. 使用 `SELECT COUNT(1) FROM <schema>.<table>`。
2. WHERE 条件取 UPDATE 的定位条件，并追加 `AND trans_id >= '<changeSet id>'`。
3. `expectedResult="0"`：不存在已被本次或更晚变更修改过的目标数据时，才允许执行。
4. `onFail="HALT"`：条件不满足时立即终止部署。

**SET 修改了 WHERE 字段时的写法**

如果 SET 修改了 WHERE 中使用的字段（如 `SET benefit_sub_type = 'TFL' WHERE benefit_sub_type = 'CFL'`），执行后原 WHERE 已匹配不到这些行，sqlCheck 无法检测出"已执行"。此时：

- sqlCheck 的 WHERE **改用不会被修改的定位条件**（如 `id`、其他业务键），再追加 `trans_id >=` 条件；
- 如果没有其他稳定的定位条件，使用修改**后**的值构造 sqlCheck，并在 changeSet 注释中说明。

> 说明：Liquibase 本身通过 DATABASECHANGELOG 防止同一 changeSet 重复执行。本规则的主要作用是检测目标数据是否已被本次或更晚的变更修改，防止覆盖较新的数据。
