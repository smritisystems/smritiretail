"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.5.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — Phase 3 Godown Billing-Default Swap & Location Stock Matrix Tests
"""

import sys
import uuid
from decimal import Decimal
from pathlib import Path

import pytest
from sqlalchemy import delete

workspace_root = Path(__file__).resolve().parents[2]
backend_dir = workspace_root / "backend"
for p in [str(workspace_root), str(backend_dir)]:
    if p not in sys.path:
        sys.path.insert(0, p)

from app.api.deps import TenantContext  # noqa: E402
from app.api.v1.inventory_reports import stock_balance  # noqa: E402
from app.api.v1.wms import create_warehouse, update_warehouse  # noqa: E402
from app.db.session import get_company_sessionmaker  # noqa: E402
from app.models.inventory import Product, ProductBatchStock, Warehouse  # noqa: E402
from app.schemas.wms import WarehouseCreate, WarehouseUpdate  # noqa: E402


@pytest.mark.asyncio
async def test_warehouse_single_default_swap_clears_previous_default():
    """Creating/updating a second godown with is_default_for_branch=True swaps default atomically."""
    session_maker = get_company_sessionmaker("smriti_test_001")
    async with session_maker() as db:
        ctx = TenantContext(company_id="COMP-001", branch_id="BR-MAIN-001")
        tag = uuid.uuid4().hex[:6].upper()

        wh_a = await create_warehouse(
            WarehouseCreate(
                code=f"WH-A-{tag}",
                name=f"Godown A {tag}",
                branch_id="BR-MAIN-001",
                is_default_for_branch=True,
            ),
            db=db,
            tenant_ctx=ctx,
            guard=None,
        )
        assert wh_a.is_default_for_branch is True

        wh_b = await create_warehouse(
            WarehouseCreate(
                code=f"WH-B-{tag}",
                name=f"Godown B {tag}",
                branch_id="BR-MAIN-001",
                is_default_for_branch=True,
            ),
            db=db,
            tenant_ctx=ctx,
            guard=None,
        )
        assert wh_b.is_default_for_branch is True

        # Swap back to wh_a via update_warehouse without uq_warehouse_branch_default conflict
        updated_a = await update_warehouse(
            wh_a.id,
            WarehouseUpdate(is_default_for_branch=True),
            db=db,
            tenant_ctx=ctx,
            guard=None,
        )
        assert updated_a.is_default_for_branch is True

        refreshed_b = await db.get(Warehouse, wh_b.id)
        assert refreshed_b is not None
        assert refreshed_b.is_default_for_branch is False

        await db.execute(delete(Warehouse).where(Warehouse.id.in_([wh_a.id, wh_b.id])))
        await db.commit()


@pytest.mark.asyncio
async def test_stock_balance_include_locations_matrix():
    """GET /inventory-reports/balance?include_locations=true returns warehouses and per-godown qtys."""
    session_maker = get_company_sessionmaker("smriti_test_001")
    async with session_maker() as db:
        ctx = TenantContext(company_id="COMP-001", branch_id="BR-MAIN-001")
        tag = uuid.uuid4().hex[:6].upper()

        wh1 = await create_warehouse(
            WarehouseCreate(code=f"W1-{tag}", name=f"Floor {tag}", branch_id="BR-MAIN-001"),
            db=db,
            tenant_ctx=ctx,
            guard=None,
        )
        wh2 = await create_warehouse(
            WarehouseCreate(code=f"W2-{tag}", name=f"Back {tag}", branch_id="BR-MAIN-001"),
            db=db,
            tenant_ctx=ctx,
            guard=None,
        )

        prod_id = f"prod-p3-{tag.lower()}"
        prod = Product(
            id=prod_id,
            uuid=str(uuid.uuid4()),
            company_id="COMP-001",
            branch_id="BR-MAIN-001",
            code=f"MTX-{tag}",
            name=f"Matrix Item {tag}",
            category="Footwear",
            sku=f"SKU-MTX-{tag}",
            price=Decimal("500.00"),
            mrp=Decimal("600.00"),
            is_active=True,
            is_deleted=False,
        )
        db.add(prod)
        await db.flush()

        bs1 = ProductBatchStock(
            id=f"bs1-{tag.lower()}",
            uuid=str(uuid.uuid4()),
            company_id="COMP-001",
            branch_id="BR-MAIN-001",
            warehouse_id=wh1.id,
            product_id=prod_id,
            batch_no="B-01",
            quantity=Decimal("7"),
            reserved_quantity=Decimal("0"),
            damaged_quantity=Decimal("1"),
            purchase_rate=Decimal("300.00"),
            is_deleted=False,
        )
        bs2 = ProductBatchStock(
            id=f"bs2-{tag.lower()}",
            uuid=str(uuid.uuid4()),
            company_id="COMP-001",
            branch_id="BR-MAIN-001",
            warehouse_id=wh2.id,
            product_id=prod_id,
            batch_no="B-02",
            quantity=Decimal("12"),
            reserved_quantity=Decimal("0"),
            damaged_quantity=Decimal("0"),
            purchase_rate=Decimal("300.00"),
            is_deleted=False,
        )
        db.add_all([bs1, bs2])
        await db.commit()

        result = await stock_balance(
            category=None,
            warehouse=None,
            zero_stock=True,
            include_locations=True,
            tenant=ctx,
            db=db,
            current_user=None,
        )

        wh_ids = {w["id"] for w in result.get("warehouses", [])}
        assert wh1.id in wh_ids and wh2.id in wh_ids

        row = next(r for r in result["lines"] if r["product_id"] == prod_id)
        assert row["warehouse_qtys"].get(wh1.id) == 6.0
        assert row["warehouse_qtys"].get(wh2.id) == 12.0
        assert row["in_transit_qty"] == 0.0

        await db.execute(delete(ProductBatchStock).where(ProductBatchStock.product_id == prod_id))
        await db.execute(delete(Product).where(Product.id == prod_id))
        await db.execute(delete(Warehouse).where(Warehouse.id.in_([wh1.id, wh2.id])))
        await db.commit()
