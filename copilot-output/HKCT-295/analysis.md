# HKCT-295 分析与设计方案

> [fwdctc] Enhance Claims Decline Letter `<<Summary>>` & `<<Summary_Chi>>` field days
>
> 来源：https://fwdctc.atlassian.net/browse/HKCT-295
> 状态：in_progress | 经办人：Kiko Zhang

## 一、需求描述

As a 理赔经办人, I want 更新部分 Claims Decline Letter（ClaimDeclinePH2CFM、ClaimDeclinePH2Tone、ClaimDeclinePH2VHIS）中
`<<Summary>>`（英文）和 `<<Summary_Chi>>`（中文）字段引用的天数, so that 出院后门诊超期拒赔信件的中英文天数表述符合最新业务规则
（CHN Sprint 5 - Decline Letters）。

| 信件变体                | 当前天数 | 目标天数  |
| ----------------------- | -------- | --------- |
| ClaimDeclinePH2**CFM**  | 45 天    | **60 天** |
| ClaimDeclinePH2**Tone** | 45 天    | **60 天** |
| ClaimDeclinePH2**VHIS** | 45 天    | **90 天** |

## 二、Venus-Claim 项目背景

Venus-Claim 是 FWD 集团的理赔核心微服务系统（Java 21 + Spring Boot/Spring Cloud），负责跨亚洲多市场
（HK/JP/TH/PH/MY/VN/DCP 等）的理赔全生命周期管理：案件管理、评估、上诉、赔付、QC、通讯函件、STP 直通处理、OCR、医院批量理赔等。

- `venus-claim-api`：Feign 接口、VO/DO 模型、常量定义
- `venus-claim-core`：Service / DAO / 业务逻辑（Builder 模式生成函件参数）
- `venus-claim-web`：REST/RPC Controller、启动类
- `db`：Liquibase 数据库迁移脚本

HKCT-295 落在 **通讯函件（Correspondence）模块**，具体是 HK 地区「出院后门诊超期拒赔信（PH2）」的参数构建逻辑。

## 三、涉及接口

函件数据通过以下 RPC 入口生成（`CorrespondenceRpcController`）：

| 端点                                                          | 方法 | 说明                                |
| ------------------------------------------------------------- | ---- | ----------------------------------- |
| `/rpc/claim/correspondence/getCorrespondenceSendData`         | POST | 获取函件发送数据                    |
| `/rpc/claim/correspondence/getCorrespondenceSendDataV2`       | POST | 获取函件发送数据 V2（PH2 走该链路） |
| `/rpc/claim/correspondence/getCorrespondenceSendDataTemplate` | POST | 获取函件模板数据                    |

路由链路：`AbstractCorrespondenceProxy` 按 `letterCode`（如 `ClaimDeclinePH2CFM`/`ClaimDeclinePH2TOne`/`ClaimDeclinePH2VHIS`）
匹配到 `HkClaimDeclinePh2LetterGeneralParameterBuilder`，由其 `build()` 方法组装 `Summary`/`SummaryChi` 等字段。

## 四、代码取证（现状）

### 4.1 关键文件

| 文件                                                                                                                                                                                                   | 作用                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| [HkClaimDeclinePh2LetterGeneralParameterBuilder.java](venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilder.java) | 核心改造文件，构建 PH2 拒赔信参数                           |
| [CcmLetterTableFieldDAO.java](venus-claim-core/src/main/java/com/fwd/venus/claim/CcmLetterTableFieldDAO.java)                                                                                          | DAO，提供 `getSummaryByLetterCode` / `getListByPaymentType` |
| [CcmLetterTableFieldMapper.xml](venus-claim-core/src/main/resources/mybatis/mapper/claim/CcmLetterTableFieldMapper.xml)                                                                                | MyBatis SQL                                                 |
| [CorrespondenceConstant.java](venus-claim-api/src/main/java/com/fwd/venus/claim/constants/correspondence/CorrespondenceConstant.java)                                                                  | letterCode 常量                                             |

### 4.2 核心问题

`HkClaimDeclinePh2LetterGeneralParameterBuilder.build()` 第 65-66 行：

```java
CcmLetterTableFieldDO ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(
    CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2);  // letter_code = "CLAIM_DECLINE_PH2_LETTER"
```

`getSummaryByLetterCode` 对应 SQL：

```sql
SELECT id,claim_type,seq,name,chi_name,letter_code,payment_type
FROM ccm_letter_table_field
WHERE letter_code = #{letterCode} AND is_deleted = 0
```

**该查询不区分 `payment_type`**，只按 `letter_code` 过滤。当前 DB 中该 `letter_code` 只有 1 行
（`payment_type=''`），导致 CFM / Tone / VHIS / Embrace2 四个信件变体 **共用同一份天数文案**。

`getBeanKeys()` 中注册的 4 个 letterCode 均路由到同一个 Builder：

```java
CLAIM_DECLINE_PH2_CFM, CLAIM_DECLINE_PH2_TONE, CLAIM_DECLINE_PH2_VHIS, CLAIM_DECLINE_EMBRACE2
```

但 `build()` 内部并未按 `reasonDetailVO.getLetterCode()` 区分取数来源 —— 这是本次需求无法通过现有机制单独配置
VHIS 90 天的根因。

### 4.3 数据库现状取证（hk-presit，`venus_claim` 库）

实时查询结果（2026-12-09）：

```
letter_code = 'CLAIM_DECLINE_PH2_LETTER', payment_type = ''
  name     = "From the information given, your follow-up consultation(s) was over 45 days
              after the date of discharge from the hospital. This makes you exempt from
              eligibility for claim payout unfortunately."
  chi_name = "根據所獲得的資料，您的門診治療已超出出院後的四十五天。因此根據保單條款，
              您未能獲得賠償的資格。"

letter_code = 'ClaimDeclinePH2', payment_type = ''   （信件尾部通用文案，非本次改动范围）
  name     = "this makes you exempt from eligibility for claim payout unfortunately."
  chi_name = "因此您未能獲得賠償的資格。"
```

SIT 与 PROD（历史 changelog 记录）一致，均为 45 天 / 四十五天，确认线上现状与代码逻辑吻合。

## 五、设计方案（修正版，满足 AC4）

沿用 HKCT-286 / HKCT-180 已验证的 **`payment_type` 分流范式**（如 `ClaimSettle_eServiceSG1` 用
`payment_type='Title'/'Desc'` 区分同一 `letter_code` 下的不同文案行）。

**核心思路**：保留原默认行不动（满足 AC4：PH2 / Embrace2 内容不变），新增 60 天和 90 天两行，代码三分支全部走 `getListByPaymentType` 精确查询。

### 5.1 数据库变更（Liquibase changeset）

**Step 0 — 保留默认行不动**（`payment_type=''`，45 天）→ 供 PH2 / Embrace2

**Step 1 — INSERT 60 天行（供 CFM / TOne 共用）**

```sql
INSERT INTO ccm_letter_table_field
  (id, name, chi_name, letter_code, payment_type, creator, gmt_create, modifier, gmt_modified, is_deleted, trans_id)
VALUES
  (UUID(),
   'From the information given, your follow-up consultation(s) was over 60 days after the
    date of discharge from the hospital. This makes you exempt from eligibility for claim
    payout unfortunately.',
   '根據所獲得的資料，您的門診治療已超出出院後的六十天。因此根據保單條款，您未能獲得賠償的資格。',
   'CLAIM_DECLINE_PH2_LETTER', 'PH2_60', 'HKCT-295', NOW(), 'HKCT-295', NOW(), 0, 'HKCT-295');
```

**Step 2 — INSERT 90 天行（供 VHIS 专用）**

```sql
INSERT INTO ccm_letter_table_field
  (id, name, chi_name, letter_code, payment_type, creator, gmt_create, modifier, gmt_modified, is_deleted, trans_id)
VALUES
  (UUID(),
   'From the information given, your follow-up consultation(s) was over 90 days after the
    date of discharge from the hospital. This makes you exempt from eligibility for claim
    payout unfortunately.',
   '根據所獲得的資料，您的門診治療已超出出院後的九十天。因此根據保單條款，您未能獲得賠償的資格。',
   'CLAIM_DECLINE_PH2_LETTER', 'VHIS', 'HKCT-295', NOW(), 'HKCT-295', NOW(), 0, 'HKCT-295');
```

> 实际 Liquibase xml 需用 `<insert>` 标签按仓库现有历史 changelog 格式撰写（参考
> `db/src/main/resources/db/changelog/20260922-02-insertData-ccm_letter_table_field-HKCT-180.xml`），
> 并指定 `context="hk"`。

**变更后 DB 数据**：

| payment_type | name（英文） | chi_name（中文） | 消费者 |
|---|---|---|---|
| `''`（不动） | ...45 days... | ...四十五天... | PH2、Embrace2 |
| `PH2_60`（新增） | ...60 days... | ...六十天... | CFM、TOne |
| `VHIS`（新增） | ...90 days... | ...九十天... | VHIS |

### 5.2 代码改造

`HkClaimDeclinePh2LetterGeneralParameterBuilder.build()`：

```java
// 改造前（第 65 行）：letterCode 无关，统一取同一行
CcmLetterTableFieldDO ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(
    CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2);

// 改造后：按 reasonDetailVO.getLetterCode() 三分支分流，
// 全部走 getListByPaymentType 精确查询（不再使用 getSummaryByLetterCode）
String letterCode = correspondenceInitialBO.getReasonDetailVO().getLetterCode();
String paymentType;
if (CorrespondenceConstant.CLAIM_DECLINE_PH2_VHIS.equals(letterCode)) {
    paymentType = "VHIS";       // → 90 天
} else if (CorrespondenceConstant.CLAIM_DECLINE_PH2_CFM.equals(letterCode)
        || CorrespondenceConstant.CLAIM_DECLINE_PH2_TONE.equals(letterCode)) {
    paymentType = "PH2_60";     // → 60 天
} else {
    paymentType = "";           // PH2 / Embrace2 → 原默认 45 天
}

List<CcmLetterTableFieldDO> rows = ccmDenyReasonDAO.getListByPaymentType(
    paymentType, CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2);
if (CollectionHelper.isEmpty(rows) || rows.size() != 1) {
    throw new ServiceException("...");  // 配置缺失或重复，明确报错
}
ccmLetterTableFieldDO = rows.get(0);
```

> **为什么全部改用 `getListByPaymentType`**：
> `getSummaryByLetterCode` 只按 `letter_code` 过滤，不区分 `payment_type`。新增 60 天和 90 天行后，
> 同一 `letter_code` 下会有 3 行，该方法返回单个对象会因 MyBatis 多结果而报错。
> 因此三个分支**全部走 `getListByPaymentType(letter_code + payment_type)`**，每个分支恰好命中 1 行。

**letterCode → payment_type 映射表**：

| letterCode（请求中） | payment_type（DB 查询） | 命中行 | 天数 |
|---|---|---|---|
| `ClaimDeclinePH2CFM` | `PH2_60` | 新增 60 天行 | 60 |
| `ClaimDeclinePH2TOne` | `PH2_60` | 新增 60 天行（与 CFM 共享） | 60 |
| `ClaimDeclinePH2VHIS` | `VHIS` | 新增 90 天行 | 90 |
| `ClaimDeclinePH2` | `''` | 原默认行（不动） | 45 |
| `ClaimDeclineEmbrace2` | `''` | 原默认行（不动） | 45 |

### 5.3 改动范围

```
venus-claim/
├── db/src/main/resources/db/changelog/
│   └── 20261209-xx-insertData-ccm_letter_table_field-HKCT-295.xml   ← 新增（2 条 INSERT）
└── venus-claim-core/src/main/java/.../builder/general/parameter/
    └── HkClaimDeclinePh2LetterGeneralParameterBuilder.java          ← 修改 build()
```

## 六、待确认阻塞项（P0，需业务/PM 确认）

1. **Embrace2 归属**：`ClaimDeclineEmbrace2` 信件变体本次是否也调整为 60 天？还是保持现状不变？
   （当前设计中 Embrace2 走 `payment_type=''` 默认行，保持 45 天不变；如需改为 60 天，将其映射到 `PH2_60` 即可）
2. **VHIS 中文措辞**：中文数字用「九十天」还是阿拉伯数字「90天」？（需与现有 60 天方案保持一致的文案规范）
3. **CCMS 模板同步**：下游 CCMS（Correspondence/Content Management System）侧是否存有独立的模板副本需要同步更新，
   避免 DB 改了但 CCMS 渲染层仍引用旧文案。

## 七、风险与验证

- **风险**：新增两行后，`getSummaryByLetterCode` 会匹配到 3 行而报错。本方案已通过全部改用 `getListByPaymentType`
  规避此问题，但需确认项目中**没有其他调用方**仍使用 `getSummaryByLetterCode` 查询 `CLAIM_DECLINE_PH2_LETTER`。
- **验证建议**：
  1. SIT 环境执行 changeset 后，分别触发 CFM / TOne / VHIS / PH2 / Embrace2 五种 letterCode 生成函件，核对 Summary/Summary_Chi 天数。
  2. 单元测试覆盖 `HkClaimDeclinePh2LetterGeneralParameterBuilder`，mock `getListByPaymentType`
     验证三分支分流逻辑（参考现有 `HKBaseGeneralParameterBuilderV2Test`、`HkReimDeclineLetterGeneralParameterBuilderTest` 写法）。
  3. 回归 Embrace2 和 PH2 场景，确认内容与变更前一致。

## 八、交付物索引

| 文件                 | 路径                                  |
| -------------------- | ------------------------------------- |
| 本分析/设计文档      | `copilot-output/HKCT-295/analysis.md` |
| 早期草稿（历史版本） | `copilot-output/HKCT-295/draft.md`    |
