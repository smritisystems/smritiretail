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
from sqlalchemy.exc import IntegrityError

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


def _build_return_service_harness(
    *,
    invoice_date,
    unit_price="100.00",
    invoice_qty="2.00",
    window_days=30,
    blind_allowed=False,
    supervisor_threshold=5000.0,
    shared_blacklist=None,
):
    from contextlib import asynccontextmanager
    from decimal import Decimal
    from unittest.mock import patch
    from sqlalchemy.ext.asyncio import AsyncSession as SAAsyncSession
    from app.schemas.sales import SalesReturnCreate, SalesReturnItemCreate
    from app.services.sales import SalesService

    orig_item = SimpleNamespace(
        id=101,
        product_id="prod-1",
        item_id="itm-1",
        variant_id="var-1",
        price=Decimal(unit_price),
        gst_rate=Decimal("0.00"),
        tax_amount=Decimal("0.00"),
        quantity=Decimal(invoice_qty),
    )
    orig_inv = SimpleNamespace(
        id="inv-ret-1",
        invoice_no="INV-RET-1",
        customer_id="cust-1",
        date=invoice_date,
        grand_total=Decimal(unit_price) * Decimal(invoice_qty),
        items=[orig_item],
    )
    prod = SimpleNamespace(id="prod-1", code="SKU-1", name="Test Shoe")

    call_idx = {"n": 0}

    class FakeResult:
        def __init__(self, first_val=None, all_rows=None):
            self._first = first_val
            self._rows = all_rows or []

        def scalars(self):
            v = self._first
            return SimpleNamespace(first=lambda: v)

        def all(self):
            return self._rows

    added_sr = {"val": None}

    async def fake_execute(_stmt):
        call_idx["n"] += 1
        idx = call_idx["n"]
        if idx == 1:
            return FakeResult(first_val=orig_inv)
        if idx == 2:
            return FakeResult(first_val=orig_inv)
        if idx == 3:
            return FakeResult(first_val=None)
        if idx == 4:
            return FakeResult(all_rows=[])
        if idx == 5:
            return FakeResult(first_val=prod)
        return FakeResult(first_val=added_sr["val"])

    def fake_add(obj):
        if hasattr(obj, "return_no"):
            added_sr["val"] = obj

    fake_db = MagicMock()
    fake_db.execute = AsyncMock(side_effect=fake_execute)
    fake_db.add = MagicMock(side_effect=fake_add)
    fake_db.flush = AsyncMock()

    blacklist_set = shared_blacklist if shared_blacklist is not None else set()

    class FakeControlSession(SAAsyncSession):
        def __init__(self):
            pass

        async def execute(self, stmt, *args, **kwargs):
            compiled = str(stmt)
            params = stmt.compile().params if hasattr(stmt, "compile") else {}
            jti_key = next((v for k, v in params.items() if isinstance(v, str) and v.startswith("supovr:")), None)
            if jti_key is None:
                return SimpleNamespace(scalar_one_or_none=lambda: None)
            if "INSERT" in compiled.upper():
                if jti_key in blacklist_set:
                    return SimpleNamespace(scalar_one_or_none=lambda: None)
                blacklist_set.add(jti_key)
                return SimpleNamespace(scalar_one_or_none=lambda: "row-1")
            hit = "row-1" if jti_key in blacklist_set else None
            return SimpleNamespace(scalar_one_or_none=lambda: hit)

        def add(self, obj):
            if getattr(obj, "token_jti", None):
                if obj.token_jti in blacklist_set:
                    raise IntegrityError("dup", None, None)
                blacklist_set.add(obj.token_jti)

        async def flush(self):
            return None

        async def commit(self):
            return None

        @asynccontextmanager
        async def begin_nested(self):
            yield

    fake_ctrl_db = FakeControlSession()

    policy_res = SimpleNamespace(
        policy_id="pol-ret-1",
        policy_version=1,
        resolution_scope="GLOBAL",
        resolution_source="DB",
        resolved_at="2026-12-25T00:00:00Z",
        values={
            "return_window_days": window_days,
            "is_blind_return_allowed": blind_allowed,
            "refund_modes": ["CREDIT_NOTE", "CASH"],
            "return_reasons": ["DEFECTIVE"],
            "credit_note_policy": {"required": False, "auto_generate": False},
            "authorization_policy": {"supervisor_threshold": supervisor_threshold},
        },
    )

    tenant = TenantContext(company_id="COMP-001", branch_id="BR-001", user_id="usr-cashier-1")
    svc = SalesService(fake_db, tenant, control_db=fake_ctrl_db)
    svc.sales_return_policy_resolver = SimpleNamespace(resolve=AsyncMock(return_value=policy_res))

    @asynccontextmanager
    async def fake_guard(**kwargs):
        yield SimpleNamespace(is_replayed=False, record=None, complete=lambda **kw: None)

    def make_sr(
        *,
        ret_date,
        qty="1.00",
        price="100.00",
        blind=False,
        token=None,
        suffix="1",
    ):
        total = Decimal(qty) * Decimal(price)
        return SalesReturnCreate(
            id=f"ret-{suffix}",
            return_no=f"RET-{suffix}",
            original_invoice_id="inv-ret-1",
            date=ret_date,
            reason="DEFECTIVE",
            refund_mode="CREDIT_NOTE",
            is_blind_return=blind,
            supervisor_auth_token=token,
            status="Draft",
            tax_total=Decimal("0.00"),
            grand_total=total,
            items=[
                SalesReturnItemCreate(
                    product_id="prod-1",
                    code="SKU-1",
                    name="Test Shoe",
                    quantity=Decimal(qty),
                    price=Decimal(price),
                    gst_rate=Decimal("0.00"),
                    tax_amount=Decimal("0.00"),
                    total_amount=total,
                    sales_invoice_item_id=101,
                )
            ],
        )

    return svc, make_sr, fake_guard, fake_ctrl_db, patch


@pytest.mark.asyncio
async def test_returns_reject_missing_forged_expired_wrong_company_wrong_action_and_reused_tokens():
    from datetime import date as dt_date

    today = dt_date(2026, 12, 25)
    old_inv_date = today - timedelta(days=45)

    # 1. Expired return window rejects missing token (422) and forged "x" (403)
    svc, make_sr, _fg, _cdb, _ = _build_return_service_harness(invoice_date=old_inv_date)
    with pytest.raises(HTTPException) as exc_exp_missing:
        await svc.create_sales_return(make_sr(ret_date=today, token=None, suffix="exp-miss"))
    assert exc_exp_missing.value.status_code == 422

    svc, make_sr, _fg, _cdb, _ = _build_return_service_harness(invoice_date=old_inv_date)
    with pytest.raises(HTTPException) as exc_exp_x:
        await svc.create_sales_return(make_sr(ret_date=today, token="x", suffix="exp-x"))
    assert exc_exp_x.value.status_code == 403

    # 2. Blind return rejects forged "x" (403) and missing token (422)
    svc, make_sr, _fg, _cdb, _ = _build_return_service_harness(invoice_date=today, blind_allowed=False)
    with pytest.raises(HTTPException) as exc_blind_missing:
        await svc.create_sales_return(make_sr(ret_date=today, blind=True, token=None, suffix="blind-miss"))
    assert exc_blind_missing.value.status_code == 422

    svc, make_sr, _fg, _cdb, _ = _build_return_service_harness(invoice_date=today, blind_allowed=False)
    with pytest.raises(HTTPException) as exc_blind_x:
        await svc.create_sales_return(make_sr(ret_date=today, blind=True, token="x", suffix="blind-x"))
    assert exc_blind_x.value.status_code == 403

    # 3. Expired JWT token rejected for returns (403)
    expired_tok = jwt.encode(
        {
            "type": "supervisor_override",
            "jti": "ret-exp-jti",
            "company_id": "COMP-001",
            "user_id": "usr-cashier-1",
            "supervisor_user_id": "usr-mgr-1",
            "supervisor_id": "M01",
            "action_type": "EXPIRED_RETURN_WINDOW",
            "exp": datetime.now(timezone.utc) - timedelta(seconds=5),
        },
        settings.JWT_SECRET_KEY,
        algorithm=settings.JWT_ALGORITHM,
    )
    svc, make_sr, _fg, _cdb, _ = _build_return_service_harness(invoice_date=old_inv_date)
    with pytest.raises(HTTPException) as exc_expired_jwt:
        await svc.create_sales_return(make_sr(ret_date=today, token=expired_tok, suffix="exp-jwt"))
    assert exc_expired_jwt.value.status_code == 403

    # 4. Wrong company rejected for returns (403)
    wrong_co_tok, _, _ = create_supervisor_override_token(
        company_id="COMP-OTHER",
        user_id="usr-cashier-1",
        supervisor_user_id="usr-mgr-1",
        supervisor_id="M01",
        action_type="BLIND_RETURN",
        reference_id="inv-ret-1",
    )
    svc, make_sr, _fg, _cdb, _ = _build_return_service_harness(invoice_date=today, blind_allowed=False)
    with pytest.raises(HTTPException) as exc_wrong_co:
        await svc.create_sales_return(make_sr(ret_date=today, blind=True, token=wrong_co_tok, suffix="wrong-co"))
    assert exc_wrong_co.value.status_code == 403

    # 5. Wrong action (e.g. PRICE_OVERRIDE) rejected for returns (403)
    wrong_act_tok, _, _ = create_supervisor_override_token(
        company_id="COMP-001",
        user_id="usr-cashier-1",
        supervisor_user_id="usr-mgr-1",
        supervisor_id="M01",
        action_type="PRICE_OVERRIDE",
        reference_id="inv-ret-1",
    )
    svc, make_sr, _fg, _cdb, _ = _build_return_service_harness(invoice_date=old_inv_date)
    with pytest.raises(HTTPException) as exc_wrong_act:
        await svc.create_sales_return(make_sr(ret_date=today, token=wrong_act_tok, suffix="wrong-act"))
    assert exc_wrong_act.value.status_code == 403

    # 6. supervisor_threshold branch enforced (no longer 'pass'): > threshold requires token (422) and rejects wrong action/"x" (403)
    from app.services import transaction_integrity_engine as tie_mod
    from app.services import sales_return_refund_adapter as srra_mod
    from app.services import sales_hook as sh_mod
    from app.services import compliance_audit as ca_mod

    shared_db_blacklist = set()
    svc, make_sr, fake_guard, _cdb, patch = _build_return_service_harness(
        invoice_date=today,
        unit_price="6000.00",
        supervisor_threshold=5000.0,
        shared_blacklist=shared_db_blacklist,
    )
    with patch.object(tie_mod.TransactionIntegrityEngine, "guard", side_effect=fake_guard), \
         patch.object(srra_mod.SalesReturnRefundAdapter, "process_sales_return_refund", AsyncMock()), \
         patch.object(sh_mod, "write_loyalty_redeem", AsyncMock()), \
         patch.object(sh_mod, "write_commission_reversal", AsyncMock()), \
         patch.object(ca_mod.ComplianceAuditService, "record_audit_event", AsyncMock()):
        with pytest.raises(HTTPException) as exc_thresh_miss:
            await svc.create_sales_return(make_sr(ret_date=today, price="6000.00", token=None, suffix="thr-miss"))
        assert exc_thresh_miss.value.status_code == 422

        # Wrong action on threshold return
        svc2, make_sr2, fake_guard2, _, _ = _build_return_service_harness(
            invoice_date=today,
            unit_price="6000.00",
            supervisor_threshold=5000.0,
            shared_blacklist=shared_db_blacklist,
        )
        with pytest.raises(HTTPException) as exc_thresh_wrong_act:
            await svc2.create_sales_return(make_sr2(ret_date=today, price="6000.00", token=wrong_act_tok, suffix="thr-wrong-act"))
        assert exc_thresh_wrong_act.value.status_code == 403

        # 7. Valid HIGH_VALUE_RETURN (bound to invoice + max_amount) succeeds once, then replay in SECOND worker fails 403
        valid_ret_tok, _, _ = create_supervisor_override_token(
            company_id="COMP-001",
            user_id="usr-cashier-1",
            supervisor_user_id="usr-mgr-1",
            supervisor_id="M01",
            action_type="HIGH_VALUE_RETURN",
            reference_id="inv-ret-1",
            max_amount=Decimal("6000.00"),
        )
        svc3, make_sr3, fake_guard3, _, _ = _build_return_service_harness(
            invoice_date=today,
            unit_price="6000.00",
            supervisor_threshold=5000.0,
            shared_blacklist=shared_db_blacklist,
        )
        created = await svc3.create_sales_return(make_sr3(ret_date=today, price="6000.00", token=valid_ret_tok, suffix="thr-ok"))
        assert created.grand_total == Decimal("6000.00") if hasattr(created.grand_total, "quantize") else created.grand_total

        # Simulate Worker 2 (fresh in-memory cache, same shared DB blacklist)
        reset_supervisor_pin_security_state()
        svc4, make_sr4, fake_guard4, _, _ = _build_return_service_harness(
            invoice_date=today,
            unit_price="6000.00",
            supervisor_threshold=5000.0,
            shared_blacklist=shared_db_blacklist,
        )
        with pytest.raises(HTTPException) as exc_reuse:
            await svc4.create_sales_return(make_sr4(ret_date=today, price="6000.00", token=valid_ret_tok, suffix="thr-reuse"))
        assert exc_reuse.value.status_code == 403


@pytest.mark.asyncio
async def test_nonce_store_fails_closed_on_every_integrity_error():
    """Every IntegrityError (FK mismatch, constraint violation, duplicate race) must fail closed with 403."""
    from contextlib import asynccontextmanager
    from sqlalchemy.ext.asyncio import AsyncSession as SAAsyncSession

    for dialect_name in ("sqlite", "postgresql"):
        reset_supervisor_pin_security_state()
        token, _, _ = create_supervisor_override_token(
            company_id="COMP-001",
            user_id="usr-cashier-1",
            supervisor_user_id="usr-nonexistent-fk",
            supervisor_id="M01",
            action_type="PRICE_OVERRIDE",
        )

        class BrokenIntegritySession(SAAsyncSession):
            def __init__(self, dname: str):
                self._dname = dname

            @property
            def bind(self):
                return SimpleNamespace(dialect=SimpleNamespace(name=self._dname))

            async def execute(self, stmt, *args, **kwargs):
                sql_upper = str(stmt).upper()
                if "INSERT" in sql_upper:
                    raise IntegrityError("fk_violation", None, None)
                return SimpleNamespace(scalar_one_or_none=lambda: None)

            def add(self, obj):
                return None

            async def flush(self):
                raise IntegrityError("fk_violation", None, None)

            async def commit(self):
                return None

            @asynccontextmanager
            async def begin_nested(self):
                yield

        with pytest.raises(HTTPException) as exc_ie:
            await verify_supervisor_override_token(
                token=token,
                expected_company_id="COMP-001",
                expected_user_id="usr-cashier-1",
                expected_actions={"PRICE_OVERRIDE"},
                control_db=BrokenIntegritySession(dialect_name),
                consume=True,
            )
        assert exc_ie.value.status_code == 403


@pytest.mark.asyncio
async def test_return_token_binding_exact_action_and_backdated_date_blocked():
    """Return tokens must bind to invoice + max_amount, match exact condition action, and block backdated dates."""
    from app.services import transaction_integrity_engine as tie_mod
    from app.services import sales_return_refund_adapter as srra_mod
    from app.services import sales_hook as sh_mod
    from app.services import compliance_audit as ca_mod

    server_today = datetime.now(timezone.utc).date()
    old_inv_date = server_today - timedelta(days=45)
    backdated_ret_date = old_inv_date + timedelta(days=1)

    # 1. Backdated return date (1 day after 45-day-old invoice) must NOT bypass 30-day window
    svc, make_sr, _, _, _ = _build_return_service_harness(invoice_date=old_inv_date, window_days=30)
    with pytest.raises(HTTPException) as exc_backdate:
        await svc.create_sales_return(make_sr(ret_date=backdated_ret_date, token=None, suffix="bd-miss"))
    assert exc_backdate.value.status_code == 422

    # Return date earlier than invoice date must also be rejected
    svc_early, make_sr_early, _, _, _ = _build_return_service_harness(invoice_date=server_today, window_days=30)
    with pytest.raises(HTTPException) as exc_early:
        await svc_early.create_sales_return(
            make_sr_early(ret_date=server_today - timedelta(days=2), token=None, suffix="bd-early")
        )
    assert exc_early.value.status_code == 422

    # 2. Mismatched action (BLIND_RETURN token on expired window) rejected with 403
    blind_tok, _, _ = create_supervisor_override_token(
        company_id="COMP-001",
        user_id="usr-cashier-1",
        supervisor_user_id="usr-mgr-1",
        supervisor_id="M01",
        action_type="BLIND_RETURN",
        reference_id="inv-ret-1",
    )
    svc_mismatch, make_sr_mm, _, _, _ = _build_return_service_harness(invoice_date=old_inv_date, window_days=30)
    with pytest.raises(HTTPException) as exc_mm:
        await svc_mismatch.create_sales_return(make_sr_mm(ret_date=backdated_ret_date, token=blind_tok, suffix="act-mm"))
    assert exc_mm.value.status_code == 403

    # 3. Unbound return token (missing reference_id) rejected with 403
    unbound_tok, _, _ = create_supervisor_override_token(
        company_id="COMP-001",
        user_id="usr-cashier-1",
        supervisor_user_id="usr-mgr-1",
        supervisor_id="M01",
        action_type="EXPIRED_RETURN_WINDOW",
    )
    svc_unb, make_sr_unb, _, _, _ = _build_return_service_harness(invoice_date=old_inv_date, window_days=30)
    with pytest.raises(HTTPException) as exc_unb:
        await svc_unb.create_sales_return(make_sr_unb(ret_date=backdated_ret_date, token=unbound_tok, suffix="unb"))
    assert exc_unb.value.status_code == 403

    # 4. Wrong invoice reference_id rejected with 403
    wrong_ref_tok, _, _ = create_supervisor_override_token(
        company_id="COMP-001",
        user_id="usr-cashier-1",
        supervisor_user_id="usr-mgr-1",
        supervisor_id="M01",
        action_type="EXPIRED_RETURN_WINDOW",
        reference_id="inv-other-999",
    )
    svc_wref, make_sr_wref, _, _, _ = _build_return_service_harness(invoice_date=old_inv_date, window_days=30)
    with pytest.raises(HTTPException) as exc_wref:
        await svc_wref.create_sales_return(make_sr_wref(ret_date=backdated_ret_date, token=wrong_ref_tok, suffix="wref"))
    assert exc_wref.value.status_code == 403

    # 5. HIGH_VALUE_RETURN exceeding max_amount rejected (403)
    from unittest.mock import patch as _patch
    low_cap_tok, _, _ = create_supervisor_override_token(
        company_id="COMP-001",
        user_id="usr-cashier-1",
        supervisor_user_id="usr-mgr-1",
        supervisor_id="M01",
        action_type="HIGH_VALUE_RETURN",
        reference_id="inv-ret-1",
        max_amount=Decimal("5500.00"),
    )
    svc_cap, make_sr_cap, fake_guard, _, _ = _build_return_service_harness(
        invoice_date=server_today,
        unit_price="6000.00",
        supervisor_threshold=5000.0,
    )
    with _patch.object(tie_mod.TransactionIntegrityEngine, "guard", side_effect=fake_guard), \
         _patch.object(srra_mod.SalesReturnRefundAdapter, "process_sales_return_refund", AsyncMock()), \
         _patch.object(sh_mod, "write_loyalty_redeem", AsyncMock()), \
         _patch.object(sh_mod, "write_commission_reversal", AsyncMock()), \
         _patch.object(ca_mod.ComplianceAuditService, "record_audit_event", AsyncMock()):
        with pytest.raises(HTTPException) as exc_cap:
            await svc_cap.create_sales_return(
                make_sr_cap(ret_date=server_today, price="6000.00", token=low_cap_tok, suffix="cap-low")
            )
        assert exc_cap.value.status_code == 403

        # 6. Bound EXPIRED_RETURN_WINDOW token succeeds even on expired old invoice
        valid_exp_tok, _, _ = create_supervisor_override_token(
            company_id="COMP-001",
            user_id="usr-cashier-1",
            supervisor_user_id="usr-mgr-1",
            supervisor_id="M01",
            action_type="EXPIRED_RETURN_WINDOW",
            reference_id="inv-ret-1",
        )
        svc_ok, make_sr_ok, fake_guard_ok, _, _ = _build_return_service_harness(
            invoice_date=old_inv_date,
            window_days=30,
        )
        with _patch.object(tie_mod.TransactionIntegrityEngine, "guard", side_effect=fake_guard_ok):
            res_ok = await svc_ok.create_sales_return(
                make_sr_ok(ret_date=backdated_ret_date, token=valid_exp_tok, suffix="bd-auth-ok")
            )
            assert res_ok.return_no == "RET-bd-auth-ok"

