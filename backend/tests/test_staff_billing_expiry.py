"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.0.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — Staff Floor Salespeople, Billing Filter & User Expiry Unit Tests
"""

from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from fastapi import HTTPException

from app.api.v1.staff import (
    PersonnelCreate,
    PersonnelUpdate,
    create_personnel,
    list_personnel,
    list_staff_f2_lookup,
    update_personnel,
)
from app.models.auth import UserRole
from app.schemas.auth import LoginRequest
from app.schemas.user import _parse_account_expires_at
from app.services.auth import AuthService


class _FakeResult:
    def __init__(self, rows):
        self._rows = rows

    def scalars(self):
        return self

    def all(self):
        return list(self._rows)

    def first(self):
        return self._rows[0] if self._rows else None

    def scalar_one_or_none(self):
        return self._rows[0] if self._rows else None


def test_parse_account_expires_at_formats():
    assert _parse_account_expires_at(None) is None
    assert _parse_account_expires_at("") is None

    date_only = _parse_account_expires_at("2026-12-31")
    assert date_only == datetime(2026, 12, 31, 23, 59, 59, tzinfo=timezone.utc)

    iso_z = _parse_account_expires_at("2026-12-31T10:15:00Z")
    assert iso_z == datetime(2026, 12, 31, 10, 15, 0, tzinfo=timezone.utc)


@pytest.mark.asyncio
async def test_auth_login_blocks_expired_user():
    expired_user = SimpleNamespace(
        id="usr-exp",
        username="temp.cashier",
        email="temp@store.com",
        hashed_password="hash",
        is_active=True,
        is_deleted=False,
        company_id="COMP-001",
        branch_id="BR-MAIN-001",
        role=UserRole.CASHIER,
        account_expires_at=datetime.now(timezone.utc) - timedelta(days=1),
    )
    fake_db = MagicMock()
    fake_db.execute = AsyncMock(return_value=_FakeResult([expired_user]))
    svc = AuthService(fake_db)

    with patch("app.services.auth.verify_password", return_value=True):
        with pytest.raises(HTTPException) as exc:
            await svc.login(LoginRequest(username="temp.cashier", password="Password@123"))

    assert exc.value.status_code == 403
    assert "expired" in str(exc.value.detail).lower()


@pytest.mark.asyncio
async def test_list_staff_for_billing_filters_and_merges_floor_salespeople():
    now = datetime.now(timezone.utc)
    cashier = SimpleNamespace(
        id="u-cash",
        username="cashier1",
        full_name="Ravi Cashier",
        display_name="Ravi",
        employee_code="C01",
        role=UserRole.CASHIER,
        is_active=True,
        account_expires_at=now + timedelta(days=30),
        mobile="9999999991",
        email="ravi@store.com",
    )
    auditor = SimpleNamespace(
        id="u-aud",
        username="auditor1",
        full_name="Priya Auditor",
        display_name="Priya",
        employee_code="A01",
        role=UserRole.AUDITOR,
        is_active=True,
        account_expires_at=None,
        mobile="9999999992",
        email="priya@store.com",
    )
    expired_sales = SimpleNamespace(
        id="u-exp",
        username="temp1",
        full_name="Expired Temp",
        display_name="Temp",
        employee_code="T01",
        role=UserRole.SALES_EXECUTIVE,
        is_active=True,
        account_expires_at=now - timedelta(hours=2),
        mobile="9999999993",
        email="temp@store.com",
    )
    hidden_prof = SimpleNamespace(
        user_id="u-cash",
        counter="Main",
        allow_in_billing=True,
    )
    floor_enabled = SimpleNamespace(
        id="cp-floor-1",
        code="S01",
        person_name="Arjun Verma",
        user_id=None,
        mobile="9876543210",
        roles=["SALESPERSON"],
        allow_in_billing=True,
        status="Active",
        is_active=True,
    )
    floor_hidden = SimpleNamespace(
        id="cp-floor-2",
        code="S02",
        person_name="Hidden Promoter",
        user_id=None,
        mobile="9876543211",
        roles=["PROMOTER"],
        allow_in_billing=False,
        status="Active",
        is_active=True,
    )

    control_db = MagicMock()
    control_db.execute = AsyncMock(return_value=_FakeResult([cashier, auditor, expired_sales]))

    company_db = MagicMock()
    company_db.execute = AsyncMock(
        side_effect=[
            _FakeResult([hidden_prof]),
            _FakeResult([floor_enabled, floor_hidden]),
        ]
    )

    tenant = SimpleNamespace(company_id="COMP-001", branch_id="BR-MAIN-001")
    admin_user = SimpleNamespace(id="admin", role=UserRole.MANAGER)

    billing_resp = await list_staff_f2_lookup(
        q=None,
        for_billing=True,
        limit=200,
        offset=0,
        tenant=tenant,
        control_db=control_db,
        company_db=company_db,
        current_user=admin_user,
    )
    names = [item["name"] for item in billing_resp["items"]]
    assert names == ["Ravi Cashier", "Arjun Verma"]
    assert billing_resp["items"][1]["code"] == "S01"
    assert billing_resp["items"][1]["isSystemUser"] is False


@pytest.mark.asyncio
async def test_personnel_catalogue_list_and_create():
    tenant = SimpleNamespace(company_id="COMP-001", branch_id="BR-MAIN-001")
    mgr = SimpleNamespace(id="usr-mgr", role=UserRole.MANAGER)
    p1 = SimpleNamespace(
        id="cp-1",
        code="S01",
        person_name="Arjun Verma",
        user_id=None,
        mobile="9876543210",
        roles=["SALESPERSON"],
        allow_in_billing=True,
        status="Active",
        is_active=True,
        created_at=datetime(2026, 12, 25, tzinfo=timezone.utc),
    )

    db = MagicMock()
    db.execute = AsyncMock(return_value=_FakeResult([p1]))
    listed = await list_personnel(role="SALESPERSON", active_only=True, tenant=tenant, db=db, current_user=mgr)
    assert len(listed) == 1
    assert listed[0].code == "S01"
    assert listed[0].allow_in_billing is True

    # Verify duplicate code returns 409
    db.execute = AsyncMock(return_value=_FakeResult(["cp-1"]))
    with pytest.raises(HTTPException) as exc:
        await create_personnel(
            PersonnelCreate(person_name="Duplicate Guy", code="s01"),
            tenant=tenant,
            db=db,
            current_user=mgr,
        )
    assert exc.value.status_code == 409

    # Verify update toggles allow_in_billing and status
    db.execute = AsyncMock(return_value=_FakeResult([p1]))
    db.commit = AsyncMock()
    db.refresh = AsyncMock()
    updated = await update_personnel(
        "cp-1",
        PersonnelUpdate(allow_in_billing=False, is_active=False),
        tenant=tenant,
        db=db,
        current_user=mgr,
    )
    assert updated.allow_in_billing is False
    assert updated.is_active is False
    assert updated.status == "Inactive"
