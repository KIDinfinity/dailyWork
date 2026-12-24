1.paymentMode-accountNo
(1)组件位置：packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/TransactionInformation/ChangeOfBillingDetails/PaymentMethod/Section/Fields/AccountNo.tsx

(2)校验
1️⃣ VLD_001377 ：If Company Code != 5, block submission when the value is 99999999 or 999999.
msg：MSG_001737/ Invalid Bank Account No.✅
2️⃣ Invalid bank account，Bank Account Number must be 1-9 digits. (for com=2/3/4)
msg：MSG_001503	Bank Account Number must be 1-9 digits. ✅
3️⃣ digit check for com=5"	"1.MSG_001737/ Invalid Bank Account No.
msg：MSG_001522	Account Number must be <digit_check>digits. "	"MSG_001752
Numbers only"✅
4️⃣校验数字
msg：MSG_001752

todo：
4️⃣需要给
HK_POS_CTG001 、HK_POS_ACT002
 "section": "BillingPaymentMethod",
 accountNo
 的common-rules改成
  {
     "type": "inputType",
     "value": "number"
 }
 原先的max、min不要了

 简单说就是
 1.paymentMode-accountNo
（1）非com5：VLD_001377，不能是99999999 or 999999
（2）com2/3/4：1-9
（3）com5：按照bank配置校验长度
（4）校验只能是number


---


2.accountNumber
（1）组件位置：packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/TransactionInformation/UpdatePayout/UpdatePaymentMethod/PaymentMethodInfo/Section/Fields/AccountNumber.tsx

1. Invalid bank account
Bank Account Number must be 1-9 digits. (for com=2/3/4)
msg：MSG_001503	Bank Account Number must be 1-9 digits. 
2.  digit check for com=5"	
msg：MSG_001522	Account Number must be <digit_check>digits. 	
3. 数字校验
msg：MSG_001752：Numbers only

 2.defaultpayout-accountNumber
（1）com2/3/4：1-9
（2）com5：按照bank配置校验长度
（3）校验只能是number


---

 1.paymentMode-accountNo
（1）非com5：VLD_001377，不能是99999999 or 999999
（2）com2/3/4：1-9
（3）com5：按照bank配置校验长度
（4）校验只能是number

 2.defaultpayout-accountNumber
（1）com2/3/4：1-9
（2）com5：按照bank配置校验长度
（3）校验只能是number