# MDLHK-3563：SRV123 新建 SRV117 行时错误复制 policy 级 markinId 修复方案

## 0. 摘要（TL;DR）

- **目标**：修复 SRV123（CPA）新建 SRV117（change of contact）子类型行时，错误地将同 policy 其他子类型的 `markinId`/`markInId` 复制给 SRV117，导致后端跳过 create markin(607)，LAS 无 change of contact 交易记录。
- **改动范围**：
  1. `srv123.ts` L348-355：metadata 复制列表去掉 `markinId`/`markInId`
  2. `srv123.ts` L344-347：去掉跨子类型 fallback，仅同子类型兜底
  3. `srv123.test.ts`：更新受影响的测试用例预期值
- **关键决策**：每个子类型各自独立调用 create markin（242 / 607），不再共享 markinId
- **最大风险**：旧数据（已错误共享 markinId 的 case）不受影响，仅新 case 生效

---

## 1. 背景与目标

### 背景

S202612110181 case 中，confirm 后 policy 级 `SRV_SUB013` 已有 `markinId=2232700`（调 242 一次）。随后用户修改联系人信息，前端在组装 `SRV117` 子类型行时，通过 fallback 逻辑找到了同 policy 的 `SRV_SUB013` 行，将其 `markinId=2232700` 复制给了新建的 `SRV117` 行。后端 `ComTransactionMarkInComponent` L97 检测到 `markinId` 非空即跳过 create markin，导致 607 从未被调用，LAS 无 change of contact 交易记录。

### 目标

- **用户价值**：确保 change of contact 操作正确生成独立的 markin 交易记录（607），BA 可在 LAS 中查询到联系方式变更
- **业务价值**：修复 `comTransactionData.policyTransactionSubTypeList` 与 `srv_tx_apply_to_policy` 中子类型与 markinId 的一一对应关系，避免统计/核对错误

### 非目标

- 不处理已产生的旧数据（需人工修正）
- 不修改后端 ComTransactionMarkInComponent 逻辑
- 不涉及 C360 缓存时序问题（issue 2，属另一问题）

### 配置化前提

本功能不涉及 FormSection/ElementConfig 配置驱动表单，是纯数据转换逻辑（`uiToBo` mapping）。

### Figma 输入

不涉及 UI 变更，无 Figma 输入。

### 1.6 Story Goal / 交付目标

- **关联 Story**：MDLHK-3563（Jira）
- **交付项清单**：
  - [ ] 修复 `srv123.ts` 中 SRV117 行 metadata 复制逻辑，去掉 `markinId`/`markInId`
  - [ ] 修复 `srv123.ts` 中 fallback 查找逻辑，仅同子类型兜底
  - [ ] 更新 `srv123.test.ts` 中受影响的测试用例
  - [ ] 确保 `npm test -- --testPathPattern="srv123"` 全部通过
- **验收标准（AC）**：
  - AC-001：Given 某 policy 已有 SRV_SUB013 带 markinId=M1，When 用户修改联系人触发 SRV117 新建，Then SRV117 行不包含 markinId/markInId
  - AC-002：Given 某 policy 已有 SRV117 带 markinId=M1（同子类型），When 用户再次修改联系人，Then SRV117 行保留原有 markinId=M1（同子类型兜底生效）
  - AC-003：Given 某 policy 无任何子类型行，When 用户修改联系人触发 SRV117 新建，Then SRV117 行仅含 policyId/companyCode/transactionSubTypeCode，无 markinId
  - AC-004：Given 某 policy 已有 SRV_SUB011 带 externalSeqNo/groupId，When 用户修改联系人触发 SRV117 新建，Then SRV117 行保留 externalSeqNo/groupId，但不含 markinId/markInId
- **完成定义（DoD）**：以上全部 AC 在 verify-loop 中逐条验证通过

---

## 2. 输入信息与假设

### 已知事实

1. 根因定位：`srv123.ts` L337-362 的 `changedPolicies.forEach` 逻辑
2. 证据路径：`packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/mappings/transactionType/srv123.ts`
3. 测试文件：`packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/__tests__/srv123.test.ts`
4. 后端行为：`ComTransactionMarkInComponent` L97 非空即跳过，L194-197 原样搬回

### 缺失信息

1. 【待确认】是否有其他 transaction type mapping 也存在类似问题（如 srv113.ts）
2. 【待确认】旧数据清理计划（DBA 脚本 or 手动）

### 假设

1. 仅 SRV123 存在此问题（基于当前分析范围）
2. 旧数据由运维手动处理，前端不处理历史数据兼容

---

## 3. 现状盘点（基于仓库）

### 技术栈

- React + Umi Max + DVA + Ant Design + Less
- TypeScript

### 可复用模块

- 测试框架：Jest（`srv123.test.ts`）
- 工具函数：lodash（`uniqBy`）

### 相关约束

- `srv123.ts` 是纯函数式数据转换，无副作用
- 测试覆盖较完善（27 个 srv123 测试用例）

### 表单配置链路

不涉及（纯数据转换逻辑）

### Theme & Responsive

不涉及 UI 变更

---

## 4. 总体方案（Architecture & Key Decisions）

### 方案选择

**方案 A（推荐）：仅去掉 markinId/markInId 复制 + 限制 fallback 为同子类型**

- 优点：最小改动，精准修复根因
- 缺点：无

**方案 B：完全去掉 fallback 逻辑**

- 优点：更简单
- 缺点：丢失 externalSeqNo/groupId 等合法 metadata 的保留能力

**选择方案 A**。

### 数据流

```
uiToBo(root, 'SRV123')
  → changedPolicies.forEach()
    → 查找 originalSubtypeList 中同 policy+同 company+同子类型(SRV117) 的行
    → 仅同子类型兜底（不再跨子类型 fallback）
    → 复制 metadata：仅 externalSeqNo, groupId（去掉 markinId, markInId）
    → push 新 SRV117 行
```

### 关键决策记录

| 决策 | 理由 | 影响 |
|------|------|------|
| 去掉 markinId/markInId 复制 | 每个子类型应有独立 markinId，共享会导致后端跳过 create markin | SRV117 不再继承其他子类型的 markinId |
| 限制 fallback 为同子类型 | 跨子类型 fallback 是 markinId 污染的根因 | externalSeqNo/groupId 仅从同子类型继承 |
| 保留 externalSeqNo/groupId 复制 | 这些是业务 metadata，跨子类型共享是合理的 | 不影响现有业务逻辑 |

---

## 5. 路由与页面结构设计

不涉及路由变更。

---

## 6. 组件与模块设计

### 6.1 修改点：`srv123.ts` L337-362

**当前代码（L337-362）：**

```typescript
changedPolicies.forEach((policy: any) => {
    const alreadyExists = policyTransactionSubTypeList.some(
      (item: any) =>
        item?.policyId === policy.policyId &&
        item?.companyCode === policy.companyCode &&
        item?.transactionSubTypeCode === CONTACT_CHANGE_SUBTYPE
    );
    if (alreadyExists) return;

    const policySubtype =
      originalSubtypeList.find(
        (item: any) =>
          item?.policyId === policy.policyId &&
          item?.companyCode === policy.companyCode &&
          item?.transactionSubTypeCode === CONTACT_CHANGE_SUBTYPE
      ) ||
      originalSubtypeList.find(
        (item: any) =>
          item?.policyId === policy.policyId && item?.companyCode === policy.companyCode
      );
    const metadata = ['markinId', 'markInId', 'externalSeqNo', 'groupId'].reduce(
      (result: any, field: string) => {
        const value = policySubtype?.[field];
        if (value !== undefined && value !== null) result[field] = value;
        return result;
      },
      {}
    );

    policyTransactionSubTypeList.push({
      ...metadata,
      policyId: policy.policyId,
      companyCode: policy.companyCode,
      transactionSubTypeCode: CONTACT_CHANGE_SUBTYPE,
    });
  });
```

**修改后代码：**

```typescript
changedPolicies.forEach((policy: any) => {
    const alreadyExists = policyTransactionSubTypeList.some(
      (item: any) =>
        item?.policyId === policy.policyId &&
        item?.companyCode === policy.companyCode &&
        item?.transactionSubTypeCode === CONTACT_CHANGE_SUBTYPE
    );
    if (alreadyExists) return;

    // MDLHK-3563: 仅查找同子类型(SRV117)的已有行作为 metadata 来源，
    // 不再跨子类型 fallback，避免将其他子类型(如 SRV_SUB013)的 markinId 错误复制给 SRV117。
    // 每个子类型应有独立的 markinId，共享会导致后端 ComTransactionMarkInComponent
    // 检测到非空 markinId 后跳过 create markin(607)，LAS 无 change of contact 交易记录。
    const policySubtype = originalSubtypeList.find(
      (item: any) =>
        item?.policyId === policy.policyId &&
        item?.companyCode === policy.companyCode &&
        item?.transactionSubTypeCode === CONTACT_CHANGE_SUBTYPE
    );
    // metadata 仅保留 externalSeqNo/groupId，去掉 markinId/markInId
    const metadata = ['externalSeqNo', 'groupId'].reduce(
      (result: any, field: string) => {
        const value = policySubtype?.[field];
        if (value !== undefined && value !== null) result[field] = value;
        return result;
      },
      {}
    );

    policyTransactionSubTypeList.push({
      ...metadata,
      policyId: policy.policyId,
      companyCode: policy.companyCode,
      transactionSubTypeCode: CONTACT_CHANGE_SUBTYPE,
    });
  });
```

### 6.2 修改点：测试文件 `srv123.test.ts`

需要更新以下测试用例的预期值（去掉 SRV117 行的 `markinId`）：

#### 用例 1：`adds SRV117 for registered policies when %s changes`（L546）

**当前预期（L588-589）：**
```typescript
{
  policyId: 'P1',
  companyCode: '2',
  transactionSubTypeCode: 'SRV117',
  markinId: 'M1',  // ← 应去掉
},
```

**修改后：**
```typescript
{
  policyId: 'P1',
  companyCode: '2',
  transactionSubTypeCode: 'SRV117',
},
```

#### 用例 2：`keeps the original role subtype for every applicable policy and appends SRV117 after it`（L629）

**当前预期（L654）：**
```typescript
{ policyId: 'P1', companyCode: '2', transactionSubTypeCode: 'SRV117', markinId: 'M1' },
```

**修改后：**
```typescript
{ policyId: 'P1', companyCode: '2', transactionSubTypeCode: 'SRV117' },
```

#### 用例 3：`preserves existing subtype metadata and avoids duplicate SRV117 rows`（L731）

此用例中 SRV117 已有 `markinId: 'EXISTING-002-MARK'`（同子类型），修改后应保留（同子类型兜底生效）。

**当前预期（L794-795）：**
```typescript
{
  policyId: 'P1',
  companyCode: '2',
  transactionSubTypeCode: 'SRV117',
  markinId: 'EXISTING-002-MARK',
},
```

**修改后：保持不变**（同子类型兜底，markinId 来自已有的 SRV117 行，合法保留）

---

## 7. 状态管理与数据模型

不涉及状态管理变更。数据模型不变，仅 SRV117 行的 `markinId`/`markInId` 字段不再从其他子类型继承。

---

## 8. API 合约与错误处理

不涉及 API 变更。后端行为不变：`ComTransactionMarkInComponent` 在 `markinId` 为空时正常调用 create markin。

---

## 9. 表单/列表/侧栏等特殊场景

不涉及。

---

## 10. 非功能性

### 性能

无影响（仅去掉两个字段的复制，逻辑更简单）。

### 可观测性

无新增埋点需求。

### i18n

不涉及。

### a11y

不涉及。

### Theme & Responsive

不涉及 UI 变更。

---

## 11. 测试与验证计划（verify-loop）

### AC 逐条验证

#### AC-001：SRV117 不继承其他子类型的 markinId

- **验证方式**：运行测试用例 `adds SRV117 for registered policies when email changes`
- **预期**：SRV117 行不含 `markinId` 字段

#### AC-002：同子类型 SRV117 已有 markinId 时保留

- **验证方式**：运行测试用例 `preserves existing subtype metadata and avoids duplicate SRV117 rows`
- **预期**：SRV117 行保留 `markinId: 'EXISTING-002-MARK'`

#### AC-003：无任何子类型行时 SRV117 不含 markinId

- **验证方式**：运行测试用例 `adds SRV117 for every registered role policy, even without an existing subtype row`
- **预期**：SRV117 行仅含 `policyId/companyCode/transactionSubTypeCode`

#### AC-004：externalSeqNo/groupId 正常保留

- **验证方式**：运行测试用例 `preserves existing subtype metadata and avoids duplicate SRV117 rows`
- **预期**：SRV_SUB011 行保留 `externalSeqNo: 'SEQ-1', groupId: 'GROUP-1'`

### 单元测试

```bash
npm test -- --testPathPattern="srv123"
```

### 构建验证

```bash
npm run build
```

### 手工验证清单

1. CPA case 中 confirm 后修改联系人 → 检查 network 请求中 SRV117 行不含 markinId
2. 同一 case 再次修改联系人 → SRV117 行含上次 create markin 返回的 markinId（同子类型兜底）
3. 检查 LAS 中 change of contact 交易记录（607）正常生成

---

## 12. 风险评估与回滚策略

### 风险列表

| 风险 | 概率 | 影响 | 缓解措施 |
|------|------|------|----------|
| 旧 case 已有错误数据，修改后行为不一致 | 中 | 低 | 仅影响新 case；旧 case 需人工清理 |
| 其他 transaction type 有类似问题 | 低 | 中 | 本次仅修 SRV123，后续排查 |

### 回滚策略

- Git revert 即可回滚
- 无功能开关依赖

---

## 13. 任务拆分

### M1：代码修改

- [ ] **修改 `srv123.ts` L344-362**
  - 产出物：`packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/mappings/transactionType/srv123.ts`
  - 完成标准：去掉跨子类型 fallback，metadata 列表去掉 markinId/markInId
  - 验证方式：代码 review

### M2：测试更新

- [ ] **更新 `srv123.test.ts` 受影响的测试用例**
  - 产出物：`packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/__tests__/srv123.test.ts`
  - 完成标准：所有 srv123 测试通过
  - 验证方式：`npm test -- --testPathPattern="srv123"`

### M3：验证

- [ ] **运行全量 srv123 测试**
  - 验证方式：`npm test -- --testPathPattern="srv123"`
- [ ] **构建验证**
  - 验证方式：`npm run build`
