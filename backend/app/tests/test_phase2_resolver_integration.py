"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.39.0
Created      : 2026-09-18
Modified     : 2026-09-18
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Phase 2 Resolver Integration Test Suite
"""

import pytest
import uuid
from decimal import Decimal
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy.pool import NullPool

from app.models.tenant import Company, Branch
from app.models.item_master import Item
from app.models.inventory import Product
from app.schemas.search import BarcodeQuickScanRequest
from app.services.search_engine import UniversalSearchEngine
from app.services.identity.engine import IdentityEngine
from app.services.identity.cache import get_identity_cache
from app.api.v1.billing_csv import _lookup_catalog


@pytest.fixture(scope="function")
def session_factory(disposable_company_database):
    engine = create_async_engine(disposable_company_database, poolclass=NullPool)
    factory = async_sessionmaker(bind=engine, expire_on_commit=False)
    yield factory


async def _seed_catalog_item(session):
    suffix = uuid.uuid4().hex[:8]
    company = Company(id=f"CMP-{suffix}", name=f"Resolver test company {suffix}", is_active=True)
    session.add(company)
    await session.flush()

    branch = Branch(
        id=f"BR-{suffix}",
        company_id=company.id,
        name=f"Resolver test branch {suffix}",
        code=f"R{suffix}".upper(),
        is_active=True,
    )
    session.add(branch)
    await session.flush()

    item_id, identity_code = await IdentityEngine.generate_identity(
        session=session,
        entity_type="ITEM",
        company_id=company.id,
        purpose="RESOLVER_INTEGRATION_TEST",
        correlation_id=suffix,
    )
    item = Item(
        id=item_id,
        company_id=company.id,
        branch_id=branch.id,
        item_code=f"ITEM-{suffix}",
        identity_code=identity_code,
        item_name="Resolver Test Shoes",
        item_type="FINISHED_GOOD",
        category="Footwear",
        primary_uom="PAIR",
        hsn_code="640411",
    )
    session.add(item)
    await session.flush()

    product = Product(
        id=f"PRD-{suffix}",
        company_id=company.id,
        branch_id=branch.id,
        item_id=item.id,
        code=f"SKU-{suffix}",
        name=item.item_name,
        barcode=f"890{suffix}",
        category=item.category,
        price=Decimal("1500.00"),
        mrp=Decimal("1500.00"),
        gst_percentage=Decimal("18.00"),
        hsn_code=item.hsn_code,
        stock=32,
        is_active=True,
        is_deleted=False,
    )
    session.add(product)
    await session.flush()
    return item, product


@pytest.mark.asyncio
async def test_governed_identity_resolution_and_quick_barcode_scan(session_factory):
    """
    Test 2.1A: Verify governed identity resolution and the barcode scan contract.
    """
    async with session_factory() as session:
        item, product = await _seed_catalog_item(session)

        identity_res = await IdentityEngine.resolve_identifier(
            session=session,
            identifier=item.identity_code,
            entity_type_hint="ITEM",
            company_id=item.company_id,
        )
        assert identity_res.found is True
        assert identity_res.canonical_id == item.id
        assert identity_res.identity_code == item.identity_code

        req = BarcodeQuickScanRequest(barcode=product.barcode)
        scan_res = await UniversalSearchEngine.quick_barcode_scan(
            session=session,
            company_id=item.company_id,
            req=req,
        )

        assert scan_res.found is True
        assert scan_res.item_id == item.id
        assert scan_res.scan_type == "LEGACY_PRODUCT"


@pytest.mark.asyncio
async def test_identity_resolver_cache_hit_on_repeat_resolution(session_factory):
    """
    Test 2.1B: Verify that resolving the same governed identity twice hits the cache.
    """
    cache = get_identity_cache()
    await cache.clear()

    async with session_factory() as session:
        item, _ = await _seed_catalog_item(session)

        stats_start = await cache.get_stats()

        res1 = await IdentityEngine.resolve_identifier(
            session=session,
            identifier=item.identity_code,
            entity_type_hint="ITEM",
            company_id=item.company_id,
        )
        assert res1.found is True

        res2 = await IdentityEngine.resolve_identifier(
            session=session,
            identifier=item.identity_code,
            entity_type_hint="ITEM",
            company_id=item.company_id,
        )
        assert res2.found is True

        stats_end = await cache.get_stats()
        assert stats_end["hits"] > stats_start["hits"]


@pytest.mark.asyncio
async def test_billing_csv_catalog_lookup_via_identity_resolver(session_factory):
    """
    Test 2.1C: Verify that _lookup_catalog resolves catalog products by barcode
    and the identity resolver resolves their governed item identity.
    """
    async with session_factory() as session:
        item, product = await _seed_catalog_item(session)
        catalog_item = await _lookup_catalog(
            db=session,
            company_id=product.company_id,
            identifier=product.barcode,
        )
        assert catalog_item is not None
        assert catalog_item["product_id"] == product.id
        assert catalog_item["barcode"] == product.barcode

        identity_res = await IdentityEngine.resolve_identifier(
            session=session,
            identifier=item.identity_code,
            entity_type_hint="ITEM",
            company_id=item.company_id,
        )
        assert identity_res.found is True
        assert identity_res.canonical_id == item.id
