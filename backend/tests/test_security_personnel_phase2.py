"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.1.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — Security Lockout, Placement Participant & Deactivation Tests
"""

from datetime import date, datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch
import pytest
from fastapi import HTTPException

from app.api.v1.staff import (
    PersonnelUpdate,
    StaffPlacementCreate,
    create_personnel_placement,
    update_personnel,
)
from app.models.auth import UserRole
from app.schemas.auth import LoginRequest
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


@pytest.mark.asyncio
async def test_auth_login_increments_and_locks_after_5_failures():
    user = SimpleNamespace(
        id="usr-lock",
        username="cashier.test",
        email="cashier@store.com",
        hashed_password="hash",
        is_active=True,
        is_deleted=False,
        company_id="COMP-001",
        branch_id="BR-MAIN-001",
        role=UserRole.CASHIER,
        account_expires_at=None,
        failed_login_attempts=4,
        locked_until=None,
    )
    fake_db = MagicMock()
    fake_db.execute = AsyncMock(return_value=_FakeResult([user]))
    fake_db.commit = AsyncMock()
    svc = AuthService(fake_db)

    with patch("app.services.auth.verify_password", return_value=False):
        with pytest.raises(HTTPException) as exc:
            await svc.login(LoginRequest(username="cashier.test", password="WrongPassword"))

    assert exc.value.status_code == 403
    assert "locked" in str(exc.value.detail).lower()
    assert user.failed_login_attempts == 5
    assert user.locked_until is not None


@pytest.mark.asyncio
async def test_auth_login_blocks_currently_locked_user():
    user = SimpleNamespace(
        id="usr-locked",
        username="locked.user",
        email="locked@store.com",
        hashed_password="hash",
        is_active=True,
        is_deleted=False,
        company_id="COMP-001",
        branch_id="BR-MAIN-001",
        role=UserRole.CASHIER,
        account_expires_at=None,
        failed_login_attempts=5,
        locked_until=datetime.now(timezone.utc) + timedelta(minutes=20),
    )
    fake_db = MagicMock()
    fake_db.execute = AsyncMock(return_value=_FakeResult([user]))
    svc = AuthService(fake_db)

    with patch("app.services.auth.verify_password", return_value=True):
        with pytest.raises(HTTPException) as exc:
            await svc.login(LoginRequest(username="locked.user", password="ValidPassword@1"))

    assert exc.value.status_code == 403
    assert "locked" in str(exc.value.detail).lower()


@pytest.mark.asyncio
async def test_personnel_deactivation_reason_and_branch_placement():
    tenant = SimpleNamespace(company_id="COMP-001", branch_id="BR-MAIN-001")
    mgr = SimpleNamespace(id="usr-mgr", role=UserRole.MANAGER)
    p = SimpleNamespace(
        id="cp-floor-1",
        code="S01",
        person_name="Arjun Verma",
        user_id=None,
        mobile="9876543210",
        roles=["SALESPERSON"],
        allow_in_billing=True,
        status="Active",
        is_active=True,
        deactivation_reason=None,
        deactivated_at=None,
        created_at=datetime(2026, 12, 25, tzinfo=timezone.utc),
    )
    db = MagicMock()
    db.execute = AsyncMock(return_value=_FakeResult([p]))
    db.commit = AsyncMock()
    db.refresh = AsyncMock()

    deact = await update_personnel(
        "cp-floor-1",
        PersonnelUpdate(is_active=False, deactivation_reason="Festive contract completed"),
        tenant=tenant,
        db=db,
        current_user=mgr,
    )
    assert deact.is_active is False
    assert deact.deactivation_reason == "Festive contract completed"
    assert deact.deactivated_at is not None

    # Create branch placement for login-less floor salesperson
    branch = SimpleNamespace(id="BR-02", company_id="COMP-001", is_deleted=False, is_active=True)
    db.execute = AsyncMock(
        side_effect=[
            _FakeResult([p]),       # participant lookup
            _FakeResult([branch]),  # branch lookup
            _FakeResult([]),        # duplicate placement check
        ]
    )
    db.add = MagicMock()
    db.commit = AsyncMock()
    db.refresh = AsyncMock()

    placed = await create_personnel_placement(
        "cp-floor-1",
        StaffPlacementCreate(
            placement_type="INTERNAL_BRANCH",
            internal_branch_id="BR-02",
            role_at_location="SALESPERSON",
            effective_from=date(2026, 12, 25),
        ),
        tenant=tenant,
        db=db,
        current_user=mgr,
    )
    assert placed["participant_id"] == "cp-floor-1"
    assert placed["staff_user_id"] is None
    assert placed["internal_branch_id"] == "BR-02"
