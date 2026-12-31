# UI/UX Implementation Report — Folio Sales Manager

Repository: `D:\MK\MM\folio-push` (`main`)

## 1. Resources Researched
All 10 referenced resources were evaluated against Folio's actual stack (React 19.1, TypeScript 5.8, Vite 6.2, pure CSS variables, Capacitor Android, Electron Windows) in [`docs/ui-resource-evaluation.md`](./ui-resource-evaluation.md).

- **Selected for pattern inspiration (implemented natively in pure CSS/TSX):** Origin UI, ReUI, Kibo UI.
- **Rejected / Avoided (0 npm dependencies added):** Mapcn, React Flow, EvilCharts, Tremor, Motion Primitives, SmoothUI, Tailark.

## 2. Key Improvements Implemented
- **Global minimalist design system (`src/styles/theme.css`):**
  - Eliminated heavy nested card-inside-card shadows (`.surface .surface`).
  - Unified light/dark custom SVG chevrons on `.book-select` and all `select.input` controls.
  - Restrained badge weights, refined hairline borders, tabular numerals across financial figures/tables, and subtle desktop hover states.
  - Balanced desktop content widths (`1160px` at ≥1024px, `1240px` at ≥1600px).
- **Mobile & Desktop navigation:**
  - Fixed `.book-select` dropdown chevron escaping the pill on mobile.
  - Converted half-screen `More` popup into a dedicated full-page screen (`src/App.tsx`).
  - Aligned `.mobile-dock` glass blur with `.topbar` (with `@supports not` fallback).
  - Removed duplicate `.mobile-fab` on tabs that already display a primary top action.
  - Improved mobile horizontal swipe navigation (`src/core/swipeNav.ts`: 38px drag threshold + 0.45 px/ms flick velocity + nested horizontal slider/table/segmented-control isolation).
- **Settings architecture (Desktop & Mobile):**
  - Grouped **Google Account Sync** and **Backup & Restore** inside a single collapsible **Sync & Data** accordion section.
  - Converted **Payment details** (`src/components/PaymentDetailsSection.tsx`) into a collapsible accordion preserving all UPI, domestic/international bank transfer, and thank-you note settings.
  - Lifted Setup Checklist visibility state into `App.tsx` so **Reopen checklist** works immediately (even when all 6 steps are complete) and collapsed the checklist into a single-line expandable progress card on Home.
- **Stock Catalog & Workflows:**
  - Fixed `groupProductsByParent` (`src/core/variants.ts`) so A–Z / Z–A sorting is actually respected for both parent groups and child variants; added `name_asc` / `name_desc` to `CustomerSort` (`src/core/crm.ts`).
  - Added List / Grid / Table view toggle on Products (`folio.pref.products.view`).
  - Redesigned Stock rows as compact 2-line items with an unclipped `<Sheet />` action menu (`⋯`) containing **Edit Product**, **Add New Variant**, **Add Purchase**, and **Delete Product**.
  - Added Stock Movement Ledger UI (`src/components/StockLedgerView.tsx`), Account Transfers (`src/components/AccountTransfersSection.tsx`), Purchase Orders / partial deliveries / returns (`src/components/PurchaseOrdersSection.tsx`), and validated CSV Import Wizard (`src/components/CsvImportWizard.tsx`).
  - Redesigned Help Centre (`src/components/HelpCentre.tsx`) with integrated `.search-pill` and horizontally scrollable mobile category chips.
- **Cross-device sync fix:**
  - Fixed `mergeBooks()` in `src/core/sync.ts` to merge `profile` (all UPI/bank/thank-you fields), `transfers`, and `purchaseOrders` across devices and added live re-hydration in `PaymentDetailsSection.tsx`.
  - Restricted UPI QR generation strictly to `INR` invoices (`src/core/upi.ts`) and added subtle `"Powered by Folio"` caption below unobstructed QR codes in PDFs & previews.

## 3. Dependencies
- **Added in this UI/UX pass:** **0** (kept offline-first performance and bundle size minimal).

## 4. Verification
All automated checks pass:
- `npm run typecheck`: exit `0`
- `npm run lint`: exit `0`
- `npm test`: exit `0` (117/117 passing)
- `npm run build`: exit `0`
- `git diff --check`: exit `0`

## 5. Remaining Limitations
- Live rendered browser screenshots at 320–1920px and physical Android/iPhone touch-gesture / QR-scan tests were not executed in this shell environment and should be spot-checked on the deployed build.
- Dedicated `Employees`/RBAC backend, multi-warehouse inventory, camera barcode scanning, binary `.xlsx` import, and recurring expense schedulers remain deferred architectural items.
