"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-09
Modified     : 2026-12-09
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import uuid
from decimal import Decimal

import pytest
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.deps import TenantContext
from app.api.v1.inventory import update_product
from app.api.v1.universal_import import (
    ImportCommitRequest,
    commit_universal_import,
)
from app.db.session import async_session
from app.models.inventory import Product
from app.models.item_master import Item, ItemVariant
from app.models.master_lookup import MasterType, MasterValue
from app.models.tenant import Branch, Company
from app.schemas.inventory import ProductCreate, ProductUpdate
from app.schemas.item_master import (
    ItemCreateRequest,
    ItemStyleCreateRequest,
    ItemStyleUpdateRequest,
    ItemVariantUpdateRequest,
)
from app.services.gst_governance import (
    bulk_update_gst_across_catalog,
    parse_non_blank_gst_rate,
    resolve_default_gst_rate,
)
from app.services.item import UniversalItemMasterService
from app.services.item_domain_svc import ItemDomainService


@pytest.fixture(scope="function")
async def session_factory(disposable_company_database):
    engine = create_async_engine(disposable_company_database, poolclass=NullPool)
    factory = async_sessionmaker(bind=engine, expire_on_commit=False)
    try:
        yield factory
    finally:
        await engine.dispose()


@pytest.fixture(autouse=True)
async def seed_gst_test_context(session_factory):
    master_values = {
        "brand": ["SMRITI"],
        "category": ["Footwear"],
        "color": ["BLACK", "TAN"],
        "size": ["39", "40"],
        "gender": ["MEN", "LADIES"],
        "department": ["Footwear"],
        "product_type": ["CHAPPAL"],
        "heel_type": ["FLAT"],
        "upper_material": ["SYNTHETIC"],
        "gst_rate": ["0", "5", "18", "40"],
        "uom": ["PRS"],
    }

    async def seed_values(session):
        for code, values in master_values.items():
            master_type = await session.scalar(select(MasterType).where(MasterType.code == code))
            if master_type is None:
                master_type = MasterType(code=code, label=code.title(), field_schema={})
                session.add(master_type)
                await session.flush()
            for value in values:
                existing = await session.scalar(
                    select(MasterValue).where(
                        MasterValue.master_type_id == master_type.id,
                        func.lower(MasterValue.code) == value.lower(),
                    )
                )
                if existing is None:
                    session.add(
                        MasterValue(
                            master_type_id=master_type.id,
                            company_id="COMP-001",
                            code=value,
                            name=value,
                            active=True,
                        )
                    )

    async with session_factory() as session:
        if await session.get(Company, "COMP-001") is None:
            session.add(Company(id="COMP-001", name="GST Governance Test Co", is_active=True))
            await session.flush()
        for branch_id in ("BR-001", "BR-MAIN-001"):
            if await session.get(Branch, branch_id) is None:
                session.add(
                    Branch(
                        id=branch_id,
                        company_id="COMP-001",
                        name="GST Branch",
                        code=branch_id,
                        is_active=True,
                    )
                )
                await session.flush()
        await seed_values(session)
        await session.commit()

    async with async_session() as control_session:
        await seed_values(control_session)
        await control_session.commit()


def test_gst_helper_and_schema_no_blank_defaults_to_5_or_slab():
    assert resolve_default_gst_rate(1499, 1499) == Decimal("5.00")
    assert resolve_default_gst_rate(2899, 2899) == Decimal("18.00")
    assert resolve_default_gst_rate(None, None) == Decimal("5.00")

    rate, defaulted = parse_non_blank_gst_rate("", selling_price=1200)
    assert rate == Decimal("5.00") and defaulted is True

    zero_rate, zero_defaulted = parse_non_blank_gst_rate("0", selling_price=1200)
    assert zero_rate == Decimal("0.00") and zero_defaulted is False

    with pytest.raises(ValueError):
        parse_non_blank_gst_rate("", default_when_blank=False)

    # ItemCreateRequest defaults omitted/blank tax_rate to 5.0 (not 18.0 or 0.0)
    req_omitted = ItemCreateRequest(item_name="Sample Shoe", category="Footwear")
    assert req_omitted.tax_rate == 5.0
    req_blank = ItemCreateRequest(item_name="Sample Shoe", category="Footwear", tax_rate="")
    assert req_blank.tax_rate == 5.0

    # Updates reject blank tax strings
    with pytest.raises(ValidationError):
        ItemVariantUpdateRequest(tax_rate="")
    with pytest.raises(ValidationError):
        ItemStyleUpdateRequest(tax_rate="   ")
    with pytest.raises(ValidationError):
        ProductUpdate(gst_percentage="")
    with pytest.raises(ValidationError):
        ProductCreate(code="TEST-1", name="Test", category="Footwear", mrp=999, price=999, gst_percentage="")


@pytest.mark.asyncio
async def test_create_style_and_variant_default_to_5_and_sync_across_tables(session_factory):
    suffix = uuid.uuid4().hex[:6].upper()
    style_code = f"STY-GST-{suffix}"
    sku = f"SKU-GST-{suffix}"

    async with session_factory() as session:
        style = await ItemDomainService.create_style(
            session,
            ItemStyleCreateRequest(
                style_code=style_code,
                style_name="Comfort Chappal",
                category="Footwear",
                hsn_code="64041990",
            ),
            company_id="COMP-001",
            branch_id="BR-001",
        )
        assert style.tax_rate == Decimal("5.00")

        item = await UniversalItemMasterService.create_item(
            session,
            ItemCreateRequest(
                item_code=sku,
                item_name="Comfort Chappal STD",
                category="Footwear",
                department="Footwear",
                brand="SMRITI",
                color="BLACK",
                size="39",
                gender="LADIES",
                product_type="CHAPPAL",
                heel_type="FLAT",
                upper_material="SYNTHETIC",
                hsn_code="64041990",
                mrp=1499.0,
                selling_price=1499.0,
                cost_price=700.0,
                primary_uom="PRS",
            ),
            company_id="COMP-001",
            branch_id="BR-001",
        )
        assert item.tax_rate == Decimal("5.00")

        variant = await session.scalar(
            select(ItemVariant).where(ItemVariant.item_id == item.id, ItemVariant.is_deleted.is_(False))
        )
        assert variant is not None
        assert variant.tax_rate == Decimal("5.00")

        prod = await session.scalar(
            select(Product).where(Product.item_variant_id == variant.id, Product.is_deleted.is_(False))
        )
        assert prod is not None
        assert prod.gst_percentage == Decimal("5.00")

        # Updating Product via PUT /inventory/{id} must sync back to ItemVariant and Item
        tenant_ctx = TenantContext(company_id="COMP-001", branch_id="BR-001", role="SYSADMIN", user_id="usr-1")
        await update_product(
            product_id=prod.id,
            product_in=ProductUpdate(gst_percentage=Decimal("18.00")),
            db=session,
            tenant_ctx=tenant_ctx,
        )
        await session.refresh(variant)
        await session.refresh(item)
        assert variant.tax_rate == Decimal("18.00")
        assert item.tax_rate == Decimal("18.00")


@pytest.mark.asyncio
async def test_universal_import_defaults_blank_gst_and_bulk_tool_remediates_zero(session_factory):
    suffix = uuid.uuid4().hex[:6].upper()
    fake_user = type("UserObj", (), {"id": "usr-1", "company_id": "COMP-001", "branch_id": "BR-001", "role": "SYSADMIN"})()
    tenant_ctx = TenantContext(company_id="COMP-001", branch_id="BR-001", role="SYSADMIN", user_id="usr-1")

    async with session_factory() as session:
        # 1. Strict IM-001 blocks blank GST on direct commit
        strict_res = await commit_universal_import(
            request=ImportCommitRequest(
                target="ITEM_MASTER",
                idempotency_key=f"gst-strict-{suffix}",
                import_strategy="VALID_ONLY",
                rows=[
                    {
                        "rowNumber": 1,
                        "style_code": f"IMP-BLK-{suffix}",
                        "item_name": "Blank GST Slipper",
                        "brand": "SMRITI",
                        "category": "Footwear",
                        "department": "Footwear",
                        "product_type": "CHAPPAL",
                        "gender": "LADIES",
                        "heel_type": "FLAT",
                        "upper_material": "SYNTHETIC",
                        "color": "BLACK",
                        "size": "39",
                        "sku": f"IMP-BLK-39-{suffix}",
                        "hsn_code": "64041990",
                        "uom": "PRS",
                        "mrp": 1299,
                        "selling_price": 1299,
                        "cost_price": 600,
                        "gst_percentage": "",
                    },
                ],
            ),
            db=session,
            current_user=fake_user,
            tenant=tenant_ctx,
        )
        assert strict_res["saved"] == 0
        assert strict_res["results"][0]["status"] == "FAILED_VALIDATION"
        assert "Gst Rate Percent" in strict_res["results"][0]["message"]

        # 2. When GST is filled (e.g. via Auto-Fix -> 5% / 18%), variant & product inherit exact rate (never NULL/0%)
        commit_res = await commit_universal_import(
            request=ImportCommitRequest(
                target="ITEM_MASTER",
                idempotency_key=f"gst-test-{suffix}",
                import_strategy="VALID_ONLY",
                rows=[
                    {
                        "rowNumber": 1,
                        "style_code": f"IMP-LOW-{suffix}",
                        "item_name": "Import Budget Slipper",
                        "brand": "SMRITI",
                        "category": "Footwear",
                        "department": "Footwear",
                        "product_type": "CHAPPAL",
                        "gender": "LADIES",
                        "heel_type": "FLAT",
                        "upper_material": "SYNTHETIC",
                        "color": "BLACK",
                        "size": "39",
                        "sku": f"IMP-LOW-BLK-39-{suffix}",
                        "hsn_code": "64041990",
                        "uom": "PRS",
                        "mrp": 1299,
                        "selling_price": 1299,
                        "cost_price": 600,
                        "gst_percentage": "5",
                    },
                    {
                        "rowNumber": 2,
                        "style_code": f"IMP-HIGH-{suffix}",
                        "item_name": "Import Leather Shoe",
                        "brand": "SMRITI",
                        "category": "Footwear",
                        "department": "Footwear",
                        "product_type": "CHAPPAL",
                        "gender": "MEN",
                        "heel_type": "FLAT",
                        "upper_material": "SYNTHETIC",
                        "color": "TAN",
                        "size": "40",
                        "sku": f"IMP-HIGH-TAN-40-{suffix}",
                        "hsn_code": "64041990",
                        "uom": "PRS",
                        "mrp": 2999,
                        "selling_price": 2999,
                        "cost_price": 1500,
                        "gst_percentage": "18",
                    },
                ],
            ),
            db=session,
            current_user=fake_user,
            tenant=tenant_ctx,
        )
        assert commit_res["success"] is True, commit_res
        assert commit_res["saved"] == 2, commit_res

        low_prod = await session.scalar(select(Product).where(Product.sku == f"IMP-LOW-BLK-39-{suffix}"))
        high_prod = await session.scalar(select(Product).where(Product.sku == f"IMP-HIGH-TAN-40-{suffix}"))
        assert low_prod is not None and low_prod.gst_percentage == Decimal("5.00")
        assert high_prod is not None and high_prod.gst_percentage == Decimal("18.00")

        # Seed a zero-GST record and a QUAR-* record to test bulk_update_gst_across_catalog
        zero_item = Item(
            id=f"itm-zero-{suffix}",
            company_id="COMP-001",
            branch_id="BR-001",
            item_code=f"CH-ZERO-{suffix}",
            style_code=f"CH-ZERO-{suffix}",
            item_name="Legacy Zero Footwear",
            category="Footwear",
            hsn_code="64041990",
            tax_rate=Decimal("0.00"),
            mrp=Decimal("1599.00"),
            selling_price=Decimal("1599.00"),
            status="ACTIVE",
            is_active=True,
            is_deleted=False,
        )
        quar_item = Item(
            id=f"itm-quar-{suffix}",
            company_id="COMP-001",
            branch_id="BR-001",
            item_code=f"QUAR-{suffix}",
            style_code=f"QUAR-{suffix}",
            item_name="Quarantine Item",
            category="Footwear",
            tax_rate=Decimal("0.00"),
            status="REQUIRES_REVIEW",
            is_active=True,
            is_deleted=False,
        )
        zero_var = ItemVariant(
            id=f"var-zero-{suffix}",
            company_id="COMP-001",
            branch_id="BR-001",
            item_id=zero_item.id,
            variant_sku=f"CH-ZERO-{suffix}-40",
            variant_name="Legacy Zero 40",
            tax_rate=Decimal("0.00"),
            mrp=Decimal("1599.00"),
            selling_price=Decimal("1599.00"),
            is_active=True,
            is_deleted=False,
        )
        zero_prod = Product(
            id=f"prd-zero-{suffix}",
            company_id="COMP-001",
            branch_id="BR-001",
            code=f"CH-ZERO-{suffix}-40",
            sku=f"CH-ZERO-{suffix}-40",
            name="Legacy Zero 40",
            category="Footwear",
            item_id=zero_item.id,
            item_variant_id=zero_var.id,
            mrp=Decimal("1599.00"),
            price=Decimal("1599.00"),
            gst_percentage=Decimal("0.00"),
            is_active=True,
            is_deleted=False,
        )
        session.add_all([zero_item, quar_item])
        await session.flush()
        session.add(zero_var)
        await session.flush()
        session.add(zero_prod)
        await session.flush()

        summary = await bulk_update_gst_across_catalog(
            session,
            company_id="COMP-001",
            mode="AUTO_FIX_MISSING_ZERO",
            use_price_slab=True,
        )
        await session.commit()
        assert summary["items_updated"] >= 1
        assert summary["variants_updated"] >= 1
        assert summary["products_updated"] >= 1

        await session.refresh(zero_item)
        await session.refresh(zero_var)
        await session.refresh(zero_prod)
        await session.refresh(quar_item)
        assert zero_item.tax_rate == Decimal("5.00")
        assert zero_var.tax_rate == Decimal("5.00")
        assert zero_prod.gst_percentage == Decimal("5.00")
        assert quar_item.tax_rate == Decimal("0.00")  # Quarantine preserved
