---
name: liquibase-standards
description: >-
  Liquibase changeset 生成与审查规范，适用于多地区服务（owb-nb、venus-*、owb-*）。
  当用户要求生成、编写、修改、审查或校验 Liquibase XML changeset / changelog，
  或涉及 DDL、DML（INSERT/UPDATE/DELETE）、context、preConditions、trans_id、
  changeSet id 时使用。Triggers: generate Liquibase, write changeset, review changelog.
---
# Liquibase Standards | Agent 入口

## 执行顺序
1. 识别任务是生成、修改还是审查；**先读取** [通用规则](references/common-rules.md)，确认 ticket、服务类型、目标地区和表。生成时 ticket 必须由用户在本次请求明确提供，不能从历史推断。
2. 按实际 XML 标签和 `<sql>` 内语句判定 DDL/DML。**只有 DDL** 读取 [DDL 规则](references/ddl-rules.md)；**有 INSERT/UPDATE** 读取 [DML 规则](references/dml-rules.md)；**有 DELETE** 还须读取 [DELETE 检查](references/delete-validation.md)。混合任务读取各自规则，DDL/DML 分开 changeSet，**一个文件一个 changeSet**。
3. 生成时使用本地时间的 `ZZZyyyyMMddHHmmss`（17 位）和 UUID；按相应规则编写。**仅生成或需要模板时**读取 [示例](references/examples.md)，不要为普通 review 加载整份示例。
4. 生成和审查结束时读取 [自检清单](references/review-checklist.md)，**只展示适用项**，保留清单原编号和规则编号；不适用项可汇总一句，避免逐项复述。Blocker/High 先修复再交付；Medium 报告问题；重要提醒不阻断但须置顶；提示/建议不阻断。
5. 需要文件命名、配置文件附注或错误速查时才读取 [附录](references/appendix.md)。

## 关键分流与边界（不得省略）
- `NBID/CUNB→id`、`MYNB→my`、`PHNB/PHOWB→ph`、`MDLTH→th`、`MDLHK→hk`、`VNNB→vn`、`MDLJP→jp`、`OPPC→hk,hk_pc`；`VENUS-` 前缀必须询问是否加 context。只看 ticket 前缀，不看仓库名称；详细以通用规则为准。
- DDL 不加 context，必须有 `MARK_RAN` 前置条件；UPDATE 必须有 `HALT` + sqlCheck；INSERT **不要求** preConditions，已有时**不提醒、不标记**。允许显式 `NULL`，不要恢复已删除的 I3 规则。
- DELETE 使用业务字段或非本批 `trans_id` 时，按 X2 **重要提醒而非不通过**；不得自行改写 SQL。按 id 删除且涉及替换时，按 R2 判断是否误删其他业务记录。
- R2 依据 0：先在**当前项目 changelog** 里按被删 id 精确搜索，只读取命中文件的相关 INSERT；比较稳定业务键。无结果再看注释、用户资料，仍不明则询问。**不得扫描/加载整个仓库的文件内容到上下文**，也不得把猜测当事实。
- `<loadData>` 的 CSV 必填列要求未定义，遇到时询问用户。时间字段与 changeSet id 不同只提醒；文件名不强制。一个文件只能有一个 changeSet。
- 本 Skill 是 **SKILL.md + 按需 references** 方案，不调用 Python 校验脚本，不要求安装脚本。

## 输出约定
- **审查**：先结论；X2 重要提醒置顶；再列 Blocker/High、Medium、提示；最后列适用自检项的编号、结果、依据（文件/行/SQL）。无法验证的标为待确认，不伪造通过。
- **生成**：输出可用的 XML/文件和适用自检结果；不得因纯提示自动改动用户原 SQL 语义。涉及已部署 changeSet，提醒 checksum/重新执行风险。
