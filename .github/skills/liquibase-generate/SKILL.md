---
name: liquibase-generate
description: "Generate Liquibase XML changeset from database rows. Use when: generating liquibase changeset, updating DB config via delete+insert, creating liquibase XML for mc_crpd_send_message_config or similar tables. Keywords: liquibase, changeset, delete insert, DB config update, 数据库配置更新."
argument-hint: "[database] [table] [update fields]"
user-invocable: true
disable-model-invocation: false
---

# Liquibase Changeset Generator

从数据库表中读取数据，生成 Liquibase XML changeset 文件（delete + insert 模式），用于更新指定字段。

## When to Use

- 需要修改数据库表中的某些字段，生成 Liquibase XML 文件
- 使用先删后插（delete + insert）模式更新数据
- 需要从数据库读取原始行，修改指定字段后生成 changeset

## Workflow

### Step 1: 收集参数

使用 `ask_user` 工具弹出表单，收集以下参数：

1. **database** — 数据库名（如 `venus_mc`）
2. **table** — 表名（如 `mc_crpd_send_message_config`）
3. **environment** — 数据库环境（从 `agent-platform/config/mysql-environments.json` 中选择，如 `hk-presit`）
4. **author** — Jira 编号（如 `MDLHK-3692`），同时用作 modifier
5. **context** — Liquibase context（如 `HK`）
6. **dataSelect** — JSON 数组，每条包含 `where`（定位条件）和 `updateField`（要修改的字段）

### Step 2: 读取数据库配置

从 `/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/config/mysql-environments.json` 读取对应环境的数据库连接信息。

从 `/Users/226838/Documents/company/project_agent/dailyWork/agent-platform/.env` 读取 `DB_PASSWORD_VENUS_DEV` 密码。

### Step 3: 生成临时配置文件

根据用户输入生成 JSON 配置文件，包含 `database`, `table`, `db_host`, `db_port`, `db_user`, `db_password`, `author`, `context`, `dataSelect`。

### Step 4: 运行脚本

运行 [generate_liquibase.py](./scripts/generate_liquibase.py)：

```bash
python3 ./scripts/generate_liquibase.py --config <temp_config.json>
```

### Step 5: 输出结果

脚本会：
1. 连接数据库（只读 SELECT）
2. 对每条 dataSelect，用 where 条件查询，校验唯一性
3. 将所有行的 delete+insert 合并到**一个 changeset** 中（所有行共享同一个 trans_id）
4. 自动设置 `modifier` = author，`gmt_modified` = 当前时间，`trans_id` = changeset id
5. 输出 Liquibase XML 文件到 `copilot-output/liquidbase/` 目录

### Step 6: 展示结果

告知用户生成的文件路径，并展示 changeset 摘要。
