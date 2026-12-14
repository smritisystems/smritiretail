<!--
  Project      : SMRITI Retail OS
  Repository   : SMRITIRetailNX
  Author       : Jawahar Ramkripal Mallah
  Designation  : Chief Systems Architect & Creator
  Email        : support@smritibooks.com
  Websites     : smritibooks.com | erpnbook.com | aitdl.com
  Version      : 7.2.0
  Created      : 2026-12-14
  Modified     : 2026-12-14
  Copyright    : © SMRITIBooks.com. All Rights Reserved.
  License      : Proprietary Commercial Software
  Classification: Internal
-->

# Billing — Configurable Standalone Zero-Chrome Window Walkthrough

**Version:** `v7.2.0`  
**Status:** `Partially Verified` (Frontend & schema/default backend checks verified; live isolated test DB integration persistence pending clean test database)  
**Classification:** Internal Governance & UX Architecture  
**Area:** `billing`

---

## 1. Purpose
Documents the design, implementation, and verification of the configurable single active default Billing Window Launch Mode (`STANDALONE_POPUP` default vs. `FOCUS_IN_TAB`), ensuring any Billing entry point opens cleanly without the main-ERP header, navigation rail, or status footer, while supporting direct kiosk/PWA launch URLs (`?standalone_tab=billing-workspace&chrome=none`) on the exact same zero-chrome path.

---

## 2. Scope
- **Backend Profile Policy & Schema**: Added `billing_window_mode` (`STANDALONE_POPUP` default, `FOCUS_IN_TAB` optional) to `B2C_DEFAULTS`, `B2B_DEFAULTS`, `ALLOWED_EXPLICIT_STATES`, `resolve_transaction_configuration`, and `BillingConfigurationUpdateRequest` (also adding `default_price_level` and `cashier_price_override`).
- **Centralized Window Policy Helper**: Added `src/lib/billingWindowMode.ts` handling mode resolution (`user localStorage override` > `company/branch policy` > `STANDALONE_POPUP`), singleton window naming, `&chrome=none` URL generation, and `window.open` launch with `FOCUS_IN_TAB` fallback when popups are blocked.
- **Settings UI Controls**: Added Section 14 (`Billing Window Launch Mode`) in `BillingProfileConfigModal.tsx` with Company/Branch Default and This Device / Terminal Override selectors.
- **Zero-Chrome Standalone & Focus Shells**: Added pure zero-chrome rendering in `StandaloneWindowView.tsx` (`chrome=none` or `isBillingWindowTab`) and `AppShell.tsx` (`zeroChromeFocus` + `Alt+Escape` exit), wired into `App.tsx` with `BroadcastChannel` + `storage` cross-window session/company sync and standalone product catalog preload.
- **TabRenderer Integration**: Passed `isStandaloneTab` through `TabRenderer.tsx` to `<BillingWorkspace>` across `day-close`, `billing-workspace`, `credit-billing`, `credit-note`, `tax-invoice`, and `sales` views.

---

## 3. Files Created
1. `docs/implementation/billing/Billing_Configurable_Standalone_Zero_Chrome_Window_Plan_v7.2.0.md`: 19-section IPGP implementation plan (`IP-BILLING-2026-005`).
2. `docs/walkthrough/billing/Billing_Configurable_Standalone_Zero_Chrome_Window_v7.2.0.md`: This 13-section WGP walkthrough.
3. `src/lib/billingWindowMode.ts`: Centralized billing window mode resolution, URL builder, and singleton popup launcher.
4. `src/tests/standaloneBillingWindow.test.tsx`: 6 Vitest specs covering zero-chrome standalone shell, focus-mode shell, policy fallback, URL formatting, singleton naming, and config modal controls.
5. `backend/app/tests/test_billing_window_mode_policy.py`: Backend unit & persistence tests for `billing_window_mode` defaults, explicit allowlist validation, and update schema.

---

## 4. Files Modified
1. `backend/app/services/billing_profile_service.py`: Added `billing_window_mode` default (`STANDALONE_POPUP`), allowlist (`STANDALONE_POPUP`, `FOCUS_IN_TAB`), and unconfigured resolution state.
2. `backend/app/api/v1/billing.py`: Added `default_price_level`, `cashier_price_override`, and `billing_window_mode` to `BillingConfigurationUpdateRequest`.
3. `src/components/billing/modals/BillingProfileConfigModal.tsx`: Added Company/Branch Default and Device Override window mode state, persistence, local cache sync, and UI controls.
4. `src/contexts/WorkspaceContext.tsx`: Extended `popOutExternalWindow` to delegate to `openStandaloneExternalWindow` with `zeroChrome`, `singletonKey`, and `fallbackToFloating` options.
5. `src/components/shell/TabRenderer.tsx`: Added `isStandaloneTab?: boolean` to `TabRendererContextProps` and forwarded it to `<BillingWorkspace>` billing routes.
6. `src/components/standalone/StandaloneWindowView.tsx`: Rendered frameless `standalone-zero-chrome-shell` (`fixed inset-0 z-[10000]`) when `chrome=none` or `isBillingWindowTab(standaloneTab)`.
7. `src/components/shell/AppShell.tsx`: Added `zeroChromeFocus` prop (`appshell-zero-chrome-focus`) hiding `GlobalHeader`, `NavRail`, and `WorkspaceStatusBar` with `Alt+Escape` return trigger.
8. `src/App.tsx`: Short-circuited before `<AppShell>` when `standaloneWindowActive`, preloaded product catalog for `resolvedStandaloneTab || activeTab`, intercepted Billing navigation per `getResolvedBillingWindowMode()`, and synced logout/company switch across windows.
9. `docs/implementation/billing/Billing_Configurable_Standalone_Zero_Chrome_Window_Plan_v7.2.0.md`: Updated status from `In Progress` to `Completed` (implementation complete; DB persistence verification noted).
10. `docs/implementation/README.md`, `docs/walkthrough/README.md`, `CHANGELOG.md`: Synchronized governance indices and changelog.

---

## 5. Architecture Decisions
1. **Single Configured Active Default Mode**: Clicking Billing executes **one** active mode rather than offering conflicting entry points, with `STANDALONE_POPUP` as out-of-the-box default and `FOCUS_IN_TAB` as both an admin/device option and automatic popup-blocker fallback.
2. **Per-Company-Scoped Singleton Popup Name**: Popups are named per tenant/company ID via `getBillingSingletonWindowName()` (`smriti_billing_<companyId>`) so switching company or double-clicking focuses the existing window rather than spawning duplicates.
3. **Pure Zero-Chrome Path Shared With Kiosk/PWA**: `StandaloneWindowView` suppresses the 40px standalone header whenever `chrome=none` or `isBillingWindowTab(standaloneTab)`, ensuring interactive popups and bookmarkable kiosk tabs render identically.
4. **Cross-Window Session Synchronization**: Logout or company selection in either window broadcasts via `BroadcastChannel("smriti_session_sync")` and `localStorage` storage events so standalone Billing windows clear stale session state.

---

## 6. Design Rationale
POS cashiers and wholesale operators need maximum screen density and zero distraction from ERP navigation chrome while preventing accidental navigation out of active invoices. Centralizing launch logic in `src/lib/billingWindowMode.ts` prevents divergence between header/nav clicks, keyboard shortcuts, and external pop-out helpers while gracefully degrading to same-tab focus mode (`Alt+Escape` exit) when browser popup blockers intervene.

---

## 7. Implementation Summary
- Backend configuration store (`BillingProfileService`) now recognizes `billing_window_mode` in effective profile defaults (`STANDALONE_POPUP`) and validates overrides against `{"STANDALONE_POPUP", "FOCUS_IN_TAB"}`.
- `BillingProfileConfigModal.tsx` saves company/branch defaults via `PUT /api/v1/billing/configuration` and terminal overrides in `localStorage`.
- `App.tsx` loads `/api/v1/billing/profile` during `fetchSystemState()`, preloads item master data for `resolvedStandaloneTab || activeTab`, routes Billing tab selections through `getResolvedBillingWindowMode()`, and bypasses `AppShell` completely when `?standalone_tab=...` is active.

---

## 8. Tests Executed
- `npm run lint` (`tsc --noEmit`)
- `npx vitest run src/tests/standaloneBillingWindow.test.tsx src/tests/standaloneWindowPrint.test.tsx src/tests/billingWorkspaceConvergence.test.ts src/tests/canonicalBillingConsolidation.test.ts`
- `pytest --noconftest backend/app/tests/test_billing_window_mode_policy.py -k "defaults_and_schema" -v`
- `npm run architecture:check`
- `npm run governance:all`

---

## 9. Verification Results
- TypeScript check (`npm run lint`): passed with exit code `0`.
- Vitest (4 files, 24 tests): all `24/24` passed in node SSR/mocked runtime (`standaloneBillingWindow.test.tsx` `6/6`, `standaloneWindowPrint.test.tsx` `3/3`, plus convergence suites).
- Backend unit test (`test_billing_window_mode_defaults_and_schema`): `1 passed, 1 deselected` under `pytest --noconftest`.
- Architecture & Governance checks (`npm run architecture:check` `11/11`, `npm run governance:all` including print architecture `34/34`): exited `0`.

---

## 10. Known Limitations
- The database-backed persistence test `test_billing_window_mode_policy_persistence_and_validation` in `backend/app/tests/test_billing_window_mode_policy.py` was not executed against live PostgreSQL because `run_test_suite.py` safety guard refused to alter the existing `smritisys` database on `127.0.0.1:2781` (missing `smriti_test_database_marker`).
- Interactive popup launching (`window.open`) was verified in Vitest via DOM/window mocks rather than a live Chromium multi-window session.

---

## 11. Future Work
- Provision a dedicated disposable test database matching `SMRITI_TEST_DATABASE_URL` and execute `python backend/scripts/run_test_suite.py backend/app/tests/test_billing_window_mode_policy.py`.
- Optionally add a Playwright multi-window end-to-end spec verifying live Chromium popup focus and `BroadcastChannel` logout sync.

---

## 12. Related ADRs
- `PHASE2B_BILLING_WORKSPACE_BLUEPRINT.md`

---

## 13. Related Walkthroughs
- `docs/walkthrough/billing/Phase2C_Canonical_Sales_Writer_Execution_v4.14.0.md`
