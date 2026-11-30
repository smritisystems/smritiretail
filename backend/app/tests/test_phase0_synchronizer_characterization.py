"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.99.1
Created      : 2026-10-21
Modified     : 2026-10-21
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Phase 0 Characterization Tests for Stock Synchronizer Side-Effects
"""

import uuid
from decimal import Decimal
import pytest
from sqlalchemy import select, update

from app.api.deps import TenantContext
from app.models.tenant import Company, Branch
from app.models.inventory import Product, StockMovement, Warehouse
from app.services.sales_stock_authority import SalesStockAuthority
from app.services.stock_synchronizer import StockSynchronizer
from app.services.stock_ledger import StockLedger

pytestmark = pytest.mark.asyncio


async def _setup_char_env(db_session, suffix: str):
    comp = Company(
        id=f"comp-char-{suffix}",
        name=f"Char Co {suffix}",
        gst_number="27ABCDE1234F1Z5",
        is_active=True,
    )
    branch = Branch(
        id=f"br-char-{suffix}",
        company_id=comp.id,
        name=f"Branch {suffix}",
        code=f"BR-{suffix}",
        is_active=True,
    )
    db_session.add_all([comp, branch])
    await db_session.flush()

    warehouse = Warehouse(
        id=f"wh-char-{suffix}",
        company_id=comp.id,
        branch_id=branch.id,
        code=f"WH-{suffix}",
        name=f"Warehouse {suffix}",
        is_active=True,
    )
    db_session.add(warehouse)
    await db_session.flush()

    tenant_ctx = TenantContext(
        company_id=comp.id,
        branch_id=branch.id,
        role="admin",
    )
    return comp, branch, warehouse, tenant_ctx


async def test_characterization_case_a_opening_stock_then_sale(db_session):
    """
    A formal opening balance of 10 followed by a sale of 4 leaves 6 in the ledger and cache.
    """
    suffix = uuid.uuid4().hex[:6]
    comp, branch, warehouse, tenant_ctx = await _setup_char_env(db_session, suffix)

    # 1. Product initialized with the stock represented by an explicit opening movement.
    prod = Product(
        id=f"prod-char-a-{suffix}",
        company_id=comp.id,
        branch_id=branch.id,
        code=f"SKU-A-{suffix}",
        barcode=f"BAR-A-{suffix}",
        name=f"Product A {suffix}",
        category="General",
        price=Decimal("100.00"),
        mrp=Decimal("100.00"),
        cost_price=Decimal("60.00"),
        stock=10,  # Legacy or direct setting
        tracking_mode="Normal",
        is_active=True,
    )
    db_session.add(prod)
    await db_session.flush()
    await StockLedger.post_admin_opening_stock(
        db_session,
        company_id=comp.id,
        product_id=prod.id,
        quantity=Decimal("10.00"),
        reason="Phase 0 case A fixture opening stock",
        warehouse_id=warehouse.id,
        user_id="TEST",
    )
    await db_session.commit()

    # Pre-condition check: one authoritative opening movement.
    pre_moves = (
        await db_session.execute(
            select(StockMovement).where(StockMovement.product_id == prod.id)
        )
    ).scalars().all()
    assert len(pre_moves) == 1
    assert pre_moves[0].movement_type == "OPENING_STOCK"

    # 2. Record sale of 4 through SalesStockAuthority
    items = [
        {
            "product_id": prod.id,
            "quantity": 4,
            "unit_price": 100.0,
            "discount_amount": 0.0,
            "tax_amount": 0.0,
        }
    ]
    inv_id = f"inv-{suffix}"
    inv_no = f"INV-{suffix}"

    movements = await SalesStockAuthority.record_outward_sale(
        session=db_session,
        tenant_ctx=tenant_ctx,
        invoice_id=inv_id,
        invoice_no=inv_no,
        items=items,
        warehouse_id=warehouse.id,
        user_id="U-CHAR",
        allow_negative_stock=True,
    )
    await db_session.commit()

    # 3. Inspect movements and product stock
    all_moves = (
        await db_session.execute(
            select(StockMovement)
            .where(StockMovement.product_id == prod.id)
            .order_by(StockMovement.created_at.asc(), StockMovement.id.asc())
        )
    ).scalars().all()

    fresh_prod = (
        await db_session.execute(
            select(Product).where(Product.id == prod.id)
        )
    ).scalar_one()

    print("\n--- CHARACTERIZATION CASE A RESULTS ---")
    print(f"Product Stock: {fresh_prod.stock}")
    print(f"Movement Count: {len(all_moves)}")
    for m in all_moves:
        print(f"  Movement ID={m.id}, Type={m.movement_type}, Qty={m.quantity}, RefDoc={m.reference_doc_type}:{m.reference_doc_id}")

    # Calculations
    opening_moves = [m for m in all_moves if m.movement_type == "OPENING_STOCK"]
    sale_moves = [m for m in all_moves if m.movement_type == "OUTWARD_SALE"]

    assert len(opening_moves) == 1
    assert opening_moves[0].quantity == Decimal("10")
    assert len(sale_moves) == 1
    # SalesStockAuthority stores -4 or 4 depending on convention
    assert abs(sale_moves[0].quantity) == Decimal("4")
    assert fresh_prod.stock == 6

    # Ledger balance: opening (+10) minus sale (4) = 6
    ledger_balance = Decimal(str(fresh_prod.stock))
    assert ledger_balance == Decimal("6")


async def test_characterization_case_b_hand_drift_is_not_copied_to_ledger(db_session):
    """
    A product whose cache was drifted upward by hand must be reconciled to the empty ledger,
    not copied into it as an unaudited opening balance.
    """
    suffix = uuid.uuid4().hex[:6]
    comp, branch, warehouse, tenant_ctx = await _setup_char_env(db_session, suffix)

    # 1. Product created with stock=0 and NO ledger rows
    prod = Product(
        id=f"prod-char-b-{suffix}",
        company_id=comp.id,
        branch_id=branch.id,
        code=f"SKU-B-{suffix}",
        barcode=f"BAR-B-{suffix}",
        name=f"Product B {suffix}",
        category="General",
        price=Decimal("100.00"),
        mrp=Decimal("100.00"),
        cost_price=Decimal("60.00"),
        stock=0,
        tracking_mode="Normal",
        is_active=True,
    )
    db_session.add(prod)
    await db_session.commit()

    # 2. Hand drift upward: directly update products.stock to 50 without any ledger entry
    await db_session.execute(
        update(Product)
        .where(Product.id == prod.id)
        .values(stock=50)
    )
    await db_session.commit()

    # Pre-condition check: zero movement rows, stock=50
    pre_moves = (
        await db_session.execute(
            select(StockMovement).where(StockMovement.product_id == prod.id)
        )
    ).scalars().all()
    assert len(pre_moves) == 0, "Pre-condition failed: expected 0 ledger rows"

    fresh_prod_pre = (
        await db_session.execute(
            select(Product).where(Product.id == prod.id)
        )
    ).scalar_one()
    assert fresh_prod_pre.stock == 50

    # 3. Call StockSynchronizer.sync_product_stock_cache.
    sync_result = await StockSynchronizer.sync_product_stock_cache(
        session=db_session,
        product_id=prod.id,
        company_id=comp.id,
    )
    await db_session.commit()

    # 4. Inspect movements created
    all_moves = (
        await db_session.execute(
            select(StockMovement)
            .where(StockMovement.product_id == prod.id)
        )
    ).scalars().all()

    fresh_prod_post = (
        await db_session.execute(
            select(Product).where(Product.id == prod.id)
        )
    ).scalar_one()

    print("\n--- CHARACTERIZATION CASE B RESULTS ---")
    print(f"Product Stock before sync: 50, after sync: {fresh_prod_post.stock}")
    print(f"Sync Result: {sync_result}")
    print(f"Movement Count: {len(all_moves)}")
    for m in all_moves:
        print(f"  Movement ID={m.id}, Type={m.movement_type}, Qty={m.quantity}, RefDoc={m.reference_doc_type}:{m.reference_doc_id}, Remarks={m.remarks}")

    assert len(all_moves) == 0
    assert fresh_prod_post.stock == 0


async def test_formal_opening_stock_before_sale_must_equal_six(db_session):
    """
    A product with an opening balance of 10 and a sale of 4 must finish at 6.
    """
    suffix = uuid.uuid4().hex[:6]
    comp, branch, warehouse, tenant_ctx = await _setup_char_env(db_session, suffix)

    # 1. Product created with stock=10 and a formal opening ledger movement.
    prod = Product(
        id=f"prod-fail-{suffix}",
        company_id=comp.id,
        branch_id=branch.id,
        code=f"SKU-FAIL-{suffix}",
        barcode=f"BAR-FAIL-{suffix}",
        name=f"Product Fail {suffix}",
        category="General",
        price=Decimal("100.00"),
        mrp=Decimal("100.00"),
        cost_price=Decimal("60.00"),
        stock=10,
        tracking_mode="Normal",
        is_active=True,
    )
    db_session.add(prod)
    await db_session.flush()
    await StockLedger.post_admin_opening_stock(
        db_session,
        company_id=comp.id,
        product_id=prod.id,
        quantity=Decimal("10.00"),
        reason="Phase 0 final balance fixture opening stock",
        warehouse_id=warehouse.id,
        user_id="TEST",
    )
    await db_session.commit()

    # Pre-condition: one opening movement.
    pre_moves = (
        await db_session.execute(
            select(StockMovement).where(StockMovement.product_id == prod.id)
        )
    ).scalars().all()
    assert len(pre_moves) == 1
    assert pre_moves[0].movement_type == "OPENING_STOCK"

    # 2. Record sale of 4 through SalesStockAuthority
    items = [
        {
            "product_id": prod.id,
            "quantity": 4,
            "unit_price": 100.0,
            "discount_amount": 0.0,
            "tax_amount": 0.0,
        }
    ]
    inv_id = f"inv-fail-{suffix}"
    inv_no = f"INV-FAIL-{suffix}"

    await SalesStockAuthority.record_outward_sale(
        session=db_session,
        tenant_ctx=tenant_ctx,
        invoice_id=inv_id,
        invoice_no=inv_no,
        items=items,
        warehouse_id=warehouse.id,
        user_id="U-CHAR",
        allow_negative_stock=True,
    )
    await db_session.commit()

    fresh_prod = (
        await db_session.execute(
            select(Product).where(Product.id == prod.id)
        )
    ).scalar_one()

    # Ledger balance: opening 10 minus sale 4.
    assert fresh_prod.stock == 6, f"Expected final stock=6, got {fresh_prod.stock}"
