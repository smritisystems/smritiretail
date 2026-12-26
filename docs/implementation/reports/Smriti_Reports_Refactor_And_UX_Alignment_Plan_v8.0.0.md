<!--
  Project      : SMRITI Retail OS
  Repository   : SMRITIRetailNX
  Organization : AITDL NETWORKS
  Author       : Jawahar Ramkripal Mallah
  Designation  : Chief Systems Architect & Creator
  Email        : support@smritibooks.com
  Websites     : smritibooks.com | erpnbook.com | aitdl.com
  Version      : 8.0.0
  Created      : 2026-12-26
  Modified     : 2026-12-26
  Copyright    : © SMRITIBooks.com. All Rights Reserved.
  License      : Proprietary Commercial Software
  Classification: Internal
-->

# Implementation Plan: SMRITI Retail OS — Reports Refactor & UX Alignment v8.0.0

## 1. Objective
Refactor the SMRITI Retail OS reporting system end-to-end so every report menu and analytics view (`Sales`, `Stock`, `Stock Registers`, `Cash & Till`, `Purchase`, `GST & Compliance`, `Customer Offtake`, and `MIS & Margin`) launches directly with a consistent, fast, keyboard-accessible Selection Criteria + Viewer experience powered by 100% live PostgreSQL data.

## 2. Business Motivation
Retail store owners, managers, cashiers, and accountants need direct menu launch into the exact report selected, standard selection criteria (`Summary`/`Detail`, `Cost`/`Selling Price`, `Zero`/`Negative Stock`, `Include Void`, `Location/Godown` scope), clear totals, fast paginated grids, and trustworthy numbers without hardcoded demo figures.

## 3. Scope
- **Phase 1 — Menu Deep-Linking, Canonical SMRITI Report Registry, Live Hub Data & Criteria/Viewer UI:**
  - Deep-link all `Reports -> *` menu items (`EnterpriseMenuBar.tsx`) via canonical `smritiReportRegistry.ts` directly into `ReportDesignerTab`.
  - Remove hardcoded placeholder KPIs/charts from `ReportingCenterHub.tsx` and replace with live FastAPI data (`/reports/daily-sales`, `/reports/stock-valuation`, `/sales-reports/day-wise`, `/reports/purchase-summary`, `/reports/supplier-outstanding`).
  - Upgrade `ReportViewerToolbar.tsx` with SMRITI Retail OS Selection Criteria (`Date Presets`, `Location/Godown`, `Summary/Detail`, `Valuation Basis`, `Stock Balance Filter`, `Include Void`, `Payment Mode`, `F8 Run`), breadcrumb path, and quick sibling-report switcher.
  - Fix broken store `<select>` JSX and theme contrast in `SmritiReportEngine.tsx`, plus add client-side 50-row pagination.
- **Phase 2 — Backend SMRITI Retail OS Endpoints (`Cash & Till`, `Daily Sales Book`, `Gross Margin`, `Rate Variation`, `MIS` & `CRM Offtake`):**
  - Implement live SQL endpoints for `RPT-SAL-016` (Daily Sales Book), `RPT-CSH-001..006` (Cash Transaction, Till Status/Shifts, Counter Summary across Cashiers, Shift Reconciliation, Credit Note Status, Credit Sale), `RPT-MIS-001..004, 006, 007` (Monthly Sales Comparison, Sales Analysis, Pending Transactions, Category Sales & Stock, Gross Margin, Non-Moving Stock), `RPT-MRC-002` (Rate Variation), and `RPT-CRM-001..004`.
  - Update `SMRITI_STUDIOS` in `backend/app/api/v1/reports.py` and `reportDataFetcher.ts` so every catalog and menu report resolves to a real live endpoint.

## 4. Current State
Previously, menu clicks lost the selected leaf report ID, `ReportingCenterHub.tsx` showed static fallback figures when sales were 0, Cash/Till endpoints queried obsolete table/column names, and `SmritiReportEngine.tsx` lacked pagination and contrast parity.

## 5. Gap Analysis
- Menu deep-linking missing between shell menu bar and `ReportDesignerTab`.
- Real-time zero/low-volume data masked by static fallback constants in `ReportingCenterHub.tsx`.
- Cash/Till reporting (`shifts`, `shift_cash_transactions`, `sales_returns`) and Daily Sales Book / Gross Margin / Rate Variation / Non-Moving endpoints needed live ORM queries.
- Inconsistent pagination, filter bars, and theme contrast inside `SmritiReportEngine.tsx`.

## 6. Architecture Impact
- Frontend: `src/components/reports/smritiReportRegistry.ts`, `EnterpriseMenuBar.tsx`, `ReportingCenterHub.tsx`, `ReportDesignerTab.tsx`, `ReportViewerToolbar.tsx`, `reportBusinessAreas.ts`, `reportDataFetcher.ts`, `SmritiReportEngine.tsx`, and `MonthlyAccountsAndFallbackView.tsx`.
- Backend: `backend/app/api/v1/finance.py`, `backend/app/api/v1/reports.py`, `sales_reports.py`, and `inventory_reports.py`.

## 7. Proposed Design
- Single canonical frontend registry `smritiReportRegistry.ts` driving menu deep-links, report breadcrumbs, grouping, and per-report Selection Criteria fields.
- Pure PostgreSQL-backed FastAPI endpoints scoped by `TenantContext` (`company_id`), optional `warehouse_id`, and `date` range—zero mock data fallbacks.
- Paginated data grids (50 rows/page) with right-aligned `tabular-nums`, sticky headers, Grand Total footer row, Excel/CSV/Print exports, and `F8` keyboard refresh.

## 8. Files Created
- `src/components/reports/smritiReportRegistry.ts`
- `src/tests/smritiRpts.test.ts`
- `backend/tests/test_smriti_rpts_api.py`
- `docs/implementation/reports/Smriti_Reports_Refactor_And_UX_Alignment_Plan_v8.0.0.md`

## 9. Files Modified
- `src/components/shell/EnterpriseMenuBar.tsx`
- `src/components/ReportDesignerTab.tsx`
- `src/components/reports/ReportingCenterHub.tsx`
- `src/components/reports/reportBusinessAreas.ts`
- `src/components/reports/reportDataFetcher.ts`
- `src/components/reports/views/ReportViewerToolbar.tsx`
- `src/components/reports/views/MonthlyAccountsAndFallbackView.tsx`
- `src/components/reports/SmritiReportEngine.tsx`
- `src/tests/reportingCenterHub.test.tsx`
- `backend/app/api/v1/finance.py`, `reports.py`, `sales_reports.py`, `inventory_reports.py`
- `docs/implementation/README.md`

## 10. Dependencies
- Existing FastAPI + PostgreSQL 18 schema (`sales_invoices`, `sales_invoice_items`, `sales_returns`, `stock_movements`, `product_batch_stocks`, `products`, `shifts`, `shift_cash_transactions`, `pos_parked_carts`, `warehouses`, `branches`).
- Existing `useLocationUiConfig()` hook for location caption & multi-location visibility.

## 11. Risks
- Sparse test databases returning zero rows: handled cleanly with empty `lines` arrays and `0` totals without errors or fake numbers.
- Large tables freezing DOM: mitigated via 50-row pagination on both `RPT-INV-001` and `SmritiReportEngine`.

## 12. Rollback Strategy
Revert individual report routes or component edits cleanly on `smritiNX`.

## 13. Verification Plan
- `tsc --noEmit` + Vitest suites covering `smritiReportRegistry`, menu launch dispatch, `ReportingCenterHub`, and report views.
- Ruff + PG18 pytest suite (`test_smriti_rpts_api.py` and `test_phase3_godown_defaults_and_matrix.py`).
- Docker rebuild (`smriti-api` & `smriti-web`) + live Chrome walkthrough clicking `Reports -> *` menu items, changing criteria filters, and checking zero errors.

## 14. Test Plan
- Verify menu IDs (`rep-sales-*`, `rep-stock-*`, `rep-reg-*`, `rep-cash-*`, `rep-mis-*`, `an-*`) map to valid catalog entries.
- Verify `ReportingCenterHub` displays live data (never hardcoded fake figures).
- Verify backend Cash, Daily Sales Book, Gross Margin, Rate Variation, and Non-Moving queries on PG18.

## 15. Documentation Impact
- Implementation Plan registered in `docs/implementation/README.md`.

## 16. Deployment Plan
- Commit and push on `smritiNX`, rebuild Docker `smriti-api` and `smriti-web`, verify live in Chrome at `http://localhost:8101/`.

## 17. Status
**Completed** — Automated TypeScript, Vitest, Ruff, and PG18 pytest suites passed (`3/3` backend, `21/21` frontend).

## 18. Related ADRs
- `ADR-0042`: FastAPI Backend System-of-Record.
- `ADR-0089`: SMRITI Design Tokens & Light Theme Standards.

## 19. Related Walkthroughs
- `docs/walkthrough/reports/Smriti_Reports_Refactor_And_UX_Alignment_v8.0.0.md`

## 19. Related Walkthroughs
- Pending completion under `docs/walkthrough/reports/`.
