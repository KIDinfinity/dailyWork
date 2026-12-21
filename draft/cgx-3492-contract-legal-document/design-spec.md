# CGX-3492 - Required Legal and Other Review/Supporting Document - Design spec

Status: Draft | Date: 2026-12-16 | Mode: modify existing page
Prototype entry: `index.html` (open by double-click)
Jira source: [CGX-3492](https://fwdctc.atlassian.net/browse/CGX-3492) | Retrieved: 2026-12-16T02:51:13Z
Source revision read: `opus-galaxy-ui` commit `1b974c32`.

## 1. Overview

- Extend the existing **Documentation** section in the Non-purchase Contract, BU MSA, and Open Contract task flows.
- Add one required document category: **Legal and Other Review/Supporting Document**.
- At least one uploaded file in this category is required before the workflow can submit at the applicable submission step.
- Existing Documentation categories remain in place and unchanged.
- Users: authorized task assignees/planners who can edit the current activity; other readers see files read-only.
- Out of scope: final dictionary text, file type/size limits, attachment approval rules, backend persistence, and Jira workflow changes.

Confirmed Jira content:

- Issue type: Story; status: New issue; priority 3-Medium.
- Business rule: “13、Non-purchase Contract、BU MSA、Open Contract 流程的documentation增加 Legal and Other Review/Supporting Document，设必填”.

## 2. Assumptions and open questions

| # | Type | Statement | Impact if wrong | Owner |
|---|---|---|---|---|
| 1 | Assumption | The new item should reuse the existing Purchase Contract category key `LEGAL_SUPPORT_DOC` and dictionary label `legalAndOtherReviewSupportingDocument`. | Backend/document storage mapping must change if a new category is required. | Backend / product |
| 2 | Assumption | “Set required” means at least one file in the category, not a minimum count greater than one. | Validation rule and error copy change. | Product |
| 3 | Assumption | The category is required at the initial application/creation submission activity for all three flows. | Required state/activity mapping changes. | Product |
| 4 | Open question | Which BU MSA and Open Contract activity keys permit upload/delete of this category? | The UI must use activity-specific editable conditions. | Backend / product |
| 5 | Open question | Should later approval/seal tasks make this category read-only while retaining visibility? | Upload/delete controls and `item.editable` logic change. | Product |
| 6 | Open question | Are file type, count, or total size limits the same as other contract documents? | Upload modal validation changes. | Backend |
| 7 | Assumption | Existing files remain visible for all authorized readers; download permission remains controlled by `documentation_download`. | Access behavior changes if the new category is restricted. | Product / security |

## 3. Screens and states

| Screen / state | File | Purpose / entry condition |
|---|---|---|
| Non-purchase Contract - documents present | `index.html` | default; same task header and Documentation section |
| BU MSA - documents present | `index.html`, workflow switcher | existing customer confirmation/contract file categories plus the new required category |
| Open Contract - documents present | `index.html`, workflow switcher | same new category in the Open Contract flow |
| Missing required | `index.html`, **Missing required** state | no file in new category; warning block + submit validation |
| Read-only | `index.html`, **Read-only** state | file download remains possible conceptually; upload/delete/Submit disabled |
| Upload modal | `index.html`, Upload Documents | existing 800px Galaxy upload modal pattern |

Prototype-only controls: the Workflow and State switchers, Jira label, sample files/names, local upload confirmation, and prototype toasts. Do not ship them.

## 4. Component mapping

| UI element | Kit class | Implement with | Key props / config | Existing precedent under `opus-galaxy-ui/src/` | New? |
|---|---|---|---|---|---|
| Task shell/header | `g-section`, task heading | existing `CommonLayout` / task detail shell | backend-driven actions | `components/CommonLayout`, `GalaxyUI/TaskDetail` | No |
| Documentation section | `g-collapse`, `g-title` | `SectionLabel` | `hasError` true when required category empty | `TaskDetailUtils/Document/index.tsx` | No |
| Existing file row | `cd-file` (maps to `fieldItem`) | custom Document `List` renderer | file icon, name, date, size, download/delete | `TaskDetailUtils/Document/index.tsx` and `index.less` | No |
| Required category label | `cd-doc-label`, `cd-required` | dictionary-formatted text | `required: true`; orange `*` and inline required error | existing Documentation component | No |
| Upload button | `g-btn--ghost` | antd `Button` variant outlined, `CloudUploadOutlined` | disabled from editable/activity conditions | `TaskDetailUtils/Document/index.tsx` | No |
| Upload modal | `g-modal`, upload zone | existing `UploadModal`, antd Modal + `Upload.Dragger` | width 800, centered, Cancel + Confirm, docCategory propagated | `TaskDetailUtils/UploadModal/index.tsx` | No |
| New required category config | documentation `docConfig` item | `addDoc("legalAndOtherReviewSupportingDocument", "LEGAL_SUPPORT_DOC", { required: true, ... })` | exact activity/edit conditions `[TBD-backend]` | Purchase Contract branch in `Document/index.tsx` | **Yes in 3 flows; same component pattern** |
| Missing required state | `cd-missing`, `g-tag--error` | `docRequied[LEGAL_SUPPORT_DOC]` + inline error under label; preserve Section-level error | `Document/index.tsx` uses `MSG_000001` and `SectionLabel.hasError` | No |
| Read-only state | disabled button and no delete | existing `editable` / item `disabled` / permission checks | download remains permission-driven | `Document/index.tsx` | No |

No antd `Drawer`, ProComponents, or new top-level navigation is introduced.

## 5. Layout and visual notes

- Match the existing task detail layout: white/translucent Section, collapse header with orange bar, bold category labels, file rows on `#f8f9f9`, 8px radius, 49% desktop width in existing code.
- Keep the orange required marker and existing red inline `MSG_000001` error style.
- The new category is shown in the same Documentation sequence after each flow's existing required contract files; there is no special card or dashboard treatment.
- The category supports multiple file rows. At least one row satisfies required validation.
- White-on-orange surface contrast remains a known Galaxy risk (2.96:1). The prototype spec recognizes `g-contrast-safe` for a contrast-safe variant.

## 6. States and interactions

| Trigger | Behaviour | Feedback | Failure path |
|---|---|---|---|
| Click Upload Documents | open existing upload modal for the selected category | category name shown; focus enters modal | upload failure uses existing backend message modal/notification |
| Confirm upload | save/queue files under the selected category, refresh category list, clear required error | file appears with name/size/time | keep modal and selected files; do not clear fields silently |
| Submit with no legal/support file | block submit locally and on backend | red required text under category + task-level notification/error; focus/scroll to category | no Jira/update data submitted |
| Delete last required file | show existing file removal result, then required state becomes active | required marker and missing block remain visible | deletion failure keeps existing file |
| Read-only activity/viewer | category and files visible; Upload/Delete/Submit unavailable per task rules | disabled controls | no-permission route follows existing task shell |
| Switch task workflow (prototype only) | changes only the pre-existing category labels to demonstrate parity | new legal/support category remains required in all three flows | n/a - control does not ship |
| Long filenames | ellipsis with full text in tooltip/title | no row height shift | - |

Focus rules follow `galaxy-base.js` and the existing 800px Modal: focus moves into the dialog, Tab is trapped, Esc/Cancel closes, and focus returns to the Upload button.

## 7. Fields and data

The category has no new form field besides file attachments.

| Field / label | Control | Required | Editable when | Visible when | Format / validation | Source |
|---|---|---|---|---|---|---|
| Legal and Other Review/Supporting Document | Upload category label | Y | editable task activity `[TBD]` | Non-purchase, BU MSA, Open Contract Documentation | at least 1 uploaded file | label key assumed from `legalAndOtherReviewSupportingDocument`; confirm `[TBD-backend]` |
| Uploaded file | antd `Upload`/file row | - | same as category | after upload or persisted file load | type/size `[TBD]`; multiple files allowed | category assumed `LEGAL_SUPPORT_DOC`; confirm mapping |
| Required message | inline text | - | - | when required category empty | `Label_COM_ErrorMessage.MSG_000001` | existing `Document/index.tsx` |
| Flow category labels | dictionary | - | - | per flow | existing values | existing backend dictionaries |

Observed production precedent:

- Purchase Contract already loads `LEGAL_SUPPORT_DOC`.
- Purchase Contract config already uses label `legalAndOtherReviewSupportingDocument`.
- Purchase Contract sets the category required for `GLX_CTRSIGN_ACT001`.
- Purchase Contract has special edit handling for specific task keys. This issue does **not** provide equivalent keys for the three requested flows.

## 8. Permissions and roles

| Element / action | Roles that see it | Roles that can use it | Otherwise |
|---|---|---|---|
| New category and files | task/project readers with Documentation visibility | - | hidden/no-permission route follows task authorization |
| Upload | users allowed to edit the current task activity | only the assigned/authorized editor at the allowed activity | disabled |
| Delete | same as Upload | same; confirm backend delete permission | hidden/disabled |
| Download | current Documentation download permission | users passing `documentation_download` | hidden/disabled |
| Submit | backend-provided task action roles | only when all required documents and fields pass | button remains role-driven; missing category blocks submit |

No role code is invented; all role/action names remain `[TBD-backend]` based on activity configuration.

## 9. Accessibility

- Category labels use the orange required marker plus inline text; the state is not conveyed by colour alone.
- Upload/Delete/Download icon controls require programmatic labels in production.
- Missing-document warning is associated with the category and the task-level submit error is announced.
- Modal follows the existing named-dialog, focus trap, Esc, and focus-return behaviour.
- File names use title/tooltip for the full value after ellipsis.
- Known contrast risk: white on `#e87722` 2.96:1. Use the `g-contrast-safe` variant for AA-passing new work where fidelity can be adjusted.
- Not verified: screen reader announcement in the real antd dialog, Windows high contrast, real dictionary language, 200% zoom.

## 10. Responsive behaviour

- Desktop keeps file rows in the existing two-column wrapping pattern used by `Document/index.less`.
- Narrow layouts stack file rows to one column; Upload button and header actions stack if needed.
- The Documentation Section is internally scrollable with the task content. No page-level horizontal scroll is introduced.
- Render targets for the prototype: 1440×900 and 800×900, with a 390px usability check.

## 11. Acceptance criteria

1. Given a Non-purchase Contract application at the editable submission step, Documentation contains a required **Legal and Other Review/Supporting Document** category.
2. Given a BU MSA application at the editable submission step, the same required category is present in addition to the existing document categories.
3. Given an Open Contract application at the editable submission step, the same required category is present in addition to the existing document categories.
4. Given no file in this category, Submit is blocked and a required message is shown at the category and at task level.
5. Given one or more successfully uploaded files in the category, the required state clears and the normal submit validation may continue.
6. Given an approval/read-only step or unauthorized viewer, files remain visible according to download permission but Upload/Delete are unavailable.
7. Given upload/delete/download failure, the existing Galaxy notification/message handling is used and the previously persisted state is not lost.
8. Given a long filename, it is ellipsized visually but its full name remains available to assistive technology/tooltip.

## 12. Implementation notes for developers

- Implement in `pages/GalaxyUI/TaskDetail/TaskDetailUtils/Document/index.tsx`; no separate page is needed.
- Extend the `if (openContract || buMsaCategory)` and `if (nonpurchaseContractSigning)` branches:
  - fetch `LEGAL_SUPPORT_DOC` with `getDocWithCategory(...)`;
  - add `addDoc("legalAndOtherReviewSupportingDocument", "LEGAL_SUPPORT_DOC", { ... })`.
- Activity-specific `required` and `editable` logic must be confirmed. Do not blindly reuse Purchase Contract key `GLX_CTRSIGN_ACT001` for BU MSA/Open Contract.
- Existing `docRequied` should evaluate the category; do not create a new validation control unless backend/task validation does not already use `docConfig`.
- Keep existing Purchase Contract behaviour intact.
- Reuse the current `UploadModal`; pass the new category and allow multiple files.
- Confirm whether the backend contract already supports `LEGAL_SUPPORT_DOC` for Non-purchase/BU MSA/Open Contract or needs storage/validation changes.
- Do not copy prototype CSS/JS. Reuse the existing less styles and Galaxy/antd components.

## 13. Files

- `index.html`: three workflow variants, upload modal, required/missing/read-only states, local submit validation.
- `galaxy-base.css` and `galaxy-base.js`: copied Galaxy prototype kit.
- `design-spec.md`: this handoff.

## 14. Verification

Verified:

- HTML parsed with `html.parser`; unique IDs, `aria`/`for` references, and relative links resolve. `node --check` passed for `galaxy-base.js` and the extracted inline script.
- Rendered and visually inspected in headless Microsoft Edge at 1440×900 and 800×900. The desktop file rows wrap consistently and the narrow layout stacks controls without page-level horizontal overflow.
- Browser automation confirmed all three workflow variants retain the legal/support category, Missing required blocks Submit with inline + section-level errors, Upload opens with focus in the modal, successful local upload closes the modal and clears all required errors, and Read-only disables Submit/upload/delete controls.
- Temporary screenshots were deleted after inspection.

Verified Jira source: `CGX-3492` was retrieved read-only on 2026-12-16T02:51:13Z; it contained one Business Rule custom field and no description, comments, or attachments.

Not verified: real Jira screenshots/attachments (none present), backend category support/activity keys, actual dictionary translations, screen readers, Windows high contrast, 200% zoom, other browsers, and the real FWD font.

## Attribution

Design principles adapted from UI Forge (MIT).
