## 改动概览
本次审查针对 MDLHK-3090 的需求实现代码，主要涉及 venus-pos、venus-envoy 及 venus-misc 三个代码库。核心改动如下：

| 代码库 | 主要改动 | 涉及文件 |
|--------|----------|----------|
| venus-pos | 新增 POS 端 API `/rpc/pos/memo/getMemoRemarkParam`，用于获取待缴备注的动态参数（policyCurrency, outstandingPremiumAmount, paymentMode, paymentMethod, paidToDate），支持按页面快照 → DB → C360 快照的优先级取值并格式化 | 新增接口、服务实现类、测试用例 |
| venus-envoy | 1. 新增 `use_dynamic_desc` 字段标记动态描述；<br>2. `resolveMemoRemark` 新增 `use_dynamic_desc='Y'` 时调用 POS 接口填充模板；<br>3. 新增 `PendingMemoDescResolver` 解析器；<br>4. 不同生成流程（批量激活、默认 memo、规则自动生成）接入解析逻辑；<br>5. 新增 liquibase 变更集（memo !042 动态模板配置） | ResolveMemoRemarkRequest, PendingMemoDescResolver, ReasonBatchRequestAssembler, DefaultMemoHandler, liquibase changelogs |
| venus-misc | 新增国际化字典 `MSG_001803` — “Cannot auto generate remark since multiple policy related.” | 新增 liquibase 变更集 |

**审查重点**：
- 动态模板解析链路完整性（envoy → pos 调用、占位符替换、失败降级）
- 多保单场景的阻塞提示逻辑
- 对老接口（非动态 memo）的兼容性
- 业务数据缺失时的空值处理

---

## Findings

### P0 阻断
无 P0 阻断

### P1 重要
| File/Location | Description | AC Reference | Suggested Fix |
|---------------|-------------|--------------|---------------|
| venus-envoy / ReasonBatchRequestAssembler#buildPendingMemoList | 批量激活时，`use_dynamic_desc='Y'` 的 memo 只在 `policyNoList.size() == 1` 时解析动态描述，多保单场景直接跳过填充，导致取得包含未替换占位符（如 `{policyCurrency}...`）的半成品模板被写入 pending memo 的 description。这与多保单应阻塞并给出提示的设计意图不符 | 设计文档第5条：UI 多保单时提示 "Cannot auto generate remark since multiple policy related." | 在多保单场景下，直接终止操作或抛出业务异常（例如提示语对应的错误码），而非跳过解析并保留含占位符的 raw 模板。与 UI 侧配合确保用户看到固定提示而非故障 token |

### P2 建议
| File/Location | Description | AC Reference | Suggested Fix |
|---------------|-------------|--------------|---------------|
| venus-misc / 20261216-01 变更集 | 仅插入 `en-US` 语言的字典消息，未补充 `zh-HK` 及 `zh-CN` 翻译；当前界面可能因缺中文翻译而展示 key 或英文 | 设计文档 P0/P1 开放问题：zh-HK 国际化文案待 BA | 尽快与 BA 确认并补充中文/繁体翻译条目；当下可保留英文，但需明确排期 |
| venus-envoy / PendingMemoDescResolver | POS 接口调用失败时降级为截取模板第一个 `{` 之前的纯文本，此文本通常为 "Premium related | Outstanding premium, of " 这类前缀，业务含义不完整，存在一定误导风险 | 设计文档：无业务数据时返回空串，不返回半填充模板 | 建议将降级策略改为返回空串或明确的占位提示（如 "Remark generation failed"），避免用户误以为数据有效 |

### P3 优化
| File/Location | Description | AC Reference | Suggested Fix |
|---------------|-------------|--------------|---------------|
| venus-pos / getMemoRemarkParam 实现 | 从 C360 快照取值时，paymentMode/paymentMethod 与页面快照取值可能不一致（C360 返回当前值），文档中已标注为开放问题 OQ-1，但代码缺少明显注释或配置开关 | 设计文档：C360 fallback returns current mode/method (OQ-1) | 在对应的 fallback 代码段增加 `// OQ-1: C360 snapshot may return current mode/method instead of at-PTD` 注释，并考虑增加 feature flag 便于将来调整 |

---

## 注意事项
1. **venus-pos 仓库当前位于 unknown 分支**，无法确认其实际改动 diff；审查基于 design 和 dev-notes 文档中描述的 pos 实现逻辑进行。
2. 上线顺序需严格为：先部署 pos，再部署 envoy，并清除 Redis 缓存 `memoByReasonCode` / `memoDropdownByCaseCategoryActkey`，否则前端可能拿到旧描述或缺失新字段。
3. zh-HK 字典文案（Dropdown_POL_PayMode / Dropdown_POS_PaymentMethod）由 BA 待提供，不影响功能正确性，但会影响中文环境的字段展示。
4. 非动态 memo（`use_dynamic_desc != 'Y'`）的处理链路完全不变，回归测试通过。
5. 本次开发范围不包含 Venus-UI、venus-misc 的 UI 多保单拦截组件及 venus-c360，相关代码将在后续迭代中补充。

---

## 结论
**需要修改**：P1 问题（多保单场景下含未解析占位符的模板未被阻断）属于功能性差异，必须修正后方可合入。P2/P3 项可在后续迭代中完善或在关闭前获得 BA 确认。