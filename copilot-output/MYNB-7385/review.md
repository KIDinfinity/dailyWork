# 代码审查报告：MYNB-7385 后端（venus-envoy）

- **Jira**：[MYNB-7385 - [MHIT]TAK DTC UW Requirement letter & Email](https://fwdctc.atlassian.net/browse/MYNB-7385)
- **仓库**：`venus-envoy`（`owb-nb`、`venus-message-center` 本单无改动）
- **审查范围**：`origin/presit` 上 message 含 `MYNB-7385` 的 1 个提交（3 个文件，+180）
  - `venus-envoy`：`cff8d925c`（2026-12-11，Johnny Mo）
- **审查日期**：2026-12-11
- **依据**：设计文档、Jira MYNB-7385（设计明细 2026-12-11 12:22 版）、`CONVENTIONS.md`、`LIQUIBASE.md`、`my`（presit，10.22.170.8）实际数据

---

## 改动概览

| 文件 | changeSet | 内容 |
|------|-----------|------|
| `20261211-01-updateData-evy_cfg_correspondence_attachment_info-MYNB-7385.xml` | `ZZZ20261211142929` | attachment：2 更新 + 2 新增 |
| `20261211-02-insertData-evy_cfg_letter_doc-MYNB-7385.xml` | `ZZZ20261211142930` | letter_doc：2 新增 |
| `20261211-03-insertData-evy_cfg_reason_job_condition-MYNB-7385.xml` | `ZZZ20261211142931` | reason_job_condition：4 新增 |

共 8 条新增 + 2 条更新配置记录。无 Java 改动、无 DDL、无历史业务数据 patch。

---

## Findings

### P0 — 阻塞项

无。

### P1 — 需修复项

无。

### P2 — 建议优化

1. **既有数据不一致（非本单引入）**：`38274492-…`（`P_BP_PND_PremiumReconciliation` job）下原有的 3 条 channel `07` 条件行，其 `code` 字段值是 `P_BP_PND_PremiumShortfall`，与所属 job 的 code 不一致（`trans_id=865f2019-…`，MYNB-6562 遗留）。匹配逻辑按 `reason_job_id` 取条件列表、不使用 `code` 字段，因此无功能影响；本单新增行 `code` 填写正确。

### P3 — 观察/建议性

1. **`subsequent_action` 未改**：Jira 要求 Further Requirement 的 `Due Date Limitation = None`，但 `subsequent_action` 在 `evy_cfg_reason_job` 主行上，condition 行无法覆盖（`resetByConditionConfigV2` 只覆盖 `reference_operation_type` / `cron` / `unit` / `is_working_day`）。4 条 parent job 仍为 `limited by [P_BP_PND_CampaignCase, P_BP_PND_ProductWithdrawal]`。**业务已确认接受保留现有限制**。

2. **`decisionReason` 依赖 NBMY-5583**：owb-nb 提交 `6b6620b737f` 必须已上线，否则 `{"decisionReason":"N035"}` 永远命中不到，只会走 `!=N035` 的标准信件（不报错）。已确认该提交在 presit。

3. **`Cancel_Notice_Email` 影响面**：其 relation condition 无 `contractType` 限制，覆盖所有 `!=['02','07']` 渠道（01 / 03 / 06 / 08）的全部 TKF 案件。**业务已确认按 Jira 实现**。

4. **`Cancel_Notice_Email` receiver cc** 含 4 个固定邮箱（`grey.chen` / `amy.chen` / `reborn.liao` / `Frank.Xie`），N035 分流后仍会收到；Jira 写「Follow existing」，未要求调整。

5. **02 + MT1 无 Withdrawn 信件**（既有行为）：`MHIT_Withdrawn_EPFOL` 要求 MT2/MT3、`Cancel_Notice_Email` 排除 02、`Cancel_Notice_Email_BancaPortal` 仅 07。MT1 实际走 channel `03`，不涉及。

---

## 注意事项

- `Extend Rule`：Jira 写 `None`，parent job 的 `extend_cron` 本就为 NULL，无需改动。
- `condition` 行只能覆盖 `reference_operation_type` / `cron` / `unit` / `is_working_day`，不能覆盖 `subsequent_action` 与 `extend_*`。
- TKF 的 `evy_cfg_letter_doc.company_code` 保持为空，不得沿用 FIB 的 `5`。
- 不得删除 Premium 现有 channel `07` 的 3 条 condition。
- `decisionReason` 依赖 NBMY-5583 的 owb-nb 提交 `6b6620b737f`。

---

## 结论

可合入，无阻塞待办。

后端配置改动完全覆盖设计与 Jira 的数量与字段值：
- Withdrawn N035 主信件在 `MHIT_Withdrawn_EPFOL` 与 `Cancel_Notice_Email` 两个 correspondence 上均已按 `decisionReason` 互斥分流；
- letter_doc 映射正确（TKF `company_code` 留空）；
- NTU schedule 4 条 condition 已落库且现有 channel `07` 条件完整保留；
- Liquibase 规范 3/3 全部符合；
- presit 查库确认 3 个 changeSet 全部 `EXECUTED`、数据正确落库、无跨区域污染、无重复发信路径；
- MC 7 个模板全部落库，联调无模板依赖。
