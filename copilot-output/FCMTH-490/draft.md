改动主要看以下三个目录：
页面1./Users/226838/Documents/company/Venus-UI/packages/Process/Fraud/FraudLetterPreparation
页面2./Users/226838/Documents/company/Venus-UI/packages/Process/Fraud/FraudReviewVoidLetter
页面3./Users/226838/Documents/company/Venus-UI/packages/Process/Fraud/FraudLetterDeliveryTracking

页面1、页面2需要加上条件required就是，voidLetterTemplateId是VOID_CHEQUE_LETTER_CONTESTIBLE、VOID_CHEQUE_LETTER_INCONTESTIBLE是非必填，如果是VOID_CHEQUE_LETTER_CONTESTIBLE、VOID_CHEQUE_LETTER_INCONTESTIBLE之外的就是required

改动以下内容
1.SendLetter 这个button的按钮名改成读取国际化 formatMessageApi({ Label_BPM_Button: 'SendLetter' }),保底 Send Letter

2.在页面2的packages/Process/Fraud/FraudLetterPreparation/action.config.ts里面的submit前有个校验，packages/Process/Fraud/FraudReviewVoidLetter/\_models/effects/validateBeforeSubmit.ts这个
（1）当 decision 是 decline时只进行表单校验(validateFields)，不进行sendLetter之类的校验，而且decision是空的或者decline的时候要 disable SendLetter
（2）当 decision 是 approve的时候需要做 validateBeforeSubmit的校验，注意检查一下 sendletter需要调用接口成功才可以 submit 不然就需要拦住并且提示3.页面2、页面3的SendLetter在调用接口成功后要保存一次snapshot（bpm.buttonAction('save');）

4.页面1、页面2需要加上条件required就是，voidLetterTemplateId是VOID_CHEQUE_LETTER_CONTESTIBLE、VOID_CHEQUE_LETTER_INCONTESTIBLE
VOID_CHEQUE_LETTER_CONTESTIBLE
:
{en-US: 'no.13 void ส่งเช็คตามหลัง (Contestable)\_Cheque Letter', order: '13'}
VOID_CHEQUE_LETTER_INCONTESTIBLE
:
{en-US: 'no.14 void ส่งเช็คตามหลัง (Incontestable)\_Cheque Letter', order: '14'}

---

顺便帮我确认下这个https://fwdctc.atlassian.net/jira/browse/FCMTH-490里面的defect是否都完成了，jira内容无法读取可以参考/Users/226838/Documents/company/project_agent/owb_agent/.github/skills里面的skill
