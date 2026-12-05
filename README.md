<!--
  Project      : SMRITI Retail OS
  Repository   : SMRITIRetailNX
  Organization : AITDL NETWORKS

  Founders

  * Pushpa Devi Jawahar Mallah
    * Founder & Chairperson
    * Phone: +91 9324117007
    * Email: founder@aitdl.com

  * Jawahar Ramkripal Mallah
    * Founder, Chief Executive Officer (CEO) & Chief Software Architect
    * Email: founder@aitdl.com

  * Websites: aitdl.com | erpnbook.com | smritibooks.com

  * Version    : 3.30.0
  * Created    : 2026-07-10
  * Modified   : 2026-09-09
  * Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
  * License    : Proprietary Commercial Software
-->

# SMRITI Retail OS (React + FastAPI Full Stack)

This repository contains the React frontend and FastAPI backend for **SMRITI Retail OS**, built as an enterprise-grade multi-company retail operating system.

---

## 1. Canonical Multi-Company Architecture

SMRITI Retail OS enforces strict physical multi-database tenant isolation:

```text
                    SMRITI RETAIL OS
                           │
                      smritisys
                    CONTROL PLANE
                           │
                 CompanyDatabaseResolver
                           │
          ┌────────────────┼────────────────┐
          ▼                ▼                ▼
      smriti001        smriti002        smriti00N
      Company 001      Company 002      Company N
          │                │                │
          ├─ Sales         ├─ Sales        ├─ Sales
          ├─ Purchase      ├─ Purchase     ├─ Purchase
          ├─ Inventory     ├─ Inventory    ├─ Inventory
          ├─ POS           ├─ POS          ├─ POS
          ├─ Accounting    ├─ Accounting   ├─ Accounting
          ├─ Barcode       ├─ Barcode      ├─ Barcode
          ├─ eCommerce     ├─ eCommerce    ├─ eCommerce
          └─ PSV           └─ PSV          └─ PSV
```

- **`smritisys` (Control Plane):** Identity, auth, RBAC roles/permissions, company/branch registries, database routing metadata (`company_database_registries`), immutable menus (34 items), central static masters, and system audit logs. Zero operational transactional writes.
- **`smriti<Code>` (Company Operational DB):** Dedicated physical database per registered company (e.g. `smriti001`, `smriti002`). Hosts all operational transactions (sales invoices, purchase orders, inventory stock, customer ledgers).
- **`CompanyDatabaseResolver`:** Authoritative gateway for dynamically resolving and binding database sessions.
- **`Party Stock Visibility (PSV)`:** 100% Company-local shadow inventory and intelligence layer inside each Company DB (`smriti<Code>`). Projections do not mutate core stock balances.

The frozen blueprint is tracked separately from implementation progress. See [SMRITI Platform Implementation Status](docs/architecture/SMRITI_PLATFORM_IMPLEMENTATION_STATUS.md) for the current verified, partial, and pending areas.
- **`eCommerce & Omnichannel`:** Core capability channel feeding the company operational DB via unified commerce flows.

---

## 2. Technology Stack
- **Frontend:** React 18, TypeScript, Tailwind CSS, Vite
- **Backend:** FastAPI (Python 3.13), SQLAlchemy 2.x (Asyncpg), PostgreSQL 17
- **Routing:** Platform Abstraction Layer (PAL), `CompanyDatabaseResolver`
- **Testing:** Pytest (336 / 336 Passed, Exit Code 0)

---

## 3. Quick Start — One-Command Installation

Install and start the complete SMRITI Retail OS stack with a single command. The installer automatically detects your operating system, verifies prerequisites, sets up environment configurations, pulls/builds Docker containers, executes database migrations, verifies service health, and launches your browser.

### Windows 10 / 11
```powershell
git clone -b smritiNX https://github.com/smritisystems/smritiretail.git
cd smritiretail
powershell -ExecutionPolicy Bypass -File .\install.ps1
```
*Alternatively, simply double-click `install.bat`.*

### Linux & macOS
```bash
git clone -b smritiNX https://github.com/smritisystems/smritiretail.git
cd smritiretail
bash ./install.sh
```

### Installation Modes
```text
[1] Production   : Stable customer runtime (Web: 8101, API: 1981, PostgreSQL: 2781)
[2] Development  : Hot reload runtime      (Web: 8102, API: 1982, PostgreSQL: 2782)
[3] Custom       : Interactive custom port & service configuration
```

Production Compose requires an explicit `ENVIRONMENT` and a unique `POSTGRES_PASSWORD`;
it does not fall back to development mode or the default PostgreSQL credential. The
API host port binds to loopback by default. Put remote API access behind an approved
ingress and set `BACKEND_API_BIND_ADDRESS` only when that ingress requires it.
Development mode uses `docker-compose.dev.yml`. The installer generates a database
password for a fresh database; for an existing database with a default or missing
password, rotate the PostgreSQL role password deliberately before rerunning setup.

### Authoritative Port Standards
| Service | Production Host Port | Development Host Port | Internal Container Port | Endpoint |
|---|---|---|---|---|
| **Web Frontend** | `8101` | `8102` | `3000` | `http://localhost:8101` |
| **FastAPI Backend** | `1981` | `1982` | `8000` | `http://localhost:1981` (`/docs`) |
| **PostgreSQL DB** | `2781` | `2782` | `5432` | `localhost:2781` |

### Utility & Management Scripts
- **Service Health Audit**: `.\scripts\health.ps1` (or `./scripts/health.sh`)
- **Live Logs**: `.\scripts\logs.ps1` (or `./scripts/logs.sh`)
- **Non-Destructive Update**: `.\scripts\update.ps1` (or `./scripts/update.sh`)
- **Non-Destructive Repair**: `.\scripts\repair.ps1` (or `./scripts/repair.sh`)

---

## 4. Manual Development & Execution

### Install Backend Dependencies:
```bash
cd backend
pip install -r production.txt
pip install -r dev.txt
```

### Run Test Suites:
Use a dedicated local PostgreSQL instance. The runner refuses non-loopback hosts,
creates only the `smritisys` and `smriti_test_*` databases, marks newly-created
databases as disposable, and refuses to modify an existing unmarked database.
It migrates the test databases before running pytest and never reads production
database credentials from `.env`.

```powershell
$env:SMRITI_TEST_DATABASE_URL = "postgresql+asyncpg://postgres:YOUR_LOCAL_TEST_PASSWORD@127.0.0.1:5432/smritisys"
python backend\scripts\run_test_suite.py
```

For schema setup without running tests:

```powershell
python backend\scripts\run_test_suite.py --setup-only
```

CI is defined once in `.github/workflows/ci.yml`; `.github/workflows/ci-cd.yml`
calls that workflow and runs image/deployment jobs only after its gates succeed.

### Run API Server:
```bash
cd backend
python -m uvicorn app.main:app --reload --port 8000
```

### Run Frontend:
```bash
npm install
npm run dev
```

### Release Version
Version numbers do not change automatically during builds or deployments. Check the
current version anchors with `npm run version:check`, or repair metadata drift from
the latest `CHANGELOG.md` release with `npm run version:sync`.

To prepare a release, explicitly run `npm run version:bump -- patch` (or `minor`,
`major`, or a higher `X.Y.Z` version). This updates the package, lockfile, backend,
frontend, and adds a visible changelog entry. Add a release note with
`npm run version:bump -- patch --notes "Your release summary"`.

## Environment Configuration Behavior
- Production: requires real environment variables and will not fall back to `.env.example`.
- Development: uses `.env` when present, and may use `.env.example` only under approved local/test conditions.
- CI / tests: may use `.env.example` when explicitly running the test environment.

## Architecture Note
This configuration behavior is an implementation detail. It does not modify the metadata architecture defined in `ADR-002-SMRITI-METADATA-ARCHITECTURE` and therefore does not require a superseding ADR.
Future changes affecting metadata ownership, runtime metadata, or architecture must follow the governance process documented in `docs/governance/GOVERNANCE_FREEZE_CHECKLIST.md`.

## Note
This repository now contains a full-stack React frontend and FastAPI backend for SMRITI Retail OS v5.0.
