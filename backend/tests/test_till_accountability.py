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
Classification: Track 1B Regression Suite — Strict Till Accountability Controls
"""

import uuid
from datetime import datetime, timezone
from decimal import Decimal

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.future import select

from app.api.deps import TenantContext, get_company_db, get_current_user, get_tenant_context
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole
from app.models.inventory import Warehouse
from app.models.pos import CashRegister, Shift, ShiftCashTransaction, TillDrawerEvent
from app.models.sales import SalesInvoice
from app.models.tenant import Branch, Company


@pytest_asyncio.fixture
async def db_session():
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        yield session


async def _seed_till_env(db_session, *, max_cash_limit: Decimal = Decimal("1000.00"), alert_threshold_pct: int = 80):
    sfx = uuid.uuid4().hex[:6]
    comp = Company(
        id=f"comp-till-{sfx}",
        name=f"Till Co {sfx}",
        gst_number="27ABCDE1234F1Z5",
        is_active=True,
    )
    br = Branch(
        id=f"br-till-{sfx}",
        company_id=comp.id,
        name=f"Till Br {sfx}",
        code=f"BR-{sfx}",
        is_active=True,
    )
    db_session.add_all([comp, br])
    await db_session.flush()

    wh = Warehouse(
        id=f"wh-till-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        code=f"WH-{sfx}",
        name="Till WH",
        is_active=True,
        address="Test Addr",
        city="Mumbai",
        state="Maharashtra",
        pincode="400001",
    )
    user = User(
        id=f"usr-till-{sfx}",
        username=f"cashier_{sfx}",
        email=f"cashier_{sfx}@test.local",
        hashed_password="x",
        role=UserRole.CASHIER,
        company_id=comp.id,
        branch_id=br.id,
        is_active=True,
        is_deleted=False,
    )
    reg1 = CashRegister(
        id=f"reg-till-1-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        name="Counter 1",
        code=f"TILL1-{sfx}",
        max_cash_limit=max_cash_limit,
        alert_threshold_pct=alert_threshold_pct,
        is_center_cash=False,
        is_locked=False,
        is_active=True,
        is_deleted=False,
    )
    reg2 = CashRegister(
        id=f"reg-till-2-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        name="Counter 2",
        code=f"TILL2-{sfx}",
        max_cash_limit=Decimal("5000.00"),
        alert_threshold_pct=85,
        is_center_cash=False,
        is_locked=False,
        is_active=True,
        is_deleted=False,
    )
    safe_reg = CashRegister(
        id=f"reg-safe-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        name="Center Cash Safe",
        code=f"SAFE-{sfx}",
        is_center_cash=True,
        is_locked=False,
        is_active=True,
        is_deleted=False,
    )
    shift1 = Shift(
        id=f"shf-1-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        register_id=reg1.id,
        cashier_id=user.id,
        status="OPEN",
        opened_at=datetime.now(timezone.utc),
        opening_balance=Decimal("500.00"),
        is_active=True,
        is_deleted=False,
    )
    shift2 = Shift(
        id=f"shf-2-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        register_id=reg2.id,
        cashier_id=user.id,
        status="OPEN",
        opened_at=datetime.now(timezone.utc),
        opening_balance=Decimal("200.00"),
        is_active=True,
        is_deleted=False,
    )
    db_session.add_all([wh, user, reg1, reg2, safe_reg])
    await db_session.flush()
    db_session.add_all([shift1, shift2])
    await db_session.commit()
    return comp, br, user, reg1, reg2, safe_reg, shift1, shift2


def _bind_auth(db_session, comp, br, user):
    async def _db():
        yield db_session

    async def _user():
        return user

    async def _tenant():
        return TenantContext(
            company_id=comp.id,
            branch_id=br.id,
            role=user.role,
            user_id=user.id,
        )

    app.dependency_overrides[get_company_db] = _db
    app.dependency_overrides[get_current_user] = _user
    app.dependency_overrides[get_tenant_context] = _tenant


@pytest.mark.asyncio
async def test_open_drawer_requires_nonempty_reason_and_persists_audit(db_session):
    comp, br, user, reg1, _reg2, _safe, shift1, _shift2 = await _seed_till_env(db_session)
    _bind_auth(db_session, comp, br, user)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # Blank reason_text must fail 422
            bad_resp = await client.post(
                "/api/v1/pos/tills/open-drawer",
                json={
                    "register_id": reg1.id,
                    "shift_id": shift1.id,
                    "reason_code": "CHANGE_MAKING",
                    "reason_text": "   ",
                },
            )
            assert bad_resp.status_code == 422

            # Valid open-drawer logs immutable till_drawer_events row
            ok_resp = await client.post(
                "/api/v1/pos/tills/open-drawer",
                json={
                    "register_id": reg1.id,
                    "shift_id": shift1.id,
                    "reason_code": "CHANGE_MAKING",
                    "reason_text": "Swapping 500 note for loose coins",
                },
            )
            assert ok_resp.status_code == 201, ok_resp.text
            data = ok_resp.json()
            assert data["escpos_pulse_hex"] == "1b700019fa"
            assert data["reason_code"] == "CHANGE_MAKING"

            row = (
                await db_session.execute(
                    select(TillDrawerEvent).where(TillDrawerEvent.id == data["event_id"])
                )
            ).scalar_one()
            assert row.shift_id == shift1.id
            assert row.user_id == user.id
            assert row.hardware_command_sent is True
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_cash_lift_denomination_math_and_inter_till_transfer(db_session):
    comp, br, user, reg1, reg2, _safe, shift1, shift2 = await _seed_till_env(
        db_session, max_cash_limit=Decimal("1000.00"), alert_threshold_pct=80
    )
    _bind_auth(db_session, comp, br, user)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # 1. Denomination mismatch rejected with 422
            bad = await client.post(
                f"/api/v1/pos/tills/shifts/{shift1.id}/cash-lift",
                json={
                    "amount": 500.00,
                    "destination_type": "CENTER_CASH",
                    "reason": "Midday safe drop",
                    "idempotency_key": f"lift-bad-{uuid.uuid4().hex[:8]}",
                    "denominations": [{"face_value": 100, "count": 4}],
                },
            )
            assert bad.status_code == 422

            # 2. Valid Inter-Till transfer of 300 from Counter 1 (500) to Counter 2 (200)
            idem = f"lift-ok-{uuid.uuid4().hex[:8]}"
            ok = await client.post(
                f"/api/v1/pos/tills/shifts/{shift1.id}/cash-lift",
                json={
                    "amount": 300.00,
                    "destination_type": "INTER_TILL",
                    "to_register_id": reg2.id,
                    "reason": "Change float transfer to Counter 2",
                    "idempotency_key": idem,
                    "denominations": [
                        {"face_value": 100, "count": 2},
                        {"face_value": 50, "count": 2},
                    ],
                },
            )
            assert ok.status_code == 201, ok.text
            res_json = ok.json()
            assert res_json["destination_shift_id"] == shift2.id
            assert res_json["source_transaction"]["event_subtype"] == "TILL_TRANSFER"
            assert res_json["destination_transaction"]["transaction_type"] == "CASH_IN"

            await db_session.refresh(shift1)
            await db_session.refresh(shift2)
            assert Decimal(str(shift1.cash_drops_total)) == Decimal("300.00")
            assert Decimal(str(shift2.cash_in_total)) == Decimal("300.00")

            # Verify stored denomination matrix on source tx
            src_tx = (
                await db_session.execute(
                    select(ShiftCashTransaction).where(
                        ShiftCashTransaction.id == res_json["source_transaction"]["id"]
                    )
                )
            ).scalar_one()
            assert src_tx.from_register_id == reg1.id
            assert src_tx.to_register_id == reg2.id
            assert len(src_tx.denomination_breakdown_json) == 2

            # 3. Receipt reprint endpoint returns formatted slip for the transfer
            rcpt = await client.get(f"/api/v1/pos/tills/till-events/{src_tx.id}/receipt")
            assert rcpt.status_code == 200, rcpt.text
            assert rcpt.json()["receipt_type"] == "TILL_TRANSFER"
            assert any("300.00" in line for line in rcpt.json()["thermal_lines"])
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_cash_limit_status_thresholds_ok_warning_exceeded(db_session):
    comp, br, user, _reg1, _reg2, safe_reg, shift1, _shift2 = await _seed_till_env(
        db_session, max_cash_limit=Decimal("1000.00"), alert_threshold_pct=80
    )
    _bind_auth(db_session, comp, br, user)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # Opening 500 / 1000 = 50% -> OK
            r_ok = await client.get(f"/api/v1/pos/tills/shifts/{shift1.id}/cash-limit-status")
            assert r_ok.status_code == 200
            assert r_ok.json()["status"] == "OK"
            assert r_ok.json()["utilization_pct"] == 50.0

            # Add 350 CASH invoice -> 850 / 1000 = 85% >= 80% -> WARNING
            inv1 = SalesInvoice(
                id=f"inv-lim1-{uuid.uuid4().hex[:6]}",
                invoice_no=f"INV-LIM1-{uuid.uuid4().hex[:6]}",
                company_id=comp.id,
                branch_id=br.id,
                shift_id=shift1.id,
                payment_mode="CASH",
                status="Completed",
                grand_total=Decimal("350.00"),
                net_amount=Decimal("350.00"),
                paid_amount=Decimal("350.00"),
                balance_amount=Decimal("0.00"),
                tax_total=Decimal("0.00"),
                discount_amount=Decimal("0.00"),
                is_active=True,
                is_deleted=False,
            )
            db_session.add(inv1)
            await db_session.commit()

            r_warn = await client.get(f"/api/v1/pos/tills/shifts/{shift1.id}/cash-limit-status")
            assert r_warn.status_code == 200
            assert r_warn.json()["status"] == "WARNING"
            assert r_warn.json()["utilization_pct"] == 85.0

            # Add another 200 CASH invoice -> 1050 / 1000 = 105% -> EXCEEDED
            inv2 = SalesInvoice(
                id=f"inv-lim2-{uuid.uuid4().hex[:6]}",
                invoice_no=f"INV-LIM2-{uuid.uuid4().hex[:6]}",
                company_id=comp.id,
                branch_id=br.id,
                shift_id=shift1.id,
                payment_mode="CASH",
                status="Completed",
                grand_total=Decimal("200.00"),
                net_amount=Decimal("200.00"),
                paid_amount=Decimal("200.00"),
                balance_amount=Decimal("0.00"),
                tax_total=Decimal("0.00"),
                discount_amount=Decimal("0.00"),
                is_active=True,
                is_deleted=False,
            )
            db_session.add(inv2)
            await db_session.commit()

            r_exc = await client.get(f"/api/v1/pos/tills/shifts/{shift1.id}/cash-limit-status")
            assert r_exc.status_code == 200
            assert r_exc.json()["status"] == "EXCEEDED"
            assert r_exc.json()["utilization_pct"] == 105.0

            # Perform Safe Cash Lift of 500 -> remaining 550 / 1000 = 55% -> back to OK
            lift_resp = await client.post(
                f"/api/v1/pos/tills/shifts/{shift1.id}/cash-lift",
                json={
                    "amount": 500.00,
                    "destination_type": "CENTER_CASH",
                    "to_register_id": safe_reg.id,
                    "reason": "Ceiling exceeded safe drop",
                    "idempotency_key": f"lift-safe-{uuid.uuid4().hex[:8]}",
                    "denominations": [{"face_value": 500, "count": 1}],
                },
            )
            assert lift_resp.status_code == 201, lift_resp.text
            assert lift_resp.json()["cash_limit_status"]["status"] == "OK"
            assert lift_resp.json()["cash_limit_status"]["utilization_pct"] == 55.0
    finally:
        app.dependency_overrides.clear()
