# DELETE 及替换审查

### 7.5 DELETE 规则

| # | 规则 | 级别 |
|---|---|---|
| X1 | **推荐** DELETE 的 WHERE 条件使用以下两种之一：① 按 `id`；② 按 `trans_id`，且该值 = 本 changeSet id = 本 changeSet 中 INSERT 的 trans_id | 推荐 |
| X2 | DELETE 使用其他条件（业务字段，如 `dict_code`、`type_code`、`role_code`；或与本 changeSet 不一致的 `trans_id`）时，**不判定为不通过**，但必须作为**重要提醒**输出（见下文） | 重要提醒 |

**X2 重要提醒的输出要求**

审查或生成结果中出现业务字段 DELETE 时，agent 必须：

1. 在自检结果**最前面**单独列出"⚠️ 重要提醒"，不得只放在表格中。
2. 写明 WHERE 条件，以及可能命中的范围（如"8 个 dict_code × 2 种 language，最多 16 行"）。
3. 指出风险：可能删除其他 ticket / 其他地区写入的记录。
4. 与本 changeSet 的 INSERT 对比：说明删除范围是否大于插入范围（如"删除最多 16 行，仅插入 1 行"）。
5. 给出替代建议：改为按 `id` 删除，并附查询待删记录 id 的 SQL。
6. 由用户决定是否保留，agent 不得自行改写为按 id 删除。

**生成时**：agent 默认按 `id` 或本批 `trans_id` 生成 DELETE；只有用户明确要求按业务字段删除时，才生成业务字段 DELETE，并在 changeSet 注释中写明删除范围和原因。

**说明**

- 按 `trans_id` 删除**只能清理本 changeSet 写入过的数据**（如手工 patch、执行中断的残留），无法删除其他变更写入的旧记录。
- 单纯的 DELETE（没有对应的 INSERT）同样适用 X1、X2 和 §7.1 的通用规则，但不适用 §7.6 R2。

### 7.6 DELETE + INSERT 记录替换

| # | 规则 | 级别 |
|---|---|---|
| R1 | 替换同一张表的记录时，DELETE 与 INSERT 必须在**同一个 changeSet** 中，先 DELETE 后 INSERT | High |
| R2 | 按 `id` 删除时，被删除的记录必须是本次替换的**同一业务记录**或**本批数据**，不得删除其他记录（判定见下文）；业务字段 DELETE 不适用 R2，按 §7.5 X2 重要提醒处理 | High |

**R2 判定结果**

| 情况 | 结果 |
|---|---|
| DELETE 的 `id` 与 INSERT 的 `id` 相同 | ✅ 通过 |
| 按 `trans_id` 删除，且 trans_id = 本 changeSet id = INSERT 的 trans_id | ✅ 通过 |
| `id` 不同，有依据证明被删的是**同一业务记录的旧版本** | ✅ 通过 |
| `id` 不同，有依据表明被删的是**其他记录** | ❌ High |
| `id` 不同，按依据 0–2 仍无法判断 | ⚠️ 必须询问用户，不得直接判定违规或通过 |

**R2 判定依据（按顺序执行）**

0. **搜索仓库**：在当前仓库的 changelog 目录中搜索被删 `id`，找到**最早写入该 id 的 INSERT**，将其业务列与本次 INSERT 逐列比对。业务列指除系统字段（`id`、`creator`、`gmt_create`、`modifier`、`gmt_modified`、`is_deleted`、`trans_id`）以外的列；能明确识别业务键时，以业务键为准。
   - 业务键相同 → 同一业务记录的旧版本，✅ 通过。
   - 业务键不同 → 删除了其他记录，❌ High；在结果中列出来源文件和差异列。
   - 搜索不到（如手工 patch 的数据）→ 继续依据 1。
   - 无法确定哪些列构成业务键 → 列出比对结果，向用户确认。
1. **changeSet 注释**：注释中写明被删记录的业务键（推荐写法如下），与本次 INSERT 比对。
2. **用户提供的信息**：用户在对话中确认，或提供被删记录的查询结果。
3. 以上都无法判断 → **询问用户**："被删 id `xxx` 是否为同一业务记录的旧版本？"

推荐注释写法：

```xml
<!-- 替换旧记录: id=<被删 id>
     (业务键: region=TH, application=venus-product-center, code_type=productChannelFollowSystemCode) -->
```

> R2 仅在 DELETE 与 INSERT 针对同一张表、且表示记录替换时适用。

---
