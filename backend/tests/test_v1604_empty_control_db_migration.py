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

import asyncio
import importlib.util
import uuid
from pathlib import Path

import sqlalchemy as sa
from alembic.operations import Operations
from alembic.runtime.migration import MigrationContext
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

from app.core.security import create_access_token
from app.db.base import Base
from app.db.bootstrap import has_v1604_default_company_scope
from app.db.session import get_db
from app.db.tenant_harness import EphemeralTenantHarness
from app.main import app
from app.models.auth import User, UserRole
from app.models.tenant import Branch, Company


def _load_migration_module(filename: str, module_name: str):
    path = Path(__file__).resolve().parents[1] / "alembic" / "versions" / filename
    spec = importlib.util.spec_from_file_location(module_name, path)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _load_v1609_module():
    return _load_migration_module(
        "v1609_system_parameters_menu_control_scope.py",
        "v1609_control_menu",
    )


def _run_migration_fn(conn, mod, monkeypatch) -> None:
    if hasattr(mod, "context"):
        monkeypatch.setattr(
            mod,
            "context",
            type("_Ctx", (), {"is_offline_mode": staticmethod(lambda: False)})(),
        )
    if hasattr(mod, "validate_migration_execution"):
        monkeypatch.setattr(mod, "validate_migration_execution", lambda _target, _db: None)
    ctx = MigrationContext.configure(conn)
    with Operations.context(ctx):
        mod.upgrade()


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
                    sa.text(
                        "SELECT id, company_id, branch_id, route "
                        "FROM smriti_menus WHERE id = 'menu-system-parameters'"
                    )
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


def test_fresh_control_db_upgrade_returns_system_parameters_to_real_company_user(monkeypatch):
    """
    On a fresh empty control database (no COMP-001 seed), running the control menu
    migrations with the v1604 guard + v1609 leaves menu-system-parameters NULL-scoped,
    so GET /api/v1/menus/resolved returns it to a real non-SYSADMIN company user
    (company_id=COMP-002, branch_id=BR-002, role=MANAGER).
    """
    v1449 = _load_migration_module("v1449_seed_admin_menu_workspaces.py", "v1449_menus")
    v1604 = _load_migration_module("v1604_seed_system_parameters_menu.py", "v1604_sysparam")
    v1609 = _load_v1609_module()

    db_name = EphemeralTenantHarness.generate_ephemeral_db_name()
    EphemeralTenantHarness.create_ephemeral_database(db_name)
    async_engine = None
    try:
        info = EphemeralTenantHarness._get_pg_admin_connection_info()
        sync_engine = sa.create_engine(
            f"postgresql://{info['user']}:{info['password']}@{info['host']}:{info['port']}/{db_name}"
        )
        Base.metadata.create_all(sync_engine)

        with sync_engine.begin() as conn:
            # Fresh control DB has no COMP-001/BR-MAIN-001: env.py skips v1604 and runs v1609.
            assert has_v1604_default_company_scope(conn) is False
            _run_migration_fn(conn, v1449, monkeypatch)
            if has_v1604_default_company_scope(conn):
                _run_migration_fn(conn, v1604, monkeypatch)
            _run_migration_fn(conn, v1609, monkeypatch)

            comp_count = conn.execute(
                sa.text("SELECT COUNT(*) FROM companies WHERE id = 'COMP-001'")
            ).scalar_one()
            assert comp_count == 0

            menu_row = conn.execute(
                sa.text(
                    "SELECT id, company_id, branch_id, route, parent_id "
                    "FROM smriti_menus WHERE id = 'menu-system-parameters'"
                )
            ).mappings().one()
            assert menu_row["company_id"] is None
            assert menu_row["branch_id"] is None
            assert menu_row["route"] == "/system-parameters"
            assert menu_row["parent_id"] == "menu-masters"

        with Session(sync_engine) as orm_session:
            orm_session.add(
                Company(
                    id="COMP-002",
                    name="Real Fresh Company Pvt Ltd",
                    is_active=True,
                    is_deleted=False,
                )
            )
            orm_session.flush()
            orm_session.add(
                Branch(
                    id="BR-002",
                    company_id="COMP-002",
                    name="Main Store 002",
                    code="BR-002",
                    is_active=True,
                    is_deleted=False,
                    is_default=True,
                )
            )
            orm_session.flush()
            orm_session.add(
                User(
                    id="usr-comp002-mgr",
                    username="mgr_comp002",
                    email="mgr002@example.com",
                    hashed_password="not-used-in-jwt-test",
                    role=UserRole.MANAGER,
                    is_active=True,
                    is_deleted=False,
                    company_id="COMP-002",
                    branch_id="BR-002",
                    status="Active",
                )
            )
            orm_session.commit()
        sync_engine.dispose()

        async_url = (
            f"postgresql+asyncpg://{info['user']}:{info['password']}"
            f"@{info['host']}:{info['port']}/{db_name}"
        )
        async_engine = create_async_engine(async_url, poolclass=NullPool)
        session_maker = async_sessionmaker(
            bind=async_engine, class_=AsyncSession, expire_on_commit=False
        )

        async def _override_get_db():
            async with session_maker() as session:
                yield session

        app.dependency_overrides[get_db] = _override_get_db
        token = create_access_token(
            data={
                "sub": "usr-comp002-mgr",
                "role": "MANAGER",
                "company_id": "COMP-002",
                "branch_id": "BR-002",
                "username": "mgr_comp002",
            }
        )
        headers = {
            "Authorization": f"Bearer {token}",
            "X-Company-ID": "COMP-002",
            "X-Branch-ID": "BR-002",
        }
        client = TestClient(app)
        resp = client.get("/api/v1/menus/resolved", headers=headers)
        assert resp.status_code == 200, resp.text
        menus = resp.json()
        by_id = {m["id"]: m for m in menus}
        assert "menu-masters" in by_id
        assert "menu-system-parameters" in by_id
        sys_param_menu = by_id["menu-system-parameters"]
        assert sys_param_menu["route"] == "/system-parameters"
        assert sys_param_menu["parent_id"] == "menu-masters"
        assert sys_param_menu["company_id"] is None
        assert sys_param_menu["branch_id"] is None
    finally:
        app.dependency_overrides.clear()
        if async_engine is not None:
            asyncio.run(async_engine.dispose())
        EphemeralTenantHarness.drop_ephemeral_database(db_name)


def test_existing_control_db_upgrade_preserves_menu_system_parameters_row(monkeypatch):
    """
    On an existing control database that already has COMP-001 / BR-MAIN-001 and ran
    v1604_seed_system_parameters_menu, running v1609 leaves the existing
    menu-system-parameters row completely unchanged.
    """
    v1449 = _load_migration_module("v1449_seed_admin_menu_workspaces.py", "v1449_menus")
    v1604 = _load_migration_module("v1604_seed_system_parameters_menu.py", "v1604_sysparam")
    v1609 = _load_v1609_module()

    db_name = EphemeralTenantHarness.generate_ephemeral_db_name()
    EphemeralTenantHarness.create_ephemeral_database(db_name)
    try:
        info = EphemeralTenantHarness._get_pg_admin_connection_info()
        engine = sa.create_engine(
            f"postgresql://{info['user']}:{info['password']}@{info['host']}:{info['port']}/{db_name}"
        )
        Base.metadata.create_all(engine)

        with engine.begin() as conn:
            conn.execute(
                sa.text(
                    """
                    INSERT INTO companies (
                        id, uuid, name, country, currency_code, timezone,
                        date_format, number_format, is_active, is_deleted
                    ) VALUES (
                        'COMP-001', :cuuid, 'Existing Seeded Store Pvt Ltd', 'India', 'INR',
                        'Asia/Kolkata', 'DD/MM/YYYY', 'INDIAN_LAKH_CRORE', true, false
                    );
                    """
                ),
                {"cuuid": str(uuid.uuid4())},
            )
            conn.execute(
                sa.text(
                    """
                    INSERT INTO branches (
                        id, uuid, company_id, name, code, is_active, is_deleted, is_default
                    ) VALUES (
                        'BR-MAIN-001', :buuid, 'COMP-001', 'Main Branch', 'MAIN', true, false, true
                    );
                    """
                ),
                {"buuid": str(uuid.uuid4())},
            )
            _run_migration_fn(conn, v1449, monkeypatch)
            assert has_v1604_default_company_scope(conn) is True
            _run_migration_fn(conn, v1604, monkeypatch)

        with engine.connect() as conn:
            before_rows = conn.execute(
                sa.text(
                    """
                    SELECT id, uuid, company_id, branch_id, title, route, icon, module,
                           parent_id, sequence, is_active, is_deleted, version,
                           created_at, modified_at
                    FROM smriti_menus
                    WHERE id = 'menu-system-parameters'
                    """
                )
            ).mappings().all()
            assert len(before_rows) == 1
            before_row = dict(before_rows[0])
            assert before_row["company_id"] == "COMP-001"
            assert before_row["branch_id"] == "BR-MAIN-001"
            assert before_row["title"] == "System Parameters Studio"

        with engine.begin() as conn:
            _run_migration_fn(conn, v1609, monkeypatch)

        with engine.connect() as conn:
            after_rows = conn.execute(
                sa.text(
                    """
                    SELECT id, uuid, company_id, branch_id, title, route, icon, module,
                           parent_id, sequence, is_active, is_deleted, version,
                           created_at, modified_at
                    FROM smriti_menus
                    WHERE id = 'menu-system-parameters'
                    """
                )
            ).mappings().all()
            assert len(after_rows) == 1
            after_row = dict(after_rows[0])
            assert after_row == before_row
        engine.dispose()
    finally:
        EphemeralTenantHarness.drop_ephemeral_database(db_name)
