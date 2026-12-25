"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Security Verification Suite — T2 Supervisor PIN & Override Token Controls
"""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import jwt
import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient

from app.api.deps import TenantContext, get_company_db, get_current_user, get_db, get_tenant_context
from app.core.config import settings
from app.core.security import decode_token, hash_password
from app.main import app
from app.models.auth import UserRole
from app.services.supervisor_override import (
    PIN_RATE_LIMIT_MAX_ATTEMPTS,
    SUPERVISOR_OVERRIDE_TTL_SECONDS,
    create_supervisor_override_token,
    reset_supervisor_pin_security_state,
    verify_supervisor_override_token,
)


def _mock_user_db(user_obj):
    res = MagicMock()
    res.scalars.return_value.first.return_value = user_obj
    res.scalar_one_or_none.return_value = None
    db = AsyncMock()
    db.execute.return_value = res
    return db


@pytest.fixture(autouse=True)
def _clean_security_state():
    reset_supervisor_pin_security_state()
    app.dependency_overrides.clear()
    yield
    app.dependency_overrides.clear()
    reset_supervisor_pin_security_state()


@pytest.mark.asyncio
async def test_supervisor_pin_requires_authentication():
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        res = await client.post(
            "/api/v1/auth/verify-supervisor-pin",
            json={"username": "manager", "pin": "1234", "action_type": "PRICE_OVERRIDE"},
        )
    assert res.status_code == 401


@pytest.mark.asyncio
async def test_supervisor_pin_rejects_1234_and_9999_fallback():
    mgr = SimpleNamespace(
        id="usr-mgr-1",
        username="manager",
        employee_id="M01",
        employee_code="M01",
        full_name="Store Manager",
        display_name="Store Manager",
        role=UserRole.MANAGER,
        company_id="COMP-001",
        is_active=True,
        is_deleted=False,
        account_expires_at=None,
        locked_until=None,
        failed_login_attempts=0,
        hashed_password=hash_password("739152"),
    )
    cashier = SimpleNamespace(id="usr-cashier-1", username="cashier", role=UserRole.CASHIER, company_id="COMP-001")
    app.dependency_overrides[get_db] = lambda: _mock_user_db(mgr)
    app.dependency_overrides[get_current_user] = lambda: cashier
    app.dependency_overrides[get_tenant_context] = lambda: TenantContext(
        company_id="COMP-001", branch_id="BR-001", user_id="usr-cashier-1"
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for fallback_pin in ("1234", "9999"):
            res = await client.post(
                "/api/v1/auth/verify-supervisor-pin",
                json={"username": "manager", "pin": fallback_pin, "action_type": "PRICE_OVERRIDE"},
            )
            assert res.status_code == 200
            body = res.json()
            assert body["verified"] is False
            assert body["auth_token"] is None


@pytest.mark.asyncio
async def test_supervisor_pin_lockout_after_five_failures():
    mgr = SimpleNamespace(
        id="usr-mgr-1",
        username="manager",
        employee_id="M01",
        employee_code="M01",
        full_name="Store Manager",
        display_name="Store Manager",
        role=UserRole.MANAGER,
        company_id="COMP-001",
        is_active=True,
        is_deleted=False,
        account_expires_at=None,
        locked_until=None,
        failed_login_attempts=0,
        hashed_password=hash_password("739152"),
    )
    cashier = SimpleNamespace(id="usr-cashier-1", username="cashier", role=UserRole.CASHIER, company_id="COMP-001")
    app.dependency_overrides[get_db] = lambda: _mock_user_db(mgr)
    app.dependency_overrides[get_current_user] = lambda: cashier
    app.dependency_overrides[get_tenant_context] = lambda: TenantContext(
        company_id="COMP-001", branch_id="BR-001", user_id="usr-cashier-1"
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for _ in range(4):
            res = await client.post(
                "/api/v1/auth/verify-supervisor-pin",
                json={"username": "manager", "pin": "0000", "action_type": "PRICE_OVERRIDE"},
            )
            assert res.status_code == 200
            assert res.json()["verified"] is False

        # 5th failure triggers lockout (429 + Retry-After)
        locked = await client.post(
            "/api/v1/auth/verify-supervisor-pin",
            json={"username": "manager", "pin": "0000", "action_type": "PRICE_OVERRIDE"},
        )
        assert locked.status_code == 429
        assert "Retry-After" in locked.headers

        # Even valid PIN stays blocked while locked
        blocked_valid = await client.post(
            "/api/v1/auth/verify-supervisor-pin",
            json={"username": "manager", "pin": "739152", "action_type": "PRICE_OVERRIDE"},
        )
        assert blocked_valid.status_code == 429


@pytest.mark.asyncio
async def test_supervisor_pin_rate_limit():
    mgr = SimpleNamespace(
        id="usr-mgr-1",
        username="manager",
        employee_id="M01",
        employee_code="M01",
        full_name="Store Manager",
        display_name="Store Manager",
        role=UserRole.MANAGER,
        company_id="COMP-001",
        is_active=True,
        is_deleted=False,
        account_expires_at=None,
        locked_until=None,
        failed_login_attempts=0,
        hashed_password=hash_password("739152"),
    )
    cashier = SimpleNamespace(id="usr-cashier-1", username="cashier", role=UserRole.CASHIER, company_id="COMP-001")
    app.dependency_overrides[get_db] = lambda: _mock_user_db(mgr)
    app.dependency_overrides[get_current_user] = lambda: cashier
    app.dependency_overrides[get_tenant_context] = lambda: TenantContext(
        company_id="COMP-001", branch_id="BR-001", user_id="usr-cashier-1"
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        for _ in range(PIN_RATE_LIMIT_MAX_ATTEMPTS):
            res = await client.post(
                "/api/v1/auth/verify-supervisor-pin",
                json={"username": "manager", "pin": "739152", "action_type": "PRICE_OVERRIDE"},
            )
            assert res.status_code == 200
            assert res.json()["verified"] is True

        rate_limited = await client.post(
            "/api/v1/auth/verify-supervisor-pin",
            json={"username": "manager", "pin": "739152", "action_type": "PRICE_OVERRIDE"},
        )
        assert rate_limited.status_code == 429
        assert "Retry-After" in rate_limited.headers


@pytest.mark.asyncio
async def test_override_token_binding_expiry_and_single_use():
    token, _jti, _exp = create_supervisor_override_token(
        company_id="COMP-001",
        user_id="usr-cashier-1",
        supervisor_user_id="usr-mgr-1",
        supervisor_id="M01",
        supervisor_role="MANAGER",
        action_type="PRICE_OVERRIDE",
        ttl_seconds=SUPERVISOR_OVERRIDE_TTL_SECONDS,
    )
    decoded = decode_token(token)
    assert decoded["type"] == "supervisor_override"
    assert decoded["company_id"] == "COMP-001"
    assert decoded["user_id"] == "usr-cashier-1"
    assert decoded["action_type"] == "PRICE_OVERRIDE"

    # Cross-company fails
    with pytest.raises(HTTPException) as exc_comp:
        await verify_supervisor_override_token(
            token=token,
            expected_company_id="COMP-999",
            expected_user_id="usr-cashier-1",
            expected_actions={"PRICE_OVERRIDE"},
            consume=False,
        )
    assert exc_comp.value.status_code == 403

    # Wrong user fails
    with pytest.raises(HTTPException) as exc_usr:
        await verify_supervisor_override_token(
            token=token,
            expected_company_id="COMP-001",
            expected_user_id="usr-cashier-2",
            expected_actions={"PRICE_OVERRIDE"},
            consume=False,
        )
    assert exc_usr.value.status_code == 403

    # Wrong action fails
    with pytest.raises(HTTPException) as exc_act:
        await verify_supervisor_override_token(
            token=token,
            expected_company_id="COMP-001",
            expected_user_id="usr-cashier-1",
            expected_actions={"CREDIT_OVERRIDE"},
            consume=False,
        )
    assert exc_act.value.status_code == 403

    # Valid non-consuming preview check keeps token reusable once
    await verify_supervisor_override_token(
        token=token,
        expected_company_id="COMP-001",
        expected_user_id="usr-cashier-1",
        expected_actions={"PRICE_OVERRIDE"},
        consume=False,
    )

    # First consumption succeeds
    await verify_supervisor_override_token(
        token=token,
        expected_company_id="COMP-001",
        expected_user_id="usr-cashier-1",
        expected_actions={"PRICE_OVERRIDE"},
        consume=True,
    )

    # Replay fails (403)
    with pytest.raises(HTTPException) as exc_replay:
        await verify_supervisor_override_token(
            token=token,
            expected_company_id="COMP-001",
            expected_user_id="usr-cashier-1",
            expected_actions={"PRICE_OVERRIDE"},
            consume=True,
        )
    assert exc_replay.value.status_code == 403

    # Expired token fails (403)
    expired_payload = {
        "type": "supervisor_override",
        "jti": "expired-jti",
        "company_id": "COMP-001",
        "user_id": "usr-cashier-1",
        "supervisor_user_id": "usr-mgr-1",
        "supervisor_id": "M01",
        "action_type": "PRICE_OVERRIDE",
        "exp": datetime.now(timezone.utc) - timedelta(seconds=10),
    }
    expired_tok = jwt.encode(expired_payload, settings.JWT_SECRET_KEY, algorithm=settings.JWT_ALGORITHM)
    with pytest.raises(HTTPException) as exc_exp:
        await verify_supervisor_override_token(
            token=expired_tok,
            expected_company_id="COMP-001",
            expected_user_id="usr-cashier-1",
            expected_actions={"PRICE_OVERRIDE"},
        )
    assert exc_exp.value.status_code == 403


@pytest.mark.asyncio
async def test_billing_preview_and_checkout_reject_unverified_override_token():
    cashier = SimpleNamespace(id="usr-cashier-1", username="cashier", role=UserRole.CASHIER, company_id="COMP-001")
    mock_db = _mock_user_db(None)
    mock_control_db = _mock_user_db(None)
    app.dependency_overrides[get_company_db] = lambda: mock_db
    app.dependency_overrides[get_db] = lambda: mock_control_db
    app.dependency_overrides[get_current_user] = lambda: cashier
    app.dependency_overrides[get_tenant_context] = lambda: TenantContext(
        company_id="COMP-001", branch_id="BR-001", user_id="usr-cashier-1"
    )

    payload = {
        "context": {
            "company_id": "COMP-001",
            "branch_id": "BR-001",
            "idempotency_key": "idem-forged-override-001",
            "supervisor_override_code": "token-sup-forged-1234",
        },
        "items": [{"code": "SKU-1", "quantity": "1", "unit_price": "100.00"}],
        "tenders": [],
    }
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        prev_res = await client.post("/api/v1/billing/preview", json=payload)
        assert prev_res.status_code == 403

        chk_res = await client.post("/api/v1/billing/checkout", json=payload)
        assert chk_res.status_code == 403
