# HKCT-295 技术方案：Enhance Claims Decline Letter `<<Summary>>` & `<<Summary_Chi>>` field days

- 项目：venus-claim
- 关联 ticket：HKCT-296（[TEST][AUT] 同名测试任务）
- Fix Version：V3.3.193_HK_20270113
- 状态：Requirement Review
- 撰写日期：2026-12-09
- 修订：2026-12-09 评审后修订（§4.2 Liquibase 规范补齐、§4.3 改为白名单 + 双层兜底、§4.4 影响范围修正、§5 测试建议修正、§6.1 大小写结论修正、新增 §4.5 回滚与数据 patch 说明）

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
| `ClaimDeclinePH2TOne`（Jira 原文写作 `ClaimDeclinePH2Tone`，见 6.1） | 45 → **60** days | 四十五 → **六十**天 |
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
`venus-claim-api` 中的 `CorrespondenceConstant`
```java
public static final String CLAIM_DECLINE_PH2_CFM  = "ClaimDeclinePH2CFM";
public static final String CLAIM_DECLINE_PH2_TONE = "ClaimDeclinePH2TOne";
public static final String CLAIM_DECLINE_PH2_VHIS = "ClaimDeclinePH2VHIS";
public static final String CLAIM_DECLINE_PH2      = "ClaimDeclinePH2";       // 通用版，不在本次范围
public static final String CLAIM_DECLINE_EMBRACE2 = "ClaimDeclineEmbrace2";  // 同样注册在本 builder 的 getBeanKeys()，共用同一行 Summary 数据；本次不改但必须保证不被破坏
```
同一套常量在 `LetterCodeConstant` 中重复定义了一份（历史遗留，非本次需求关注点）。

### 2.2 生成逻辑
`HkClaimDeclinePh2LetterGeneralParameterBuilder`

- `getBeanKeys()` 把 CFM/TOne/VHIS/通用PH2/Embrace2 共 5 个 letterCode 全部注册为同一个 builder 的 Spring bean key（`KeyHelper.assemble` 会 `toUpperCase()`，仅用于 Spring 路由，与 DB `letter_code` 取值无关）。
- `build()` 方法固定查询共享 Summary 和 Description：
  ```java
  CcmLetterTableFieldDO ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2); // 固定查 "CLAIM_DECLINE_PH2_LETTER"
  CcmLetterTableFieldDO descriptionData = ccmDenyReasonDAO.getSummaryByLetterCode(CorrespondenceConstant.CLAIM_DECLINE_PH2);              // 固定查 "ClaimDeclinePH2"
  ```
- `buildHkDeclinePh2Letter()` 无条件赋值 Summary：
  ```java
  hkDeclinePh2LetterFieldDt.setSummary( ccmLetterTableFieldDO.getName());       // 无条件执行，4个变体共用同一行
  hkDeclinePh2LetterFieldDt.setSummaryChi( ccmLetterTableFieldDO.getChiName());
  if (CorrespondenceConstant.CLAIM_DECLINE_PH2.equals(letterCode)) {            // 只有通用版才会赋值
      hkDeclinePh2LetterFieldDt.setDescription(...);
      hkDeclinePh2LetterFieldDt.setDescriptionChi(...);
  }
  ```

**结论：`<<Summary>>`/`<<Summary_Chi>>` 当前与具体 letterCode（CFM/TOne/VHIS/通用版）无关，4 个变体读的是同一行数据，内容完全一致。**

### 2.3 数据库现状（`venus_claim`.`ccm_letter_table_field`）

| id | letter_code | payment_type | name（节选） |
| --- | --- | --- | --- |
| cd9fbf58-... | `CLAIM_DECLINE_PH2_LETTER` | '' | "...was over **45 days** after the date of discharge..." |
| dabda4cc-... | `ClaimDeclinePH2` | '' | "this makes you exempt from eligibility..."（无天数，供 Description 用） |

- 全库仅这 2 行与 PH2 Decline 相关，**没有任何按 CFM/TOne/VHIS 拆分的历史数据或软删记录**。
- `getSummaryByLetterCode` 对应 SQL：`WHERE letter_code = #{letterCode} AND is_deleted = 0`，按 letterCode 返回单条记录（MyBatis `selectOne` 语义，一个 letter_code 对应多行会抛 `TooManyResultsException`），**现状每个 key 确实只有 1 行**。
- `letter_code` 列排序规则为大小写不敏感，详见 §6.1。

### 2.4 类似先例
历史上的 `ClaimSettle_Online` 场景曾通过 `payment_type` 区分不同子类型（由 `getListByPaymentType` 读取）；但 **`getSummaryByLetterCode` 并未按 `payment_type` 过滤**，因此本场景**不能**沿用 `payment_type` 拆分维度，拆分维度必须是 `letter_code` 本身。

## 3. 问题/冲突点

1. **🔴 阻塞**：现状 Summary/SummaryChi 由 CFM/TOne/VHIS/通用版 4 个 letterCode 共用同一行数据（`letter_code='CLAIM_DECLINE_PH2_LETTER'`），无法做到"CFM/TOne 一个天数、VHIS 另一个天数"。必须改代码才能让三者独立配置，不能只靠改一行 DB 数据实现。
2. **🟡 需规避**：若打算让通用版 `ClaimDeclinePH2` 也单独拆一行 Summary 数据，**不能直接复用 `letter_code='ClaimDeclinePH2'` 这个 key**——该 key 目前已被 Description 查询占用，内容是无天数的结尾短句。复用会导致通用版 Description 逻辑冲突/数据语义混淆。
3. **🔴 阻塞（评审新增）**：`ClaimDeclineEmbrace2` 同样注册在 `getBeanKeys()`，会走同一个 `build()`；但数据库里没有 `letter_code='ClaimDeclineEmbrace2'` 这一行。因此取数逻辑**必须做白名单 + null 兜底**，不能用“非通用版就按 letterCode 查”的二分写法，否则 Embrace2 会取到 `null` 并在赋值 Summary 时触发 **NPE**，整封信生成失败。详见 §4.3。
4. **🟠 需补齐（评审新增）**：`ccm_letter_table_field` 的 NOT NULL 列包含 `id` / `letter_code` / `payment_type` / `creator` / `modifier` / `trans_id` / `is_deleted`，Liquibase insert 必须全部提供；且该表含 `trans_id`，必须设计幂等机制。详见 §4.2。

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

完整文案见第 1 节表格（英文 / 中文 CFM&TOne / 中文 VHIS 三段）。

**为什么不沿用 `payment_type` 拆分维度**：`getSummaryByLetterCode` 的 SQL**只按 `letter_code` + `is_deleted` 过滤，不过滤 `payment_type`**，因此本方案**不能**复用历史上的 `payment_type` 拆分方式，必须按 `letter_code` 本身拆分。

#### 4.2.1 必须提供的列（NOT NULL 约束，已 describe 核实）

`ccm_letter_table_field` 的 NOT NULL 列：`id`、`letter_code`、`payment_type`、`creator`、`modifier`、`trans_id`、`is_deleted`（另有 `gmt_create` / `gmt_modified` NOT NULL 但有 `DEFAULT CURRENT_TIMESTAMP`，仍建议显式给静态值）。
可空列：`claim_type`、`seq`、`name`、`chi_name`。

参照现有 PH2 两行的取值惯例，新行应保持一致：

| 列 | 取值 | 说明 |
| --- | --- | --- |
| `id` | 真实随机 UUID（见下） | 禁止 `UUID()`、禁止伪 UUID |
| `letter_code` | `ClaimDeclinePH2CFM` / `ClaimDeclinePH2TOne` / `ClaimDeclinePH2VHIS` | 严格用代码常量大小写 |
| `payment_type` | `''`（空串） | **NOT NULL，必须给值**，与现有 PH2 行一致 |
| `claim_type` | 省略（NULL） | 可空，按项目惯例省略 `<column>` |
| `seq` | 省略（NULL） | 可空 |
| `name` / `chi_name` | 见 §1 完整文案 | 业务文案 |
| `creator` / `modifier` | `HKCT-295` | 参照 HKCT-180 / HKCT-286 写法 |
| `gmt_create` / `gmt_modified` | 静态时间（如 `2026-12-09 00:00:00`） | 禁止 `NOW()` |
| `is_deleted` | `0` | |
| `trans_id` | 与 changeSet id 完全一致 | 见 §4.2.2 幂等要求 |

预生成的真实 UUID：

| letter_code | id |
| --- | --- |
| `ClaimDeclinePH2CFM` | `b38e0b76-a65b-4302-b9a7-c0f84b67398c` |
| `ClaimDeclinePH2TOne` | `d03c5c24-28b3-4003-86d0-2e9b426661fb` |
| `ClaimDeclinePH2VHIS` | `14183d31-fac7-4c5b-bcca-6d92fba654e5` |

#### 4.2.2 Liquibase 规范要求

| 项 | 要求 |
| --- | --- |
| 文件路径 | 放入项目 Liquibase changelog 的标准加载目录，并纳入主 changelog 配置 |
| changeSet id | `ZZZ{YYYYMMDD}{HHMMSS}` 格式，取 changeset 实际创建时间，如 `ZZZ20261209172000`；禁止用 JIRA 号/描述性字符串 |
| author | `HKCT-295`（不再用花名/拼音） |
| context | `hk`（DML 数据变更需要按区域区分） |
| trans_id 幂等 | `changeSet id` == `sqlCheck` 中 `trans_id > '{value}'` 的 value == INSERT 的 `trans_id` 值，三处必须完全一致 |
| preConditions | 涉及 trans_id 幂等判断**必须 `onFail="HALT"`**，禁止 `MARK_RAN` / `CONTINUE` |
| 静态值 | 禁止 `UUID()` / `NOW()` 等 SQL 函数；id 必须是预生成的真实 UUID |
| 单行约束 | 因 `getSummaryByLetterCode` 是 `selectOne` 语义，**每个新 `letter_code` 只能有 1 行**，否则运行期 `TooManyResultsException`。建议在 `preConditions` 里加断言（见下） |

参考骨架：

```xml
<changeSet id="ZZZ20261209172000" author="HKCT-295" context="hk">
  <preConditions onFail="HALT">
    <!-- trans_id 幂等：若已存在更新版本写入的行，则 HALT，不覆盖 -->
    <sqlCheck expectedResult="0">
      select count(*) from ccm_letter_table_field
      where letter_code in ('ClaimDeclinePH2CFM','ClaimDeclinePH2TOne','ClaimDeclinePH2VHIS')
        and trans_id &gt; 'ZZZ20261209172000'
    </sqlCheck>
    <!-- 单行约束：每个 letter_code 只能有 1 行有效数据 -->
    <sqlCheck expectedResult="0">
      select count(*) from (
        select letter_code from ccm_letter_table_field
        where letter_code in ('ClaimDeclinePH2CFM','ClaimDeclinePH2TOne','ClaimDeclinePH2VHIS')
          and is_deleted = 0
        group by letter_code having count(*) &gt; 1
      ) t
    </sqlCheck>
  </preConditions>
  <insert tableName="ccm_letter_table_field">
    <column name="id" value="b38e0b76-a65b-4302-b9a7-c0f84b67398c"/>
    <column name="name" value="From the information given, your follow-up consultation(s) was over 60 days after the date of discharge from the hospital. This makes you exempt from eligibility for claim payout unfortunately."/>
    <column name="chi_name" value="根據所獲得的資料，您的門診治療已超出出院後的六十天。因此根據保單條款，您未能獲得賠償的資格。"/>
    <column name="letter_code" value="ClaimDeclinePH2CFM"/>
    <column name="payment_type" value=""/>
    <column name="creator" value="HKCT-295"/>
    <column name="gmt_create" valueDate="2026-12-09 00:00:00"/>
    <column name="modifier" value="HKCT-295"/>
    <column name="gmt_modified" valueDate="2026-12-09 00:00:00"/>
    <column name="is_deleted" valueNumeric="0"/>
    <column name="trans_id" value="ZZZ20261209172000"/>
  </insert>
  <!-- TOne / VHIS 同上，id / letter_code / name / chi_name 换成对应值 -->
</changeSet>
```

> 说明：源数据中为 NULL 的可空列（`claim_type`、`seq`）在 `<insert>` 中**直接省略**，不要写 `value="NULL"` 或 `<null/>`。

### 4.3 代码改动

`HkClaimDeclinePh2LetterGeneralParameterBuilder.build()` 改为**白名单 + null 兜底**：只有 CFM/TOne/VHIS 三个 letterCode 查自己的行，其余（通用版 `ClaimDeclinePH2`、`ClaimDeclineEmbrace2`、未来新增变体、数据缺失）一律 fallback 到原共享 key `CLAIM_DECLINE_PH2_LETTER`。

> ⚠️ **不能用“非通用版就按 letterCode 查”的二分写法**：`ClaimDeclineEmbrace2` 也注册在 `getBeanKeys()` 并走同一 `build()`，但 DB 里没有它的行，二分写法会让它取到 `null` → 赋值 Summary 时触发 **NPE**。

```java
private static final Set<String> SUMMARY_BY_LETTER_CODE = ImmutableSet.of(
        CorrespondenceConstant.CLAIM_DECLINE_PH2_CFM,
        CorrespondenceConstant.CLAIM_DECLINE_PH2_TONE,
        CorrespondenceConstant.CLAIM_DECLINE_PH2_VHIS);

String letterCode = correspondenceInitialBO.getReasonDetailVO().getLetterCode();

CcmLetterTableFieldDO ccmLetterTableFieldDO = null;
if (SUMMARY_BY_LETTER_CODE.contains(letterCode)) {
    ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(letterCode);
}
if (ccmLetterTableFieldDO == null) {
    // 通用版 / Embrace2 / 未来新增变体 / 数据缺失：兜底到原共享行，行为与改动前一致
    ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2);
}
if (ccmLetterTableFieldDO == null) {
    throw new ServiceException("HkClaimDeclinePh2LetterGeneralParameterBuilder: missing fallback Summary data [letterCode=" + letterCode + "]");
}
```

`descriptionData`（查 `CLAIM_DECLINE_PH2`）与 `buildHkDeclinePh2Letter()` 内部赋值顺序**均不变**。

### 4.4 影响范围

- 仅影响 `HkClaimDeclinePh2LetterGeneralParameterBuilder` 一个类 + 新增 1 个 Liquibase changeSet（3 条 insert）。
- `ClaimDeclineEmbrace2`：因白名单 + null 兜底，**继续读共享行 `CLAIM_DECLINE_PH2_LETTER`（45 天），行为不变**。
- 通用版 `ClaimDeclinePH2`：**继续读共享行，行为不变**（AC4）。
- 不影响 `ClaimDeclinePH1`、`ClaimDeclineMed`、`ClaimDeclineEdmExcl` 等其他信件家族（它们各自用独立的 `HK_CCM_CLAIM_DECLINE_PH1` / `HK_CCM_CLAIM_DECLINE_MED` / `LETTER_CODE_CLAIM_DECLINE_EDM_EXCL` key）。
- 不影响 `getListByClaimType` / `getListByPaymentType` 两个查询：它们分别以 `claim_type` / `payment_type` + `letter_code` 为条件，现有调用方用的是 `ClaimDecline`、`ClaimSettle_Online`、`ClaimSettle_eServiceSG1`，与本次新增的 3 个 letterCode 无交集。

### 4.5 回滚与历史数据 patch

- **历史数据 patch：不需要**。本次是纯 `insert`（新增 3 行），不涉及 `addColumn` / `createTable`；现有 2 行 PH2 数据完全不动。
- **回滚方案**：
  - 代码：回退 `HkClaimDeclinePh2LetterGeneralParameterBuilder` 的取数改动即可，行为回到"4 变体共用一行"。
  - 数据：`delete from ccm_letter_table_field where letter_code in ('ClaimDeclinePH2CFM','ClaimDeclinePH2TOne','ClaimDeclinePH2VHIS')`（新增行，无历史数据依赖，可安全删除）。
- **发布顺序**：Liquibase 先执行（新增 3 行）→ 再发布代码。若代码先上而数据未到位，白名单查不到会走兜底（仍是 45 天），**不会报错**，只是天数未生效，属安全降级。

## 5. 测试建议

> 说明：建议为本 builder 新增针对性单元测试，覆盖三种业务变体及共享行 fallback。

**新增单测（推荐，覆盖全部 5 个 letterCode + 两层兜底分支）**：

| 用例 | letterCode | 期望 |
| --- | --- | --- |
| 1 | `ClaimDeclinePH2CFM` | Summary = 60 days / SummaryChi = 六十天 |
| 2 | `ClaimDeclinePH2TOne` | Summary = 60 days / SummaryChi = 六十天 |
| 3 | `ClaimDeclinePH2VHIS` | Summary = 90 days / SummaryChi = 90天 |
| 4 | `ClaimDeclinePH2`（通用版） | 走兜底，仍是 45 days / 四十五天（AC4 回归） |
| 5 | `ClaimDeclineEmbrace2` | 走兜底，仍是 45 days / 四十五天（**防 NPE 回归，重点**） |
| 6 | 白名单 letterCode 但 DB 查不到（mock 返回 null） | 走兜底，不抛 NPE |
| 7 | 白名单及共享行都查不到（mock 均返回 null） | 抛出明确 `ServiceException`，不进入隐式 NPE |

**集成/手工验证**：
- 针对 CFM/TOne/VHIS 三种 letterCode 各生成一封信，核对 `<<Summary>>`/`<<Summary_Chi>>` 天数分别正确（AC1/AC2/AC3）。
- 回归通用版 `ClaimDeclinePH2` 与 `ClaimDeclineEmbrace2` 信件，确认天数/文案未受影响（仍是 45 天版本）（AC4）。
- 回归 `ClaimDeclinePH1` / `ClaimDeclineMed` / `ClaimDeclineEdmExcl` 三类信件，确认未受影响。
- 验证 Liquibase changeset 在 hk 环境可重复执行（第二次执行应被 `preConditions onFail="HALT"` 拦住）。

## 6. 其它说明

### 6.1 命名细节（评审已修正结论）
Jira 描述写的是 "ClaimDeclinePH2Tone"，代码常量实际是 `ClaimDeclinePH2TOne`（大写 O）。

- **结论修正**：`ccm_letter_table_field.letter_code` 的排序规则是大小写不敏感。因此 `ClaimDeclinePH2Tone` 与 `ClaimDeclinePH2TOne` 在 SQL 层**能互相匹配**，**不会**因大小写不一致而查不到数据。
- **真实风险**：不是「查不到」，而是「**静默匹配到错误行**」——配置写错大小写不会被发现，排查困难。
- **建议**：新增数据的 `letter_code` 仍统一采用代码常量的原始大小写（`ClaimDeclinePH2TOne`），并用回归测试与数据核对防止静默匹配到错误行；不使用普通 `WHERE letter_code = ...` 的大小写精确断言，因为该列的 collation 本身是大小写不敏感。
- 注意：`KeyHelper.assemble()` 会把 key `toUpperCase()`，但那是 Spring bean key 的路由，与 DB `letter_code` 取值无关；`build()` 里用的是 `correspondenceInitialBO.getReasonDetailVO().getLetterCode()` 原始值（与现有 `CorrespondenceConstant.CLAIM_DECLINE_PH2.equals(...)` 比较一致），因此 DB 侧必须用原始大小写。

### 6.2 历史先例
`LetterCodeConstant.java` 中可见同类 "基础信+CFM/TOne/VHIS 变体" 命名模式还出现在 `CLAIM_DECLINE_MED_*`、`CLAIM_DECLINE_PH1_*` 系列中。

`HkClaimDeclinePh1LetterGeneralParameterBuilder` 同样存在“5 个 letterCode 共用一行 Summary”的写法。因此 PH1 系列若后续有类似“按变体区分文案”的需求，可直接套用本方案（白名单 + null 兜底）。本次不在范围内，不做改动。

另注：若取数对象为 null，PH2 builder 的 Summary赋值应增加判空或明确异常处理，避免隐式 NPE。

## 7. 待确认项

1. 中文文案的标点/断句（"。因此根據保單條款，您未能獲得賠償的資格。"）需按 Jira 原文逐字核对，避免誊抄错漏（已在本文档 §1 完整摘录，开发时建议直接复制该段文字）。
2. **技术确认**：changeSet id 的实际时间戳需在真正创建 changelog 文件时重新生成（本文档中的 `ZZZ20261209172000` 仅为示例），且 `trans_id` 三处必须同步替换。
