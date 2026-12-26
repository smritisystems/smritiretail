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
Classification: Track 1C Regression Suite — Supervised Post-Bill Change Payment Mode
"""

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.future import select

from app.api.deps import TenantContext, get_company_db, get_current_user, get_tenant_context
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.accounting import JournalVoucher
from app.models.auth import User, UserRole
from app.models.crm import Customer
from app.models.payment_ledger import InvoicePaymentAmendment, PaymentTransaction
from app.models.payment_mode import PaymentMode
from app.models.pos import CashRegister, Shift, StoreBusinessDay, StoreDayShiftAssignment
from app.models.sales import SalesInvoice
from app.models.tenant import Branch, Company
from app.services.supervisor_override import create_supervisor_override_token


@pytest_asyncio.fixture
async def db_session():
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        yield session


async def _seed_amend_env(db_session, *, initial_mode: str = "CASH", tx_status: str = "SUCCESS"):
    sfx = uuid.uuid4().hex[:6]
    comp = Company(
        id=f"comp-amd-{sfx}",
        name=f"Amend Co {sfx}",
        gst_number="27ABCDE1234F1Z5",
        is_active=True,
    )
    br = Branch(
        id=f"br-amd-{sfx}",
        company_id=comp.id,
        name=f"Amend Br {sfx}",
        code=f"BR-{sfx}",
        is_active=True,
    )
    db_session.add_all([comp, br])
    await db_session.flush()

    cashier = User(
        id=f"usr-amd-c-{sfx}",
        username=f"cashier_{sfx}",
        email=f"cashier_{sfx}@test.local",
        hashed_password="x",
        role=UserRole.CASHIER,
        company_id=comp.id,
        branch_id=br.id,
        is_active=True,
        is_deleted=False,
    )
    mgr = User(
        id=f"usr-amd-m-{sfx}",
        username=f"mgr_{sfx}",
        email=f"mgr_{sfx}@test.local",
        hashed_password="x",
        role=UserRole.MANAGER,
        company_id=comp.id,
        branch_id=br.id,
        is_active=True,
        is_deleted=False,
    )
    cust = Customer(
        id=f"cust-amd-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        name="Walk-in Customer",
        mobile=f"98{sfx}000",
        is_active=True,
        is_deleted=False,
    )
    reg = CashRegister(
        id=f"reg-amd-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        name="Counter 1",
        code=f"POS-{sfx}",
        is_locked=False,
        is_active=True,
        is_deleted=False,
    )
    shift = Shift(
        id=f"shf-amd-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        register_id=reg.id,
        cashier_id=cashier.id,
        status="OPEN",
        opened_at=datetime.now(timezone.utc),
        opening_balance=Decimal("500.00"),
        is_active=True,
        is_deleted=False,
    )
    pm_cash = PaymentMode(
        id=f"pm-cash-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        code="CASH",
        name="Cash",
        parent_tender_type="CASH",
        is_enabled=True,
    )
    pm_upi = PaymentMode(
        id=f"pm-upi-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        code="UPI",
        name="UPI QR",
        parent_tender_type="UPI",
        is_enabled=True,
    )
    pm_cn = PaymentMode(
        id=f"pm-cn-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        code="CREDIT_NOTE",
        name="Credit Note",
        parent_tender_type="CREDIT_NOTE",
        is_enabled=True,
    )
    inv = SalesInvoice(
        id=f"inv-amd-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        invoice_no=f"INV-{sfx}",
        date=date.today(),
        customer_id=cust.id,
        shift_id=shift.id,
        grand_total=Decimal("1250.00"),
        paid_amount=Decimal("1250.00"),
        balance_amount=Decimal("0.00"),
        payment_mode=initial_mode,
        status="Posted",
        rule_snapshots={},
        is_active=True,
        is_deleted=False,
    )
    orig_tx = PaymentTransaction(
        id=f"ptx-init-{sfx}",
        uuid=str(uuid.uuid4()),
        company_id=comp.id,
        branch_id=br.id,
        transaction_no=f"PTX-{sfx}",
        reference_doc_type="SALES_INVOICE",
        reference_doc_id=inv.id,
        party_id=cust.id,
        tender_type=initial_mode,
        amount=Decimal("1250.00"),
        currency="INR",
        idempotency_key=f"init-{sfx}",
        status=tx_status,
        captured_at=datetime.now(timezone.utc),
        created_by=cashier.id,
    )
    db_session.add_all([cashier, mgr, cust, reg, pm_cash, pm_upi, pm_cn])
    await db_session.flush()
    db_session.add(shift)
    await db_session.flush()
    db_session.add_all([inv, orig_tx])
    await db_session.commit()
    return comp, br, cashier, mgr, shift, inv, orig_tx


def _bind_user(db_session, comp, br, user):
    async def _db():
        yield db_session

    async def _user():
        return user

    async def _tenant():
        return TenantContext(company_id=comp.id, branch_id=br.id, role=user.role, user_id=user.id)

    app.dependency_overrides[get_company_db] = _db
    app.dependency_overrides[get_current_user] = _user
    app.dependency_overrides[get_tenant_context] = _tenant


def _make_token(comp_id: str, user_id: str, sup_id: str, invoice_id: str, action: str = "CHANGE_PAYMENT_MODE"):
    tok, _, _ = create_supervisor_override_token(
        company_id=comp_id,
        user_id=user_id,
        supervisor_user_id=sup_id,
        supervisor_id=sup_id,
        action_type=action,
        supervisor_role="MANAGER",
        reference_id=invoice_id,
        max_amount=Decimal("1250.00"),
    )
    return tok


@pytest.mark.asyncio
async def test_change_payment_mode_rejects_closed_business_day(db_session):
    comp, br, cashier, mgr, shift, inv, _ = await _seed_amend_env(db_session)
    sbd = StoreBusinessDay(
        id=f"sbd-{uuid.uuid4().hex[:8]}",
        company_id=comp.id,
        branch_id=br.id,
        business_date=inv.date,
        status="CLOSED",
        opened_at=datetime.now(timezone.utc),
        closed_at=datetime.now(timezone.utc),
        is_active=True,
        is_deleted=False,
    )
    db_session.add(sbd)
    await db_session.flush()
    db_session.add(
        StoreDayShiftAssignment(
            id=f"sdsa-{uuid.uuid4().hex[:8]}",
            company_id=comp.id,
            branch_id=br.id,
            store_day_id=sbd.id,
            shift_id=shift.id,
            assigned_at=datetime.now(timezone.utc),
        )
    )
    await db_session.commit()

    _bind_user(db_session, comp, br, cashier)
    tok = _make_token(comp.id, cashier.id, mgr.id, inv.id)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                f"/api/v1/sales/invoices/{inv.id}/change-payment-mode",
                json={
                    "new_payment_mode_code": "UPI",
                    "reason": "Customer paid via QR after tapping wrong tender",
                    "supervisor_auth_token": tok,
                },
            )
        assert resp.status_code == 409, resp.text
        assert "SMRITI-TENDER-409" in resp.text
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_change_payment_mode_rejects_gl_posted_invoice(db_session):
    comp, br, cashier, mgr, _, inv, _ = await _seed_amend_env(db_session)
    jv = JournalVoucher(
        id=f"jv-{uuid.uuid4().hex[:8]}",
        company_id=comp.id,
        branch_id=br.id,
        voucher_no=f"JV-{uuid.uuid4().hex[:6]}",
        voucher_type="SALES_INVOICE",
        voucher_date=inv.date,
        reference_doc_type="SALES_INVOICE",
        reference_doc_id=inv.id,
        total_debit=Decimal("1250.00"),
        total_credit=Decimal("1250.00"),
        is_posted=True,
        is_cancelled=False,
    )
    db_session.add(jv)
    await db_session.commit()

    _bind_user(db_session, comp, br, cashier)
    tok = _make_token(comp.id, cashier.id, mgr.id, inv.id)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                f"/api/v1/sales/invoices/{inv.id}/change-payment-mode",
                json={
                    "new_payment_mode_code": "UPI",
                    "reason": "Fix tender mismatch",
                    "supervisor_auth_token": tok,
                },
            )
        assert resp.status_code == 409, resp.text
        assert "General Ledger" in resp.text
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_change_payment_mode_rejects_clearing_batch_and_restricted_tenders(db_session):
    comp, br, cashier, mgr, _, inv, _ = await _seed_amend_env(
        db_session, initial_mode="CARD", tx_status="SUBMITTED"
    )
    _bind_user(db_session, comp, br, cashier)
    tok = _make_token(comp.id, cashier.id, mgr.id, inv.id)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_batch = await client.post(
                f"/api/v1/sales/invoices/{inv.id}/change-payment-mode",
                json={
                    "new_payment_mode_code": "UPI",
                    "reason": "Acquirer submitted check",
                    "supervisor_auth_token": tok,
                },
            )
            assert r_batch.status_code == 409, r_batch.text

            r_restricted = await client.post(
                f"/api/v1/sales/invoices/{inv.id}/change-payment-mode",
                json={
                    "new_payment_mode_code": "CREDIT_NOTE",
                    "reason": "Restricted target tender check",
                    "supervisor_auth_token": tok,
                },
            )
            assert r_restricted.status_code == 409, r_restricted.text
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_change_payment_mode_requires_supervisor_override_token(db_session):
    comp, br, cashier, mgr, _, inv, _ = await _seed_amend_env(db_session)
    _bind_user(db_session, comp, br, cashier)
    wrong_action_tok = _make_token(comp.id, cashier.id, mgr.id, inv.id, action="DISCOUNT_OVERRIDE")
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_bad_tok = await client.post(
                f"/api/v1/sales/invoices/{inv.id}/change-payment-mode",
                json={
                    "new_payment_mode_code": "UPI",
                    "reason": "Token action mismatch test",
                    "supervisor_auth_token": wrong_action_tok,
                },
            )
            assert r_bad_tok.status_code in (401, 403), r_bad_tok.text
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_change_payment_mode_atomic_reversal_and_audit_log(db_session):
    comp, br, cashier, mgr, _, inv, orig_tx = await _seed_amend_env(db_session)
    _bind_user(db_session, comp, br, cashier)
    tok = _make_token(comp.id, cashier.id, mgr.id, inv.id)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                f"/api/v1/sales/invoices/{inv.id}/change-payment-mode",
                json={
                    "new_payment_mode_code": "UPI",
                    "reason": "Customer scanned GPay QR instead of cash",
                    "reference_no": "UTR-99887766",
                    "supervisor_auth_token": tok,
                },
            )
        assert resp.status_code == 200, resp.text
        data = resp.json()
        assert data["old_payment_mode"] == "CASH"
        assert data["new_payment_mode"] == "UPI"
        assert Decimal(str(data["amount"])) == Decimal("1250.00")
        assert data["original_payment_tx_id"] == orig_tx.id

        # Verify original tx untouched, reversal tx negative REVERSED, new tx positive SUCCESS
        txs = (
            await db_session.execute(
                select(PaymentTransaction).where(PaymentTransaction.reference_doc_id == inv.id)
            )
        ).scalars().all()
        assert len(txs) == 3
        rev_tx = next(t for t in txs if t.id == data["reversal_payment_tx_id"])
        new_tx = next(t for t in txs if t.id == data["new_payment_tx_id"])
        orig_reloaded = next(t for t in txs if t.id == orig_tx.id)

        assert orig_reloaded.status == "SUCCESS"
        assert orig_reloaded.amount == Decimal("1250.00")
        assert rev_tx.status == "REVERSED"
        assert rev_tx.amount == Decimal("-1250.00")
        assert rev_tx.tender_type == "CASH"
        assert new_tx.status == "SUCCESS"
        assert new_tx.amount == Decimal("1250.00")
        assert new_tx.tender_type == "UPI"
        assert new_tx.gateway_reference == "UTR-99887766"

        amd = (
            await db_session.execute(
                select(InvoicePaymentAmendment).where(InvoicePaymentAmendment.id == data["amendment_id"])
            )
        ).scalars().first()
        assert amd is not None
        assert amd.supervisor_auth_id == mgr.id
        assert amd.amended_by == cashier.id
        assert inv.payment_mode == "UPI"
    finally:
        app.dependency_overrides.clear()
