1.Corporate PH:OmneAccConfirmationEmail_CorpPH_Notice_Email
2.PI:OmneAccConfirmationEmail_PI_Notice_Email
3.PI Broker:OmneAccConfirmationEmail_PIBroker_Notice_Email
4.PP:OmneAccConfirmationEmail_PP_Notice_Email
5.PP Broker:OmneAccConfirmationEmail_PPBroker_Notice_Email

1.OmneAccConfirmationEmail_CorpPH_Notice_Email
2.OmneAccConfirmationEmail_PI_Notice_Email
3.OmneAccConfirmationEmail_PIBroker_Notice_Email
4.OmneAccConfirmationEmail_PP_Notice_Email
5.OmneAccConfirmationEmail_PPBroker_Notice_Email
---

前端改template

我准备根据/Users/226838/Documents/company/project_agent/dailyWork/copilot-output/MDLHK-3692/Email Template for Authorizing Omne account_v2.0.docx这个doc文件修改/Users/226838/Documents/company/email-template/page-template/HK下面的template。
注意这个doc里面有几个表格，（注意template里面只需要有subject下面的content，一般是dear开头）
template的对应关系为：

1.OmneAccConfirmationEmail_CorpPH_Notice_Email这个template
在第一个表格content里面

2.OmneAccConfirmationEmail_PI_Notice_Email
第二个表格中role是Corporate Insured (Trustee) 的content里面
3.OmneAccConfirmationEmail_PIBroker_Notice_Email
第二个表格中role是Broker 的content里面
4.OmneAccConfirmationEmail_PP_Notice_Email
第三个表格中role是Trust Participant 的content里面
5.OmneAccConfirmationEmail_PPBroker_Notice_Email
第三个表格中role是Broker 的content里面

---
帮我改一下/Users/226838/Documents/company/venus-message-center/db/src/main/resources/db/changelog/20261224-01-insertData-mc_crpd_send_message_config143734943.xml这个文件这里面tableName是对的，但是修改的数据要变化。大致流程时先去 venus_mc.mc_crpd_send_message_config 这个表里面找
下面这几条数据
SELECT template_code,subject  
FROM venus_mc.mc_crpd_send_message_config 
WHERE template_code IN (
    'OmneAccConfirmationEmail_CorpPH_Notice_Email',
    'OmneAccConfirmationEmail_PI_Notice_Email',
    'OmneAccConfirmationEmail_PIBroker_Notice_Email',
    'OmneAccConfirmationEmail_PP_Notice_Email',
    'OmneAccConfirmationEmail_PPBroker_Notice_Email'
)
LIMIT 100;

，然后按照当前的格式一样（一个delete，根据id ； 一个insert先读取数据，然后修改其中的subject。先删后插）
subject的update的value对应如下：

1.OmneAccConfirmationEmail_CorpPH_Notice_Email：Welcome to FWD Omne – Your Account Is Ready for Registration 歡迎使用 FWD Omne — 開始進行 FWD Omne 帳戶註冊
2.OmneAccConfirmationEmail_PI_Notice_Email：Welcome to FWD Omne – Your Account Is Ready for Registration
3.OmneAccConfirmationEmail_PIBroker_Notice_Email：FWD Omne registration request <policy no. ${policyNumber}>
4.OmneAccConfirmationEmail_PP_Notice_Email：Welcome to FWD Omne – Your Account Is Ready for Registration
5.OmneAccConfirmationEmail_PPBroker_Notice_Email：FWD Omne registration request <trust participant ${trustParticipantName}>

最好形成一个workflow，输入要修改的 1.database 2.table 3.updatefield（是一个key-value的json，注意这个表示要修改的field有哪些，这些field意外的要原样insert回去，先删后插） 4.dataSelect（是一个key-value的json，这一组数据用来限定要改的哪一条数据的，所以必须要和 database+table 组成select语句后需要先check能拿到唯一的一条数据），最后生成一个liquidbase文件放到/Users/226838/Documents/company/project_agent/dailyWork/copilot-output/liquidbase（注意格式符合参考/Users/226838/Documents/company/project_agent/dailyWork/copilot-output/liquidbase/20261224-01-insertData-mc_crpd_send_message_config143734943_example.xml，注意changeset的id和trans_id一致）

---

有一个问题 modifier 要改成当前jiraNo，gmt_modified需要是generate的时间，格式：2026-12-02 17:00:02