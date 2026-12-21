我现在准备搭建一个平台，需要你给我出一个plan，我准备一周内搭建起来并可以做一些工作

---

我现在准备做一个开发的agent，用来开发email的。
大致流程是上传一个word文档，提供一些参数

---

这个流程我现在描述一下，需要你做以下事情：

0.首先需要搭建一个ui系统

这个系统用来连接llm
首页 homepage
里面需要主体就是一个chat窗口，
左边是chat列表，右上角有一个小齿轮，点进去可以进入other页面，另一个页面（这个页面用来管理现有的tool、skill、workflow、agent）
有几点要求：

1.所有配置要聚合到一个文件中，比如llm大模型的 api-key、gitlab登陆凭证、jira登陆凭证等

2.要有一个目录专门用来放log，方便trace每一次对话 tool、skill、workflow、agent的调用链路，目录结构是 项目根目录/logs/年份/月/日/chat （这个chat是一个目录表示chatList中的一个chat，里面每一个文件是每次输入prompt，得到回答的完整链路）
注意这里的log有两种模式：
（1）简单记录调用链路:比如agent到某一个workflow，再到某一个skill、tool，最后到自然语言回复的一整个链路,这个只用来简单判断调用的是否正确
（2）详细记录调用链路:需要详细记录从一个节点到另一个节点的输入、输出（节点是agent、workflow、skill、tool），默认中间输入输出都是标准化的json，最后再由llm总结成自然语言。这个log用来详细排查哪一个节点的效果不好的，所以需要详细一点。
是否使用"详细记录调用链路"根据 homepage 页面的chat输入框旁边的可以放一个checkbox，如果user输入完prompt后，点击发送时这个checkbox是checked的状态就要加上详细log，默认不选中

---

现在需要做一个测试模块，你看看哪里好，
因为需要测试每一个 tool、skill、workflow、agent是否可以按照expect来调用（先确保调用链路正确），想知道agent模式，llm是什么时候介入的，是输入prompt，llm进行规划，这个时候就已经确定了整个调用链路么

---

[帮我检查一下，](http://localhost:5173/studio这里的Tester侧边栏，在我test的时候，选择了tool需要展示这个tool的所有参数，并且解释每一个参数有什么用，还有output有什么，我不想测试的时候是一个黑盒)

---

需要加个story agent,skill和tool看是要创建还是复用就好了，复用之前需要测试当前是否符合需求，不符合可以先考虑扩展，不行就加一个新的，注意不能破坏已有的功能
里面目前有两个workflow（design+review）

designWorkflow 1.给定一个jira号，去抓取jira的所有信息，下面的comment也要看一下，如果有link的jira需要时也可以抓取作为上下文。2.分析需求3.设计参考的代码库（最好用这个agent的时候，可以有一个多选框给user选择一下，代码库在/Users/226838/Documents/company/下面的所有项目，默认分支都是presit，只有 email-template 是master）4.给一个textArea给user补充作为这个故事设计的全局上下文5.输出至少要包含需求分析，修改方案

reviewWorkflow 1.给定一个jira号，去抓取jira的所有信息，下面的comment也要看一下，如果有link的jira需要时也可以抓取作为上下文。2.分析需求3.扫描代码库是否有提交（代码库在/Users/226838/Documents/company/下面的所有项目，默认分支都是presit，只有 email-template 是master）4.根据提交的代码来review需求是否和ac相符合，提出findings，findings需要分p0、p1...

---

我准备做一个加国际化的workflow（注意有的workflow是单独作为一个执行比较杂的agent，比如生成一个liquidbase加一个国际化到数据库，把一个jira的代码按顺序pick到目标分支，这个agent可以叫做 normal-agent，遇到user输入的特定prompt就可以启用对应的workflow）
加国际化workflow需要实现的步骤：

1.进入venus-misc仓库，checkout到presit分支，pull最新的代码,checkout到新的分支，分支名是 feature(hotfix)/{jiraNo}_Frank_{msg}
example:
feature/VENUS-18477_Frank_fullNameConfig
hotfix/MDLHK-1030_frank_fixClearMemo

2.根据prompt生成国际化liquidbase，目前有一个工具可以生成（https://10.22.171.61/home），对应的项目在/Users/226838/Documents/company/liquibase-ui/package.json(如果需要阅读源码可以看这里，仅仅使用的话可以在https://10.22.171.61/home直接操作部署好的服务)。
操作流程如下：
（1）提取prompt中的typeCode、dictCode、dictName、language（如果没提供，默认en-US，如果表明了是日文的那就是ja-JP,如果是泰文就是th-TH）、order（order可能没有），typeCode、dictCode、dictName是必须提供的。
（2）将提取出来的信息放到excel中（template在/Users/226838/Documents/company/project_agent/dailyWork/static/venus_misc.misc_dict.xlsx）
remark：如果prompt说明了指定了excel直接跳过这一步，到step3

3.将准备好的excel 进行 https://10.22.171.61/home 页面的 Upload 操作(相当于/Users/226838/Documents/company/liquibase-ui/client/app/stores/i18n.js这里的uploadExcel操作)

4.generateLiquidbase,操作页面，执行generate操作（/Users/226838/Documents/company/liquibase-ui/client/app/stores/i18n.js这里的generateLiquibase操作），拿到下载的liquidbase之后把这个文件放到 /Users/226838/Documents/company/venus-misc/db/src/main/resources/db/changelog 里面。

5.提交代码， commit msg使用 "{jiraNo} frank_addMisc{msg}\_ai"。最后把这个新分支push上去
remark：注意千万不要强行push分支（担心覆盖到presit、sit等受保护的分支）

---

帮我再做工具/skill，可以叫update-template这个workflow，跟刚才那个国际化workflow一起，把目标jira的template修改提交，需要给出operateType（hotfix/feature，默认feature）、jiraNo、type 、 templateCode 、 region
skill实现步骤：

1.打开https://10.22.171.61/email_template(如果需要登录，可以username:1,pwd:1)

2.author那里填jiraNo，context填 region ， templateCode 填 templateCode， 中间的type用type（attachment/email），target_file_full_name这里如果type是email就填 templateCode ，如果是attachment（有时也是pdf/html），那就需要去对应region的数据库查一下
select template_code,target_file_full_name from venus_mc.mc_crpd_template_config where template_code = 'CounterOffer_Letter_MHIT_EPF_Online'
替换templateCode，把查询到的 target_file_full_name 填进去，注意数据库使用presit的，配置参考 /Users/226838/Documents/company/project_agent/dailyWork/agent-platform/config/mysql-environments.json

3.然后click 页面上的 add New Template这个button（相当于/Users/226838/Documents/company/liquibase-ui/client/app/pages/email-template/complex/select-for-replace-font/new-template.js这里的add New Template这个button）

4.click页面上的 update template 这个button （相当于/Users/226838/Documents/company/liquibase-ui/client/app/pages/email-template/complex/select-for-replace-font/update-template.js这里的 update template）

5.这个时候浏览器会下载一个liquidbase，把这个liquidbase放到/Users/226838/Documents/company/venus-message-center/db/src/main/resources/db/changelog这里（注意这里也需要基于venus-message-center的presit拉一个新分支，分支名类似
feature/VENUS-18477_Frank_fullNameConfig
hotfix/MDLHK-1030_frank_fixClearMemo
这样的分支，然后提交代码，感觉这里可以拉分支可以单独做一个工具叫做branch-checkout，给这个workflow和刚才那个国际化workflow用一个也可以）
