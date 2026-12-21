# HKCT-295: `HkClaimDeclinePh2LetterGeneralParameterBuilder` 改动测试验证指南

## 1. 改动概述

**文件**: `venus-claim-core/.../builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilder.java`

**改动内容 (HKCT-295)**: 为 HK Decline PH2 Letter 的 Summary 字段增加了按 `letterCode` 分 variant 查询的能力。

### 改动前
所有 PH2 Decline Letter（CFM / TOne / VHIS / Generic / Embrace2）的 Summary 都从 `ccm_letter_table_field` 表用同一个 key（`REIMBURSE_DECLINE_LETTER`）查询，Summary 文案统一为 "45 days"。

### 改动后
- **CFM / TOne / VHIS** 三种 variant 各自用独立的 `letterCode` 去 `ccm_letter_table_field` 表查询专属 Summary（如 CFM=60天, VHIS=90天）
- **Generic PH2 / Embrace2** 及其他 variant 走 fallback 逻辑，仍用 `REIMBURSE_DECLINE_LETTER` 查询（45天）
- 如果 whitelist variant 的 DB 查询返回 null，也会 fallback 到 shared row，避免 NPE

### 关键代码（第75-88行）
```java
// HKCT-295: whitelist + null fallback for per-variant Summary lookup
String letterCode = correspondenceInitialBO.getReasonDetailVO().getLetterCode();
CcmLetterTableFieldDO ccmLetterTableFieldDO = null;
if (SUMMARY_BY_LETTER_CODE.contains(letterCode)) {
    ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(letterCode);
}
if (ccmLetterTableFieldDO == null) {
    // fallback: generic PH2 / Embrace2 / future variants / missing data → shared row
    ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2);
}
```

### Whitelist（第50-53行）
```java
private static final Set<String> SUMMARY_BY_LETTER_CODE = ImmutableSet.of(
    CorrespondenceConstant.CLAIM_DECLINE_PH2_CFM,   // "ClaimDeclinePH2CFM"
    CorrespondenceConstant.CLAIM_DECLINE_PH2_TONE,  // "ClaimDeclinePH2TOne"
    CorrespondenceConstant.CLAIM_DECLINE_PH2_VHIS); // "ClaimDeclinePH2VHIS"
```

---

## 2. 该 Builder 在发信链路中的位置

```
activateReasonGroup (venus-navigator)
  → envoyClient.activateReasonGroup() [RPC to venus-envoy]
    → ReasonInfoServiceImpl.activateReasonGroup()
      → BusinessOperationService.executeBusiness()
        → 查 evy_cfg_business_operation 获取 URL
        → Feign 调用 venus-claim:
          POST /rpc/claim/correspondence/getCorrespondenceSendDataSimplify
            (或 /rpc/claim/correspondence/getCorrespondenceSendData)
              │
              ▼
          CorrespondenceSendDataSimplifyService.build()
            (或 CorrespondenceSendDataService.build())
              │
              ├─ variableSupplementProxy.supplement()  — 补充变量
              │
              └─ generalParameterBuilderProxy.build()  — ★ 这里调用 Builder
                    │
                    └─ 根据 correspondenceCode + correspondenceType + relationType
                       匹配到 HkClaimDeclinePh2LetterGeneralParameterBuilder
                          │
                          └─ build(CorrespondenceInitialBO)
                              │
                              ├─ 从 ReasonDetailVO 获取 letterCode
                              ├─ 查 ccm_letter_table_field 表获取 Summary
                              └─ 构建 HkDeclinePh2LetterFieldDt → 返回 parameterDataMap
```

**注意**: 这个 Builder 走的是 **V1 发信流程**（`CorrespondenceSendDataService` / `CorrespondenceSendDataSimplifyService`），不是 V2/V3 流程。它通过 `GeneralParameterBuilderProxy` 根据 key（`letter` + `REIMBURSE_DECLINE_LETTER` + `letterCode`）匹配到。

---

## 3. 涉及的数据库表

### 3.1 `ccm_letter_table_field`（claim 库）— ★ 核心表

这是本次改动直接查询的表，存储 Letter 的 Summary 文案。

| 字段 | 说明 |
|------|------|
| `letter_code` | Letter 类型编码，如 `ClaimDeclinePH2CFM`、`ClaimDeclinePH2TOne`、`ClaimDeclinePH2VHIS`、`REIMBURSE_DECLINE_LETTER` |
| `name` | 英文 Summary 文案 |
| `chi_name` | 中文 Summary 文案 |
| `claim_type` | 理赔类型 |
| `seq` | 排序号 |
| `payment_type` | 支付类型 |

**查询该表的 SQL**:
```sql
-- 查所有 PH2 Decline 相关的 Summary 配置
SELECT letter_code, name, chi_name, claim_type, seq
FROM ccm_letter_table_field
WHERE letter_code IN (
    'ClaimDeclinePH2CFM',
    'ClaimDeclinePH2TOne',
    'ClaimDeclinePH2VHIS',
    'ClaimDeclinePH2',
    'REIMBURSE_DECLINE_LETTER'
) AND is_deleted = 0
ORDER BY letter_code, seq;
```

### 3.2 `evy_ru_correspondence_send_log`（envoy 库）— 发信日志

发信完成后，envoy 会写入此表。通过 `reason_group_id` 或 `process_instance_id`(caseNo) 关联。

```sql
-- 通过 caseNo 查发信日志
SELECT * FROM evy_ru_correspondence_send_log
WHERE process_instance_id = '<caseNo>'
  AND correspondence_code LIKE '%DECLINE%'
ORDER BY gmt_create DESC;
```

### 3.3 `evy_ru_reason_group`（envoy 库）— Reason Group

```sql
-- 查 case 的 active reason groups
SELECT id, group_code, case_no, status, activity_key
FROM evy_ru_reason_group
WHERE case_no = '<caseNo>' AND is_deleted = 0
ORDER BY gmt_create DESC;
```

### 3.4 `evy_ru_reason_detail`（envoy 库）— Reason Detail

`letterCode` 字段存储在 `reason_detail` 中（对应 `ReasonDetailVO.letterCode`）。

```sql
-- 查 reason detail 的 letterCode
SELECT rd.id, rd.reason_code, rd.reason_group_id, rd.trigger_ccm,
       rg.case_no, rg.group_code
FROM evy_ru_reason_detail rd
JOIN evy_ru_reason_group rg ON rd.reason_group_id = rg.id
WHERE rg.case_no = '<caseNo>'
  AND rd.is_deleted = 0;
```

> **注意**: `letterCode` 字段在 `evy_ru_reason_detail` 表中可能以 JSON 形式存储或通过 `reason_code` 映射得到，具体取决于 envoy 的存储方式。

### 3.5 `evy_cfg_business_operation`（envoy 库）— 业务操作配置

配置 activate 后调用的 URL，决定是否触发发信以及调用哪个接口。

```sql
-- 查 PH2 Decline 对应的 business operation 配置
SELECT * FROM evy_cfg_business_operation
WHERE reason_group_code LIKE '%DECLINE%'
  AND is_deleted = 0;
```

---

## 4. 测试验证步骤

### 4.0 重要说明：Summary 数据在哪里看

**Summary 数据不会直接出现在 RabbitMQ 的 `correspondence_config_logs` 消息中。**

发信链路中数据流转如下：

```
CorrespondenceSendDataSimplifyService.build()
  │
  ├─ [1] correspondenceLogSender.sendLog(LOG_COLLECTION_INITIAL_DATA, ...)
  │      → RabbitMQ: exchange=log-correspondence-exchange, route=log-correspondence-queue
  │      → logCollection = "correspondence_initial_data_logs"
  │      → 内容: CorrespondenceInitialBO（原始输入，不含构建后的 Summary）
  │
  ├─ [2] generalParameterBuilderProxy.build(correspondenceInitialBO)
  │      → 匹配到 HkClaimDeclinePh2LetterGeneralParameterBuilder
  │      → 查 ccm_letter_table_field 获取 Summary
  │      → 构建 parameterDataMap（包含 Summary/SummaryChi）
  │      → ★ 打印日志: LOGGER.info("HkClaimDeclinePh2LetterGeneralParameterBuilder parameter :{}", ...)
  │
  └─ [3] result.setParameterData(generalParameterMap)
         → 返回 List<CorrespondenceSendBO> 给调用方（envoy）
         → CorrespondenceSendBO.parameterData 包含完整参数（含 Summary）
```

**查看 Summary 数据的三种方式：**

| 方式 | 位置 | 说明 |
|------|------|------|
| **① 应用日志** | venus-claim 的日志文件 | 搜索 `HkClaimDeclinePh2LetterGeneralParameterBuilder parameter :` |
| **② RPC 返回值** | `/rpc/claim/correspondence/getCorrespondenceSendDataSimplify` 的响应 | `data[0].parameterData` 中包含 `dsLetterField.dsLetterFieldDt` 数组，其中有 `Summary` 和 `Summary_Chi` 字段 |
| **③ 直接查 DB** | `ccm_letter_table_field` 表 | 用 letterCode 查 `name`（英文Summary）和 `chi_name`（中文Summary） |

> **注意**: 你之前在 RabbitMQ 看到的 `correspondence_config_logs` 消息（`Claim_Return_Letter`）是 **venus-c360** 发出的，那是另一个 correspondence type。HK Decline PH2 走的是 **venus-claim** 的 `/rpc/claim/correspondence/getCorrespondenceSendDataSimplify`，不是 venus-c360。

### 4.1 准备测试数据

#### Step 1: 确认 `ccm_letter_table_field` 表中有各 variant 的 Summary 数据

```sql
-- 检查 CFM variant 是否有专属 Summary
SELECT * FROM ccm_letter_table_field
WHERE letter_code = 'ClaimDeclinePH2CFM' AND is_deleted = 0;

-- 检查 TOne variant 是否有专属 Summary
SELECT * FROM ccm_letter_table_field
WHERE letter_code = 'ClaimDeclinePH2TOne' AND is_deleted = 0;

-- 检查 VHIS variant 是否有专属 Summary
SELECT * FROM ccm_letter_table_field
WHERE letter_code = 'ClaimDeclinePH2VHIS' AND is_deleted = 0;

-- 检查 fallback (shared) Summary
SELECT * FROM ccm_letter_table_field
WHERE letter_code = 'REIMBURSE_DECLINE_LETTER' AND is_deleted = 0;
```

**预期**:
- CFM → Summary 英文含 "60 days"，中文含 "六十天"
- TOne → Summary 英文含 "60 days"，中文含 "六十天"
- VHIS → Summary 英文含 "90 days"，中文含 "90天"
- Fallback (REIMBURSE_DECLINE_LETTER) → Summary 英文含 "45 days"，中文含 "四十五天"

### 4.2 触发发信

#### Step 2: 通过 API 或 UI 操作触发 PH2 Decline

调用 `POST /api/navigator/evy/activateReasonGroup`，确保 `ReasonDetailVO` 中：
- `triggerCcm = true`
- `letterCode` 设置为对应 variant（如 `ClaimDeclinePH2CFM`）

### 4.3 验证发信日志

#### Step 3: 查发信日志确认发信已触发

```sql
-- 在 envoy 库查询
SELECT id, request_key, correspondence_code, correspondence_type,
       send_channel, send_status, send_time, reason_group_id, reason_detail_id
FROM evy_ru_correspondence_send_log
WHERE process_instance_id = '<caseNo>'
ORDER BY gmt_create DESC;
```

### 4.4 验证 Summary 内容

#### Step 4: 查看 venus-claim 应用日志（★ 最直接的方式）

Builder 在第135行会打印完整的 `parameterDataMap`：

```java
LOGGER.info("HkClaimDeclinePh2LetterGeneralParameterBuilder parameter :{}", JsonHelper.toJSONString(parameterDataMap));
```

在 venus-claim 的日志中搜索 `HkClaimDeclinePh2LetterGeneralParameterBuilder parameter :`，日志内容是一个 JSON，其中 `dsLetterField.dsLetterFieldDt` 数组里每个元素包含：

```json
{
  "FieldName": "Summary",
  "FieldValue": "...over 60 days from the date of loss..."
},
{
  "FieldName": "Summary_Chi",
  "FieldValue": "...六十天..."
}
```

确认 `Summary` 和 `Summary_Chi` 的 `FieldValue` 是否符合预期。

#### Step 5: 通过 RPC 返回值验证（如果可以抓包）

`POST /rpc/claim/correspondence/getCorrespondenceSendDataSimplify` 的响应结构：

```json
{
  "code": 0,
  "data": [{
    "parameterData": {
      "dsLetterField": {
        "dsLetterFieldDt": [
          {"FieldName": "Summary",    "FieldValue": "..."},
          {"FieldName": "Summary_Chi", "FieldValue": "..."},
          ...
        ]
      }
    }
  }]
}
```

#### Step 6: 直接查 DB 验证（最简单）

```sql
-- 查 variant 专属 Summary
SELECT letter_code, name AS Summary_EN, chi_name AS Summary_ZH
FROM ccm_letter_table_field
WHERE letter_code = '<letterCode>' AND is_deleted = 0;

-- 查 fallback Summary
SELECT letter_code, name AS Summary_EN, chi_name AS Summary_ZH
FROM ccm_letter_table_field
WHERE letter_code = 'CLAIM_DECLINE_PH2_LETTER' AND is_deleted = 0;
```

> **为什么 RabbitMQ 里看不到 Summary？** 因为 `CorrespondenceLogSender.sendLog()` 只在 `generalParameterBuilderProxy.build()` **之前**发送了一次 log（`correspondence_initial_data_logs`），内容是原始的 `CorrespondenceInitialBO`，此时 Summary 还没构建出来。构建完成后的 `parameterDataMap` 只通过 RPC 返回值返回给调用方（envoy），不会再发一次 RabbitMQ。

### 4.5 验证各 Variant 场景

| 测试场景 | letterCode | 预期 Summary (英文) | 预期 Summary (中文) |
|----------|-----------|---------------------|---------------------|
| CFM | `ClaimDeclinePH2CFM` | "...over 60 days..." | "...六十天..." |
| TOne | `ClaimDeclinePH2TOne` | "...over 60 days..." | "...六十天..." |
| VHIS | `ClaimDeclinePH2VHIS` | "...over 90 days..." | "...90天..." |
| Generic PH2 | `ClaimDeclinePH2` | "...over 45 days..." (fallback) | "...四十五天..." (fallback) |
| Embrace2 | `ClaimDeclineEmbrace2` | "...over 45 days..." (fallback) | "...四十五天..." (fallback) |
| CFM 但 DB 无数据 | `ClaimDeclinePH2CFM` | "...over 45 days..." (fallback) | "...四十五天..." (fallback) |

---

## 5. 快速排查 SQL 汇总

```sql
-- 1. 查 ccm_letter_table_field 中各 variant 的 Summary 配置
SELECT letter_code, name, chi_name
FROM ccm_letter_table_field
WHERE letter_code IN (
    'ClaimDeclinePH2CFM', 'ClaimDeclinePH2TOne', 'ClaimDeclinePH2VHIS',
    'ClaimDeclinePH2', 'REIMBURSE_DECLINE_LETTER'
) AND is_deleted = 0;

-- 2. 查某个 case 的发信日志
SELECT * FROM evy_ru_correspondence_send_log
WHERE process_instance_id = '<caseNo>'
ORDER BY gmt_create DESC;

-- 3. 查某个 case 的 reason group 和 detail
SELECT rg.id AS group_id, rg.group_code, rg.case_no, rg.status,
       rd.id AS detail_id, rd.reason_code, rd.trigger_ccm
FROM evy_ru_reason_group rg
LEFT JOIN evy_ru_reason_detail rd ON rd.reason_group_id = rg.id AND rd.is_deleted = 0
WHERE rg.case_no = '<caseNo>' AND rg.is_deleted = 0;

-- 4. 查 business operation 配置（确认发信 URL）
SELECT * FROM evy_cfg_business_operation
WHERE reason_group_code LIKE '%DECLINE%' AND is_deleted = 0;
```

---

## 6. 关键代码位置

| 组件 | 文件 |
|------|------|
| **Builder（本次改动）** | `venus-claim-core/.../builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilder.java` |
| **单元测试** | `venus-claim-core/src/test/.../builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilderTest.java` |
| **Builder 代理（匹配 Builder）** | `venus-claim-core/.../proxy/GeneralParameterBuilderProxy.java` |
| **V1 发信入口** | `venus-claim-core/.../correspondence/CorrespondenceSendDataService.java` |
| **V1 简化发信入口** | `venus-claim-core/.../correspondence/CorrespondenceSendDataSimplifyService.java` |
| **RPC Controller** | `venus-claim-web/.../remote/CorrespondenceRpcController.java` |
| **DAO（查 ccm_letter_table_field）** | `venus-claim-core/.../CcmLetterTableFieldDAO.java` |
| **MyBatis Mapper** | `venus-claim-core/src/main/resources/mybatis/mapper/claim/CcmLetterTableFieldMapper.xml` |
| **DO** | `venus-claim-api/.../model/CcmLetterTableFieldDO.java` |
| **ReasonDetailVO（含 letterCode）** | `venus-claim-api/.../remote/model/ReasonDetailVO.java` |
| **CorrespondenceConstant（letterCode 常量）** | `venus-claim-api/.../constants/correspondence/CorrespondenceConstant.java` |

