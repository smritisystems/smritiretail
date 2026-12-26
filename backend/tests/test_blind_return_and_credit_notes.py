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
Classification: Phase 2 Regression Suite — Blind Returns, Phone Lookup & Credit Note Ledger
"""

import uuid
from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy.future import select

from app.api.deps import TenantContext, get_company_db, get_current_user, get_tenant_context
from app.db.ctrl_seeder import ControlPlaneSeeder
from app.db.session import get_company_sessionmaker
from app.main import app
from app.models.auth import User, UserRole
from app.models.crm import Customer, CustomerGroup
from app.models.inventory import Product, StockMovement, Warehouse
from app.models.payment_ledger import PaymentTransaction
from app.models.sales import CreditNote, SalesInvoice, SalesInvoiceItem, SalesReturn
from app.models.system_parameter import SystemParameter
from app.models.tenant import Branch, Company
from app.services.supervisor_override import create_supervisor_override_token


@pytest_asyncio.fixture
async def p2_session():
    session_factory = get_company_sessionmaker("smriti_test_001")
    async with session_factory() as session:
        yield session


async def _seed_p2_env(db_session):
    """Seed isolated company, branch, warehouse, users, customer, product, and invoices."""
    sfx = uuid.uuid4().hex[:6]
    await ControlPlaneSeeder.seed_governed_logic(db_session)

    comp = Company(
        id=f"comp-p2-{sfx}",
        name=f"Phase2 Retail {sfx}",
        gst_number="27AABCP1234F1Z5",
        state_code="27",
        is_active=True,
    )
    br = Branch(
        id=f"br-p2-{sfx}",
        company_id=comp.id,
        name=f"Main Store {sfx}",
        code=f"BR-{sfx}",
        state_code="27",
        is_active=True,
    )
    wh = Warehouse(
        id=f"wh-p2-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        name=f"Store Floor {sfx}",
        code=f"WH-{sfx}",
        pincode="400001",
        state="Maharashtra",
        is_active=True,
    )
    cashier = User(
        id=f"usr-p2-c-{sfx}",
        username=f"cashier_{sfx}",
        email=f"cashier_{sfx}@smriti.local",
        hashed_password="hash",
        full_name="Phase2 Cashier",
        role=UserRole.CASHIER,
        company_id=comp.id,
        branch_id=br.id,
        is_active=True,
    )
    mgr = User(
        id=f"usr-p2-m-{sfx}",
        username=f"mgr_{sfx}",
        email=f"mgr_{sfx}@smriti.local",
        hashed_password="hash",
        full_name="Phase2 Manager",
        role=UserRole.MANAGER,
        company_id=comp.id,
        branch_id=br.id,
        is_active=True,
    )
    cg = CustomerGroup(
        id=f"cg-p2-{sfx}",
        company_id=comp.id,
        name=f"Retail Walkin {sfx}",
        credit_limit=Decimal("50000.00"),
        is_active=True,
    )
    cust = Customer(
        id=f"cust-p2-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        customer_group_id=cg.id,
        code=f"CP2-{sfx}",
        name="Aarav Mehta",
        mobile=f"98{int(sfx, 16) % 9000 + 1000}1234",
        is_active=True,
    )
    prod = Product(
        id=f"prod-p2-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        code=f"SKU-P2-{sfx}",
        sku=f"SKU-P2-{sfx}",
        name="Running Tee Navy M",
        category="Apparel",
        price=Decimal("500.00"),
        mrp=Decimal("599.00"),
        gst_percentage=Decimal("5.00"),
        tax_inclusive=True,
        stock=25,
        is_active=True,
    )
    db_session.add(comp)
    await db_session.flush()
    db_session.add(br)
    await db_session.flush()
    db_session.add_all([wh, cashier, mgr, cg])
    await db_session.flush()
    db_session.add_all([cust, prod])
    await db_session.flush()

    inv_active = SalesInvoice(
        id=f"inv-p2-a-{sfx}",
        uuid=f"inv-p2-a-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        warehouse_id=wh.id,
        invoice_no=f"INV-P2-{sfx}-A",
        date=date.today(),
        customer_id=cust.id,
        tax_total=Decimal("23.81"),
        grand_total=Decimal("500.00"),
        payment_mode="CASH",
        status="Completed",
        is_active=True,
    )
    inv_item = SalesInvoiceItem(
        invoice_id=inv_active.id,
        company_id=comp.id,
        branch_id=br.id,
        product_id=prod.id,
        code=prod.code,
        name=prod.name,
        quantity=Decimal("1.0000"),
        price=Decimal("500.00"),
        gst_rate=Decimal("5.00"),
        tax_amount=Decimal("23.81"),
        total_amount=Decimal("500.00"),
    )
    inv_cancelled = SalesInvoice(
        id=f"inv-p2-x-{sfx}",
        uuid=f"inv-p2-x-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        warehouse_id=wh.id,
        invoice_no=f"INV-P2-{sfx}-X",
        date=date.today(),
        customer_id=cust.id,
        tax_total=Decimal("0.00"),
        grand_total=Decimal("500.00"),
        payment_mode="CASH",
        status="Cancelled",
        is_active=True,
    )
    inv_exch = SalesInvoice(
        id=f"inv-p2-e-{sfx}",
        uuid=f"inv-p2-e-{sfx}",
        company_id=comp.id,
        branch_id=br.id,
        warehouse_id=wh.id,
        invoice_no=f"INV-P2-{sfx}-EX",
        date=date.today(),
        customer_id=cust.id,
        tax_total=Decimal("47.62"),
        grand_total=Decimal("1000.00"),
        payment_mode="SPLIT",
        status="Completed",
        is_active=True,
    )
    db_session.add_all([inv_active, inv_item, inv_cancelled, inv_exch])
    await db_session.commit()

    return {
        "sfx": sfx,
        "company_id": comp.id,
        "branch_id": br.id,
        "warehouse_id": wh.id,
        "cashier": cashier,
        "cashier_id": cashier.id,
        "manager_id": mgr.id,
        "customer_id": cust.id,
        "customer_mobile": cust.mobile,
        "product_id": prod.id,
        "product_code": prod.code,
        "product_name": prod.name,
        "inv_active_id": inv_active.id,
        "inv_active_no": inv_active.invoice_no,
        "inv_cancelled_no": inv_cancelled.invoice_no,
        "inv_exch_id": inv_exch.id,
    }


def _mount_overrides(db_session, env):
    tenant = TenantContext(
        company_id=env["company_id"],
        branch_id=env["branch_id"],
        user_id=env["cashier_id"],
    )
    cashier_stub = SimpleNamespace(
        id=env["cashier_id"],
        username=f"cashier_{env['sfx']}",
        role=UserRole.CASHIER,
        role_id=None,
        company_id=env["company_id"],
        branch_id=env["branch_id"],
        is_active=True,
    )

    async def _get_db():
        yield db_session

    app.dependency_overrides[get_company_db] = _get_db
    app.dependency_overrides[get_db_dep()] = _get_db
    app.dependency_overrides[get_tenant_context] = lambda: tenant
    app.dependency_overrides[get_current_user] = lambda: cashier_stub


def get_db_dep():
    from app.api.deps import get_db

    return get_db


@pytest.mark.asyncio
async def test_lost_receipt_customer_phone_lookup(p2_session):
    env = await _seed_p2_env(p2_session)
    _mount_overrides(p2_session, env)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.get(f"/api/v1/sales/invoices/by-customer-phone?phone={env['customer_mobile']}")
            assert resp.status_code == 200, resp.text
            rows = resp.json()
            invoice_nos = {r["invoice_no"] for r in rows}
            assert env["inv_active_no"] in invoice_nos
            assert env["inv_cancelled_no"] not in invoice_nos
            matched = next(r for r in rows if r["invoice_no"] == env["inv_active_no"])
            assert matched["customer_name"] == "Aarav Mehta"
            assert matched["item_count"] == 1
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_blind_preview_and_allow_rate_alteration_policy(p2_session):
    env = await _seed_p2_env(p2_session)
    _mount_overrides(p2_session, env)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            # 1. Baseline blind preview (AllowRateAlterationWOR = False by default)
            resp = await client.post(
                "/api/v1/sales/returns/blind-preview",
                json={
                    "customer_id": env["customer_id"],
                    "refund_mode": "CREDIT_NOTE",
                    "items": [{"product_id": env["product_id"], "quantity": 2}],
                },
            )
            assert resp.status_code == 200, resp.text
            body = resp.json()
            assert body["allow_rate_alteration_wor"] is False
            assert body["apply_lsq_for_return_wor"] is True
            assert "BLIND_RETURN" in body["required_actions"]
            # Catalog price is 500.00 (< mrp 599.00), qty 2 => 1000.00 inclusive 5% GST
            assert Decimal(str(body["grand_total"])) == Decimal("1000.00")
            assert Decimal(str(body["tax_total"])) == Decimal("47.62")

            # 2. Attempt rate override when AllowRateAlterationWOR = False -> must reject 422
            bad_resp = await client.post(
                "/api/v1/sales/returns/blind-preview",
                json={
                    "items": [{"product_id": env["product_id"], "quantity": 1, "override_rate": 420.00}],
                },
            )
            assert bad_resp.status_code == 422

            # 3. Enable AllowRateAlterationWOR for this company -> override succeeds
            p2_session.add(
                SystemParameter(
                    id=f"sp-rate-alt-{env['sfx']}",
                    uuid=str(uuid.uuid4()),
                    company_id=env["company_id"],
                    branch_id=None,
                    terminal_id="COMMON",
                    param_code="AllowRateAlterationWOR",
                    canonical_code="SMRITI.BILLING.RETURN.ALLOW_RATE_ALTERATION_WOR",
                    category="11. Billing",
                    category_name="Billing",
                    description="Company override",
                    data_type="Boolean",
                    mutability="Variable",
                    profile_type="COMMON",
                    val_boolean=True,
                    scope_level="COMPANY",
                )
            )
            await p2_session.commit()

            ok_resp = await client.post(
                "/api/v1/sales/returns/blind-preview",
                json={
                    "items": [{"product_id": env["product_id"], "quantity": 1, "override_rate": 420.00}],
                },
            )
            assert ok_resp.status_code == 200, ok_resp.text
            ok_body = ok_resp.json()
            assert ok_body["allow_rate_alteration_wor"] is True
            assert Decimal(str(ok_body["grand_total"])) == Decimal("420.00")
            assert ok_body["lines"][0]["rate_altered"] is True
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_blind_return_create_credit_note_and_partial_redemption(p2_session):
    env = await _seed_p2_env(p2_session)
    _mount_overrides(p2_session, env)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            ret_no = f"RET-BLIND-{env['sfx']}"

            # 1. Missing BLIND_RETURN token must reject (422)
            no_tok_resp = await client.post(
                "/api/v1/sales/returns/",
                json={
                    "id": ret_no,
                    "return_no": ret_no,
                    "original_invoice_id": None,
                    "return_reference_type": "WITHOUT_REFERENCE",
                    "is_blind_return": True,
                    "customer_id": env["customer_id"],
                    "refund_mode": "CREDIT_NOTE",
                    "reason_code": "DEFECTIVE",
                    "reason": "Defect at counter",
                    "status": "Completed",
                    "items": [
                        {
                            "product_id": env["product_id"],
                            "code": env["product_code"],
                            "name": env["product_name"],
                            "quantity": 1,
                            "price": 500.00,
                            "condition": "DEFECTIVE",
                            "reason_code": "DEFECTIVE",
                        }
                    ],
                },
            )
            assert no_tok_resp.status_code == 422

            # 2. ORIGINAL_PAYMENT mode is forbidden on blind return
            tok_orig, _, _ = create_supervisor_override_token(
                company_id=env["company_id"],
                user_id=env["cashier_id"],
                supervisor_user_id=env["manager_id"],
                supervisor_id=env["manager_id"],
                action_type="BLIND_RETURN",
            )
            orig_mode_resp = await client.post(
                "/api/v1/sales/returns/",
                json={
                    "id": f"{ret_no}-badmode",
                    "return_no": f"{ret_no}-badmode",
                    "original_invoice_id": None,
                    "return_reference_type": "WITHOUT_REFERENCE",
                    "is_blind_return": True,
                    "customer_id": env["customer_id"],
                    "refund_mode": "ORIGINAL_PAYMENT",
                    "supervisor_auth_token": tok_orig,
                    "status": "Completed",
                    "items": [
                        {
                            "product_id": env["product_id"],
                            "code": env["product_code"],
                            "name": env["product_name"],
                            "quantity": 1,
                            "price": 500.00,
                        }
                    ],
                },
            )
            assert orig_mode_resp.status_code == 422

            # 3. Valid blind return with CREDIT_NOTE creates SalesReturn + CreditNote + StockMovement
            tok_blind, _, _ = create_supervisor_override_token(
                company_id=env["company_id"],
                user_id=env["cashier_id"],
                supervisor_user_id=env["manager_id"],
                supervisor_id=env["manager_id"],
                action_type="BLIND_RETURN",
            )
            create_resp = await client.post(
                "/api/v1/sales/returns/",
                json={
                    "id": ret_no,
                    "return_no": ret_no,
                    "original_invoice_id": None,
                    "return_reference_type": "WITHOUT_REFERENCE",
                    "is_blind_return": True,
                    "customer_id": env["customer_id"],
                    "refund_mode": "CREDIT_NOTE",
                    "reason_code": "DEFECTIVE",
                    "reason": "Broken zipper",
                    "supervisor_auth_token": tok_blind,
                    "status": "Completed",
                    "items": [
                        {
                            "product_id": env["product_id"],
                            "code": env["product_code"],
                            "name": env["product_name"],
                            "quantity": 1,
                            "price": 500.00,
                            "condition": "DEFECTIVE",
                            "reason_code": "DEFECTIVE",
                        }
                    ],
                },
            )
            assert create_resp.status_code == 201, create_resp.text
            sr_data = create_resp.json()
            assert sr_data["original_invoice_id"] is None
            assert sr_data["return_reference_type"] == "WITHOUT_REFERENCE"
            assert Decimal(str(sr_data["grand_total"])) == Decimal("500.00")
            cn_no = sr_data["credit_note_number"]
            assert cn_no

            # Verify StockMovement posted for blind return
            sm = (
                await p2_session.execute(
                    select(StockMovement).where(
                        StockMovement.reference_doc_id == ret_no,
                        StockMovement.movement_type == "RETURN_INWARD",
                    )
                )
            ).scalars().first()
            assert sm is not None
            assert Decimal(str(sm.quantity)) == Decimal("1") or Decimal(str(sm.quantity)) == Decimal("1.0000")
            assert "[Condition: DEFECTIVE]" in (sm.remarks or "")

            # 4. Lookup Credit Note
            cn_get = await client.get(f"/api/v1/sales/credit-notes/{cn_no}")
            assert cn_get.status_code == 200, cn_get.text
            cn_body = cn_get.json()
            assert cn_body["status"] == "OPEN"
            assert Decimal(str(cn_body["remaining_balance"])) == Decimal("500.00")

            # 5. Partial redemption (200.00) -> PARTIALLY_USED
            part_resp = await client.post(
                f"/api/v1/sales/credit-notes/{cn_no}/redeem",
                json={"invoice_id": env["inv_exch_id"], "amount": 200.00},
            )
            assert part_resp.status_code == 200, part_resp.text
            part_body = part_resp.json()
            assert part_body["status"] == "PARTIALLY_USED"
            assert Decimal(str(part_body["redeemed_amount"])) == Decimal("200.00")
            assert Decimal(str(part_body["remaining_balance"])) == Decimal("300.00")
            assert part_body["exchange_invoice_id"] == env["inv_exch_id"]

            # Originating SalesReturn.exchange_invoice_id linked cleanly
            sr_row = (
                await p2_session.execute(select(SalesReturn).where(SalesReturn.id == ret_no))
            ).scalars().first()
            assert sr_row.exchange_invoice_id == env["inv_exch_id"]

            # PaymentTransaction recorded for CREDIT_NOTE tender
            ptx = (
                await p2_session.execute(
                    select(PaymentTransaction).where(
                        PaymentTransaction.reference_doc_id == env["inv_exch_id"],
                        PaymentTransaction.tender_type == "CREDIT_NOTE",
                    )
                )
            ).scalars().first()
            assert ptx is not None
            assert Decimal(str(ptx.amount)) == Decimal("200.00")

            # 6. Redeem remainder (300.00) -> REDEEMED
            rem_resp = await client.post(
                f"/api/v1/sales/credit-notes/{cn_no}/redeem",
                json={"invoice_id": env["inv_active_id"], "amount": 300.00},
            )
            assert rem_resp.status_code == 200, rem_resp.text
            assert rem_resp.json()["status"] == "REDEEMED"
            assert Decimal(str(rem_resp.json()["remaining_balance"])) == Decimal("0.00")

            # 7. Already REDEEMED credit note rejects further redemption (422)
            over_resp = await client.post(
                f"/api/v1/sales/credit-notes/{cn_no}/redeem",
                json={"invoice_id": env["inv_exch_id"], "amount": 10.00},
            )
            assert over_resp.status_code == 422
    finally:
        app.dependency_overrides.clear()


@pytest.mark.asyncio
async def test_single_use_credit_note_forfeits_remainder_when_reuse_disabled(p2_session):
    env = await _seed_p2_env(p2_session)
    # Turn OFF ReUseCreditNote for this company
    p2_session.add(
        SystemParameter(
            id=f"sp-reuse-cn-{env['sfx']}",
            uuid=str(uuid.uuid4()),
            company_id=env["company_id"],
            branch_id=None,
            terminal_id="COMMON",
            param_code="ReUseCreditNote",
            canonical_code="SMRITI.BILLING.RETURN.REUSE_CREDIT_NOTE",
            category="11. Billing",
            category_name="Billing",
            description="Single use credit note",
            data_type="Boolean",
            mutability="Variable",
            profile_type="COMMON",
            val_boolean=False,
            scope_level="COMPANY",
        )
    )
    await p2_session.commit()

    _mount_overrides(p2_session, env)
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            tok, _, _ = create_supervisor_override_token(
                company_id=env["company_id"],
                user_id=env["cashier_id"],
                supervisor_user_id=env["manager_id"],
                supervisor_id=env["manager_id"],
                action_type="BLIND_RETURN",
            )
            ret_no = f"RET-ONCE-{env['sfx']}"
            res = await client.post(
                "/api/v1/sales/returns/",
                json={
                    "id": ret_no,
                    "return_no": ret_no,
                    "is_blind_return": True,
                    "return_reference_type": "WITHOUT_REFERENCE",
                    "refund_mode": "CREDIT_NOTE",
                    "supervisor_auth_token": tok,
                    "status": "Completed",
                    "items": [
                        {
                            "product_id": env["product_id"],
                            "code": env["product_code"],
                            "name": env["product_name"],
                            "quantity": 1,
                            "price": 500.00,
                        }
                    ],
                },
            )
            assert res.status_code == 201, res.text
            cn_no = res.json()["credit_note_number"]

            redeem = await client.post(
                f"/api/v1/sales/credit-notes/{cn_no}/redeem",
                json={"invoice_id": env["inv_exch_id"], "amount": 250.00},
            )
            assert redeem.status_code == 200, redeem.text
            cn_after = redeem.json()
            assert cn_after["reuse_allowed"] is False
            assert cn_after["status"] == "REDEEMED"
            assert Decimal(str(cn_after["remaining_balance"])) == Decimal("0.00")
            assert Decimal(str(cn_after["redeemed_amount"])) == Decimal("500.00")

            # Also verify DB CHECK constraint holds cleanly
            cn_row = (
                await p2_session.execute(select(CreditNote).where(CreditNote.credit_note_no == cn_no))
            ).scalars().first()
            assert cn_row.redeemed_amount + cn_row.remaining_balance == cn_row.issued_amount
    finally:
        app.dependency_overrides.clear()
