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
  Classification: Phase 0 Layout Architecture Audit & Complete Shortcut Inventory
-->

# Phase 0 — Layout, Chrome, Focus & Shortcut Audit (`docs/refactor/04_layout_audit.md`)

**Rule:** Analysis only. Every line citation and code snippet below is quoted verbatim from the inspected source files.

---

## 1. Shell & Per-Region Inventory

### 1.1 Application Root Shell Gate (`src/App.tsx`)
- **Owning file & lines:** [`src/App.tsx`](file:///f:/SMRITRretailNX-clean/src/App.tsx) (standalone short-circuit before `<AppShell>`, plus standard `<AppShell>` host with `zeroChromeFocus`).
- **Behavior:**
  - When `?standalone_tab=<id>` or `?standalone_sales_order=1` is present (`standaloneWindowActive`), `App.tsx` returns `<StandaloneWindowView>` directly without mounting `<AppShell>`, `<GlobalHeader>`, `<NavRail>`, or `<WorkspaceStatusBar>`:
    ```tsx
    // Pure standalone window short-circuit: never mount AppShell, NavRail, GlobalHeader, or WorkspaceStatusBar
    if (standaloneWindowActive) {
      return (
        <>
          {toastStack}
          <UniversalBrowseEngine userRole={currentUser?.role} />
          <Suspense fallback={<TabLoadingFallback />}>
            <StandaloneWindowView ... />
          </Suspense>
    ```
  - When `standaloneWindowActive` is false and billing is opened with `FOCUS_IN_TAB` (or popup blocked), `App.tsx` passes `zeroChromeFocus={activeZeroChromeFocus}` (`activeZeroChromeFocus = zeroChromeFocusTab && isBillingWindowTab(mapModuleId(activeTab))`) into `<AppShell>` and hides `<DrillDownBreadcrumbs />` (`{!activeZeroChromeFocus && <DrillDownBreadcrumbs />}`).
  - Inside `AppShell`'s main workspace canvas, active tab transitions wrap `{renderTabSafe(activeTab, activeZeroChromeFocus)}` inside `<AnimatePresence mode="wait">` / `<motion.div transition={{ duration: 0.15 }}>` (`src/App.tsx` lines `965-981`), with no `prefers-reduced-motion` guard (`git grep -n "prefers-reduced-motion" -- src/` returned 0 hits).

### 1.2 Outer Shell & Focus Mode (`src/components/shell/AppShell.tsx`)
- **Owning file & lines:** [`src/components/shell/AppShell.tsx`](file:///f:/SMRITRretailNX-clean/src/components/shell/AppShell.tsx#L63-L359).
- **Can it be collapsed/hidden today?**
  - **CRITICAL REMOUNT DEFECT (`AppShell.tsx:225-242` vs `244-358`):** `zeroChromeFocus` uses an early `return (...)` with a **completely different React element tree** (`BreadcrumbProvider > <div data-testid="appshell-zero-chrome-focus"> > <main>`) than standard mode (`BreadcrumbProvider > <div className="flex flex-col ..."> > GlobalHeader/FocusBar + body(NavRail + <main>) + WorkspaceStatusBar`):
    ```tsx
    // src/components/shell/AppShell.tsx:225-242
    if (zeroChromeFocus) {
      return (
        <BreadcrumbProvider activeModuleId={activeModuleId} userRole={userRole} onNavigate={onSelectModule}>
          <div data-testid="appshell-zero-chrome-focus" className="flex flex-col h-screen w-screen overflow-hidden ...">
            <main className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden relative">
              {children}
            </main>
          </div>
        </BreadcrumbProvider>
      );
    }
    ```
    **Focus & State Impact:** Toggling `zeroChromeFocus` unmounts the entire `{children}` subtree and remounts it from scratch, destroying React component state (cart items, direct-entry input buffer) and **clearing focus** from the active billing scan input (`directStockNoRef` / `directBarcodeRef` / `barcodeInputRef`).
  - **Existing `isFocusMode` (`AppShell.tsx:93, 192-204, 252-298, 302`):** Within the standard return tree, `isFocusMode` replaces `<GlobalHeader>` with a `36px` (`h-9`) `#24389c` `"FOCUS MODE"` bar (`AppShell.tsx:252-297`) and sets `railState` to `'HIDDEN'` (`AppShell.tsx:197-198`), unmounting `<NavRail>` (`AppShell.tsx:302`), while leaving `<main>` in the same DOM slot and leaving `<WorkspaceStatusBar>` mounted at the bottom (`AppShell.tsx:349-355`).
- **Mobile vs Tablet Breakpoint (`AppShell.tsx:94-96, 108, 322-324`):**
  ```tsx
  const [isMobileViewport, setIsMobileViewport] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth <= 767,
  );
  ```
  - Only checks `window.innerWidth <= 767` (phone breakpoint). On tablet widths (`768px–1024px`), `NavRail` remains docked inline (`w-64` or `w-16`) rather than switching to an overlay drawer!
  - Mobile drawer (`isMobileNavOpen`, `AppShell.tsx:117-167`) implements focus trapping (`Tab`/`Shift+Tab`), `Escape` close, and restores focus to `previouslyFocused`. Desktop sidebar collapse does NOT adjust viewport inertness for hidden mode because `NavRail` returns `null` when `railState === 'HIDDEN'`.
- **Disconnected Layout State Stores (Verified Defect):**
  - `AppShell.tsx:88-93` maintains local `railState` (`localStorage.getItem('smriti_nav_rail_state')`) and local `isFocusMode` (`React.useState(false)` — **not persisted across reloads**).
  - Meanwhile, [`src/layout_engine/layout_store.tsx`](file:///f:/SMRITRretailNX-clean/src/layout_engine/layout_store.tsx#L108-L118) (`LayoutEngineProvider`) maintains `preferences` (`position`, `collapsed`, `iconOnly`, `sidebarWidth`, `lastWorkspace`, `uxMode`) persisted via `localStorage("smriti_layout_preferences")` + `POST /api/v1/layout/preferences` (`layout_store.tsx:652-690`).
  - `ShortcutContext` (`Alt+M` and `Alt+F`, `ShortcutContext.tsx:217-237, 367-373`) calls `layout_store.toggleSidebar()` and `WorkspaceContext.toggleFocusMode()` — **neither of which controls `AppShell.tsx`'s visible `railState` or `isFocusMode`!**

### 1.3 Header Region (`GlobalHeader.tsx` & `EnterpriseMenuBar.tsx`)
- **Owning files & lines:** [`src/components/shell/GlobalHeader.tsx`](file:///f:/SMRITRretailNX-clean/src/components/shell/GlobalHeader.tsx#L113-L350), [`src/components/shell/EnterpriseMenuBar.tsx`](file:///f:/SMRITRretailNX-clean/src/components/shell/EnterpriseMenuBar.tsx#L1-L661).
- **Geometry:** Fixed `h-12` (`48px`) bar (`GlobalHeader.tsx:116`).
- **Controls:**
  - Sidebar toggle button at `GlobalHeader.tsx:135-152` already exposes `aria-controls="workspace-navigation"` (`line 140`) and `aria-expanded={isMobileViewport ? isMobileNavOpen : !isNavRailCollapsed}` (`line 141`).
  - Renders `<EnterpriseMenuBar>` when `uxMode === 'classic'` (`GlobalHeader.tsx:155-161`) or `<Breadcrumb>` + Omni-Search (`Ctrl+K`) in `'regular'` mode (`lines 163-231`).
  - Right controls (`lines 234-349`): `<CompanySelector />`, Workspace style modal (`!isCashier`), Theme toggle, Focus Mode button (`onToggleFocusMode`, `lines 277-289`), Shortcuts button (`?` / `Alt+Space`, `lines 292-304`), and Notifications dropdown (`lines 307-350`).
- **Collapsibility today:** Not independently collapsible (`expanded` 48px bar, replaced by 36px Focus header under `isFocusMode`, or omitted under `zeroChromeFocus` / `standaloneWindowActive`). Notice `<GlobalHeader>` can become **completely hidden** with zero edge reveal handle when `zeroChromeFocus` or `StandaloneWindowView` (`chrome=none`) is active.

### 1.4 Sidebar Region (`NavRail.tsx`)
- **Owning file & lines:** [`src/components/shell/NavRail.tsx`](file:///f:/SMRITRretailNX-clean/src/components/shell/NavRail.tsx#L27-L351).
- **Type & Geometry:**
  ```tsx
  // src/components/shell/NavRail.tsx:27, 57-59, 103-105
  export type NavRailState = 'EXPANDED' | 'COMPACT' | 'HIDDEN';
  if (railState === 'HIDDEN') { return null; }
  // <aside className={`... ${isExpanded ? 'w-64' : 'w-16'}`}>
  ```
- **Collapsibility today:**
  - Supports 3 declared states (`EXPANDED` `256px` / `COMPACT` `64px` icon rail / `HIDDEN` unmounted).
  - Clicking GlobalHeader's toggle or NavRail footer button (`NavRail.tsx:318-347`) only cycles `EXPANDED <-> COMPACT` (`AppShell.tsx:185-189`); `'HIDDEN'` is only entered indirectly via `isFocusMode` (`AppShell.tsx:198`) or `hideNavRailForClassic` (`AppShell.tsx:80-86` on classic billing/dashboard/launchpad routes).
  - Persisted globally under `localStorage['smriti_nav_rail_state']` (**not** scoped per user + device + module, only `'EXPANDED' | 'COMPACT'`, `AppShell.tsx:170-172`).
  - Rail footer button exposes `aria-expanded={isMobileDrawer ? undefined : isExpanded}` (`NavRail.tsx:335`).

### 1.5 Bottom Footer / Status Bar (`WorkspaceStatusBar.tsx`)
- **Owning file & lines:** [`src/components/shell/WorkspaceStatusBar.tsx`](file:///f:/SMRITRretailNX-clean/src/components/shell/WorkspaceStatusBar.tsx#L19-L136).
- **Geometry:** `footer` at `fixed inset-x-0 bottom-0 z-40 h-8` (`32px`, `line 104`), paired with `pb-8` on `AppShell`'s body (`AppShell.tsx:300`).
- **Collapsibility today:** **Cannot be collapsed.** Only omitted altogether when `standaloneWindowActive` or `zeroChromeFocus` is true (`App.tsx`, `AppShell.tsx:225-242`). No `aria-expanded` or compact pill state exists.

### 1.6 Standalone External Window (`StandaloneWindowView.tsx`)
- **Owning file & lines:** [`src/components/standalone/StandaloneWindowView.tsx`](file:///f:/SMRITRretailNX-clean/src/components/standalone/StandaloneWindowView.tsx#L1488-L1561).
- **Two rendering modes:**
  1. `isZeroChrome = searchParams.get("chrome") === "none" || isBillingWindowTab(standaloneTab)` (`line 1491`) -> renders `<div data-testid="standalone-zero-chrome-shell" className="fixed inset-0 z-[10000] ...">` (`lines 1493-1504`) with **no header bar and no `WorkspaceStatusBar`**.
  2. Default standalone mode (`lines 1510-1560`) -> renders `40px` (`h-10`) header (`Isolated Window`, `Full Screen`, `Dock Back`, Close `X`), still with no `WorkspaceStatusBar`.

### 1.7 Per-Module Shell Overrides (Billing Desk & Sub-Views)
- [`src/components/billing/BillingWorkspace.tsx`](file:///f:/SMRITRretailNX-clean/src/components/billing/BillingWorkspace.tsx#L217-L440):
  - Suppresses its own header (`auxView !== "WORKSPACE" && !salesOrderWorkspaceOpen`, `line 217`), leaving `BillingTerm` full height when on active billing desk.
  - Mounts `<BillingTerm key={initialMode} ... />` (`line 417`). Toggling modes remounts `BillingTerm` when `initialMode` changes, though `AppShell` rail collapse (`EXPANDED <-> COMPACT`) stays outside `<main>` without changing `key`.
- **Billing Scan Input & Grid Focus Behavior (`BillingTerm.tsx` & `SmritiBillingStudio.tsx`):**
  - [`BillingTerm.tsx:6087-6187`](file:///f:/SMRITRretailNX-clean/src/components/billing/BillingTerm.tsx#L6087-L6187): Direct Entry Row (`F11`) renders `#directStockNo` (`ref={directStockNoRef}`, `data-f2-entity="variant"`), barcode input (`ref={directBarcodeRef}`), qty input (`lines 6166-6188` with barcode-scanner-in-qty interception refocusing `directBarcodeRef.current?.focus()` at `line 6180`). `F11` refocuses active scan field (`lines 2032-2038`); `F2` is delegated to `F2DispatcherProvider` via `useF2Screen()` (`line 1806`), which restores focus to `originElementRef` on close (`line 1886`).
  - [`SmritiBillingStudio.tsx:534, 589, 2261-2274`](file:///f:/SMRITRretailNX-clean/src/components/billing/SmritiBillingStudio.tsx#L2261-L2274): `barcodeInputRef` receives focus on mount and after every modal/park/cart action via `setTimeout(() => barcodeInputRef.current?.focus(), 50|60|100)` (`lines 729, 770, 810, 818, 846, 892, 931, 943, 956, 1013, 1050, 1082, 1100, 1128, 1333, 1367`).
  - **What breaks focus on layout toggle today:**
    1. Toggling `zeroChromeFocus` in `AppShell.tsx:225-242` remounts `{children}`, losing all grid selection state (`selectedRowIndex` / `items`) and focus.
    2. Entering/leaving `AppShell` mobile drawer (`AppShell.tsx:129-132`) explicitly moves focus into the drawer and restores it on close (`line 165`), whereas desktop rail toggle (`GlobalHeader.tsx:135`) is a `<button>` that steals DOM focus from `#directStockNo` / `barcodeInputRef` on click!
    3. `ShortcutContext.tsx:399-408` **early-returns when `document.activeElement` is `<input>`**, so keyboard layout shortcuts registered in `ShortcutContext` (`Alt+M`, `Alt+F`) are **dead while typing or scanning inside any scan input**.

---

## 2. Where Operational Indicators Live Today

| Indicator | Current Owner & File:Lines | Persisted / Surfaced Behavior | Gap Relative to Layout Spec |
|---|---|---|---|
| **Online / Offline** | [`WorkspaceStatusBar.tsx:35, 58-100, 123-130`](file:///f:/SMRITRretailNX-clean/src/components/shell/WorkspaceStatusBar.tsx#L58-L130) + [`ProPosOfflineSyncEngine.ts:403-404`](file:///f:/SMRITRretailNX-clean/src/sync/ProPosOfflineSyncEngine.ts#L403-L404) | Listens to `window` `online`/`offline` + polls `/auth/me` every `60_000ms`; shows `"APP CONNECTED" / "CHECKING APP" / "APP UNAVAILABLE"` in `WorkspaceStatusBar`. | **Completely absent** in `StandaloneWindowView.tsx` (`STANDALONE_POPUP` default!) and in `AppShell` `zeroChromeFocus`. Does not auto-expand a status panel when offline. |
| **Sync Queue** | [`src/sync/ProPosOfflineSyncEngine.ts:30-47, 172-404`](file:///f:/SMRITRretailNX-clean/src/sync/ProPosOfflineSyncEngine.ts#L30-L47); queued on failure in `SmritiBillingStudio.tsx:1341` | Persisted in `localStorage["smriti_propos_offline_queue_v1"]` + IndexedDB; tracks `queued`, `synced`, `needs_review`, `rejected`, `FAILED` & `retry_count`. | **Not displayed in any persistent global bar** (`WorkspaceStatusBar.tsx` does not import `ProPosOfflineSyncEngine`). No stalled-sync auto-expand warning exists. |
| **Session State / Timeout** | [`useInactivityTimeout.ts`](file:///f:/SMRITRretailNX-clean/src/hooks/useInactivityTimeout.ts#L154-L189) + [`App.tsx`](file:///f:/SMRITRretailNX-clean/src/App.tsx) + [`WorkspaceStatusBar.tsx:62-74`](file:///f:/SMRITRretailNX-clean/src/components/shell/WorkspaceStatusBar.tsx#L62-L74) | `useInactivityTimeout` shows `InactivityWarningModal` on 15m inactivity; `App.tsx` syncs `LOGOUT` / `COMPANY_SWITCH` via `BroadcastChannel("smriti_session_sync")` + `storage`; `WorkspaceStatusBar` shows `displayUserName`, `displayUserRole`, and `/auth/me` probe. | Session countdown / expiry warning is a transient modal in `App.tsx`, not exposed inside the persistent status strip. `WorkspaceStatusBar` is omitted in popup/focus billing modes. |
| **Shift** | [`BillingWorkspace.tsx:136-139, 353-359`](file:///f:/SMRITRretailNX-clean/src/components/billing/BillingWorkspace.tsx#L353-L359), [`BillingTerm.tsx:5027-5035`](file:///f:/SMRITRretailNX-clean/src/components/billing/BillingTerm.tsx#L5027-L5035), [`SmritiBillingStudio.tsx:597-599, 1199-1206`](file:///f:/SMRITRretailNX-clean/src/components/billing/SmritiBillingStudio.tsx#L597-L600) | Derived from `shifts.find(s => s.status?.toUpperCase() === "OPEN")`. **BUG (`BillingTerm.tsx:5034`):** renders hardcoded literal `"REG-01 · Shift Active"` inside a `hidden lg:flex` header pill! `BillingWorkspace.tsx:354-359` only renders when `auxView !== "WORKSPACE"`. | Not visible in `WorkspaceStatusBar.tsx`, hidden below `lg` (`1024px`) in `BillingTerm`, and hardcoded string in `BillingTerm.tsx:5034`. |
| **Register** | [`BillingWorkspace.tsx:138`](file:///f:/SMRITRretailNX-clean/src/components/billing/BillingWorkspace.tsx#L138), [`SmritiBillingStudio.tsx:600`](file:///f:/SMRITRretailNX-clean/src/components/billing/SmritiBillingStudio.tsx#L600), [`BillingTerm.tsx:5034`](file:///f:/SMRITRretailNX-clean/src/components/billing/BillingTerm.tsx#L5034) | `activeShift?.profileId || activeShift?.counter_id || "REG-01"` fallback. | Same as Shift: not in `WorkspaceStatusBar`, hidden on small viewports, and hardcoded `"REG-01"` in `BillingTerm.tsx:5034`. |

---

## 3. Full Verified Shortcut Map (Global, Shell & Billing Desk)

*(Collected from `git grep -n -E 'addEventListener\(.keydown|onKeyDown'` across `src/` and reading the handlers directly.)*

| Key / Chord | Owner File & Lines | Action | Input-Focused Behavior (`<input>`) | Known Conflicts / Notes |
|---|---|---|---|---|
| `F1` | `BillingWorkspace.tsx:196-200`, `SmritiBillingStudio.tsx:1380-1384` | Switch back to `WORKSPACE`; focus `barcodeInputRef` | Fires (calls `preventDefault()`) | Conflicts conceptually with `BillingTerm` which uses `F11` (not `F1`) for direct scan focus; browser Help (`F1`) suppressed only when billing mounted. |
| `F2` | `F2DispatcherContext.tsx:410` (canonical), `SmritiBillingStudio.tsx:1385-1389` | Open `UniversalBrowseEngine` v2 / `SmritiF2AdvancedItemSearch` | Fires inside `[data-f2-entity]` / `SmritiBillingStudio` | **Dual listener risk:** `BillingTerm` delegates to `F2DispatcherProvider` (`line 1806`), whereas `SmritiBillingStudio` attaches its own `window` `F2` listener (`line 1385`). |
| `Alt+F3` | `ShortcutContext.tsx:55-64` | Switch Company / Tenant (`palette` action) | **Blocked** (`ShortcutContext.tsx:401-408`) | Ignored while scan input is focused. |
| `F3` / `F4` (modal) | `UniversalBrowseEngine.tsx:523-534` | Filter / mode switch inside F2 dialog | Active only when modal open | Safe (modal scoped). |
| `F4` / `Alt+6` | `BillingTerm.tsx:2048-2053`, `SmritiBillingStudio.tsx:1390-1394` | `BillingTerm`: Transaction Browser modal; `SmritiBillingStudio`: focuses `billDiscountInputRef` | Fires (`preventDefault()`) | **`F4` differs** between `BillingTerm` (audit browser) and `SmritiBillingStudio` (bill discount). |
| `F6` | `BillingTerm.tsx:2039-2041` | Open `SmritiF6PromotionalDiscountsModal` | Fires (`preventDefault()`) | Unassigned in `SmritiBillingStudio`. |
| `F7` | `BillingTerm.tsx:2054-2056`, `SmritiBillingStudio.tsx:1396-1402` | `BillingTerm`: Exact Cash settlement; `SmritiBillingStudio`: Save & Print | Fires (`preventDefault()`) | Exact cash vs Save & Print semantics differ slightly across terminals. |
| `F8` | `BillingTerm.tsx:2057-2059`, `SmritiBillingStudio.tsx:1403-1409` | `BillingTerm`: Multi-Tender Settlement Studio; `SmritiBillingStudio`: Settle & Save | Fires (`preventDefault()`) | Shared settlement hotkey. |
| `F9` | `SmritiBillingStudio.tsx:1433-1435` | `window.print()` on receipt modal | Fires only when `showReceiptModal` open | `App.tsx` doesn't bind `F9`. |
| `F11` | `WorkspaceContext.tsx:598-601`, `BillingTerm.tsx:2032-2038` | `WorkspaceContext`: `toggleFocusMode()`; `BillingTerm`: focus `directBarcodeRef` / `directStockNoRef` | Fires (`preventDefault()`) | **ACTIVE CONFLICT:** Both `WorkspaceContext` and `BillingTerm` bind `F11` on `window` simultaneously; neither `stopPropagation()`s the other, AND browser fullscreen uses `F11`. |
| `F12` | `BillingTerm.tsx:2060-2062`, `SmritiBillingStudio.tsx:1410-1420` | Hold / Park Invoice or open Parked Bills | Fires (`preventDefault()`) | Shared cashier hold shortcut (Chromium DevTools `F12` prevented). |
| `Ctrl+K` / `Alt+/` | `GlobalSearch.tsx:143-146`, `ShortcutContext.tsx:86-94` | Open Omni-Search (`setSearchOpen`) | `Ctrl+K` fires everywhere; `Alt+/` **blocked** in `<input>` (`ShortcutContext:401`) | Browser omnibox (`Ctrl+K`) overridden cleanly when auth session exists. |
| `Ctrl+P` / `Alt+P` | `App.tsx:591-594`, `ShortcutContext.tsx:140-149`, `BillingTerm.tsx:2042-2044, 2118-2120`, `SmritiBillingStudio.tsx:1433` | **4-WAY CONFLICT:** `App.tsx` opens `PrintPreviewModal` (`Ctrl+P` & `Alt+P`); `ShortcutContext` maps `Alt+P` to `open_pos`; `BillingTerm` maps `Alt+P` to Define Promos & `Ctrl+P` to Reprint; `SmritiBillingStudio` calls `window.print()`! | `App`, `BillingTerm`, `SmritiBillingStudio` fire in `<input>`; `ShortcutContext` skips `<input>` | High-priority collision (`Ctrl+P` + `Alt+P`). Note `ShortcutPalette.tsx:124` warns users not to bind `Ctrl+P`. |
| `Ctrl+D` / `Alt+D` | `BillingTerm.tsx:2063-2079`, `ShortcutContext.tsx:151-160`, `SmritiBillingStudio.tsx:1390` | `Ctrl+D`: delete selected cart row (`BillingTerm`); `Alt+D`: focus bill discount (`BillingTerm` & `SmritiBillingStudio`) vs `open_dashboard` (`ShortcutContext`)! | `BillingTerm` / `SmritiBillingStudio` fire in `<input>`; `ShortcutContext` skips `<input>` | **`Alt+D` conflict** between Billing bill discount and `ShortcutContext` `open_dashboard`. |
| `Ctrl+N` / `Ctrl+R` / `Alt+N` / `Alt+R` | `BillingTerm.tsx:2109-2118`, `ShortcutContext.tsx:96-105, 162-171` | `BillingTerm`: `Ctrl+N` New Invoice, `Ctrl+R` Return Invoice; `ShortcutContext`: `Alt+N` Sales, `Alt+R` Reports | `BillingTerm` intercepts `Ctrl+N`/`Ctrl+R` (`window` listener) | Note browser New Tab / Reload (`Ctrl+N`/`Ctrl+R`); `ShortcutPalette.tsx:124` blocks binding `Ctrl+N`/`Ctrl+R` in UI customizer! |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | `WorkspaceContext.tsx:612-623` | Global zoom adjust / reset | Fires (`preventDefault()`) | Standard UI zoom controls. |
| `Ctrl+Shift+P` | `WorkspaceContext.tsx:604-609` | Dispatches `smriti_popout_current_tab` | Fires (`preventDefault()`) | External window pop-out trigger. |
| `Alt+Shift+V` | `BillingTerm.tsx:2112-2114` | Void current invoice | Fires | Billing-only. |
| `Alt+M` (`toggle_sidebar`) | `ShortcutContext.tsx:217-226, 368-369` | Calls `LayoutEngineProvider.toggleSidebar()` | **Blocked** (`ShortcutContext.tsx:401-408`) | **BROKEN WIRING:** Calls `layout_store.toggleSidebar()`, which `AppShell.tsx` ignores! |
| `Alt+F` (`toggle_focus`) | `ShortcutContext.tsx:228-237, 370-371` | Calls `WorkspaceContext.toggleFocusMode()` | **Blocked** (`ShortcutContext.tsx:401-408`) | **BROKEN WIRING:** Calls `WorkspaceContext.toggleFocusMode()`, which `AppShell.tsx` (`local isFocusMode`) ignores! |
| `Alt+Escape` | `AppShell.tsx:215-220` | Exits `zeroChromeFocus` back to `dashboard` | Fires (`preventDefault()`) | Added in `v7.2.0` (`FOCUS_IN_TAB`). |
| `?` / `Alt+Space` | `ShortcutContext.tsx:66-74, 411-416` | Toggle `ShortcutPalette` | `?` blocked in `<input>`; `Alt+Space` blocked in `<input>` | `GlobalHeader.tsx:295` provides click trigger. |
| `Escape` | `AppShell.tsx:135`, `GlobalSearch.tsx:154`, `WorkspaceContext.tsx:626`, `BillingTerm.tsx:2080`, `ShortcutPalette.tsx:77`, `EnterpriseMenuBar` | Closes active modal/drawer/edit state/maximized window | Fires | Overlapping non-stopped listeners rely on boolean checks (`if (open)`). |
| Modal/Grid sub-handlers | `NavRail`, `GlobalHeader`, `EnterpriseMenuBar`, `BillingGridColumnSettings`, `InvoiceSettlementD`, `SmritiF6`, `PackingSlipManagementModal`, `ProPos*` | Dialog navigation (`ArrowUp`/`ArrowDown`/`Enter`/`Escape`) | Context-specific | Scoped to active dialog/form control (`BillingTerm` `ArrowUp`/`Down` at `lines 2097-2108` guard against `input`/`select`/`textarea`). |

### Key Implication for Proposed Shell Hotkeys (`Ctrl+B` & `Ctrl+Shift+H`)
1. `ShortcutPalette.tsx:124` explicitly rejects `Ctrl+H` (`Ctrl + H is reserved by the browser`), whereas `Ctrl+B` is Chromium Bookmarks bar toggle (not listed in `line 124`, still needs `e.preventDefault()` on window capture phase). Notice `Ctrl+Shift+H` avoids `Ctrl+H` (if `shiftKey` is checked explicitly), OR SMRITI's own convention uses **`Alt+...`** (`Alt+M`, `Alt+F`) alongside **`Ctrl+B` / `Ctrl+Shift+H`** with explicit capture-phase allowlist bypassing `ShortcutContext`'s `<input>` guard (`ShortcutContext.tsx:399-408`).
2. Before introducing `Ctrl+B` (sidebar) and `Ctrl+Shift+H` (focus mode), the shell **must** unify the broken `AppShell` vs `LayoutEngineProvider` (`toggle_sidebar`) vs `WorkspaceContext` (`toggle_focus`, `F11`) wiring and eliminate the `F11` (`WorkspaceContext` vs `BillingTerm`) and `Ctrl+P`/`Alt+P` collisions.
