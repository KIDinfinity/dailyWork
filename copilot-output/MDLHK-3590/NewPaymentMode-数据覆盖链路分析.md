# NewPaymentMode 数据被覆盖的完整链路分析

## 问题描述

`getTask` 接口返回的 `comTransactionDataUI.newPaymentMode` 值为 `"M"`（Monthly），但页面最终展示的是 `"H"`（Half-yearly）。

**根因**：`saveProcessData` reducer 中的 `boToUi` 转换引擎会**清空** `comTransactionDataUI` 并从 `comTransactionData`（BO 侧）重新派生，而后端返回的 BO 侧 `policyInfoChangeList[0].policyPayMode` 值为 `"H"`，与 UI 侧的 `"M"` 不一致。

---

## 完整数据流转链路

### 阶段 0：getTask 返回的原始数据

```json
{
  "transactionTypes": [{
    "transactionTypeCode": "SRV002",
    "comTransactionData": {
      "policyInfoChangeList": [{
        "policyPayMode": "H",       // ← BO 侧：H (Half-yearly)
        "renewalPayType": "D",
        "applicableList": [{ "companyCode": "2", "policyId": "42000122" }],
        ...
      }]
    },
    "comTransactionDataUI": {
      "newPaymentMode": "M",        // ← UI 侧：M (Monthly)  ← 后端写入，但会被覆盖！
      "newPaymentMethod": "D",
      "paymentModePolicies": [...],
      "bankAutopaySection": {...},
      ...
    }
  }]
}
```

**关键矛盾**：`comTransactionData.policyInfoChangeList[0].policyPayMode = "H"` 与 `comTransactionDataUI.newPaymentMode = "M"` 不一致。

---

### 阶段 1：getPosSnapshot / getCaseDetails → dispatch saveProcessData

**文件**: `packages/Opus/Pages/Process/POS/BaseProduct/_models/effects/getPosSnapshot.ts`（或 `getCaseDetails.ts`）

```ts
// getPosSnapshot.ts 第 35 行
const businessData = resultData.businessData;  // ← 包含完整的 transactionTypes 数组
yield put({ type: 'saveProcessData', payload: businessData });
```

此时 `payload` 就是 `getTask` 返回的 `resultData.businessData`，包含完整的 `transactionTypes[0].comTransactionData` 和 `transactionTypes[0].comTransactionDataUI`。

---

### 阶段 2：saveProcessData reducer 入口

**文件**: `packages/Opus/Pages/Process/POS/BaseProduct/_models/reducers/saveProcessData.ts`

```ts
// 第 169 行
export default (state: any, { payload }: any) => {
  const newData = lodash.cloneDeep(payload);  // ← 深拷贝，此时 newData 同时包含 comTransactionData 和 comTransactionDataUI
  ...
```

此时 `newData.transactionTypes[0]` 中：
- `comTransactionData.policyInfoChangeList[0].policyPayMode` = `"H"`
- `comTransactionDataUI.newPaymentMode` = `"M"`

---

### 阶段 3：boToUi 转换（关键覆盖点）

**文件**: `packages/Opus/Pages/Process/POS/BaseProduct/_models/reducers/saveProcessData.ts` 第 212 行

```ts
convertedData = boToUi(newData, {
  convertType: 'transactionType',
  code: txCodeForConvert,  // 'SRV002'
});
```

#### 3.1 引擎入口

**文件**: `packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/engine.ts`

```ts
// 第 425 行 convert() 函数
function convert(root: any, request: string | ConvertRequest, direction: Direction): any {
  const mapping = getMapping(code, convertType);  // 获取 SRV002 的 mapping
  ...
  const target = lodash.cloneDeep(afterBefore);   // 深拷贝入参
```

此时 `target` 中 `comTransactionDataUI.newPaymentMode` 仍然是 `"M"`。

#### 3.2 确定 scope 路径

SRV002 mapping 的 scope 配置（`srv002.ts` 第 661 行）：

```ts
scope: { boToUi: 'comTransactionDataUI', uiToBo: 'comTransactionData' },
```

- **写侧**（`resolveScopePath`，`direction='boToUi'`）→ `scope[direction]` = `scope['boToUi']` = **`'comTransactionDataUI'`**
- **读侧**（`resolveSourceScopePath`，`direction='boToUi'`）→ `scope[opposite]` = `scope['uiToBo']` = **`'comTransactionData'`**

#### 3.3 🔴 清空 comTransactionDataUI（覆盖发生点）

**文件**: `engine.ts` 第 488-494 行

```ts
// BO→UI：写侧（UI 节点）每次转换都重置为空对象，丢弃入参中已有的 UI 数据，
// 保证 UI 结果完全由 BO 派生，避免残留旧值。
if (sourceScope && direction === 'boToUi') {
  const txItem = resolveTxItem(target, mapping.transactionTypeCode);
  lodash.set(txItem, scopePath, {});   // ← 🔴 将 comTransactionDataUI 设为 {}
  targetScope = resolveScope(target, mapping, direction);
}
```

**执行后**：`target.transactionTypes[0].comTransactionDataUI` = `{}`（空对象）

**`newPaymentMode: "M"` 在此处被丢弃！**

#### 3.4 从 BO 重新派生 UI

**文件**: `engine.ts` 第 495 行

```ts
if (sourceScope && targetScope) {
  runRules(sourceScope, targetScope, parsedRules, mapping, direction, root);
}
```

- `sourceScope` = `comTransactionData`（读侧，包含 `policyInfoChangeList[0].policyPayMode = "H"`）
- `targetScope` = `comTransactionDataUI`（写侧，当前为 `{}`）

#### 3.5 执行 newPaymentMode 的 take 规则

**文件**: `srv002.ts` 第 808-814 行

```ts
// B2. 平铺字段：新缴费方式 / 缴费方式（各保单一致，取第一个）
{
  type: 'take',
  side: 'bo',
  ui: 'newPaymentMode',
  bo: 'policyInfoChangeList[0].policyPayMode',
  from: 'policyInfoChangeList[0].policyPayMode',
  to: 'newPaymentMode',
},
```

`take` 规则执行逻辑（`engine.ts` `applyTakeRule` 第 220-230 行）：

```ts
// 无 each：标量搬运
const readPath = from || to;   // 'policyInfoChangeList[0].policyPayMode'
const writePath = to || from;  // 'newPaymentMode'
const value = lodash.get(source, readPath);  // source = comTransactionData
// value = "H"
lodash.set(target, writePath, value);  // target.comTransactionDataUI.newPaymentMode = "H"
```

**执行后**：`comTransactionDataUI.newPaymentMode` = **`"H"`**

---

### 阶段 4：normalizeData 归一化

**文件**: `saveProcessData.ts` 第 220 行

```ts
const normalized = normalizeData(convertedData);
```

`normalizeData` 使用 `normalizr` 将 `transactionTypes` 数组按 `id` 提取到 `entities.transactionTypesMap` 中，`comTransactionDataUI` 随 entity 一起移动，值不变。

---

### 阶段 5：buildComTransactionDataUI 合并

**文件**: `saveProcessData.ts` 第 234 行

```ts
const comTransactionDataUI = buildComTransactionDataUI(convertedData, newData, state);
```

SRV002 不在 `isSectionedTx` 列表中（只有 `SRV030/SRV001/SRV116/SRV115`），走非分区交易分支：

```ts
if (!isSectionedTx) {
  const engineUI = tx?.comTransactionDataUI || {};  // ← 取 boToUi 产出的 UI（newPaymentMode = "H"）
  return {
    ...prev,           // 上一份 state 的 comTransactionDataUI
    ...engineUI,       // boToUi 产出的 UI 覆盖
    clientSelection: { ... },
    ...
  };
}
```

`engineUI.newPaymentMode = "H"` 覆盖了 `prev` 中可能存在的旧值。

---

### 阶段 6：写入 entity

**文件**: `saveProcessData.ts` 第 240 行

```ts
if (nextTransaction) {
  nextTransaction.comTransactionDataUI = comTransactionDataUI;
}
```

最终 `entities.transactionTypesMap[id].comTransactionDataUI.newPaymentMode` = **`"H"`**。

---

### 阶段 7：组件读取

**文件**: `NewPaymentMode.tsx`

组件通过 `FormSection` / `ElementConfig` 机制从 DVA store 中读取 `comTransactionDataUI.newPaymentMode`，此时值为 `"H"`，所以页面展示 Half-yearly。

---

## 数据流转总图

```mermaid
flowchart TD
    subgraph "阶段0: getTask 返回"
        A["comTransactionDataUI.newPaymentMode = 'M'<br/>comTransactionData.policyInfoChangeList[0].policyPayMode = 'H'"]
    end

    subgraph "阶段1: effect dispatch"
        B["getPosSnapshot / getCaseDetails<br/>→ dispatch saveProcessData(payload)"]
    end

    subgraph "阶段2: reducer 入口"
        C["newData = cloneDeep(payload)<br/>两套数据都还在"]
    end

    subgraph "阶段3: boToUi 转换 🔴"
        D["engine.ts:488<br/>lodash.set(txItem, 'comTransactionDataUI', {})<br/>🔴 newPaymentMode='M' 被清空！"]
        E["engine.ts:495 runRules()<br/>读 comTransactionData<br/>写 comTransactionDataUI"]
        F["srv002.ts:808 take 规则<br/>from: policyInfoChangeList[0].policyPayMode = 'H'<br/>to: newPaymentMode<br/>🔴 newPaymentMode 被设为 'H'"]
    end

    subgraph "阶段4-6: 后续处理"
        G["normalizeData → entities 归一化"]
        H["buildComTransactionDataUI → 合并 engineUI"]
        I["写入 entities.transactionTypesMap[id].comTransactionDataUI"]
    end

    subgraph "阶段7: 组件渲染"
        J["NewPaymentMode.tsx<br/>读取 comTransactionDataUI.newPaymentMode<br/>展示: 'H' (Half-yearly)"]
    end

    A --> B --> C --> D --> E --> F --> G --> H --> I --> J

    style D fill:#ff6b6b,color:#fff
    style F fill:#ff6b6b,color:#fff
```

---

## 根因总结

| 步骤 | 位置 | 发生了什么 |
|---|---|---|
| 后端返回 | `getTask` response | `comTransactionDataUI.newPaymentMode = "M"`，`comTransactionData.policyPayMode = "H"` — **数据不一致** |
| 🔴 清空 UI | `engine.ts:488-494` | `boToUi` 引擎将 `comTransactionDataUI` 重置为 `{}`，**丢弃了后端的 `"M"`** |
| 🔴 重新派生 | `srv002.ts:808-814` | `take` 规则从 `policyInfoChangeList[0].policyPayMode` 读取 `"H"`，写入 `newPaymentMode` |

**结论**：这不是前端 bug，而是**后端数据不一致**导致的问题。`boToUi` 引擎的设计原则是「BO（`comTransactionData`）是唯一真相源」，UI 侧数据（`comTransactionDataUI`）完全由 BO 派生。后端在 `comTransactionDataUI` 中写入的 `"M"` 会被引擎清空并重新从 BO 计算，而 BO 中的 `policyPayMode` 是 `"H"`。

---

## 修复方向

1. **后端修复（推荐）**：确保 `comTransactionData.policyInfoChangeList[0].policyPayMode` 的值与业务预期一致（应为 `"M"` 而非 `"H"`），因为前端以 BO 侧为唯一数据源。

2. **前端兜底（不推荐）**：如果后端短期内无法修复，可以在 SRV002 mapping 的 `beforeBoToUi` hook 中将 `comTransactionDataUI.newPaymentMode` 的值回写到 `comTransactionData.policyInfoChangeList[0].policyPayMode`，但这会破坏「BO 是唯一真相源」的设计原则。

---

## 涉及的关键文件

| 文件 | 作用 |
|---|---|
| `packages/Opus/.../BaseProduct/_models/effects/getPosSnapshot.ts` | 从 getTask 获取 businessData，dispatch saveProcessData |
| `packages/Opus/.../BaseProduct/_models/effects/getCaseDetails.ts` | 从 getCaseDetail 获取 businessData，dispatch saveProcessData |
| `packages/Opus/.../BaseProduct/_models/reducers/saveProcessData.ts` | 核心 reducer：调用 boToUi → normalizeData → buildComTransactionDataUI |
| `packages/Opus/.../BaseProduct/utils/transConvert/engine.ts` | boToUi 转换引擎：清空 comTransactionDataUI + 执行规则 |
| `packages/Opus/.../BaseProduct/utils/transConvert/mappings/transactionType/srv002.ts` | SRV002 mapping：定义 newPaymentMode 的 take 规则 |
| `packages/Opus/.../BaseProduct/utils/normalizrUtils.ts` | normalizeData：将 transactionTypes 归一化到 entities |
| `packages/Opus/.../BaseProduct/_models/state/index.ts` | comTransactionDataUIInit 初始结构定义 |
| `packages/Opus/.../ChangeOfBillingDetails/PaymentMode/Section/Fields/NewPaymentMode.tsx` | 最终渲染组件 |
