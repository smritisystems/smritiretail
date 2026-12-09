"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.1.0
Created      : 2026-12-09
Modified     : 2026-12-09
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Regression Test Suite — System Lookup Barcode Classification & Strict GS1 Mapping
"""

import uuid
import pytest
from decimal import Decimal
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker
from sqlalchemy.pool import NullPool

from app.api.deps import TenantContext
from app.api.v1.inventory import _serialize_products_with_barcodes
from app.api.v1.universal_import import (
    ImportCommitRequest,
    ImportPreviewRequest,
    commit_universal_import,
    preview_universal_import,
)
from app.db.session import async_session
from app.models.inventory import Product
from app.models.item_master import Item, ItemBarcode, ItemVariant
from app.models.master_lookup import MasterType, MasterValue
from app.models.tenant import Branch, Company
from app.schemas.item_master import (
    ItemBarcodeCreateRequest,
    ItemStyleCreateRequest,
    ItemVariantCreateRequest,
)
from app.services.barcode_classification_svc import BarcodeClassificationService
from app.services.item_domain_svc import BusinessLogicError, ItemDomainService


@pytest.fixture(scope="function")
async def session_factory(disposable_company_database):
    engine = create_async_engine(disposable_company_database, poolclass=NullPool)
    factory = async_sessionmaker(bind=engine, expire_on_commit=False)
    try:
        yield factory
    finally:
        await engine.dispose()


@pytest.fixture(autouse=True)
async def seed_barcode_classification_context(session_factory):
    master_values = {
        "brand": ["SMRITI"],
        "category": ["Footwear"],
        "color": ["BLACK", "TAN"],
        "size": ["38", "39", "40", "41", "42"],
        "gender": ["MEN", "LADIES"],
        "department": ["Footwear"],
        "product_type": ["CHAPPAL", "DERBY"],
        "heel_type": ["FLAT"],
        "upper_material": ["SYNTHETIC", "LEATHER"],
        "outsole_material": ["PU"],
        "purchase_class": ["SIS"],
        "design_attribute": ["CROSS"],
        "gst_rate": ["5", "12", "18"],
        "uom": ["PAIR"],
    }

    async def seed_values(session):
        for code, values in master_values.items():
            master_type = await session.scalar(
                select(MasterType).where(MasterType.code == code)
            )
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
            session.add(Company(id="COMP-001", name="Barcode Test Company", is_active=True))
            await session.flush()
        for branch_id in ("BR-001", "BR-MAIN-001"):
            if await session.get(Branch, branch_id) is None:
                session.add(
                    Branch(
                        id=branch_id,
                        company_id="COMP-001",
                        name="Barcode Test Branch",
                        code=branch_id,
                        is_active=True,
                    )
                )
                await session.flush()
        await seed_values(session)
        await BarcodeClassificationService.ensure_lookup_seeded(session, "COMP-001")
        await session.commit()

    async with async_session() as control_session:
        await seed_values(control_session)
        await control_session.commit()


@pytest.mark.asyncio
async def test_barcode_classification_lookup_and_case_normalization(session_factory):
    """Verify System Lookup `barcode_classification` seeds GS1/UNREGISTERED/EAN and normalizes case."""
    async with session_factory() as session:
        options = await BarcodeClassificationService.list_classifications(session, "COMP-001")
        codes = {o["code"] for o in options}
        assert {"GS1", "UNREGISTERED", "EAN"}.issubset(codes)

        for raw, expected in [
            ("gs1", "GS1"),
            ("GS1", "GS1"),
            ("Gs1", "GS1"),
            ("unregistered", "UNREGISTERED"),
            ("UnRegistered", "UNREGISTERED"),
            ("ean", "EAN"),
            ("EAN-13", "EAN"),
        ]:
            code, val_id, _ = await BarcodeClassificationService.resolve_classification(
                session, raw, company_id="COMP-001"
            )
            assert code == expected
            assert val_id is not None

        with pytest.raises(ValueError, match="Unsupported barcode classification"):
            await BarcodeClassificationService.resolve_classification(
                session, "UNKNOWN_TYPE", company_id="COMP-001"
            )


@pytest.mark.asyncio
async def test_variant_one_active_gs1_and_multiple_ean_unregistered(session_factory):
    """
    Verify:
    - At most 1 active GS1 barcode per variant
    - Multiple UNREGISTERED and EAN barcodes allowed on the same variant
    - Case-insensitive uniqueness across company
    - Soft deleting GS1 allows assigning a new GS1 barcode to that variant
    """
    company_id = "COMP-001"
    async with session_factory() as session:
        style = await ItemDomainService.create_style(
            session,
            ItemStyleCreateRequest(
                style_code=f"ART-GS1-{uuid.uuid4().hex[:6].upper()}",
                style_name="GS1 Classified Shoe",
                category="Footwear",
                department="Footwear",
                brand="SMRITI",
                tax_rate=12.0,
                hsn_code="6404",
            ),
            company_id=company_id,
        )
        variant, _, _ = await ItemDomainService.create_variant(
            session,
            ItemVariantCreateRequest(
                style_id=style.id,
                variant_sku=f"SKU-GS1-{uuid.uuid4().hex[:6].upper()}",
                color="BLACK",
                size="40",
                mrp=1999.0,
                selling_price=1699.0,
                cost_price=950.0,
            ),
            company_id=company_id,
        )

        # 1st GS1 succeeds (lowercase alias input)
        gs1_row = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="8901234567890",
                classification_code="gs1",
                is_primary=True,
            ),
            company_id=company_id,
        )
        assert gs1_row.classification_code == "GS1"

        # 2nd active GS1 on same variant must be rejected
        with pytest.raises(BusinessLogicError, match="already has an active GS1 barcode"):
            await ItemDomainService.create_barcode(
                session,
                ItemBarcodeCreateRequest(
                    variant_id=variant.id,
                    barcode="8901234567999",
                    classification_code="GS1",
                ),
                company_id=company_id,
            )

        # Multiple UNREGISTERED & multiple EAN allowed on same variant
        u1 = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="INT-SKU-01",
                classification_code="unregistered",
            ),
            company_id=company_id,
        )
        u2 = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="INT-SKU-02",
                classification_code="Unregistered",
            ),
            company_id=company_id,
        )
        e1 = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="4006381333931",
                classification_code="ean",
            ),
            company_id=company_id,
        )
        e2 = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="4006381333948",
                classification_code="EAN",
            ),
            company_id=company_id,
        )
        assert {u1.classification_code, u2.classification_code} == {"UNREGISTERED"}
        assert {e1.classification_code, e2.classification_code} == {"EAN"}

        # Case-insensitive duplicate rejection
        with pytest.raises(BusinessLogicError, match="already registered"):
            await ItemDomainService.create_barcode(
                session,
                ItemBarcodeCreateRequest(
                    variant_id=variant.id,
                    barcode="int-sku-01",
                    classification_code="UNREGISTERED",
                ),
                company_id=company_id,
            )

        # Delete GS1 and verify replacement GS1 can now be assigned
        await ItemDomainService.delete_barcode(session, gs1_row.id, company_id=company_id)
        replacement_gs1 = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="8901234567999",
                classification_code="GS1",
            ),
            company_id=company_id,
        )
        assert replacement_gs1.classification_code == "GS1"
        assert replacement_gs1.barcode == "8901234567999"


@pytest.mark.asyncio
async def test_legacy_13_digit_barcode_never_auto_promoted_to_gs1(session_factory):
    """
    A valid 13-digit EAN/check-digit barcode stored as EAN or UNREGISTERED
    MUST NOT be auto-promoted to `gs1_barcode` on Inventory/Product projection.
    """
    company_id = "COMP-001"
    async with session_factory() as session:
        style = await ItemDomainService.create_style(
            session,
            ItemStyleCreateRequest(
                style_code=f"ART-EAN-{uuid.uuid4().hex[:6].upper()}",
                style_name="EAN Only Shoe",
                category="Footwear",
                department="Footwear",
                brand="SMRITI",
                tax_rate=18.0,
                hsn_code="6404",
            ),
            company_id=company_id,
        )
        variant, _, _ = await ItemDomainService.create_variant(
            session,
            ItemVariantCreateRequest(
                style_id=style.id,
                color="TAN",
                size="41",
                mrp=2499.0,
                selling_price=2199.0,
                cost_price=1100.0,
                primary_barcode="8901030895264",
                primary_barcode_classification="EAN",
            ),
            company_id=company_id,
        )

        # Ensure matching legacy Product projection exists with primary_barcode in `barcode` column
        prod = await session.scalar(select(Product).where(Product.item_variant_id == variant.id))
        if prod is None:
            prod = Product(
                id=str(uuid.uuid4()),
                company_id=company_id,
                branch_id="BR-001",
                item_id=style.id,
                item_variant_id=variant.id,
                code=variant.variant_sku,
                name="EAN Only Shoe",
                price=Decimal("2199.00"),
                cost_price=Decimal("1100.00"),
                mrp=Decimal("2499.00"),
                barcode="8901030895264",
                brand="SMRITI",
                style_code=style.item_code,
                color="TAN",
                size="41",
                stock=0,
                category="Footwear",
            )
            session.add(prod)
            await session.flush()

        serialized_before = await _serialize_products_with_barcodes(session, company_id, [prod])
        assert len(serialized_before) == 1
        assert serialized_before[0].barcode == "8901030895264"
        assert serialized_before[0].gs1_barcode is None
        assert any(
            b.barcode == "8901030895264" and b.classification_code == "EAN"
            for b in serialized_before[0].barcodes
        )

        # Assigning a verified GS1 barcode now surfaces ONLY that barcode as `gs1_barcode`
        await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="8909998887771",
                classification_code="GS1",
            ),
            company_id=company_id,
        )
        serialized_after = await _serialize_products_with_barcodes(session, company_id, [prod])
        assert serialized_after[0].gs1_barcode == "8909998887771"
        assert {b.classification_code for b in serialized_after[0].barcodes} == {"EAN", "GS1"}


@pytest.mark.asyncio
async def test_universal_import_3col_and_1col_classified_barcodes(session_factory):
    """Verify both 3-column wide import (comma-separated multi) and 1-column + classification dropdown."""
    company_id = "COMP-001"
    tenant = TenantContext(company_id=company_id, branch_id="BR-001")
    user = {"company_id": company_id, "branch_id": "BR-001", "id": "usr-test-bc-import"}
    tok = uuid.uuid4().hex[:6].upper()
    num_tok = str(int(uuid.uuid4().int % 90000000) + 10000000)
    gs1_val = f"8901{num_tok}1"
    ean_val = f"4006{num_tok}2"

    rows = [
        {
            "rowNumber": 1,
            "style_code": f"ART-3COL-{tok}",
            "sku": f"SKU-3COL-{tok}",
            "item_name": "Wide 3Col Shoe",
            "brand": "SMRITI",
            "department": "Footwear",
            "category": "Footwear",
            "color": "BLACK",
            "size": "42",
            "gender": "MEN",
            "product_type": "DERBY",
            "heel_type": "FLAT",
            "upper_material": "LEATHER",
            "uom": "PAIR",
            "gs1_barcode": gs1_val,
            "unregistered_barcode": f"INT-{tok}-A, INT-{tok}-B",
            "ean_barcode": ean_val,
            "mrp": 2999,
            "sellingPrice": 2499,
            "costPrice": 1200,
            "tax_rate": 18,
            "hsn": "6403",
        },
        {
            "rowNumber": 2,
            "style_code": f"ART-1COL-{tok}",
            "sku": f"SKU-1COL-{tok}",
            "item_name": "Single Col Classified Shoe",
            "brand": "SMRITI",
            "department": "Footwear",
            "category": "Footwear",
            "color": "TAN",
            "size": "39",
            "gender": "LADIES",
            "product_type": "CHAPPAL",
            "heel_type": "FLAT",
            "upper_material": "SYNTHETIC",
            "uom": "PAIR",
            "barcode": f"INT-1C-{tok}",
            "barcode_classification": "unregistered",
            "mrp": 1499,
            "sellingPrice": 1299,
            "costPrice": 600,
            "tax_rate": 5,
            "hsn": "6404",
        },
        {
            "rowNumber": 3,
            "style_code": f"ART-BAD-{tok}",
            "item_name": "Invalid Class Shoe",
            "brand": "SMRITI",
            "department": "Footwear",
            "category": "Footwear",
            "color": "BLACK",
            "size": "38",
            "barcode": f"BAD-{tok}",
            "barcode_classification": "BOGUS_TYPE",
            "mrp": 1000,
            "sellingPrice": 900,
            "tax_rate": 12,
            "hsn": "6404",
        },
    ]

    async with session_factory() as session:
        preview = await preview_universal_import(
            request=ImportPreviewRequest(target="ITEM_MASTER", rows=rows),
            db=session,
            _current_user=user,
            current_user=user,
        )
        assert preview["summary"]["valid_rows"] == 2
        assert preview["summary"]["blocking_errors"] >= 1
        assert preview["reconciliation_report"][2]["status"] == "INVALID"

        commit_resp = await commit_universal_import(
            request=ImportCommitRequest(
                target="ITEM_MASTER",
                rows=rows[:2],
                idempotency_key=f"bc-cls-commit-{tok}",
                import_strategy="VALID_ONLY",
            ),
            db=session,
            current_user=user,
            tenant=tenant,
        )
        assert commit_resp["success"] is True
        assert commit_resp["saved"] == 2

        item_3col = await session.scalar(
            select(Item).where(Item.company_id == company_id, Item.item_code == f"ART-3COL-{tok}")
        )
        assert item_3col is not None
        var_3col = await session.scalar(select(ItemVariant).where(ItemVariant.item_id == item_3col.id))
        barcodes_3col = (
            await session.execute(
                select(ItemBarcode).where(
                    ItemBarcode.variant_id == var_3col.id,
                    ItemBarcode.is_deleted.is_(False),
                )
            )
        ).scalars().all()
        by_cls_3col = {}
        for bc in barcodes_3col:
            by_cls_3col.setdefault(bc.classification_code, []).append(bc.barcode)
        assert by_cls_3col["GS1"] == [gs1_val]
        assert set(by_cls_3col["UNREGISTERED"]) == {f"INT-{tok}-A", f"INT-{tok}-B"}
        assert by_cls_3col["EAN"] == [ean_val]

        item_1col = await session.scalar(
            select(Item).where(Item.company_id == company_id, Item.item_code == f"ART-1COL-{tok}")
        )
        var_1col = await session.scalar(select(ItemVariant).where(ItemVariant.item_id == item_1col.id))
        barcodes_1col = (
            await session.execute(
                select(ItemBarcode).where(
                    ItemBarcode.variant_id == var_1col.id,
                    ItemBarcode.is_deleted.is_(False),
                )
            )
        ).scalars().all()
        assert len(barcodes_1col) == 1
        assert barcodes_1col[0].classification_code == "UNREGISTERED"
        assert barcodes_1col[0].barcode == f"INT-1C-{tok}"

        prods = (
            await session.execute(
                select(Product).where(Product.item_variant_id.in_([var_3col.id, var_1col.id]))
            )
        ).scalars().all()
        serialized = await _serialize_products_with_barcodes(session, company_id, prods)
        by_var = {s.item_variant_id: s for s in serialized}
        assert by_var[var_3col.id].gs1_barcode == gs1_val
        assert by_var[var_1col.id].gs1_barcode is None


@pytest.mark.asyncio
async def test_import_preview_rejects_conflicting_gs1_and_case_insensitive_secondary_conflict(session_factory):
    """
    QA Edge Case 1:
    - Comma-separated multiple GS1 barcodes in one cell fail preview cleanly
    - Two rows targeting the same variant/SKU with different GS1 barcodes fail preview cleanly
    - A 3-col row with an EAN/UNREGISTERED barcode matching an existing DB barcode in different casing
      (e.g. 'int-case-99' vs 'INT-CASE-99') is caught in preview (EXISTING_CONFLICT)
    - commit_universal_import returns row-level FAILED_VALIDATION rather than HTTP 500 IntegrityError
    """
    company_id = "COMP-001"
    tenant = TenantContext(company_id=company_id, branch_id="BR-001")
    user = {"company_id": company_id, "branch_id": "BR-001", "id": "usr-test-qa-edge1"}
    tok = uuid.uuid4().hex[:6].upper()
    num_tok = str(int(uuid.uuid4().int % 90000000) + 10000000)

    async with session_factory() as session:
        # Seed an existing SKU + active GS1 + case-sensitive UNREGISTERED barcode
        style = await ItemDomainService.create_style(
            session,
            ItemStyleCreateRequest(
                style_code=f"ART-EXIST-{tok}",
                style_name="Existing QA Shoe",
                category="Footwear",
                department="Footwear",
                brand="SMRITI",
                tax_rate=12.0,
                hsn_code="6404",
            ),
            company_id=company_id,
        )
        exist_var, _, _ = await ItemDomainService.create_variant(
            session,
            ItemVariantCreateRequest(
                style_id=style.id,
                variant_sku=f"SKU-EXIST-{tok}",
                color="BLACK",
                size="40",
                mrp=1999.0,
                selling_price=1699.0,
                cost_price=950.0,
            ),
            company_id=company_id,
        )
        await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=exist_var.id,
                barcode=f"INT-CASE-{tok}",
                classification_code="UNREGISTERED",
            ),
            company_id=company_id,
        )
        await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=exist_var.id,
                barcode=f"8902{num_tok}1",
                classification_code="GS1",
            ),
            company_id=company_id,
        )
        await session.commit()

        preview_rows = [
            # Row 1: Comma-separated dual GS1 in one row
            {
                "rowNumber": 1,
                "style_code": f"ART-DUALGS1-{tok}",
                "sku": f"SKU-DUALGS1-{tok}",
                "item_name": "Dual GS1 Row",
                "brand": "SMRITI",
                "department": "Footwear",
                "category": "Footwear",
                "color": "BLACK",
                "size": "40",
                "gs1_barcode": f"8903{num_tok}1, 8903{num_tok}2",
                "mrp": 1500,
                "sellingPrice": 1200,
                "tax_rate": 12,
                "hsn": "6404",
            },
            # Row 2 & Row 3: Two rows targeting same SKU with conflicting GS1 barcodes
            {
                "rowNumber": 2,
                "style_code": f"ART-SAME-{tok}",
                "sku": f"SKU-SAME-{tok}",
                "item_name": "Same Variant Row 1",
                "brand": "SMRITI",
                "department": "Footwear",
                "category": "Footwear",
                "color": "BLACK",
                "size": "41",
                "gender": "MEN",
                "product_type": "DERBY",
                "heel_type": "FLAT",
                "upper_material": "LEATHER",
                "uom": "PAIR",
                "gs1_barcode": f"8904{num_tok}1",
                "mrp": 2500,
                "sellingPrice": 2200,
                "costPrice": 1100,
                "tax_rate": 12,
                "hsn": "6404",
            },
            {
                "rowNumber": 3,
                "style_code": f"ART-SAME-{tok}",
                "sku": f"SKU-SAME-{tok}",
                "item_name": "Same Variant Row 2 Conflicting GS1",
                "brand": "SMRITI",
                "department": "Footwear",
                "category": "Footwear",
                "color": "BLACK",
                "size": "41",
                "gender": "MEN",
                "product_type": "DERBY",
                "heel_type": "FLAT",
                "upper_material": "LEATHER",
                "uom": "PAIR",
                "gs1_barcode": f"8904{num_tok}2",
                "mrp": 2500,
                "sellingPrice": 2200,
                "costPrice": 1100,
                "tax_rate": 12,
                "hsn": "6404",
            },
            # Row 4: Different variant carrying a secondary EAN barcode that collides case-insensitively with existing UNREGISTERED
            {
                "rowNumber": 4,
                "style_code": f"ART-CI-{tok}",
                "sku": f"SKU-CI-{tok}",
                "item_name": "Case Conflict Row",
                "brand": "SMRITI",
                "department": "Footwear",
                "category": "Footwear",
                "color": "TAN",
                "size": "42",
                "gender": "MEN",
                "product_type": "DERBY",
                "heel_type": "FLAT",
                "upper_material": "LEATHER",
                "uom": "PAIR",
                "gs1_barcode": f"8905{num_tok}1",
                "ean_barcode": f"int-case-{tok.lower()}",
                "mrp": 2500,
                "sellingPrice": 2200,
                "costPrice": 1100,
                "tax_rate": 12,
                "hsn": "6404",
            },
        ]

        preview = await preview_universal_import(
            request=ImportPreviewRequest(target="ITEM_MASTER", rows=preview_rows),
            db=session,
            _current_user=user,
            current_user=user,
        )
        rep = {r["row_number"]: r for r in preview["reconciliation_report"]}
        assert rep[1]["status"] == "INVALID"
        assert any(e["code"] == "INVALID_BARCODE_CLASSIFICATION" for e in rep[1]["structured_errors"])

        assert rep[2]["status"] == "VALID"
        assert rep[3]["status"] == "INVALID"
        assert any(e["code"] == "CONFLICTING_GS1_PER_VARIANT" for e in rep[3]["structured_errors"])

        assert rep[4]["status"] == "INVALID"
        assert rep[4]["reconciliation_state"] == "EXISTING_CONFLICT"
        assert any(e["code"] == "DUPLICATE_BARCODE" for e in rep[4]["structured_errors"])

        # Commit conflicting GS1 rows directly via ALL_ELIGIBLE: must NOT raise 500 IntegrityError
        commit_resp = await commit_universal_import(
            request=ImportCommitRequest(
                target="ITEM_MASTER",
                rows=[preview_rows[1], preview_rows[2], preview_rows[3]],
                idempotency_key=f"qa-edge1-{tok}",
                import_strategy="ALL_ELIGIBLE",
            ),
            db=session,
            current_user=user,
            tenant=tenant,
        )
        assert commit_resp["success"] is True
        by_row = {r["row_number"]: r for r in commit_resp["results"]}
        assert by_row[2]["status"] == "CREATED"
        assert by_row[3]["status"] == "FAILED_VALIDATION"
        # Default existing_match_mode='SKIP' cleanly rolls back the partial row & reports SKIPPED_EXISTING_MATCH
        assert by_row[4]["status"] == "SKIPPED_EXISTING_MATCH"
        leaked_ci_gs1 = await session.scalar(
            select(ItemBarcode).where(ItemBarcode.company_id == company_id, ItemBarcode.barcode == f"8905{num_tok}1")
        )
        assert leaked_ci_gs1 is None

        # Under FAIL_ON_EXISTING + ALL_ELIGIBLE, Row 4 reports FAILED_VALIDATION without 500 IntegrityError
        fail_commit_resp = await commit_universal_import(
            request=ImportCommitRequest(
                target="ITEM_MASTER",
                rows=[preview_rows[3]],
                idempotency_key=f"qa-edge1-fail-{tok}",
                import_strategy="ALL_ELIGIBLE",
                existing_match_mode="FAIL_ON_EXISTING",
            ),
            db=session,
            current_user=user,
            tenant=tenant,
        )
        assert fail_commit_resp["success"] is True
        assert fail_commit_resp["results"][0]["status"] == "FAILED_VALIDATION"


@pytest.mark.asyncio
async def test_custom_barcode_classification_upc_from_master_lookup(session_factory):
    """
    QA Edge Case 2:
    Verify adding a new classification (e.g. 'upc' -> 'UPC') in System Lookups (MasterMgmtTab / MasterValue)
    resolves dynamically without any hardcoded UUIDs and works in ItemDomainService.create_barcode.
    """
    company_id = "COMP-001"
    async with session_factory() as session:
        mt = await BarcodeClassificationService.ensure_lookup_seeded(session, company_id=company_id)
        session.add(
            MasterValue(
                id=uuid.uuid4(),
                master_type_id=mt.id,
                company_id=company_id,
                code="upc",
                name="Universal Product Code",
                data={"description": "12-digit North American UPC", "is_gs1_verified": False, "allow_multiple_per_variant": True},
                active=True,
                sort_order=4,
                is_deleted=False,
            )
        )
        await session.flush()

        options = await BarcodeClassificationService.list_classifications(session, company_id=company_id)
        assert any(o["code"] == "UPC" for o in options)

        resolved_code, resolved_id, _ = await BarcodeClassificationService.resolve_classification(
            session, "upc", company_id=company_id
        )
        assert resolved_code == "UPC"
        assert resolved_id is not None

        style = await ItemDomainService.create_style(
            session,
            ItemStyleCreateRequest(
                style_code=f"ART-UPC-{uuid.uuid4().hex[:6].upper()}",
                style_name="UPC Lookup Shoe",
                category="Footwear",
                department="Footwear",
                brand="SMRITI",
                tax_rate=12.0,
                hsn_code="6404",
            ),
            company_id=company_id,
        )
        variant, _, _ = await ItemDomainService.create_variant(
            session,
            ItemVariantCreateRequest(
                style_id=style.id,
                variant_sku=f"SKU-UPC-{uuid.uuid4().hex[:6].upper()}",
                color="BLACK",
                size="41",
                mrp=1999.0,
                selling_price=1699.0,
                cost_price=950.0,
            ),
            company_id=company_id,
        )
        created_upc = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="012345678905",
                classification_code="UPC",
            ),
            company_id=company_id,
        )
        assert created_upc.classification_code == "UPC"
        assert created_upc.classification_value_id == resolved_id
