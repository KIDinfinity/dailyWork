# HKCT-295 技术方案：Enhance Claims Decline Letter `<<Summary>>` & `<<Summary_Chi>>` field days

- 项目：venus-claim
- 关联 ticket：HKCT-296（[TEST][AUT] 同名测试任务）
- Fix Version：V3.3.193_HK_20270113
- 状态：Requirement Review（**本设计撰写时仓库内尚无与本 ticket 相关的提交**）
- 撰写日期：2026-12-09

## 1. 需求背景

业务要求更新 HK「出院后门诊超期（Claim Decline Phase 2）」拒赔信中 `<<Summary>>`（英文）/`<<Summary_Chi>>`（中文）字段引用的天数，使其符合最新业务规则（CHN Sprint 5 - Decline Letters）。

涉及的信件（letterCode）：
- `ClaimDeclinePH2CFM`
- `ClaimDeclinePH2TOne`（Jira 原文写作 "ClaimDeclinePH2Tone"，与代码常量大小写有出入，见 6.1）
- `ClaimDeclinePH2VHIS`

**关键业务要求**（来自 Jira `Business Rule`/`Design Detail`/`Acceptance Criteria` 自定义字段，非 description）：

| letterCode | Summary（英文） | Summary_Chi（中文） |
| --- | --- | --- |
| `ClaimDeclinePH2CFM` | 45 → **60** days | 四十五 → **六十**天 |
| `ClaimDeclinePH2Tone`（代码实际常量为 `ClaimDeclinePH2TOne`，见 6.1） | 45 → **60** days | 四十五 → **六十**天 |
| `ClaimDeclinePH2VHIS` | 45 → **90** days | 四十五 → **90**天（中文按客户要求使用阿拉伯数字"90"，与 CFM/TOne 中文汉字数字"六十"写法不同属正常差异，非笔误） |

完整目标文案（英文）：
> From the information given, your follow-up consultation(s) was over **{60/90}** days after the date of discharge from the hospital. This makes you exempt from eligibility for claim payout unfortunately.

完整目标文案（中文，CFM/TOne）：
> 根據所獲得的資料，您的門診治療已超出出院後的**六十**天。因此根據保單條款，您未能獲得賠償的資格。

完整目标文案（中文，VHIS）：
> 根據所獲得的資料，您的門診治療已超出出院後的**90**天。因此根據保單條款，您未能獲得賠償的資格。

只改 `<<Summary>>`/`<<Summary_Chi>>`（Summary 字段），**`<<Description>>`/`<<Description_Chi>>` 不改**（已通过 AC4"其他信件/字段不受影响"确认）。通用版 `ClaimDeclinePH2` 不在本次修改范围内（AC4 同样确认）。

## 2. 现状分析（代码 + 数据证据）

### 2.1 letterCode 常量定义
`venus-claim-api/src/main/java/com/fwd/venus/claim/constants/correspondence/CorrespondenceConstant.java:202-206`
```java
public static final String CLAIM_DECLINE_PH2_CFM  = "ClaimDeclinePH2CFM";
public static final String CLAIM_DECLINE_PH2_TONE = "ClaimDeclinePH2TOne";
public static final String CLAIM_DECLINE_PH2_VHIS = "ClaimDeclinePH2VHIS";
public static final String CLAIM_DECLINE_PH2      = "ClaimDeclinePH2";       // 通用版，不在本次范围
public static final String CLAIM_DECLINE_EMBRACE2 = "ClaimDeclineEmbrace2";  // 另一个独立信件家族，不相关
```
同一套常量在 `LetterCodeConstant.java:26-28` 重复定义了一份（历史遗留，非本次需求关注点）。

### 2.2 生成逻辑
`venus-claim-core/.../correspondence/builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilder.java`

- `getBeanKeys()`（:47-51）把 CFM/TOne/VHIS/通用PH2/Embrace2 共 5 个 letterCode 全部注册为同一个 builder 的 Spring bean key。
- `build()` 方法（:65-66）：
  ```java
  CcmLetterTableFieldDO ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2); // 固定查 "CLAIM_DECLINE_PH2_LETTER"
  CcmLetterTableFieldDO descriptionData = ccmDenyReasonDAO.getSummaryByLetterCode(CorrespondenceConstant.CLAIM_DECLINE_PH2);              // 固定查 "ClaimDeclinePH2"
  ```
- `buildHkDeclinePh2Letter()`（:117-124）：
  ```java
  hkDeclinePh2LetterFieldDt.setSummary( ccmLetterTableFieldDO.getName());       // 无条件执行，4个变体共用同一行
  hkDeclinePh2LetterFieldDt.setSummaryChi( ccmLetterTableFieldDO.getChiName());
  if (CorrespondenceConstant.CLAIM_DECLINE_PH2.equals(letterCode)) {            // 只有通用版才会赋值
      hkDeclinePh2LetterFieldDt.setDescription(...);
      hkDeclinePh2LetterFieldDt.setDescriptionChi(...);
  }
  ```

**结论：`<<Summary>>`/`<<Summary_Chi>>` 当前与具体 letterCode（CFM/TOne/VHIS/通用版）无关，4 个变体读的是同一行数据，内容完全一致。**

### 2.3 数据库现状（已查库核实，hk 环境 / `venus_claim`.`ccm_letter_table_field`）

| id | letter_code | payment_type | name（节选） |
| --- | --- | --- | --- |
| cd9fbf58-... | `CLAIM_DECLINE_PH2_LETTER` | '' | "...was over **45 days** after the date of discharge..." |
| dabda4cc-... | `ClaimDeclinePH2` | '' | "this makes you exempt from eligibility..."（无天数，供 Description 用） |

- 全库仅这 2 行与 PH2 Decline 相关，**没有任何按 CFM/TOne/VHIS 拆分的历史数据或软删记录**。
- `getSummaryByLetterCode` 对应 SQL（`CcmLetterTableFieldMapper.xml:38-42`）：`WHERE letter_code = #{letterCode} AND is_deleted = 0`，按 letterCode 返回单条记录（MyBatis `selectOne` 语义，一个 letter_code 对应多行会报错），**现状每个 key 确实只有 1 行**。

### 2.4 类似先例
`db/.../20261104-01-updateData-ccm_letter_table_field-HKCT-286.xml` 显示过往 `ClaimSettle_Online` 场景中，相同文案通过 `payment_type` 列区分不同子类型；但 `getSummaryByLetterCode` 并未按 `payment_type` 过滤，说明该表设计上支持"按某个维度拆分成多行"，只是本次场景应拆分维度是 letterCode 本身，而非 payment_type。

## 3. 问题/冲突点

1. **🔴 阻塞**：现状 Summary/SummaryChi 由 CFM/TOne/VHIS/通用版 4 个 letterCode 共用同一行数据（`letter_code='CLAIM_DECLINE_PH2_LETTER'`），无法做到"CFM/TOne 一个天数、VHIS 另一个天数"。必须改代码才能让三者独立配置，不能只靠改一行 DB 数据实现。
2. **🟡 需规避**：若打算让通用版 `ClaimDeclinePH2` 也单独拆一行 Summary 数据，**不能直接复用 `letter_code='ClaimDeclinePH2'` 这个 key**——该 key 目前已被 `descriptionData` 查询占用（`:66`），内容是无天数的结尾短句。复用会导致通用版 Description 逻辑冲突/数据语义混淆。

## 4. 方案设计（推荐）

### 4.1 范围
只改造 CFM/TOne/VHIS 三个 letterCode 的 Summary 取数逻辑；通用版 `ClaimDeclinePH2` **维持现状不变**（继续走共享 key `CLAIM_DECLINE_PH2_LETTER`），因为业务需求未要求修改它。

### 4.2 数据改动（Liquibase，新增，不是 update 现有行）
在 `ccm_letter_table_field` 表新增 **3 条**记录，`letter_code` 直接用各自的实际 letterCode 字符串（避免再引入新常量/新映射关系）：

| letter_code | name（英文） | chi_name（中文） |
| --- | --- | --- |
| `ClaimDeclinePH2CFM` | ...was over **60 days** after the date of discharge... | ...已超出出院後的**六十**天... |
| `ClaimDeclinePH2TOne` | ...was over **60 days** after the date of discharge... | ...已超出出院後的**六十**天... |
| `ClaimDeclinePH2VHIS` | ...was over **90 days** after the date of discharge... | ...已超出出院後的**90**天... |

完整文案见第 2.2 节表格。

### 4.3 代码改动
`HkClaimDeclinePh2LetterGeneralParameterBuilder.java:65` 改为按实际 letterCode 查 Summary，通用版 fallback 到旧的共享 key：

```java
String letterCode = correspondenceInitialBO.getReasonDetailVO().getLetterCode();
String summaryLookupCode = CorrespondenceConstant.CLAIM_DECLINE_PH2.equals(letterCode)
        ? CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2   // 通用版：保持现状，查 "CLAIM_DECLINE_PH2_LETTER"
        : letterCode;                                       // CFM/TOne/VHIS：查各自的 letterCode
CcmLetterTableFieldDO ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(summaryLookupCode);
```

其余逻辑（Description 分支、`buildHkDeclinePh2Letter` 内部赋值顺序）不变。

### 4.4 影响范围
- 仅影响 `HkClaimDeclinePh2LetterGeneralParameterBuilder` 一个类 + 新增 1 个 Liquibase changeSet。
- 不影响 `ClaimDeclineEmbrace2`、`ClaimDeclinePH1`、`ClaimDeclineMed` 等其他信件家族。
- 不影响通用版 `ClaimDeclinePH2` 的现有行为（继续用旧共享数据）。

## 5. 测试建议
- 针对 CFM/TOne/VHIS 三种 letterCode 各生成一封信，核对 `<<Summary>>`/`<<Summary_Chi>>` 天数分别正确。
- 回归通用版 `ClaimDeclinePH2` 信件，确认天数/文案未受影响（仍是原来的 45 天版本）。
- 关注 `ThCommonCorrespondenceSendDataV2Test.java:127` 等既有单测是否需要同步补充断言。

## 6. 其它说明

### 6.1 命名细节
Jira 描述写的是 "ClaimDeclinePH2Tone"，代码常量实际是 `ClaimDeclinePH2TOne`（大写 O）。建议确认新增数据的 `letter_code` 严格采用代码中的实际大小写（`ClaimDeclinePH2TOne`），避免因大小写不一致导致查不到数据。

### 6.2 历史先例
`LetterCodeConstant.java` 中可见同类 "基础信+CFM/TOne/VHIS 变体" 命名模式还出现在 `CLAIM_DECLINE_MED_*`、`CLAIM_DECLINE_PH1_*` 系列中，目前这两个系列未发现相同的"共用一行"问题（未逐一复核，若后续有类似需求可参考本方案）。

## 7. 待确认项

1. 中文文案的标点/断句（"。因此根據保單條款，您未能獲得賠償的資格。"）需按 Jira 原文逐字核对，避免誊抄错漏（已在本文档 2.2 节完整摘录，开发时建议直接复制该段文字）。
