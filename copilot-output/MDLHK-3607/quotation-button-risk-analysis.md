# Quotation Button 移至 SinglePolicyPaymentMode 风险分析

> 关联 Story: MDLHK-3607  
> 日期: 2026-12-14  
> 变更: 将 quotation 按钮从 `ExpandableCardForTrans` header 移至 `SinglePolicyPaymentMode` 的 `EffectiveDateOfChange` 右侧

---

## 1. 变更概述

- **原位置**: `ExpandableCardForTrans` 组件 header 右侧（与 ReAssessment 按钮并列），作用于整个 TransactionInformation 卡片
- **新位置**: `SinglePolicyPaymentMode` → `Section(BillingPaymentMode)` 内，`EffectiveDateOfChange` 字段右侧，栅格布局 span=3, order=3
- **触发逻辑不变**: 点击后 dispatch `updateChangeOfBillingDetails` effect，用当前 New Payment Mode + Effective Date of Change 请求 `getPaymentModeDetail` 接口，返回金额写入 `paymentModePolicies`

---

## 2. 风险清单

### 🔴 风险 1: 多保单场景 (MultiPolicyPaymentMode) 缺少 Quotation 按钮

| 项目 | 内容 |
|------|------|
| **严重程度** | 🔴 CRITICAL |
| **概率** | 中 |
| **描述** | 当前 `ExpandableCardForTrans` 的 quotation 按钮作用于整个 TransactionInformation 卡片（单保单和多保单都可用）。移至 `SinglePolicyPaymentMode` 后，**多保单场景 (`MultiPolicyPaymentMode`) 将失去 quotation 按钮**。 |
| **影响** | 多保单场景下用户无法点击 Update/Quotation 刷新金额，`needUpdateBilling` flag 无法清除，submit 被永久拦截。 |
| **缓解措施** | 需要在 `MultiPolicyPaymentMode` 或 `PaymentModePolicies` 中也添加 quotation 按钮，或保留 `ExpandableCardForTrans` 中的按钮作为 fallback。 |
| **建议** | 确认 MDLHK-3607 需求范围是否覆盖多保单场景。若覆盖，需同步修改 `MultiPolicyPaymentMode`。 |

### 🟡 风险 2: FixedFieldLayout 对非 Field 子元素的渲染行为

| 项目 | 内容 |
|------|------|
| **严重程度** | 🟡 MEDIUM |
| **概率** | 低 |
| **描述** | `FixedFieldLayout` 对没有 `displayName` 的子元素（如 `<Col>` 包裹的 Button）使用 `React.cloneElement(child, {})` 直接渲染。当前代码逻辑支持此行为（见 `FixedFieldLayout.tsx:189`），但该路径并非主要设计意图，未来 `FixedFieldLayout` 重构时可能被忽略。 |
| **影响** | 按钮可能不渲染或布局异常。 |
| **缓解措施** | 在 `FixedFieldLayout` 相关改动时关注此使用方式；或改用 `actionComponent` prop（需修改 `Section` 组件透传）。 |
| **验证方式** | 本地启动后确认按钮在 EffectiveDateOfChange 右侧正常显示，栅格布局正确。 |

### 🟡 风险 3: 按钮在非 SRV002 场景下的显隐

| 项目 | 内容 |
|------|------|
| **严重程度** | 🟡 MEDIUM |
| **概率** | 低 |
| **描述** | 原 `ExpandableCardForTrans` 中 quotation 按钮通过 `showUpdate={editable && transactionTypeCode === 'SRV002'}` 控制显隐。新位置在 `SinglePolicyPaymentMode` 中仅通过 `editable` 控制（`{editable && <Col>...}`），**未检查 `transactionTypeCode === 'SRV002'`**。 |
| **影响** | 若非 SRV002 的 transaction type 也渲染了 `SinglePolicyPaymentMode`，quotation 按钮可能在不该出现时出现。 |
| **缓解措施** | 当前 `ChangeOfBillingDetails` 入口已检查 `transactionTypeCode !== 'SRV002'` 时 return null（见 `ChangeOfBillingDetails/index.tsx:52`），因此 `SinglePolicyPaymentMode` 只在 SRV002 下渲染。但若未来入口逻辑变更，需同步关注。 |
| **建议** | 可考虑在 `SinglePolicyPaymentMode` 中也加入 `transactionTypeCode` 判断作为防御性编程。 |

### ⚪ 风险 4: 按钮与 Form.Item 的 label 占位

| 项目 | 内容 |
|------|------|
| **严重程度** | ⚪ LOW |
| **概率** | 中 |
| **描述** | 按钮使用 `<Form.Item label="&nbsp;">` 来与其他 Form.Item 字段保持垂直对齐（label 行高度一致）。`&nbsp;` 作为不可见占位符，在不同浏览器/字体下可能有微小高度差异。 |
| **影响** | 按钮与其他字段可能有 1-2px 的垂直偏移。 |
| **缓解措施** | 视觉验证通过即可；若偏移明显，可改用 CSS 调整 margin/padding。 |

### ⚪ 风险 5: loadingUpdateBilling 状态共享

| 项目 | 内容 |
|------|------|
| **严重程度** | ⚪ LOW |
| **概率** | 低 |
| **描述** | `loadingUpdateBilling` 从 DVA store 全局读取。若未来有其他组件同时触发 `updateChangeOfBillingDetails`，按钮 loading 状态可能被意外共享。 |
| **影响** | 按钮 loading 状态显示异常（多个按钮同时 spinning）。 |
| **缓解措施** | 当前只有一处调用 `updateChangeOfBillingDetails`，风险极低。若未来扩展，可考虑使用局部 loading state。 |

---

## 3. 建议

1. **【高优先】确认多保单场景**: 与 PM/BA 确认 MDLHK-3607 是否覆盖多保单，若覆盖则需同步修改 `MultiPolicyPaymentMode`。
2. **【中优先】保留 ExpandableCardForTrans 按钮**: 作为过渡方案，可暂时保留 `ExpandableCardForTrans` 中的 quotation 按钮（或改为 `showUpdate={false}` 注释掉），待多保单方案确认后再清理。
3. **【低优先】防御性 transactionTypeCode 检查**: 在 `SinglePolicyPaymentMode` 中加入 `transactionTypeCode === 'SRV002'` 判断。

---

## 4. 验证清单

- [ ] 单保单 + SRV002: quotation 按钮在 EffectiveDateOfChange 右侧显示，点击后调用接口并刷新金额
- [ ] 单保单 + SRV002: 按钮 loading 状态正常（接口请求中显示 spinning）
- [ ] 单保单 + 非 SRV002: 整个 ChangeOfBillingDetails 不渲染（入口已拦截）
- [ ] 多保单 + SRV002: 确认 quotation 按钮是否仍可用（当前缺失，见风险 1）
- [ ] 只读模式 (editable=false): 按钮不显示
- [ ] 栅格布局: 按钮 span=3，与 EffectiveDateOfChange 在同一行，order=3 在 date picker 之后
- [ ] 响应式: xs/sm/md/lg/xl/xxl 各断点下布局正常
