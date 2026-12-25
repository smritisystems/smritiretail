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
Classification: Regression Suite — Sales Return Refund vs Paid Amount Parity
"""

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

import pytest
from sqlalchemy import select
from sqlalchemy.orm import selectinload

import app.models  # noqa: F401
import app.models.master_lookup  # noqa: F401
from app.api.deps import TenantContext
from app.db.ctrl_seeder import ControlPlaneSeeder
from app.db.session import get_company_sessionmaker
from app.models.auth import User, UserRole
from app.models.item_master import Item, ItemBarcode, ItemVariant
from app.models.crm import Customer, CustomerGroup, CustomerPolicy
from app.models.inventory import Product, ProductBatchStock, StockMovement, Warehouse
from app.models.pos import CashRegister, Shift
from app.models.sales import SalesInvoice, SalesReturn
from app.models.tenant import Branch, Company
from app.schemas.canonical_posting import (
    CanonicalAdjustmentItem,
    CanonicalPostingContext,
    CanonicalPostingLineItem,
    CanonicalPostingRequest,
    CanonicalTenderItem,
)
from app.schemas.sales import SalesReturnCreate, SalesReturnItemCreate, SalesReturnPreviewItem, SalesReturnPreviewRequest
from app.services.canonical_sales_writer import CanonicalSalesPostingWriter
from app.services.sales import SalesService

TEST_DB_NAME = "smriti_test_phase2c"
TEST_COMPANY_ID = "COMP-001"
TEST_BRANCH_ID = "BR-MAIN-001"


async def _provision_billing_and_return_env(
    session,
    *,
    unit_price: Decimal,
    mrp: Decimal,
    gst_rate: Decimal,
    max_discount_percent: Decimal = Decimal("20.00"),
):
    """Create isolated product, variant, barcode, warehouse, batch, shift, and customer in COMP-001."""
    s = uuid.uuid4().hex[:8]
    await ControlPlaneSeeder.seed_governed_logic(session)

    comp = (await session.execute(select(Company).where(Company.id == TEST_COMPANY_ID))).scalar_one_or_none()
    if not comp:
        comp = Company(
            id=TEST_COMPANY_ID,
            name="SMRITI Test Retail Co",
            gst_number="27AAACA0001A1Z5",
            state_code="27",
            is_active=True,
            is_deleted=False,
        )
        session.add(comp)
    elif not comp.gst_number:
        comp.gst_number = "27AAACA0001A1Z5"
        comp.state_code = "27"

    branch = (await session.execute(select(Branch).where(Branch.id == TEST_BRANCH_ID))).scalar_one_or_none()
    if not branch:
        branch = Branch(
            id=TEST_BRANCH_ID,
            company_id=TEST_COMPANY_ID,
            name="Main Branch",
            code="MAIN",
            state_code="27",
            is_active=True,
            is_deleted=False,
        )
        session.add(branch)
    elif not branch.state_code:
        branch.state_code = "27"

    wh = (
        await session.execute(
            select(Warehouse).where(
                Warehouse.company_id == TEST_COMPANY_ID,
                Warehouse.is_active.is_(True),
                Warehouse.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not wh:
        wh = Warehouse(
            id=f"wh-ret-{s}",
            company_id=TEST_COMPANY_ID,
            branch_id=TEST_BRANCH_ID,
            name="Return Parity Warehouse",
            code=f"WH-RET-{s[:4].upper()}",
            pincode="400001",
            state="Maharashtra",
            is_active=True,
            is_deleted=False,
        )
        session.add(wh)
        await session.flush()
    else:
        if not wh.pincode or not str(wh.pincode).strip().isdigit() or len(str(wh.pincode).strip()) != 6:
            wh.pincode = "400001"
        if not wh.state:
            wh.state = "Maharashtra"
        await session.flush()

    cg = CustomerGroup(
        id=f"cg-ret-{s}",
        company_id=TEST_COMPANY_ID,
        name=f"Return Parity Group {s}",
        credit_limit=Decimal("50000.00"),
        credit_days=30,
        max_discount_percent=max_discount_percent,
        can_receive_discount=True,
        can_purchase_on_credit=True,
        allow_override=True,
        is_active=True,
        is_deleted=False,
    )
    session.add(cg)

    cust = Customer(
        id=f"cust-ret-{s}",
        company_id=TEST_COMPANY_ID,
        branch_id=TEST_BRANCH_ID,
        code=f"CUST-RET-{s}",
        name=f"Return Parity Customer {s}",
        mobile="9820123456",
        gst_number="27AAACA9999Z1Z5",
        customer_group_id=cg.id,
        outstanding=Decimal("0.00"),
        status="Active",
        is_active=True,
        is_deleted=False,
    )
    session.add(cust)

    cust_policy = CustomerPolicy(
        id=f"cpol-ret-{s}",
        company_id=TEST_COMPANY_ID,
        customer_id=cust.id,
        payment_category="BOTH",
        allow_credit_invoice=True,
    )
    session.add(cust_policy)

    item_id = f"itm-ret-{s}"
    var_id = f"var-ret-{s}"
    sku = f"SKU-RET-{s.upper()}"
    barcode = f"89099{s[:8]}"

    session.add(
        Item(
            id=item_id,
            company_id=TEST_COMPANY_ID,
            item_code=sku,
            item_name=f"Parity Shoe {s}",
            category="Footwear",
            is_active=True,
            is_deleted=False,
        )
    )
    await session.flush()

    session.add(
        ItemVariant(
            id=var_id,
            company_id=TEST_COMPANY_ID,
            item_id=item_id,
            variant_sku=sku,
            variant_name=f"Parity Shoe {s}",
            selling_price=unit_price,
            mrp=mrp,
            is_active=True,
            is_deleted=False,
        )
    )
    await session.flush()

    session.add(
        ItemBarcode(
            id=f"bar-ret-{s}",
            company_id=TEST_COMPANY_ID,
            variant_id=var_id,
            item_id=item_id,
            barcode=barcode,
            barcode_type="EAN13",
            is_primary=True,
            is_active=True,
            is_deleted=False,
        )
    )

    prod_id = f"prod-ret-{s}"
    prod = Product(
        id=prod_id,
        company_id=TEST_COMPANY_ID,
        branch_id=TEST_BRANCH_ID,
        item_id=item_id,
        item_variant_id=var_id,
        code=sku,
        sku=sku,
        name=f"Parity Shoe {s}",
        price=unit_price,
        mrp=mrp,
        gst_percentage=gst_rate,
        hsn_code="6403",
        category="Footwear",
        barcode=barcode,
        stock=100,
        is_active=True,
        is_deleted=False,
    )
    session.add(prod)
    await session.flush()

    session.add(
        ProductBatchStock(
            id=f"pbs-ret-{s}",
            uuid=str(uuid.uuid4()),
            company_id=TEST_COMPANY_ID,
            branch_id=TEST_BRANCH_ID,
            warehouse_id=wh.id,
            product_id=prod_id,
            batch_no="DEFAULT",
            quantity=Decimal("100.0000"),
            reserved_quantity=Decimal("0.0000"),
            damaged_quantity=Decimal("0.0000"),
            is_active=True,
            is_deleted=False,
        )
    )
    session.add(
        StockMovement(
            id=f"sm-open-ret-{s}",
            company_id=TEST_COMPANY_ID,
            branch_id=TEST_BRANCH_ID,
            product_id=prod_id,
            product_name=f"Parity Shoe {s}",
            sku=sku,
            quantity=Decimal("100.00"),
            movement_type="OPENING_STOCK",
            reference_doc_type="OPENING_STOCK",
            reference_doc_id=f"ret-parity-opening-{s}",
            warehouse_id=wh.id,
            is_deleted=False,
        )
    )

    user_rec = (
        await session.execute(
            select(User).where(
                User.company_id == TEST_COMPANY_ID,
                User.is_active.is_(True),
                User.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not user_rec:
        user_rec = User(
            id=f"usr-ret-{s}",
            username=f"cashier_{s}",
            email=f"cashier_{s}@smritibooks.com",
            hashed_password="hash",
            role="CASHIER",
            company_id=TEST_COMPANY_ID,
            branch_id=TEST_BRANCH_ID,
            is_active=True,
            is_deleted=False,
        )
        session.add(user_rec)
        await session.flush()

    reg = CashRegister(
        id=f"REG-RET-{s}",
        company_id=TEST_COMPANY_ID,
        branch_id=TEST_BRANCH_ID,
        code=f"REG-{s[:6].upper()}",
        name=f"POS Register Parity {s}",
        is_active=True,
        is_deleted=False,
    )
    session.add(reg)
    await session.flush()

    shift = Shift(
        id=f"shift-ret-{s}",
        company_id=TEST_COMPANY_ID,
        branch_id=TEST_BRANCH_ID,
        cashier_id=user_rec.id,
        register_id=reg.id,
        status="OPEN",
        opened_at=datetime.now(timezone.utc),
        opening_balance=Decimal("1000.00"),
        is_deleted=False,
    )
    session.add(shift)
    await session.commit()

    return {
        "suffix": s,
        "warehouse": wh,
        "customer": cust,
        "product": prod,
        "user": user_rec,
        "shift": shift,
    }


async def _bill_canonical_invoice(
    session,
    env: dict,
    *,
    quantity: Decimal,
    unit_price: Decimal,
    mrp: Decimal,
    gst_rate: Decimal,
    is_tax_inclusive: bool,
    disc_pct: Decimal = Decimal("0.00"),
    adjustments: list | None = None,
):
    s = uuid.uuid4().hex[:8]
    prod: Product = env["product"]
    cust: Customer = env["customer"]
    shift: Shift = env["shift"]
    wh: Warehouse = env["warehouse"]

    req = CanonicalPostingRequest(
        context=CanonicalPostingContext(
            company_id=TEST_COMPANY_ID,
            branch_id=TEST_BRANCH_ID,
            shift_id=shift.id,
            cashier_id=env["user"].id,
            terminal_id="TERM-01",
            dispatch_from_location_id=wh.id,
            idempotency_key=f"IDEM-RET-PARITY-{s}",
            client_invoice_no=f"INV-RET-PAR-{s.upper()}",
            source_channel="POS_RETAIL" if is_tax_inclusive else "B2B_WHOLESALE",
            sales_channel="POS_RETAIL" if is_tax_inclusive else "B2B_WHOLESALE",
        ),
        customer_id=cust.id,
        customer_name=cust.name,
        customer_gstin="27AAACA9999Z1Z5",
        adjustments=adjustments or [],
        items=[
            CanonicalPostingLineItem(
                code=prod.code,
                name=prod.name,
                product_id=prod.id,
                quantity=quantity,
                unit_price=unit_price,
                mrp=mrp,
                gst_rate=gst_rate,
                hsn_code="6403",
                disc_pct=disc_pct,
                is_tax_inclusive=is_tax_inclusive,
            )
        ],
        tenders=[CanonicalTenderItem(tender_type="CASH", amount=Decimal("100000.00"))],
    )
    # Two-step: preview? Or bill with exact net_amount! First calculate expected net_amount cleanly via
    # posting with exact amount or inspect BillingCalculation first:
    from app.services.headless_billing import HeadlessBillingCore
    from app.services.customer_discount_policy import resolve_customer_discount_policy

    disc_policy = await resolve_customer_discount_policy(
        session,
        cust.id,
        TEST_COMPANY_ID,
        TEST_BRANCH_ID,
    )
    calc = await HeadlessBillingCore.calculate_billing(
        session=session,
        req=req,
        db_customer=cust,
        customer_discount_policy=disc_policy,
        is_interstate=False,
    )
    req.tenders = [CanonicalTenderItem(tender_type="CASH", amount=calc.net_amount)]

    res = await CanonicalSalesPostingWriter.post_sales_transaction(
        session=session,
        req=req,
        commit=True,
        authorized_transaction_mode_change=True,
    )
    inv = (
        await session.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(SalesInvoice.id == res.invoice_id)
        )
    ).scalar_one()
    return res, inv


async def _return_quantity(
    session,
    env: dict,
    inv: SalesInvoice,
    *,
    qty: Decimal,
    step_tag: str,
) -> SalesReturn:
    tenant = TenantContext(
        company_id=TEST_COMPANY_ID,
        branch_id=TEST_BRANCH_ID,
        user_id=env["user"].id,
        role=UserRole.CASHIER,
    )
    svc = SalesService(db=session, tenant_ctx=tenant)
    prod: Product = env["product"]
    inv_item = inv.items[0]
    sr_in = SalesReturnCreate(
        id=f"sr-par-{step_tag}-{uuid.uuid4().hex[:6]}",
        return_no=f"RET-PAR-{step_tag.upper()}-{uuid.uuid4().hex[:6].upper()}",
        original_invoice_id=inv.id,
        date=date.today(),
        reason="Parity Verification Return",
        refund_mode="CASH",
        status="Completed",
        tax_total=Decimal("0.00"),
        grand_total=Decimal("0.00"),
        items=[
            SalesReturnItemCreate(
                sales_invoice_item_id=inv_item.id,
                product_id=prod.id,
                code=prod.code,
                name=prod.name,
                quantity=qty,
                price=inv_item.price,
                gst_rate=inv_item.gst_rate or Decimal("0.00"),
                tax_amount=Decimal("0.00"),
                total_amount=Decimal("0.00"),
            )
        ],
    )
    return await svc.create_sales_return(sr_in)


@pytest.mark.asyncio
async def test_a_canonical_bill_then_return_tax_inclusive_never_exceeds_paid():
    """(a) Tax-inclusive canonical invoice (2 x ₹1,180 incl. 18% GST = ₹2,360 paid): full return must not exceed ₹2,360."""
    session_factory = get_company_sessionmaker(TEST_DB_NAME)
    async with session_factory() as session:
        env = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("1180.00"),
            mrp=Decimal("1180.00"),
            gst_rate=Decimal("18.00"),
        )
        res, inv = await _bill_canonical_invoice(
            session,
            env,
            quantity=Decimal("2.0000"),
            unit_price=Decimal("1180.00"),
            mrp=Decimal("1180.00"),
            gst_rate=Decimal("18.00"),
            is_tax_inclusive=True,
        )
        amount_paid = Decimal(str(res.paid_amount - res.change_amount))
        assert amount_paid == Decimal("2360.00")

        sr = await _return_quantity(session, env, inv, qty=Decimal("2.0000"), step_tag="inc")
        total_refunded = Decimal(str(sr.grand_total))
        assert total_refunded == amount_paid, (
            f"Tax-inclusive full return {total_refunded} != amount paid {amount_paid}"
        )
        assert Decimal(str(sr.tax_total)) == Decimal(str(inv.tax_total))


@pytest.mark.asyncio
async def test_b_canonical_bill_then_return_tax_exclusive_never_exceeds_paid():
    """(b) Tax-exclusive canonical invoice (2 x ₹1,000 + 18% GST = ₹2,360 paid): full return must equal ₹2,360."""
    session_factory = get_company_sessionmaker(TEST_DB_NAME)
    async with session_factory() as session:
        env = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("1000.00"),
            mrp=Decimal("1180.00"),
            gst_rate=Decimal("18.00"),
        )
        res, inv = await _bill_canonical_invoice(
            session,
            env,
            quantity=Decimal("2.0000"),
            unit_price=Decimal("1000.00"),
            mrp=Decimal("1180.00"),
            gst_rate=Decimal("18.00"),
            is_tax_inclusive=False,
        )
        amount_paid = Decimal(str(res.paid_amount - res.change_amount))
        assert amount_paid == Decimal("2360.00")

        sr = await _return_quantity(session, env, inv, qty=Decimal("2.0000"), step_tag="exc")
        total_refunded = Decimal(str(sr.grand_total))
        assert total_refunded == amount_paid, (
            f"Tax-exclusive full return {total_refunded} != amount paid {amount_paid}"
        )
        assert Decimal(str(sr.tax_total)) == Decimal(str(inv.tax_total))


@pytest.mark.asyncio
async def test_c_canonical_bill_then_return_discounted_never_exceeds_paid():
    """(c) Discounted canonical invoice (2 x ₹1,000 less 10% disc + 18% GST = ₹2,124 paid): full return must equal ₹2,124."""
    session_factory = get_company_sessionmaker(TEST_DB_NAME)
    async with session_factory() as session:
        env = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("1000.00"),
            mrp=Decimal("1180.00"),
            gst_rate=Decimal("18.00"),
            max_discount_percent=Decimal("15.00"),
        )
        res, inv = await _bill_canonical_invoice(
            session,
            env,
            quantity=Decimal("2.0000"),
            unit_price=Decimal("1000.00"),
            mrp=Decimal("1180.00"),
            gst_rate=Decimal("18.00"),
            is_tax_inclusive=False,
            disc_pct=Decimal("10.00"),
        )
        amount_paid = Decimal(str(res.paid_amount - res.change_amount))
        assert amount_paid == Decimal("2124.00")

        sr = await _return_quantity(session, env, inv, qty=Decimal("2.0000"), step_tag="disc")
        total_refunded = Decimal(str(sr.grand_total))
        assert total_refunded == amount_paid, (
            f"Discounted full return {total_refunded} != amount paid {amount_paid}"
        )
        assert Decimal(str(sr.tax_total)) == Decimal(str(inv.tax_total))


@pytest.mark.asyncio
async def test_d_canonical_bill_then_partial_returns_in_several_steps_never_exceed_paid():
    """(d) Multi-step partial returns (3 units returned 1 + 1 + 1): cumulative refunded must equal paid exactly."""
    session_factory = get_company_sessionmaker(TEST_DB_NAME)
    async with session_factory() as session:
        # Case d1: tax-exclusive with fractional tax rounding (3 x ₹2.82 + 18% GST = ₹8.46 + ₹1.52 = ₹9.98)
        env_ex = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("2.82"),
            mrp=Decimal("5.00"),
            gst_rate=Decimal("18.00"),
        )
        res_ex, inv_ex = await _bill_canonical_invoice(
            session,
            env_ex,
            quantity=Decimal("3.0000"),
            unit_price=Decimal("2.82"),
            mrp=Decimal("5.00"),
            gst_rate=Decimal("18.00"),
            is_tax_inclusive=False,
        )
        paid_ex = Decimal(str(res_ex.paid_amount - res_ex.change_amount))
        assert paid_ex == Decimal("9.98")

        ex_refunds = []
        ex_taxes = []
        for idx in range(3):
            sr_step = await _return_quantity(session, env_ex, inv_ex, qty=Decimal("1.0000"), step_tag=f"p-ex-{idx+1}")
            ex_refunds.append(Decimal(str(sr_step.grand_total)))
            ex_taxes.append(Decimal(str(sr_step.tax_total)))
        cum_ex = sum(ex_refunds, Decimal("0.00"))
        assert cum_ex == paid_ex, (
            f"Multi-step tax-exclusive partial refunds {ex_refunds} (sum={cum_ex}) != amount paid {paid_ex}"
        )
        assert sum(ex_taxes, Decimal("0.00")) == Decimal(str(inv_ex.tax_total))

        # Case d2: tax-inclusive 3 units (3 x ₹100.00 incl. 18% GST = ₹300.00) returned in 3 steps
        env_inc = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("100.00"),
            mrp=Decimal("100.00"),
            gst_rate=Decimal("18.00"),
        )
        res_inc, inv_inc = await _bill_canonical_invoice(
            session,
            env_inc,
            quantity=Decimal("3.0000"),
            unit_price=Decimal("100.00"),
            mrp=Decimal("100.00"),
            gst_rate=Decimal("18.00"),
            is_tax_inclusive=True,
        )
        paid_inc = Decimal(str(res_inc.paid_amount - res_inc.change_amount))
        assert paid_inc == Decimal("300.00")

        inc_refunds = []
        inc_taxes = []
        for idx in range(3):
            sr_step = await _return_quantity(session, env_inc, inv_inc, qty=Decimal("1.0000"), step_tag=f"p-inc-{idx+1}")
            inc_refunds.append(Decimal(str(sr_step.grand_total)))
            inc_taxes.append(Decimal(str(sr_step.tax_total)))
        cum_inc = sum(inc_refunds, Decimal("0.00"))
        assert cum_inc == paid_inc, (
            f"Multi-step tax-inclusive partial refunds {inc_refunds} (sum={cum_inc}) != amount paid {paid_inc}"
        )
        assert sum(inc_taxes, Decimal("0.00")) == Decimal(str(inv_inc.tax_total))


@pytest.mark.asyncio
async def test_e_canonical_bill_level_discount_return_exact_equality():
    """(e) Bill-level pre-tax and post-tax deductions: full return (single or multi-step) must equal amount paid."""
    session_factory = get_company_sessionmaker(TEST_DB_NAME)
    async with session_factory() as session:
        # e1: Post-tax bill-level allowance / deduction (2 x ₹590 incl. GST = ₹1,180 less ₹80 post-tax deduction = ₹1,100 paid)
        env_post = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("590.00"),
            mrp=Decimal("590.00"),
            gst_rate=Decimal("18.00"),
        )
        res_post, inv_post = await _bill_canonical_invoice(
            session,
            env_post,
            quantity=Decimal("2.0000"),
            unit_price=Decimal("590.00"),
            mrp=Decimal("590.00"),
            gst_rate=Decimal("18.00"),
            is_tax_inclusive=True,
            adjustments=[
                CanonicalAdjustmentItem(
                    code="BILL_DISC",
                    name="Bill Level Cash Allowance",
                    adjustment_type="DEDUCTION",
                    timing="POST_TAX",
                    tax_treatment="EXEMPT",
                    amount=Decimal("80.00"),
                )
            ],
        )
        paid_post = Decimal(str(res_post.paid_amount - res_post.change_amount))
        assert paid_post == Decimal("1100.00")

        step1 = await _return_quantity(session, env_post, inv_post, qty=Decimal("1.0000"), step_tag="bd-post-1")
        step2 = await _return_quantity(session, env_post, inv_post, qty=Decimal("1.0000"), step_tag="bd-post-2")
        total_post = Decimal(str(step1.grand_total)) + Decimal(str(step2.grand_total))
        assert total_post == paid_post

        # e2: Pre-tax composite deduction (2 x ₹590 incl. GST less ₹100 composite adjustment)
        env_pre = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("590.00"),
            mrp=Decimal("590.00"),
            gst_rate=Decimal("18.00"),
        )
        res_pre, inv_pre = await _bill_canonical_invoice(
            session,
            env_pre,
            quantity=Decimal("2.0000"),
            unit_price=Decimal("590.00"),
            mrp=Decimal("590.00"),
            gst_rate=Decimal("18.00"),
            is_tax_inclusive=True,
            adjustments=[
                CanonicalAdjustmentItem(
                    code="BULK_REBATE",
                    name="Pre-Tax Bill Deduction",
                    adjustment_type="DEDUCTION",
                    timing="PRE_TAX",
                    tax_treatment="COMPOSITE",
                    amount=Decimal("100.00"),
                )
            ],
        )
        paid_pre = Decimal(str(res_pre.paid_amount - res_pre.change_amount))
        assert paid_pre == Decimal("1080.00")

        sr_pre = await _return_quantity(session, env_pre, inv_pre, qty=Decimal("2.0000"), step_tag="bd-pre-full")
        assert Decimal(str(sr_pre.grand_total)) == paid_pre


@pytest.mark.asyncio
async def test_f_canonical_bill_round_off_return_exact_equality():
    """(f) Invoice round-off (fractional canonical round_off + negative/positive rounding_amount) returns exact paid total."""
    session_factory = get_company_sessionmaker(TEST_DB_NAME)
    async with session_factory() as session:
        # f1: Canonical invoice with 3-decimal post-tax deduction producing non-zero rounding_amount
        env_canon = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("500.00"),
            mrp=Decimal("500.00"),
            gst_rate=Decimal("18.00"),
        )
        res_canon, inv_canon = await _bill_canonical_invoice(
            session,
            env_canon,
            quantity=Decimal("2.0000"),
            unit_price=Decimal("500.00"),
            mrp=Decimal("500.00"),
            gst_rate=Decimal("18.00"),
            is_tax_inclusive=True,
            adjustments=[
                CanonicalAdjustmentItem(
                    code="ROUND_ADJ",
                    name="Sub-paisa Adjustment",
                    adjustment_type="DEDUCTION",
                    timing="POST_TAX",
                    tax_treatment="EXEMPT",
                    amount=Decimal("10.004"),
                )
            ],
        )
        paid_canon = Decimal(str(res_canon.paid_amount - res_canon.change_amount))
        assert res_canon.round_off != Decimal("0")
        sr_canon = await _return_quantity(session, env_canon, inv_canon, qty=Decimal("2.0000"), step_tag="rnd-canon")
        assert Decimal(str(sr_canon.grand_total)) == paid_canon

        # f2: Multi-step return on an invoice rounded to whole rupee (negative round-off: 100.35 -> 100.00 paid)
        env_neg = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("50.17"),
            mrp=Decimal("60.00"),
            gst_rate=Decimal("0.00"),
        )
        _, inv_neg = await _bill_canonical_invoice(
            session,
            env_neg,
            quantity=Decimal("2.0000"),
            unit_price=Decimal("50.17"),
            mrp=Decimal("60.00"),
            gst_rate=Decimal("0.00"),
            is_tax_inclusive=True,
        )
        # Simulate whole-rupee round-off (-0.34 -> 100.00 paid)
        inv_neg.rounding_amount = Decimal("-0.3400")
        inv_neg.grand_total = Decimal("100.00")
        inv_neg.net_amount = Decimal("100.00")
        inv_neg.paid_amount = Decimal("100.00")
        await session.commit()

        r1 = await _return_quantity(session, env_neg, inv_neg, qty=Decimal("1.0000"), step_tag="rnd-neg-1")
        r2 = await _return_quantity(session, env_neg, inv_neg, qty=Decimal("1.0000"), step_tag="rnd-neg-2")
        assert Decimal(str(r1.grand_total)) + Decimal(str(r2.grand_total)) == Decimal("100.00")

        # f3: Positive round-off (99.60 -> 100.00 paid)
        env_pos = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("49.80"),
            mrp=Decimal("60.00"),
            gst_rate=Decimal("0.00"),
        )
        _, inv_pos = await _bill_canonical_invoice(
            session,
            env_pos,
            quantity=Decimal("2.0000"),
            unit_price=Decimal("49.80"),
            mrp=Decimal("60.00"),
            gst_rate=Decimal("0.00"),
            is_tax_inclusive=True,
        )
        inv_pos.rounding_amount = Decimal("0.4000")
        inv_pos.grand_total = Decimal("100.00")
        inv_pos.net_amount = Decimal("100.00")
        inv_pos.paid_amount = Decimal("100.00")
        await session.commit()

        sr_pos = await _return_quantity(session, env_pos, inv_pos, qty=Decimal("2.0000"), step_tag="rnd-pos")
        assert Decimal(str(sr_pos.grand_total)) == Decimal("100.00")


@pytest.mark.asyncio
async def test_g_preview_sales_return_matches_create_sales_return():
    """(g) Server preview_sales_return computes identical line totals, tax_total, grand_total, and threshold check."""
    session_factory = get_company_sessionmaker(TEST_DB_NAME)
    async with session_factory() as session:
        env = await _provision_billing_and_return_env(
            session,
            unit_price=Decimal("1000.00"),
            mrp=Decimal("1180.00"),
            gst_rate=Decimal("18.00"),
            max_discount_percent=Decimal("15.00"),
        )
        _, inv = await _bill_canonical_invoice(
            session,
            env,
            quantity=Decimal("3.0000"),
            unit_price=Decimal("1000.00"),
            mrp=Decimal("1180.00"),
            gst_rate=Decimal("18.00"),
            is_tax_inclusive=False,
            disc_pct=Decimal("10.00"),
        )
        tenant = TenantContext(
            company_id=TEST_COMPANY_ID,
            branch_id=TEST_BRANCH_ID,
            user_id=env["user"].id,
            role=UserRole.CASHIER,
        )
        svc = SalesService(db=session, tenant_ctx=tenant)
        inv_item = inv.items[0]
        preview = await svc.preview_sales_return(
            inv.id,
            SalesReturnPreviewRequest(
                items=[
                    SalesReturnPreviewItem(
                        product_id=env["product"].id,
                        sales_invoice_item_id=inv_item.id,
                        quantity=Decimal("1.0000"),
                    )
                ]
            ),
        )
        sr = await _return_quantity(session, env, inv, qty=Decimal("1.0000"), step_tag="prev-1")
        assert Decimal(str(preview["grand_total"])) == Decimal(str(sr.grand_total))
        assert Decimal(str(preview["tax_total"])) == Decimal(str(sr.tax_total))
        assert len(preview["lines"]) == 1
        assert Decimal(str(preview["lines"][0]["total_amount"])) == Decimal(str(sr.items[0].total_amount))
