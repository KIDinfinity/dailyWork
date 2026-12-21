我正在做MDLHK-3607这个jira对应的故事

1.需要把(../../../../opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/\_components/ExpandableCardForTrans/index.tsx)这里的quotation这个button放到/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/TransactionInformation/ChangeOfBillingDetails/PaymentMode/SinglePolicyPaymentMode.tsx这里的EffectiveDateOfChange右边,最好是在旁边跟其他field一样是栅格布局，占用一行24个中的3个（其他的field也是有类似如下布局
'x-layout': {
xs: { span: 3, offset: 0, pull: 0, order: 2 },
sm: { span: 3, offset: 0, pull: 0, order: 2 },
md: { span: 3, offset: 0, pull: 0, order: 2 },
lg: { span: 3, offset: 0, pull: 0, order: 2 },
xl: { span: 3, offset: 0, pull: 0, order: 2 },
xxl: { span: 3, offset: 0, pull: 0, order: 2 },
}
），（注意顺便帮我分析下button放在这里会不会有风险，如果有需要输出一个md文档到copilot-output/MDLHK-3607/draft.md同级目录下面）

2.需要加一个clear功能，放在/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/\_components/ExpandableCardForTrans/index.tsx里面ReAssessment的左边。这个clear的功能是 清空/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/TransactionInformation/index.tsx这里的sectionId="ChangeOfBillingDetailsLayout"这里面的表单数据（也就是/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/TransactionInformation/ChangeOfBillingDetails/index.tsx这里的所有表单）。所以这个clear只有在transactionTypeCode==="SRV002"时才展示

---

待清空section:

1.PaymentMode
(1)MultiPolicyPaymentMode
changeOfBillingDetailsUpdate
(2)SinglePolicyPaymentMode
changeOfBillingDetailsUpdate

2.PaymentMethod
(1)PaymentMethod
changeOfBillingDetailsUpdate
(2)ExistingBankInfo
纯展示
(3)BankAutopay
changeOfBillingDetailsUpdate
(4)ExistingCreditCardInfo
纯展示
(5)CreditCardAutopay
changeOfBillingDetailsUpdate
(6)BankAutopayPolicies
changeOfBillingDetailsUpdate
(7)CreditCardPolicies
changeOfBillingDetailsUpdate

3.DrawDate
changeOfBillingDetailsUpdate

4.CancelAutopay
changeOfBillingDetailsUpdate

---
