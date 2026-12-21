# MDLHK-3090: listMemos vs listMemoByCaseCategoryAndActivityKey 接口分析

> 分析日期: 2026-12-16 · 分支: feature/MDLHK-3090_frank_addParamForEnvoy

## 1. 两个接口概览

| 维度 | `GET /api/evy/memo/listMemos` | `POST /api/evy/memo/listMemoByCaseCategoryAndActivityKey` |
|------|------|------|
| **Service 文件** | [envoyMemoControllerService.ts](/Users/226838/Documents/company/opus-ui/src/services/envoyMemoControllerService.ts:47) | [envoyMemoControllerService.ts](/Users/226838/Documents/company/opus-ui/src/services/envoyMemoControllerService.ts:36) |
| **请求方式** | GET (query params) | POST (body) |
| **请求参数** | `reasonCode`, `caseCategory` | `caseCategory`, `activityKey` |
| **缓存** | `localCache: true` | 无缓存 |
| **返回数据** | `PendingMemoConfigVO[]`（按 reasonCode 分组） | `PendingMemoConfigVO[]`（按 caseCategory + activityKey 查询） |
| **调用时机** | 按需（选择 memo 后） | 页面初始化时 |

## 2. 调用链路分析

### 2.1 `listMemoByCaseCategoryAndActivityKey` — 页面初始化加载

```
initEnvoyData (页面入口)
  └─ loadCurrentProcessMemoDropdown effect
       └─ POST /api/evy/memo/listMemoByCaseCategoryAndActivityKey
            params: { caseCategory, activityKey }
       └─ saveCurrentProcessMemoDropdown reducer
            → state.envoyController.currentProcessMemoDropdown
```

**调用位置**: [loadCurrentProcessMemoDropdown.ts](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/_models/effects/loadCurrentProcessMemoDropdown.ts:33)

**触发时机**: 页面初始化时，`initEnvoyData` effect 中 dispatch（[initEnvoyData.ts:22](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/_models/effects/initEnvoyData.ts:22)）

**数据用途**:
- 存入 `state.envoyController.currentProcessMemoDropdown`（原始数组）
- 通过 `useGetCurrentProcessMemoDropdown` hook 转换为 `memoDropdownOptions`（[useGetCurrentProcessMemoDropdown.ts](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/hooks/useGetCurrentProcessMemoDropdown.ts)）
- 在 POS 流程中，`memoDropdownOptions` 传给 `PosMemoSection` 作为 memo 下拉选项（[PendingMemo/index.tsx:276](/Users/226838/Documents/company/opus-ui/packages/Opus/Modules/Envoy/Components/PendingMemo/index.tsx:276)）
- 在 `handlePreselectMemoChange` 中用于获取 `memoDesc`、`memoLocalDescription`、`descEditable` 等字段（[useHandleChangePreselectMemoChangeCallback.ts:40-50](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/hooks/useHandleChangePreselectMemoChangeCallback.ts:40-50)）

**返回字段使用情况**（从 `currentProcessMemoDropdown` 中读取）:
| 字段 | 使用位置 | 用途 |
|------|---------|------|
| `memoCode` | MemoCode 下拉、memo 匹配 | 唯一标识 |
| `memoDesc` | `handlePreselectMemoChange`、`saveReasonMemoCode` | 填充 Pending Description (EN) |
| `memoLocalDescription` | `handlePreselectMemoChange`、`saveReasonMemoCode` | 填充 Pending Description (ZH) |
| `descEditable` | `PosMemoSection` | 控制 Description 字段是否可编辑 |
| `reasonCode` | `useGetCurrentProcessMemoDropdown` | 关联 reason |
| `reasonGroupCode` | `useGetCurrentProcessMemoDropdown` | 关联 reason group |

### 2.2 `listMemos` — 按需加载（选择 memo 后）

```
handlePreselectMemoChange (选择 memo code 后)
  └─ getListMemos effect
       └─ GET /api/evy/memo/listMemos?reasonCode=&caseCategory=
       └─ saveListMemos reducer
            → state.envoyController.listMemos[reasonCode]
```

**调用位置**: [getListMemos.ts](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/_models/effects/getListMemos.ts:47)

**触发时机**: 在 `handlePreselectMemoChange` 中，选择 memo code 后 dispatch（[useHandleChangePreselectMemoChangeCallback.ts:85](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/hooks/useHandleChangePreselectMemoChangeCallback.ts:85)）

**数据用途**:
- 存入 `state.envoyController.listMemos[reasonCode]`（按 reasonCode 分组的数组）
- 在 `saveReasonMemoCode` reducer 中用于 memo 联动：当 memoCode 改变时，从 `listMemos[reasonCode]` 中查找对应 memo 的 `memoDesc`、`memoLocalDescription`、`memoCategory`（[saveReasonMemoCode.ts:31-52](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/_models/reducers/saveReasonMemoCode.ts:31-52)）
- 在 `saveLinkMemoCode` reducer 中用于获取 `memoDesc`（[saveLinkMemoCode.ts:51-52](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/_models/reducers/saveLinkMemoCode.ts:51-52)）
- 在 `getFilterMemoCodeList` 中用于过滤可选的 memo 列表（[getFilterMemoCodeList.ts](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/_utils/getFilterMemoCodeList.ts)）

**返回字段使用情况**（从 `listMemos[reasonCode]` 中读取）:
| 字段 | 使用位置 | 用途 |
|------|---------|------|
| `memoCode` | 排序、过滤、匹配 | 唯一标识 |
| `memoDesc` | `saveReasonMemoCode`、`saveLinkMemoCode` | 填充 Pending Description (EN) |
| `memoLocalDescription` | `saveReasonMemoCode` | 填充 Pending Description (ZH) |
| `memoCategory` | `saveReasonMemoCode` | 设置 memo 分类 |
| `memoSubTypeCodes` | `getListMemos` | 子类型列表 |
| `haveMemoSubType` | `getListMemos` | 是否有子类型 |
| `multiSelect` | `getListMemos` | 是否多选 |

## 3. 关键差异

| 维度 | `listMemos` | `listMemoByCaseCategoryAndActivityKey` |
|------|-------------|----------------------------------------|
| **查询维度** | 按 `reasonCode` + `caseCategory` | 按 `caseCategory` + `activityKey` |
| **数据粒度** | 返回该 reasonCode 下所有 memo 的完整配置 | 返回当前流程可用的 memo 列表 |
| **缓存策略** | `localCache: true`（前端缓存） | 无缓存 |
| **数据存储** | `listMemos[reasonCode]`（按 reasonCode 分组） | `currentProcessMemoDropdown`（全局数组） |
| **POS 流程使用** | 在 `saveReasonMemoCode` reducer 中用于 memo 联动（非 POS 路径） | 在 POS 路径中作为 `memoDropdownOptions` 传入 `PosMemoSection` |

## 4. POS 流程中的实际使用

在 POS（Opus）流程中：

1. **页面初始化**: `loadCurrentProcessMemoDropdown` → `currentProcessMemoDropdown` → `useGetCurrentProcessMemoDropdown` → `memoDropdownOptions`
2. **memoDropdownOptions** 传入 `PosMemoSection`，用于：
   - MemoCode 下拉选项渲染
   - 获取 `descEditable` 控制 Description 字段可编辑性
   - 获取当前选中 memo 的 `memoDesc`、`memoLocalDescription`
3. **选择 memo 后**: `handlePreselectMemoChange` 中会 dispatch `getListMemos`，但 POS 路径下 `saveReasonMemoCode` reducer 中优先使用 `currentProcessMemoDropdown`（而非 `listMemos`）来获取 `memoDesc`（[saveReasonMemoCode.ts:38-40](/Users/226838/Documents/company/opus-ui/packages/BPM/src/pages/Envoy/_models/reducers/saveReasonMemoCode.ts:38-40)）

## 5. MDLHK-3090 相关影响

### 5.1 `useDynamicDesc` 字段

后端 r3 设计在 `PendingMemoConfigVO` 中新增了 `useDynamicDesc` 字段。该字段需要同时出现在两个接口的返回数据中：

- **`listMemoByCaseCategoryAndActivityKey`**: 返回的 `currentProcessMemoDropdown` 中需要包含 `useDynamicDesc`，因为 POS 流程通过 `memoDropdownOptions`（来自此接口）判断是否需要调用 `resolveMemoRemark`
- **`listMemos`**: 返回的 `listMemos[reasonCode]` 中也需要包含 `useDynamicDesc`，因为非 POS 流程的 `saveReasonMemoCode` reducer 从此处读取 memo 配置

### 5.2 当前实现状态

当前 `resolveMemoRemark` effect 在 memo code 改变时被调用（[PosMemoSection/index.tsx:131](/Users/226838/Documents/company/opus-ui/packages/Opus/Modules/Envoy/Components/PendingMemo/PosMemoSection/index.tsx:131)），但**尚未检查 `useDynamicDesc` 标志**。按照设计 r3，应该只在 `useDynamicDesc === 'Y'` 时才调用 `resolveMemoRemark`。

### 5.3 建议

在 `useResolveMemoRemark` hook 或 `PosMemoSection` 中增加 `useDynamicDesc` 检查：

```ts
// 在 PosMemoSection 中
const useDynamicDesc = currentMemo?.useDynamicDesc === 'Y';

// 在 handlePosMemoCodeChange 中
if (useDynamicDesc) {
  await resolveRemark(value);
}
```

同时需要确保 `useGetCurrentProcessMemoDropdown` hook 将 `useDynamicDesc` 字段透传出来。

## 6. 总结

| 结论 | 说明 |
|------|------|
| 两个接口**都在使用** | `listMemoByCaseCategoryAndActivityKey` 用于页面初始化加载 memo 下拉选项；`listMemos` 用于按 reasonCode 获取 memo 详细配置 |
| 数据有**重叠但不冗余** | 两个接口返回相似的数据结构，但查询维度不同、使用场景不同 |
| POS 流程**主要依赖** `listMemoByCaseCategoryAndActivityKey` | `memoDropdownOptions` 来自此接口，用于下拉渲染和字段联动 |
| `listMemos` 在 POS 中**也被调用** | 在 `handlePreselectMemoChange` 中 dispatch，但 POS 路径下 `saveReasonMemoCode` 优先使用 `currentProcessMemoDropdown` |
| MDLHK-3090 需要**两个接口都返回** `useDynamicDesc` | 前端需要从 `memoDropdownOptions`（来自 `listMemoByCaseCategoryAndActivityKey`）中读取此字段来判断是否调用 `resolveMemoRemark` |
