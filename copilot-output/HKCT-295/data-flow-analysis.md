# HKCT-295 数据流分析：三种拒赔信为什么可以只改两条数据

> 阅读对象：刚接触理赔业务或 Java 后端的开发者。本文基于同目录的 [analysis.md](./analysis.md) 和当前仓库代码整理；**现状**与**拟议方案**分开说明。本文仅作分析，不表示代码、数据库或线上系统已变更。

## 1. 先看结论

需求是修改三种信件变体里拒赔原因的中英文天数：CFM、TOne 从 45 天调整为 60 天，VHIS 从 45 天调整为 90 天。

**三种信件变体不等于数据库中有三条各自独立的文案。** 当前代码的这三种变体都会进入同一个 Builder，Builder 又用同一个固定的配置键 `CLAIM_DECLINE_PH2_LETTER` 查同一类文案。按原设计的数据库快照，目前该键下有一条默认文案。

用户补充的 **AC4 是硬性验收条件**：触发本次范围外的其他 Claims Decline Letter 时，原有 `Summary`、`Summary_Chi` 的天数及信件内容不受影响。不能把范围外信件是否跟着变更当成待业务决定的问题。

原 [analysis.md](./analysis.md) 的「更新默认行到 60 天 + 新增 VHIS 90 天行」会影响共享默认文案的非目标信件，**不满足 AC4，不能原样实施**。符合 AC4 的候选方案是保留现有默认行不变，再新增两行：

1. `INSERT` 60 天中英文文案，供 CFM 和 TOne 共用。
2. `INSERT` 90 天中英文文案，供 VHIS 使用。

这里仍是**两次数据库数据变更操作**，但结果有三条配置行，而不是两条：原默认行、60 天行、90 天行。代码必须精确分流、处理旧查询多行冲突并验证发布兼容性；CFM 和 TOne 的完整中英文文案也必须可以共用。

这个 Builder 实际注册了**五种**信件，而不是三种。除目标的三种外，还包括 `ClaimDeclinePH2` 和 `ClaimDeclineEmbrace2`，二者的原有内容必须保留；AC4 同样覆盖其他非目标 Claims Decline Letter，不能只回归这两种。各环境的原有天数应以变更前实际数据和产出为准，不应一概假设都是 45 天。

## 2. 业务与技术词汇对照

| 名词 | 可以怎样理解 |
| --- | --- |
| Claim / 理赔 | 客户因医疗等事件申请保险赔偿。 |
| Decline Letter / 拒赔信 | 理赔被拒后发送给客户的说明信。这里讨论的内容是「出院后门诊超过指定天数」的说明文案。 |
| PH2 | 本故事涉及的一类拒赔信代码；不要仅凭代码推断 PH2、CFM、TOne、VHIS 的完整业务定义。 |
| 信件变体 `reasonDetailVO.letterCode` | 用来区分具体信件，如 `ClaimDeclinePH2VHIS`，类似前端传入的页面类型。 |
| `correspondenceCode` | 通讯场景代码。这个 Builder 注册时用 `CLAIM_DECLINE_PH2_LETTER`，用于与信件类型、变体组合路由。 |
| 数据库字段 `letter_code` | 本表中用于查找文案的配置键。这里的 `CLAIM_DECLINE_PH2_LETTER` **不等于**三种具体信件变体的名称。 |
| Builder | 根据请求、案件和配置，组装给下游使用的信件参数，类似把接口数据转换成页面 ViewModel 的模块。 |
| DAO / MyBatis | Java 的数据库访问接口及 SQL 映射层。DAO 方法传入条件，Mapper XML 定义实际查询。 |
| `Summary` / `Summary_Chi` | 下游信件字段的英文／中文名称，对应文案行的 `name` / `chi_name`。 |
| `payment_type` | 表里的一个分类字段。拟议方案借用它区分原默认、60 天和 90 天文案；此处不表示真实支付方式发生了改变。 |
| Liquibase changeset | 项目管理数据库结构和数据变更的版本化文件；不等于 Builder 每次生成信件时运行的查询。 |

代码中的确切大小写是 `ClaimDeclinePH2TOne`，不是 `ClaimDeclinePH2Tone`。路由键会被转换成大写，但业务代码和数据库条件仍应使用实际常量，不应自行猜测大小写。

## 3. 数据流全景：现有行为

以下是**当前代码可证实**的 Builder 取数和组装路径；生产环境究竟从哪个上游入口触发，还需要结合调用方或日志确认。

```text
请求／上游构造的 CorrespondenceInitialBO
  ├─ correspondenceType        = letter
  ├─ correspondenceCode        = CLAIM_DECLINE_PH2_LETTER
  ├─ reasonDetailVO.letterCode = 具体信件变体，例如 ClaimDeclinePH2VHIS
  └─ businessData              = 理赔案件资料等
              │
              ▼
GeneralParameterBuilderProxy 根据 type + code + letterCode 查找 Builder
              │
              ▼
HkClaimDeclinePh2LetterGeneralParameterBuilder.build(...)
              │
              ├─ 固定查 letter_code = 'CLAIM_DECLINE_PH2_LETTER'
              │    └─ 读一行：name（英文）、chi_name（中文）
              ├─ 另外查 letter_code = 'ClaimDeclinePH2'
              │    └─ 仅在 ClaimDeclinePH2 变体中用于 Description 等字段
              ├─ 合并案件、保单及其他基础字段
              ▼
Summary = name；Summary_Chi = chi_name
              │
              ▼
FieldName / FieldValue 列表 → 参数 Map → 发送数据
              │
              ▼
下游信件处理／模板渲染（本仓库上述代码不能证明其具体实现）
```

图中固定配置键与具体变体名称是**两层不同的标识**。前者像「文案资源组」，后者像「选择哪个页面／信件」。目前二者虽然都出现在路由里，但查询文案时没有根据具体变体再细分。

### 3.1 入口：不要把 V2 直接等同于此 Builder

- [`CorrespondenceRpcController`](/Users/226838/Documents/company/venus-claim/venus-claim-web/src/main/java/com/fwd/venus/claim/remote/CorrespondenceRpcController.java:52) 的 `/getCorrespondenceSendData` 调用 `CorrespondenceSendDataService`；该服务调用 `GeneralParameterBuilderProxy`。
- 同一 Controller 的 `/getCorrespondenceSendDataSimplify` 调用 `CorrespondenceSendDataSimplifyService`；该服务同样调用 `GeneralParameterBuilderProxy`，并将结果设置到 `CorrespondenceSendBO.parameterData`。
- `/getCorrespondenceSendDataV2` **实际调用** `CorrespondenceSendDataV3Service`，其代码走 `CorrespondenceAssistantBean` 和 `ThCommonCorrespondenceSendDataV2`，不是上面已直接证实的 `GeneralParameterBuilderProxy` 路径。

因此，原 [analysis.md](./analysis.md) 中「PH2 走 V2 链路」不能仅凭当前列出的代码认定；需要追踪实际调用方或在测试环境用日志／调用链证实。旧版服务标有 `@Deprecated`，这也不能单独说明它已经不被调用。

证据：[`CorrespondenceSendDataService`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/CorrespondenceSendDataService.java:43)、[`CorrespondenceSendDataSimplifyService`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/CorrespondenceSendDataSimplifyService.java:31)、[`CorrespondenceSendDataV3Service`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/CorrespondenceSendDataV3Service.java:35)。

### 3.2 `getBeanKeys()`：先选择谁负责组装，不是执行 SQL

[`getBeanKeys()`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilder.java:46) 返回五个由 `KeyHelper.assemble(type, correspondenceCode, letterCode)` 组合的键，均对应同一个 Builder：

| 信件变体（Java 常量值） | 本故事目标 / AC4 | 修正方案应选的配置 |
| --- | --- | --- |
| `ClaimDeclinePH2CFM` | 60 天 | 新增 60 天行 |
| `ClaimDeclinePH2TOne` | 60 天 | 同一新增 60 天行 |
| `ClaimDeclinePH2VHIS` | 90 天 | 新增 90 天行 |
| `ClaimDeclinePH2` | AC4：内容不变 | 保留原默认行；Description 的既有行为也不变 |
| `ClaimDeclineEmbrace2` | AC4：内容不变 | 保留原默认行 |

例如 CFM 组合后，键形如 `LETTER_CLAIM_DECLINE_PH2_LETTER_CLAIMDECLINEPH2CFM`；[`KeyHelper`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/helper/KeyHelper.java:10) 使用下划线连接后转大写。可以类比前端的「路由 key → 组件」，只是这里映射到 Java Builder。

[`GeneralParameterBuilderProxy`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/proxy/GeneralParameterBuilderProxy.java:20) 使用输入对象的 type、code、relationType 和 `reasonDetailVO` 查找实现。注意 [`AbstractCorrespondenceProxy`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/proxy/AbstractCorrespondenceProxy.java:22) **先尝试 `type + correspondenceCode`，再尝试带具体 letterCode 的键**，之后还有其他回退层级；不能简单理解为只按 letterCode 路由。上表说明该 Builder 注册的键；实际请求命中仍取决于输入和其他注册项。

### 3.3 Builder：本次 Summary 从哪里来

[`build()`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilder.java:57) 读取案件数据后，做了两次概念上不同的查询：

```java
// Summary 的文案配置键；对五种注册变体都使用相同常量
getSummaryByLetterCode(CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2);

// 另一个配置键，用于 ClaimDeclinePH2 变体的 Description 文案
getSummaryByLetterCode(CorrespondenceConstant.CLAIM_DECLINE_PH2);
```

在 [`buildHkDeclinePh2Letter()`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/correspondence/builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilder.java:135) 中：

- 第一条查询得到的 `name` → `summary`；`chiName` → `summaryChi`。这一步对五种变体共用。
- 只有当实际变体是 `ClaimDeclinePH2` 时，第二条查询才用于 `description` / `descriptionChi`，并把 `day` 设为空字符串。
- 住院日期、案件编号等还会从案件、保单和其他辅助逻辑获取；它们不是本需求中 45/60/90 文案的来源。

**不要把这两次运行时查询误认为设计中的「两条 SQL 数据变更」。** 后者在修正方案中是一次性迁移的两次 INSERT；而这里的第二次查询针对的是另一个 `letter_code = 'ClaimDeclinePH2'`，不能拿它替代 VHIS 专用配置。

本 Builder 将配置中的文案直接写入 Summary，没有在此处根据日期计算「是否超期」或把数字动态计算出来。调整文案本身**不能证明**理赔判定规则同步变化；上游实际拒赔规则是否需要修改，须另行确认。

### 3.4 DAO：为什么新增一行后旧查询会出问题

[`CcmLetterTableFieldDAO`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/java/com/fwd/venus/claim/CcmLetterTableFieldDAO.java:21) 和 [`CcmLetterTableFieldMapper.xml`](/Users/226838/Documents/company/venus-claim/venus-claim-core/src/main/resources/mybatis/mapper/claim/CcmLetterTableFieldMapper.xml:31) 中的两个方法：

| 方法 | 查询条件 | 返回形态 | 对本方案的意义 |
| --- | --- | --- | --- |
| `getSummaryByLetterCode(letterCode)` | `letter_code` + `is_deleted = 0` | 单个对象 | 现状能查默认行，但不区分 `payment_type`；新增 60 天及 VHIS 行后匹配多条，与单对象返回契约冲突，可能触发 MyBatis 多结果异常，不能假设一定随机取一条。 |
| `getListByPaymentType(paymentType, letterCode)` | `payment_type` + `letter_code` + `is_deleted = 0` | 列表 | 可精确区分 `''` 和 `VHIS`；但必须检查恰好一条，空列表和重复行都需明确报错，不应直接 `get(0)` 掩盖错误。 |

`payment_type = ''` **不等于** `payment_type IS NULL`；需要先确认目标环境实际值，再决定精确条件及迁移方式，不能假定二者通用。

原设计代码片段在 VHIS 缺失时回退 `getSummaryByLetterCode`：新增行后它依然可能匹配多条；即使退回原默认行，也会把应该是 90 天的 VHIS 错发为旧天数。因此这段片段是**需要修正的示意，而非可直接上线的实现**。对缺失／重复配置建议明确报错并记录必要上下文，由团队确认处理策略，不要静默产生错误文案。全局修改 `getSummaryByLetterCode` 还可能影响 PH1 等其他调用方；优先考虑针对本 Builder 的精确查询，避免无关行为变化。

### 3.5 从 Java 字段到信件字段

[`HkDeclinePh2LetterFieldDt`](/Users/226838/Documents/company/venus-claim/venus-claim-api/src/main/java/com/fwd/venus/claim/model/correspondence/hk/HkDeclinePh2LetterFieldDt.java:23) 用 `@JSONField` 将 Java 字段指定为下游名称：

| 表列 | Java 属性 | 序列化后的字段名 |
| --- | --- | --- |
| `name` | `summary` | `Summary` |
| `chi_name` | `summaryChi` | `Summary_Chi` |

Builder 将字段对象序列化为 Map，再通过 `generateBaseLetterFieldMap` 转成 `CCMLetterField` 列表，放入 `dsLetterField.dsLetterFieldDt`；最终把整个参数对象转成 Map 返回。示意如下，省略其他字段，键的展示受实际序列化实现影响：

```json
{
  "dsLetterField": {
    "dsLetterFieldDt": [
      { "FieldName": "Summary", "FieldValue": "英文拒赔原因文案，包含 60 或 90 days" },
      { "FieldName": "Summary_Chi", "FieldValue": "中文拒赔原因文案，包含六十天或九十天" }
    ]
  }
}
```

字段名和对应关系可从代码证实；完整 RPC 响应及实际模板替换、发送效果需通过真实调用或下游系统验证。`<<Summary>>` 是需求中描述的模板占位符，不应推断本仓库负责渲染或发送的全部流程。

## 4. 三种信件，为什么原方案只需两条数据变更？

### 4.1 变更前：多个消费者，共用同一行

基于原设计记录的数据库快照，逻辑关系是：

```text
CFM ───┐
TOne ──┼──→ 配置键 CLAIM_DECLINE_PH2_LETTER + 默认 payment_type
VHIS ──┤     → name 含 45 days；chi_name 含 四十五天
PH2 ───┤
Embrace2 ┘
```

当前仓库的 [历史 changelog](/Users/226838/Documents/company/venus-claim/db/src/main/resources/db/historicalchangelog/20250529/20221212-01-insertData-ccm_letter_table_field-daniel.xml:54) 也能证明历史上曾插入一条 45 天默认文案，以及另一条 `ClaimDeclinePH2` Description 文案。**历史脚本不等于当前环境数据**；原设计声称的 hk-presit 查询是历史记录，本文没有重新连接或查询数据库，SIT/PROD 当前状态、行数和内容都应在实施前重新核对。

### 4.2 按 AC4 修正后：保留原行，新增两个文案组

| 文案组 | `letter_code`（配置键） | `payment_type`（示意） | 英文 `name` | 中文 `chi_name` | 拟用消费者 |
| --- | --- | --- | --- | --- | --- |
| 默认行（不修改） | `CLAIM_DECLINE_PH2_LETTER` | `''` | 现有完整文案，原快照为 45 days | 现有完整文案，原快照为四十五天 | 同 Builder 的范围外变体 |
| 60 天行（INSERT 新行） | `CLAIM_DECLINE_PH2_LETTER` | `PH2_60` | 完整文案中的 60 days | 完整文案中的六十天 | CFM、TOne |
| 90 天行（INSERT 新行） | `CLAIM_DECLINE_PH2_LETTER` | `VHIS` | 完整文案中的 90 days | 完整文案中的九十天 | VHIS |

`PH2_60` 和 `VHIS` 是拟议分类值，不是现有配置事实；正式使用前应确认字段长度、命名约定、唯一性及其他调用方。

```text
CFM  ──┐
       ├──→ 新增 60 天行        ← 第 1 条：INSERT
TOne ──┘

VHIS ─────→ 新增 90 天行        ← 第 2 条：INSERT

PH2 / Embrace2 ──→ 原默认行     ← 不修改，保留原文与原天数
```

这里 CFM 和 TOne 需求的**完整中英文文案也必须相同**，才能安全共享，不仅是数字相同。一个数据库行本来就同时有 `name` 和 `chi_name` 两列，因此英文和中文可由同一次 INSERT 一起处理，并不需要「每种语言再多一条 SQL」。

下面仅示意操作的意图，省略完整文案、审计字段及防重复保护，**不是可直接执行的脚本**：

```text
INSERT INTO ccm_letter_table_field
  新增 letter_code = 'CLAIM_DECLINE_PH2_LETTER'、payment_type = 'PH2_60' 的一行
  其 name、chi_name 分别是已确认的 60 天完整文案。

INSERT INTO ccm_letter_table_field
  新增同一 letter_code、payment_type = 'VHIS' 的一行
  其 name、chi_name 分别是已确认的 90 天完整文案。
```

实际 changeset 应遵循项目 Liquibase 格式、HK context、审计字段和回滚／部署约定，并在实施前核实原默认活跃行**恰好一条**、两个拟新增分类的活跃行**均不存在**。已有项目先例用同一 `letter_code` 搭配不同 `payment_type` 查不同文案，见 [HKCT-180 changeset](/Users/226838/Documents/company/venus-claim/db/src/main/resources/db/changelog/20260922-02-insertData-ccm_letter_table_field-HKCT-180.xml:1)；但这只是数据分类先例，不代表 PH2 自动支持此分流。

### 4.3 两条变更成立的条件

| 情况 | 可行思路 | 对「两条」的影响 |
| --- | --- | --- |
| AC4：范围外信件保持原样 | 保留原默认行；新增 60 和 90 两行；代码将 CFM/TOne 指向 60，VHIS 指向 90，同 Builder 的其他变体指向默认 | 可以是两次 INSERT，但结果变为三行，路由与原方案不同。 |
| 更新原默认行为 60 天，且范围外信件仍使用它 | 原设计的 1 UPDATE + 1 INSERT | 范围外信件内容改变，**违反 AC4，不可采用**。 |
| 变体之间完整文案不同，或业务规定另有差异 | 按实际文案和业务归属设计独立配置及分流 | 具体行数和操作数须重新设计；不能仅按「三种信 = 三条 SQL」或「两种天数 = 一定两条 SQL」判断。 |

另外，变更语句数量、最终数据行数量、Liquibase changeset 数量和运行时 SELECT 次数都是不同概念。即使采用两次数据变更，也仍需要代码、测试及发布策略配合。

## 5. 建议的数据流：满足 AC4 的候选方案

保留原默认文案不变，使用精确匹配实现以下分流：

1. 上游传入实际变体 `reasonDetailVO.letterCode`，Proxy 按注册键找到 Builder。
2. Builder 判断具体变体：CFM 和 TOne 选择 `payment_type = 'PH2_60'`；VHIS 选择 `payment_type = 'VHIS'`；同 Builder 的范围外变体使用原默认行。
3. 通过 `letter_code + payment_type + is_deleted` 精确查询；检查结果**恰好一条**，否则明确失败并记录可排障信息。
4. 同一行的 `name` 和 `chi_name` 分别填入 `Summary`、`Summary_Chi`，随后和其他字段一起返回。
5. 下游以真实模板生成信件，人工或自动核对中英文以及正确收件对象。

示例：对于 VHIS，取数链应是 `ClaimDeclinePH2VHIS` → 映射为 `VHIS` → 查询 `(CLAIM_DECLINE_PH2_LETTER, VHIS)` → 90 天英文和中文。对于 CFM／TOne，二者映射到 `PH2_60`，拿同一条 60 天文案。`ClaimDeclinePH2` 与 Embrace2 仍读未改动的默认行；其他 Builder 及其信件须验证未受影响。不能用「除了 VHIS 的所有值默认 60 天」处理。

## 6. 上线、验收和排查

### 6.1 关键风险

1. **新增行与旧代码不兼容**：新增两行后，旧版 `getSummaryByLetterCode` 会匹配三行，单对象查询可能报错，连范围外信件也可能受影响。不能假设先执行数据库迁移、后部署代码就一定安全；混部、回滚、灰度、任务执行时机均需按实际发布机制设计兼容方案或停机／同步窗口。例如可研究先部署一个不依赖新行、始终精确读取旧默认行的兼容版本，待所有旧消费者退出后再加配置并受控启用分流；这只是发布思路，需核对全部消费者、开关和故障回滚，不能把它当作已验证流程。回退到旧版查询前，同样需要先恢复其单行查询前提。
2. **只改数据库不改代码不够**：旧查询既不按变体选择，也不能安全处理两条配置；只改代码而目标行不存在，同样无法正确产出 VHIS。
3. **影响范围不止三种**：`ClaimDeclinePH2` 与 Embrace2 必须保持原样并回归；其中 PH2 还有独立 Description 查询，不要误改为 Summary 配置。AC4 还包括其他非目标 Claims Decline Letter，需基于实际信件清单和共享依赖确定回归范围。
4. **环境和数据约束**：核实 `payment_type` 空串／NULL、软删除、重复行、id、审计字段、原文是否一致；新增数据需有重复执行和回滚策略，避免删除或覆盖不属于本次发布的数据。
5. **模板和业务判定边界**：本代码证明的是参数生成，不证明模板、翻译、最终发送及实际超期判定均已同步。90 天中文「九十天」及完整措辞也需业务确认。
6. **生产入口不明**：先确定真实入口及是否经过此 Builder；如果实际使用 V2 新链路，不能假定修改此 Builder 就会生效。

### 6.2 建议验证矩阵

| 场景 | 预期 |
| --- | --- |
| CFM | `Summary` 含 60 days；`Summary_Chi` 含已确认的六十天；其余信件字段不意外改变。 |
| TOne | 与 CFM 一样，且从共享的 60 天配置正确取值。 |
| VHIS | 中英文均为 90 天，不能回退成 60 天。 |
| `ClaimDeclinePH2` | 比对变更前后完整 `Summary`、`Summary_Chi` 及其他信件内容，保持一致；独立 Description 仍来自原配置。 |
| Embrace2 | 比对变更前后完整中英文 Summary 和其他信件内容，保持一致。 |
| 其他范围外 Claims Decline Letter | 按真实信件清单覆盖共享配置／Builder／模板的场景，比较变更前后完整内容，不只检查天数；验证真实生成成功。 |
| 缺失、重复、软删除配置 | 不生成看似成功但内容错误的信件；验证报错、日志和可观察性。 |
| 空串／NULL 及其他变体 | 按确认的存量数据与分流约定验证，不隐式匹配错误行。 |
| 真实入口与下游模板 | 在测试环境由实际生产调用路径触发，检查返回字段及最终中英文信件；不以单测代替端到端验收。 |
| 变更与回滚 | 验证部署／混部顺序、数据库前置条件、回滚后旧版可用，且未误伤其他配置。 |

实施前可由有权限的人员进行**只读**核对，例如：

```sql
SELECT id, letter_code, payment_type, is_deleted, name, chi_name
FROM ccm_letter_table_field
WHERE letter_code IN ('CLAIM_DECLINE_PH2_LETTER', 'ClaimDeclinePH2');
```

查看活跃行与软删除行、空串与 NULL、每个环境的真实数据；不要把本文历史快照当作实时状态。本文未执行数据库写操作。

## 7. 待业务／技术负责人确认

1. 提供范围外 Claims Decline Letter 的完整清单及各环境变更前基线，用来覆盖 AC4；`ClaimDeclinePH2` 和 Embrace2 保持原样是既定要求，不再作为是否变更的待确认项。
2. CFM 与 TOne 除天数外的完整中英文文案是否完全相同？VHIS 的 90 天及中文措辞是否已定稿？
3. 实际生产入口、下游模板管理／渲染系统及信件发送链路是什么，是否存在独立文案副本？
4. 需求只调整信件描述，还是理赔规则及超期判断也要同步调整？
5. 配置缺失／重复时的业务处理、发布兼容窗口及回滚责任如何安排？

这些问题确认前，两条 SQL 只能视为**有条件的设计方案**，不是已验证、可直接上线的最终结论。
