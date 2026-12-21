# MDLHK-3090 Design — Add parameter for auto pending (Memo !042 parameterized remark)

> Status: Design (UNDER DESIGN) · Region: HK · Sprint: VenusSprint197 · Rework decision: `none` · **Revision r3 (2026-12-15): template moves from `evy_cfg_memo_sub_type` to `evy_cfg_pending_memo` (new flag `use_dynamic_desc`)** · **r3.1 (2026-12-16): BA renamed the column to `use_dynamic_desc` and removed the default value**
> Repos: `venus-envoy` (schema + config + code), `pos` (new API, unchanged by r3), `venus-c360` (**no change**), `Venus-UI` (validation + consume flag, outside the 3 named repos)

## 1. Executive Summary

HK POS Assessment needs Pending Memo **`!042` (Premium related | Outstanding premium)** to carry dynamic values (currency, outstanding premium, payment mode, payment method, paid-to-date) in its description. The PH precedent (memo sub type `TPL_PARAM_GEN` + `evy_cfg_business_operation.getMemoRemarkParam` + Envoy `POST /api/evy/memo/resolveMemoRemark`, PHOWB-5690) is **kept for PH, but no longer used for HK `!042`**. New approach (r3):

1. **venus-envoy (schema)** – add column `evy_cfg_pending_memo.use_dynamic_desc` (`Y`/`N`, working name) marking that the memo's `memo_desc` / `memo_local_description` are **templates**.
2. **venus-envoy (config)** – for `!042` (`POS_PND_ExternalPending`): append the English / Chinese template from Jira to the existing `memo_desc` / `memo_local_description`, set `use_dynamic_desc='Y'`; route `getMemoRemarkParam` for `BIZ002` (POS) to the new POS RPC. The earlier `evy_cfg_memo_sub_type` row for `!042` is **dropped**.
3. **venus-envoy (code)** – expose `useDynamicDesc` through `PendingMemoConfigVO` so that `GET /api/evy/memo/listMemos` (and every other API that returns `PendingMemoConfigVO`) returns it; `resolveMemoRemark` resolves the templates in the description fields when the flag is `Y`; add `policyNo` to `ResolveMemoRemarkRequest`.
4. **pos (new API)** – unchanged from r2: `POST /rpc/pos/memo/getMemoRemarkParam` returns the parameters (bilingual, pre-formatted) for one policy: `policyCurrency` and `paidToDate` ← C360 snapshot only; `outstandingPremiumAmount` ← `srv_tx_com_transaction_data` calculation only; `paymentMode`/`paymentMethod` ← page snapshot → `srv_tx_com_transaction_data` → C360 snapshot.
5. **venus-c360** – **no change** (existing `POST /api/client/policy360/getFullPolicyDetail`, snapshot/P, reads `cus_360_snapshot_unified`).
6. **UI** – read `useDynamicDesc` from listMemos; when `Y` call `resolveMemoRemark` to fill the description fields; when `!042` is picked with several policies show *"Cannot auto generate remark since multiple policy related."* and skip.

Out of this iteration (per Jira, "下迭代另起故事"): Assessment-rule driven generation and the per-policy Envoy (no consolidation) logic.

## 2. Goals / Non-goals

**Goals**
- Selecting `!042` for a single policy in the HK POS "Add Pending Request" panel fills the Pending Description (English / Chinese) with the resolved bilingual template (editable, `desc_editable=Y`).
- Generic, config-driven: any memo can become parameterized by setting `use_dynamic_desc='Y'` and putting `{placeholders}` in its descriptions; new parameters = new placeholders + POS keys.
- Non-parameterized memos (`use_dynamic_desc` `N`/NULL) and PH/claim `TPL_PARAM_GEN` behavior unchanged.

**Non-goals**
- Assessment Rule change / auto generation from Rule Result, Envoy consolidation by policy (next story).
- Any C360 code or schema change.

## 3. Constraints

- Envoy contract is fixed by PH: `ResultVO<MemoRemarkParamVO{businessNo, Map<String,Object> bizData}>` (Feign `CallerClient.getMemoRemarkParam`). **POS must wrap in `ResultVO`** — unlike `SrvMemoRpcController#listRequestClientInfo`, which returns a raw list.
- Placeholder syntax is `{name}` (`\{(\w+)\}`), not the `<...>` used in the Jira text. Unknown/missing keys resolve to `""`. Because EN and ZH are now separate fields, each template uses its own keys (`...En` in `memo_desc`, `...Zh` in `memo_local_description`; `policyCurrency` / `outstandingPremiumAmount` are shared) — the POS contract is unchanged.
- Column sizes: `evy_cfg_pending_memo.memo_desc` is `text`, `memo_local_description` is `varchar(512)` (MDLHK-351/20260531-01) → Chinese template ≈ 60 chars + prefix OK. `evy_ru_pending_memo` (where the resolved text is saved with the memo) has `memo_desc text`, `memo_local_description varchar(512)`.
- New column follows the precedent of `desc_editable` (`varchar(4)`); working name `use_dynamic_desc` (to be confirmed, §14 Q10). NULL is treated as `N`.
- Liquibase rules (workspace standard): insert/update/delete on the same table for one change belong in the same changeSet; envoy changeSets use `context="hk"` for HK data; `evy_cfg_business_operation` precondition on `trans_id` only.
- `comTransactionDataUI` (page JSON) is **not** mapped in POS `TxTypeBO`/`TxTypeVO`; POS must read the snapshot as a JSON tree.
- C360 snapshot `convertForP` matches **policyNo + companyCode** (both required).
- Sample dates are UTC instants of HK midnight (`2013-08-08T16:00:00Z` = 9 Aug 2013 HKT) → format in `Asia/Hong_Kong`.
- `listMemosByReasonCode` is `@Cacheable("memoByReasonCode")` → cached VOs lack the new field until evicted (see §15).

**Missing Context**: none (project-context docs exist for all three repos).

## 4. Proposed Solution Overview

```
HK POS UI (Envoy PendingMemo)
  │ GET /api/evy/memo/listMemos → PendingMemoConfigVO{memoDesc, memoLocalDescription, useDynamicDesc*, descEditable,…}
  │ select memo !042 (single policy; multi-policy → UI message, stop); useDynamicDesc=Y →
  ▼
POST /api/evy/memo/resolveMemoRemark {caseNo,businessNo,businessCode=BIZ002,memoCode=!042,reasonCode,policyNo*}
  ▼  venus-envoy MemoServiceImpl.resolveMemoRemark*
  ├─ evy_cfg_pending_memo (memo_code + reason_code, use_dynamic_desc=Y) → memo_desc / memo_local_description templates*
  ├─ BusinessOperationService.getMemoRemarkParam → evy_cfg_business_operation(getMemoRemarkParam, BIZ002)*
  ▼  Feign
POST http://pos/rpc/pos/memo/getMemoRemarkParam   (NEW)
  ├─ page snapshot "mainPage" (paymentMode/Method only)
  ├─ srv_tx_com_transaction_data (outstanding premium; mode/method)
  └─ venus-c360 /api/client/policy360/getFullPolicyDetail (snapshot, type P) → currency, paid-to-date (+ mode/method fallback)
  ▼  bizData {policyCurrency, outstandingPremiumAmount, paymentModeEn/Zh, paymentMethodEn/Zh, paidToDateEn/Zh}
Envoy replaces {name} → ResolveMemoRemarkVO{resolvedMemoDesc*, resolvedMemoLocalDescription*} → UI fills Pending Description (EN/ZH)
```
`*` = changed in this story.

## 5. Detailed Design

### 5.1 venus-envoy

**(a) Schema** (`db/src/main/resources/db/changelog/20261215-01-alterTable-evy_cfg_pending_memo-MDLHK-3090.xml`): `addColumn evy_cfg_pending_memo.use_dynamic_desc varchar(4)` with no default value (only 'Y' activates it), `preConditions onFail=MARK_RAN` (`tableExists`, `not columnExists`).

**(b) Config – `!042` templates** (`20261215-02-updateData-evy_cfg_pending_memo-MDLHK-3090.xml`, `context="hk"`; rows inserted by 20260601-04/05, key `memo_code='!042' AND reason_code='POS_PND_ExternalPending'`). One changeSet: `update memo_desc, memo_local_description, use_dynamic_desc='Y'` with **full literal values** (re-runnable, no `CONCAT`):

| column | existing | new value (existing + template) |
|---|---|---|
| `memo_desc` | `Premium related \| Outstanding premium ` | `Premium related \| Outstanding premium, of {policyCurrency}{outstandingPremiumAmount} for changing payment mode to {paymentModeEn} by {paymentMethodEn}. PTD is {paidToDateEn} now.` |
| `memo_local_description` | `保費相關 \| 尚欠款項` | `保費相關 \| 尚欠款項 {policyCurrency}{outstandingPremiumAmount}以更改付款方式為每{paymentModeZh}{paymentMethodZh}。現時之保費到期日為{paidToDateZh}。` |

The Jira / Excel rule message reads "Premium related \| Outstanding premium, of <policy currency>…" — the connector ", of" (EN) and a space (ZH) are assumptions (§14 Q11). Multiple parameters are supported by the generic `{}` replacement → no enhancement needed (answers the Jira TBD).

**(c) Config – business operation** (`20261211-02-insertData-evy_cfg_business_operation-MDLHK-3090.xml`, unchanged): `operation_type=getMemoRemarkParam`, `business_code=BIZ002`, `url=http://pos/rpc/pos/memo/getMemoRemarkParam`. Lookup is `getOperationByTypeAndBusinessCode(type, businessCode)`; the `BIZ001` row is unaffected.

**(d) Removed**: `20261211-01-insertData-evy_cfg_memo_sub_type-MDLHK-3090.xml` (r2, unmerged MR → delete the file from the branch; no DB cleanup needed as it was never deployed — if it was already applied on SIT, add a delete changeSet, §14 Q12).

**(e) Code – return the flag via `listMemos`** (all paths converge on `buildVO`: `listMemosByReasonCode`, `listMemoByCaseCategoryAndActivityKey`, `listDefaultMemo`):
- `PendingMemoConfigDO`: `useDynamicDesc` (+ `toString`); inherited by `PendingMemoConfigBO`/`MemoConfigResponse`; MapStruct `MemoConfigMapper` maps by name (no change).
- `PendingMemoConfigMapper.xml`: add `use_dynamic_desc` to `BaseResultMap`, `JointResultMap`, `Base_Column_List`, `Joint_Column_List` (`pm.use_dynamic_desc`).
- `PendingMemoConfigVO`: `useDynamicDesc` (+ getter/setter); `MemoServiceImpl.buildVO`: `setUseDynamicDesc(bo.getUseDynamicDesc())` (also covers `ReasonBatchRequestAssembler`, which reuses the VO).

**(f) Code – resolve**
- `ResolveMemoRemarkRequest`: `policyNo` (as r2).
- `ResolveMemoRemarkVO`: add `resolvedMemoDesc`, `resolvedMemoLocalDescription`.
- `MemoServiceImpl.resolveMemoRemark`, new first branch: load the pending memo config by `reasonCode` + `memoCode` (`pendingMemoConfigDAO.listMemoByReasonCode(reasonCode)` filtered by memo code; fall back to `listMemoConfigsByCodes` when `reasonCode` blank). If `use_dynamic_desc='Y'` → `paramTemplate=true`, call `businessOperationService.getMemoRemarkParam(request)`, replace placeholders in `memo_desc` and `memo_local_description`, return `resolvedMemoDesc` / `resolvedMemoLocalDescription` (`resolvedRemark` left empty, `bizData` echoed). If `bizData` is empty/null → both resolved fields `""` (never a half-filled template). Otherwise fall through to the existing `TPL_PARAM_GEN` sub-type path (PH/claim unchanged, incl. r2 empty-`bizData` guard).

**(g) Code – interim safeguard**: `ReasonBatchRequestAssembler.memoLocalDescription(...)` (and any other direct consumer of the config description, e.g. `DefaultMemoHandler.supplyMemoList` → `memoDesc`) returns the text before the first `{` (trimmed) when `useDynamicDesc=Y` (AD1b), so rule-generated `!042` memos never carry raw placeholders.

### 5.2 pos

Endpoint: add to existing `SrvMemoRpcController` (`@FeignController`, `/rpc/pos/memo`):
```java
@PostMapping("/getMemoRemarkParam")
public ResultVO<MemoRemarkParamVO> getMemoRemarkParam(@RequestBody ResolveMemoRemarkRequest request)
```
New classes (package names follow `srv.model.memo` / `srv.core.service`):
- `ResolveMemoRemarkRequest {caseNo, businessNo, businessCode, memoCode, reasonCode, policyNo}` (mirror of Envoy).
- `MemoRemarkParamVO {businessNo, Map<String,Object> bizData}`.
- `SrvMemoRemarkParamService` — orchestration + degrade-to-empty on any failure (never block the user; log at boundary).
- Small collaborators (kept separate for unit testing): `MemoRemarkParamSource` (snapshot / DB / C360 readers) and `OutstandingPremiumCalculator`.

**Resolution of the case** `srvNo = request.businessNo` (consistent with `SrvMemoClientInfoService`). `taskId = bpmHelper.getLatestTaskIdByBusinessNo(srvNo)` (same as `SrvCaseSnapshotSupplement`).

**Sources** (revised 2026-12-15: each key has its own source; page snapshot is used **only** for payment mode/method)
1. *Page snapshot* (paymentMode / paymentMethod only): `dataCenterClient.queryData(new SnapshotQueryVO(taskId,"mainPage")).dataValue` parsed as JSON tree (§3 constraint).
2. *DB*: `SrvTxComTransactionDataDAO.getBySrvNo(srvNo)` → `com_transaction_data` JSON → `TxComTransactionDataBO` (as `SrvCaseRepository.getTransactionTypeList`). Sole source of `outstandingPremiumAmount`.
3. *C360 snapshot*: sole source of `policyCurrency` and `paidToDate` (always called when these are needed) and fallback for payment mode/method. Build via `SrvPolicyObtainHandlerV2#buildPolicyLevelRequestParam` with `requestMode="snapshot"`, `businessNo=srvNo`, `policy{policyNo, companyCode}` (companyCode taken from `applicableList[].companyCode`), call `c360Client.getFullPolicyDetail360` directly in try/catch (not `activityHandleRequestPolicy`, which writes case indicators / raises manual-activity errors — wrong for a read-only RPC).

**Parameter mapping** (policy match: `applicableList[].policyId == request.policyNo`, `policyList[].policyNo == request.policyNo`):

| bizData key | 1 page snapshot | 2 `srv_tx_com_transaction_data` | 3 C360 snapshot |
|---|---|---|---|
| `policyCurrency` | – (not used) | – | `policyList[].currencyCode` (**only source**) |
| `outstandingPremiumAmount` | – (not used) | `policyInfoChangeList[].policyPremiums` + `suspenseBalances` (**only source**) | – |
| `paymentMode*` | `comTransactionDataUI.newPaymentMode` | `policyInfoChangeList[].policyPayMode` | `policyList[].billingFrequency` |
| `paymentMethod*` | `comTransactionDataUI.newPaymentMethod` | `policyInfoChangeList[].renewalPayType` | `policyList[].paymentList[]` (`paymentDirection=IN`).`paymentMethod` → converted |
| `paidToDate*` | – (not used) | – | `policyList[].paidToDate` (**only source**) |

First non-blank wins per key (only paymentMode/paymentMethod have more than one source).

**Outstanding premium** (`OutstandingPremiumCalculator`, null amounts = 0):
```
deduction = premiumSuspense.amount + miscSuspense.amount      (Levy Suspense NOT deducted — BA confirmed, Q3)
premiumDiscount > 0 ? netPremium − deduction : balanceOfPremium − deduction
```
Sample check: discount 0, balance 13970, suspense 0/null → `13970` (= UI `totalOutstandingAmount`). Result below 0 is clamped to 0 (assumption A3). Output string `#,##0.00` (assumption A2).

**Formatting / i18n**
- `paidToDateEn` = `d MMM yyyy` (`Locale.ENGLISH`), `paidToDateZh` = `yyyy年M月d日`, both in `Asia/Hong_Kong`.
- `paymentMode*`: code (`A/H/Q/M`) → label via `MiscDictRepository.getDictionary(codes, "Dropdown_POL_PayMode", "en-US" | "zh-HK")` (type code confirmed by BA); Zh label is the word after "每" (月/年/半年/季). **zh-HK i18n text is pending from BA.**
- `paymentMethod*`: normalise C360 pay-in method to renewal pay type using existing precedent (`CCD→R`, `BTR→D`, see `LetterGenForChangeOfBillingBuilder`), then dictionary lookup (`Dropdown_POS_PaymentMethod`, type code confirmed by BA) en/zh. Unmapped → empty string (no guessing). **zh-HK i18n text is pending from BA**; if the HK zh entries do not exist, a small `venus-misc` liquibase is needed (conditional impact).

### 5.3 venus-c360 (investigation result — no change)

Existing, sufficient APIs (table `cus_360_snapshot_unified`, `snapshot_data` JSON, scopes `T` by `business_no` / `C` by `customer_id`):
- `POST /api/client/policy360/getFullPolicyDetail` — `requestMode=snapshot`, `requestType=P`, `businessNo`, `policy{policyNo,companyCode}` → `FullPolicyAggregateBO.policyList[]` (has `currencyCode`, `billingFrequency`, `paidToDate`, `paymentList[]`). Already wrapped by POS `C360Client#getFullPolicyDetail360`.
- `POST /api/client/policy360/getSnapshot` — `{businessNo, caseNo}` → `Map<customerId, FullPolicyAggregateVO>` (BPM-routed C/T scope). Not needed.
Data check against sample `cus_360_snapshot_unified.snapshot_data`: `policyList[].currencyCode=HKD`, `billingFrequency=M`, `paidToDate`, `paymentList[0].paymentMethod=BTR/IN` ✔. Caveat: snapshot mode reads only `T` rows by `businessNo`; if none exist the aggregate is empty → keys blank (degrade).

### 5.4 UI (Venus-UI, `packages/BPM/src/pages/Envoy`)

`_models/effects/resolveMemoRemark.ts` is the single dispatch point for all PendingMemo components. Changes (r3): (1) read `useDynamicDesc` from the `listMemos` item of the chosen memo — call `resolveMemoRemark` for the description fields only when it is `Y`; (2) include `policyNo` of the reason detail in the request; (3) write `resolvedMemoDesc` / `resolvedMemoLocalDescription` into the Pending Description (English / Chinese) fields (current code only writes `resolvedRemark` into `subRemark`); (4) if memo `!042` (config-driven by the flag) is chosen while the reason detail covers **multiple policies**, show `Cannot auto generate remark since multiple policy related.` (i18n key) and skip the call. The concrete POS "Add Pending Request / Select Policy No. (All Policies)" component was not found by text search → UI owner to confirm (Q6). Backend degrades safely if `policyNo` is blank.

## 6. Data Model

Schema: `evy_cfg_pending_memo` + `use_dynamic_desc varchar(4)` (no default value). Data: update 1 row `evy_cfg_pending_memo` (`!042`/`POS_PND_ExternalPending`: `memo_desc`, `memo_local_description`, `use_dynamic_desc='Y'`), insert 1 row `evy_cfg_business_operation` (`getMemoRemarkParam`/`BIZ002`). **No** `evy_cfg_memo_sub_type` change. Read-only: `pos.srv_tx_com_transaction_data`, dc snapshot `mainPage`, `venus_c360.cus_360_snapshot_unified`. Optional: `venus_misc.misc_dict` rows (Q5).

## 7. API / Interface Contracts

**Envoy** `GET /api/evy/memo/listMemos?reasonCode=&caseCategory=` (also `listMemoByCaseCategoryAndActivityKey`, `listDefaultMemo`, batch assembler) — each `PendingMemoConfigVO` item gains `"useDynamicDesc": "Y" | "N" | null`:
```json
{"memoCode":"!042","memoDesc":"Premium related | Outstanding premium, of {policyCurrency}{outstandingPremiumAmount} for changing payment mode to {paymentModeEn} by {paymentMethodEn}. PTD is {paidToDateEn} now.",
 "memoLocalDescription":"保費相關 | 尚欠款項 {policyCurrency}{outstandingPremiumAmount}以更改付款方式為每{paymentModeZh}{paymentMethodZh}。現時之保費到期日為{paidToDateZh}。",
 "descEditable":"Y","useDynamicDesc":"Y", "...":"..."}
```
**Envoy** `POST /api/evy/memo/resolveMemoRemark` (existing): request adds `"policyNo": "A5330061"`; response adds `resolvedMemoDesc`, `resolvedMemoLocalDescription` (empty strings when the business data is unavailable); existing fields unchanged (`resolvedRemark` empty for `use_dynamic_desc=Y`; PH `TPL_PARAM_GEN` path unchanged).

**POS (new, unchanged by r3)** `POST /rpc/pos/memo/getMemoRemarkParam`
```json
// request
{"caseNo":"1000745339","businessNo":"S202611300075","businessCode":"BIZ002","memoCode":"!042","reasonCode":"POS_PND_ExternalPending","policyNo":"A5330061"}
// response  (ResultVO)
{"success":true,"resultData":{"businessNo":"S202611300075","bizData":{
 "policyCurrency":"HKD","outstandingPremiumAmount":"13,970.00",
 "paymentModeEn":"Annual","paymentModeZh":"年","paymentMethodEn":"Credit Card","paymentMethodZh":"信用卡",
 "paidToDateEn":"9 Aug 2013","paidToDateZh":"2013年8月9日"}}}
```
Resolved (sample): `resolvedMemoDesc` = `Premium related | Outstanding premium, of HKD13,970.00 for changing payment mode to Annual by Credit Card. PTD is 9 Aug 2013 now.`; `resolvedMemoLocalDescription` = `保費相關 | 尚欠款項 HKD13,970.00以更改付款方式為每年信用卡。現時之保費到期日為2013年8月9日。` (labels illustrative, pending dictionary).

**C360**: existing only (§5.3).

## 8. NFR Checklist

- Performance: ≤3 remote calls (dc, bpm, c360 only on miss); RPC used on user click → target < 2 s; C360 call skipped when snapshot has all values.
- Availability: every source failure degrades to blank key, never an exception to the UI; Envoy already catches exceptions.
- Compatibility: Envoy request field is additive; PH/claim flow untouched; new HK config only (`context="hk"`).
- Idempotency/rollback: liquibase delete+insert by key; rollback = delete the two rows.
- i18n: EN + zh-HK values produced server-side from dictionaries; no hard-coded labels except code normalisation.

## 9. Observability, Security & Compliance

- Log at POS boundary (`srvNo`, `policyNo`, which source supplied each key); do **not** log full snapshot/PII (the sample contains card numbers/names).
- RPC is internal (`/rpc/**`, `@FeignController`), no new external exposure; no secrets/credentials added.
- Amounts/dates are business data of the same policy the user already has access to; no extra RBAC needed (same as `listRequestClientInfo`).

## 10. Fact-to-File Context

`code-file-candidates.json`: mapper returned nothing usable (skipped). Verified file map:

| Area | File |
|---|---|
| Envoy resolve flow | `venus-envoy/.../service/impl/MemoServiceImpl.java` (`resolveMemoRemark`, placeholder replace), `BusinessOperationServiceImpl.getMemoRemarkParam`, `controller/vo/ResolveMemoRemarkRequest.java`, `facade/dto/MemoRemarkParamVO.java`, `correspondence/caller/CallerClient.java` |
| Envoy config refs | `db/.../20260917-02-insertData-evy_cfg_memo_sub_type-PHOWB-5690.xml`, `20260917-03-insertData-evy_cfg_business_operation-PHOWB-5690.xml`, `20260909-17-...PHOWB-5692.xml` (BIZ002 getClientInfo), `20261125-01-...MDLHK-3094.xml` (`!042` auto generation) |
| Reference impl (PH) | `venus-claim/.../MemoRemarkParamRpcController.java`, `MemoRemarkParamServiceImpl.java` |
| POS | `srv/controller/SrvMemoRpcController.java`, `srv/core/service/SrvMemoClientInfoService.java`, `srv/core/service/SnapshotService.java`, `srv/core/helper/BpmHelper.java`, `srv/core/dao/SrvTxComTransactionDataDAO` + mapper, `srv/core/handler/policyInfo/SrvPolicyObtainHandlerV2.java`, `srv/remote/C360Client.java`, `srv/core/repository/MiscDictRepository.java`, `HKOutstandingPremiumPendingMemoHandler` (similar snapshot/billingFrequency lookup) |
| C360 | `customer-center/.../controller/Policy360Controller.java`, `service/policy360/Policy360Service.java`, `PolicyAggregateConverter.java`, `mybatis/mapper/client/Cus360SnapshotUnifiedMapper.xml`, changelog `20260909-01-createTable-cus_360_snapshot_unified-MDLHK-1343.xml` |
| UI | `Venus-UI/packages/BPM/src/pages/Envoy/_models/effects/resolveMemoRemark.ts`, `modules/PendingMemo/*` |

## 11. Attachments

Downloaded 6 (3 distinct, duplicates with GUID suffix) under `copilot-out/MDLHK-3090/raw/attachments/`:
- `image-20261120-012438.png` — rule Excel row 9 (Mode Change, Auto Pending, code `!042`): message template + criteria (discount = 0 / > 0; criteria still list Levy Suspense, superseded by BA decision).
- **Levy suspense**: excluded by BA decision.
- `截屏2026-11-20 11.51.42…png` — UI "Add Pending Request": `!042`, Pending Category External, **Remarks empty** (target of auto-fill), "All Policies" selected.
- `截屏2026-11-20 14.14.54…png` — `venus_envoy.evy_cfg_memo_sub_type` rows with `TPL_PARAM_GEN` / `{beneficiaryNameList}` (PH pattern).
- Samples in `.github/docs/`: `MDLHK-3090_sample-com_transaction_data.json` (DB row), `..._sample-Snapshot.json` (dc page snapshot; source comments mark `newPaymentMode`, `newPaymentMethod`, `paidToDate`, `currencyCode`), `..._sample-cus_360_snapshot_unified.json` (C360 snapshot).

## 12. Impact Analysis

Ranked repos: **1 venus-envoy** (1 DDL + 2 liquibase + DO/VO/mapper XML/service changes + tests; r2 sub-type changeSet removed) · **2 pos** (new API, already implemented, no r3 change) · **3 Venus-UI** (consume flag + write resolved descriptions + multi-policy message; owner to confirm) · **4 venus-c360** (none) · 5 venus-misc (conditional, dictionary rows).

Regression surface: every consumer of `PendingMemoConfigVO` / `PendingMemoConfigMapper.xml` (listMemos, listMemoByCaseCategoryAndActivityKey, listDefaultMemo, ReasonBatchRequestAssembler; all regions — additive field, NULL/`N` default), `@Cacheable memoByReasonCode`, PH/MY/TH `resolveMemoRemark` (sub-type path kept), HK claim `BIZ001` routing, HK POS auto-generation of `!042` (MDLHK-3094 untouched; auto-generated memos copy `memo_desc` from config via `DefaultMemoHandler.supplyMemoList` → **would now carry the unresolved template**, see §15), `getOperationByTypeAndBusinessCode` uniqueness.

## 13. Architecture Decisions

- **AD1 (r3)** Mark template descriptions with a flag on `evy_cfg_pending_memo` instead of a `TPL_PARAM_GEN` sub-type: the template lives where the description lives, `listMemos` already ships it to the UI, and the UI decides per memo. PH `TPL_PARAM_GEN` path is retained untouched. POS formats values and returns bilingual keys (Envoy stays generic).
- **AD1a (r3)** Resolve into the *description* fields (`resolvedMemoDesc/LocalDescription`), not `Remarks`.
- **AD1b (r3)** Rule-driven generation (`ReasonBatchRequestAssembler`, copies `memoConfig.memoLocalDescription` into the generated memo) is out of scope for resolution, but must not leak raw `{placeholders}`: interim safeguard — when `useDynamicDesc=Y`, use the description text before the first `{` (trimmed). For ZH `!042` this yields the pre-change value `保費相關 | 尚欠款項`; EN is unaffected (assembler takes EN from dictionary `DropDown_ENV_PendingMemoDescription`). Removed when the next story resolves templates in the rule flow (§14 Q13).
- **AD2** Add `policyNo` to the request instead of inferring policy in POS (memo is per policy; UI already knows it).
- **AD3** Read page snapshot as JSON tree (UI naming `comTransactionDataUI` is unmapped in Java).
- **AD4** Call C360 `getFullPolicyDetail360` snapshot/P directly, not the activity handler (no side effects).
- **AD5** Degrade to blank instead of failing; Envoy returns empty remark when `bizData` empty.
- **AD6** Code→label via misc dictionary (i18n), code normalisation only for pay-in method vs renewal pay type.

## 14. Open Questions

| # | P | Question | Default used in design |
|---|---|---|---|
| Q1 | ~~P0~~ Superseded (r3) | Remark prefix "Premium related \| Outstanding premium, of …" | r2: not configured in remark. **r3: the prefix is the existing `memo_desc`/`memo_local_description`, the template is appended after it** (user instruction 2026-12-15) |
| Q2 | P1 | Exact EN/ZH sentence & placeholder wording incl. 「每」, punctuation | As in §5.1(b) |
| Q3 | ~~P0~~ Closed | Is Levy Suspense deducted? | **BA: no** — only Contract(premium) + Misc suspense per latest template |
| Q4 | P2 | Jira TBD "enhancement for multiple templates?" | No: multiple params already supported; one template per memo suffices |
| Q5 | P1 (partly closed) | Type codes confirmed by BA: `Dropdown_POL_PayMode` (mode), `Dropdown_POS_PaymentMethod` (method). **Open: zh-HK i18n text from BA**; pay-in method (BTR/CCD…) → renewal pay type mapping; unmapped methods (FPS, cheque…)? | Unmapped → blank; zh labels placeholder until BA provides |
| Q6 | P1 | UI: which component renders "Select Policy No./All Policies" and what field carries the policy(ies)? If "All Policies" but only one policy exists, auto-fill or block? | Pass reason-detail `policyNo`; block only when >1 policies |
| Q7 | P1 | Is `request.businessNo` for HK POS always the `srvNo`? | Yes (as `listRequestClientInfo`) |
| Q8 | P2 | Amount format (`HKD13,970.00` vs `HKD 13,970`), negative result handling | `#,##0.00`, clamp at 0 |
| Q9 | P1 | Is row #4 (call replace when Assessment Rule triggers !042 auto generation) in this iteration? Jira text marks the rule section as next iteration | Out of scope; API is reusable by Envoy later |
| Q10 | Closed | Final column name/values | **BA: `use_dynamic_desc`, no default value**; only `Y` activates the dynamic description (null/`N` = plain) |
| Q11 | P1 | Join between existing description and template: EN `…Outstanding premium, of {…}` (as in Excel rule message), ZH `…尚欠款項 {…}` | As stated; BA to confirm literal wording |
| Q12 | P2 | Was the r2 `20261211-01 … evy_cfg_memo_sub_type` changeSet already applied on any env? (MR !727 unmerged) | No; delete the file from the branch. If applied, add a delete changeSet for `!042`/`TPL_PARAM_GEN` |
| Q13 | P1 | Rule-driven `!042` generation (`ReasonBatchRequestAssembler`) now sees a templated description | Interim safeguard AD1b; real resolution in next story |
| Q14 | P1 | UI contract: which fields receive `resolvedMemoDesc`/`resolvedMemoLocalDescription` and when (on memo select / on policy change)? Is `Remarks` left empty? | Description EN/ZH fields (editable); Remarks untouched |

## 15. Assumptions & Risks

Assumptions: A1 `!042` exists only for HK / `POS_PND_ExternalPending` (verified: only changelogs 20260601-04/05 and MDLHK-3094 reference it); A2/A3 per Q8; A4 dc snapshot may be absent (only saved on pended submit) → DB/C360 fallback is the common path; A5 (r3) existing `!042` description values are `Premium related | Outstanding premium ` / `保費相關 | 尚欠款項` (20260601-04); the update changeSet sets full literal values so it is correct even if they were edited.

Risks & mitigations (r3 additions first)
- *Stale `@Cacheable("memoByReasonCode")` / `memoDropdownByCaseCategoryActkey`* → cached VOs lack `useDynamicDesc` and carry the old description after deploy → evict both caches (Redis) as a deployment step; add to rollout checklist.
- *Raw `{placeholders}` leaking via rule-driven generation / other consumers of config description* → AD1b safeguard + test; full fix next story.
- *UI not yet consuming the flag* → backend is backward compatible; until UI ships, the description fields would show the raw template when `!042` is selected → release UI with envoy, or ship envoy config last.
- *Rollback* → set `use_dynamic_desc='N'` and restore the two literal descriptions via a new changeSet; the column can stay.

Risks & mitigations
- *Half-filled remark* when sources empty → Envoy empty-bizData guard; UI shows blank remark for manual entry.
- *Timezone off-by-one on PTD* → fixed `Asia/Hong_Kong`, unit test with sample date.
- *Snapshot JSON not mappable to `SrvCaseBO`* → JSON-tree reader, covered by test using the sample file.
- *C360 T-rows missing / companyCode mismatch* → blank keys + log; companyCode from `applicableList`.
- *Wrong deduction (levy)* → closed (BA: levy excluded).
- *zh-HK dictionary text not yet available* → ship en-US + code path; zh rows added via venus-misc once BA provides text (blocks UAT of the Chinese sentence only).
- *`ResultVO` vs raw return mix-up on POS* → contract test asserting `ResultVO` wrapper.
- *Duplicate `getMemoRemarkParam` BIZ002 rows across contexts* → delete-then-insert by `(operation_type, business_code)` with `context="hk"`.
