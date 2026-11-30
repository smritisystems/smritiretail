"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.29.0
Created      : 2026-08-17
Modified     : 2026-08-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

import asyncio
import os
import sys
import uuid
from pathlib import Path

import psycopg2
import pytest
from dotenv import dotenv_values
from psycopg2 import sql

backend_dir = Path(__file__).resolve().parent.parent
if str(backend_dir) not in sys.path:
    sys.path.insert(0, str(backend_dir))

from app.test_environment import require_isolated_test_environment

require_isolated_test_environment()


env_file = backend_dir.parent / ".env"
if env_file.exists():
    for k, v in dotenv_values(env_file).items():
        if v is not None and k not in os.environ:
            os.environ[k] = v

# Use ProactorEventLoop on Windows to support subprocesses (Playwright PDF rendering) and asyncpg
if sys.platform == "win32":
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())


# ============================================================
# UTMIH Test-Teardown Bypass Helper
# ============================================================
# The trg_stock_movement_immutable trigger (SMRITI-LEDGER-001) blocks
# DELETE on stock_movements in production — correct behaviour.
# In test teardown, we legitimately need to clean up rows created
# during the test. Using SET LOCAL session_replication_role = 'replica'
# disables row-level triggers for the current transaction ONLY and
# reverts automatically at COMMIT/ROLLBACK. This is a standard
# PostgreSQL pattern for test isolation and carries zero production risk.
#
# Usage in async test teardown:
#   await utmih_delete_stock_movements(session, "reference_doc_id = :id", {"id": inv_id})
async def utmih_delete_stock_movements(session, where_clause: str, params: dict = None):
    """
    Delete stock_movements rows in test teardown, bypassing the UTMIH immutability
    trigger (trg_stock_movement_immutable) via session_replication_role = 'replica'.
    The bypass is scoped to this transaction only and reverts at commit/rollback.

    Args:
        session: SQLAlchemy AsyncSession
        where_clause: SQL WHERE clause string (without 'WHERE' keyword)
        params: dict of bind parameters

    Example:
        await utmih_delete_stock_movements(
            session,
            "reference_doc_id = :inv_id OR reference_doc_id = :inv_no",
            {"inv_id": inv.id, "inv_no": inv_no}
        )
    """
    from sqlalchemy import text as sa_text
    await session.execute(sa_text("SET LOCAL session_replication_role = 'replica'"))
    await session.execute(
        sa_text(f"DELETE FROM stock_movements WHERE {where_clause}"),
        params or {}
    )
    # session_replication_role reverts to default at commit/rollback — no explicit reset needed


# ============================================================
# Architecture-Compliant Connection URLs
# ============================================================
_PG_PORT = os.getenv("POSTGRES_PORT", "5432")
# Control Plane: governance metadata, users, companies, menus, audit log
CONTROL_PLANE_URL = f"postgresql://postgres:postgres@localhost:{_PG_PORT}/smritisys"
# Isolated company test DB: products, customers, suppliers, invoices, orders
COMPANY_001_DB_URL = f"postgresql://postgres:postgres@localhost:{_PG_PORT}/smriti_test_001"


@pytest.fixture(scope="session", autouse=True)
def seed_company_reference_data():
    """Seed shared reference tables in the isolated company test database."""
    from app.db.seed_ctrl_ref import seed_control_reference_data

    seed_control_reference_data("smriti_test_001", port=int(_PG_PORT))
    connection = psycopg2.connect(
        host=os.getenv("POSTGRES_HOST", "localhost"),
        port=int(_PG_PORT),
        dbname="smriti_test_001",
        user=os.getenv("POSTGRES_USER", "postgres"),
        password=os.getenv("POSTGRES_PASSWORD", "postgres"),
    )
    try:
        with connection:
            with connection.cursor() as cursor:
                cursor.execute(
                    """
                    INSERT INTO companies (
                        id, uuid, name, gst_number, state_code, is_active, is_deleted,
                        created_at, modified_at
                    )
                    VALUES (
                        'COMP-001', %s, 'Tattly Threads', '27AAAAA0000A1Z5',
                        '27', true, false, NOW(), NOW()
                    )
                    ON CONFLICT (id) DO UPDATE SET
                        gst_number = EXCLUDED.gst_number,
                        state_code = EXCLUDED.state_code,
                        is_active = true,
                        is_deleted = false,
                        modified_at = NOW()
                    """,
                    (str(uuid.uuid4()),),
                )
                cursor.execute(
                    """
                    INSERT INTO branches (
                        id, uuid, company_id, name, code, is_active, is_deleted,
                        is_default, created_at, modified_at
                    )
                    VALUES (
                        'BR-MAIN-001', %s, 'COMP-001', 'Main Branch',
                        'BR-MAIN-001', true, false, false, NOW(), NOW()
                    )
                    ON CONFLICT (id) DO UPDATE SET
                        company_id = EXCLUDED.company_id,
                        name = EXCLUDED.name,
                        code = EXCLUDED.code,
                        is_active = true,
                        is_deleted = false,
                        is_default = false,
                        modified_at = NOW()
                    """,
                    (str(uuid.uuid4()),),
                )
    finally:
        connection.close()


@pytest.fixture(scope="session", autouse=True)
def provision_isolated_feature_test_databases(seed_company_reference_data):
    """Create dedicated feature-test databases from the migrated isolated tenant."""
    database_names = (
        "smriti_test_phase2c",
        "smriti_test_cost_engine",
        "smriti_test_price_revisions",
    )
    connection = psycopg2.connect(
        f"postgresql://postgres:postgres@localhost:{_PG_PORT}/postgres"
    )
    try:
        connection.autocommit = True
        with connection.cursor() as cursor:
            for database_name in database_names:
                cursor.execute(
                    "SELECT 1 FROM pg_database WHERE datname = %s",
                    (database_name,),
                )
                if cursor.fetchone() is None:
                    cursor.execute(
                        sql.SQL("CREATE DATABASE {} TEMPLATE {}").format(
                            sql.Identifier(database_name),
                            sql.Identifier("smriti_test_001"),
                        )
                    )
    finally:
        connection.close()


@pytest.fixture(autouse=True, scope="function")
def seed_control_plane_test_assignments():
    """
    Seeds Control Plane (smritisys) records: users, companies, branches,
    user_company_assignments, company_database_registries, smriti_menus, smriti_audit_log.

    ARCHITECTURE RULE:
    - smritisys = Control Plane ONLY
    - Operational data (products, customers, suppliers, invoices) goes to smriti001
    - This fixture seeds ONLY governance/routing metadata into smritisys

    FAILURE POLICY (RC3 FIX):
    - Any failure in Control Plane seeding is a hard stop — it means the test
      environment is not correctly set up. Tests MUST NOT run with broken fixtures
      and produce misleading 401/403 errors deeper in HTTP calls.
    - Uses pytest.fail() to immediately terminate the session with a clear message.
    """
    # ================================================================
    # Seed Control Plane (smritisys)
    # ================================================================
    try:
        ctrl_conn = psycopg2.connect(CONTROL_PLANE_URL)
        ctrl_cur = ctrl_conn.cursor()
    except Exception as e:
        pytest.fail(
            f"[Conftest FATAL] Cannot connect to Control Plane database (smritisys).\n"
            f"  URL: {CONTROL_PLANE_URL}\n"
            f"  Error: {e}\n"
            f"  Resolution: Ensure PostgreSQL is running and smritisys database exists. "
            f"Run: alembic -x target=control -x db=smritisys upgrade control@head"
        )

    try:
        ctrl_cur.execute("ALTER TABLE IF EXISTS companies ADD COLUMN IF NOT EXISTS company_code VARCHAR(50);")
        ctrl_cur.execute("ALTER TABLE IF EXISTS companies ADD COLUMN IF NOT EXISTS logo_url VARCHAR(500);")

        # 0. Insert governance companies into smritisys (Control Plane)
        ctrl_cur.execute("""
            INSERT INTO companies (id, uuid, name, gst_number, company_code, is_active, is_deleted, created_at, modified_at)
            VALUES ('COMP-001', %s, 'Tattly Threads', '27AAXFT2508H1ZR', '001', true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET name = 'Tattly Threads', gst_number = '27AAXFT2508H1ZR', company_code = '001', is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()),))

        ctrl_cur.execute("""
            INSERT INTO companies (id, uuid, name, company_code, is_active, is_deleted, created_at, modified_at)
            VALUES ('comp-default', %s, 'SMRITI Default Company', 'DEF', true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET name = 'SMRITI Default Company', company_code = 'DEF', is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()),))

        # 0a. Insert default branch MAIN for COMP-001 into smritisys.
        # The branches table has unique constraints on BOTH (id) AND (code),
        # and a foreign key from users.branch_id.
        # Strategy: if a branch with code='MAIN' already exists (any id), update it in place.
        # If no such branch exists, insert with id='MAIN'.
        # We never DELETE because existing users.branch_id FKs would be violated.
        ctrl_cur.execute(
            "UPDATE branches SET is_default = false WHERE company_id = 'COMP-001' AND is_default IS TRUE;"
        )
        ctrl_cur.execute("SELECT id FROM branches WHERE code = 'MAIN' LIMIT 1;")
        existing_branch = ctrl_cur.fetchone()
        if existing_branch:
            ctrl_cur.execute("""
                UPDATE branches
                SET company_id = 'COMP-001', is_default = true, is_active = true, is_deleted = false
                WHERE code = 'MAIN';
            """)
        else:
            ctrl_cur.execute("""
                INSERT INTO branches (
                    id, uuid, company_id, name, code, is_default, is_active, is_deleted, created_at, modified_at
                )
                VALUES (
                    'MAIN', %s, 'COMP-001', 'Main Branch', 'MAIN',
                    true, true, false, NOW(), NOW()
                );
            """, (str(uuid.uuid4()),))

        # 0b. Seed roles with role-based permissions in smritisys
        # roles table has unique constraint on (name) via ix_roles_name.
        ctrl_cur.execute("""
            INSERT INTO roles (id, uuid, name, permissions_json, is_system, is_active, is_deleted, created_at, modified_at)
            VALUES
                ('role-sysadmin', %s, 'SYSADMIN', '["*"]', true, true, false, NOW(), NOW()),
                ('role-manager', %s, 'MANAGER', '["*"]', true, true, false, NOW(), NOW()),
                ('role-cashier', %s, 'CASHIER', '["pos.sell", "inventory.view", "reports.view"]', true, true, false, NOW(), NOW()),
                ('role-sales_executive', %s, 'SALES_EXECUTIVE', '["*"]', true, true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET permissions_json = EXCLUDED.permissions_json, is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4()), str(uuid.uuid4())))

        # 0c. Seed company_database_registries for COMP-001 -> smriti001
        # RC2 FIX: This row must always be present for get_company_db to resolve COMP-001.
        # On a fresh database, this row is NOT created by Alembic migrations.
        # The conftest seeds it here as part of the test environment bootstrap.
        # This requires smriti001 to exist as a physical PostgreSQL database.
        ctrl_cur.execute("""
            INSERT INTO company_database_registries
                (company_id, database_id, database_name, database_engine, host_reference,
                 port_reference, status, schema_version, provisioning_status, migration_status,
                 created_at, updated_at)
            VALUES
                ('COMP-001', %s, 'smriti001', 'postgresql', 'localhost', %s,
                 'READY', '3.29.0', 'COMPLETED', 'UP_TO_DATE', NOW(), NOW())
            ON CONFLICT (company_id) DO UPDATE
                SET database_name = 'smriti001', status = 'READY', updated_at = NOW();
        """, (str(uuid.uuid4()), int(_PG_PORT)))

        # 1. Clean and insert test users into smritisys.users (Control Plane auth table)
        users_data = [
            ("usr-super", "usr_super", "SYSADMIN", True),
            ("usr_sysadmin", "usr_sysadmin", "SYSADMIN", True),
            ("usr-manager-direct", "manager", "MANAGER", False),
            ("usr-cashier", "usr_cashier", "CASHIER", False),
            ("usr-manager", "usr_manager", "MANAGER", False),
            ("usr_store_manager_a", "usr_store_manager_a", "MANAGER", False),
        ]
        for uid, uname, urole, is_admin in users_data:
            ctrl_cur.execute("SELECT id FROM users WHERE username = %s LIMIT 1;", (uname,))
            existing_user = ctrl_cur.fetchone()
            if existing_user:
                ctrl_cur.execute("""
                    UPDATE users
                    SET hashed_password = 'dummy_hash',
                        role = %s,
                        is_active = true,
                        is_deleted = false,
                        status = 'ACTIVE',
                        country = 'IN',
                        employment_type = 'FULL_TIME',
                        modified_at = NOW()
                    WHERE username = %s;
                """, (urole, uname))
                actual_user_id = existing_user[0]
            else:
                ctrl_cur.execute("""
                    INSERT INTO users (id, uuid, username, hashed_password, role, is_active, is_deleted, created_at, modified_at, status, country, employment_type)
                    VALUES (%s, %s, %s, 'dummy_hash', %s, true, false, NOW(), NOW(), 'ACTIVE', 'IN', 'FULL_TIME');
                """, (uid, str(uuid.uuid4()), uname, urole))
                actual_user_id = uid

        #   ix_user_company_assignments_user_id_company_id_active ON (user_id, company_id) WHERE (is_deleted = false)
        # ON CONFLICT (id) alone is insufficient — must specify the partial index for correct upsert.
        assignments = [
            ("uca-super-001", "usr_super", "COMP-001"),
            ("uca-super-def", "usr_super", "comp-default"),
            ("uca-sysadmin-001", "usr_sysadmin", "COMP-001"),
            ("uca-cashier-001", "usr_cashier", "COMP-001"),
            ("uca-cashier-def", "usr_cashier", "comp-default"),
            ("uca-manager-001", "usr_manager", "COMP-001"),
            ("uca-store-mgr-a-001", "usr_store_manager_a", "COMP-001"),
        ]
        for uca_id, uname, cid in assignments:
            ctrl_cur.execute("SELECT id FROM users WHERE username = %s LIMIT 1;", (uname,))
            user_row = ctrl_cur.fetchone()
            if not user_row:
                raise RuntimeError(f"User '{uname}' missing from smritisys.users before assignment seed")
            actual_user_id = user_row[0]
            ctrl_cur.execute("""
                INSERT INTO user_company_assignments (id, uuid, user_id, company_id, is_default, is_active, is_deleted, created_at, modified_at)
                VALUES (%s, %s, %s, %s, false, true, false, NOW(), NOW())
                ON CONFLICT (user_id, company_id) WHERE (is_deleted = false)
                DO UPDATE SET is_active = true, is_deleted = false;
            """, (uca_id, str(uuid.uuid4()), actual_user_id, cid))

        # 3. Seed smriti_menus (Control Plane — exactly 36 canonical immutable menus)
        canonical_menus = [
            ("menu-dashboard", "Dashboard & Executive Hub", "/dashboard", "Dashboard & Operations", None, 10, "DASHBOARD.ACCESS"),
            ("menu-user-profile", "My Profile Dashboard", "/user-profile", "Dashboard & Operations", None, 20, "PROFILE.ACCESS"),
            ("menu-wiki", "SMRITI Gyan Kendra", "/wiki", "System & Knowledge Base", None, 30, "WIKI.ACCESS"),
            ("menu-about-smriti", "About SMRITI Retail OS", "/about-smriti", "System & Knowledge Base", None, 40, "ABOUT.ACCESS"),
            ("menu-dev-tracker", "Dev Intelligence Center", "/dev-tracker", "System & Knowledge Base", None, 50, "SYSTEM.DEV"),
            ("menu-pos", "Billing Desk (Universal POS)", "/pos", "Sales & POS", None, 60, "POS.WORKSPACE.ACCESS"),
            ("menu-desktop-billing", "Desktop Billing Terminal", "/billing", "Sales & POS", "menu-pos", 65, "POS.WORKSPACE.ACCESS"),
            ("menu-sales", "Sales Studio & Ledger", "/sales", "Sales & POS", "menu-pos", 70, "SALES.WORKSPACE.ACCESS"),
            ("menu-customer-master", "Customer Master Directory", "/customer-master", "Sales & POS", "menu-pos", 80, "CUSTOMER.WORKSPACE.ACCESS"),
            ("menu-crm", "CRM & Engagement Studio", "/crm", "Sales & POS", "menu-pos", 90, "CRM.WORKSPACE.ACCESS"),
            ("menu-loyalty", "Loyalty & Rewards Studio", "/loyalty", "Sales & POS", "menu-pos", 100, "LOYALTY.WORKSPACE.ACCESS"),
            ("menu-profiles", "POS Terminal Profiles", "/profiles", "Sales & POS", "menu-pos", 110, "TERMINALS.MANAGE"),
            ("menu-inventory", "Inventory Workspace", "/inventory", "Inventory & Purchase", None, 120, "INVENTORY.WORKSPACE.ACCESS"),
            ("menu-item-master", "Item Master Catalog", "/item-master", "Inventory & Purchase", "menu-inventory", 130, "ITEM.WORKSPACE.ACCESS"),
            ("menu-price-revision", "Price Revision Studio", "/price-revision", "Inventory & Purchase", "menu-inventory", 135, "ITEM.WORKSPACE.ACCESS"),
            ("menu-barcode", "Barcode Studio & Generator", "/barcode", "Inventory & Purchase", "menu-inventory", 140, "BARCODE.WORKSPACE.ACCESS"),
            ("menu-stock-ledger", "Stock Movements & Ledger", "/stock-ledger", "Inventory & Purchase", "menu-inventory", 150, "STOCK.WORKSPACE.ACCESS"),
            ("menu-purchase", "Purchase Studio & Orders", "/purchase", "Inventory & Purchase", "menu-inventory", 160, "PURCHASE.WORKSPACE.ACCESS"),
            ("menu-grn", "Goods Receipt Note (GRN)", "/goods-receipt", "Inventory & Purchase", "menu-inventory", 165, "GRN.WORKSPACE.ACCESS"),
            ("menu-supplier-mgmt", "Supplier / Person Master", "/supplier-mgmt", "Inventory & Purchase", "menu-inventory", 170, "SUPPLIER.WORKSPACE.ACCESS"),
            ("menu-business-ledger", "Business Ledger & Statements", "/business-ledger", "Accounts", None, 180, "ACCOUNTS.WORKSPACE.ACCESS"),
            ("menu-accounting-sync", "Tally / ERP Accounting Sync", "/accounting-sync", "Accounts", None, 190, "ACCOUNTS.SYNC.EXECUTE"),
            ("menu-reports", "Reports Portal & Analytics", "/reports", "Reports", None, 200, "REPORT.WORKSPACE.ACCESS"),
            ("menu-report-designer", "Visual Report Designer", "/report-designer", "Reports", "menu-reports", 210, "REPORT.DESIGN.ACCESS"),
            ("menu-masters", "Configuration & Governance Hub", "/masters", "Configuration & Governance", None, 220, "CONFIG.GOVERNANCE.ACCESS"),
            ("menu-ufe", "Universal Field Explorer (UFE)", "/ufe", "Configuration & Governance", "menu-masters", 230, "UFE.ACCESS"),
            ("menu-formulas", "Formula & KPI Registry", "/formulas", "Configuration & Governance", "menu-masters", 240, "FORMULA.MANAGE"),
            ("menu-psv", "Channel Visibility Matrix (PSV)", "/psv", "Configuration & Governance", "menu-masters", 250, "PSV.MANAGE"),
            ("menu-document-series", "Numbering Engine & Series", "/document-series", "Configuration & Governance", "menu-masters", 260, "NUMBERING.MANAGE"),
            ("menu-print-studio", "Print Studio & Template Designer", "/print-studio", "Configuration & Governance", "menu-masters", 270, "PRINT.MANAGE"),
            ("menu-print-history", "Print Audit & History Logs", "/print-history", "Configuration & Governance", "menu-masters", 280, "PRINT.LOG.ACCESS"),
            ("menu-terms-engine", "Terms & Conditions Engine", "/terms-engine", "Configuration & Governance", "menu-masters", 290, "TERMS.MANAGE"),
            ("menu-data-exchange", "Data Exchange & Migration Hub", "/data-exchange", "Configuration & Governance", "menu-masters", 300, "DATA.IMPORT.ACCESS"),
            ("menu-staff-management", "Staff Management & Payroll", "/staff-management", "Administration", None, 310, "STAFF.WORKSPACE.ACCESS"),
            ("menu-approval-matrix", "Approval Matrix Governance", "/approval-matrix", "Administration", None, 320, "APPROVAL.MANAGE"),
            ("menu-company-setup", "Company Setup & Branch Config", "/company-setup", "Administration", None, 330, "COMPANY.SETUP.ACCESS"),
            ("menu-audit-logs", "System Audit Trail & Security Logs", "/audit-logs", "Administration", None, 340, "AUDIT.WORKSPACE.ACCESS"),
            ("menu-manager", "Menu Manager & Navigation Studio", "/menu-manager", "Administration", None, 350, "NAVIGATION.MANAGE"),
            ("menu-security", "Security Management & Menu Access", "/security-management", "Administration", None, 360, "SECURITY.MENU.ACCESS"),
        ]

        # Insert parents first
        for mid, mtitle, mroute, mmodule, mparent, mseq, mperm in canonical_menus:
            if mparent is None:
                ctrl_cur.execute("""
                    INSERT INTO smriti_menus (id, uuid, company_id, title, route, module, parent_id, sequence, permission, is_active, is_deleted, created_at, modified_at)
                    VALUES (%s, %s, NULL, %s, %s, %s, NULL, %s, %s, true, false, NOW(), NOW())
                    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, route = EXCLUDED.route, module = EXCLUDED.module, sequence = EXCLUDED.sequence, permission = EXCLUDED.permission, is_active = true, is_deleted = false;
                """, (mid, str(uuid.uuid4()), mtitle, mroute, mmodule, mseq, mperm))

        # Insert children next
        for mid, mtitle, mroute, mmodule, mparent, mseq, mperm in canonical_menus:
            if mparent is not None:
                ctrl_cur.execute("""
                    INSERT INTO smriti_menus (id, uuid, company_id, title, route, module, parent_id, sequence, permission, is_active, is_deleted, created_at, modified_at)
                    VALUES (%s, %s, NULL, %s, %s, %s, %s, %s, %s, true, false, NOW(), NOW())
                    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, route = EXCLUDED.route, module = EXCLUDED.module, parent_id = EXCLUDED.parent_id, sequence = EXCLUDED.sequence, permission = EXCLUDED.permission, is_active = true, is_deleted = false;
                """, (mid, str(uuid.uuid4()), mtitle, mroute, mmodule, mparent, mseq, mperm))

        # 4. Seed smriti_permissions (Control Plane — baseline action permissions)
        baseline_perms = [
            ("perm-seed-001", "User:002:sales_billing:VOID", "sales_billing", "VOID", "User:002", False),
            ("perm-seed-002", "User:002:sales_billing:NEW", "sales_billing", "NEW", "User:002", True),
            ("perm-seed-003", "User:002:stock_goods_inwards:DELETE", "stock_goods_inwards", "DELETE", "User:002", False),
            ("perm-seed-004", "User:002:pos_cash_payouts:DELETE", "pos_cash_payouts", "DELETE", "User:002", False),
            ("perm-seed-005", "User:002:item_master:ADD", "item_master", "ADD", "User:002", True),
        ]
        for pid, pcode, pres, pact, pscope, pactive in baseline_perms:
            ctrl_cur.execute("""
                INSERT INTO smriti_permissions (id, uuid, code, resource, action, scope, module, is_active, is_deleted, created_at, modified_at)
                VALUES (%s, %s, %s, %s, %s, %s, 'core', %s, false, NOW(), NOW())
                ON CONFLICT (id) DO UPDATE SET is_active = EXCLUDED.is_active, is_deleted = false;
            """, (pid, str(uuid.uuid4()), pcode, pres, pact, pscope, pactive))

        # 5. Seed system_configs (Control Plane — security & housekeeping policies)
        import json as _json
        pass_json = _json.dumps({
            "max_password_length": 50,
            "min_password_length": 8,
            "min_uppercase": 1,
            "min_lowercase": 1,
            "min_numeric": 2,
            "passwords_to_remember": 5,
            "password_resetting_days": 60,
            "max_invalid_attempts": 5
        })
        hk_json = _json.dumps({
            "days_to_retain_activity_log": 90,
            "country_code": "+91",
            "remind_patch_updation_days": 14,
            "activate_company_wise_restrictions": True,
            "custom_reports_in_menu_screen": 5,
            "custom_reports_refresh_interval_seconds": 60
        })
        ctrl_cur.execute("""
            INSERT INTO system_configs (id, uuid, key, value, category, is_active, is_deleted, created_at, modified_at)
            VALUES ('cfg-sec-pass', %s, 'sec_password_config', %s, 'Security', true, false, NOW(), NOW())
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()), pass_json))

        ctrl_cur.execute("""
            INSERT INTO system_configs (id, uuid, key, value, category, is_active, is_deleted, created_at, modified_at)
            VALUES ('cfg-sec-hk', %s, 'sec_housekeeping_config', %s, 'Security', true, false, NOW(), NOW())
            ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()), hk_json))

        # 6. Seed smriti_audit_log (Control Plane)
        ctrl_cur.execute("SELECT COUNT(*) FROM smriti_audit_log;")
        acnt = ctrl_cur.fetchone()[0]
        if acnt < 40:
            for i in range(acnt, 40):
                ctrl_cur.execute("""
                        INSERT INTO smriti_audit_log (
                            id, tenant_id, entity_id, changed_table, changed_record_id, field_name,
                            old_value, new_value, change_type, change_reason, change_source,
                            changed_by, changed_by_name, changed_at, sha256_hash
                        )
                        VALUES (
                            %s, 'COMP-001', 'entity-test', 'test_table', 'rec-001', 'seed',
                            NULL, NULL, 'INSERT', 'Fixture bootstrap', 'pytest',
                            'usr-sysadmin', 'System Seed', NOW(), %s
                        )
                        ON CONFLICT (id) DO NOTHING;
                    """, (f"audit-{i}", f"seed-{i}"))
        ctrl_conn.commit()
        ctrl_conn.close()

    except pytest.fail.Exception:
        # Re-raise pytest.fail() — it is not a fixture error, it's intentional
        raise
    except Exception as e:
        # Hard fail: Control Plane seeding failed. Do not silently continue.
        try:
            ctrl_conn.rollback()
            ctrl_conn.close()
        except Exception:
            pass
        pytest.fail(
            f"[Conftest FATAL] Failed to seed Control Plane (smritisys) test data.\n"
            f"  Error: {type(e).__name__}: {e}\n"
            f"  This means the test environment is not correctly set up.\n"
            f"  Resolution: Verify smritisys schema is fully migrated "
            f"(alembic -x target=control -x db=smritisys upgrade control@head), "
            f"all required tables exist, and COMP-001 / users / roles are insertable."
        )

    # ================================================================
    # Verify Company 001 Operational DB (smriti001) is accessible
    # ================================================================
    # RC2 FIX: the isolated company test database must exist as a physical PostgreSQL database.
    # It is NOT created by alembic migrations — it must be provisioned separately.
    # This block checks reachability and fails loudly if smriti001 is missing,
    # rather than letting tests fail later with cryptic 500/401 errors.
    #
    # If running in CI with a fresh environment, create smriti_test_001 and
    # apply the tenant migrations before pytest starts.
    # ================================================================
    try:
        comp_conn = psycopg2.connect(COMPANY_001_DB_URL)
        comp_cur = comp_conn.cursor()

        comp_cur.execute("""
            INSERT INTO companies (id, uuid, name, gst_number, pan, is_active, is_deleted, created_at, modified_at)
            VALUES ('COMP-001', %s, 'Tattly Threads', '27AAXFT2508H1ZR', 'AAXFT2508H', true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET
                name = 'Tattly Threads',
                gst_number = '27AAXFT2508H1ZR',
                pan = 'AAXFT2508H',
                is_active = true,
                is_deleted = false;
        """, (str(uuid.uuid4()),))

        comp_cur.execute("""
            UPDATE branches SET is_default = false WHERE company_id = 'COMP-001' AND is_default IS TRUE;
        """)

        comp_cur.execute("""
            INSERT INTO branches (
                id, uuid, company_id, name, code, is_default, is_active, is_deleted, created_at, modified_at
            )
            VALUES ('MAIN', %s, 'COMP-001', 'Main Branch', 'MAIN', true, true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET
                company_id = 'COMP-001',
                name = 'Main Branch',
                code = 'MAIN',
                is_default = true,
                is_active = true,
                is_deleted = false;
        """, (str(uuid.uuid4()),))

        comp_cur.execute("""
            INSERT INTO branches (
                id, uuid, company_id, name, code, is_default, is_active, is_deleted, created_at, modified_at
            )
            VALUES ('BR-001', %s, 'COMP-001', 'Branch 001', 'BR-001', false, true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET
                company_id = 'COMP-001',
                name = 'Branch 001',
                code = 'BR-001',
                is_default = false,
                is_active = true,
                is_deleted = false;
        """, (str(uuid.uuid4()),))

        # Ensure policy columns exist on sales_returns in Company DB
        comp_cur.execute("""
            ALTER TABLE IF EXISTS sales_returns ADD COLUMN IF NOT EXISTS policy_id VARCHAR(100);
            ALTER TABLE IF EXISTS sales_returns ADD COLUMN IF NOT EXISTS policy_version INTEGER DEFAULT 1;
            ALTER TABLE IF EXISTS sales_returns ADD COLUMN IF NOT EXISTS policy_scope VARCHAR(50) DEFAULT 'GLOBAL';
            ALTER TABLE IF EXISTS sales_returns ADD COLUMN IF NOT EXISTS policy_snapshot JSONB;
            ALTER TABLE IF EXISTS master_values ADD COLUMN IF NOT EXISTS company_id VARCHAR(50);
            ALTER TABLE IF EXISTS master_values ADD COLUMN IF NOT EXISTS branch_id VARCHAR(50);
            ALTER TABLE IF EXISTS customer_policies ADD COLUMN IF NOT EXISTS default_sales_channel VARCHAR(50);
            ALTER TABLE IF EXISTS customer_policies ADD COLUMN IF NOT EXISTS require_po_number BOOLEAN;
            CREATE TABLE IF NOT EXISTS customer_credit_ledger_entries (
                id VARCHAR(50) PRIMARY KEY, uuid UUID, company_id VARCHAR(50), branch_id VARCHAR(50),
                created_at TIMESTAMPTZ, modified_at TIMESTAMPTZ, created_by VARCHAR(50), updated_by VARCHAR(50),
                is_active BOOLEAN DEFAULT TRUE, is_deleted BOOLEAN DEFAULT FALSE, deleted_at TIMESTAMPTZ,
                deleted_by VARCHAR(50), version INTEGER DEFAULT 1, customer_id VARCHAR(50) NOT NULL,
                entry_date TIMESTAMPTZ NOT NULL, entry_type VARCHAR(20) NOT NULL, amount NUMERIC(15, 2) NOT NULL,
                balance_after NUMERIC(15, 2) NOT NULL, reference_type VARCHAR(50) NOT NULL,
                reference_id VARCHAR(100) NOT NULL, due_date DATE, notes TEXT,
                UNIQUE (reference_type, reference_id)
            );
            DROP TABLE IF EXISTS sales_factors CASCADE;
            CREATE TABLE IF NOT EXISTS sales_factors (
                id VARCHAR(50) PRIMARY KEY, uuid VARCHAR(36), company_id VARCHAR(50), branch_id VARCHAR(50),
                created_at TIMESTAMPTZ, modified_at TIMESTAMPTZ, created_by VARCHAR(50), updated_by VARCHAR(50),
                is_active BOOLEAN DEFAULT TRUE, is_deleted BOOLEAN DEFAULT FALSE, deleted_at TIMESTAMPTZ,
                deleted_by VARCHAR(50), version INTEGER DEFAULT 1,
                code VARCHAR(50) NOT NULL, description VARCHAR(200) NOT NULL,
                factor_type VARCHAR(30) NOT NULL, factor_category VARCHAR(30) NOT NULL,
                customer_id VARCHAR(50), price_group_code VARCHAR(50),
                applicable_categories JSONB DEFAULT '[]'::jsonb,
                applicable_brands JSONB DEFAULT '[]'::jsonb,
                computation_timing VARCHAR(20) NOT NULL DEFAULT 'ABOVE_TAX',
                computed_on VARCHAR(30) NOT NULL DEFAULT 'DISCOUNTED_VALUE',
                rate_or_amount VARCHAR(10) NOT NULL DEFAULT 'RATE',
                value NUMERIC(12, 4) NOT NULL DEFAULT 0.0000,
                is_variable BOOLEAN DEFAULT FALSE,
                min_bill_value NUMERIC(15, 2), max_bill_value NUMERIC(15, 2),
                valid_from VARCHAR(20), valid_to VARCHAR(20),
                applicable_days JSONB DEFAULT '[]'::jsonb
            );
            CREATE INDEX IF NOT EXISTS ix_sales_factors_code ON sales_factors (code);
            CREATE INDEX IF NOT EXISTS ix_sales_factors_price_group_code ON sales_factors (price_group_code);
        """)

        # Seed sample products for integration tests in Company DB
        comp_cur.execute("""
            INSERT INTO products (id, uuid, code, name, barcode, category, brand, company_id, branch_id, stock, reserved_stock, price, is_active, is_deleted, created_at, modified_at)
            VALUES ('prod-ch-24-g-black-36', %s, 'CH-24-G-BLACK-36', 'CH-24-G BLACK 36', 'BAR-CH-24-G', 'Footwear', 'CH', 'COMP-001', 'MAIN', 1000, 0, 1000.00, true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET company_id = 'COMP-001', branch_id = 'MAIN', stock = 1000, reserved_stock = 0, price = 1000.00, is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()),))

        comp_cur.execute("""
            INSERT INTO products (id, uuid, code, name, barcode, category, brand, company_id, branch_id, stock, reserved_stock, price, is_active, is_deleted, created_at, modified_at)
            VALUES ('prod-ch-01-a-cream-36', %s, 'CH-01-A-CREAM-36', 'CH-01-A CREAM 36', 'BAR-CH-01-A', 'Footwear', 'CH', 'COMP-001', 'MAIN', 1000, 0, 1000.00, true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET company_id = 'COMP-001', branch_id = 'MAIN', stock = 1000, reserved_stock = 0, price = 1000.00, is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()),))

        # Seed sample customer group and customer for integration tests in Company DB
        comp_cur.execute("""
            INSERT INTO customer_groups (id, uuid, company_id, branch_id, name, credit_limit, is_active, is_deleted, created_at, modified_at)
            VALUES ('cg-default', %s, 'COMP-001', 'MAIN', 'Default Group', 1000000.00, true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()),))

        comp_cur.execute("""
            INSERT INTO customers (id, uuid, code, name, mobile, email, customer_group_id, company_id, branch_id, outstanding, is_active, is_deleted, created_at, modified_at)
            VALUES ('CUST-WALKIN', %s, 'CUST-WALKIN', 'Walk-in Customer', '0000000000', NULL, 'cg-default', 'COMP-001', 'BR-001', 0.00, true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET
                company_id = 'COMP-001',
                branch_id = 'BR-001',
                customer_group_id = 'cg-default',
                outstanding = 0.00,
                is_active = true,
                is_deleted = false;
        """, (str(uuid.uuid4()),))

        comp_cur.execute("""
            INSERT INTO customers (id, uuid, code, name, mobile, email, customer_group_id, company_id, branch_id, outstanding, is_active, is_deleted, created_at, modified_at)
            VALUES ('cust-ril-1888', %s, 'CUST-RIL-1888', 'Reliance Retail Ltd', '9876543210', 'ril@test.com', 'cg-default', 'COMP-001', 'MAIN', 0.00, true, false, NOW(), NOW())
            ON CONFLICT (id) DO UPDATE SET company_id = 'COMP-001', branch_id = 'MAIN', customer_group_id = 'cg-default', outstanding = 0.00, is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()),))

        # Seed standard sales return policy in Company DB
        comp_cur.execute("""
            INSERT INTO policy_definitions (
                id, uuid, company_id, branch_id, code, version, name, policy_type,
                parameters, status, is_active, is_deleted, created_at, modified_at
            )
            VALUES (
                'pol_return_std_v1', %s, 'COMP-001', 'MAIN', 'POLICY_RETURN_STANDARD', 1,
                'Standard Sales Return Policy', 'RETURN_POLICY',
                '{"scope": "GLOBAL", "return_window_days": 30, "return_types": ["FULL_RETURN", "PARTIAL_RETURN", "EXCHANGE", "DAMAGED_RETURN", "RESTOCKABLE_RETURN", "NON_RESTOCKABLE_RETURN"], "return_reasons": ["DEFECTIVE", "SIZE_FIT", "CUSTOMER_CHANGED_MIND", "WRONG_ITEM", "DAMAGED", "QUALITY_ISSUE"], "refund_modes": ["ORIGINAL_PAYMENT", "CASH", "STORE_CREDIT", "CREDIT_NOTE"], "credit_note_policy": {"required": true, "auto_generate": true}, "inventory_policy": {"restock_destination": "RETURN_INWARD", "auto_increment": true, "allow_non_restockable": false}, "authorization_policy": {"supervisor_threshold": 5000.0, "blind_return": true, "blind_return_requires_auth": true}, "shift_policy": {"allow_cross_shift_return": true}, "is_blind_return_allowed": false}'::jsonb,
                'ACTIVE', true, false, NOW(), NOW()
            )
            ON CONFLICT (id) DO UPDATE SET is_active = true, is_deleted = false;
        """, (str(uuid.uuid4()),))

        from app.db.seed_cap_master import CAPABILITIES, FLAGS, MODULE_STATES

        tenant_capabilities = [
            (
                f"tcb_{code.lower()}",
                f"uuid_tcb_{code.lower()}",
                code,
                True,
                "ENTERPRISE",
                "ACTIVE",
                True,
                False,
                1,
            )
            for _, code, _, _, _, _, _, default_enabled, _, _ in CAPABILITIES
            if default_enabled
        ]
        comp_cur.executemany("""
            INSERT INTO tenant_capability_bindings (
                id, uuid, capability_code, is_enabled, plan_tier, status, is_active, is_deleted, version
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (capability_code) DO UPDATE SET
                is_enabled = EXCLUDED.is_enabled,
                plan_tier = EXCLUDED.plan_tier,
                status = EXCLUDED.status,
                is_active = EXCLUDED.is_active,
                is_deleted = false;
        """, tenant_capabilities)

        feature_flags = [
            (flag_id, flag_id, key, name, category, description, enabled, overrides, True, False, 1)
            for flag_id, key, name, category, description, enabled, overrides in FLAGS
        ]
        comp_cur.executemany("""
            INSERT INTO feature_flags (
                id, uuid, key, name, category, description, is_global_enabled,
                company_overrides, is_active, is_deleted, version
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s)
            ON CONFLICT (key) DO UPDATE SET
                name = EXCLUDED.name,
                category = EXCLUDED.category,
                description = EXCLUDED.description,
                is_global_enabled = EXCLUDED.is_global_enabled,
                company_overrides = EXCLUDED.company_overrides,
                is_active = EXCLUDED.is_active,
                is_deleted = false;
        """, feature_flags)

        module_states = [
            (module_id, module_uuid, "COMP-001", state, version, is_critical, updated_at)
            for module_id, module_uuid, _, state, version, is_critical, updated_at in MODULE_STATES
        ]
        comp_cur.executemany("""
            INSERT INTO module_states (
                id, module_uuid, tenant_id, state, version, is_critical, updated_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            ON CONFLICT (id) DO UPDATE SET
                module_uuid = EXCLUDED.module_uuid,
                tenant_id = EXCLUDED.tenant_id,
                state = EXCLUDED.state,
                version = EXCLUDED.version,
                is_critical = EXCLUDED.is_critical,
                updated_at = EXCLUDED.updated_at;
        """, module_states)

        comp_conn.commit()
        comp_conn.close()

    except pytest.fail.Exception:
        raise
    except Exception as e:
        # Hard fail: smriti001 is inaccessible. Do not silently continue.
        try:
            comp_conn.rollback()
            comp_conn.close()
        except Exception:
            pass
        pytest.fail(
            f"[Conftest FATAL] Cannot connect to or seed isolated Company 001 test database (smriti_test_001).\n"
            f"  URL: {COMPANY_001_DB_URL}\n"
            f"  Error: {type(e).__name__}: {e}\n"
            f"  This database is NOT created by Alembic migrations — it must be provisioned separately.\n"
            f"  Resolution for CI/fresh environment:\n"
            f"    1. psql -U postgres -c 'CREATE DATABASE smriti_test_001;'\n"
            f"    2. Run tenant Alembic migrations against smriti_test_001\n"
            f"  smriti001 must have the full company operational schema (products, customers, etc.)"
        )
