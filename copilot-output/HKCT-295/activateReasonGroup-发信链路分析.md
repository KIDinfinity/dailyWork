# `/api/navigator/evy/activateReasonGroup` 发信链路分析

## 1. 概述

`/api/navigator/evy/activateReasonGroup` 接口位于 **venus-navigator** 项目，是激活 Reason Group（原因组/待跟进事项）的入口。**该接口激活 Reason Group 之后，确实会触发发信（CCM/Correspondence）**。

---

## 2. 完整调用链路

```
用户操作（前端/API）
  │
  ▼
┌─────────────────────────────────────────────────────────────────────┐
│ venus-navigator                                                     │
│ EnvoyController.activateReasonGroup()                               │
│   POST /api/navigator/evy/activateReasonGroup                       │
│                                                                     │
│   └─► EnvoyServiceImpl.activateReasonGroup()                        │
│         │                                                           │
│         ├─ 1. buildCorrespondencePreparedData() — 准备发信数据       │
│         │                                                           │
│         ├─ 2. envoyClient.activateReasonGroup(reasonGroupVO)        │
│         │      │                                                    │
│         │      └─► [Feign RPC] ──────────────────────────────────┐  │
│         │                                                         │  │
│         └─ 3. 成功后遍历每个 ReasonDetail:                         │  │
│                ├─ doSendCcm(rd, rg, snapshotData)   — V1 发信     │  │
│                └─ doSendCcmV2(rd, rg, null, preparedData) — V2发信│  │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
                    │                              │
                    ▼                              ▼
          ┌──────────────────┐          ┌──────────────────────────┐
          │ V1: ICorrespondence│         │ V2: ICorrespondenceTrigger│
          │ correspondence    │         │ DefaultCorrespondence     │
          │ .send(rd,rg,data) │         │ Trigger.send(rd,rg,rm,cpd)│
          └──────────────────┘          └──────────────────────────┘
                                               │
                                               ▼
                                    CorrespondenceSenderV2.sendEvent()
                                    → RabbitMQ 消息队列
                                               │
                                               ▼
┌─────────────────────────────────────────────────────────────────────┐
│ venus-envoy (RPC 调用)                                              │
│ ReasonInfoController.activateReasonGroup()                          │
│   POST /rpc/evy/reasons/activateReasonGroup                         │
│                                                                     │
│   └─► ReasonInfoServiceImpl.activateReasonGroup()                   │
│         │                                                           │
│         ├─ envoyValidatorProxy.validateAndThrowException()          │
│         ├─ reasonGroup.activate() — 更新状态为 active               │
│         ├─ reasonInfoRepository.updateReasonGroup() — 写DB          │
│         ├─ bpmFacade.pendTask() — BPM挂起任务                       │
│         │                                                           │
│         ├─ reasonHandlerProxy.activate(reasonGroup)                 │
│         │     │                                                     │
│         │     └─► DefaultReasonHandler.activate()                   │
│         │           │                                               │
│         │           └─► BusinessOperationService.handleAfterActivate│
│         │                 │                                         │
│         │                 └─► executeBusiness(reasonGroup)          │
│         │                       │                                   │
│         │                       └─ 查 evy_cfg_business_operation 表 │
│         │                          获取配置的 URL                   │
│         │                          │                                │
│         │                          └─► BusinessOperationCaller      │
│         │                              .executeBusiness(url, bo)    │
│         │                              → 动态 Feign 调用目标 URL    │
│         │                              (通常是 venus-claim 的       │
│         │                               /rpc/claim/correspondence/  │
│         │                               getCorrespondenceSendDataV2)│
│         │                                                           │
│         └─ auditLogSender.addAuditLog() — 审计日志                  │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
                    │
                    ▼
┌─────────────────────────────────────────────────────────────────────┐
│ venus-claim                                                         │
│ CorrespondenceRpcController.getCorrespondenceSendDataV2()           │
│   POST /rpc/claim/correspondence/getCorrespondenceSendDataV2        │
│                                                                     │
│   └─► CorrespondenceSendDataV3Service.build(initialVO)              │
│         │                                                           │
│         ├─ ThReimBaseVariableConverterV2.convert()                  │
│         │   → CorrespondenceInitialVO → CorrespondenceAssistantBean │
│         │                                                           │
│         ├─ AssistantBeanSupplementProxy.supplement()                │
│         │   → 补充 C360 保单信息等                                   │
│         │                                                           │
│         └─ ThCommonCorrespondenceSendDataV2.build()                 │
│               │                                                     │
│               ├─ CorrespondenceExtractorProxyV2.getImpl()           │
│               │   → 根据 correspondenceCode + correspondenceType    │
│               │     匹配对应的 ICorrespondenceExtractorV2 实现       │
│               │   (如 ThReimRejectLetterExtractorV2,                │
│               │    ThReimRejectEmailExtractorV2,                    │
│               │    ThReimDeclineNoticeExtractorV2 等)               │
│               │                                                     │
│               ├─ RecipientExtractorProxyV2.extract()                │
│               │   → 提取收件人（保单持有人/受保人/代理人）           │
│               │                                                     │
│               └─ 构建 CorrespondenceSendBO 列表                     │
│                   → 返回给调用方，由调用方实际发送                   │
│                                                                     │
└─────────────────────────────────────────────────────────────────────┘
```

---

## 3. 涉及的关键数据库表

### 3.1 venus-envoy 数据库（envoy 库）

| 表名 | 说明 | 关键字段 |
|------|------|----------|
| **`evy_ru_reason_group`** | Reason Group 主表，记录每个待跟进事项组 | `id`, `group_code`, `case_no`, `business_no`, `status`(active/waived/resolved), `enable_auto_pend`, `activity_key` |
| **`evy_ru_reason_detail`** | Reason Detail 表，记录每个具体的待跟进原因 | `id`, `reason_group_id`, `reason_code`, `trigger_ccm`(是否触发发信), `status` |
| **`evy_ru_pending_memo`** | Pending Memo 表，记录待跟进备注/通知 | `id`, `reason_detail_id`, `reason_group_id`, `memo_code`, `status` |
| **`evy_cfg_business_operation`** | 业务操作配置表，**配置 activate 后要调用的 URL** | `reason_group_code`, `operation_type`, `url`(目标服务URL), `case_category`, `activity_key`, `correspondence_code` |
| **`evy_ru_correspondence_send_log`** | 发信日志表，**记录每次发信的详情** | `request_key`, `send_key`, `correspondence_code`, `correspondence_type`, `send_channel`, `receiver_type`, `recipient`, `send_status`, `send_time`, `reason_group_id`, `reason_detail_id`, `process_instance_id` |

### 3.2 venus-claim 数据库（claim 库）

| 表名 | 说明 | 关键字段 |
|------|------|----------|
| **`evy_cfg_business_operation`** 对应的 claim 侧配置 | 同上，但 claim 侧可能也有此表 | — |

> **注意**：venus-claim 本身不直接写发信记录表。发信日志由 venus-envoy 写入 `evy_ru_correspondence_send_log`。venus-claim 通过 RabbitMQ 发送 correspondence log 到 `log-correspondence-queue`。

---

## 4. 精确查询发信记录的方法

### 4.1 通过 Reason Group ID 查发信日志

```sql
-- 在 envoy 库查询
SELECT * FROM evy_ru_correspondence_send_log
WHERE reason_group_id = '<你的reasonGroupId>'
ORDER BY gmt_create DESC;
```

### 4.2 通过 Case No 查发信日志

```sql
SELECT * FROM evy_ru_correspondence_send_log
WHERE process_instance_id = '<caseNo>'
ORDER BY gmt_create DESC;
```

### 4.3 通过 Reason Group 查对应的发信配置

```sql
-- 先查 reason_group 的 group_code
SELECT id, group_code, case_no, status FROM evy_ru_reason_group
WHERE case_no = '<caseNo>' AND is_deleted = 0;

-- 再查对应的 business_operation 配置（决定调哪个 URL）
SELECT * FROM evy_cfg_business_operation
WHERE reason_group_code = '<groupCode>'
  AND operation_type = 'active'  -- 或对应状态
  AND is_deleted = 0;
```

### 4.4 查 Reason Detail 是否触发发信

```sql
SELECT rd.id, rd.reason_code, rd.trigger_ccm, rd.status,
       rg.group_code, rg.case_no
FROM evy_ru_reason_detail rd
JOIN evy_ru_reason_group rg ON rd.reason_group_id = rg.id
WHERE rg.case_no = '<caseNo>'
  AND rd.is_deleted = 0;
```

---

## 5. 发信触发条件总结

`activateReasonGroup` 接口**会触发发信**，但需要满足以下条件：

1. **`evy_ru_reason_detail.trigger_ccm = 1`**：Reason Detail 必须标记为需要触发 CCM
2. **`evy_cfg_business_operation` 有对应配置**：`reason_group_code` + `operation_type`（如 `active`）匹配，且 `url` 不为空
3. **V2 路径**：`ICorrespondenceTrigger` 实现类（`DefaultCorrespondenceTrigger`）通过 RabbitMQ 发送 `CorrespondenceEventVO` 事件
4. **V1 路径**：`ICorrespondence` 实现类直接调用 `correspondence.send()`

---

## 6. 关键代码位置

| 组件 | 文件路径 |
|------|----------|
| **venus-navigator Controller** | `venus-navigator-web/.../controller/envoy/EnvoyController.java:79` |
| **venus-navigator Service** | `venus-navigator-core/.../envoy/EnvoyServiceImpl.java:291` |
| **venus-navigator doSendCcmV2** | `venus-navigator-core/.../envoy/EnvoyServiceImpl.java:821` |
| **venus-navigator DefaultCorrespondenceTrigger** | `venus-navigator-core/.../correspondence/v2/ccm/DefaultCorrespondenceTrigger.java:39` |
| **venus-navigator CorrespondenceSenderV2 (RabbitMQ)** | `venus-navigator-core/.../correspondence/v2/CorrespondenceSenderV2.java:26` |
| **venus-envoy Controller** | `venus-envoy-web/.../controller/ReasonInfoController.java:109` |
| **venus-envoy Service activateReasonGroup** | `venus-envoy-web/.../service/impl/ReasonInfoServiceImpl.java:509` |
| **venus-envoy BusinessOperationService** | `venus-envoy-web/.../service/impl/BusinessOperationServiceImpl.java:64` |
| **venus-envoy BusinessOperationCaller** | `venus-envoy-web/.../correspondence/caller/BusinessOperationCaller.java:97` |
| **venus-claim CorrespondenceRpcController** | `venus-claim-web/.../remote/CorrespondenceRpcController.java:61` |
| **venus-claim CorrespondenceSendDataV3Service** | `venus-claim-core/.../correspondence/CorrespondenceSendDataV3Service.java:36` |
| **venus-claim ThReimRejectLetterExtractorV2** | `venus-claim-core/.../extractor/v2/ThReimRejectLetterExtractorV2.java:55` |
| **venus-claim ThReimRejectEmailExtractorV2** | `venus-claim-core/.../extractor/v2/ThReimRejectEmailExtractorV2.java:57` |
| **venus-claim ThReimDeclineNoticeExtractorV2** | `venus-claim-core/.../extractor/v2/ThReimDeclineNoticeExtractorV2.java:54` |
| **发信日志表 Mapper** | `venus-envoy-web/.../mybatis/mapper/envoy/CorrespondenceSendLogMapper.xml` |
| **业务操作配置表 Mapper** | `venus-envoy-web/.../mybatis/mapper/envoy/BusinessOperationMapper.xml` |
| **Reason Group 表 Mapper** | `venus-envoy-web/.../mybatis/mapper/envoy/ReasonGroupMapper.xml` |

