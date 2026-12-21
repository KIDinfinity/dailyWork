## 9. 自检清单

生成或审查完成后，**必须**逐项检查，并在回复中以表格列出每项结果（✅ / ❌ / ⚠️ 重要提醒 / ⚠️ 待用户确认 / 不适用）。

| # | 检查项 | 级别 | 章节 |
|---|---|---|---|
| 1 | ticket 号由用户在本次请求中明确提供 | Blocker | §3.1 |
| 2 | DDL 与 DML 未混在同一 changeSet | Blocker | §4.2 |
| 3 | 每个文件只有一个 changeSet | Blocker | §4.3 |
| 4 | changeSet id 格式为 17 位 `ZZZyyyyMMddHHmmss`，全局唯一 | Blocker | §5.1、§5.3 |
| 5 | changeSet id = trans_id = sqlCheck 下限 | Blocker | §5.2 |
| 6 | DDL 未加 context（多地区服务） | Blocker | §6.1 D1 |
| 7 | DDL 有 `preConditions onFail="MARK_RAN"`，检查条件正确 | Blocker | §6.1 D2、§6.2 |
| 8 | DML 有正确的 context（按 §3.2 映射；OPPC 为 `hk,hk_pc`；VENUS 已向用户确认）。**大小写不敏感**，`TH` 与 `th` 等价，均判通过，不得作为提醒 | Blocker | §3.2、§7.1 M1 |
| 9 | INSERT 包含全部必填字段，id 为标准 UUID。**`creator` / `modifier` 与 `author` 不一致只做提醒，不判违规**（字段缺失或空值仍为 Blocker） | Blocker | §7.2 |
| 10 | UPDATE 的 SET 包含 modifier / gmt_modified / trans_id | Blocker | §7.3 |
| 11 | UPDATE 有 `preConditions onFail="HALT"` + sqlCheck | Blocker | §7.4 |
| 12 | changeSet 内容只属于本 ticket | High | §7.1 M2 |
| 13 | 同表 DML 在同一 changeSet | High | §7.1 M3 |
| 14 | DELETE 条件为 `id` 或本批 `trans_id`；使用业务字段时列为重要提醒（不阻断） | 重要提醒 | §7.5 X1、X2 |
| 15 | DELETE + INSERT 替换：同一 changeSet、先删后插；被删记录为同一业务记录或本批数据（按 §7.6 依据 0–3 判定，无法判定时询问用户） | High | §7.6 R1、R2 |
| 16 | 字段长度 / 类型与 AC 一致 | Medium | §6.3 |
| 17 | INSERT 自带 preConditions 视为合规，**不提醒、不标记、不影响结论** | — | §7.2 I4 |
| 18 | gmt_create / gmt_modified 与 changeSet id 时间一致（不一致仅提醒） | 提示 | §5.4 |
| 19 | 文件名符合 `yyyyMMdd-序号-操作-ticket号.xml`，ticket 号后可带任意附加段（如 `-mg`、`-xx`）仍算符合。**文件名问题一律仅作提醒**，不阻断、不写入问题列表、不影响结论 | 提醒 | §10.1 |

**处理规则**

- **Blocker / High** 未通过：禁止输出最终结果，必须先修正再重新自检。
- **⚠️ 重要提醒**：不阻断输出，但必须在结果**最前面**单独列出，并按 §7.5 X2 说明范围、风险和替代建议。
- **⚠️ 待用户确认**：先向用户提问，得到答复后再判定该项结果。
- **Medium** 未通过：可以输出，但必须在回复中列出问题和建议。
- **提醒 / 提示** 项未满足：仅作提醒，不影响输出，不写入「发现的问题」章节。

---
