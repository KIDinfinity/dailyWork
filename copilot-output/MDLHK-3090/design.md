# MDLHK-3090 Story Design

## 1. 需求分析

### 业务背景 (Business Context)
MDLHK-3090（"[fwdctc] [Internal] Add parameter for auto pending"，O/S premium）复用 PH 区域 PHOWB-5690 已验证的 `TPL_PARAM_GEN` 模板机制，在 HK 区域为 Envoy pending memo code `!042`（O/S Premium 相关）实现自动挂起备注的参数化自动填充。

根据 Jira 评论（Edward Ou, AI Design / AI Development）记录的已确认方案：
1. Envoy 为 `!042` 配置 `TPL_PARAM_GEN` 模板，占位符为
   `{policyCurrency}{outstandingPremiumAmount}{paymentModeEn/Zh}{paymentMethodEn/Zh}{paidToDateEn/Zh}`。
2. Envoy 新增 `evy_cfg_business_operation(getMemoRemarkParam, BIZ002)` → `http://pos/rpc/pos/memo/getMemoRemarkParam`。
3. Envoy 侧 `ResolveMemoRemarkRequest` 增加 `policyNo` 字段；`TPL_PARAM_GEN` 返回空 `bizData` 时 remark 置空（降级处理）。
4. POS 新增 API `/rpc/pos/memo/getMemoRemarkParam`：按 页面 snapshot（dc mainPage）→ `srv_tx_com_transaction_data` → C360 snapshot 的优先级取值并格式化（PTD 按 `Asia/Hong_Kong` 时区；Outstanding = `discount0 ? balance : net`，再减 contract+misc suspense，Levy 不扣）。
5. venus-c360 无需改动：复用已有 `/api/client/policy360/getFullPolicyDetail`（`requestMode=snapshot`, `requestType=P`，需 `policyNo+companyCode`）读取 `cus_360_snapshot_unified`。
6. **UI（本次开发范围）**：`!042` 选中且关联多个 policy 时，提示 `'Cannot auto generate remark since multiple policy related.'`，不发起自动解析请求。

**后端状态**：pos + venus-envoy 已完成开发并验证（分支 `feature-copilot/MDLHK-3090/memo-remark-param`，已推送至 sit 基线，envoy 测试 6/6、pos 测试 44/44 通过）。**Venus-UI / venus-misc / venus-c360 未在该轮开发范围内**。

**本轮任务范围**：在 **opus-ui**（HK POS 前端）侧集成已上线的 `/api/evy/memo/resolveMemoRemark` 接口，在 POS Memo 区块为 `!042` 等 memo code 选中后自动解析并预填 SubRemark，同时处理多 policy 选中时的提示场景。

### 验收标准 (Acceptance Criteria)
- **AC-1**：在 opus-ui 的 POS Memo（`PendingMemo/index.tsx` → `PosMemoSection`）流程中，当用户选择的 memo code 命中 `TPL_PARAM_GEN` 模板（如 `!042`）时，调用 `/api/evy/memo/resolveMemoRemark` 接口解析备注。
- **AC-2**：接口请求携带：`caseNo`、`businessNo`、`businessCode`、`memoCode`、`reasonCode`、`policyNo`（Envoy 侧已在 `ResolveMemoRemarkRequest` 增加 `policyNo` 字段，用于定位具体保单）。
- **AC-3**：接口返回 `resultData.resolvedRemark` 回填到 SubRemark 字段（`pendingMemoList{0}_pendingMemoSubInfoList{0}_subRemark`）。
- **AC-4**：SubRemark 字段保持可编辑，用户可在自动填充后手动覆盖。
- **AC-5**：若当前 reason 选中的 `policyNo` 为多个保单（多选），则不发起解析请求，并提示文案 `'Cannot auto generate remark since multiple policy related.'`（置于 SubRemark 区域或作为 toast/inline 提示，具体展现形式沿用项目现有 `LabelTip`/错误提示模式）。
- **AC-6**：接口调用失败或返回异常（`success=false` / `resultData` 为空）时，不清空已有 SubRemark 内容，静默降级，不阻塞用户继续操作。
- **AC-7**：仅对返回 `resolvedRemark` 的场景做覆盖式回填；非 `TPL_PARAM_GEN` memo code 维持现有逻辑不变（不发起该接口调用）。

### 技术约束 (Technical Constraints)
- API endpoint：`POST /api/evy/memo/resolveMemoRemark`（venus-envoy，已上线，Venus-UI 侧已接入，HK POS/opus-ui 侧待接入）。
- opus-ui 当前 `src/services/envoyMemoControllerService.ts` **尚未包含** `resolveMemoRemark` 方法（仅 Venus-UI 对应文件已有），需要在 opus-ui 中新增。
- 参考实现：
  - 接口 service 定义参考 `Venus-UI/src/services/envoyMemoControllerService.ts` 的 `resolveMemoRemark`（纯 POST + body 透传，无特殊 cache 配置）。
  - 调用时机 / payload 组装 / response 处理参考 `Venus-UI/packages/BPM/src/pages/Envoy/_models/effects/resolveMemoRemark.ts`：
    - 仅在当前 reason 的 `displayConfig.pendingMemo.children.memoRemark` 可见，且已有 `pendingMemoSubInfoList` 时才触发。
    - 从 state 中取 `businessNo`、`caseNo`、`businessCode`（opus-ui 对应为 `state.envoyController.businessNo` / `caseNo`；`businessCode` 来源需在 opus-ui 侧确认，Venus-UI 取自 `state.processTask.getTask.businessCode`，opus-ui 需要找等价来源或由后端按 POS 场景固定）。
    - 返回成功后，把 `resultData.resolvedRemark` 写入 SubRemark 对应路径，并触发字段校验（`validateFields`）。
  - opus-ui POS 侧多了 `policyNo`（多选保单）与 单 policyNo 的区分，是 Venus-UI（非 POS）流程没有的新增条件（AC-5）。
- opus-ui POS Memo 组件结构（`PendingMemo/PosMemoSection/`）：
  - `index.tsx`（`PosMemoSection` context，`handlePosMemoCodeChange` 统一处理 memo code 切换）。
  - `Fields/MemoCode.tsx`、`Fields/SubRemark.tsx`、`Fields/PolicyNo.tsx` 等受控字段组件，均通过 `usePosMemo()` 访问共享 context。
  - memo code 切换已有 `handlePreselectMemoChange` hook（`useHandleChangePreselectMemoChangeCallback`），新逻辑应在此处或 `PosMemoSection/index.tsx` 的 `handlePosMemoCodeChange` 中以副作用形式接入，避免侵入 UI 展示组件。

### 依赖关系 (Dependencies)
- **前置依赖**：PHOWB-5690 验证的 `TPL_PARAM_GEN` 机制（已上线）；MDLHK-3090 后端 `pos` + `venus-envoy` 改动（已完成，在 sit 基线）。
- **关联模块**：
  - `opus-ui/packages/Opus/Modules/Envoy/Components/PendingMemo/` — 本次改动的前端入口。
  - `opus-ui/src/services/envoyMemoControllerService.ts` — 需新增 `resolveMemoRemark` service 方法。
  - venus-envoy `/api/evy/memo/resolveMemoRemark` — 已上线的后端接口（本次仅消费，不改动后端）。
- **范围外（不在本次改动）**：venus-envoy / pos 后端逻辑、venus-misc 字典、venus-c360、Venus-UI（非 POS）侧的改造（已完成或不涉及）。

---

## 2. 修改方案

### 影响范围 (Affected Modules)
| 模块路径 | 改动类型 | 说明 |
|---|---|---|
| `opus-ui/src/services/envoyMemoControllerService.ts` | 新增 | 新增 `resolveMemoRemark` POST 方法，对齐 Venus-UI 的实现签名。 |
| `opus-ui/packages/Opus/Modules/Envoy/Components/PendingMemo/PosMemoSection/index.tsx` | 修改 | 在 `handlePosMemoCodeChange` 中，memo code 变化后判断是否需要触发解析：多 policy 选中则提示并跳过；否则调用 `resolveMemoRemark` 并回填 SubRemark。 |
| `opus-ui/packages/Opus/Modules/Envoy/Components/PendingMemo/PosMemoSection/Fields/SubRemark.tsx` | 可能微调 | 如需展示“多 policy 不可自动生成”提示，复用现有 `LabelTip` 展示方式。 |
| `opus-ui/packages/BPM/src/pages/Envoy/_models/effects/` | 新增 | 新增 `resolveMemoRemark` effect（或等价 hook 内联 `call`），封装接口调用 + state 写回逻辑，供 POS 流程复用。 |
| `opus-ui/packages/BPM/src/pages/Envoy/_models/reducers/` | 复用 | 复用既有 `saveReasonMemoCode` / 直接通过 `saveReasonMemoCode(['pendingMemoList{0}_pendingMemoSubInfoList{0}_subRemark'], value)` 回填，无需新增 reducer。 |

### 具体改动 (Specific Changes)

#### 2.1 核心逻辑流（POS / opus-ui 场景）
```
用户在 PosMemoSection 中选择 Memo Code（Fields.MemoCode -> handlePosMemoCodeChange）
  → 现有逻辑：handlePreselectMemoChange(value) 完成 memo 基础信息联动
  → 新增：判断当前 reason.policyNo 是否为多个保单
      → 是：不调用接口；在 SubRemark 区域提示 'Cannot auto generate remark since multiple policy related.'
      → 否（单一 policyNo 或未选）：
          → 组装参数 { caseNo, businessNo, businessCode, memoCode: value, reasonCode: reason.reasonCode, policyNo }
          → 调用 resolveMemoRemark(params)
          → 成功且 resultData.resolvedRemark 存在 → 回填 SubRemark
          → 失败 / 无 resolvedRemark → 不覆盖现有 SubRemark，静默降级
```

#### 2.2 代码修改要点

**a. 新增 service 方法**（`opus-ui/src/services/envoyMemoControllerService.ts`）：
```typescript
export async function resolveMemoRemark(params?: any, option?: any): Promise<any> {
  return request(`/api/evy/memo/resolveMemoRemark`, {
    ...option,
    method: 'POST',
    body: params,
  });
}
```
并加入默认导出对象。

**b. `PosMemoSection/index.tsx` 的 `handlePosMemoCodeChange` 扩展**：
```typescript
const handlePosMemoCodeChange = async (value: string) => {
  if (value === currentMemoCode) return;
  if (!value) { /* 现有清空逻辑保持不变 */ return; }
  await handlePreselectMemoChange(value);

  // 新增：解析 memo remark（多 policy 场景跳过并提示）
  dispatch({
    type: 'envoyController/resolveMemoRemark',
    payload: {
      memoCode: value,
      reasonCode: reason?.reasonCode,
      groupId: reason?.groupId,
      dataId: reason?.id,
      policyNo: reason?.policyNo,
    },
  });
};
```

**c. 新增 effect**（`_models/effects/resolveMemoRemark.ts`，对齐 Venus-UI 实现并补充多 policy 判断）：
```typescript
function* resolveMemoRemarkEffect({ payload }: any, { call, select, put }: any) {
  const { memoCode, reasonCode, groupId, dataId, policyNo } = payload;

  const isMultiplePolicy = Array.isArray(policyNo) && policyNo.length > 1;
  if (isMultiplePolicy) {
    yield put({
      type: 'saveReasonMemoRemark',
      payload: {
        groupId,
        dataId,
        name: 'pendingMemoList{0}_pendingMemoSubInfoList{0}_subRemark',
        value: '', // 或按 UI 需要展示提示语
      },
    });
    // 触发提示文案展示（具体机制按现有 errorInfo / LabelTip 模式接入）
    return;
  }

  const caseNo = yield select((state: any) => state.envoyController?.caseNo) || '';
  const businessNo = yield select((state: any) => state.envoyController?.businessNo) || '';
  const businessCode = /* 确认 opus-ui 对应来源 */ '';

  const response = yield call(resolveMemoRemark, {
    caseNo, businessNo, businessCode, memoCode, reasonCode,
    policyNo: Array.isArray(policyNo) ? policyNo[0] : policyNo,
  });

  if (response?.success && response?.resultData) {
    yield put({
      type: 'saveReasonMemoRemark',
      payload: {
        groupId,
        dataId,
        name: 'pendingMemoList{0}_pendingMemoSubInfoList{0}_subRemark',
        value: response.resultData.resolvedRemark || '',
      },
    });
  }
}
```

#### 2.3 API 调用契约（消费方视角）
| 字段 | 类型 | 说明 |
|---|---|---|
| caseNo | string | case 编号 |
| businessNo | string | 业务号 |
| businessCode | string | POS 场景固定值，需与后端/BA 确认具体取值（对应 `BIZ002` 配置） |
| memoCode | string | 选中的 memo code（如 `!042`） |
| reasonCode | string? | pending reason code |
| policyNo | string | 单一保单号（Envoy `ResolveMemoRemarkRequest` 新增字段） |

**响应重点字段**：
| 字段 | 用途 |
|---|---|
| success | 是否成功 |
| resultData.resolvedRemark | 自动填充到 SubRemark |

---

## 3. 风险评估

### 主要风险 (Key Risks)

| 风险项 | 等级 | 描述 | 缓解措施 |
|---|---|---|---|
| businessCode 取值不明确 | 高 | opus-ui（POS）场景下无 `processTask.getTask.businessCode` 等价状态，需确认固定值或新来源。 | 开发前与后端/BA 确认 POS 场景下传参方式；若后端按 memo code 自动匹配 `BIZ002`，前端可留空或传固定值。 |
| 多 policy 判定时机 | 中 | `policyNo` 字段为数组（多选），需要在 memo code 切换时读取最新值，注意与 `handlePreselectMemoChange` 执行顺序的时序问题。 | 在 `handlePosMemoCodeChange` 中於基础信息联动完成后再读取 `reason.policyNo` 最新值触发解析。 |
| 提示文案展示位置未定 | 低 | AC-5 的提示文案在 UI 上的具体呈现方式（inline tip / toast）尚未与设计稿确认。 | 复用现有 `LabelTip` 组件风格，置于 SubRemark 字段下方，与现有错误提示保持一致。 |
| 接口调用时机与现有字段清空逻辑冲突 | 中 | `saveReasonMemoCode` 在 memo code 变化时会清空 `subRemark`（见 reducer 逻辑），需确保解析结果在清空之后再写入，避免被覆盖。 | effect 中确保 `resolveMemoRemark` 的 `put` 在 `handlePreselectMemoChange` 完成之后执行（现有 await 顺序已保证）。 |
| 非 POS 分支不受影响 | 低 | 本次改动仅限 `isPos` 分支（`PosMemoSection`），需确认不影响非 POS（`memoList`）分支的既有逻辑。 | 新增代码仅挂载在 `PosMemoSection` 相关文件中，不触碰 `index.tsx` 中 `!isPos` 分支。 |

### 边缘情况 (Edge Cases)
- **memo code 非 TPL_PARAM_GEN 模板**：接口可能仍返回成功但 `resolvedRemark` 为空或原样返回 — 由后端模板判断决定，前端按返回值直接回填（为空则置空）。
- **用户切换 Memo Code 后又切回**：按当前 reducer 逻辑，切换 memo code 会清空 `subRemark`，再次触发解析会重新填充，覆盖用户此前手动输入——与现有行为一致，符合预期。
- **policyNo 为空**：POS 场景下若尚未选择任何 policy，不应发起解析请求（视为单选为 0 的特殊情况，等同不满足触发条件）。
- **接口报错 / 超时**：不清空已有 SubRemark，不阻塞保存操作。
- **快速连续切换 memo code**：可能产生竞态（上一次请求晚于当前请求返回），后续可考虑加入请求序号/AbortController 防护（本次先以简单实现为主，列为后续优化项）。

---
*设计文档已根据 MDLHK-3090 Jira 评论（Edward Ou, AI Design / AI Development）及 opus-ui / Venus-UI 代码库现状修订。*

---

## 4. 实现落地记录 (Implementation Notes)

本次已在 `opus-ui` 仓库（分支 `feature/MDLHK-3090_frank_addParamForEnvoy`）完成以下改动：

| 文件 | 改动 |
|---|---|
| `src/services/envoyMemoControllerService.ts` | 新增 `resolveMemoRemark` service 方法（对齐 Venus-UI 实现签名）。 |
| `packages/BPM/src/pages/Envoy/_models/effects/resolveMemoRemark.ts` | 新增 effect：多 policy 选中时写入 `subRemarkWarning` 并跳过调用；单 policy/无 policy 时调用 `resolveMemoRemark` 接口，成功且 `resolvedRemark` 非空时回填 SubRemark 并触发字段校验。 |
| `packages/BPM/src/pages/Envoy/_models/effects/effects.ts` | 注册新 effect。 |
| `packages/Opus/Modules/Envoy/Components/PendingMemo/PosMemoSection/index.tsx` | `handlePosMemoCodeChange` 在 `handlePreselectMemoChange` 完成后派发 `envoyController/resolveMemoRemark`；清空 memo code 分支一并清空 `subRemarkWarning`；新增 `subRemarkWarningMsg` 并通过 context 暴露。 |
| `packages/Opus/Modules/Envoy/Components/PendingMemo/PosMemoSection/Fields/SubRemark.tsx` | 复用 `LabelTip` 展示 `subRemarkWarningMsg`（仅在无校验错误时展示，避免与 `subRemarkErrMsg` 同时出现）。 |

**复用的既有机制**：
- `saveReasonMemoRemark` reducer（已存在，通用的 `{groupId, dataId, name, value}` 路径写入）复用于回填 `subRemark` 与写入/清空 `subRemarkWarning`，未新增 reducer。
- `businessCode` 取自 `state.processTask?.getTask?.businessCode`，与 opus-ui 既有 `getEnvoyInfo.ts` effect 取值方式一致。

**尚未覆盖 / 后续确认项**：
- `MULTIPLE_POLICY_WARNING` 文案暂为硬编码英文（与 Jira 描述一致），zh-HK 文案待 BA 确认后可替换为字典驱动（`formatMessageApi`）。
- 未做请求竞态保护（快速切换 memo code 时的 AbortController），已在风险评估中列为后续优化项。
- 本次未修改 `venus-envoy` / `pos` 后端，均复用已上线接口。
