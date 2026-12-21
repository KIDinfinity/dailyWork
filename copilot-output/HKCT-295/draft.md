## 交付物

| 文件          | 路径                                                                                          |
| ------------- | --------------------------------------------------------------------------------------------- |
| 设计方案 MD   | `/Users/GZOCCZ/Documents/WorkSpace/.github/Story/HKCT-295/plan_decline_letter_days_design.md` |
| 设计方案 HTML | `.../HKCT-295/plan_decline_letter_days_design.html`                                           |
| 故事索引      | `.../HKCT-295/introduction.md`                                                                |

## 设计要点

**需求**：更新 3 封出院后门诊超期拒赔信的 Summary / Summary_Chi 天数 —— CFM/Tone: 45→**60**，VHIS: 45→**90**。

**现状（代码+DB 取证）**：

- 文案存于 `venus_claim.ccm_letter_table_field`（`letter_code='CLAIM_DECLINE_PH2_LETTER'`，英文=`name`、中文=`chi_name`），当前仅 1 行、值 45 天/四十五天（SIT 与 PROD 一致）。
- ⚠️ **PH2 五封信共用这一行**（CFM / TOne / VHIS / PH2 / Embrace2），builder 不区分变体。

**方案（修正后，满足 AC4）**：

1. **保留** 默认行不动（`payment_type=''`，45 天）→ 供 PH2 / Embrace2
2. **INSERT** 60 天行（`payment_type='PH2_60'`）→ 供 CFM / TOne
3. **INSERT** 90 天行（`payment_type='VHIS'`）→ 供 VHIS
4. **代码**：`HkClaimDeclinePh2LetterGeneralParameterBuilder` 按 `reasonDetailVO.getLetterCode()` 三分支分流，**全部走 `getListByPaymentType` 精确查询**：

```
letterCode 映射关系：
  ClaimDeclinePH2CFM  ──→ payment_type = 'PH2_60'  ──→ 60 天文案
  ClaimDeclinePH2TOne ──→ payment_type = 'PH2_60'  ──→ 60 天文案（与 CFM 共享）
  ClaimDeclinePH2VHIS ──→ payment_type = 'VHIS'    ──→ 90 天文案
  ClaimDeclinePH2     ──→ payment_type = ''        ──→ 原默认 45 天（不动）
  ClaimDeclineEmbrace2──→ payment_type = ''        ──→ 原默认 45 天（不动）
```

**为什么不用 `getSummaryByLetterCode`**：该方法只按 `letter_code` 过滤，不区分 `payment_type`。新增 60 天和 90 天行后，同一 `letter_code` 下会有 3 行，`getSummaryByLetterCode` 返回单个对象会因匹配多行而报错。因此三个分支**全部改用 `getListByPaymentType`**，通过 `letter_code + payment_type` 精确匹配，每个分支恰好命中 1 行。

沿用 HKCT-286/HKCT-180 的 `payment_type` 分流范式。

**3 个待确认阻塞项**：Embrace2 归属 60 还是保持现状、VHIS 中文措辞（90 vs 九十）、CCMS 模板是否需同步。

需要我接着出 **Liquibase changeset + 代码改造**吗？

---

Summary: V2/V3 Correspondence Flow (Decline Letter)
Here's the complete flow for how a decline/reject letter is triggered from the BPM in the V2/V3 architecture:

1. Entry Point: CorrespondenceSendDataV3Service.build(CorrespondenceInitialVO)
   The BPM calls this service with a CorrespondenceInitialVO containing:
   correspondenceCode — e.g., "REIMBURSE_REJECT_LETTER" (for TH reject letter) or "REIMBURSE_DECLINE_NOTICE_SMS" (for TH decline SMS)
   correspondenceType — "letter", "email", or "sms"
   relationType — e.g., "O" (owner), "I" (insured), "A" (agent)
   businessData / snapshotBusinessData — the ClaimAssessmentVO
   businessProcess — BPM process info
   reasonDetailVO — decline reasons
   variables — additional variables map
2. Step 1: ThReimBaseVariableConverterV2.convert()
   Converts CorrespondenceInitialVO → CorrespondenceAssistantBean:
   Maps basic fields via MapStruct (CorrespondenceInitialMapper)
   Extracts holiday settings from variables
   Wraps ClaimAssessmentVO into BusinessDataAssistantBean
3. Step 2: AssistantBeanSupplementProxy.supplement()
   Looks up an IAssistantBeanSupplement implementation by key (correspondenceCode + correspondenceType + relationType) and supplements the assistant bean with additional data (e.g., C360 policy info, etc.).
4. Step 3: Logging
   Sends initial data log via CorrespondenceLogSender.
5. Step 4: ThCommonCorrespondenceSendDataV2.build() (via AbstractICorrespondenceSendDataV2)
   This is the core builder:
   CorrespondenceExtractorProxyV2.getImpl() — Looks up the right ICorrespondenceExtractorV2 by key:
   First tries: correspondenceType + correspondenceCode (e.g., "letterREIMBURSE_REJECT_LETTER")
   Then: correspondenceCode.toUpperCase()
   Then: correspondenceType.toUpperCase()
   Then: relationType
   ICorrespondenceExtractorV2.extractCorrespondenceInfo() — The matched extractor:
   Calls RecipientExtractorProxyV2.extract() to get recipients (policy owner, insured, agent)
   For each recipient, builds a THCorrespondenceRequest with:
   THParameters (ECM doc ID, discharge date, attachments, receiver name/title, reason items, policy list, etc.)
   THCommunication (email address, mobile number, correspondence address)
   build() in ThCommonCorrespondenceSendDataV2 — Maps each recipient's THCorrespondenceRequest into a CorrespondenceSendBO via CorrespondenceInitialMapper.
   Key Decline/Reject Extractors:
   Extractor
   Key
   Type
   ThReimRejectLetterExtractorV2
   letter + REIMBURSE_REJECT_LETTER
   Letter
   ThReimRejectEmailExtractorV2
   email + REIMBURSE_REJECT_EMAIL
   Email
   ThReimDeclineNoticeExtractorV2
   sms + REIMBURSE_DECLINE_NOTICE_SMS
   SMS
   Constants (from CorrespondenceConstant):
   TH Reject Letter: TH_CCM_REIMBURSE_REJECT = "REIMBURSE_REJECT_LETTER" (ECM doc: CLM-0041)
   TH Reject Email: TH_CCM_REIMBURSE_REJECT_EMAIL = "REIMBURSE_REJECT_EMAIL" (ECM doc: CLM-0041)
   TH Decline SMS: TH_CCM_REIMBURSE_DECLINE_NOTICE = "REIMBURSE_DECLINE_NOTICE_SMS"
   HK Decline Letter: HK_CCM_REIMBURSE_DECLINE = "REIMBURSE_DECLINE_LETTER"
