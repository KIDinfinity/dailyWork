# 需求分析

## 业务背景
- **Jira Ticket**: MDLHK-3563 (SIT Defect)
- **问题描述**: 在 OPUS 中创建 CPA (Customer Platform Access) 个人 PI case 时，更新受保人 `35548074` 的邮箱地址和手机号码，提交后只有邮箱更新成功，**手机号码未更新到 LAS**
- **复现步骤**:
  1. 创建 CPA 个人 PI case（SIT S202612090033, com2, 2 insureds）
  2. 为两个受保人启用 New Access Flag
  3. 更新两个受保人的邮箱地址
  4. 更新受保人 `35548074` 的手机号码
  5. 提交 case

## 验收标准 (AC)
| # | 要求 | 状态 |
|---|------|------|
| 1 | OPUS 应将受保人 `35548074` 的**邮箱和手机号码**都更新到 LAS | ❌ 实际手机号码未更新 |
| 2 | LAS 应显示 **联系方式变更** 和 **CPA 交易**两条记录 | ❌ 实际未显示联系方式变更记录 |

## 错误现象
- 调用 `INT_O_IL_CLT_UpdateClientInformation` 时，OPUS 传递给 LAS 的请求中 `mobilePhone` 为 `null`
- JSON 请求体显示 `contactInfo.mobilePhone: null`，只有 `email` 有值

## 技术约束
- 涉及模块: `opus-ui` 前端代码
- 核心文件: `packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/mappings/transactionType/srv123.ts`
- 涉及子类型: `SRV123`（CPA 主交易类型），`SRV117`（联系方式变更子类型）
- 后端服务: `INT_O_IL_CLT_UpdateClientInformation` (updateClient)

## 依赖与关联
- **关联 Ticket**: MDLHK-2271（前端需补充 `contactSeqNo`）
- **评论中确认的根因**（Kei Li, 2026-12-16）:
  - Issue 1: 前端未调用 create mark in（607）来生成联系方式变更交易记录
  - 原因是前端将 policy 级的 `markinId` 复制给了新建的 SRV117 子类型行，导致后端见非空即跳过
  - Issue 2: 客户资料通过 `UpdateClientInformation` 实际上已同步（C360 upsert 成功），但 LAS 未显示变更记录

---

# 修改方案

## 影响范围
| 模块 | 文件路径 | 变更类型 |
|------|---------|---------|
| opus-ui | `packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/mappings/transactionType/srv123.ts` | 修改 |

## 具体变更

### 1. 修复 `markinId` 复制逻辑（L337-362）
**问题**: 当前 `uiToBoData` 在构建 `policyTransactionSubTypeList` 时，SRV117（联系方式变更）的 `markinId`/`markInId` 会从同 policy 的其他子类型行（如 SRV_SUB013）复制过来，导致后端检测到非空即跳过 create mark in 调用。

**修改**:
```typescript
// L337-362 修改前：
const metadata = ['markinId', 'markInId', 'externalSeqNo', 'groupId'].reduce(
  (result: any, field: string) => {
    const value = policySubtype?.[field];
    if (value !== undefined && value !== null) result[field] = value;
    return result;
  },
  {}
);

// 修改后：
// 只保留外部标识字段（externalSeqNo/groupId），去掉 markinId/markInId
const metadata = ['externalSeqNo', 'groupId'].reduce(
  (result: any, field: string) => {
    const value = policySubtype?.[field];
    if (value !== undefined && value !== null) result[field] = value;
    return result;
  },
  {}
);
```

### 2. 修复跨子类型 fallback 逻辑（L344-347）
**问题**: `samePolicySubtype` 查找会跨子类型回退（fallback），即使 SRV117 行在原始列表中不存在，也会复用其他子类型行（如 SRV_SUB013）的元数据。

**修改**: 取消跨子类型 fallback，仅在同子类型（`CONTACT_CHANGE_SUBTYPE`）内查找兜底行。
```typescript
// 修改前：
const samePolicySubtype = originalSubtypeList.find(
  (item: any) => item?.policyId === policy.policyId && item?.companyCode === policy.companyCode
);
const baseItem = originalSubtype || samePolicySubtype;

// 修改后：
// 去掉跨子类型 fallback，只有同子类型行才作为 base
const baseItem = originalSubtype; // 不再 fallback 到 samePolicySubtype
```

### 3. 预期行为修复
- 修复后，每个子类型（SRV_SUB013 和 SRV117）各调用一次 create mark in（242 / 607）
- SRV117 行不会再携带错误的 `markinId`，后端会正常创建联系方式变更交易记录

## 数据流
```
User Action (OPUS UI)
  ↓
SRV123 transactionType mapping
  ↓ uiToBoData()
  ├── policyTransactionSubTypeList
  │   ├── SRV_SUB013 (CPA 标记) → call markin API (242)
  │   └── SRV117 (联系方式变更) → call markin API (607) ← 修复点
  ↓
Backend (ComTransactionMarkInComponent)
  ↓
LAS (交易记录) + C360 (客户资料同步)
```

## API 变更
无需后端 API 变更。纯粹前端修改，确保 UI→BO 转换时不传递错误的 `markinId`。

---

# 风险评估

## 风险矩阵
| 风险 | 可能性 | 影响 | 等级 | 缓解措施 |
|------|-------|------|------|---------|
| 旧 CPA case 数据残留错误的 markinId | 高 | 低 | P2 | 明确不处理旧数据，仅影响新创建的 case |
| 同一 policy 多子类型场景并发 markin 调用 | 低 | 中 | P2 | 后端 ComTransactionMarkInComponent 应支持多次调用 |
| 其他交易类型存在类似跨子类型 fallback 问题 | 中 | 中 | P2 | 代码审查其他 mapping 文件是否有类似逻辑 |
| SRV117 行缺失 externalSeqNo/groupId | 低 | 低 | P3 | 仅去掉 markinId 字段，保留外部标识字段 |

## 边缘情况
1. **无 previous subtype 行时**: `policySubtype` 为 undefined，`reduce` 返回空对象，SRV117 行为全新行（无 metadata），正常触发 create mark in
2. **同一 policy 多次修改联系方式**: 每次都会生成新的 SRV117 行并调用 markin API（而非复用旧 markinId）
3. **HK 租户特有**: 仅影响 HK OPUS POS 使用 SRV123 的场景
4. **旧数据不处理**: 已有的 CPA case 中错误的 markinId 不会自动修复，需人工清理

## 未来关注
- 检查其他 transactionType mapping 文件（如 SRV113）是否有类似的跨子类型 fallback 逻辑
- 补充单元测试覆盖 SRV117 子类型行的 markinId 生成逻辑
- 确认后端 ComTransactionMarkInComponent L97 的「非空即跳过」逻辑是否符合预期（防止重复创建）