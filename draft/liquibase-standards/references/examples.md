## 8. 标准示例

> 以下 ✅ 示例全部符合本规范，可直接作为模板。生成时必须替换 ticket 号、时间戳、UUID、表名和业务值。
> 每个 ❌ 反例**只违反一条规则**，并标注违反的规则编号。

### 8.1 DDL

#### ✅ addColumn

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224">
    <preConditions onFail="MARK_RAN">
        <tableExists tableName="nb_policy"/>
        <not>
            <columnExists tableName="nb_policy" columnName="new_field"/>
        </not>
    </preConditions>
    <addColumn tableName="nb_policy">
        <column name="new_field" type="varchar(64)" remarks="新字段备注"/>
    </addColumn>
</changeSet>
```

#### ✅ modifyDataType

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224">
    <preConditions onFail="MARK_RAN">
        <tableExists tableName="nb_policy"/>
        <columnExists tableName="nb_policy" columnName="gio_campaign_code"/>
    </preConditions>
    <modifyDataType tableName="nb_policy" columnName="gio_campaign_code" newDataType="varchar(256)"/>
</changeSet>
```

#### ✅ createIndex

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224">
    <preConditions onFail="MARK_RAN">
        <tableExists tableName="nb_policy"/>
        <not>
            <indexExists tableName="nb_policy" indexName="idx_nb_policy_code"/>
        </not>
    </preConditions>
    <createIndex tableName="nb_policy" indexName="idx_nb_policy_code">
        <column name="policy_code"/>
    </createIndex>
</changeSet>
```

### 8.2 INSERT

#### ✅ `<sql>` 写法

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224" context="id">
    <sql>
        INSERT INTO owb_nb.cfg_example (`id`, `name`, `creator`, `gmt_create`, `modifier`, `gmt_modified`, `is_deleted`, `trans_id`)
        VALUES ('3f6c2a1e-8b4d-4c7a-9e21-5d0b7f9a1c34', '示例名称', 'NBID-4224', '2026-05-21 17:24:01', 'NBID-4224', '2026-05-21 17:24:01', '0', 'ZZZ20260521172401');
    </sql>
</changeSet>
```

### 8.3 UPDATE

#### ✅ WHERE 字段未被修改

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224" context="id">
    <preConditions onFail="HALT">
        <and>
            <tableExists tableName="cfg_factoring_houses"/>
            <sqlCheck expectedResult="0">
                SELECT COUNT(1) FROM owb_nb.cfg_factoring_houses
                WHERE creator = 'NBID-4224'
                AND trans_id >= 'ZZZ20260521172401';
            </sqlCheck>
        </and>
    </preConditions>
    <sql>
        UPDATE owb_nb.cfg_factoring_houses
        SET renewal_pay_type = 'N',
            modifier = 'NBID-4224',
            gmt_modified = '2026-05-21 17:24:01',
            trans_id = 'ZZZ20260521172401'
        WHERE creator = 'NBID-4224';
    </sql>
</changeSet>
```

#### ✅ SET 修改了 WHERE 字段（sqlCheck 改用修改后的值，并注释说明）

```xml
<changeSet id="ZZZ20260521172402" author="NBID-4224" context="id">
    <!-- benefit_sub_type 被修改，sqlCheck 使用修改后的值 'TFL' 检测是否已执行 -->
    <preConditions onFail="HALT">
        <and>
            <tableExists tableName="cfg_plan_tsar_calculation"/>
            <sqlCheck expectedResult="0">
                SELECT COUNT(1) FROM owb_nb.cfg_plan_tsar_calculation
                WHERE benefit_sub_type = 'TFL'
                AND trans_id >= 'ZZZ20260521172402';
            </sqlCheck>
        </and>
    </preConditions>
    <sql>
        UPDATE owb_nb.cfg_plan_tsar_calculation
        SET benefit_sub_type = 'TFL',
            modifier = 'NBID-4224',
            gmt_modified = '2026-05-21 17:24:02',
            trans_id = 'ZZZ20260521172402'
        WHERE benefit_sub_type = 'CFL';
    </sql>
</changeSet>
```

#### ✅ OPPC ticket（context = hk,hk_pc）

```xml
<changeSet id="ZZZ20260521172403" author="OPPC-1024" context="hk,hk_pc">
    <preConditions onFail="HALT">
        <and>
            <tableExists tableName="cfg_example"/>
            <sqlCheck expectedResult="0">
                SELECT COUNT(1) FROM owb_nb.cfg_example
                WHERE id = '3f6c2a1e-8b4d-4c7a-9e21-5d0b7f9a1c34'
                AND trans_id >= 'ZZZ20260521172403';
            </sqlCheck>
        </and>
    </preConditions>
    <sql>
        UPDATE owb_nb.cfg_example
        SET status = 'A',
            modifier = 'OPPC-1024',
            gmt_modified = '2026-05-21 17:24:03',
            trans_id = 'ZZZ20260521172403'
        WHERE id = '3f6c2a1e-8b4d-4c7a-9e21-5d0b7f9a1c34';
    </sql>
</changeSet>
```

### 8.4 DELETE + INSERT 记录替换

#### ✅ 同一 changeSet，id 一致

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224" context="id">
    <delete tableName="rule_set">
        <where>id = 'e140f17f-3642-411d-932e-5dd080043783'</where>
    </delete>
    <insert tableName="rule_set">
        <column name="id" value="e140f17f-3642-411d-932e-5dd080043783"/>
        <column name="name" value="新规则名称"/>
        <column name="creator" value="NBID-4224"/>
        <column name="gmt_create" value="2026-05-21 17:24:01"/>
        <column name="modifier" value="NBID-4224"/>
        <column name="gmt_modified" value="2026-05-21 17:24:01"/>
        <column name="is_deleted" value="0"/>
        <column name="trans_id" value="ZZZ20260521172401"/>
    </insert>
</changeSet>
```

#### ✅ 按本批 trans_id 清理后重新插入

```xml
<changeSet id="ZZZ20260616024047" author="NBID-4374" context="id">
    <sql>
        DELETE FROM cfg_factoring_houses WHERE trans_id = 'ZZZ20260616024047';
        INSERT INTO cfg_factoring_houses (`id`, `region_code`, `bank_code`, `trans_id`, `creator`, `modifier`, `gmt_create`, `gmt_modified`, `is_deleted`)
        VALUES ('c7188a5a-861c-4273-9cd3-1833848d2332', 'ID', 'OCBC05', 'ZZZ20260616024047', 'NBID-4374', 'NBID-4374', '2026-06-16 02:40:47', '2026-06-16 02:40:47', '0');
    </sql>
</changeSet>
```

#### ✅ id 不同，替换同一业务记录的旧版本（注释写明业务键）

```xml
<changeSet id="ZZZ20260521172401" author="MDLTH-1001" context="th">
    <!-- 替换旧记录: id=0d6f2b7a-5c1e-4f3a-9b8d-2e4c6a8f1b30
         (业务键: region=TH, application=venus-product-center, code_type=productChannelFollowSystemCode) -->
    <delete tableName="cfg_regional_default_value">
        <where>id = '0d6f2b7a-5c1e-4f3a-9b8d-2e4c6a8f1b30'</where>
    </delete>
    <insert tableName="cfg_regional_default_value">
        <column name="id" value="7a1c9e3b-2d4f-4b6a-8c0e-1f3a5b7d9e21"/>
        <column name="region" value="TH"/>
        <column name="application" value="venus-product-center"/>
        <column name="code_type" value="productChannelFollowSystemCode"/>
        <column name="default_value" value="LA"/>
        <column name="creator" value="MDLTH-1001"/>
        <column name="gmt_create" value="2026-05-21 17:24:01"/>
        <column name="modifier" value="MDLTH-1001"/>
        <column name="gmt_modified" value="2026-05-21 17:24:01"/>
        <column name="is_deleted" value="0"/>
        <column name="trans_id" value="ZZZ20260521172401"/>
    </insert>
</changeSet>
```

### 8.5 反例

#### ❌ M1：DML 缺少 context（会在所有地区执行；`VENUS-` ticket 经用户确认的除外）

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224">
    <sql>
        UPDATE owb_nb.nb_policy SET status = 'A' WHERE ...;
    </sql>
</changeSet>
```

#### ❌ D2：DDL 缺少 preConditions（索引已存在时部署失败）

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224">
    <createIndex tableName="nb_policy" indexName="idx_nb_policy_code">
        <column name="policy_code"/>
    </createIndex>
</changeSet>
```

#### ❌ §4.2：DDL 与 DML 混在同一 changeSet

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224" context="id">
    <addColumn tableName="nb_policy">...</addColumn>
    <sql>UPDATE owb_nb.nb_policy SET ...;</sql>
</changeSet>
```

#### ❌ U3：sqlCheck 下限与 changeSet id 不一致

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224" context="id">
    <preConditions onFail="HALT">
        <sqlCheck expectedResult="0">
            SELECT COUNT(1) FROM ... AND trans_id >= 'ZZZ20260520172401';
        </sqlCheck>
    </preConditions>
    ...
</changeSet>
```

#### ❌ R1：DELETE 与 INSERT 拆在两个 changeSet（中间失败会留下数据空洞；拆成两个文件同样错误）

> 本反例仅用于说明 R1；同一文件出现两个 changeSet 也违反 §4.3。

```xml
<changeSet id="ZZZ20260521172401" author="NBID-4224" context="id">
    <delete tableName="rule_set"><where>id = 'e140f17f-...'</where></delete>
</changeSet>
<changeSet id="ZZZ20260521172402" author="NBID-4224" context="id">
    <insert tableName="rule_set">...</insert>
</changeSet>
```

#### ❌ R2：删除的 id 属于其他记录

按依据 0 搜索仓库，被删 id 最早写入时的业务键与本次 INSERT 不同（例如被删的是 HK 的配置，本次插入的是 TH 的配置），删除后会影响其他地区或功能。

```xml
<changeSet id="ZZZ20260521172401" author="MDLTH-1001" context="th">
    <delete tableName="cfg_regional_default_value">
        <where>id = '<属于其他业务记录的 id>'</where>
    </delete>
    <insert tableName="cfg_regional_default_value">
        <column name="region" value="TH"/>
        ...
    </insert>
</changeSet>
```

#### ⚠️ X2：DELETE 使用业务字段作为条件（不判定不通过，必须作为重要提醒输出）

```xml
<delete tableName="role_config">
    <where>role_code = 'AGENT'</where>
</delete>
```

---
