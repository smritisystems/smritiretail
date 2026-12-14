<!--
  Project      : SMRITI Retail OS
  Author       : Jawahar Ramkripal Mallah
  Designation  : Chief Systems Architect & Creator
  Email        : support@smritibooks.com
  Websites     : smritibooks.com | erpnbook.com | aitdl.com
  Version      : 1.0.0
  Created      : 2026-12-14
  Modified     : 2026-12-14
  Copyright    : © SMRITIBooks.com. All Rights Reserved.
  License      : Proprietary Commercial Software
  Classification: Phase 0 Proposed Refactor & Shell Collapsible Layout Plan (Proposal Only)
-->

# Phase 0 — Proposed Refactor & Shell Layout Plan (`docs/refactor/06_proposed_plan.md`)

**STATUS:** PROPOSAL ONLY — DO NOT START PHASE 1 WITHOUT ARCHITECT APPROVAL. Zero source files modified in Phase 0.

---

## 1. Per-Module Refactor Plan (Ordered Lowest Risk & Fewest Dependents First)

| Order | Module ID & Name | Target Structure | Characterization Tests Required Before Touching | Rollback Method |
|---:|---|---|---|---|
| 1 | `MOD-18` Quarantined Legacy & Root Diagnostics | Move or delete `tsconfig.json`-excluded folders (`src/db/*`, `src/bootstrap/*`, `src/modules/dev_tracker/*`, `src/core/*`, `src/state/store.ts`, `src/patchFetch.ts`) and root scratch scripts (`scratch_routes.py`, `vite.config.ts.timestamp-*.mjs`, `db_store.json`) into `/archive/` after build check. | Verify `npm run lint` (`tsc --noEmit`), `npx vite build`, and `git grep` confirm zero runtime imports into removed paths. | `git revert` commit (zero runtime effect). |
| 2 | `MOD-17` Architecture Governance, Certificates & Scripts | Extract shared CLI/HTTP auth helper (`get_admin_jwt_token`), address formatter (`clean_addr`), and `InvoiceMock` fixtures used across `19`/`13`/`12` scripts into `scripts/lib/`; keep `.architecture/certificates/` policy-managed. | Run `npm run governance:all` and `npm run architecture:check` before/after extracting shared script helpers. | Revert `scripts/` edits; scripts are non-runtime. |
| 3 | `MOD-11` BI Reporting & AI Scaffolding | Split `ReportDesignerTab.tsx` (5,776 LOC) and `reports.py` (4,665 LOC) into query builders, schema DTOs, chart renderers, and export adapters; leave `backend/app/ai/` scaffolded per AGENTS policy. | Snapshot API contract tests on `/api/v1/reports/*` + Vitest tests for `ReportDesignerTab` & `ProcurementVisualReportsTab`. | Keep API response DTOs identical behind thin router adapter; revert PR if regression occurs. |
| 4 | `MOD-14` Offline Edge Sync & Multi-Terminal Hub | Expose a reactive React hook/subscription (`useOfflineSyncStatus`) from `ProPosOfflineSyncEngine.ts` surfacing `queued`, `needs_review`, `rejected`, `FAILED`, and last error timestamp to shell indicators. | Extend Vitest sync queue recovery/corruption/retry specs (`ProPosOfflineSyncEngine`). | Additive read-only selector API; existing queue format (`smriti_propos_offline_queue_v1`) unchanged. |
| 5 | `MOD-10` Print Engine & Document Templates | Extract pure formatting/subtotal helpers out of `PrintPreviewModal.tsx` (2,459 LOC) while keeping 34/34 `#root` portal print isolation guarantees intact. | Run `python scripts/verify_platform_print_architecture.py` (`34/34` gate) + `standaloneWindowPrint.test.tsx`. | Re-point modal wrapper commit via `git revert`; zero DB writes. |
| 6 | `MOD-09` Statutory Tax, GST Compliance & Numbering | Break `documents_engine.py <-> numbering.py` circular dependency via extracted `numbering_contract.py` primitives; consolidate duplicate `EWayBillService` (`app/compliance/services/ewaybill_service.py` vs `app/services/eway_bill_service.py`) into one canonical service with thin alias. | Pytest suites for numbering concurrency, E-Invoice/E-Way Bill signing, GST split calculation, and TDS/Form 26Q. | Maintain thin re-export alias in deprecated module path for 1 release before removal. |
| 7 | `MOD-08` Accounting, Ledgers & Payments | Decompose `unified_ledger.py` (5,397 LOC) into `voucher_posting.py`, `trial_balance.py`, and `reconciliation_svc.py`; extract inline formatting/math out of `LedgerScreen.tsx` (1,574 LOC). | Financial invariant characterisation tests (double-entry balance, `PaymentsEngine` `commit=False` atomic rollback, advance knock-off). | Feature-flag delegate inside `unified_ledger.py` facade. |
| 8 | `MOD-06` Inventory, WMS & PSV | Split `inventory_wms.py` (3,236 LOC), `psv_projection.py` (3,695 LOC), and `PsvTab.tsx` (6,063 LOC) into pure stock-projection queries + bin UI subcomponents. | Stock movement atomicity tests & PSV projection parity checks against live test DB. | Keep facade exports in `inventory_wms.py` / `psv_projection.py`. |
| 9 | `MOD-07` CRM, Customers & Loyalty | Remove direct ORM queries (`mixed concerns`) from `api/v1/crm.py` (3,777 LOC) by moving query helpers into `crm.py` / repository layer; split `CustMasterWs.tsx` (3,334 LOC). | CRM API contract tests + customer GST/credit limit characterization suite. | Route-by-route migration behind `/api/v1/crm` endpoint parity tests. |
| 10 | `MOD-04` Purchasing, GRN & Vendors | Break TSX cycle `GrnReceiptTab.tsx <-> GrnMobileReceivingCards.tsx` by moving shared receiving card props/types to `grnTypes.ts`; converge `GrnReceiptTab` (4,658 LOC) & `GrnDesktopTerminal` (4,311 LOC) onto shared hook/math kernel; split `purchase.py` (4,788 LOC). | Headless PO->GRN landed-cost characterization tests + size-wise PO GS1/tax isolation tests. | Maintain route wrapper per screen behind tab switcher during cutover. |
| 11 | `MOD-05` Item Master, Barcodes & Pricing | Break TSX cycle `itemMaster/types.ts <-> unifiedFieldCatalog.ts` via shared primitive type file; resolve dual `backend/app/services/item/*` vs facade `item_master_svc.py` symbols; split `PrintLabelsStudio` (3,921 LOC) & `TagLabelPrintingTa` (3,883 LOC) label renderer; externalize static `footwearStyleCatalog.ts` (17,084 LOC) data JSON if bundle splitting is desired. | Article/barcode uniqueness (`uq_barcodes_one_active_gs1_per_variant`), Item Master GST precedence, and Vitest label/import specs. | Keep barrel re-exports in `item_master_svc.py` for backwards compatibility. |
| 12 | `MOD-03` Sales, Distribution & Returns | Break 4-way backend circular dependency (`canonical_sales_writer.py -> customer_po.py -> sales.py -> source_billing.py -> canonical_sales_writer.py`) via interface/protocol module + event/command split; split `SalesStudioTab.tsx` (4,743 LOC) & `SalesOrderFormPremium.tsx` (2,483 LOC). | Full `canonicalBillingConsolidation.test.ts` + backend sales/credit-note/dispatch/source-billing pytest suite. | Break import cycle cleanly via interface/DTO extraction before splitting service methods. |
| 13 | `MOD-02` Billing, POS & Store Shift Core | Extract inline tax/discount math from `BillingTerm.tsx` (7,458 LOC) & `SmritiBillingStudio.tsx` (3,454 LOC) into shared billing calculation adapter (`MOD-02` / `MOD-15`); replace hardcoded `"REG-01 · Shift Active"` (`BillingTerm.tsx:5034`) with live `shifts` + sync status context; deprecate unmounted `propos/*` duplicates cleanly; fix `F11` & `Ctrl+P`/`Alt+P` collisions with shell. | `standaloneBillingWindow.test.tsx`, `billingWorkspaceConvergence.test.ts`, settlement/EOD Z-report tests, plus live scan-focus & hotkey retention specs. | Feature-flagged workspace mount inside `BillingWorkspace.tsx` (`v1`/`v2` toggle). |
| 14 | `MOD-13` Universal Search, F2 Lookup & Generic Studio | Standardize F2 `OriginElement` focus-return contract across all workspaces (`useF2Screen`), extract inline fetch/math out of `DocStudioScreen.tsx` / `LedgerScreen.tsx`. | F2 lookup entity routing & focus-restoration Vitest suite. | Revert provider changes independently of screens. |
| 15 | `MOD-01` **Shell & Collapsible Layout System (Section 2)** | Refactor `AppShell.tsx`, `StandaloneWindowView.tsx`, `layout_store.tsx`, `WorkspaceContext.tsx`, `ShortcutContext.tsx`, `GlobalHeader.tsx`, `NavRail.tsx`, and `WorkspaceStatusBar.tsx` into one unified, focus-preserving shell architecture (detailed below). | All 5 required shell layout Vitest/Playwright tests (Section 2.7). | Feature flag `smriti_shell_layout_v2` defaulting enabled with instant toggle fallback if needed. |
| 16 | `MOD-19` Universal Lifecycle & Event Outbox | Decouple direct domain handler imports in `lifecycle/handlers/*` via registry registration at startup. | Lifecycle transition & outbox worker tests. | Registry binding rollback via git revert. |
| 17 | `MOD-12` Auth, Multi-Tenant, RBAC & HR | Break `backend/app/api/deps.py <-> backend/app/core/security_matrix.py` cycle via pure policy data module; split `api/v1/staff.py` (3,411 LOC) ORM queries into `staff` service. | Auth/JWT/RBAC/inactivity timeout & tenant isolation tests. | Keep FastAPI dependency names unchanged in `deps.py`. |
| 18 | `MOD-16` DB Models, Migrations & DataBridge | Break `backup_engine.py <-> backup_restore_service.py` cycle; deduplicate `databridge/__init__.py` re-exports; keep Alembic dual-head migrations untouched. | `test_billing_window_mode_policy.py` (isolated test DB) + `ci_ux_field_governance_guard.py` + `ci_api_dto_reconciliation.py`. | Schema untouched; Alembic downgrades only if migration ever added (none planned). |
| 19 | `MOD-15` Shared Transport, Core Runtime & Configs | Decompose `App.tsx` bootstrapping helpers (`fetchSystemState` / session sync hook), enforce `apiFetchV1` invariants (`no bare fetch`). | `npm run lint` + full Vitest suite + CI workflows. | Additive hook extraction; revert commit if regression. |

---

## 2. Collapsible Layout System Design (Implemented in Shell, Never Per-Module)

### 2.1 Unified State Model & Single Stable React Tree (`AppShell.tsx`)
To guarantee **zero child remounts and zero focus loss** (`Amendment 6`):
- Eliminate the early `if (zeroChromeFocus) return (...)` split in `AppShell.tsx:225-242` and the disconnected `AppShell` (`railState`/`isFocusMode`) vs `LayoutEngineProvider` (`collapsed`) vs `WorkspaceContext` (`focusMode`) state duplication.
- Replace with a single consolidated **`ShellLayoutState`** inside `LayoutEngineProvider` (`src/layout_engine/layout_store.tsx`), consumed by `AppShell.tsx`, `StandaloneWindowView.tsx`, and `ShortcutContext.tsx`:
  - `sidebar`: `'expanded' | 'collapsed' | 'hidden'` (`256px` | `64px` icon rail | `0px` + edge reveal handle)
  - `topBar`: `'expanded' | 'collapsed' | 'hidden'` (`48px` header | `32px` slim strip | `0px` + edge reveal hover/focus pill)
  - `bottomBar`: `'expanded' | 'collapsed' | 'hidden'` (full operational footer | `24px` compact strip | `0px` + edge handle)
  - `statusStrip`: **`'expanded' | 'collapsed'` only — NEVER `'hidden'`** (cannot be dismissed/hidden).
- **`AppShell.tsx` renders ONE invariant DOM hierarchy** across all combinations:
  ```tsx
  <BreadcrumbProvider ...>
    <div className="shell-root flex flex-col h-screen w-screen overflow-hidden">
      <ShellRegion name="topBar" state={resolvedLayout.topBar} ...>
        <GlobalHeader ... />
      </ShellRegion>
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        <ShellRegion name="sidebar" state={resolvedLayout.sidebar} isTabletDrawer={isTabletOrMobile} ...>
          <NavRail ... />
        </ShellRegion>
        {/* STABLE SLOT — never conditional or wrapped in changing parent keys */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative">
          {children}
        </main>
      </div>
      <ShellRegion name="bottomBar" state={resolvedLayout.bottomBar} ...>
        <WorkspaceFooterActions ... />
      </ShellRegion>
      <SharedStatusStrip mode={resolvedStripState} alerts={activeAlerts} />
    </div>
  </BreadcrumbProvider>
  ```
- **Why this prevents remounts:** `<main>{children}</main>` sits at the exact same sibling index under the root container in normal, compact, focus, kiosk, and popup-fallback modes. Only CSS dimensions/flex classes and HTML `inert` attributes on sibling chrome `<ShellRegion>` nodes change.

### 2.2 Non-Hideable Shared Status Strip (Used by BOTH `AppShell` and `StandaloneWindowView`)
- **Single Shared Component (`src/components/shell/SharedStatusStrip.tsx`):** Mounted inside both `AppShell.tsx` (normal & `FOCUS_IN_TAB`) and `StandaloneWindowView.tsx` (`STANDALONE_POPUP` & kiosk `?standalone_tab=...&chrome=none`).
- **Real-Time Telemetry Sources:**
  1. `Online / Offline`: `navigator.onLine` events + authenticated `/api/v1/auth/me` heartbeat (extracted from `WorkspaceStatusBar.tsx:53-100`).
  2. `Sync Queue`: Live subscription to `ProPosOfflineSyncEngine` stats (`queued`, `needs_review`, `rejected`, `FAILED` retry count).
  3. `Session State`: `useInactivityTimeout` remaining seconds / expired / auth-cleared events (`BroadcastChannel("smriti_session_sync")`).
  4. `Shift & Register`: Shared live shift + register selector fed from `AppContent`'s `shifts` (`/api/v1/pos/shifts/`) and `profiles` (`/api/v1/pos/profiles/`) stores (`activeShift = shifts.find(s => s.status?.toUpperCase() === "OPEN")`, exposing live `shift.id`, `shift.register_code || shift.counter_id || profile.code`, and explicit `"NO OPEN SHIFT"` alert when cashier shift policy is `ENABLED` and no shift is open — replacing hardcoded `"REG-01 · Shift Active"` in `BillingTerm.tsx:5034` and never displaying fabricated default text).
- **Collapsible-Only + Mandatory Force-Expand Lock:**
  - Normal healthy state: defaults to `'collapsed'` (slim `24px` status strip/pill) in Billing/Kiosk/Focus modes or `'expanded'` in standard desktop ERP.
  - **Force-Expand Conditions (`criticalLock = offline || sessionExpiringSoon || sessionExpired || stalledSyncQueue`):** Automatically forces `statusStrip = 'expanded'` and **disables collapse control** (`disabled={criticalLock}`, `aria-disabled={criticalLock}`) with clear remediation action (e.g. `Retry Sync`, `Re-authenticate`, `Offline Queue: N pending`) until all three conditions clear.

### 2.3 Persistence (`user + device + module`) & Module Manifest Defaults
- **Device Identity:** Persistent per-browser UUID in `localStorage['smriti_device_id']`.
- **Composite Storage Key:** `smriti_shell_layout:<userId>:<deviceId>:<moduleId>` in `localStorage` + debounced background sync to `/api/v1/layout/preferences` (preserving offline resilience).
- **Module Manifest (`src/layout_engine/layoutManifest.ts` linked to `registeredWorkspaces`):**
  ```ts
  export interface ModuleLayoutManifest {
    moduleId: string;
    defaults: { sidebar: Region3State; topBar: Region3State; bottomBar: Region3State; statusStrip: "expanded" | "collapsed" };
    kioskLock?: {
      locked?: boolean;
      allowedRegions?: Array<"sidebar" | "topBar" | "bottomBar">;
      lockNotice?: string;
    };
  }
  ```
  - Billing modules (`billing-workspace`, `pos`, `credit-billing`, `credit-note`) default to `{ sidebar: 'hidden', topBar: 'collapsed', bottomBar: 'hidden', statusStrip: 'collapsed' }` when running inside main tab, and honor optional `kioskLock` from Company Policy (`BillingProfileService` / admin terminal setting) so cashier terminals cannot accidentally reveal full ERP navigation when locked.

### 2.4 Hotkeys, Command Palette, Accessibility & Breakpoints
1. **Hotkey Reconciliation First:**
   - Resolve `WorkspaceContext` (`F11`) vs `BillingTerm` (`F11`) conflict (move global shell focus toggle off `F11`, keeping `F11` for Billing Direct Scan / Browser Fullscreen as needed).
   - Resolve `App.tsx` (`Ctrl+P`/`Alt+P`) vs `ShortcutContext` (`Alt+P` Open POS) vs `BillingTerm` (`Alt+P` Promos / `Ctrl+P` Reprint).
   - Update `ShortcutPalette.tsx:124` reserved-key validator so built-in shell hotkeys (`Ctrl+B`, `Ctrl+Shift+H`) are registered in `DEFAULT_SHORTCUTS`, listed in **Command Palette (`Alt+Space` / `?`)** and **Shortcut Help**, and wired directly to unified `ShellLayoutState`.
2. **Proposed Shell Hotkeys & Explicit Input-Focus Allowlist (`CHROME_INPUT_ALLOWLIST`):**
   - `ShortcutContext.tsx:399-408` currently returns early whenever focus is inside `<input>`, `<textarea>`, or `<select>`, disabling layout hotkeys during barcode scanning.
   - Define an explicit, minimal **`CHROME_INPUT_ALLOWLIST`** checked **before** the `<input>` early return (capture phase `window.addEventListener('keydown', ..., { capture: true })` with `e.preventDefault()`):
     - Allowlisted chords inside inputs: `Ctrl+B` (toggle sidebar), `Ctrl+Shift+H` (toggle focus mode), `Alt+M` (sidebar alias), `Alt+F` (focus alias), `Alt+Escape` (exit focus mode), `Alt+Space` (command palette).
     - Explicitly **excluded** from allowlist inside inputs: bare `?`, bare letters, `F1`/`F2`/`F4`/`F6`/`F7`/`F8`/`F11`/`F12` (owned by billing screen), `Ctrl+D`/`Ctrl+N`/`Ctrl+R` (billing/browser text shortcuts), ensuring barcode scanner HID input (`digits + Enter`) is never intercepted or mutated and `document.activeElement` stays in `#directStockNo` / `barcodeInputRef`.
   - Register `Ctrl+B` and `Ctrl+Shift+H` in `ShortcutContext` `DEFAULT_SHORTCUTS`, Command Palette (`Alt+Space` / `?`), and Shortcut Help UI, updating `ShortcutPalette.tsx:124` reserved-key validator.
3. **Accessibility, Edge Reveal & Motion Rules:**
   - Every hidden `<ShellRegion>` receives `inert` (`ref.inert = state === 'hidden'`) and `aria-hidden={state === 'hidden'}`, making hidden controls completely non-focusable (`tabIndex` unreachable) without unmounting React children.
   - Edge reveal handles (narrow `6px` hover/focus triggers or subtle corner toggle pill) sit outside the `inert` container with `tabIndex={0}` and `aria-expanded={state !== 'hidden'}` / `aria-controls`.
   - All sidebar/header toggles expose `aria-expanded` & `aria-controls` and prevent mouse-down focus theft (`onMouseDown={(e) => e.preventDefault()}` on chrome buttons when invoked during active scan mode, or explicit keyboard non-steal).
   - Respect `@media (prefers-reduced-motion: reduce)` in `src/index.css` (`transition-duration: 0ms`) and wrap root animations in `<MotionConfig reducedMotion="user">`.
   - Extend responsive breakpoint in `AppShell.tsx` from `<= 767` (mobile) to `<= 1024` (**tablet + mobile**): on `<= 1024px`, `NavRail` renders as an overlay drawer with backdrop, focus trap, `Escape` close, and focus restoration rather than consuming horizontal invoice grid space.

### 2.5 Required Phase 1 Acceptance Tests (Layout System)
1. **Focus Retention Test:** Focus billing scan input (`#directStockNo` / `barcodeInputRef`), select a cart row, toggle `Ctrl+B` and `Ctrl+Shift+H` + click header sidebar toggle -> verify `document.activeElement` stays the exact same DOM node instance, cart item array count & row selection are preserved (zero remount count).
2. **Persistence Test (`user + device + module`):** Save `sidebar='collapsed'` for User A on `pos` and `sidebar='expanded'` on `item-master` -> reload -> verify exact per-module restoration; switch to User B -> verify User B's independent layout state.
3. **Forced Status Strip Expand Test:** Dispatch `window` `offline` event, inactivity session expiry warning, and stalled `ProPosOfflineSyncEngine` item (`needs_review: 1`) -> verify `SharedStatusStrip` force-expands and collapse button becomes disabled until condition clears.
4. **Kiosk Lock Test:** Configure module manifest `kioskLock: { locked: true }` -> verify `Ctrl+B` / edge reveal / toggle controls cannot expose sidebar or ERP navigation.
5. **Input-Focused Hotkey Test:** Place focus directly inside `<input id="directStockNo">` (scan field) and dispatch `Ctrl+B` and `Ctrl+Shift+H` -> verify layout regions toggle while typed characters aren't polluted and focus stays in scan input.

---

## 3. Refactor Sequence: Pre-Requisites vs Parallel Tracks

### Must Complete BEFORE Shell Layout Work (`MOD-01` Layout Refactor)
1. **`MOD-01` Internal Store Unification (Step 0 inside Shell):** Merge `AppShell.tsx` local `railState`/`isFocusMode`, `LayoutEngineProvider`, `WorkspaceContext.focusMode`, and `ShortcutContext` `toggle_sidebar`/`toggle_focus` into one `ShellLayoutState` contract.
2. **`MOD-14` Reactive Sync Queue Selector:** Expose live queue/error/retry stats from `ProPosOfflineSyncEngine` for `SharedStatusStrip`.
3. **`MOD-02` Hotkey Collision Cleanup & Live Shift Prop Wiring:** Resolve `F11` (`WorkspaceContext` vs `BillingTerm`), `Ctrl+P`/`Alt+P` collisions, and remove hardcoded `"REG-01 · Shift Active"` (`BillingTerm.tsx:5034`).

### Safe to Run in Parallel With Shell Layout Work
- `MOD-18` Quarantined legacy directory & root scratch cleanup (`tsconfig.json`-excluded dirs)
- `MOD-17` Python headless/audit helper deduplication (`scripts/lib/`)
- Backend circular dependency breaks in `MOD-03` (`canonical_sales_writer` 4-way cycle), `MOD-09` (`documents_engine <-> numbering` + `EWayBillService` dedup), `MOD-12` (`deps <-> security_matrix`), and `MOD-16` (`backup_engine <-> backup_restore_service`)
- `MOD-04` (`GrnReceiptTab <-> GrnMobileReceivingCards`), `MOD-05` (`itemMaster/types <-> unifiedFieldCatalog`), and `MOD-11` (`ReportDesignerTab` / `reports.py`) internal modularization.

---

## 4. Phase 1 Session Split (One Session Per Module Group — Strict Boundary Gate)

Phase 1 execution is divided into **isolated sessions per module group** (one module group per session, gated on green test runs before advancing):

| Session | Scope | Allowed Edits | Exit Gate |
|---|---|---|---|
| **Session 1 (Strict Baseline Gate)** | `MOD-01` Defect Proof ONLY | **ONLY** add a failing characterization test (`src/tests/shellLayoutRemountFocus.test.tsx`) demonstrating that toggling `zeroChromeFocus` / focus transitions in `AppShell.tsx:225-242` unmounts/remounts child billing inputs and drops focus from `#directStockNo` / `barcodeInputRef`. **Zero production source modifications.** | New test runs and **FAILS** against current `AppShell.tsx` (proving reproduction). Wait for architect sign-off before Session 2. |
| **Session 2** | `MOD-18` (Quarantined Legacy) | Archive/remove `tsconfig.json`-excluded dirs & root scratch scripts. | `tsc --noEmit` + `vite build` pass. |
| **Session 3** | `MOD-01` + Pre-Reqs (`MOD-14` hook, `MOD-02` hotkey/shift cleanup) | Implement unified `ShellLayoutState`, single-tree `AppShell.tsx`, shared `SharedStatusStrip`, `CHROME_INPUT_ALLOWLIST`, `Ctrl+B`/`Ctrl+Shift+H`, and live shift/register state. | All 5 layout tests + Session 1 characterization test turn **GREEN**. |
| **Sessions 4–19** | One session each for `MOD-17`, `MOD-11`, `MOD-10`, `MOD-09`, `MOD-08`, `MOD-06`, `MOD-07`, `MOD-04`, `MOD-05`, `MOD-03`, `MOD-02` (deep split), `MOD-13`, `MOD-19`, `MOD-12`, `MOD-16`, `MOD-15` | Scoped strictly to that session's module + characterization tests. | Module test suite + `governance:all` + `architecture:check` pass before next session. |
