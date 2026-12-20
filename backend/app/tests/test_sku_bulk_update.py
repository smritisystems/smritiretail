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
Classification: Regression & Acceptance Test Suite — Multi-Attribute SKU Bulk Update Engine
"""

import json
import uuid
from decimal import Decimal

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.deps import TenantContext
from app.api.v1.universal_import import (
    ImportCommitRequest,
    ImportPreviewRequest,
    commit_universal_import,
    preview_universal_import,
)
from app.db.session import async_session
from app.models.audit import ComplianceImmutableAuditLog
from app.models.inventory import Product
from app.models.item_master import (
    ItemBarcode,
    ItemPrice,
    ItemSalesSetting,
    ItemVariant,
)
from app.models.master_lookup import MasterType, MasterValue
from app.models.pricing import PriceBook, PriceBookEntry
from app.models.tenant import Branch, Company
from app.schemas.item_master import (
    ItemBarcodeCreateRequest,
    ItemStyleCreateRequest,
    ItemVariantCreateRequest,
)
from app.services.barcode_classification_svc import BarcodeClassificationService
from app.services.item_domain_svc import ItemDomainService
from app.services.product_resolution_service import ProductResolutionService


@pytest.fixture(scope="function")
async def session_factory(disposable_company_database):
    engine = create_async_engine(disposable_company_database, poolclass=NullPool)
    factory = async_sessionmaker(bind=engine, expire_on_commit=False)
    try:
        yield factory
    finally:
        await engine.dispose()


@pytest.fixture(autouse=True)
async def seed_bulk_update_context(session_factory):
    master_values = {
        "brand": ["SMRITI", "TATTLY"],
        "category": ["Footwear"],
        "color": ["BLACK", "TAN", "BROWN"],
        "size": ["40", "41", "42", "43"],
        "department": ["Footwear"],
        "gst_rate": ["5", "18"],
        "uom": ["PAIR"],
    }

    async def seed_values(session):
        for code, vals in master_values.items():
            mt = await session.scalar(select(MasterType).where(MasterType.code == code))
            if mt is None:
                mt = MasterType(code=code, label=code.title(), field_schema={})
                session.add(mt)
                await session.flush()
            for v in vals:
                existing = await session.scalar(
                    select(MasterValue).where(
                        MasterValue.master_type_id == mt.id,
                        func.lower(MasterValue.code) == v.lower(),
                    )
                )
                if existing is None:
                    session.add(
                        MasterValue(
                            master_type_id=mt.id,
                            company_id="COMP-001",
                            code=v,
                            name=v,
                            active=True,
                        )
                    )

    async with session_factory() as session:
        if await session.get(Company, "COMP-001") is None:
            session.add(Company(id="COMP-001", name="SKU Bulk Update Co", is_active=True))
            await session.flush()
        for br_id in ("BR-001", "BR-MAIN-001"):
            if await session.get(Branch, br_id) is None:
                session.add(
                    Branch(
                        id=br_id,
                        company_id="COMP-001",
                        name="Main Branch",
                        code=br_id,
                        is_active=True,
                    )
                )
                await session.flush()
        await seed_values(session)
        await BarcodeClassificationService.ensure_lookup_seeded(session, "COMP-001")
        await session.commit()

    async with async_session() as ctrl:
        await seed_values(ctrl)
        await ctrl.commit()


async def _seed_variant_bundle(
    session,
    *,
    company_id: str,
    style_code: str,
    sku: str,
    color: str,
    size: str,
    barcode_val: str,
    classification_code: str = "UNREGISTERED",
    mrp: Decimal = Decimal("1999.00"),
    selling_price: Decimal = Decimal("1499.00"),
    cost_price: Decimal = Decimal("800.00"),
    stock: int = 0,
    style_obj=None,
):
    if style_obj is None:
        style_obj = await ItemDomainService.create_style(
            session,
            ItemStyleCreateRequest(
                style_code=style_code,
                style_name="Catalog Update Runner",
                brand="SMRITI",
                category="Footwear",
                hsn_code="6404",
                tax_rate=5.0,
            ),
            company_id=company_id,
        )
    variant, _, _ = await ItemDomainService.create_variant(
        session,
        ItemVariantCreateRequest(
            style_id=style_obj.id,
            variant_sku=sku,
            color=color,
            size=size,
            mrp=float(mrp),
            selling_price=float(selling_price),
            cost_price=float(cost_price),
        ),
        company_id=company_id,
    )
    ip = await session.get(ItemPrice, variant.id)
    if ip is None:
        session.add(
            ItemPrice(
                item_variant_id=variant.id,
                company_id=company_id,
                branch_id="BR-MAIN-001",
                mrp=mrp,
                selling_price=selling_price,
                cost_price=cost_price,
            )
        )
    else:
        ip.mrp = mrp
        ip.selling_price = selling_price
        ip.cost_price = cost_price

    iss = await session.get(ItemSalesSetting, variant.id)
    if iss is None:
        session.add(
            ItemSalesSetting(
                item_variant_id=variant.id,
                company_id=company_id,
                branch_id="BR-MAIN-001",
                mrp=mrp,
                selling_price=selling_price,
            )
        )
    else:
        iss.mrp = mrp
        iss.selling_price = selling_price
    pb = await session.scalar(
        select(PriceBook).where(
            PriceBook.company_id == company_id,
            PriceBook.is_default.is_(True),
            PriceBook.is_deleted.is_(False),
        )
    )
    if pb is None:
        pb = PriceBook(
            id=f"pb_{uuid.uuid4().hex[:10]}",
            company_id=company_id,
            name="Default Retail",
            code=f"PB-DEF-{uuid.uuid4().hex[:6]}",
            currency="INR",
            is_default=True,
            status="ACTIVE",
        )
        session.add(pb)
        await session.flush()
    existing_pbe = await session.scalar(
        select(PriceBookEntry).where(
            PriceBookEntry.price_book_id == pb.id,
            PriceBookEntry.item_id == style_obj.id,
            PriceBookEntry.variant_id == variant.id,
            PriceBookEntry.min_quantity == Decimal("1.0000"),
        )
    )
    if existing_pbe is None:
        session.add(
            PriceBookEntry(
                id=f"pbe_{uuid.uuid4().hex[:10]}",
                company_id=company_id,
                price_book_id=pb.id,
                item_id=style_obj.id,
                variant_id=variant.id,
                min_quantity=Decimal("1.0000"),
                mrp=mrp,
                selling_price=selling_price,
                cost_price=cost_price,
            )
        )
    else:
        existing_pbe.mrp = mrp
        existing_pbe.selling_price = selling_price
        existing_pbe.cost_price = cost_price
    bc_obj = await ItemDomainService.create_barcode(
        session,
        ItemBarcodeCreateRequest(
            variant_id=variant.id,
            barcode=barcode_val,
            classification_code=classification_code,
            is_primary=True,
        ),
        company_id=company_id,
    )
    prod = Product(
        id=f"prod-{uuid.uuid4().hex[:10]}",
        company_id=company_id,
        branch_id="BR-MAIN-001",
        item_id=style_obj.id,
        item_variant_id=variant.id,
        code=sku,
        sku=sku,
        name="Catalog Update Runner",
        brand="SMRITI",
        category="Footwear",
        color=color,
        size=size,
        mrp=mrp,
        price=selling_price,
        cost_price=cost_price,
        gst_percentage=Decimal("5.00"),
        stock=stock,
        barcode=barcode_val,
    )
    session.add(prod)
    await session.flush()
    return style_obj, variant, bc_obj, prod


@pytest.mark.asyncio
async def test_barcode_first_update_syncs_all_price_stores_and_worm_audit(session_factory):
    company_id = "COMP-001"
    user_ctx = {"id": "usr-mgr-1", "username": "mgr_upd", "role": "MANAGER", "company_id": company_id, "branch_id": "BR-MAIN-001"}
    tenant_ctx = TenantContext(company_id=company_id, branch_id="BR-MAIN-001")

    async with session_factory() as session:
        tok = uuid.uuid4().hex[:6].upper()
        style, variant, bc_obj, prod = await _seed_variant_bundle(
            session,
            company_id=company_id,
            style_code=f"STY-UPD-{tok}",
            sku=f"SKU-UPD-{tok}",
            color="BLACK",
            size="40",
            barcode_val="8904551008800",
            classification_code="UNREGISTERED",
            mrp=Decimal("1999.00"),
            selling_price=Decimal("1499.00"),
            cost_price=Decimal("800.00"),
            stock=12,
        )
        await session.commit()

        # Upload Barcode + MRP + Sale Price + Cost + Color ONLY (no SKU, no style_code)
        update_rows = [
            {
                "rowNumber": 1,
                "barcode": "8904551008800",
                "mrp": 2499,
                "selling_price": 1899,
                "cost_price": 950,
                "color": "TAN",
            }
        ]
        preview = await preview_universal_import(
            request=ImportPreviewRequest(
                target="ITEM_MASTER",
                existing_match_mode="UPDATE_METADATA_AND_PRICE",
                rows=update_rows,
            ),
            db=session,
            _current_user=user_ctx,
            current_user=user_ctx,
        )
        assert preview["summary"]["status"] == "READY_FOR_IMPORT"
        assert preview["summary"]["existing_update_rows"] == 1
        row_rep = preview["reconciliation_report"][0]
        assert row_rep["action"] == "UPDATE"
        assert row_rep["reconciliation_state"] == "EXISTING_UPDATE"
        assert any("Stock warning" in w for w in row_rep["warnings"])

        diff = row_rep["update_diff"]
        assert diff["matched_by"] == "BARCODE"
        assert diff["variant_sku"] == variant.variant_sku
        by_field = {c["field"]: c for c in diff["changes"]}
        assert by_field["mrp"]["old_value"] == 1999.0 and by_field["mrp"]["new_value"] == 2499.0
        assert by_field["selling_price"]["old_value"] == 1499.0 and by_field["selling_price"]["new_value"] == 1899.0
        assert by_field["cost_price"]["old_value"] == 800.0 and by_field["cost_price"]["new_value"] == 950.0
        assert by_field["color"]["old_value"] == "BLACK" and by_field["color"]["new_value"] == "TAN"

        # Commit update
        commit_resp = await commit_universal_import(
            request=ImportCommitRequest(
                target="ITEM_MASTER",
                existing_match_mode="UPDATE_METADATA_AND_PRICE",
                idempotency_key=f"upd-key-{uuid.uuid4().hex[:8]}",
                rows=update_rows,
            ),
            db=session,
            current_user=user_ctx,
            tenant=tenant_ctx,
        )
        assert commit_resp["updated"] == 1
        assert commit_resp["created"] == 0
        assert commit_resp["saved"] == 1

        # Zero phantom variants created
        var_count = await session.scalar(
            select(func.count(ItemVariant.id)).where(ItemVariant.item_id == style.id)
        )
        assert var_count == 1

        # Barcode classification stays untouched (UNREGISTERED -> UNREGISTERED)
        await session.refresh(bc_obj)
        assert bc_obj.classification_code == "UNREGISTERED"

        # All 4 stores + PriceBookEntry updated
        await session.refresh(variant)
        await session.refresh(prod)
        ip = await session.get(ItemPrice, variant.id)
        iss = await session.get(ItemSalesSetting, variant.id)
        pbe = await session.scalar(select(PriceBookEntry).where(PriceBookEntry.variant_id == variant.id))

        assert variant.mrp == Decimal("2499.00")
        assert variant.selling_price == Decimal("1899.00")
        assert variant.cost_price == Decimal("950.00")
        assert variant.color == "TAN"
        assert variant.size == "40"  # untouched field preserved

        assert ip.mrp == Decimal("2499.00") and ip.selling_price == Decimal("1899.00") and ip.cost_price == Decimal("950.00")
        assert iss.mrp == Decimal("2499.00") and iss.selling_price == Decimal("1899.00")
        assert prod.mrp == Decimal("2499.00") and prod.price == Decimal("1899.00") and prod.cost_price == Decimal("950.00")
        assert prod.color == "TAN"
        assert pbe.mrp == Decimal("2499.00") and pbe.selling_price == Decimal("1899.00")

        # POS/Billing ProductResolutionService sees new rates cleanly
        pos_res = await ProductResolutionService.resolve(
            session=session,
            company_id=company_id,
            identifier="8904551008800",
        )
        assert pos_res.success is True
        assert pos_res.selling_price == Decimal("1899.00")
        assert pos_res.mrp == Decimal("2499.00")
        assert pos_res.color == "TAN"

        # WORM audit recorded cleanly
        audit = await session.scalar(
            select(ComplianceImmutableAuditLog).where(
                ComplianceImmutableAuditLog.company_id == company_id,
                ComplianceImmutableAuditLog.event_type == "ITEM_ATTRIBUTES_BULK_UPDATED",
                ComplianceImmutableAuditLog.entity_id == variant.id,
            )
        )
        assert audit is not None
        assert audit.worm_locked is True
        before_json = json.loads(audit.before_state_json)
        after_json = json.loads(audit.after_state_json)
        assert before_json["selling_price"] == 1499.0
        assert after_json["selling_price"] == 1899.0
        assert before_json["color"] == "BLACK"
        assert after_json["color"] == "TAN"


@pytest.mark.asyncio
async def test_variant_uniqueness_guard_and_mrp_gte_selling_validation(session_factory):
    company_id = "COMP-001"
    user_ctx = {"id": "usr-mgr-2", "username": "mgr_guard", "role": "ADMIN", "company_id": company_id, "branch_id": "BR-MAIN-001"}
    tenant_ctx = TenantContext(company_id=company_id, branch_id="BR-MAIN-001")

    async with session_factory() as session:
        tok = uuid.uuid4().hex[:6].upper()
        style, v_blk_40, _, _ = await _seed_variant_bundle(
            session,
            company_id=company_id,
            style_code=f"STY-GRD-{tok}",
            sku=f"SKU-{tok}-BLK-40",
            color="BLACK",
            size="40",
            barcode_val="8904551008794",
            mrp=Decimal("1999.00"),
            selling_price=Decimal("1499.00"),
        )
        _, v_tan_40, _, _ = await _seed_variant_bundle(
            session,
            company_id=company_id,
            style_obj=style,
            style_code=style.item_code,
            sku=f"SKU-{tok}-TAN-40",
            color="TAN",
            size="40",
            barcode_val="8904551008787",
            mrp=Decimal("1999.00"),
            selling_price=Decimal("1499.00"),
        )
        await session.commit()

        # 1) Sibling Color/Size collision + MRP < Selling Price + Margin warning rows
        rows = [
            # Row 1: tries to change BLACK/40 -> TAN/40 (collides with v_tan_40!)
            {"rowNumber": 1, "barcode": "8904551008794", "color": "TAN"},
            # Row 2: updates selling_price=2200 while existing DB MRP=1999 -> must fail MRP >= Sale Price
            {"rowNumber": 2, "barcode": "8904551008787", "selling_price": 2200},
        ]
        preview = await preview_universal_import(
            request=ImportPreviewRequest(
                target="ITEM_MASTER",
                existing_match_mode="UPDATE_METADATA_AND_PRICE",
                rows=rows,
            ),
            db=session,
            _current_user=user_ctx,
            current_user=user_ctx,
        )
        assert preview["summary"]["status"] == "VALIDATION_ISSUES_FOUND"
        assert preview["summary"]["blocking_errors"] == 2
        rep1, rep2 = preview["reconciliation_report"]
        assert rep1["action"] == "BLOCK"
        assert rep1["structured_errors"][0]["code"] == "VARIANT_COLOR_SIZE_COLLISION"
        assert rep2["action"] == "BLOCK"
        assert rep2["structured_errors"][0]["code"] == "SELLING_PRICE_EXCEEDS_MRP"

        # Commit must reject BOTH invalid rows (0 updated)
        commit_resp = await commit_universal_import(
            request=ImportCommitRequest(
                target="ITEM_MASTER",
                existing_match_mode="UPDATE_METADATA_AND_PRICE",
                import_strategy="ALL_ELIGIBLE",
                idempotency_key=f"guard-key-{uuid.uuid4().hex[:8]}",
                rows=rows,
            ),
            db=session,
            current_user=user_ctx,
            tenant=tenant_ctx,
        )
        assert commit_resp["updated"] == 0
        assert commit_resp["failed"] == 2

        await session.refresh(v_blk_40)
        await session.refresh(v_tan_40)
        assert v_blk_40.color == "BLACK"
        assert v_tan_40.selling_price == Decimal("1499.00")

        # 2) Intra-batch sibling collision: BLACK/40 -> BROWN/42 and TAN/40 -> BROWN/42 in same batch
        intra_rows = [
            {"rowNumber": 1, "sku": v_blk_40.variant_sku, "color": "BROWN", "size": "42"},
            {"rowNumber": 2, "sku": v_tan_40.variant_sku, "color": "BROWN", "size": "42"},
        ]
        intra_prev = await preview_universal_import(
            request=ImportPreviewRequest(
                target="ITEM_MASTER",
                existing_match_mode="UPDATE_METADATA_AND_PRICE",
                rows=intra_rows,
            ),
            db=session,
            _current_user=user_ctx,
            current_user=user_ctx,
        )
        r_ok, r_col = intra_prev["reconciliation_report"]
        assert r_ok["action"] == "UPDATE"
        assert r_col["action"] == "BLOCK"
        assert r_col["structured_errors"][0]["code"] == "VARIANT_COLOR_SIZE_COLLISION"
