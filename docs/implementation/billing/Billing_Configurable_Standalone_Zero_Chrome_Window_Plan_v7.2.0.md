<!--
  Project      : SMRITI Retail OS
  Author       : Jawahar Ramkripal Mallah
  Designation  : Chief Systems Architect & Creator
  Email        : support@smritibooks.com
  Websites     : smritibooks.com | erpnbook.com | aitdl.com
  Version      : 7.2.0
  Created      : 2026-12-14
  Modified     : 2026-12-14
  Copyright    : © SMRITIBooks.com. All Rights Reserved.
  License      : Proprietary Commercial Software
  Classification: Internal Governance & UX Architecture
-->

# SMRITI Implementation Plan — Configurable Standalone Zero-Chrome Billing Window

**Plan Identifier:** IP-BILLING-2026-005  
**Version:** v7.2.0  
**Status:** Completed  
**Author:** Jawahar Ramkripal Mallah  
**Classification:** Internal Governance & UX Architecture

---

## 1. Objective
Ensure clicking any Billing entry point in SMRITI Retail OS (`billing-workspace`, `pos`, `billing`, `credit-billing`, `credit-note`) launches **one configured default window mode** (`STANDALONE_POPUP` by default, or `FOCUS_IN_TAB`), rendering **only the standalone Billing workspace** with zero main-ERP header, sidebar, or status footer—while supporting direct kiosk/PWA deep-linking (`?standalone_tab=billing-workspace&chrome=none`) on the exact same code path.

---

## 2. Business Motivation
Retail cashiers and distributor billing clerks need an uncluttered, distraction-free terminal window, while store managers keep Purchase, Inventory, and Reports open in the main ERP window. Today, clicking Billing embeds the desk inside `AppShell`, and popping it out via `StandaloneWindowView` still leaves `AppShell` mounted underneath plus an extra 40px `Isolated Window` header bar and misses product catalog preloading.

---

## 3. Scope
- Backend: Add `billing_window_mode` (`STANDALONE_POPUP` default, `FOCUS_IN_TAB` alternative) to `BillingProfileService` (`B2C_DEFAULTS`, `B2B_DEFAULTS`, `ALLOWED_EXPLICIT_STATES`) and `BillingConfigurationUpdateRequest` (`backend/app/api/v1/billing.py`).
- Frontend Config UI: Add Billing Window Mode selector to `BillingProfileConfigModal.tsx` and synchronize cached mode into `localStorage`.
- Frontend Window Shell & Launcher:
  - Short-circuit `App.tsx` so `standaloneWindowActive` does not mount `AppShell`, `GlobalHeader`, `NavRail`, or `WorkspaceStatusBar`.
  - Fix `App.tsx` product catalog preloading (`tabNeedsProductCatalog(standaloneTab || activeTab, uxMode)`).
  - Add `chrome=none` zero-chrome rendering in `StandaloneWindowView.tsx` and pass `isStandaloneTab={true}` via `TabRenderer.tsx`.
  - Extend `WorkspaceContext.popOutExternalWindow` with `zeroChrome`, `singletonKey`, and boolean/Window return value so repeated Billing clicks focus the existing window and blocked popups degrade gracefully to `FOCUS_IN_TAB`.
  - Add `zeroChromeFocus` support to `AppShell.tsx` for `FOCUS_IN_TAB` / popup-blocked fallback, plus `BroadcastChannel("smriti_session_sync")` logout/company-switch sync.
- Verification: Add pytest & Vitest coverage and run `tsc --noEmit`, `vitest`, `pytest`, and governance scripts.

---

## 4. Current State
- `WorkspaceContext.popOutExternalWindow` opens `?standalone_tab=<tab>` with `Date.now()` window names (allowing duplicate windows) and returns `void`.
- `App.tsx` renders `<StandaloneWindowView>` *inside* `<AppShell>` and passes `activeTab` (`"dashboard"`) to `tabNeedsProductCatalog`.
- `StandaloneWindowView.tsx` always renders a 40px header bar (`Isolated Window`, `Full Screen`, `Dock Back`, `X`).
- `BillingProfileService` has no `billing_window_mode` policy key.

---

## 5. Gap Analysis
1. Missing centralized configurable default (`STANDALONE_POPUP` vs `FOCUS_IN_TAB`).
2. `AppShell` mounts behind `StandaloneWindowView`, leaking chrome/memory and running duplicate listeners.
3. No `chrome=none` zero-chrome view in `StandaloneWindowView`.
4. `tabNeedsProductCatalog` fails to preload catalog for `?standalone_tab=billing-workspace`.
5. No singleton window reuse or cross-window logout/company-switch synchronization.

---

## 6. Architecture Impact
- Purely UI shell + company policy configuration (`CompanyPolicySetting` JSON key `billing_configuration`); zero PostgreSQL schema or Alembic migrations required.
- Preserves `CanonicalSalesPostingWriter`, `HeadlessBillingCore`, and `apiFetchV1` contracts unchanged.

---

## 7. Proposed Design
- Default policy `billing_window_mode: "STANDALONE_POPUP"` resolved via `BillingProfileService` and cached synchronously in `localStorage` (`smriti_billing_window_mode`) for popup-safe `onClick` launching.
- `App.tsx` intercepts billing routes (`billing-workspace`, `credit-billing`, `credit-note`) via `launchBillingWindow`, focusing `smriti_billing_singleton_<companyId>` or falling back to `FOCUS_IN_TAB` (`zeroChromeFocus`) if popups are blocked.

---

## 8. Files Created
- `docs/implementation/billing/Billing_Configurable_Standalone_Zero_Chrome_Window_Plan_v7.2.0.md`
- `docs/walkthrough/billing/Billing_Configurable_Standalone_Zero_Chrome_Window_v7.2.0.md`
- `backend/app/tests/test_billing_window_mode_policy.py`
- `src/tests/standaloneBillingWindow.test.tsx`

---

## 9. Files Modified
- `backend/app/services/billing_profile_service.py`
- `backend/app/api/v1/billing.py`
- `src/components/billing/modals/BillingProfileConfigModal.tsx`
- `src/contexts/WorkspaceContext.tsx`
- `src/components/shell/TabRenderer.tsx`
- `src/components/standalone/StandaloneWindowView.tsx`
- `src/components/shell/AppShell.tsx`
- `src/App.tsx`
- `docs/implementation/README.md`
- `docs/walkthrough/README.md`
- `CHANGELOG.md`

---

## 10. Dependencies
- None outside existing React 18, FastAPI, Pydantic, Vitest, and Pytest stacks.

---

## 11. Risks
- **Popup Blocker:** Browser may block `window.open()` if invoked asynchronously. Mitigated by synchronous `localStorage`-cached launch + automatic `FOCUS_IN_TAB` fallback.
- **Stale Auth/Tenant in Detached Window:** Mitigated by `BroadcastChannel("smriti_session_sync")` + `storage` listener on logout/company switch.

---

## 12. Rollback Strategy
- Revert modified files via `git checkout`; no DB migrations or irreversible data mutations are introduced.

---

## 13. Verification Plan
- Run `pytest backend/app/tests/test_billing_window_mode_policy.py` and existing billing profile tests.
- Run `npm run lint` (`tsc --noEmit`), `npx vitest run src/tests/standaloneBillingWindow.test.tsx`, and existing billing workspace Vitest suites.
- Run `npm run governance:all` and `npm run architecture:check`.

---

## 14. Test Plan
- Backend: Verify `billing_window_mode` defaults to `STANDALONE_POPUP`, persists `FOCUS_IN_TAB` / `STANDALONE_POPUP`, and rejects invalid values with HTTP 400.
- Frontend: Verify `StandaloneWindowView` omits header/footer in `chrome=none` mode, `AppShell` hides header/nav/footer in `zeroChromeFocus` mode, `popOutExternalWindow` formats `&chrome=none` with singleton window name and falls back when blocked, and `BillingProfileConfigModal` saves `billing_window_mode`.

---

## 15. Documentation Impact
- Implementation Plan & Index (`docs/implementation/`)
- Walkthrough & Index (`docs/walkthrough/`)
- `CHANGELOG.md`

---

## 16. Deployment Plan
- Commit verified changes on `smritiNX` branch and verify all governance/test gates pass before promotion.

---

## 17. Status
Completed

---

## 18. Related ADRs
- `PHASE2B_BILLING_WORKSPACE_BLUEPRINT.md`

---

## 19. Related Walkthroughs
- `docs/walkthrough/billing/Billing_Configurable_Standalone_Zero_Chrome_Window_v7.2.0.md`
