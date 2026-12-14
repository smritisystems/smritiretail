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
  Classification: Phase 0 Unverified Items, Analysis Gaps & Settlement Checks
-->

# Phase 0 — Unverified Claims, Methodological Limits & Settlement Checks (`docs/refactor/07_unverified_and_gaps.md`)

**Rule:** Any claim, flag, or behavioral detail not settled by full manual inspection or live runtime test execution is marked `UNVERIFIED` below with the exact check required to settle it.

---

## 1. Per-File Semantic Depth (`SCRIPTED_AST_AND_CONTENT_SCAN` vs Line-by-Line Eye Review)
- **Status:** `UNVERIFIED` (for subtle business logic / non-AST semantic bugs across full bodies of the `3,903` analyzed files outside the manually inspected shell/billing/certificate core).
- **What IS Verified:**
  - All `3,903` `ANALYZED` files (including `src/` `918`, `backend/` `1,469`, `scripts/` `519`, `.architecture/` `954`, `other/` `43`) were opened and parsed end-to-end by rerunnable scripts under [`docs/refactor/tools/`](file:///f:/SMRITRretailNX-clean/docs/refactor/tools/extract_mechanical.py) for exact `LOC`, `imports`, `exports`, `DB tables`, `API routes`, `external services`, `>800 LOC`, `TODO/FIXME`, regex/AST `inline business math`, `mixed concerns`, and normalized AST duplicate detection.
  - All `954` `.architecture/certificates/*.json` files were validated against the JSON certificate schema emitted by [`scripts/lib/certificate_manager.py`](file:///f:/SMRITRretailNX-clean/scripts/lib/certificate_manager.py#L35-L137) (`954/954` conforming, `0` anomalies).
  - Core shell, layout, sync, and billing focus files (`AppShell.tsx`, `StandaloneWindowView.tsx`, `GlobalHeader.tsx`, `NavRail.tsx`, `WorkspaceStatusBar.tsx`, `EnterpriseMenuBar.tsx`, `layout_store.tsx`, `ShortcutContext.tsx`, `ShortcutPalette.tsx`, `WorkspaceContext.tsx`, `App.tsx`, `BillingWorkspace.tsx`, `BillingTerm.tsx` scan/shortcut/shift sections, `SmritiBillingStudio.tsx` scan/shortcut sections, `ProPosOfflineSyncEngine.ts`) were manually read with `read_file`.
- **What Remains `UNVERIFIED`:**
  - Deep line-by-line human/agent semantic audit of all `219` files exceeding `800 LOC` (specifically business logic accuracy inside `footwearStyleCatalog.ts` `17,084 LOC`, `BillingTerm.tsx` `7,458 LOC`, `PoSizewiseTab.tsx` `6,576 LOC`, `PsvTab.tsx` `6,063 LOC`, `ReportDesignerTab.tsx` `5,776 LOC`, `unified_ledger.py` `5,397 LOC`, `purchase.py` `4,788 LOC`, `SalesStudioTab.tsx` `4,743 LOC`, `reports.py` `4,665 LOC`).
- **Check That Would Settle It:**
  - During per-module Phase 1 entry (starting from lowest-risk order in `06_proposed_plan.md`), read each target module's full files before writing its characterization tests.

---

## 2. Static `dead code candidate` Flags (`63` in `src/`, `60` in `backend/`)
- **Status:** `UNVERIFIED` (candidates only — static import graph cannot prove runtime unreachability where dynamic dispatch exists).
- **Root Causes Creating False-Positive Risk:**
  1. [`TabRenderer.tsx`](file:///f:/SMRITRretailNX-clean/src/components/shell/TabRenderer.tsx) resolves module views dynamically via string `tabId` and `React.lazy(...)` / object maps, though direct static `import` statements inside `TabRenderer.tsx` DO register in `global_graph.json`.
  2. Components referenced via `tsconfig.json:28-35` exclusion list (`src/db/*`, `src/bootstrap/*`, `src/modules/dev_tracker/*`) are confirmed excluded from compilation, whereas other `0 static inbound` files (e.g., `src/components/DashboardTab.tsx`, `src/components/WorkspaceTaskbar.tsx`, `src/components/billing/propos/*`, `src/layout_engine/NavRenderer.tsx`) require runtime route/string search verification.
  3. Python Alembic hooks, FastAPI dependency injection, or `importlib.import_module` dynamic imports can invoke backend modules without top-level static `import` statements.
- **Check That Would Settle It:**
  - Run `npx vite build --metafile` (or `rollup-plugin-visualizer`) for `src/` bundle reachability + `git grep` for string component/module names + `vulture backend/app/` for Python unused symbol confirmation before deleting any file outside `tsconfig.json`'s exclude list.

---

## 3. Non-Test Dynamic Coverage (`tests_covering_it = NONE` on API/Integration Paths)
- **Status:** `UNVERIFIED` (route-based integration coverage not fully captured by static Python/TS import edges).
- **Why:** Backend E2E/integration tests (`backend/app/tests/*`, `scripts/run_*_uat.py`) often exercise FastAPI routers and services over ASGI `TestClient` / HTTP URLs (`/api/v1/billing/...`, `/api/v1/sales/...`) rather than directly importing every downstream service file.
- **Check That Would Settle It:**
  - Run pytest + Vitest with coverage enabled (`pytest --cov=app --cov-report=json` against an isolated test PostgreSQL DB + `npx vitest run --coverage`) to map actual executed line coverage per file.

---

## 4. Database-Backed Backend Tests on Local Environment
- **Status:** `UNVERIFIED` (against live local PostgreSQL test instance).
- **Evidence:** Earlier session execution showed local `127.0.0.1:2781` runs non-test `smritisys` DB lacking `smriti_test_database_marker`, so `backend/scripts/run_test_suite.py` safely refuses execution.
- **Check That Would Settle It:**
  - Provision a disposable PostgreSQL instance matching `SMRITI_TEST_DATABASE_URL` and execute `python backend/scripts/run_test_suite.py`.

---

## 5. Runtime Browser Behavior for Layout Focus, Hotkey Bindings & Status Strip Shift/Register Fallback
- **Status:** `UNVERIFIED` — **All hotkey bindings (including `Ctrl+B`, `Ctrl+Shift+H`, and `Alt+Space`, alongside existing shell/billing chords) are pending live-browser testing.**
- **What Remains Uncertain:**
  - Whether Chromium intercepts `Ctrl+B`, `Ctrl+Shift+H`, or `Alt+Space` at the OS/browser accelerator level before JS `window.addEventListener('keydown', ..., { capture: true })` receives them on Windows/macOS Chrome, Edge, and installed PWA standalone windows.
  - Exact DOM `activeElement` identity retention across Flexbox CSS `w-0` + `inert` transitions in live Chromium during barcode scanner rapid-keystroke bursts (`Enter`-terminated HID input).
  - Status Strip Unavailability Contract (to be implemented & verified in Session 3): When live shift or register data is unavailable (empty `/api/v1/pos/shifts/` or `/api/v1/pos/profiles/`, offline cold start, or API error), the shared `SharedStatusStrip` MUST display `"unknown"` (never hardcoded `"REG-01 · Shift Active"`) and **force-expand** (locked against collapse) until real shift/register state resolves.
- **Check That Would Settle It:**
  - Execute a Playwright Chromium test (`page.keyboard.press('Control+b')`, `page.keyboard.press('Control+Shift+H')`, `page.keyboard.press('Alt+Space')`) inside an active `<input id="directStockNo">` and assert `document.activeElement.id === 'directStockNo'` + `computedStyle` dimensions, plus missing-shift state rendering `"unknown"` with forced expansion.

---

## 6. Inline Business Math & Mixed Concerns Thresholds
- **Status:** `UNVERIFIED` false-positive rate per occurrence.
- **Why:** `extract_mechanical.py` flags `"inline business math"` via AST/regex matches on tax/discount/pricing arithmetic inside `src/` & `backend/`; legitimate pure UI rounding helpers (e.g. display formatters) or backend calculation engines intentionally doing math (`canonical_sales_writer.py`, `billingPreview.ts`) must be triaged manually before extracting math out of `BillingTerm.tsx` (`7,458 LOC`) / `SmritiBillingStudio.tsx` (`3,454 LOC`).
- **Check That Would Settle It:**
  - Inspect flagged line numbers in `src_files.csv` & `backend_files.csv` per module right before refactoring that module.

---

## 7. Amendment Appendix 1: Complete Evidence for All 114 Remaining `EXCLUDED` Files (`.py`, `.sql`, `.json`, `.ts`, `.tsx`, `.js`)

**Audit Catch & Promotion:** During runtime-reference verification of excluded JSONs (`git grep`), we discovered that the `8` JSON files under `docs/legacy_blueprints/shoper9/` are generated by `scripts/shoper9_blueprint_parser.py:30` and loaded at runtime by `backend/app/services/system_parameter.py:64-89` (`canonical_mapping.json`, `parameters.json`) and Alembic `v1472_backfill_canonical_codes.py:78`. All `8` files were **promoted to `ANALYZED` (`MOD-12`)**, updating the Phase 0 balance to `3,911 ANALYZED + 6,580 EXCLUDED = 10,491`.

Remaining `EXCLUDED` files in target extensions: `0` `.ts`, `0` `.tsx`, `3` `.js`, `18` `.json`, `86` `.py`, `7` `.sql` = **`114` files** (zero runtime imports inside active `src/` or `backend/app/` modules; `docs/reports/history.json` is written only by `dev_tracker`).

| Ext | Category | Path | Observed File Header / JSON Keys / Generator Evidence |
|---|---|---|---|
| `.js` | `LEGACY_VENDOR_HELP_DUMP` | `shoper9/ehlpdhtm.js` | // eHelp? Corporation Dynamic HTML JavaScript / // Copyright? 1998-2003 eHelp? Corporation.All rights reserved. / // Version=4.82 / // Warning:Do not  |
| `.js` | `LEGACY_VENDOR_HELP_DUMP` | `shoper9pos/ShoperPOS/ehlpdhtm.js` | // eHelp? Corporation Dynamic HTML JavaScript / // Copyright? 1998-2003 eHelp? Corporation.All rights reserved. / // Version=4.82 / // Warning:Do not  |
| `.js` | `LEGACY_VENDOR_HELP_DUMP` | `shoper9pos/ehlpdhtm.js` | // eHelp? Corporation Dynamic HTML JavaScript / // Copyright? 1998-2003 eHelp? Corporation.All rights reserved. / // Version=4.82 / // Warning:Do not  |
| `.json` | `GENERATED_AUDIT_OR_MOCK_HTML` | `UX_FIELD_GOVERNANCE_AUDIT.json` | Generator: scripts/ci_ux_field_governance_guard.py:640; JSON keys=['title', 'version', 'fingerprint', 'status', 'statistics', 'passed_checks', 'violations_count'] (55,934 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `artifacts/headless-billing/test_results.json` | JSON keys=['metadata', 'summary', 'test_suites', 'evidence_artifacts'] (6,382 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `audit/SMRITI_MODULE_AUDIT.json` | JSON keys=['audit', 'modules', 'prioritized_findings', 'template_readiness'] (29,775 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `audit/barcode-overlap-v6.49.2/reports/AUDIT_SUMMARY.json` | JSON array len=4 (8,414 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `audit/barcode-overlap-v6.49.2/reports/BLACK_37_audit.json` | JSON keys=['variant', 'barcode', 'master_zpl_command', 'runtime_zpl_command', 'master_collision', 'runtime_status', 'fonts'] (1,935 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `audit/barcode-overlap-v6.49.2/reports/BLACK_40_audit.json` | JSON keys=['variant', 'barcode', 'master_zpl_command', 'runtime_zpl_command', 'master_collision', 'runtime_status', 'fonts'] (1,935 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `audit/barcode-overlap-v6.49.2/reports/TOUPE_37_audit.json` | JSON keys=['variant', 'barcode', 'master_zpl_command', 'runtime_zpl_command', 'master_collision', 'runtime_status', 'fonts'] (1,935 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `audit/barcode-overlap-v6.49.2/reports/TOUPE_42_audit.json` | JSON keys=['variant', 'barcode', 'master_zpl_command', 'runtime_zpl_command', 'master_collision', 'runtime_status', 'fonts'] (1,935 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/diagnostic_reports/html_forensic_breakdown.json` | JSON keys=['total_files', 'total_bytes', 'total_lines', 'categories', 'top_30', 'all_files'] (24,977 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/diagnostic_reports/html_language_share_audit.json` | JSON keys=['total_files', 'total_bytes', 'total_lines', 'categories', 'top_30', 'cleanup_candidates', 'all_files'] (11,193 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/diagnostic_reports/schema_integrity_report.json` | JSON keys=['eway_bills', 'ecom_channels', 'ecom_sku_mappings', 'ecom_order_imports', 'ecom_stock_sync_logs', 'ecom_reconciliations'] (22,903 bytes) |
| `.json` | `DOCUMENTATION_AND_LEGACY_BLUEPRINT` | `docs/legacy/shoper/SH9_CONFIG_CATALOG.json` | Generator: scripts/admin/sh9_cfg_extract.py:266; JSON keys=['metadata', 'categories_breakdown', 'tables_discovered', 'parameters', 'lookups'] (126,748 bytes) |
| `.json` | `DOCUMENTATION_AND_LEGACY_BLUEPRINT` | `docs/reports/history.json` | Generator/Reader: backend/app/dev_tracker/scanner.py:776 & reports.py:46 (dev-tracker metrics history); JSON array len=60 (13,672 bytes) |
| `.json` | `DOCUMENTATION_AND_LEGACY_BLUEPRINT` | `docs/ux-audit/article-numbering/audit_metadata.json` | JSON keys=['url', 'captures', 'field_labels', 'responsive_layout', 'variant_details'] (2,417 bytes) |
| `.json` | `GENERATED_AUDIT_OR_MOCK_HTML` | `legacy_products_dry_run_report.json` | Generator: scripts/report_legacy_products_dry_run.py:123; JSON array len=1405 (607,783 bytes) |
| `.json` | `LOCKFILE` | `package-lock.json` | npm lockfile (221,799 bytes): { / "name": "smriti-retail-os", / "version": "6.99.33", / "lockfileVersion": 3, / "requires": true, |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `reports/historical_stock_apply.json` | JSON keys=['status', 'mode', 'database', 'source', 'company_id', 'branch_id', 'executed_at'] (3,904,743 bytes) |
| `.json` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `reports/historical_stock_reconciliation.json` | JSON keys=['status', 'mode', 'database', 'source', 'company_id', 'branch_id', 'executed_at'] (3,904,742 bytes) |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/analyze_exact_schema.py` | #!/usr/bin/env python / """ / SMRITI Staging Analysis - Phase 2: Exact Schema Difference Analysis / ================================================== |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/analyze_exact_schema_v2.py` | #!/usr/bin/env python / """ / SMRITI Staging Analysis - Phase 2: Exact Schema Difference Analysis (v2) / ============================================= |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/analyze_regression_failures.py` | #!/usr/bin/env python / """ / SMRITI Staging Analysis - Phase 1: Detailed Regression Test Failure Diagnosis / ======================================== |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/analyze_schema_state.py` | #!/usr/bin/env python / """ / Check schema state and identify which migrations have already been applied / but not yet stamped in alembic_version. |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_alembic_version.py` | import psycopg2 / conn = psycopg2.connect(host='localhost', user='postgres', password='postgres', dbname='smritisys') / cur = conn.cursor() / cur.exec |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_companies_schema.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smritisys') / cur = conn.cursor() / cur.execute(""" |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_control_plane_tables.py` | import psycopg2 / for db_name in ['smritisys', 'smriti001']: / try: / conn = psycopg2.connect(f'postgresql://postgres:postgres@localhost:5432/{db_name |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_function.py` | #!/usr/bin/env python3 / """Check the function fn_reconcile_inventory_state.""" / import asyncio / from sqlalchemy import text |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_payment_table.py` | import psycopg2 / databases_to_check = ['smritisys', 'smriti001'] / for db_name in databases_to_check: / try: |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_schema_drift.py` | #!/usr/bin/env python3 / """Check for schema drift in smritisys.""" / import asyncio / from sqlalchemy import text |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_smriti001_tables.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smriti001') / cur = conn.cursor() / cur.execute("SELECT table |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_smritisys_state.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smritisys') / cur = conn.cursor() / # Check if payment_transa |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_triggers.py` | #!/usr/bin/env python / """Check for triggers on products table.""" / import asyncio / from app.core.config import settings |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/check_triggers_detailed.py` | #!/usr/bin/env python3 / """Check for triggers in the database, including product-related triggers.""" / import asyncio / from sqlalchemy import text |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/cleanup_old_revision.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smritisys') / cur = conn.cursor() / # Check if old revision e |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/create_staging_clones.py` | #!/usr/bin/env python / """ / Create staging database clones using subprocess isolation. / Each operation happens in a fresh process to avoid session  |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/create_test_db.py` | import os / import asyncio / from sqlalchemy.ext.asyncio import create_async_engine / from app.db.base import Base |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/debug_crm_service.py` | import asyncio / from app.db.session import async_session / from app.api.deps import TenantContext / from app.services.crm import CrmService |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/debug_return_trace.py` | import asyncio / import uuid / from httpx import AsyncClient, ASGITransport / from sqlalchemy import select, text |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/diagnose_schema.py` | import psycopg2 / import sys / DBs = ['smritisys', 'smriti001'] / for db_name in DBs: |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/drop_trigger.py` | #!/usr/bin/env python3 / """Drop the inventory reconciliation trigger and function that causes double-incrementing.""" / import asyncio / from sqlalch |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/fresh_db_parity_proof.py` | """ / SMRITI Fresh DB Schema Parity + Upgrade/Downgrade Proof / ======================================================== / Sections: |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/generate_secrets.py` | #!/usr/bin/env python3 / """ / SMRITI Retail OS - Secure Secrets Generator / Generates cryptographically secure random secrets for production deployme |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/generate_tt_tax_in.py` | """ / Project      : SMRITI Retail OS / Author       : Jawahar Ramkripal Mallah / Designation  : Chief Systems Architect & Creator |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/inspect_payment_schema.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smriti001') / cur = conn.cursor() / # Get the schema for paym |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/list_barcodes_cli.py` | import asyncio / from sqlalchemy import text / from sqlalchemy.ext.asyncio import create_async_engine / async def main(): |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase10_master_gate_verification.py` | #!/usr/bin/env python3 / """ / PHASE 10: Master Gate Verification (G01-G09) / Final comprehensive verification before MIGRATION INTEGRITY sign-off |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase1_corrected.py` | """ / PHASE 1 CORRECTED: Fresh Database with Proper Alembic Configuration / """ / import psycopg2 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase1_create_fresh_db.py` | """ / PHASE 1: Fresh Database Diagnostic / Create smriti_diag_fresh and prepare for alembic upgrade head test / """ |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase1_triage.py` | """ / PHASE 1 TRIAGE: Schema-Only Migration Analysis / For each of 70 missing tables: / - Model existence |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase2a_compare_fresh_smriti001.py` | """ / PHASE 2A: Schema Comparison (Corrected) / Compare fresh database vs smriti001 for schema parity / """ |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase2a_schema_comparison.py` | """ / PHASE 2A: Schema Comparison / Compare fresh database vs smriti001 for schema parity / """ |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase2b_analyze_extra_tables.py` | """ / PHASE 2B: Analyze extra tables in smriti001 (not in fresh DB) / Classify: Control-Plane, Canonical, Legacy, Business-Data / """ |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase2b_check_alembic_versions.py` | """ / PHASE 2B: Check alembic versions in all databases / """ / import psycopg2 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase2b_check_data_in_extra_tables.py` | """ / PHASE 2B: Check if extra tables in smriti001 contain data / Critical for deciding: can we drop them or do they have business records? / """ |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase2b_check_smritisys.py` | """ / PHASE 2B: Check smritisys (control-plane) for divergence / """ / import psycopg2 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase2b_check_smritisys_data_tables.py` | """Check if data-bearing tables exist in smritisys""" / import psycopg2 / data_tables = ['communicator_logs', 'communicator_templates', 'invoice_docum |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase3_check_schema.py` | """Check companies table schema""" / import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smritisys') / cur = conn |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase3_fresh_db_test.py` | """ / PHASE 3: Fresh Database Migration Test / Test all new migrations on a completely fresh database / """ |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase3_validate_company_codes.py` | """ / PHASE 3: Company Code Constraint Validation / Check for violations of company_code standard: 3 alphanumeric [A-Z0-9], range 001-999, reserved: 0 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase7_verify_alembic_parity.py` | #!/usr/bin/env python3 / """ / PHASE 7: Alembic Parity Verification / Requirement: Both smritisys and smriti001 must have same current alembic HEAD |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase8_verify_schema_parity.py` | #!/usr/bin/env python3 / """ / PHASE 8: Schema Parity - Canonical Tables List / Requirement: Verify specific critical tables exist in all 3 databases |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/phase9_git_scope_analysis.py` | #!/usr/bin/env python3 / """ / PHASE 9: Git Scope Analysis / Requirement: Classify all changed/new files into categories |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/query_users.py` | import asyncio / from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker / from sqlalchemy import text / from backend.app.core.conf |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/reconcile_check_db_state.py` | import asyncio / from sqlalchemy import text / from sqlalchemy.ext.asyncio import create_async_engine / async def check_db(db_name): |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/reconcile_check_fresh_db.py` | from sqlalchemy import text, create_engine / from sqlalchemy.pool import NullPool / admin_url = 'postgresql://postgres:postgres@localhost:5432/postgre |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/reconcile_direct_inspect.py` | from sqlalchemy import text, create_engine, inspect / from sqlalchemy.pool import NullPool / # Connect to fresh test DB directly using sync engine / u |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/reconcile_fresh_db_test.py` | #!/usr/bin/env python3 / """ / FRESH DATABASE REPRODUCIBILITY TEST / Rule: ONLY alembic upgrade head |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/reconcile_missing_tables_list.py` | from sqlalchemy import create_engine, inspect / from sqlalchemy.pool import NullPool / dbs = { / 'Fresh': 'postgresql://postgres:postgres@localhost:54 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/reconcile_table_comparison.py` | from sqlalchemy import create_engine, inspect / from sqlalchemy.pool import NullPool / print("TABLE COMPARISON: FRESH VS PRODUCTION") / print("=" * 70 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/staging_probe.py` | import psycopg2 / conn = psycopg2.connect(dbname='postgres', user='postgres', password='postgres', host='localhost', port=5432) / cur = conn.cursor()  |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/staging_reconciliation_execute.py` | #!/usr/bin/env python / """ / SMRITI Brownfield Reconciliation — Staging Execution Only / ========================================================== |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/staging_validation_execute.py` | #!/usr/bin/env python / """ / SMRITI Brownfield Reconciliation — Staging Validation (Clones Already Exist) / ========================================= |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/staging_validation_v1390_v1391.py` | """ / Staging Validation: Run v1390/v1391 migrations and verify schema integrity. / Date: 2026-08-30 / Purpose: Validate the approved migration set in |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/stamp_migrations_smriti001.py` | """ / Stamp smriti001 to correct alembic revision. / The schema changes from v1376-v1382 appear to have been applied, / but alembic_version is still a |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/temp_check_cols.py` | import psycopg2 / import os / os.environ['POSTGRES_PASSWORD'] = 'postgres' / os.environ['POSTGRES_USER'] = 'postgres' |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/terminate_sessions.py` | #!/usr/bin/env python / """ / Force-terminate all sessions on production databases to enable cloning. / Uses multiple strategies to ensure all connect |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/test_authenticated.py` | """ / Project      : SMRITI Retail OS / Author       : Jawahar Ramkripal Mallah / Email        : support@smritibooks.com |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/test_cloning.py` | #!/usr/bin/env python / """Quick test of database cloning.""" / import psycopg2 / conn = psycopg2.connect(dbname='postgres', user='postgres', password |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/test_tenants_direct.py` | import asyncio / import httpx / from app.main import app / async def test(): |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/test_training_read.py` | """ / Project      : SMRITI Retail OS / Author       : Jawahar Ramkripal Mallah / Email        : support@smritibooks.com |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_backup_smriti001.py` | """ / SMRITI smriti001 backup via pg_dump equivalent (Python psycopg2 COPY). / Takes a SQL-script-style backup of all tables by dumping schema + COPY  |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_bootstrap_trace.py` | import asyncio / import traceback / from app.db.session import async_session / from app.services.auth import AuthService |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_check2.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smriti001') / cur = conn.cursor() / cur.execute("SELECT id, c |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_check_invoices.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smriti001') / cur = conn.cursor() / cur.execute("SELECT COUNT |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_check_products.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smriti001') / cur = conn.cursor() / cur.execute("SELECT id, c |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_cleanup_hist_test.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smriti001') / cur = conn.cursor() / cur.execute("DELETE FROM  |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_db_check.py` | import asyncio / from sqlalchemy.ext.asyncio import create_async_engine / from sqlalchemy import text / from app.core.config import settings |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_db_probe.py` | import psycopg2 / DBS = ['smritisys', 'smriti001'] / TARGETS = ['companies', 'company_database_registries', 'products', 'control_psv_configs', 'sales_ |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_full_restore.py` | import io / import psycopg2 / DUMP_PO = r"F:\SMRITRretailNX\backups\smriti001_pre_phase1_po_recon.sql" / DUMP_SO = r"F:\SMRITRretailNX\backups\pre_bra |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_g09_verify.py` | import asyncio / import os / import sys / from sqlalchemy import text |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_reset_admin_p_2.py` | import asyncio / from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker / from sqlalchemy import text / from backend.app.core.conf |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_reset_admin_pa.py` | import asyncio / import hashlib / import os / from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_reset_g09_db.py` | import os / import socket / import sys / import psycopg2 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_restore_sales_orders.py` | import io / import psycopg2 / BACKUP_FILE = r"F:\SMRITRretailNX\backups\pre_branch_key_reconcile_20260826.sql" / DB_URL = "postgresql://postgres:postg |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_schema_check.py` | import psycopg2 / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smriti001') / cur = conn.cursor() / for tbl in ('sales_invoic |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_schema_probe.py` | import psycopg2 / HOST='localhost' / PORT=5432 / USER='postgres' |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_seed_historical_invoices.py` | """ / SMRITI — Historical Invoice Seed for test_stock_reconciliation.py / ================================================================= / Seeds ex |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_user_check.py` | import asyncio / import asyncpg / async def main(): / conn = await asyncpg.connect(user='postgres', password='postgres', database='smritisys', host='1 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/tmp_verify_g09_db.py` | import os / import subprocess / import sys / import psycopg2 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/verify_canonical_tables.py` | #!/usr/bin/env python3 / """Verify canonical tables exist in production.""" / import psycopg2 / import psycopg2.extensions |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/verify_migration.py` | import psycopg2 / # Check control-plane tables in smritisys / conn = psycopg2.connect('postgresql://postgres:postgres@localhost:5432/smritisys') / cur |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/verify_perm_schema.py` | import psycopg2 / conn = psycopg2.connect("postgresql://postgres:postgres@localhost:5432/smritisys") / cur = conn.cursor() / # Check permission table |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/verify_schema_columns.py` | """ / Inspect is_tax_inclusive column metadata across products, items, item_variants via psycopg2. / """ / import psycopg2 |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/verify_schema_migration_integrity.py` | #!/usr/bin/env python3 / """ / Schema Integrity Verification: Compare actual 'smritisys' schema against v1386/v1387 migration definitions. / Target ta |
| `.py` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/organize_root.py` | import os / import shutil / import glob / from pathlib import Path |
| `.sql` | `AUDIT_ARCHIVE_LOG_SNAPSHOT` | `backend/archive/debug_scratch/clone_databases.sql` | -- SQL Script to clone databases for staging reconciliation / -- Must be executed with -U postgres on the postgres database / -- Terminate all connect |
| `.sql` | `DOCUMENTATION_AND_LEGACY_BLUEPRINT` | `docs/architecture/preflight_identity_checks.sql` | -- SMRITI Retail OS — Preflight Identity & PSV Constraint Validation SQL / -- Document ID: SQL-PROD-ID-PREFLIGHT-01 / -- Author: Jawahar Ramkripal Mal |
| `.sql` | `DOCUMENTATION_AND_LEGACY_BLUEPRINT` | `docs/archive/customer_profiles_phase_b_archive_v4.17.0.sql` | -- SMRITI Retail OS - Table Archive / -- Table: customer_profiles / -- Archived: 2026-09-10 (v4.17.0 Phase B Staged Migration) / -- Status: PHASE_B_DE |
| `.sql` | `DOCUMENTATION_AND_LEGACY_BLUEPRINT` | `docs/archive/sales_invoice_lines_phase_b_archive_v4.17.0.sql` | -- SMRITI Retail OS - Table Archive / -- Table: sales_invoice_lines / -- Archived: 2026-09-10 (v4.17.0 Phase B Staged Migration) / -- Status: PHASE_B_ |
| `.sql` | `DOCUMENTATION_AND_LEGACY_BLUEPRINT` | `docs/archive/stores_phase_b_archive_v4.17.0.sql` | -- SMRITI Retail OS - Table Archive / -- Table: stores / -- Archived: 2026-09-10 (v4.17.0 Phase B Staged Migration) / -- Status: PHASE_B_DEPRECATED -  |
| `.sql` | `DOCUMENTATION_AND_LEGACY_BLUEPRINT` | `docs/discovery/ITEM_MASTER_MIGRATION_TRANSFORMATION_QUERIES.sql` | -- ITEM MASTER MIGRATION: Data Transformation Queries / -- Status: PRE-IMPLEMENTATION - Safe to test in staging, NOT to be run on production until app |
| `.sql` | `DOCUMENTATION_AND_LEGACY_BLUEPRINT` | `docs/discovery/ITEM_MASTER_MIGRATION_VALIDATION.sql` | -- ITEM MASTER MIGRATION: Data Validation and Integrity Checks / -- Status: PRE-IMPLEMENTATION - Safe to run anytime for testing and diagnostics / --  |

---

## 8. Amendment Appendix 2: Exact Module-Assignment Rules (`analyze_modules_and_deps.py`) & Prior `UNCLASSIFIED` Progression

### 8.1 Exact `assign_module()` Rules (`docs/refactor/tools/analyze_modules_and_deps.py:166-441`)
```python
def assign_module(path: str, row: Dict[str, str]) -> str:
    p = path.lower()
    fname = os.path.basename(p)

    # 1. Explicit .architecture certificates & CI/scripts/training -> MOD-17
    if p.startswith(".architecture/") or p.startswith("scripts/") or p.startswith(".github/"):
        return "MOD-17"
    if p in {
        ".dependency-cruiser.js",
        "eslint-plugin-smriti-registry.js",
        ".eslintrc",
        ".dockerignore",
        ".editorconfig",
        ".gitattributes",
        ".gitignore",
        "dockerfile",
        "docker-compose.yml",
        "docker-compose.dev.yml",
        "install.bat",
        "install.ps1",
        "install.sh",
        "startup.bat",
        "startup.sh",
        "update.bat",
        "update.ps1",
        "start_backend.py",
        "verify_fresh_migration.py",
        "tests/test_headless_attendance_client.py",
        "backend/dockerfile",
        "backend/alembic_diag.ini",
        "backend/entrypoint.sh",
        "backend/app/test_environment.py",
    }:
        return "MOD-17"
    if (
        p.startswith("backend/app/governance/")
        or p.startswith("backend/app/dev_tracker/")
        or p.startswith("backend/scripts/")
        or p.startswith("backend/tools/")
        or p.startswith("src/components/training/")
        or "training.py" in p
        or any(tok in fname for tok in ("capability", "capabilities", "governance", "dev_tracker", "kpi_registry", "dual_read_comparator", "changelog"))
    ):
        return "MOD-17"

    # 2. Quarantined legacy & ad-hoc root diagnostic files -> MOD-18
    if any(p.startswith(prefix) for prefix in ("src/db/", "src/bootstrap/", "src/core/", "src/modules/dev_tracker/", "src/state/")):
        return "MOD-18"
    if p in {
        "src/patchfetch.ts",
        "delete_native_mssql_admin.bat",
        "check_db.py",
        "check_saved_orders.py",
        "check_schema.py",
        "db_store.json",
        "final_insert_prep.py",
        "get_insert_data.py",
        "insert_sales_order.py",
        "scratch_routes.py",
        "test_report_api.py",
        "vite.config.ts.timestamp-1788849096376-457fb91afabd3.mjs",
    } or "legacy_menu_map" in p or "legacymigdash" in p:
        return "MOD-18"

    # 3. Database / Alembic / ORM Models / Repositories / DataBridge / Exchange -> MOD-16
    if (
        p.startswith("backend/alembic/")
        or p in {"backend/alembic.ini", "backend/migrate_tenant.py", "backend/migrate_control.py", "backend/verify_migration.py"}
        or p.startswith("backend/app/db/")
        or p.startswith("backend/app/models/")
        or p.startswith("backend/app/repositories/")
        or p.startswith("backend/app/services/databridge/")
        or p.startswith("src/components/databridge/")
        or "universal_import" in p
        or "databridge" in p
        or "database_manager" in p
        or "databasemanager" in p
        or "dataexchange" in p
        or "/exchange" in p
        or "headeralias" in p
        or "headermapping" in p
        or "db_resolver" in p
        or "db_provisioner" in p
        or "control_registry" in p
        or "migration" in fname
        or "schema_parity" in fname
        or "seed" in fname
    ):
        return "MOD-16"

    # 3b. Universal Lifecycle, Event Bus, Outbox, Approvals, Workflow & Communicator -> MOD-19
    if (
        p.startswith("backend/app/platform/events/")
        or p.startswith("backend/app/services/lifecycle/")
        or any(
            tok in p
            for tok in (
                "outbox", "lifecycle", "workflow", "approval", "terms", "communicator",
                "governed_rule", "governed_logic", "gov_logic", "transaction_integrity",
                "canonical_transaction_writer", "tx_reproduce", "cge", "conflict_engine",
                "metadata", "masters_registry"
            )
        )
    ):
        return "MOD-19"

    # 4. Offline Sync & PWA -> MOD-14
    if p.startswith("src/sync/") or p == "public/manifest.json" or "offline" in fname or "sync" in p:
        if "compliance" not in p and "alembic" not in p:
            return "MOD-14"

    # 5. Print Engine & Document Templates -> MOD-10
    if p.startswith("src/print_engine/") or p.startswith("backend/app/templates/") or "print" in p or "printer" in p:
        return "MOD-10"

    # 6. App Shell, Navigation, Launchpad, Homes, Menus & Help -> MOD-01
    if (
        p in {"src/app.tsx", "src/main.tsx"}
        or p.startswith("src/components/shell/")
        or p.startswith("src/components/standalone/")
        or p.startswith("src/components/dashboard/")
        or p.startswith("src/components/launchpad/")
        or p.startswith("src/components/setupwizard/")
        or p.startswith("src/layout_engine/")
        or p.startswith("src/navigation/")
        or p in {
            "src/contexts/workspacecontext.tsx",
            "src/contexts/shortcutcontext.tsx",
            "src/contexts/themecontext.tsx",
            "src/components/shortcutpalette.tsx",
            "src/components/dashboardtab.tsx",
            "src/components/workspacetaskbar.tsx",
            "src/components/floatingwindowhost.tsx",
            "src/components/quickactionsmenu.tsx",
            "src/components/adminmenumgmtdlg.tsx",
            "src/components/menumanagerstudiotab.tsx",
            "src/components/aboutsmrititab.tsx",
            "src/components/aboutsmritiwidget.tsx",
            "src/components/wikitab.tsx",
            "src/lib/billingwindowmode.ts",
            "src/tests/standalonebillingwindow.test.tsx",
            "backend/app/api/v1/menus.py",
            "backend/app/api/v1/ui_control_plane.py",
            "backend/app/api/v1/docs.py",
            "backend/app/schemas/menu.py",
            "backend/app/schemas/ui_control_plane.py",
            "backend/app/schemas/ui_registry.py",
        }
        or p.startswith("src/notifications/")
        or p.startswith("src/context-actions/")
        or p.startswith("src/components/layout/")
        or "nav" in fname
        or "shell" in fname
        or "layout" in fname
        or ("workspace" in fname and "billing" not in p and "purchase" not in p and "pricing" not in p and "attendance" not in p)
    ):
        return "MOD-01"

    # 7. Statutory Tax, Compliance, TDS/Form26Q & Document Series -> MOD-09
    if (
        p.startswith("backend/app/compliance/")
        or any(tok in p for tok in ("gst", "eway", "einvoice", "hsn", "numbering", "documents_engine", "document_series", "documentseries", "tax_rule", "compliance", "form26q", "tds_engine", "schemas/tds", "/documents.py", "billprefix"))
    ):
        if "disttaxinvoice" not in p and "tax_invoice" not in p:
            return "MOD-09"

    # 8. Auth, Multi-Tenant, Identity, RBAC, Store Policy, Staff & HR -> MOD-12
    if (
        p.startswith("src/components/hr/")
        or p.startswith("src/components/store/")
        or p.startswith("backend/app/services/identity/")
        or p.startswith("docs/legacy_blueprints/shoper9/")
        or any(
            tok in p
            for tok in (
                "/auth", "auth_", "login", "inactivity", "company", "tenant", "rbac", "security",
                "staff", "attendance", "hr_", "employee", "deps.py", "permission", "role",
                "sys_param", "parameters", "settings", "passwordreset", "userprofile",
                "storepolicystudio", "assignments", "identity", "seller_resolver", "localization",
                "masters_tier2", "user_assignment", "reference_data", "wage_calculation", "/users.py", "/user.py"
            )
        )
    ):
        if "billing" not in p and "pricing" not in p and "purchase" not in p:
            return "MOD-12"

    # 9. Universal Search, F2 Browse, Design-System UI Primitives & Generic Studio -> MOD-13
    if (
        p.startswith("src/components/drilldown/")
        or p.startswith("src/components/global/")
        or p.startswith("src/components/common/")
        or p.startswith("src/components/ui/")
        or p.startswith("src/context/")
        or p.startswith("src/services/globalcontext/")
        or "f2" in p
        or "browse" in fname
        or any(tok in p for tok in ("smartfilter", "smritibasemodule", "smritiscrollarea", "explainmodal", "fieldexplorer", "formularegistry", "mastermgmt", "autopopulate", "fieldregistry", "search_engine", "/search.py", "universal_master", "master_lookup", "/masters.py", "master_delete", "canonical_resolver", "code_allocator", "spif.py"))
    ):
        if "smritif2advanced" not in p and "custbrowsedlg" not in p:
            return "MOD-13"

    # 10. Billing, Store Day & POS Core -> MOD-02
    if (
        p.startswith("src/components/billing/")
        or any(tok in p for tok in ("propos", "billing", "/pos", "pos_", "shift", "store_day", "discountallocation", "canonical_sales_writer", "parkedcart"))
        or ("terminal" in p and "grn" not in p)
    ):
        return "MOD-02"

    # 11. Sales, Distribution, E-Commerce, Fulfillment, Orders & Returns -> MOD-03
    if any(tok in p for tok in ("sales", "invoice", "credit_note", "creditnote", "challan", "dispatch", "delivery", "source_billing", "customer_po", "disttax", "packing_slip", "packingslip", "fulfillment", "distribution", "ecom")):
        return "MOD-03"

    # 12. Purchasing, GRN, Landed Cost & Vendors -> MOD-04
    if any(tok in p for tok in ("purchase", "po_", "po.", "pogenerate", "posizewise", "grn", "vendor", "supplier", "debit_note", "debitnote", "landed_cost", "inward_cost", "/cost.py", "cost_engine", "procurement")):
        return "MOD-04"

    # 13. Item Master, Barcodes, Catalog, SKU, Pricing & Promotions -> MOD-05
    if any(tok in p for tok in ("itemmaster", "item_master", "item_domain", "univ_item", "items", "/item", "product", "barcode", "label", "pric", "promo", "commercial_growth", "gift_card", "catalog", "footwear", "attr", "variant", "field_registry", "unifiedfield", "size", "color", "article", "skugeneration", "imagepath")):
        return "MOD-05"

    # 14. Inventory, WMS, PDT & PSV -> MOD-06
    if any(tok in p for tok in ("inventory", "wms", "stock", "psv", "warehouse", "bin_", "replenish", "batch", "pdt", "reconcile_svc", "partner_resolver", "partnersellthru")):
        return "MOD-06"

    # 15. CRM, Customers & Loyalty -> MOD-07
    if any(tok in p for tok in ("crm", "customer", "loyalty", "lead", "opp", "party", "custpolicy", "canonical_posting")):
        return "MOD-07"

    # 16. Accounting, Ledgers & Payments -> MOD-08
    if any(tok in p for tok in ("ledger", "account", "payment", "pay_", "finance", "voucher", "tally", "bank", "cash", "settlement", "/integration.py")):
        return "MOD-08"

    # 17. BI Reports & AI -> MOD-11
    if any(tok in p for tok in ("report", "analytics", "backend/app/ai/", "api/v1/ai.py")):
        return "MOD-11"

    # 18. Shared Transport, Core Runtime, Configs & Remaining Helpers -> MOD-15
    if (
        p in {
            "package.json", "tsconfig.json", "vite.config.ts", "vitest.config.ts", "index.html",
            "metadata.json", "smriti-config.json", ".env.example", ".importlinter", "backend/pyproject.toml",
            "backend/.dockerignore", "backend/.env.example", "backend/.importlinter",
            "backend/requirements.txt", "backend/dev.txt", "backend/production.txt",
            "backend/pytest.ini", "backend/Dockerfile", "backend/setup.cfg",
        }
        or p.startswith("backend/app/core/")
        or p.startswith("backend/app/middleware/")
        or p.startswith("backend/app/cli/")
        or p in {"backend/app/main.py", "backend/app/__init__.py", "backend/conftest.py", "backend/app/versioning.py", "backend/app/rate_limit.env"}
        or p.startswith("src/lib/")
        or p.startswith("src/utils/")
        or p.startswith("src/config/")
        or p.startswith("src/constants/")
        or p.startswith("src/types")
        or p.startswith("src/hooks/")
        or p.startswith("src/kernel/")
        or p.startswith("src/domain/")
        or p.endswith(".css")
        or p.endswith(".d.ts")
        or "apifetch" in p
        or "pagination" in p
        or "boundaries" in p
        or "main.py" in fname
        or "__init__.py" == fname
        or "conftest.py" == fname
    ):
        return "MOD-15"

    if p.startswith(("src/tests/", "backend/app/tests/", "backend/tests/")):
        return "MOD-15"
    if p.startswith(("backend/app/schemas/", "backend/app/api/", "backend/app/services/", "backend/app/platform/", "src/services/", "src/components/")):
        if any(tok in p for tok in ("health", "system", "upload", "export", "import", "audit", "backup", "restore", "media", "attachment", "excel", "grid", "error", "telemetry", "metrics")):
            return "MOD-15"

    return "UNCLASSIFIED"
```

### 8.2 Pass 1 (`217` Files `UNCLASSIFIED` Before Adding `MOD-19`, DataBridge UI, Training/UI Primitives & Expanded Governance Rules)
All `217` paths recorded in Pass 1 before Pass 2 rules were added:
- `src/components/AboutSmritiTab.tsx`
- `src/components/AboutSmritiWidget.tsx`
- `src/components/AdminMenuMgmtDlg.tsx`
- `src/components/ApprovalMatrixTab.tsx`
- `src/components/DataExchangeTab.tsx`
- `src/components/DatabaseManagerTab.tsx`
- `src/components/ExplainModal.tsx`
- `src/components/FieldExplorerTab.tsx`
- `src/components/FloatingWindowHost.tsx`
- `src/components/FormulaRegistryTab.tsx`
- `src/components/HeaderAliasManager.tsx`
- `src/components/HeaderMappingPrevi.tsx`
- `src/components/LegacyMigDashTab.tsx`
- `src/components/MasterMgmtTab.tsx`
- `src/components/MenuManagerStudioTab.tsx`
- `src/components/PasswordReset.tsx`
- `src/components/QuickActionsMenu.tsx`
- `src/components/SetupWizard/GuidedSetupWizard.tsx`
- `src/components/SetupWizard/SetupWizardTab.tsx`
- `src/components/SmartFilter.tsx`
- `src/components/SmritiBaseModule.tsx`
- `src/components/SmritiScrollArea.tsx`
- `src/components/StorePolicyStudio.tsx`
- `src/components/TermsEngineTab.tsx`
- `src/components/UserProfileTab.tsx`
- `src/components/WikiTab.tsx`
- `src/components/communicator/CommunicatorStudioTab.tsx`
- `src/components/dashboard/GuidedHome.tsx`
- `src/components/dashboard/RegularUxDashboard.tsx`
- `src/components/databridge/CommitConfirmationModal.tsx`
- `src/components/databridge/DataBridgeHistoryView.tsx`
- `src/components/databridge/DataBridgeTemplatesModal.tsx`
- `src/components/databridge/DiffViewModal.tsx`
- `src/components/databridge/IssueReviewModal.tsx`
- `src/components/databridge/databridgeService.ts`
- `src/components/databridge/databridgeTypes.ts`
- `src/components/databridge/useDataBridgeProgressStream.ts`
- `src/components/hr/CommissionStudioModal.tsx`
- `src/components/hr/LeaveManagementTab.tsx`
- `src/components/launchpad/FioriLaunchpad.tsx`
- `src/components/store/StoreDirectoryWs.tsx`
- `src/components/training/CertGenModal.tsx`
- `src/components/training/Day1MasterSim.tsx`
- `src/components/training/Day2POSimulator.tsx`
- `src/components/training/Day5Lifecycle.tsx`
- `src/components/training/TrainingAcademyTab.tsx`
- `src/components/ui/Badge.tsx`
- `src/components/ui/Button.tsx`
- `src/components/ui/Card.tsx`
- `src/components/ui/ConfirmDialog.tsx`
- `src/components/ui/EmptyState.tsx`
- `src/components/ui/Skeleton.tsx`
- `src/components/ui/index.ts`
- `src/masters_registry.ts`
- `src/services/autoPopulateService.ts`
- `src/services/canonicalFieldRegistry.ts`
- `src/services/custPolicyEngine.ts`
- `src/services/globalContext/GlobalSearchService.ts`
- `src/services/globalContext/fieldContext.ts`
- `src/services/globalFieldRegistry.ts`
- `src/services/imagePathConfig.ts`
- `src/services/metadataRegistry.ts`
- `src/services/partnerSellThru.ts`
- `src/services/skuGenerationEngine.ts`
- `src/services/smritiBillPrefixService.ts`
- `src/services/smritiPosParkedCartService.ts`
- `src/services/workflowEngine.ts`
- `backend/Dockerfile`
- `backend/alembic_diag.ini`
- `backend/app/api/v1/ai.py`
- `backend/app/api/v1/approval.py`
- `backend/app/api/v1/approval_matrix.py`
- `backend/app/api/v1/assignments.py`
- `backend/app/api/v1/boundaries.py`
- `backend/app/api/v1/capability_registry.py`
- `backend/app/api/v1/cge.py`
- `backend/app/api/v1/cge_unified.py`
- `backend/app/api/v1/changelog.py`
- `backend/app/api/v1/communicator.py`
- `backend/app/api/v1/cost.py`
- `backend/app/api/v1/database_manager.py`
- `backend/app/api/v1/databridge.py`
- `backend/app/api/v1/dev_tracker.py`
- `backend/app/api/v1/distribution.py`
- `backend/app/api/v1/docs.py`
- `backend/app/api/v1/documents.py`
- `backend/app/api/v1/ecom.py`
- `backend/app/api/v1/exchange.py`
- `backend/app/api/v1/fulfillment.py`
- `backend/app/api/v1/gift_cards.py`
- `backend/app/api/v1/governance.py`
- `backend/app/api/v1/governed_logic.py`
- `backend/app/api/v1/identity.py`
- `backend/app/api/v1/integration.py`
- `backend/app/api/v1/kpi_registry.py`
- `backend/app/api/v1/legacy_menu_map.py`
- `backend/app/api/v1/lifecycle.py`
- `backend/app/api/v1/localization.py`
- `backend/app/api/v1/master_lookup.py`
- `backend/app/api/v1/masters.py`
- `backend/app/api/v1/menus.py`
- `backend/app/api/v1/metadata.py`
- `backend/app/api/v1/pdt.py`
- `backend/app/api/v1/reference_data.py`
- `backend/app/api/v1/roles.py`
- `backend/app/api/v1/search.py`
- `backend/app/api/v1/store_day.py`
- `backend/app/api/v1/terms.py`
- `backend/app/api/v1/training.py`
- `backend/app/api/v1/ui_control_plane.py`
- `backend/app/api/v1/universal_master.py`
- `backend/app/api/v1/users.py`
- `backend/app/api/v1/workflow.py`
- `backend/app/platform/events/envelope.py`
- `backend/app/platform/events/idempotency.py`
- `backend/app/platform/events/outbox.py`
- `backend/app/platform/events/outbox_worker.py`
- `backend/app/platform/events/policies.py`
- `backend/app/platform/events/publisher.py`
- `backend/app/platform/events/redis_transport.py`
- `backend/app/platform/events/registry.py`
- `backend/app/platform/events/retention.py`
- `backend/app/platform/events/serializer.py`
- `backend/app/platform/events/service.py`
- `backend/app/platform/events/subscriber.py`
- `backend/app/platform/events/transport.py`
- `backend/app/rate_limit.env`
- `backend/app/schemas/approval.py`
- `backend/app/schemas/canonical_posting.py`
- `backend/app/schemas/capabilities.py`
- `backend/app/schemas/cge_unified.py`
- `backend/app/schemas/communicator.py`
- `backend/app/schemas/database_manager.py`
- `backend/app/schemas/distribution.py`
- `backend/app/schemas/documents.py`
- `backend/app/schemas/ecom.py`
- `backend/app/schemas/exchange.py`
- `backend/app/schemas/form26q.py`
- `backend/app/schemas/fulfillment.py`
- `backend/app/schemas/gift_cards.py`
- `backend/app/schemas/gov_logic.py`
- `backend/app/schemas/identity.py`
- `backend/app/schemas/inward_cost.py`
- `backend/app/schemas/legacy_menu_map.py`
- `backend/app/schemas/localization.py`
- `backend/app/schemas/master_lookup.py`
- `backend/app/schemas/masters_tier2.py`
- `backend/app/schemas/menu.py`
- `backend/app/schemas/pagination.py`
- `backend/app/schemas/pdt.py`
- `backend/app/schemas/role.py`
- `backend/app/schemas/search.py`
- `backend/app/schemas/tds.py`
- `backend/app/schemas/terms.py`
- `backend/app/schemas/tx_reproduce.py`
- `backend/app/schemas/ui_control_plane.py`
- `backend/app/schemas/ui_registry.py`
- `backend/app/schemas/user.py`
- `backend/app/schemas/user_assignment.py`
- `backend/app/services/approval_engine.py`
- `backend/app/services/canonical_resolver.py`
- `backend/app/services/canonical_transaction_writer.py`
- `backend/app/services/capability_service.py`
- `backend/app/services/cge_unified_svc.py`
- `backend/app/services/code_allocator.py`
- `backend/app/services/commercial_growth.py`
- `backend/app/services/communicator_engine.py`
- `backend/app/services/conflict_engine.py`
- `backend/app/services/control_registry.py`
- `backend/app/services/cost_engine.py`
- `backend/app/services/db_provisioner.py`
- `backend/app/services/db_resolver.py`
- `backend/app/services/distribution_svc.py`
- `backend/app/services/dual_read_comparator.py`
- `backend/app/services/ecom_engine.py`
- `backend/app/services/ecom_reservation.py`
- `backend/app/services/form26q_generator.py`
- `backend/app/services/fulfillment_engine.py`
- `backend/app/services/governed_rules.py`
- `backend/app/services/identity/cache.py`
- `backend/app/services/identity/code_generator.py`
- `backend/app/services/identity/engine.py`
- `backend/app/services/identity/resolver.py`
- `backend/app/services/identity/uuid7.py`
- `backend/app/services/identity/validator.py`
- `backend/app/services/lifecycle/context.py`
- `backend/app/services/lifecycle/contracts.py`
- `backend/app/services/lifecycle/engine.py`
- `backend/app/services/lifecycle/exceptions.py`
- `backend/app/services/lifecycle/handlers/fulfillment.py`
- `backend/app/services/lifecycle/handlers/goods_receipt.py`
- `backend/app/services/lifecycle/registry.py`
- `backend/app/services/localization_svc.py`
- `backend/app/services/master_delete_guard.py`
- `backend/app/services/master_lookup_presets.py`
- `backend/app/services/outbox_service.py`
- `backend/app/services/outbox_worker.py`
- `backend/app/services/partner_resolver.py`
- `backend/app/services/pdt_engine.py`
- `backend/app/services/printer_service.py`
- `backend/app/services/reconcile_svc.py`
- `backend/app/services/search_engine.py`
- `backend/app/services/seller_resolver.py`
- `backend/app/services/spif.py`
- `backend/app/services/store_day_svc.py`
- `backend/app/services/tds_engine.py`
- `backend/app/services/terms.py`
- `backend/app/services/transaction_integrity_engine.py`
- `backend/app/services/tx_reproduce_svc.py`
- `backend/app/services/unified_approval.py`
- `backend/app/services/univ_item_svc.py`
- `backend/app/services/user.py`
- `backend/app/services/user_assignment.py`
- `backend/app/services/wage_calculation_service.py`
- `backend/app/test_environment.py`
- `backend/app/versioning.py`
- `backend/entrypoint.sh`

### 8.3 Pass 2 (`10` Files `UNCLASSIFIED` Before Adding Case-Insensitive Path Checks & Tier-2/Training/Resolver Tokens)
- `src/components/SetupWizard/GuidedSetupWizard.tsx`
- `src/components/SetupWizard/SetupWizardTab.tsx`
- `src/services/globalContext/GlobalSearchService.ts`
- `src/services/globalContext/fieldContext.ts`
- `backend/app/api/v1/ai.py`
- `backend/app/api/v1/training.py`
- `backend/app/schemas/masters_tier2.py`
- `backend/app/schemas/user_assignment.py`
- `backend/app/services/db_resolver.py`
- `backend/app/services/user_assignment.py`

After Pass 3 rules (`docs/refactor/tools/analyze_modules_and_deps.py:166-440`), `UNCLASSIFIED = 0` (`3,911/3,911` assigned (including 8 promoted `docs/legacy_blueprints/shoper9/*.json` files in `MOD-12`)).

---

## 9. Amendment Appendix 3: `04_layout_audit.md` Baseline Confirmation (Uncommitted Working Tree vs `HEAD`)

**Confirmed:** `docs/refactor/04_layout_audit.md` was written directly against the **uncommitted working tree** (`smritiNX` branch + staged/unstaged `v7.2.0` standalone billing window changes, including `zeroChromeFocus` in `AppShell.tsx` and `isZeroChrome` in `StandaloneWindowView.tsx`), **not** against committed `HEAD`.

Verification command: `git diff --name-only HEAD -- <20 files quoted in 04_layout_audit.md>`

| Quoted File in `04_layout_audit.md` | State vs `HEAD` | Notes |
|---|---|---|
| `src/App.tsx` | **MODIFIED (uncommitted working tree)** | Carries `v7.2.0` zero-chrome popup / `zeroChromeFocus` changes (`STANDALONE_POPUP` / `FOCUS_IN_TAB`) |
| `src/components/shell/AppShell.tsx` | **MODIFIED (uncommitted working tree)** | Carries `v7.2.0` zero-chrome popup / `zeroChromeFocus` changes (`STANDALONE_POPUP` / `FOCUS_IN_TAB`) |
| `src/components/standalone/StandaloneWindowView.tsx` | **MODIFIED (uncommitted working tree)** | Carries `v7.2.0` zero-chrome popup / `zeroChromeFocus` changes (`STANDALONE_POPUP` / `FOCUS_IN_TAB`) |
| `src/components/shell/GlobalHeader.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/shell/NavRail.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/shell/WorkspaceStatusBar.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/shell/EnterpriseMenuBar.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/billing/BillingWorkspace.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/billing/BillingTerm.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/billing/SmritiBillingStudio.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/contexts/ShortcutContext.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/ShortcutPalette.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/contexts/WorkspaceContext.tsx` | **MODIFIED (uncommitted working tree)** | Carries `v7.2.0` zero-chrome popup / `zeroChromeFocus` changes (`STANDALONE_POPUP` / `FOCUS_IN_TAB`) |
| `src/layout_engine/layout_store.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/sync/ProPosOfflineSyncEngine.ts` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/context/F2DispatcherContext.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/drilldown/UniversalBrowseEngine.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/drilldown/GlobalSearch.tsx` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/hooks/useInactivityTimeout.ts` | CLEAN (matches `HEAD`) | Unmodified since `HEAD` |
| `src/components/shell/TabRenderer.tsx` | **MODIFIED (uncommitted working tree)** | Carries `v7.2.0` zero-chrome popup / `zeroChromeFocus` changes (`STANDALONE_POPUP` / `FOCUS_IN_TAB`) |

Additionally, [src/lib/billingWindowMode.ts](file:///f:/SMRITRretailNX-clean/src/lib/billingWindowMode.ts) (referenced via `isBillingWindowTab` in `StandaloneWindowView.tsx:1491` & `App.tsx`) is an uncommitted newly added (`A`) file vs `HEAD`.
