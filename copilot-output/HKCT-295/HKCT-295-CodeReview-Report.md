# HKCT-295 Code Review Report

**Ticket**: HKCT-295 — Per-variant Summary lookup for HK Decline PH2 Letter  
**File**: `venus-claim-core/.../builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilder.java`  
**Test**: `venus-claim-core/src/test/.../builder/general/parameter/HkClaimDeclinePh2LetterGeneralParameterBuilderTest.java`  
**Review Date**: 2026-12-10  
**Reviewer**: Copilot

---

## 1. Change Sum[HKCT-295-CodeReview-Report.md](HKCT-295-CodeReview-Report.md)mary

Before HKCT-295, all PH2 Decline Letter variants (CFM / TOne / VHIS / Generic / Embrace2) used the same Summary text from `ccm_letter_table_field` queried by `CLAIM_DECLINE_PH2_LETTER` (45 days). After the change, CFM, TOne, and VHIS each query their own `letter_code` row for a variant-specific Summary (60/60/90 days respectively), with a null-safe fallback to the shared row.

### Changed Code (lines 50–53, 75–88)

```java
// New whitelist
private static final Set<String> SUMMARY_BY_LETTER_CODE = ImmutableSet.of(
    CorrespondenceConstant.CLAIM_DECLINE_PH2_CFM,   // "ClaimDeclinePH2CFM"
    CorrespondenceConstant.CLAIM_DECLINE_PH2_TONE,  // "ClaimDeclinePH2TOne"
    CorrespondenceConstant.CLAIM_DECLINE_PH2_VHIS); // "ClaimDeclinePH2VHIS"

// New lookup logic (replaces old single-query approach)
String letterCode = correspondenceInitialBO.getReasonDetailVO().getLetterCode();
CcmLetterTableFieldDO ccmLetterTableFieldDO = null;
if (SUMMARY_BY_LETTER_CODE.contains(letterCode)) {
    ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(letterCode);
}
if (ccmLetterTableFieldDO == null) {
    ccmLetterTableFieldDO = ccmDenyReasonDAO.getSummaryByLetterCode(
        CorrespondenceConstant.HK_CCM_CLAIM_DECLINE_PH2); // "CLAIM_DECLINE_PH2_LETTER"
}
if (ccmLetterTableFieldDO == null) {
    throw new ServiceException(...);
}
```

---

## 2. Findings

### Finding 1 — [MEDIUM] Test assertions are too weak — only check non-null / non-empty

**Location**: `HkClaimDeclinePh2LetterGeneralParameterBuilderTest.java`, all 6 test methods

**Issue**: Every test only asserts `assertNotNull(result)` and `assertFalse(result.isEmpty())`. None of the tests verify the actual **Summary** or **SummaryChi** values in the returned `parameterDataMap`. This means:

- A regression that silently swaps CFM's 60-day text with VHIS's 90-day text would pass all tests.
- A bug where `ccmLetterTableFieldDO.getName()` returns null (and gets set as Summary) would pass all tests.
- The fallback logic could be completely bypassed and the tests would still pass as long as the map is non-empty.

**Recommendation**: Add assertions that extract and verify the actual Summary/SummaryChi values from the result map. For example:

```java
Map<String, Object> result = builder.build(correspondenceInitialBO);
// Extract dsLetterField → dsLetterFieldDt → find Summary/Summary_Chi entries
List<Map<String, String>> fields = (List<Map<String, String>>) 
    ((Map<String, Object>) ((Map<String, Object>) result.get("dsLetterField"))
        .get("dsLetterFieldDt"));
String summary = fields.stream()
    .filter(f -> "Summary".equals(f.get("FieldName")))
    .findFirst().map(f -> f.get("FieldValue")).orElse(null);
assertTrue(summary.contains("60 days")); // for CFM test
```

**Severity**: Medium — the logic is correct but the tests don't actually prove it.

---

### Finding 2 — [LOW] `descriptionData` query uses wrong constant for fallback key

**Location**: `HkClaimDeclinePh2LetterGeneralParameterBuilder.java`, line 90

```java
CcmLetterTableFieldDO descriptionData = ccmDenyReasonDAO.getSummaryByLetterCode(
    CorrespondenceConstant.CLAIM_DECLINE_PH2);  // "ClaimDeclinePH2"
```

**Issue**: The `descriptionData` is queried with `CLAIM_DECLINE_PH2` (`"ClaimDeclinePH2"`), which is a **letterCode** (variant-level), not a `letter_code` column value. Looking at the PH1 equivalent (`HkClaimDeclinePh1LetterGeneralParameterBuilder.java` line 74–75), the PH1 builder also uses `CLAIM_DECLINE_PH1` for description. This is consistent with the existing pattern, but it's worth noting:

- The `ccm_letter_table_field` table's `letter_code` column stores values like `"CLAIM_DECLINE_PH2_LETTER"` (the `HK_CCM_CLAIM_DECLINE_PH2` constant) and `"ClaimDeclinePH2CFM"` (the `CLAIM_DECLINE_PH2_CFM` constant).
- `"ClaimDeclinePH2"` (the `CLAIM_DECLINE_PH2` constant) is a **letterCode** used in `ReasonDetailVO.letterCode`, not necessarily a `letter_code` value in the DB table.
- If there is no row in `ccm_letter_table_field` with `letter_code = 'ClaimDeclinePH2'`, this query returns null, and `descriptionData` will be null.

**Impact**: The `descriptionData` is only used in the `if` block at line 156 (`CLAIM_DECLINE_PH2.equals(letterCode)`), where `descriptionData.getName()` and `descriptionData.getChiName()` are called. If `descriptionData` is null, this will throw a **NullPointerException** for the Generic PH2 variant.

**Recommendation**: Add a null check before using `descriptionData` at line 158–159, or verify that a DB row with `letter_code = 'ClaimDeclinePH2'` always exists in production.

**Severity**: Low — only affects the Generic PH2 variant (`ClaimDeclinePH2`), and only if the DB row is missing. But it's a latent NPE risk.

---

### Finding 3 — [LOW] `DEFAULT` constant is unused

**Location**: `HkClaimDeclinePh2LetterGeneralParameterBuilder.java`, line 35

```java
public static final String DEFAULT = "Default";
```

**Issue**: The `DEFAULT` constant is declared but never referenced anywhere in the class. It appears to be leftover from the PH1 builder (which also has the same unused constant at line 42 of `HkClaimDeclinePh1LetterGeneralParameterBuilder.java`).

**Recommendation**: Remove the unused constant to keep the code clean.

**Severity**: Low — no functional impact, just dead code.

---

### Finding 4 — [LOW] `getBeanKeys()` registers 5 keys but `SUMMARY_BY_LETTER_CODE` only has 3

**Location**: Lines 50–53 vs 56–63

**Issue**: The whitelist `SUMMARY_BY_LETTER_CODE` contains 3 entries (CFM, TOne, VHIS), but `getBeanKeys()` registers 5 keys (CFM, TOne, VHIS, Generic PH2, Embrace2). This is by design — the extra 2 keys (Generic PH2, Embrace2) are non-whitelist variants that always go through the fallback path. However, a future developer adding a new variant to `getBeanKeys()` might forget to also add it to `SUMMARY_BY_LETTER_CODE` if it needs per-variant Summary.

**Recommendation**: Add a comment in `getBeanKeys()` noting which keys are whitelisted for per-variant Summary vs. which always fallback. Alternatively, consider extracting the key list into a shared constant to make the relationship explicit.

**Severity**: Low — maintainability concern only.

---

### Finding 5 — [INFO] No null check on `getReasonDetailVO()` before calling `getLetterCode()`

**Location**: Line 76

```java
String letterCode = correspondenceInitialBO.getReasonDetailVO().getLetterCode();
```

**Issue**: If `getReasonDetailVO()` returns null, this line throws NPE. However, looking at the call chain (`GeneralParameterBuilderProxy.getProxyImpl()` → `getLetterCodeByReasonDetail()`), the proxy already handles null `ReasonDetailVO` gracefully (returns null). The builder is only invoked after a successful match, which implies `ReasonDetailVO` is non-null. So this is a low-risk defensive concern.

**Recommendation**: Consider adding a null guard for defense-in-depth, or document the precondition that `ReasonDetailVO` is guaranteed non-null when `build()` is called.

**Severity**: Info — unlikely to occur in practice given the proxy matching logic.

---

### Finding 6 — [POSITIVE] Good null-fallback design

The two-tier fallback pattern (lines 78–88) is well-designed:

1. Try whitelist-specific query → if null, fallback to shared row
2. If shared row is also null → throw explicit `ServiceException` with context (`letterCode`)

This prevents NPE in production and provides a clear error message for debugging. The same pattern should be applied to `descriptionData` (see Finding 2).

---

### Finding 7 — [POSITIVE] Comprehensive test coverage for edge cases

The test class covers 6 scenarios:
- CFM → 60 days (whitelist hit)
- TOne → 60 days (whitelist hit)
- VHIS → 90 days (whitelist hit)
- Generic PH2 → fallback (non-whitelist)
- Embrace2 → fallback (non-whitelist)
- CFM with DB returning null → fallback (null-safety)

This is good coverage of the whitelist/fallback matrix. Only improvement needed is stronger assertions (Finding 1).

---

## 3. Summary

| # | Severity | Category | Description |
|---|----------|----------|-------------|
| 1 | **Medium** | Testing | Test assertions too weak — don't verify actual Summary values |
| 2 | **Low** | Robustness | `descriptionData` may be null for Generic PH2, causing NPE |
| 3 | **Low** | Clean Code | Unused `DEFAULT` constant |
| 4 | **Low** | Maintainability | Whitelist and `getBeanKeys()` are not explicitly linked |
| 5 | **Info** | Defensive | No null check on `getReasonDetailVO()` |
| 6 | ✅ Positive | Design | Good two-tier null-fallback pattern |
| 7 | ✅ Positive | Testing | Comprehensive scenario coverage (6 test cases) |

### Verdict

**Approve with minor recommendations.** The core logic is correct and the null-fallback design is sound. The main action item is **strengthening test assertions** (Finding 1) to actually verify the Summary values rather than just checking the result is non-null. The `descriptionData` NPE risk (Finding 2) should also be addressed for defense-in-depth.

