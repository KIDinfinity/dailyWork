# NewPaymentMode 字段数据溯源分析

## 概述

`NewPaymentMode` 是 POS BaseProduct 中「ChangeOfBillingDetails → PaymentMode」模块下的一个字段组件，渲染为一个 RadioGroup（单选按钮组），用于选择新的支付方式。

**文件路径**: `packages/Opus/Pages/Process/POS/BaseProduct/SectionComponents/TransactionInformation/ChangeOfBillingDetails/PaymentMode/Section/Fields/NewPaymentMode.tsx`

---

## 一、字段渲染的两个数据源

该组件依赖两个数据源：

| 数据 | 来源 | 用途 |
|---|---|---|
| **下拉选项列表** (`dicts`) | `getDrowDownList('Dropdown_POS_PayMode')` → `window.dictionary` | 渲染 RadioGroup 的可选项 |
| **companyCodes** | `useGetRegistrationPolicy()` → DVA store `opusGeneralPOSController.processData.registrationCompanyList` | 决定是否过滤掉 `Half-yearly` 选项 |

---

## 二、链路 1：下拉选项（`Dropdown_POS_PayMode`）

### 调用链

```
NewPaymentMode.tsx
  └─ getDrowDownList(config['x-dict']?.dictTypeCode)   // 'Dropdown_POS_PayMode'
       └─ src/utils/locales/getDrowDownList.ts → getList({ typeCode })
            └─ 读取 window.dictionary[`${typeCode}_${companyCode}`]
               │  或 window.dictionary[typeCode]（无 companyCode 时回退）
               │
               └─ window.dictionary 由以下入口写入：
                    │
                    ├─【登录后】prepareLoginedDictionary()
                    │    └─ src/components/Tenant/prepareDictionary.ts
                    │         └─ getDropdownDictionary({ companyCode })
                    │              └─ src/components/Tenant/remote/getDropdownDictionary.ts
                    │                   └─ POST /api/misc/dictionary/getDropdownDictionary
                    │                        body: { companyCode }
                    │                        (companyCode 来自 currentUser.companyCode)
                    │
                    └─【登录页】prepareDictionary()
                         └─ getLoginLabelDictionary() → 仅登录页使用
```

### 关键接口

| 项目 | 详情 |
|---|---|
| **接口路径** | `POST /api/misc/dictionary/getDropdownDictionary` |
| **入参** | `{ companyCode }` — 当前登录用户的 companyCode |
| **返回** | 以 `dictTypeCode_companyCode` 为 key 的字典对象 |
| **存储位置** | `window.dictionary`（全局变量） |
| **缓存策略** | 优先从 `sessionStorage`（key: `DICTIONARY_{region}`）读取，未命中才请求接口 |

### 字典 key 的拼接规则

在 `getDrowDownList.ts` 的 `getList()` 中，优先使用 `{typeCode}_{companyCode}` 作为 key 查找字典：

```ts
const datas = dictionary?.[`${typeCode}_${companyCode}`] || dictionary?.[typeCode];
```

其中 `companyCode` 的取值优先级为：

1. `window.history.state.companyCode`
2. `taskDetail.companyCode`
3. `CaseCategoryMapping(taskDetail)` 映射结果
4. `caseDetail.companyCode`
5. `CaseCategoryMapping(caseDetail)` 映射结果

---

## 三、链路 2：companyCodes（`registrationCompanyList`）

### 调用链

```
NewPaymentMode.tsx
  └─ useGetRegistrationPolicy()
       └─ packages/Opus/.../BaseProduct/_hooks/useGetRegistrationPolicy.ts
            └─ useSelector(state => state.opusGeneralPOSController.processData.registrationCompanyList)
                 │
                 └─ processData.registrationCompanyList 由以下两个入口写入：
                      │
                      ├─【主流程】getCaseDetails effect
                      │    └─ packages/Opus/.../BaseProduct/_models/effects/getCaseDetails.ts
                      │         └─ POST /api/navigator/cases/getCaseDetail
                      │              └─ 返回 resultData.businessData
                      │                   └─ dispatch saveProcessData → 写入 processData
                      │
                      └─【快照回读】getPosSnapshot effect
                           └─ packages/Opus/.../BaseProduct/_models/effects/getPosSnapshot.ts
                                ├─ POST /api/bpm/process/getLastManualTaskId (获取 taskId)
                                └─ POST /api/navigator/task/getTask
                                     └─ 返回 resultData.businessData
                                          └─ dispatch saveProcessData → 写入 processData
```

### 关键接口

| 项目 | 详情 |
|---|---|
| **接口路径（主）** | `POST /api/navigator/cases/getCaseDetail` |
| **接口路径（快照）** | `POST /api/navigator/task/getTask` |
| **数据字段** | `resultData.businessData.registrationCompanyList` |
| **数据格式** | 逗号分隔字符串，如 `"2,5"` |
| **DVA namespace** | `opusGeneralPOSController` |
| **加工方式** | `useGetRegistrationPolicy` 中通过 `splitList()` 切割为数组 `['2', '5']` |

### splitList 逻辑

```ts
const splitList = (value: any): string[] =>
  String(formUtils.queryValue(value) || '')
    .split(',')
    .map((code: string) => code.trim())
    .filter(Boolean);
```

---

## 四、数据流转总图

```mermaid
flowchart TD
    subgraph 后端接口
        A1["POST /api/misc/dictionary/getDropdownDictionary<br/>(入参: companyCode)"]
        A2["POST /api/navigator/cases/getCaseDetail<br/>或 POST /api/navigator/task/getTask"]
    end

    subgraph 全局存储
        B1["window.dictionary<br/>(key: Dropdown_POS_PayMode_2 等)"]
        B2["DVA store: opusGeneralPOSController<br/>.processData.registrationCompanyList<br/>(逗号分隔字符串, 如 '2,5')"]
    end

    subgraph 数据加工
        C1["getDrowDownList('Dropdown_POS_PayMode')<br/>→ 按 companyCode 取对应字典"]
        C2["useGetRegistrationPolicy()<br/>→ splitList() 切割为数组 ['2','5']"]
    end

    subgraph 组件渲染
        D1["dicts: 下拉选项列表"]
        D2["companyCodes: 用于过滤 Half-yearly"]
        D3["FormItemRadioGroup<br/>渲染 NewPaymentMode 字段"]
    end

    A1 --> B1 --> C1 --> D1 --> D3
    A2 --> B2 --> C2 --> D2 --> D3
```

---

## 五、业务逻辑

`NewPaymentMode` 字段的选项来自字典 `Dropdown_POS_PayMode`，但会根据 `registrationCompanyList`（保单所属公司代码）做过滤：

```ts
// 只要有保单的 Company Code 不在 (2,5)，就过滤掉 Half-yearly
const halfYearlyEnabled =
  companyCodes.length > 0 && companyCodes.every((code) => ['2', '5'].includes(code));

const dicts = getDrowDownList(config['x-dict']?.dictTypeCode).filter(
  (item) => halfYearlyEnabled || item.dictCode !== PAYMENT_MODE.HALF_YEARLY
);
```

| 条件 | 结果 |
|---|---|
| 所有保单 Company Code 都在 `['2', '5']` 内 | 保留 `Half-yearly`（半年缴）选项 |
| 存在任意保单 Company Code 不在 `['2', '5']` 内 | 过滤掉 `Half-yearly`，不显示该选项 |

**结论**: 只有 Company 2 和 Company 5 的保单才支持半年缴（Half-yearly）的支付方式。

---

## 六、涉及的关键文件

| 文件 | 作用 |
|---|---|
| `packages/Opus/.../Fields/NewPaymentMode.tsx` | 字段组件本体 |
| `packages/Opus/.../BaseProduct/_hooks/useGetRegistrationPolicy.ts` | 从 DVA store 读取 companyCodes |
| `packages/Opus/.../BaseProduct/activity.config.ts` | 定义 DVA namespace `opusGeneralPOSController` |
| `src/utils/locales/getDrowDownList.ts` | 从 `window.dictionary` 读取下拉选项 |
| `src/components/Tenant/prepareDictionary.ts` | 登录后初始化 `window.dictionary` |
| `src/components/Tenant/remote/getDropdownDictionary.ts` | 调用下拉字典接口 |
| `src/services/miscDictionaryControllerService.ts` | 字典接口定义 (`getDropdownDictionary`) |
| `packages/Opus/.../BaseProduct/_models/effects/getCaseDetails.ts` | 获取案件详情（主流程 processData 来源） |
| `packages/Opus/.../BaseProduct/_models/effects/getPosSnapshot.ts` | 快照回读（备选 processData 来源） |
| `src/services/claimAssessmentControllerService.ts` | 案件接口定义 (`getCaseDetail`) |
| `src/services/navigatorTaskOperationControllerService.ts` | 任务接口定义 (`getTask`) |
