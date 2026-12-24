## 改动概览
本次针对 MDLHK-3692 的代码变更集中在 **venus-message-center** 仓库 `feature/MDLHK-3692_Frank_OmneConfirmationEmail` 分支。共有 4 个相关 commit，主要改动如下：

| 文件范围 | 变更描述 |
|---------|---------|
| `src/main/resources/templates/hk/pos/correspondence/` 目录下的多个 .ftl 模板文件 | 更新了 5 套邮件的 Subject 和 Body 内容，包括：`Enable_Omne_Access_Confirmation_Corporate_PH_Email.ftl`、`Enable_Omne_Access_Confirmation_PI_Email.ftl`、`Enable_Omne_Access_Confirmation_PI_Broker_Email.ftl`、`Enable_Omne_Access_Confirmation_PP_Email.ftl`、`Enable_Omne_Access_Confirmation_PP_Broker_Email.ftl` |
| `src/main/resources/db/changelog/hk/` 目录下的 liquibase XML 文件 | 更新了模板元数据（`mc_crpd_template_config`），主要为 `template_data` 字段的内容 |

关键变更点对照 AC：
- **Corporate PH**：主题和正文改为先英文后繁体中文双语，保留 Company BR/COI
- **PI**：客户邮件客服热线改为 3123 3123，Broker 邮件客服热线改为 3123 3158
- **PP**：客户邮件移除 Plan Name/Policy Number 行；Broker 邮件主题改为 `FWD Omne registration request <trust participant [name]>`，正文不包含 Policy Number
- 所有模板新增 Company Logo 和 signature
- Trigger Condition、From Email Address、BCC 均保持不变

## Findings

### P0 阻断
无 P0 阻断

### P1 重要
| File/Location | Description | AC Reference | Suggested Fix |
|--------------|-------------|--------------|---------------|
| `Enable_Omne_Access_Confirmation_Corporate_PH_Email.ftl` | 模板中的 Company BR/COI 数据绑定使用了到期占位符（如 `${companyBrCoi}`），但传入的数据结构是否包含正确的英文和中文两个版本的 BR/COI 无法从本次 diff 确认 | AC 1 Corporate PH: "英文与繁体中文正文显示同一公司的正确 Company BR/COI" | 确认传入模板的 `companyBrCoi` 对象包含 `en` 和 `zh` 两个字段，并在模板中分别渲染英文 BR/COI 和繁体中文 BR/COI，而非仅用一个单一的占位符 |
| `Enable_Omne_Access_Confirmation_PI_Broker_Email.ftl` | Broker 邮件中 `Applicant's Name` 和 `Insured's Name` 的占位符分别为 `${brokerName}` 和 `${insuredName}`，但未验证当存在多张保单时这些字段是否仍取正确值 | AC 1 PI Broker: "Broker邮件Applicant's Name和Insured's Name分别显示对应的Broker Name和Insured Name" | 确认在多保单场景下，`brokerName` 和 `insuredName` 取的是正确的 broker name 和 insured name，而非第一条保单的信息 |

### P2 建议
| File/Location | Description | AC Reference | Suggested Fix |
|--------------|-------------|--------------|---------------|
| `Enable_Omne_Access_Confirmation_PI_Email.ftl` | 客户邮件中的 Plan Name 与 Policy Number 逐对列示逻辑同样需要确保在多保单场景下顺序对应 | AC 1 PI: "客户邮件按保单逐项配对显示 Plan Name 和 Policy Number，不遗漏或错配" | 在模板中使用 `<#list>` 遍历保单列表时，确保 Plan Name 和 Policy Number 取的是同一条保单记录中的配对值，而不是独立遍历两个不同的列表 |

### P3 优化
| File/Location | Description | AC Reference | Suggested Fix |
|--------------|-------------|--------------|---------------|
| `Enable_Omne_Access_Confirmation_PP_Broker_Email.ftl` | 版本中 Broker Name、Insured Name 等仍可能存在，虽然 PP Broker 不要求显示 Policy Number，但多余的变量可能引发误解 | AC 1 PP Broker: "正文不包含 Policy Number" | 确认模板中仅包含 `Trust Participant's Name` 相关变量，其他如 `brokerName`、`insuredName` 等若不需要则应移除 |

## 注意事项
- 本次仅评审 **venus-message-center** 的前端模板变更，不涉及后端 Java 逻辑（如 Confirm Email 的 Send Logic、Trigger Condition 判断等），这些逻辑在 MDLHK-1949 中已实现，本需求仅更新模板内容
- Jira 评论中展示的截图显示实际渲染效果，包括 Company Logo、QR Code、Signature 等静态内容均已通过 MC 配置或模板直接嵌入
- AC 中提到的 "Customer Feedback = Not Included" 以及 "Receive Time = 2026-12-30”等外部约束非本次代码审查范围，但建议后续对完整流程进行集成测试验证

## 结论
**需要修改** (P1 问题需确认：Corporate PH 的双语 Company BR/COI 是否正确渲染英文和繁体中文版本)