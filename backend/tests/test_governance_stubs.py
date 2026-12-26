"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Track 1A Regression Suite — Governance Unimplemented Stub 501 Hardening
"""

from contextlib import contextmanager

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_company_db, get_current_user, get_tenant_context
from app.core.tenant_context import TenantContext
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole


@contextmanager
def _as_role(role: UserRole):
    session_factory = get_company_sessionmaker("smriti_test_001")

    async def _override_user():
        return User(
            id=f"usr-gov-{role.value.lower()}",
            username=f"gov_{role.value.lower()}",
            role=role,
            role_id=None,
            company_id="COMP-001",
            branch_id="BR-MAIN-001",
            is_active=True,
            is_deleted=False,
        )

    async def _override_tenant():
        return TenantContext(
            company_id="COMP-001",
            branch_id="BR-MAIN-001",
            role=role,
            user_id=f"usr-gov-{role.value.lower()}",
        )

    async def _override_company_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_current_user] = _override_user
    app.dependency_overrides[get_tenant_context] = _override_tenant
    app.dependency_overrides[get_company_db] = _override_company_db
    try:
        yield
    finally:
        app.dependency_overrides.clear()


STUB_ENDPOINTS = [
    ("/api/v1/governance/year-end", {"fiscal_year": "FY2026-27", "confirm": True}),
    ("/api/v1/governance/reopen-day", {"reopen_date": "2026-12-25", "reason": "Audit test"}),
    ("/api/v1/governance/data-rebuild", {"scope": "STOCK", "confirm": True}),
    ("/api/v1/governance/archive", {"archive_before": "2025-03-31", "archive_type": "COMPRESS", "confirm": True}),
]


@pytest.mark.asyncio
@pytest.mark.parametrize("path,payload", STUB_ENDPOINTS)
async def test_unimplemented_governance_jobs_return_501_for_sysadmin(path: str, payload: dict):
    """Unimplemented admin jobs must return explicit 501 Not Implemented instead of fake 200 OK."""
    transport = ASGITransport(app=app)
    with _as_role(UserRole.SYSADMIN):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(path, json=payload)
            assert resp.status_code == 501, f"Expected 501 on {path}, got {resp.status_code}: {resp.text}"
            body = resp.json()
            assert body.get("error_code") == "SMRITI-GOV-501"
            assert body.get("status") == 501


@pytest.mark.asyncio
@pytest.mark.parametrize("path,payload", STUB_ENDPOINTS)
async def test_unimplemented_governance_jobs_still_enforce_sysadmin_rbac(path: str, payload: dict):
    """Non-SYSADMIN roles must still receive 403 before hitting 501."""
    transport = ASGITransport(app=app)
    with _as_role(UserRole.MANAGER):
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            resp = await client.post(path, json=payload)
            assert resp.status_code == 403
