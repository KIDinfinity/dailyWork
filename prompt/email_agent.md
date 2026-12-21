我准备搭建一个email_agent,实现的功能我先描述一下，后面需要帮我执行几个步骤：

一、大致步骤1.拆分功能

2.创建workflow（先暂定 email+pdf两个workflow）

3.创建skill （自行拆分，主要是使用tool完成整个workflow）

4.创建tool （最通用的小模块，被skill调用，比如gitlab推送代码、pull代码、切分支、email内容比对、pdf内容比对等等）

remark：
1️⃣.注意 tool、skill、workflow、agent之间沟通用json来规范化
2️⃣.基础路径
| 配置项 | 说明 | 默认值 |
| -------------------- | ------------------------- | ------------------------------------------------ |
| `emailTemplatePath` | email-template 项目根路径 | `/Users/226838/Documents/company/email-template` |
| `emailRootPath` | Email 模板存放路径 | `page-template/{REGION}/{templateCode}.html` |
| `attachmentRootPath` | Attachment 模板存放路径 | `app/client/page/{REGION}/{templateCode}/` |
| `templateBasePath` | template_base.js 路径 | `app/service/template_base.js` |
| `templateRenderPath` | templateRender 目录 | `app/templateRender/` |
3️⃣.可能的region
`GALAXY`, `ID`, `KH`, `MY`, `PH`, `TH`, `VN`, `SMART`

二、功能描述

0. 在email-template checkout 到 master 分支，然后pull下代码，最后 checkout 到 feature(hotfix)/{jiraNo}_frank_{shortMsg}
   例如
   feature/VNNB-4713_frank_addTemplateForVn
   hotfix/FCMTH-303_frank_modifyFCFont

1.user输入参数
type、templateCode、region、 baseTemplate、wordPath文档绝对路径 （这个baseTemplate表示可以参考比较像的template，如果传了，email的话可以直接copy 这个template 创建一个新文件名字就是新的 templateCode ，当然如果是 baseTemplate 和 templateCode一样，那就直接修改 templateCode 对应的template就好了；如果是attachment 就可以直接使用 baseTemplate 在templateBasePath里面的同一个baseTemplate的Map list）

2.区分email还是attachment

3.开发位置：
（1）email在 emailRootPath
（2）attachment在 attachmentRootPath

4.开发template
（1）email直接在 emailRootPath 开发就可以，如果templateCode存在，就直接diff这个template然后修改不同的地方，如果没有，那就create一个新的
（2）attachment 在 attachmentRootPath 下开发，如果templateCode存在，就直接diff这个template然后修改不同的地方，如果没有，那就create一个新的，但是注意，attachemnt需要有一个template_base框架来装载（配置在templateBasePath），如果是新增的，需要将templateCode配置到对应的base template喜爱，具体可以根据word和当前已有的base template的相似程度。如果完全没有一样的，那就需要在templateRenderPath下面新建 render{region}AttachmentV{createIndex},createIndex为顺序新增的index。（所以这里需要先区分好 attachment的header、footer、content，需要一个专用的tool来做这个区分的事情后面会不断调试来提升这个准确度，注意attachment 的content可能里面分了很多块，如果哪一块内容和现有的version都不一样，那就新建一个，比如component/CompanyInformation/V4，就是CompanyInformation的V4版本，修改了后，就需要在App.jsx引入新的比如V6）

5.review template
（1） email就比对内容是否不一致，有就继续修改跳转到 4 进行开发，没有就到下一步
（2）attachment需要 header、footer、content分别比对，哪里不一致就要重复 4，去比对重新开发 base template或者content（这个templateCode的）

6.review准确度达到，内容（比如变量、wording） 100%不能有问题。格式问题不好分辨的可以先不管。

7.没问题就把当前 branch push上去（注意不能直接修改master分支）
