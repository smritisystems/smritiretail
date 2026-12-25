"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.4.1
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — Regression Tests for v1604 Empty-DB Guard & v1609 Control Menu Scope
"""

import importlib.util
from pathlib import Path

import sqlalchemy as sa
from alembic.runtime.migration import MigrationContext
from alembic.operations import Operations

from app.db.bootstrap import has_v1604_default_company_scope
from app.db.tenant_harness import EphemeralTenantHarness


def _load_v1609_module():
    path = (
        Path(__file__).resolve().parents[1]
        / "alembic"
        / "versions"
        / "v1609_system_parameters_menu_control_scope.py"
    )
    spec = importlib.util.spec_from_file_location("v1609_control_menu", path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_has_v1604_default_company_scope_empty_vs_seeded():
    db_name = EphemeralTenantHarness.generate_ephemeral_db_name()
    EphemeralTenantHarness.create_ephemeral_database(db_name)
    try:
        info = EphemeralTenantHarness._get_pg_admin_connection_info()
        engine = sa.create_engine(
            f"postgresql://{info['user']}:{info['password']}@{info['host']}:{info['port']}/{db_name}"
        )
        with engine.begin() as conn:
            # 1. No tables yet -> False
            assert has_v1604_default_company_scope(conn) is False

            # 2. Empty companies/branches tables -> False
            conn.execute(sa.text("CREATE TABLE companies (id VARCHAR(50) PRIMARY KEY);"))
            conn.execute(sa.text("CREATE TABLE branches (id VARCHAR(50) PRIMARY KEY);"))
            assert has_v1604_default_company_scope(conn) is False

            # 3. Only COMP-001 -> False
            conn.execute(sa.text("INSERT INTO companies (id) VALUES ('COMP-001');"))
            assert has_v1604_default_company_scope(conn) is False

            # 4. Both COMP-001 and BR-MAIN-001 -> True
            conn.execute(sa.text("INSERT INTO branches (id) VALUES ('BR-MAIN-001');"))
            assert has_v1604_default_company_scope(conn) is True
        engine.dispose()
    finally:
        EphemeralTenantHarness.drop_ephemeral_database(db_name)


def test_v1609_seeds_null_scoped_system_parameters_menu_without_comp_001(monkeypatch):
    v1609 = _load_v1609_module()
    monkeypatch.setattr(v1609, "context", type("_Ctx", (), {"is_offline_mode": staticmethod(lambda: False)})())
    monkeypatch.setattr(v1609, "validate_migration_execution", lambda _target, _db: None)
    db_name = EphemeralTenantHarness.generate_ephemeral_db_name()
    EphemeralTenantHarness.create_ephemeral_database(db_name)
    try:
        info = EphemeralTenantHarness._get_pg_admin_connection_info()
        engine = sa.create_engine(
            f"postgresql://{info['user']}:{info['password']}@{info['host']}:{info['port']}/{db_name}"
        )
        with engine.begin() as conn:
            conn.execute(sa.text("CREATE TABLE companies (id VARCHAR(50) PRIMARY KEY);"))
            conn.execute(sa.text("CREATE TABLE branches (id VARCHAR(50) PRIMARY KEY);"))
            conn.execute(
                sa.text(
                    """
                    CREATE TABLE smriti_menus (
                        id VARCHAR(50) PRIMARY KEY,
                        uuid VARCHAR(36) NOT NULL,
                        company_id VARCHAR(50) REFERENCES companies(id) ON DELETE RESTRICT,
                        branch_id VARCHAR(50) REFERENCES branches(id) ON DELETE RESTRICT,
                        title VARCHAR(255) NOT NULL,
                        route VARCHAR(255),
                        icon VARCHAR(100),
                        module VARCHAR(100) NOT NULL,
                        parent_id VARCHAR(255),
                        sequence INTEGER NOT NULL DEFAULT 0,
                        is_active BOOLEAN NOT NULL DEFAULT true,
                        is_deleted BOOLEAN NOT NULL DEFAULT false,
                        version INTEGER NOT NULL DEFAULT 1,
                        created_at TIMESTAMPTZ DEFAULT NOW(),
                        modified_at TIMESTAMPTZ DEFAULT NOW()
                    );
                    """
                )
            )
            ctx = MigrationContext.configure(conn)
            with Operations.context(ctx):
                v1609.upgrade()
                row = conn.execute(
                    sa.text("SELECT id, company_id, branch_id, route FROM smriti_menus WHERE id = 'menu-system-parameters'")
                ).mappings().one()
                assert row["id"] == "menu-system-parameters"
                assert row["company_id"] is None
                assert row["branch_id"] is None
                assert row["route"] == "/system-parameters"
                assert v1609.down_revision == "v1608_chain_stores_menu"

                v1609.downgrade()
                after_down = conn.execute(
                    sa.text("SELECT id FROM smriti_menus WHERE id = 'menu-system-parameters'")
                ).scalar_one_or_none()
                assert after_down is None
        engine.dispose()
    finally:
        EphemeralTenantHarness.drop_ephemeral_database(db_name)
