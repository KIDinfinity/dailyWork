 帮我改一下 update-template-workflow ，1.这个生成出来的liquidbase的changeset的id格式不对（example ZZZ20261202082516）里面是有日期的。2.changeSet的id和下面的trans_id应该完全一样（这个是用来防止liquidbase重复执行的，可以看sqlcheck）
 
 changeSetId: `${moment().format('YYYYMMDD')}-01-${random}`, 这种格式的，你可以参考https://10.22.171.61/email_template这个页面里面 操作流程是author就是jiraNo->context是region->new template Code就是templateCode->type就看email就是text，pdf（attachment）就是html->Custom target_file_full_name是去数据库里拿的（如果没提供的话）或者使用表单里提供的（/update-template-workflow打开的表单需要加一个可选项targetFullName）->click ADD NEW TEMPLATE ->click UPDATE TEMPLATE就会下载一个xml，最后要拉分支放到/Users/226838/Documents/company/venus-message-center/db/src/main/resources/db/changelog

 ---

 帮我改一下update-template-workflow，能不能帮我在generate完liquidbase之后，加一个确认的步骤：里面的`template_data`这个column的数据拿出来，转义成html，在chat框展示html结果（当然如果有多个templateCode就要展示多个），然后让user确认修改才能继续拉取分支commit的步骤