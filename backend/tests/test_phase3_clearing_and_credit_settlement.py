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
Classification: Phase 3 Regression Suite — Card Clearing Batches & Credit Note Clearance
"""

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.future import select

from app.api.deps import TenantContext, get_company_db, get_db, get_current_user, get_tenant_context
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole
from app.models.crm import Customer, CustomerCreditLedgerEntry, CustomerGroup
from app.models.payment_ledger import PaymentAllocation, PaymentTransaction
from app.models.payment_mode import PaymentMode
from app.models.sales import CreditNote, SalesInvoice, SalesReturn
from app.models.tenant import Branch, Company
from app.services.supervisor_override import create_supervisor_override_token


@pytest_asyncio.fixture
async def p3_session():
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        yield session


async def _seed_p3_env(db_session):
    sfx = uuid.uuid4().hex[:6]
    comp = Company(
        id=f"comp-p3-{sfx}",
        name=f"Phase3 Retail {sfx}",
        gst_number="27AABCP3333F1Z5",
        state_code="27",
        is_active=True,
    )
    db_session.add(comp)
    await db_session.flush()

    br = Branch(
        id=f"br-p3-{sfx}",
        company_id=comp.id,
        name=f"Main Store {sfx}",
        code=f"BR-{sfx}",
        state_code="27",
        is_active=True,
    )
    db_session.add(br)
    await db_session.flush()

    cashier = User(
        id=f"usr-p3-c-{sfx}",
        username=f"cashier_p3_{sfx}",
        email=f"cashier_p3_{sfx}@smriti.local",
        hashed_password="hash",
        full_name="Phase3 Cashier",
        role=UserRole.CASHIER,
        company_id=comp.id,
        branch_id=br.id,
        is_active=True,
    )
    mgr = User(
        id=f"usr-p3-m-{sfx}",
        username=f"mgr_p3_{sfx}",
        email=f"mgr_p3_{sfx}@smriti.local",
        hashed_password="hash",
        full_name="Phase3 Manager",
        role=UserRole.MANAGER,
        company_id=comp.id,
        branch_id=br.id,
        is_active=True,
    )
    pm_card = PaymentMode(
        id=f"pm-card-{sfx}",
        company_id=comp.id,
        code="HDFC_CARD",
        name="HDFC Credit/Debit Card",
        parent_tender_type="CARD",
        mdr_pct=Decimal("1.5000"),
        acquirer_name="HDFC Bank EDC",
        is_enabled=True,
        requires_submission=True,
        requires_realisation=True,
    )
    pm_cash = PaymentMode(
        id=f"pm-cash-{sfx}",
        company_id=comp.id,
        code="CASH",
        name="Cash",
        parent_tender_type="CASH",
        is_enabled=True,
    )
    cg = CustomerGroup(
        id=f"cg-p3-{sfx}",
        company_id=comp.id,
        name=f"B2B Accounts {sfx}",
        credit_limit=Decimal("100000.00"),
        can_purchase_on_credit=True,
        is_active=True,
    )
    db_session.add_all([cashier, mgr, pm_card, pm_cash, cg])
    await db_session.flush()

    cust = Customer(
        id=f"cust-p3-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        customer_group_id=cg.id,
        code=f"CP3-{sfx}",
        name="Kiran Traders",
        mobile=f"97{int(sfx, 16) % 9000 + 1000}4321",
        outstanding=Decimal("1500.00"),
        is_active=True,
    )
    db_session.add(cust)
    await db_session.flush()

    inv_card = SalesInvoice(
        id=f"inv-p3-card-{sfx}",
        uuid=f"inv-p3-card-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        invoice_no=f"INV-P3-CARD-{sfx}",
        date=date.today(),
        customer_id=cust.id,
        customer_name=cust.name,
        tax_total=Decimal("95.24"),
        grand_total=Decimal("2000.00"),
        paid_amount=Decimal("2000.00"),
        balance_amount=Decimal("0.00"),
        payment_mode="CARD",
        status="Completed",
        is_active=True,
    )
    inv_cr1 = SalesInvoice(
        id=f"inv-p3-cr1-{sfx}",
        uuid=f"inv-p3-cr1-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        invoice_no=f"INV-P3-CR1-{sfx}",
        date=date.today(),
        customer_id=cust.id,
        customer_name=cust.name,
        grand_total=Decimal("900.00"),
        paid_amount=Decimal("0.00"),
        balance_amount=Decimal("900.00"),
        payment_mode="CREDIT",
        status="Completed",
        is_active=True,
    )
    inv_cr2 = SalesInvoice(
        id=f"inv-p3-cr2-{sfx}",
        uuid=f"inv-p3-cr2-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        invoice_no=f"INV-P3-CR2-{sfx}",
        date=date.today(),
        customer_id=cust.id,
        customer_name=cust.name,
        grand_total=Decimal("600.00"),
        paid_amount=Decimal("0.00"),
        balance_amount=Decimal("600.00"),
        payment_mode="CREDIT",
        status="Completed",
        is_active=True,
    )
    db_session.add_all([inv_card, inv_cr1, inv_cr2])
    await db_session.flush()

    card_tx = PaymentTransaction(
        id=f"ptx-card-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        transaction_no=f"TX-CARD-{sfx}",
        reference_doc_type="SALES_INVOICE",
        reference_doc_id=inv_card.id,
        party_id=cust.id,
        tender_type="CARD",
        amount=Decimal("2000.00"),
        currency="INR",
        idempotency_key=f"idem-card-{sfx}",
        status="SUCCESS",
        gateway_reference="AUTH-9910",
        captured_at=datetime.now(timezone.utc),
        is_active=True,
    )
    sr = SalesReturn(
        id=f"sr-p3-{sfx}",
        uuid=f"sr-p3-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        return_no=f"RET-P3-{sfx}",
        original_invoice_id=None,
        return_reference_type="WITHOUT_REFERENCE",
        credit_note_number=f"CN-P3-{sfx}",
        date=date.today(),
        customer_id=cust.id,
        tax_total=Decimal("57.14"),
        grand_total=Decimal("1200.00"),
        status="Completed",
        is_active=True,
    )
    db_session.add_all([card_tx, sr])
    await db_session.flush()

    cn = CreditNote(
        id=f"cn-p3-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        credit_note_no=f"CN-P3-{sfx}",
        sales_return_id=sr.id,
        customer_id=cust.id,
        issued_amount=Decimal("1200.00"),
        redeemed_amount=Decimal("0.00"),
        remaining_balance=Decimal("1200.00"),
        status="OPEN",
        reuse_allowed=True,
        created_by=cashier.id,
    )
    db_session.add(cn)
    await db_session.commit()

    return {
        "sfx": sfx,
        "company_id": comp.id,
        "branch_id": br.id,
        "cashier_id": cashier.id,
        "manager_id": mgr.id,
        "customer_id": cust.id,
        "inv_card_id": inv_card.id,
        "inv_cr1_id": inv_cr1.id,
        "inv_cr2_id": inv_cr2.id,
        "card_tx_id": card_tx.id,
        "credit_note_no": cn.credit_note_no,
    }


def _mount_role(db_session, env, role: UserRole):
    user_id = env["manager_id"] if role == UserRole.MANAGER else env["cashier_id"]
    tenant = TenantContext(
        company_id=env["company_id"],
        branch_id=env["branch_id"],
        user_id=user_id,
    )
    user_stub = SimpleNamespace(
        id=user_id,
        username=f"user_{role.value}_{env['sfx']}",
        role=role,
        role_id=None,
        company_id=env["company_id"],
        branch_id=env["branch_id"],
        is_active=True,
    )

    async def _get_db():
        yield db_session

    app.dependency_overrides[get_company_db] = _get_db
    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_tenant_context] = lambda: tenant
    app.dependency_overrides[get_current_user] = lambda: user_stub


@pytest.mark.asyncio
async def test_card_batch_submission_and_realisation_locks_tender_amendment(p3_session):
    env = await _seed_p3_env(p3_session)
    _mount_role(p3_session, env, UserRole.CASHIER)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # 1. Pending slips include our ₹2000.00 card transaction with 1.5% MDR (₹30)
            pend = await client.get("/api/v1/clearing/cards/pending")
            assert pend.status_code == 200, pend.text
            pend_body = pend.json()
            matched = [i for i in pend_body["items"] if i["payment_tx_id"] == env["card_tx_id"]]
            assert len(matched) == 1
            assert matched[0]["estimated_mdr"] == 30.0
            assert matched[0]["estimated_net"] == 1970.0

            # 2. Submit batch as Cashier -> status=SUBMITTED
            sub = await client.post(
                "/api/v1/clearing/cards/batches/submit",
                json={
                    "acquirer_name": "HDFC Bank EDC",
                    "transaction_ids": [env["card_tx_id"]],
                    "remarks": "EOD EDC Batch 1",
                },
            )
            assert sub.status_code == 201, sub.text
            batch = sub.json()
            assert batch["status"] == "SUBMITTED"
            assert batch["total_gross_amount"] == 2000.0
            assert batch["expected_mdr_amount"] == 30.0
            assert batch["expected_net_amount"] == 1970.0

            # Duplicate submission of already SUBMITTED tx must reject (409)
            dup = await client.post(
                "/api/v1/clearing/cards/batches/submit",
                json={"acquirer_name": "HDFC Bank EDC", "transaction_ids": [env["card_tx_id"]]},
            )
            assert dup.status_code == 409

            # Track 1C Change Payment Mode MUST reject with 409 SMRITI-TENDER-409 once SUBMITTED
            sup_tok, _, _ = create_supervisor_override_token(
                company_id=env["company_id"],
                user_id=env["cashier_id"],
                supervisor_user_id=env["manager_id"],
                supervisor_id=env["manager_id"],
                action_type="CHANGE_PAYMENT_MODE",
                reference_id=env["inv_card_id"],
            )
            amend_resp = await client.post(
                f"/api/v1/sales/invoices/{env['inv_card_id']}/change-payment-mode",
                json={
                    "new_payment_mode_code": "CASH",
                    "reason": "Customer asked for cash",
                    "supervisor_auth_token": sup_tok,
                },
            )
            assert amend_resp.status_code == 409

            # Cashier is blocked from realising settlement (403)
            cashier_realise = await client.post(
                f"/api/v1/clearing/cards/batches/{batch['id']}/realise",
                json={"realised_amount": 1965.00, "bank_reference_no": "UTR-991"},
            )
            assert cashier_realise.status_code == 403

            # Manager realises batch with ₹5.00 variance
            _mount_role(p3_session, env, UserRole.MANAGER)
            mgr_realise = await client.post(
                f"/api/v1/clearing/cards/batches/{batch['id']}/realise",
                json={
                    "realised_amount": 1965.00,
                    "bank_reference_no": "UTR-HDFC-991",
                },
            )
            assert mgr_realise.status_code == 200, mgr_realise.text
            real_body = mgr_realise.json()
            assert real_body["status"] == "REALISED"
            assert real_body["realised_amount"] == 1965.0
            assert real_body["mdr_variance_amount"] == 5.0
            assert real_body["bank_reference_no"] == "UTR-HDFC-991"

            tx_row = (
                await p3_session.execute(
                    select(PaymentTransaction).where(PaymentTransaction.id == env["card_tx_id"])
                )
            ).scalars().first()
            assert tx_row.status == "REALISED"
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_clear_credit_note_against_open_invoices_and_opening_balance(p3_session):
    env = await _seed_p3_env(p3_session)
    _mount_role(p3_session, env, UserRole.MANAGER)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # 1. Post idempotent opening balance (+500 DEBIT => outstanding 2000.00)
            ob1 = await client.post(
                "/api/v1/credit-settlements/opening-balance",
                json={
                    "customer_id": env["customer_id"],
                    "amount": 500.00,
                    "reference_no": f"OB-{env['sfx']}",
                    "entry_type": "DEBIT",
                    "notes": "Legacy receivable carry-forward",
                },
            )
            assert ob1.status_code == 201, ob1.text
            assert ob1.json()["balance_after"] == 2000.0
            assert ob1.json()["replayed"] is False

            # Replay same opening balance -> idempotent replay without double-counting
            ob_replay = await client.post(
                "/api/v1/credit-settlements/opening-balance",
                json={
                    "customer_id": env["customer_id"],
                    "amount": 500.00,
                    "reference_no": f"OB-{env['sfx']}",
                    "entry_type": "DEBIT",
                },
            )
            assert ob_replay.status_code == 201, ob_replay.text
            assert ob_replay.json()["replayed"] is True
            assert ob_replay.json()["balance_after"] == 2000.0

            # 2. Fetch workspace -> sees 2 open credit bills + 1 open Credit Note
            ws = await client.get(f"/api/v1/credit-settlements/customers/{env['customer_id']}/workspace")
            assert ws.status_code == 200, ws.text
            ws_body = ws.json()
            assert ws_body["customer"]["outstanding"] == 2000.0
            assert len(ws_body["open_invoices"]) == 2
            assert len(ws_body["open_credit_notes"]) == 1

            # 3. Clear ₹1100 from ₹1200 Credit Note across both open credit invoices (900 + 200)
            _mount_role(p3_session, env, UserRole.CASHIER)
            clr = await client.post(
                "/api/v1/credit-settlements/clear-credit-note",
                json={
                    "customer_id": env["customer_id"],
                    "credit_note_no": env["credit_note_no"],
                    "allocations": [
                        {"invoice_id": env["inv_cr1_id"], "amount": 900.00},
                        {"invoice_id": env["inv_cr2_id"], "amount": 200.00},
                    ],
                },
            )
            assert clr.status_code == 200, clr.text
            clr_body = clr.json()
            assert clr_body["credit_note_status"] == "PARTIALLY_USED"
            assert clr_body["remaining_credit_note_balance"] == 100.0
            assert clr_body["total_applied"] == 1100.0
            assert clr_body["customer_outstanding_after"] == 900.0

            # Verify DB state on invoices, CreditNote, PaymentAllocation & CustomerCreditLedgerEntry
            inv1_after = (
                await p3_session.execute(select(SalesInvoice).where(SalesInvoice.id == env["inv_cr1_id"]))
            ).scalars().first()
            inv2_after = (
                await p3_session.execute(select(SalesInvoice).where(SalesInvoice.id == env["inv_cr2_id"]))
            ).scalars().first()
            assert Decimal(str(inv1_after.balance_amount)) == Decimal("0.00")
            assert Decimal(str(inv2_after.balance_amount)) == Decimal("400.00")

            allocs = (
                await p3_session.execute(
                    select(PaymentAllocation).where(
                        PaymentAllocation.invoice_id.in_([env["inv_cr1_id"], env["inv_cr2_id"]])
                    )
                )
            ).scalars().all()
            assert len(allocs) == 2

            ledger_clr = (
                await p3_session.execute(
                    select(CustomerCreditLedgerEntry).where(
                        CustomerCreditLedgerEntry.customer_id == env["customer_id"],
                        CustomerCreditLedgerEntry.reference_type == "CREDIT_NOTE_CLEARANCE",
                    )
                )
            ).scalars().first()
            assert ledger_clr is not None
            assert Decimal(str(ledger_clr.amount)) == Decimal("1100.00")
    finally:
        app.dependency_overrides.clear()
