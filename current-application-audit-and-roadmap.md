# Folio Sales Manager — Current Application Audit & Roadmap (`origin/main`)

- **Authoritative Repository:** `D:/MK/MM/folio-push` (mirror of `origin/main`)
- **Branch:** `main`
- **HEAD:** `2c83ecf` (`feat(sales): replace flat variant list with dynamic Hierarchical Variant Picker`)
- **Remote:** `origin` → `https://github.com/roviquelabs/folio-sales-manager.git`
- **Working Tree:** Clean prior to creating this report
- **Audit Date:** December 31, 2026
- **Git Safety:** No branch switch, merge, rebase, reset, cherry-pick, commit, or push was performed. No existing source files were modified.

---

## 1. Executive Summary
`origin/main` (`2c83ecf`) is dramatically ahead of the older `phase-1-money-fixes` branch (`fcdfcbb`). It already includes Dodo Payments billing, Phase 2A/2B sync & security, universal multi-variant products + hierarchical variant picker, CRM, BI Insights, reports, payment reminders, Staff Mode, Restore Purchase, Delete Account, and web redirect OAuth.

The **highest-priority risks** remaining on `origin/main` are:
1. **Cashfree is still wired on disk and consumes 3/12 Vercel Hobby function slots** (`api/cashfree-*.js`, `api/_cashfree.js`, `api/_fulfil.js`, `src/core/cashfreeSdk.ts`). Worse, `api/_dodo.js`, `api/_store.js`, and `api/admin-users.js` still import `signLicenseCode` from `api/_cashfree.js`.
2. **Inaccurate user-facing copy on `origin/main`:** `src/components/FeatureTourModal.tsx` still displays old Cashfree pricing (`₹199 / ₹1,499`), and `src/pages/LegalPage.tsx` still calls paid plans *"one-time term passes"* without disclosing the server-encrypted Google refresh token or separating Cancel / Disconnect / Delete Account / Delete Drive Backup.
3. **Production env dependency:** Dodo checkout returns `401 Unauthorized` whenever `DODO_ENV` and `DODO_PAYMENTS_API_KEY` mismatch; live tests require recurring Subscription product IDs (not one-time products).

---

## 2. Classification Matrix

| Area / Module | Status | Verified Evidence / Trace |
| :--- | :--- | :--- |
| **Dodo Checkout & Plans (`₹249/mo`, `₹1,999/yr`, 7d trial)** | ✅ Implemented & Tested (unit) | `api/dodo-create-checkout.js`, `api/_dodo.js`, `src/core/dodo.ts`, `src/core/subscription.ts` (`tests/dodo.test.ts` passes). Free trial clamped to `7d` / `168h`. |
| **Dodo Webhook Signature & Idempotency** | ✅ Implemented & Tested (unit) | `api/dodo-webhook.js` calls `verifyDodoWebhookSignature()` (HMAC-SHA256) and `fulfilDodoPayment()` with `claimOrder` / `releaseOrder` idempotency (`tests/dodo.test.ts` passes). |
| **Dodo Cancel & Plan Management** | ✅ Implemented | `api/dodo-cancel.js`, `src/components/SubscriptionModal.tsx`, `src/pages/WorkspacePages.tsx`. Handles `404`/non-recurring IDs cleanly so users aren't trapped. |
| **Restore Purchase** | ✅ Implemented & Tested (unit) | `restorePurchase()` in `src/core/subscription.ts` verifies via `/api/entitlement` (`tests/account-management.test.ts` passes). |
| **Delete Account (Preserve Drive Backup)** | ✅ Implemented & Tested (unit) | `api/account-delete.js` verifies Google token, requires `"DELETE ACCOUNT"`, cancels active Dodo sub first (aborts on cancel fail), deletes user + refresh token, never calls Drive delete/trash APIs (`tests/account-management.test.ts` passes). |
| **Universal Variants + Hierarchical Picker** | ✅ Implemented & Tested (unit) | `src/core/variants.ts`, `src/components/HierarchicalVariantPicker.tsx`, `src/components/Composer.tsx` (`tests/variants.test.ts`, `tests/hierarchical-variant-picker.test.ts` pass). |
| **CRM, Reports, BI Insights & Reminders** | ✅ Implemented & Tested (unit) | `src/core/crm.ts`, `src/core/reports.ts`, `src/core/insights.ts`, `src/components/ReportsPanel.tsx`, `src/components/ReminderSheet.tsx`, `src/components/TxDetail.tsx`. |
| **Staff Mode (Device-local PIN)** | ✅ Implemented & Tested (unit) | `src/core/staffMode.ts`, `src/core/pin.ts` (blocks deletes, settings, sync, backup, export, admin; hides costs). |
| **Google Drive Sync v2 & Redirect OAuth** | ✅ Implemented / 🟡 Live Verification Pending | `api/auth-google.js` (consolidated 1 function, `11/12` Hobby limit), `api/_googleAuth.js` (AES-256-GCM refresh token + `HttpOnly` cookie + single-use `state` CSRF), `src/storage/drive.ts` (debounced auto-sync, offline queue, 403 reason parsing). **Not yet verified end-to-end on physical iPhone Safari / PWA.** |
| **Cashfree Removal** | ⚠️ Security / Coupling Risk | `api/cashfree-create-order.js`, `api/cashfree-verify.js`, `api/cashfree-webhook.js`, `api/_fulfil.js`, `api/_cashfree.js`, `src/core/cashfreeSdk.ts` still exist on disk. **`signLicenseCode` must be extracted to `api/_license.js` before removing Cashfree files.** |
| **Privacy Policy, Terms & Tour Copy** | ⚠️ Outdated on `origin/main` | `src/pages/LegalPage.tsx` still states *"one-time term passes"*; `src/components/FeatureTourModal.tsx` still shows `₹199 / ₹1,499`. |
| **Stock Movement Ledger UI & Audit Log** | ⚪ Missing | Stock adjustments update product quantities directly; no immutable movement history screen or edit/delete audit log yet. |
| **CSV / Excel Bulk Import** | ⚪ Missing | Export exists (`buildCsvExport`); no import preview/validation wizard. |
| **Purchase Orders / Partial Deliveries / Returns** | 🟡 Partial | Supplier ledgers & direct purchases exist; no multi-stage PO/partial-delivery workflow. |
| **Account Transfers / Recurring Expenses** | ⚪ Missing | Individual accounts & expenses exist; no transfer entry or recurring schedule. |
| **Multi-Employee Cloud RBAC & Multi-Location** | ⚪ Missing | Device-local Staff Mode PIN only; single-location books. |
| **Barcode / QR Scanning** | ⚪ Missing | Manual search only. |
| **Setup Checklist & Help Centre** | 🟡 Partial | `WelcomePage.tsx` + `FeatureTourModal.tsx` exist; no live progress-tracked Setup Checklist or Help Centre. |

---

## 3. Historical Comparison vs `phase-1-money-fixes` (`fcdfcbb`)
- `phase-1-money-fixes` only contains Phase 1 money/ledger fixes and old Cashfree billing (`₹199 / ₹1,499`).
- It lacks `api/_security.js`, `api/auth-google.js`, `api/dodo-*.js`, `api/account-delete.js`, `src/core/sync.ts`, `src/core/variants.ts`, `HierarchicalVariantPicker.tsx`, `src/core/crm.ts`, `src/core/reports.ts`, `src/core/insights.ts`, `ReminderSheet.tsx`, and `src/core/staffMode.ts`.
- **Conclusion:** Treat `origin/main` as the sole authoritative baseline; do not copy code from `phase-1-money-fixes`.

---

## 4. Verification Command Results (`D:/MK/MM/folio-push`)
> Note: `node_modules/` is **not installed** in `D:/MK/MM/folio-push` (mirror repo). Per strict read-only audit rules, `npm install` was not run.

- `npm run typecheck`: Failed (`'tsc' is not recognized` — missing `node_modules`)
- `npm run lint`: Failed (`'eslint' is not recognized` — missing `node_modules`)
- `npm test`: **68/71 passed, 3 failed** — the 3 failures (`ledger.test.ts`, `phase1.test.ts`, `storage.test.ts`) were solely `ERR_MODULE_NOT_FOUND` for `react` and `fake-indexeddb` (missing `node_modules`). **All 68 dependency-free tests passed** (including `dodo`, `account-management`, `drive-reconnect`, `oauth-redirect-reminders`, `hierarchical-variant-picker`, `variants`, `crm`, `insights`, `phase2a`, `phase2b`, `phase4`, `phase5-stock`, `pin`, `staff-mode`, `subscription`, `support`).
- `npm run build`: Failed (`'vite' is not recognized` — missing `node_modules`)

*(Earlier in this session, the identical source tree at `2c83ecf` passed `typecheck`, `lint`, **93/93 tests**, and `vite build` cleanly in the working copy where `node_modules/` is installed.)*

---

## 5. Recommended Next Implementation Phase
**Priority 1 — Clean Cashfree Retirement + Copy/Legal Accuracy (Small, High-Impact, Low-Risk):**
1. Extract `signLicenseCode` from `api/_cashfree.js` into a neutral `api/_license.js` and update imports in `api/_dodo.js`, `api/_store.js`, and `api/admin-users.js`.
2. Remove `api/cashfree-create-order.js`, `api/cashfree-verify.js`, `api/cashfree-webhook.js`, `api/_fulfil.js`, `api/_cashfree.js`, `src/core/cashfreeSdk.ts`, and Cashfree UI/test remnants (frees **3 Vercel Hobby function slots: 11/12 → 8/12**!).
3. Update `src/components/FeatureTourModal.tsx` (`₹249 / ₹1,999`) and `src/pages/LegalPage.tsx` (accurate Dodo recurring terms, encrypted refresh token disclosure, and 4 separate data actions).
4. Verify live Google Drive `403` resolution & redirect OAuth on physical iPhone Safari / installed PWA, and verify one live/test Dodo recurring subscription end-to-end.

After Priority 1: **Phase A** (Setup Checklist + Help Centre + glossary tooltips) → **Phase B** (Stock Movement Ledger UI + Audit Log) → **Phase C** (Account Transfers + CSV Import wizard + POs).
