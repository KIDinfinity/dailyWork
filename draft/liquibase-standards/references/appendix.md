## 10. 附录

### 10.1 文件命名（建议，不强制）

推荐格式：`yyyyMMdd-序号-操作-ticket号.xml`

| 部分 | 说明 |
|---|---|
| `yyyyMMdd` | 创建日期 |
| 序号 | 两位数字，当天第几个文件（01、02…） |
| 操作 | 驼峰写法，如 `alterTable`、`insertData`、`updateData` |
| ticket 号 | 本次 ticket 号 |

示例：`20260521-01-updateData-NBID-4224.xml`

**ticket 号后可带任意附加段**，均视为符合格式：

| 文件名 | 判定 |
|---|---|
| `20260521-01-updateData-NBID-4224.xml` | ✅ 符合 |
| `20260521-01-updateData-NBID-4224-mg.xml` | ✅ 符合（附加 `-mg`） |
| `20260521-01-updateData-NBID-4224-3203-mg.xml` | ✅ 符合（多段附加） |
| `20260521-01-updateData-NBID-4224-xx.xml` | ✅ 符合（任意附加段） |
| `20260521-01-updateData.xml` | ⚠️ 提醒（缺 ticket 号段） |

> **文件名问题一律仅作提醒**：不阻断生成或提交，不作为问题写入「发现的问题」章节，不影响结论。用户指定了文件名时以用户为准。

### 10.2 配置文件附注（不属于 changeset 规则）

- 环境配置文件（`application-*.properties` / `application-*.yml`）的变更不得与 Liquibase changeset 混在同一提交中。
- 数据库主机、账号、密码必须使用环境变量占位符，禁止硬编码：

```properties
# ✅ 正确
spring.datasource.druid.my.url=jdbc:mysql://${MY_MYSQL_HOST}:3306/owb_nb?...
spring.datasource.druid.my.username=${MY_MYSQL_USER}
spring.datasource.druid.my.password=${MY_MYSQL_PW}

# ❌ 错误（硬编码主机名）
spring.datasource.druid.my.url=jdbc:mysql://xxx.mysql.database.azure.com:3306/owb_nb?...
```

### 10.3 常见错误速查

| 错误 | 后果 | 正确做法 | 章节 |
|---|---|---|---|
| DML changeSet 无 context | 在所有地区执行，影响非目标地区 | 添加目标地区 context（`VENUS-` 经用户确认的除外） | §7.1 |
| OPPC ticket 只写了 `hk` | OPPC 环境不执行，缺少数据 | 写 `context="hk,hk_pc"` | §7.1 |
| DDL 加了 context | 部分地区 schema 不一致 | 删除 context | §6.1 |
| DDL 与 DML 混在同一 changeSet | context 规则无法满足 | 拆分为两个文件 | §4.2 |
| 一个文件写了多个 changeSet | 违反团队规范，难以单独回滚 / 追溯 | 每个 changeSet 单独一个文件 | §4.3 |
| DDL 无 preConditions | 重复部署报错，应用无法启动 | 添加 `MARK_RAN` 检查 | §6.2 |
| UPDATE 无 preConditions | 较新的数据被覆盖 | 添加 `HALT` + sqlCheck | §7.4 |
| sqlCheck 下限与 changeSet id 不一致 | 防重检测失效 | 三值统一 | §5.2 |
| SET 修改了 WHERE 字段，sqlCheck 仍用原条件 | 防重检测失效 | 改用稳定定位条件或修改后的值 | §7.4 |
| INSERT id 非 UUID（照抄示例或自行拼接） | 违反表约定，追溯困难 | 生成标准 UUID | §5.5 |
| INSERT / UPDATE 缺少必填字段 | 无法追溯变更来源和时间 | 补全必填字段 | §7.2、§7.3 |
| DELETE 使用业务字段条件（重要提醒，不阻断） | 可能误删其他 ticket / 地区的数据 | 推荐改为按 id 或本批 trans_id；保留时须由用户确认 | §7.5 X2 |
| 按 trans_id 删除，但 trans_id 与本 changeSet 不一致（重要提醒，不阻断） | 可能误删其他变更的数据 | 推荐 trans_id 等于本 changeSet id | §7.5 X2 |
| DELETE 删除了其他业务记录的 id | 误删其他地区 / 功能的配置 | 按依据 0 搜索仓库比对业务键 | §7.6 R2 |
| `creator` / `modifier` 与 `author` 不一致（仅提醒，不阻断） | 数据来源与 changeSet 归属不同，需人工确认是否有意为之 | 如为用户有意保留则无需处理；字段缺失或空值仍为 Blocker | §7.2 |
| 混入其他 ticket 的数据（`creator` / `modifier` 不一致除外） | 难以回滚，数据污染 | 按 ticket 拆分 | §7.1 |
| 字段长度与 AC 不一致 | 验收失败，需二次变更 | 核对 AC | §6.3 |
