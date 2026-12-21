1.改配置✅
/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/TransactionInformation/ChangeOfBillingDetails/PaymentMethod/CreditCardAutopay.tsx这里的 englishNameOfCreditCardHolder
需要把 common_rules里的长度改成140（当前60）（这个已经改完了）

2./Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/TransactionInformation/ChangeOfBillingDetails/PaymentMode/SinglePolicyPaymentMode.tsx这里的 newPaymentMode 检查一下如果没有数据过来，radio应该没有选中

3.

remark：
有一个date组件问题，现在被截取了，因为被外层box截取了，需要用getContainer挂载到body

---

问题二：初始化问题
/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/\_models/effects/initTransactionData.ts

/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/\_models/reducers/changeOfBillingDetailsInit.ts

/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/\_models/reducers/saveProcessData.ts

---

3、4

问题三：
['VLD_001385', 'VLD_001386']

问题四：
