# CaseDecision/Pending `decisionReasonList` 数据丢失分析

## 0. 摘要（TL;DR）

- **现象**：`getTask` 接口返回 `businessData.transactionTypes[0].decisionReasonList` 中有 2 条记录，但 [CaseDecision/Pending/index.tsx](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/CaseDecision/Pending/index.tsx) 通过 `ns.entities?.transactionTypesMap?.[transactionType]?.decisionReasonList` 读到的只有 1 条。
- **根因**：[saveProcessData.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/_models/reducers/saveProcessData.ts) 中的 `groupDecisionReasonList()` 会按 `groupId` 对原始 `decisionReasonList` 做 `lodash.groupBy` 合并；本次两条原始记录（`reasonCode: '!091'` 与 `reasonCode: '!058'`）的 `groupId` 完全相同，被合并成了一行，仅保留了 `items[0]`（即 `!091`）的字段。
- **结论**：不是数据丢失/请求问题，是"按 `groupId` 合并"的既有设计逻辑在本条数据上生效，导致同组内第二条 `reasonCode` 的专属字段被覆盖。是否合理取决于业务预期（同 `groupId` 是否本就该合并展示为一行）。

## 1. 背景

用户反馈：同一个 `transactionType` 下，接口返回的 `decisionReasonList` 有 2 条数据，但页面组件 `connect` 读取到的只有 1 条。排查入口为 [CaseDecision/Pending/index.tsx:91](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/CaseDecision/Pending/index.tsx)：

```ts
decisionReasonList:
  ns.entities?.transactionTypesMap?.[transactionType]?.decisionReasonList ?? [],
```

排查数据来源为 [getTask.json](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/CaseDecision/Pending/getTask.json)（mock/实际 getTask 响应）。

## 2. 数据流路径

```
getTask 接口响应
  └─ resultData.businessData.transactionTypes[0].decisionReasonList （原始 2 条）
       │
       ▼
dva effect 派发 saveProcessData（newData = businessData）
       │
       ▼
reducer: saveProcessData.ts
  ├─ groupDecisionReasonList(tx.decisionReasonList)   ← 按 groupId 合并（本次 2→1 的根因）
  ├─ boToUi(newData, ...)                              ← BO→UI 转换
  └─ normalizeData(convertedData)                       ← 归一化写入 entities.transactionTypesMap
       │
       ▼
state[NAMESPACE].entities.transactionTypesMap[transactionType].decisionReasonList （合并后 1 条）
       │
       ▼
CaseDecision/Pending/index.tsx 的 connect() 读取展示
```

另有一条独立链路（本次问题未涉及，仅供参考）：
[getCaseDecisionPendingList.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/_models/effects/getCaseDecisionPendingList.ts) 通过 `findEnvoyReasonInfo` 接口单独拉取 pending reason，经 [saveCaseDecisionPendingList.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/_models/reducers/saveCaseDecisionPendingList.ts) 写入同一个 `decisionReasonList` 字段。两条链路写入的是同一个 store 位置，需注意触发顺序与覆盖关系，但与本次"2 条变 1 条"现象无关。

## 3. 根因代码定位

### 3.1 原始数据（[getTask.json](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/CaseDecision/Pending/getTask.json)）

`businessData.transactionTypes[0].decisionReasonList` 含 2 条记录：

| reasonCode | groupId | policyId |
|---|---|---|
| `!091` | `9bb610eb-34dd-417a-9256-a561b07fa5e1` | `42045988` |
| `!058` | `9bb610eb-34dd-417a-9256-a561b07fa5e1` | `42045988` |

两条记录的 `groupId` **完全相同**。

### 3.2 合并逻辑（[saveProcessData.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/_models/reducers/saveProcessData.ts)）

```ts
// Transform a flat per-policyNo decisionReasonList (server format) into grouped UI format.
// Entries sharing the same non-empty groupId are merged into a single row with multiple policyNos.
function groupDecisionReasonList(rawList: any[]): any[] {
  if (!Array.isArray(rawList) || rawList.length === 0) return rawList;
  const result = [];
  Object.values(lodash.groupBy(rawList, 'groupId')).forEach((items: any[]) => {
    result.push({
      ...items[0],
      policyId: items?.flatMap?.((item: any) => item.policyId).filter(Boolean) || [],
    });
  });
  return result;
}

// 对 transactionTypes 中的 decisionReasonList 按 groupId 进行分组
if (lodash.some(newData?.transactionTypes, (tx: any) => tx?.decisionReasonList?.length)) {
  newData.transactionTypes = newData?.transactionTypes.map((tx: any) => {
    if (tx?.decisionReasonList?.length) {
      return {
        ...tx,
        decisionReasonList: groupDecisionReasonList(tx.decisionReasonList),
      };
    }
    return tx;
  });
}
```

设计意图：同一 `groupId` 下的多条记录（通常代表"同一个 reason 适用于多个保单号"）应合并为一行，并把各条的 `policyId` 汇总成数组；`groupId` 为空/不同的记录各自独立成行。

**问题**：合并时只保留了 `items[0]`（排序后的第一条）的其余字段（`reasonCode`、`reasonDescription`、`letterDisplayDescription` 等），`items[1..n]` 除 `policyId` 外的字段全部被丢弃。当两条记录本意是"同一 pending 下的两个不同 reasonCode"而非"同一 reasonCode 的多保单"时，会出现 `reasonCode` 等关键信息丢失，表现为"2 条变 1 条"。

## 4. 影响范围

- 仅影响 `saveProcessData` 归一化之后、经 `entities.transactionTypesMap[*].decisionReasonList` 展示/使用的场景，包括：
  - [CaseDecision/Pending/index.tsx](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/CaseDecision/Pending/index.tsx) 页面渲染
  - [ReasonItem.tsx](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/CaseDecision/Pending/ReasonItem.tsx) 字段展示/编辑
  - [getDataForSubmit.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/_models/effects/getDataForSubmit.ts) 提交数据拼装（若基于合并后的列表提交，回传后端的 `reasonCode` 数量也会少于原始）
- 不影响 `getCaseDecisionPendingList` / `findEnvoyReasonInfo` 那条独立链路的数据（它不经过 `groupDecisionReasonList`）。

## 5. 待确认问题（需与业务/后端确认）

1. 后端下发的 `groupId` 是否应该按"同一个 pending 事件"赋值，而不是按"同一保单号"赋值？如果两条记录确实是两个独立 reasonCode，是否本就不应该共享 `groupId`？【需求侧确认，当前判断为假设】
2. 若"同 `groupId` 合并为一行、仅展示一个 reasonCode"是预期行为（例如 UI 上一行只能对应一个 reasonCode，多保单共享同一原因），则当前实现符合设计，无需改动。
3. 若"同 `groupId` 下存在多个 reasonCode 都需要展示"，则 `groupDecisionReasonList` 需要调整为：保留每个 `groupId` 下所有不同 `reasonCode` 的信息（例如改为按 `(groupId, reasonCode)` 复合键分组，或在合并行内用数组承载多个 reasonCode）。

## 6. 建议的下一步（二选一，取决于第 5 节结论）

- **方案 A（后端修正数据）**：确认 `groupId` 生成规则，确保"需要分别展示的 reasonCode"不共享同一个 `groupId`。前端逻辑不变。
- **方案 B（前端调整合并粒度）**：将 `groupDecisionReasonList` 的分组键从单一 `groupId` 改为 `groupId + reasonCode`（或在 `groupId` 相同但 `reasonCode` 不同时不合并），从而保证不同 `reasonCode` 不被互相覆盖，仅合并同一 `reasonCode` 下的多保单号。

两种方案都不在本次分析范围内直接实施，待确认后再评估改动点与回归范围（涉及 [saveProcessData.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/_models/reducers/saveProcessData.ts) 的提交/保存链路，需同步检查 [getDataForSubmit.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/_models/effects/getDataForSubmit.ts) 中是否有反向转换逻辑依赖当前合并格式）。
