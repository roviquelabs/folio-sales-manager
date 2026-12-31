# UI Resource Evaluation — Folio Sales Manager

Repository: `D:\MK\MM\folio-push` (`main`)  
Audited Stack (`package.json`): **React 19.1**, **TypeScript 5.8**, **Vite 6.2**, **Pure CSS design system** (`src/styles/theme.css`), **lucide-react**, **jspdf**, **qrcode**, **Capacitor 9 (Android)**, **Electron 45 (Windows)**.

> **Important architectural finding:** Folio does **not** use Tailwind CSS, shadcn/ui, Radix UI, Base UI, Recharts, or Framer Motion. Migrating an offline-first, multi-platform business ledger to Tailwind/shadcn solely to consume copy-paste blocks would bloat bundle size, introduce conflicting theme layers, and risk regressions across Android/Electron builds.

## Evaluation Matrix (All 10 Resources)

| # | Resource | Official URL | Decision | Rationale |
|---|---|---|---|---|
| 1 | **Mapcn** | https://www.mapcn.dev/ | **Not applicable** | Folio has no delivery tracking, store-locator, or geospatial workflow. Adding external map tiles would break offline-first usage and add unnecessary network dependencies. |
| 2 | **EvilCharts** | https://evilcharts.com/ | **Avoid (dependency mismatch)** | Built on Tailwind + shadcn/ui + Recharts. Folio already has a custom, zero-dependency, fast `TransactionsChart` SVG component using real ledger minor units. |
| 3 | **Kibo UI** | https://www.kibo-ui.com/ | **Reuse patterns only (no install)** | Copy-paste shadcn/Tailwind registry. Folio already implements native date inputs, CSV drop/file input (`CsvImportWizard`), and real PNG QR codes via `qrcode`. |
| 4 | **React Flow** | https://reactflow.dev/ | **Not applicable** | Node-based workflow graphs have no use case in a sales/inventory/accounting ledger. Adding it would bloat JS bundles unnecessarily. |
| 5 | **ReUI** | https://reui.io/ | **Reuse patterns only (no install)** | Tailwind/shadcn/Radix registry. Useful interaction ideas (compact data tables, grouped accordions, filter strips) were adopted directly using Folio's existing pure-CSS design system (`SortViewControls`, `StockLedgerView`, `PaymentDetailsSection`, `Sync & Data`). |
| 6 | **Tremor** | https://www.tremor.so/ | **Avoid (Tailwind/Recharts overhead)** | Heavy dependency stack incompatible with Folio's zero-Tailwind CSS variables and strict offline-first bundle budget. Existing KPI summary strips (`summary-strip`) and `TransactionsChart` already cover KPIs cleanly with tabular numerals. |
| 7 | **Motion Primitives** | https://motion-primitives.com/ | **Avoid (no Framer Motion needed)** | Requires `framer-motion` / `motion` runtime. Folio already implements lightweight CSS spring/blur/wipe/odometer transitions (`theme.css`, `<AnimatedNumber />`) with full `prefers-reduced-motion` support at near-zero runtime cost. |
| 8 | **SmoothUI** | https://smoothui.dev/ | **Avoid (duplicate animation engine)** | Tailwind + Motion-based component gallery. Adding a second animation engine would slow down low-end Android devices. |
| 9 | **Tailark** | https://tailark.com/ | **Not applicable to core app** | Marketing landing-page blocks (hero/pricing/footer). Core business management views must remain calm and functional; existing Dodo Payments pricing (`₹249/mo`, `₹1,999/yr`, 7-day trial) is preserved untouched. |
| 10 | **Origin UI** | https://originui.com/ | **Reuse patterns only (no install)** | Tailwind/shadcn copy-paste primitives. Useful micro-UX patterns (integrated search pill, clean inline custom select chevrons, collapsible accordion headers, minimal hairline dividers) were implemented natively in `src/styles/theme.css` with **0 new npm dependencies**. |

## Summary
- **Dependencies added:** **0** (kept production bundle lean and offline-first).
- **Design patterns adopted natively:** Collapsible Settings accordions (`Sync & Data`, `Payment details`), unified custom select chevrons, hairline-divided summary strips (`.summary-strip`), shadow-free nested surfaces (`.surface .surface`), clean horizontal chip scrollers (`.hc-chips`), and subtle glass blur on `.mobile-dock` matching `.topbar`.
