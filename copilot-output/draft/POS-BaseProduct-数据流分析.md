# POS BaseProduct 页面数据流向分析

> 分析对象：`packages/Opus/Pages/Process/POS/BaseProduct`
> 对比对象：`packages/Opus/NewBusiness/ManualUnderwriting`
> 重点：`utils/transConvert/mappings` 目录的作用与必要性

---

## 1. 结论先行（TL;DR）

- POS BaseProduct 和 ManualUnderwriting **拿数据的入口是一样的**：都是外层流程框架（BPM/Envoy）把 `taskDetail` + `businessData` 作为 props 传进页面，页面内部再触发一次 `getTask` 类接口把业务数据灌进 DVA。
- 两者的区别不在"怎么拿数据"，而在于**拿到数据之后要不要再做一层"结构转换"**：
  - **ManualUnderwriting**：后端 BO 结构和前端 UI 结构基本是"一一对应"的，所以只需要一个通用函数 `convert_businessDataBEToFE` 做字段级别的轻量转换（改日期格式、补默认值等），转换规则是**命令式、写死在一个文件里**的。
  - **POS BaseProduct**：一个任务里的 `transactionType`（交易类型，如 SRV001/SRV009/SRV115…）有 13+ 种，**每种交易类型对应的 BO 结构完全不同**，但页面组件只有一套，必须先把 13 种不同形状的 BO 数据"收敛"成同一套 UI 数据结构，组件才能复用。于是就诞生了 `transConvert` 这套**声明式、按交易类型分文件注册**的映射引擎，`mappings/transactionType/srv*.ts` 就是"第 13 份坐标转换表"。
- 所以 `mappings` 目录不是额外发明的复杂度，而是"一套 UI 组件要同时服务 13 种不同形状的后端数据"这个业务约束倒逼出来的方案。理解了这一点，再看目录结构和 `engine.ts` 就会清晰很多。

---

## 2. 两个页面的数据来源对比

### 2.1 ManualUnderwriting（简单模式）

```
BPM/Envoy 外层框架
   │  taskDetail + businessData（props）
   ▼
Navigator/CaseTaskDetail/Provider.tsx
   │  调用 getTask({ taskId }) → remoteGetTaskDetail.ts
   ▼
Entry.tsx
   │  convert_businessDataBEToFE({ requestData: businessData }, tenant.region())
   │  —— 一次性、命令式的字段转换（日期格式化、补默认值等）
   ▼
index.tsx
   │  useInitBusinessData / useUpdateBusinessData → dispatch 到 DVA
   ▼
各业务组件
   │  直接从 DVA state 读字段渲染
```

关键点：**只有一种数据形状**，所以一个转换函数就能搞定，不需要按类型查表。

### 2.2 POS BaseProduct（复杂模式）

```
BPM/Envoy 外层框架
   │  taskDetail + businessData（props，和 ManualUnderwriting 完全一样）
   ▼
index.tsx
   │  合并 taskDetail + businessData 为 newBusinessData
   │  dispatch 约 20 个初始化 action（namespace: opusGeneralPOSController）
   ▼
_models/reducers/saveProcessData.ts   ← 【BO → UI 转换发生在这里】
   │  对每一笔交易（comTransactionData 数组里的每一项）：
   │    1. 取出 transactionTypeCode（如 'SRV009'）
   │    2. boToUi(data, { convertType: 'transactionType', code: 'SRV009' })
   │       —— 去 registry 里查 SRV009 对应的映射规则表
   │       —— 查 enabledCodes 白名单（灰度开关，没在名单里就直接用原始 BO 兜底）
   │       —— 执行 beforeBoToUi 钩子 → 按规则表逐字段转换 → 执行 afterBoToUi 钩子
   │    3. 转换结果写入 comTransactionDataUI 字段（和原始 comTransactionData 并存）
   │    4. normalizeData() 做实体归一化，存进 DVA
   ▼
page/index.tsx 及各业务组件
   │  读 comTransactionDataUI（统一结构），不用关心背后是哪个 SRV 类型
   ▼
（用户编辑、提交时）
_models/effects/getDataForSubmit.ts   ← 【UI → BO 转换发生在这里，方向相反】
   │  uiToBo(claimData, { convertType: 'transactionType', code: txCode })
   │  —— 用同一张规则表反向执行，把 UI 结构还原成后端需要的 BO 结构
   ▼
提交接口
```

关键点：**同一批组件要服务 13+ 种形状各异的 BO 数据**，所以中间必须插入一层"按 code 查表 + 执行规则"的转换引擎，而不能像 ManualUnderwriting 那样写一个固定函数了事。

---

## 3. 为什么 ManualUnderwriting 不需要这套东西，POS 需要？

| 维度 | ManualUnderwriting | POS BaseProduct |
|---|---|---|
| 业务场景 | 新单核保（Underwriting），一个 Task 对应一种业务流程 | 保全（Policy Alteration Service），一个 Task 里可以包含多笔、多种交易类型 |
| 后端 BO 结构 | 相对固定，一种 schema | 每种 `transactionTypeCode`（SRV001/SRV009/.../SRV127）对应完全不同的 BO 字段结构 |
| 前端 UI 组件 | 为这一种业务流程定制 | 必须是**一套通用组件**渲染所有交易类型（否则 13 种类型要写 13 套页面） |
| 转换方式 | 命令式单函数 `convert_businessDataBEToFE` | 声明式规则表，按 `code` 注册、按 `code` 查找 |
| 新增一种类型的成本 | 不适用（场景本身不会"新增类型"） | 只需在 `mappings/transactionType/` 下新增一个 `srvXXX.ts` 文件 + 注册到 `registry.ts`，不用改引擎和组件 |

一句话总结：**ManualUnderwriting 是"一种数据形状 → 一套组件"，POS 是"N 种数据形状 → 一套组件"，多出来的这个"N → 1"的归一化工作，就是 `transConvert` 引擎存在的意义。**

---

## 4. `transConvert` 引擎内部结构详解

目录：`utils/transConvert/`

```
transConvert/
├── index.ts          # 对外导出 boToUi / uiToBo
├── engine.ts          # 核心执行引擎（~560 行）
├── types.ts           # 规则类型定义（~466 行，含大量注释）
├── registry.ts         # 两级注册表：convertType → code → mapping
├── enabledCodes.ts      # 灰度白名单
└── mappings/
    └── transactionType/
        ├── srv001.ts
        ├── srv002.ts
        ├── srv009.ts
        ├── srv015.ts
        ├── srv030.ts
        ├── srv113.ts
        ├── srv114.ts
        ├── srv115.ts
        ├── srv116.ts
        ├── srv117.ts
        ├── srv123.ts
        ├── srv124.ts
        └── srv127.ts
```

### 4.1 两级查表（`convertType` → `code`）

- `convertType` 目前只有一种取值：`'transactionType'`（为未来扩展预留，比如以后可能按产品类型再加一个维度）。
- `code` 是具体的交易类型码，如 `'SRV009'`。
- `registry.ts` 维护的就是 `Map<convertType, Map<code, TransactionMapping>>`，调用 `boToUi(data, { convertType, code })` 时先按这两层 key 找到对应的映射配置。

### 4.2 灰度开关 `enabledCodes.ts`

- 一个白名单数组，只有在名单里的 `code` 才会真正走新的映射引擎。
- 不在名单里的交易类型会直接把原始 BO 数据当作兜底结果使用（不转换，等价于旧逻辑）。
- 这是一个典型的"渐进式迁移/灰度发布"设计：可以一个 SRV 类型一个 SRV 类型地接入新引擎，不用一次性全量切换，降低风险。

### 4.3 七种规则类型（`types.ts`）

每个 `srvXXX.ts` 文件本质上是一张"字段对照表"，由若干条规则组成，规则类型共 7 种：

| 规则类型 | 作用 | 使用频率 |
|---|---|---|
| `take` | 直接取某个路径的值，双向对称（BO→UI 读哪个字段，UI→BO 就写回哪个字段），**推荐规则，覆盖约 95% 场景** | 最高 |
| `copy` | 整体拷贝一个对象/数组，不做字段级加工 | 较高 |
| `const` | 写死一个常量值 | 中 |
| `map` | 按一个枚举映射表做值转换（如 code→label） | 中 |
| `array` | 对数组每一项应用子规则（用于列表型字段） | 中 |
| `compute` | 需要计算的派生字段（如拼接、算金额） | 较低 |
| `scope` | 切换当前处理的数据作用域（见下文） | 较低 |

规则是**方向无关（direction-neutral）**的：同一条 `take` 规则，`boToUi` 执行时是"从 BO 读、往 UI 写"，`uiToBo` 执行时是"从 UI 读、往 BO 写"，不需要为两个方向各写一套规则，这是这套引擎最核心的设计，避免了规则重复维护、BO/UI 字段漂移不同步的问题。

### 4.4 作用域（Scope）系统

- 默认作用域是 `comTransactionData`（原始 BO 数据所在的字段）。
- 部分复杂映射会在 BO 和 UI 之间切换作用域，例如同时操作 `comTransactionDataUI`（转换后的 UI 数据）和 `comTransactionData`（原始 BO 数据），用于那些 UI 展示需要但 BO 原始结构里没有直接对应字段的情况。

### 4.5 钩子（Hooks）—— 复杂逻辑的逃生舱

对于无法用声明式规则表达的逻辑（比如从多个候选人里选出"当前客户"、构建多层嵌套结构、按规则拆分证件信息），`TransactionMapping` 提供了四个钩子：

- `beforeBoToUi` / `afterBoToUi`：BO→UI 转换前后各跑一段命令式代码
- `beforeUiToBo` / `afterUiToBo`：UI→BO 转换前后各跑一段命令式代码

例如 `srv115.ts`（FATCA/CRS 申报）用钩子处理嵌套结构拼装、证件信息分区、实体类型判定等逻辑；而 `srv009.ts`（受益人变更）完全不需要钩子，纯 `take` 规则就能描述清楚——这也说明了规则表的设计初衷：**简单场景声明式搞定，复杂场景留个口子写代码，而不是把所有逻辑都塞进规则 DSL 里。**

### 4.6 容错设计

`saveProcessData.ts` 和 `getDataForSubmit.ts` 里调用 `boToUi`/`uiToBo` 都包在 try/catch 里：转换失败不会让整个 reducer/effect 崩溃，而是**降级为使用原始数据**（BO→UI 失败就直接显示原始 BO 字段，UI→BO 失败就按旧逻辑提交），保证单个交易类型的映射 bug 不会拖垮整个页面。

---

## 5. 两个方向的转换分别发生在哪里

### 5.1 加载时：BO → UI

文件：`_models/reducers/saveProcessData.ts`

```ts
// 核心调用（简化示意，实际约在 269-280 行）
const uiData = boToUi(rawBoData, {
  convertType: 'transactionType',
  code: transactionTypeCode, // 如 'SRV009'
});
// 写入 comTransactionDataUI，和原始 comTransactionData 并存
```

- 对 `comTransactionData` 数组里的**每一笔交易**单独跑一次转换（因为每笔交易的 `transactionTypeCode` 可能不同）。
- 转换结果不覆盖原始 BO 数据，而是新开一个字段 `comTransactionDataUI` 存放，原始数据仍然保留——这样即使 UI 转换有问题，也还能追溯到后端原始返回。
- 之后用 `normalizeData()` 对数据做实体归一化（normalizr 风格），方便按 id 索引、避免深层嵌套更新的性能问题。

### 5.2 提交时：UI → BO

文件：`_models/effects/getDataForSubmit.ts`

```ts
// 核心调用（简化示意，实际约在 237-243 行）
const boData = uiToBo(uiClaimData, {
  convertType: 'transactionType',
  code: txCode,
});
```

- 用**同一张**映射规则表反向执行：规则里是 `take: { bo: 'xxx.yyy', ui: 'aaa.bbb' }` 这种双字段路径定义，`uiToBo` 时就是从 `ui` 路径读、往 `bo` 路径写。
- 这正是"方向无关规则"设计的价值所在：新增/修改一个字段映射，只需要改一处配置，不用在 boToUi 和 uiToBo 两处分别维护，天然保证双向一致。

---

## 6. 关键文件速查表

| 文件 | 作用 |
|---|---|
| [index.tsx](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/index.tsx) | POS 页面入口，接收 `taskDetail`+`businessData`，dispatch ~20 个初始化 action |
| [transConvert/engine.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/engine.ts) | 映射引擎核心：`boToUi()`/`uiToBo()` 入口、规则执行、作用域解析 |
| [transConvert/types.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/types.ts) | 规则类型定义：7 种规则 + 作用域等 |
| [transConvert/registry.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/registry.ts) | 两级注册表，注册全部 13 个 SRV 映射 |
| [transConvert/enabledCodes.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/enabledCodes.ts) | 灰度白名单，控制哪些 SRV 类型启用新引擎 |
| [_models/reducers/saveProcessData.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/_models/reducers/saveProcessData.ts) | 加载时执行 BO→UI 转换（第 269-280 行附近） |
| [_models/effects/getDataForSubmit.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/_models/effects/getDataForSubmit.ts) | 提交时执行 UI→BO 转换（第 237-243 行附近） |
| [mappings/transactionType/srv009.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/mappings/transactionType/srv009.ts) | 简单映射范例：纯 `take` 规则，无钩子 |
| [mappings/transactionType/srv115.ts](/Users/226838/Documents/company/opus-ui/packages/Opus/Pages/Process/POS/BaseProduct/utils/transConvert/mappings/transactionType/srv115.ts) | 复杂映射范例：大量使用钩子处理嵌套结构 |
| [NewBusiness/ManualUnderwriting/Entry.tsx](/Users/226838/Documents/company/opus-ui/packages/Opus/NewBusiness/ManualUnderwriting/Entry.tsx) | 对比参照：ManualUnderwriting 的单函数转换方式 |

---

## 7. 给后续维护者的建议

1. **看一个具体 SRV 类型的数据流，只需要看三个文件**：`registry.ts`（确认它注册了）→ `enabledCodes.ts`（确认它启用了）→ `mappings/transactionType/srvXXX.ts`（看具体规则），不需要通读整个 `engine.ts`。
2. **新增一种交易类型支持**，只需要新增一个 `srvXXX.ts` 并注册，不需要碰 `engine.ts`/`saveProcessData.ts`/`getDataForSubmit.ts`——这是这套设计对"开闭原则"的体现。
3. **排查某个字段转换不对**，优先看对应 `srvXXX.ts` 里有没有 `take`/`map`/`compute` 规则命中该字段；如果规则表里找不到对应逻辑，再去看有没有 `beforeBoToUi`/`afterBoToUi` 等钩子在二次加工。
4. **如果某个 SRV 类型表现"好像没转换"**，先检查 `enabledCodes.ts` 白名单里是否包含该 code——很可能是灰度没开，走的是兜底原始 BO 数据。
