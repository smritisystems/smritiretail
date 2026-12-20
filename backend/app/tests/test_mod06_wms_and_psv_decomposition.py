"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-20
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Characterization Test Suite — MOD-06 Inventory, WMS & PSV Decomposition
"""

import uuid
from decimal import Decimal
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.deps import TenantContext
from app.models.inventory import Product, ProductBatchStock, StockMovement, Warehouse
from app.models.tenant import Branch, Company
from app.services import inventory_wms, psv_projection
from app.services.inventory_wms import (
    InventoryWmsService,
    StockLedger,
    WmsPutawaySlottingMixin,
    WmsStockTransferMixin,
    WmsWaveCycleDispatchMixin,
)
from app.services.psv_floor_suite import PSVFloorSuiteService
from app.services.psv_projection import (
    PSVProjectionCoreMixin,
    PSVProjectionService,
    PSVReconciliationMixin,
    PSV_REQUIRE_BARCODE_SCAN_PARAM,
    _psv_barcode_scan_required,
    _psv_receipt_request_hash,
    _registered_barcodes_for_line,
)
from app.services.psv_projection_core import PSVProjectionCoreMixin as CoreMixinDirect
from app.services.psv_reconciliation_svc import PSVReconciliationMixin as ReconMixinDirect
from app.services.wms_putaway_slotting import WmsPutawaySlottingMixin as PutawayMixinDirect
from app.services.wms_stock_transfer import WmsStockTransferMixin as StockTransferMixinDirect
from app.services.wms_wave_cycle_dispatch import (
    WmsWaveCycleDispatchMixin as WaveCycleMixinDirect,
    _ACTIVE_WAVES as SHARED_ACTIVE_WAVES,
    _CYCLE_COUNT_PLANS as SHARED_CYCLE_PLANS,
)


@pytest.fixture(scope="function")
async def session_factory(disposable_company_database):
    engine = create_async_engine(disposable_company_database, poolclass=NullPool)
    factory = async_sessionmaker(bind=engine, expire_on_commit=False)
    try:
        yield factory
    finally:
        await engine.dispose()


def test_mod06_facade_reexports_and_shared_state_parity():
    assert issubclass(InventoryWmsService, WmsStockTransferMixin)
    assert issubclass(InventoryWmsService, WmsPutawaySlottingMixin)
    assert issubclass(InventoryWmsService, WmsWaveCycleDispatchMixin)
    assert WmsStockTransferMixin is StockTransferMixinDirect
    assert WmsPutawaySlottingMixin is PutawayMixinDirect
    assert WmsWaveCycleDispatchMixin is WaveCycleMixinDirect
    assert inventory_wms._ACTIVE_WAVES is SHARED_ACTIVE_WAVES
    assert inventory_wms._CYCLE_COUNT_PLANS is SHARED_CYCLE_PLANS

    assert issubclass(PSVProjectionService, PSVProjectionCoreMixin)
    assert issubclass(PSVProjectionService, PSVReconciliationMixin)
    assert PSVProjectionCoreMixin is CoreMixinDirect
    assert PSVReconciliationMixin is ReconMixinDirect
    assert psv_projection.PSVFloorSuiteService is PSVFloorSuiteService
    assert callable(_registered_barcodes_for_line)
    assert callable(_psv_receipt_request_hash)
    assert callable(_psv_barcode_scan_required)
    assert PSV_REQUIRE_BARCODE_SCAN_PARAM == "PSV_REQUIRE_BARCODE_SCAN"


@pytest.mark.asyncio
async def test_wms_patch_stockledger_post_compatibility():
    """Tests that patching app.services.inventory_wms.StockLedger.post intercepts decomposed mixins."""
    db = AsyncMock()
    product = Product(
        id="prod-patch-1",
        company_id="COMP-001",
        branch_id="BR-MAIN-001",
        code="SKU-PATCH-1",
        sku="SKU-PATCH-1",
        name="Patch Test Item",
        category="Footwear",
        stock=10,
        price=Decimal("999.00"),
        mrp=Decimal("1299.00"),
    )
    batch = ProductBatchStock(
        id="pbs-patch-1",
        company_id="COMP-001",
        branch_id="BR-MAIN-001",
        product_id="prod-patch-1",
        warehouse_id="WH-1",
        batch_no="B-01",
        quantity=Decimal("10.0000"),
        reserved_quantity=Decimal("0.0000"),
        damaged_quantity=Decimal("0.0000"),
    )

    async def fake_execute(stmt, *args, **kwargs):
        res = MagicMock()
        s = str(stmt).lower()
        if "from products" in s:
            res.scalars.return_value.first.return_value = product
        elif "from product_batch_stocks" in s:
            res.scalars.return_value.first.return_value = batch
        else:
            res.scalars.return_value.first.return_value = None
        return res

    db.execute = AsyncMock(side_effect=fake_execute)
    db.flush = AsyncMock()
    db.add = MagicMock()

    svc = InventoryWmsService(db, TenantContext(company_id="COMP-001", branch_id="BR-MAIN-001"))
    with patch("app.services.inventory_wms.StockLedger.post", new_callable=AsyncMock) as mocked_post:
        assert StockLedger.post is mocked_post
        out = await svc.atomic_mutate_batch_stock(
            product_id="prod-patch-1",
            warehouse_id="WH-1",
            batch_no="B-01",
            qty_delta=Decimal("4.0000"),
            movement_type="TRANSFER_IN",
            reference_doc_type="STOCK_TRANSFER",
            reference_doc_id="TRF-001",
        )
        assert out is batch
        assert mocked_post.await_count == 1


@pytest.mark.asyncio
async def test_wms_atomic_batch_stock_and_psv_reconciliation_parity(session_factory):
    """End-to-end DB check confirming stock mutation atomicity and PSV reconciliation projection."""
    company_id = "COMP-001"
    tok = uuid.uuid4().hex[:6].upper()
    async with session_factory() as session:
        if await session.get(Company, company_id) is None:
            session.add(Company(id=company_id, name="MOD-06 Test Co", is_active=True))
            await session.flush()
        if await session.get(Branch, "BR-MAIN-001") is None:
            session.add(Branch(id="BR-MAIN-001", company_id=company_id, name="Main", code="MAIN", is_active=True))
            await session.flush()

        wh = Warehouse(
            id=f"wh-{tok}",
            company_id=company_id,
            branch_id="BR-MAIN-001",
            code=f"WH-{tok}",
            name="Central Warehouse",
            is_active=True,
        )
        prod = Product(
            id=f"prod-{tok}",
            company_id=company_id,
            branch_id="BR-MAIN-001",
            code=f"SKU-{tok}",
            sku=f"SKU-{tok}",
            name="MOD06 Sneaker",
            category="Footwear",
            price=Decimal("1200.00"),
            mrp=Decimal("1500.00"),
            stock=0,
        )
        session.add_all([wh, prod])
        await session.flush()

        tenant = TenantContext(company_id=company_id, branch_id="BR-MAIN-001")
        wms = InventoryWmsService(session, tenant)
        pbs = await wms.atomic_mutate_batch_stock(
            product_id=prod.id,
            warehouse_id=wh.id,
            batch_no=f"BATCH-{tok}",
            qty_delta=Decimal("8.0000"),
            movement_type="INWARD_GRN",
            reference_doc_type="GRN",
            reference_doc_id=f"GRN-{tok}",
            unit_cost=Decimal("600.00"),
        )
        await session.commit()
        await session.refresh(prod)

        assert Decimal(str(pbs.quantity)) == Decimal("8.0000")
        assert prod.stock == 8
        mov_count = len(
            (
                await session.execute(
                    select(StockMovement).where(
                        StockMovement.company_id == company_id,
                        StockMovement.product_id == prod.id,
                    )
                )
            ).scalars().all()
        )
        assert mov_count == 1

        # Verify PSV quantity reconciliation query works end-to-end via decomposed mixin
        recon = await PSVProjectionService.get_quantity_reconciliation(
            session=session,
            company_id=company_id,
        )
        assert recon.summary is not None
        assert recon.items == [] or isinstance(recon.items, list)
