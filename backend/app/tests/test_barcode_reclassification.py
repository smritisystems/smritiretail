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
Classification: Regression & Acceptance Test Suite — GS1 Barcode Reclassification
"""

import json
import uuid
from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.v1 import item_domain as item_domain_api
from app.models.audit import ComplianceImmutableAuditLog
from app.models.auth import User, UserRole
from app.models.barcode import BarcodePrintJob
from app.models.inventory import Product, StockMovement
from app.models.item_master import ItemBarcode
from app.models.master_lookup import MasterType, MasterValue
from app.models.tenant import Branch, Company
from app.schemas.item_master import (
    ItemBarcodeBulkReclassifyCommitRequest,
    ItemBarcodeBulkReclassifyPreviewRequest,
    ItemBarcodeCreateRequest,
    ItemBarcodeReclassifyRequest,
    ItemStyleCreateRequest,
    ItemVariantCreateRequest,
)
from app.services.barcode_classification_svc import BarcodeClassificationService
from app.services.barcode_policy import compute_gs1_check_digit, is_valid_gs1_gtin, validate_gs1_gtin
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
async def seed_reclassify_context(session_factory):
    async with session_factory() as session:
        if await session.get(Company, "COMP-001") is None:
            session.add(Company(id="COMP-001", name="Reclassify Test Co", is_active=True))
            await session.flush()
        if await session.get(Branch, "BR-MAIN-001") is None:
            session.add(
                Branch(
                    id="BR-MAIN-001",
                    company_id="COMP-001",
                    name="Main Branch",
                    code="MAIN",
                    is_active=True,
                )
            )
            await session.flush()

        for code, val in [("brand", "SMRITI"), ("category", "Footwear"), ("color", "BLACK"), ("size", "40")]:
            mt = await session.scalar(select(MasterType).where(MasterType.code == code))
            if mt is None:
                mt = MasterType(code=code, label=code.title(), field_schema={})
                session.add(mt)
                await session.flush()
            mv = await session.scalar(
                select(MasterValue).where(
                    MasterValue.master_type_id == mt.id,
                    MasterValue.code == val,
                )
            )
            if mv is None:
                session.add(
                    MasterValue(
                        master_type_id=mt.id,
                        company_id="COMP-001",
                        code=val,
                        name=val,
                        active=True,
                    )
                )

        await BarcodeClassificationService.ensure_lookup_seeded(session, "COMP-001")
        await session.commit()


def test_validate_gs1_gtin_strict_lengths_and_mod10():
    # All 14 production barcodes from user batch must validate strictly
    valid_14 = [
        "8904551008800",
        "8904551008794",
        "8904551008787",
        "8904551008770",
        "8904551008763",
        "8904551008756",
        "8904551008749",
        "8904551008732",
        "8904551008725",
        "8904551008718",
        "8904551008701",
        "8904551008695",
        "8904551008688",
        "8904551008671",
    ]
    for code in valid_14:
        ok, err = validate_gs1_gtin(code)
        assert ok is True, f"{code} failed: {err}"
        assert is_valid_gs1_gtin(code) is True

    # GTIN-8, GTIN-12, GTIN-13, GTIN-14 valid samples
    gtin14 = "1001234567890" + compute_gs1_check_digit("1001234567890")
    for sample in ("96385074", "036000291452", "4006381333931", gtin14):
        assert validate_gs1_gtin(sample) == (True, None)

    # Reject check-digit mismatch, wrong lengths, alpha, empty
    ok_bad_chk, err_bad_chk = validate_gs1_gtin("8904551008809")
    assert ok_bad_chk is False
    assert "Mod-10 check digit" in (err_bad_chk or "")

    for bad_len in ("1234567", "123456789", "12345678901", "123456789012345"):
        ok_len, err_len = validate_gs1_gtin(bad_len)
        assert ok_len is False
        assert "8, 12, 13, or 14 digits" in (err_len or "")

    ok_alpha, err_alpha = validate_gs1_gtin("890GEN1008800")
    assert ok_alpha is False
    assert "only numeric digits" in (err_alpha or "")

    ok_empty, _ = validate_gs1_gtin("   ")
    assert ok_empty is False


async def _create_style_variant_and_product(session, company_id: str, sku: str, name: str, barcode_val: str | None = None, stock: int = 0):
    style = await ItemDomainService.create_style(
        session,
        ItemStyleCreateRequest(
            style_code=f"STY-{uuid.uuid4().hex[:6].upper()}",
            style_name=name,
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
            style_id=style.id,
            variant_sku=sku,
            color="BLACK",
            size="40",
            mrp=1999.0,
            selling_price=1499.0,
        ),
        company_id=company_id,
    )
    prod = Product(
        id=f"prod-{uuid.uuid4().hex[:10]}",
        company_id=company_id,
        branch_id="BR-MAIN-001",
        item_id=style.id,
        item_variant_id=variant.id,
        code=sku,
        sku=sku,
        name=name,
        price=Decimal("1499.00"),
        mrp=Decimal("1999.00"),
        gst_percentage=Decimal("5.00"),
        stock=stock,
        category="Footwear",
        barcode=barcode_val,
    )
    session.add(prod)
    await session.flush()
    return style, variant, prod


@pytest.mark.asyncio
async def test_single_reclassify_locked_barcode_promotes_in_place_and_syncs_audit(session_factory):
    company_id = "COMP-001"
    manager_user = {"username": "mgr_promo", "role": "MANAGER", "company_id": company_id}

    async with session_factory() as session:
        sku = f"SKU-LOCK-{uuid.uuid4().hex[:6].upper()}"
        _, variant, prod = await _create_style_variant_and_product(
            session, company_id, sku, "Locked Sneaker 40", barcode_val="INT-OLD-PRIMARY", stock=12
        )

        # Existing non-GS1 primary + target valid GTIN-13 secondary UNREGISTERED with GRN_SCAN source
        old_prim = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="INT-OLD-PRIMARY",
                classification_code="UNREGISTERED",
                is_primary=True,
                source="MANUAL",
            ),
            company_id=company_id,
        )
        target_bc = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=variant.id,
                barcode="8904551008800",
                classification_code="UNREGISTERED",
                is_primary=False,
                source="GRN_SCAN",
            ),
            company_id=company_id,
        )
        # Lock target_bc via printed job AND SKU via stock movement so DELETE is strictly forbidden
        session.add(
            BarcodePrintJob(
                id=f"bpj-{uuid.uuid4().hex[:10]}",
                company_id=company_id,
                branch_id="BR-MAIN-001",
                requested_by="mgr_promo",
                printer_id="Zebra-ZD230",
                template_id="tattly-threads-footwear-100x50.7",
                total_labels=2,
                total_items=1,
                status="COMPLETED",
                labels_metadata=json.dumps([{"barcode": "8904551008800"}]),
                source_type="GRN",
            )
        )
        session.add(
            StockMovement(
                id=f"sm-{uuid.uuid4().hex[:10]}",
                company_id=company_id,
                branch_id="BR-MAIN-001",
                product_id=prod.id,
                item_id=variant.item_id,
                variant_id=variant.id,
                product_name=prod.name,
                sku=sku,
                quantity=Decimal("12.00"),
                movement_type="IN",
            )
        )
        await session.commit()

        listed_before = await ItemDomainService.list_barcodes(session, variant_id=variant.id, company_id=company_id)
        bc_before = next(b for b in listed_before if b.id == target_bc.id)
        assert bc_before.can_delete is False
        assert bc_before.allow_print is False
        assert bc_before.resolved_print_source == "SYSTEM_DEFAULT"

        # Promote locked UNREGISTERED barcode in place via PATCH endpoint handler
        promoted = await item_domain_api.reclassify_item_barcode(
            barcode_id=target_bc.id,
            req=ItemBarcodeReclassifyRequest(
                classification_code="GS1",
                reason="Verified vendor GS1 carton label",
                promote_to_primary=True,
            ),
            db=session,
            current_user=type("U", (), manager_user)(),
        )

        assert promoted.id == target_bc.id
        assert promoted.classification_code == "GS1"
        assert promoted.encoding_standard == "GS1"
        assert promoted.is_primary is True
        assert promoted.source == "GRN_SCAN"
        assert promoted.allow_print is True
        assert promoted.resolved_print_source == "GS1_DEFAULT"

        await session.refresh(old_prim)
        await session.refresh(prod)
        assert old_prim.is_primary is False
        assert prod.barcode == "8904551008800"

        audit = await session.scalar(
            select(ComplianceImmutableAuditLog).where(
                ComplianceImmutableAuditLog.company_id == company_id,
                ComplianceImmutableAuditLog.entity_id == target_bc.id,
                ComplianceImmutableAuditLog.event_type == "ITEM_BARCODE_RECLASSIFIED",
            )
        )
        assert audit is not None
        assert audit.worm_locked is True
        assert '"classification_code": "UNREGISTERED"' in (audit.before_state_json or "")
        assert '"classification_code": "GS1"' in (audit.after_state_json or "")

        # One-way guard: cannot downgrade back from GS1 -> UNREGISTERED
        # Wait: idempotent call on already GS1 with GS1 succeeds, while non-GS1 target raises 400
        with pytest.raises(HTTPException) as exc_downgrade:
            await item_domain_api.reclassify_item_barcode(
                barcode_id=target_bc.id,
                req=ItemBarcodeReclassifyRequest(classification_code="UNREGISTERED"),
                db=session,
                current_user=type("U", (), manager_user)(),
            )
        assert exc_downgrade.value.status_code == 400
        assert "One-way promotion" in exc_downgrade.value.detail or "one-way promotion" in exc_downgrade.value.detail.lower()


@pytest.mark.asyncio
async def test_single_reclassify_blocks_invalid_mod10_and_variant_conflict(session_factory):
    company_id = "COMP-001"
    mgr = type("U", (), {"username": "mgr", "role": "MANAGER", "company_id": company_id})()

    async with session_factory() as session:
        sku = f"SKU-CONF-{uuid.uuid4().hex[:6].upper()}"
        _, variant, _ = await _create_style_variant_and_product(session, company_id, sku, "Conflict Shoe 40")

        bad_mod10 = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(variant_id=variant.id, barcode="8904551008809", classification_code="UNREGISTERED"),
            company_id=company_id,
        )
        existing_gs1 = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(variant_id=variant.id, barcode="8904551008794", classification_code="GS1", is_primary=True),
            company_id=company_id,
        )
        valid_ean_conflict = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(variant_id=variant.id, barcode="8904551008787", classification_code="EAN"),
            company_id=company_id,
        )
        await session.commit()
        assert existing_gs1.classification_code == "GS1"

        with pytest.raises(HTTPException) as exc_chk:
            await item_domain_api.reclassify_item_barcode(
                barcode_id=bad_mod10.id,
                req=ItemBarcodeReclassifyRequest(classification_code="GS1"),
                db=session,
                current_user=mgr,
            )
        assert exc_chk.value.status_code == 400
        assert "Mod-10" in exc_chk.value.detail

        with pytest.raises(HTTPException) as exc_conf:
            await item_domain_api.reclassify_item_barcode(
                barcode_id=valid_ean_conflict.id,
                req=ItemBarcodeReclassifyRequest(classification_code="GS1"),
                db=session,
                current_user=mgr,
            )
        assert exc_conf.value.status_code == 409
        assert "CONFLICT_VARIANT_HAS_GS1" in exc_conf.value.detail


@pytest.mark.asyncio
async def test_bulk_reclassify_preview_and_commit_mixed_states_and_rbac(session_factory):
    company_id = "COMP-001"
    mgr = type("U", (), {"username": "mgr_bulk", "role": "ADMIN", "company_id": company_id})()

    async with session_factory() as session:
        # 1) Assigned UNREGISTERED -> READY (Print: No -> Yes)
        _, v1, p1 = await _create_style_variant_and_product(session, company_id, f"SKU-B1-{uuid.uuid4().hex[:5]}", "Shoe 1", stock=7)
        b1 = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(variant_id=v1.id, barcode="8904551008770", classification_code="UNREGISTERED", source="SUPPLIER_FEED"),
            company_id=company_id,
        )

        # 2) Assigned EAN with explicit Print=No block -> READY (preserves explicit False block)
        _, v2, _ = await _create_style_variant_and_product(session, company_id, f"SKU-B2-{uuid.uuid4().hex[:5]}", "Shoe 2", stock=3)
        b2 = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=v2.id,
                barcode="8904551008763",
                classification_code="EAN",
                allow_barcode_print=False,
            ),
            company_id=company_id,
        )

        # 3) Already GS1 row
        _, v3, _ = await _create_style_variant_and_product(session, company_id, f"SKU-B3-{uuid.uuid4().hex[:5]}", "Shoe 3")
        await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(variant_id=v3.id, barcode="8904551008756", classification_code="GS1", is_primary=True),
            company_id=company_id,
        )
        # 4) Another EAN on v3 -> CONFLICT_VARIANT_HAS_GS1
        b_conf = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(variant_id=v3.id, barcode="8904551008749", classification_code="EAN"),
            company_id=company_id,
        )

        # 5) Two UNREGISTERED valid GTINs on the SAME variant v4 -> BOTH blocked in bulk mode
        _, v4, _ = await _create_style_variant_and_product(session, company_id, f"SKU-B4-{uuid.uuid4().hex[:5]}", "Shoe 4")
        await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(variant_id=v4.id, barcode="8904551008732", classification_code="UNREGISTERED"),
            company_id=company_id,
        )
        await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(variant_id=v4.id, barcode="8904551008725", classification_code="UNREGISTERED"),
            company_id=company_id,
        )

        # 6) UNASSIGNED registry barcode (variant_id=None) -> READY
        b_unassigned = ItemBarcode(
            id=f"bc-{uuid.uuid4().hex[:12]}",
            company_id=company_id,
            branch_id="BR-MAIN-001",
            item_id=None,
            variant_id=None,
            barcode="8904551008718",
            barcode_normalized="8904551008718",
            barcode_type="EAN13",
            barcode_purpose="RETAIL",
            encoding_standard="NONE",
            classification_code="UNREGISTERED",
            status="UNASSIGNED",
            source="GS1_IMPORT",
            is_primary=False,
            is_active=True,
            is_deleted=False,
        )
        session.add(b_unassigned)

        # 7) Existing row in DB with invalid Mod-10 check digit
        b_bad_chk = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(variant_id=v1.id, barcode="8904551008805", classification_code="UNREGISTERED"),
            company_id=company_id,
        )
        assert b_bad_chk.id is not None
        await session.commit()

        submitted = [
            "8904551008770",  # READY
            "8904551008770",  # duplicate -> deduplicated
            "8904551008763",  # READY (explicit Print=False stays False)
            "8904551008718",  # READY (UNASSIGNED)
            "8904551008756",  # ALREADY_GS1
            "8904551008749",  # CONFLICT_VARIANT_HAS_GS1 (v3 has GS1)
            "8904551008732",  # CONFLICT_VARIANT_HAS_GS1 (intra-batch collision on v4)
            "8904551008725",  # CONFLICT_VARIANT_HAS_GS1 (intra-batch collision on v4)
            "8904551008805",  # INVALID_GS1_FORMAT (bad Mod-10)
            "890GEN0000123",  # SYNTHETIC_BLOCKED
            "8904551008701",  # NOT_FOUND
        ]

        preview = await item_domain_api.preview_bulk_reclassify_item_barcodes(
            req=ItemBarcodeBulkReclassifyPreviewRequest(barcodes=submitted, classification_code="GS1"),
            db=session,
            current_user=mgr,
        )
        assert preview.total_submitted == 11
        assert preview.unique_count == 10
        assert preview.duplicate_count == 1
        assert preview.ready_count == 3
        assert preview.already_gs1_count == 1
        assert preview.blocked_count == 6

        by_code = {r.barcode: r for r in preview.rows}
        assert by_code["8904551008770"].state == "READY"
        assert by_code["8904551008770"].print_effect == "NO_TO_YES"
        assert by_code["8904551008770"].stock_qty == 7.0
        assert by_code["8904551008763"].state == "READY"
        assert by_code["8904551008763"].projected_allow_print is False
        assert by_code["8904551008718"].state == "READY"
        assert by_code["8904551008718"].assignment_status == "UNASSIGNED"
        assert by_code["8904551008756"].state == "ALREADY_GS1"
        assert by_code["8904551008749"].state == "CONFLICT_VARIANT_HAS_GS1"
        assert by_code["8904551008732"].state == "CONFLICT_VARIANT_HAS_GS1"
        assert by_code["8904551008725"].state == "CONFLICT_VARIANT_HAS_GS1"
        assert by_code["8904551008805"].state == "INVALID_GS1_FORMAT"
        assert by_code["890GEN0000123"].state == "SYNTHETIC_BLOCKED"
        assert by_code["8904551008701"].state == "NOT_FOUND"

        # Commit promotes the 3 READY barcodes cleanly and ignores blocked rows
        committed = await item_domain_api.commit_bulk_reclassify_item_barcodes(
            req=ItemBarcodeBulkReclassifyCommitRequest(
                barcodes=submitted,
                classification_code="GS1",
                reason="Batch GS1 certification from vendor sheet",
                promote_to_primary=True,
            ),
            db=session,
            current_user=mgr,
        )
        assert committed.promoted_count == 3
        assert committed.skipped_already_gs1_count == 1
        assert committed.blocked_count == 6
        assert set(committed.promoted_barcodes) == {"8904551008770", "8904551008763", "8904551008718"}

        await session.refresh(b1)
        await session.refresh(b2)
        await session.refresh(b_unassigned)
        await session.refresh(b_conf)
        await session.refresh(p1)
        assert b1.classification_code == "GS1"
        assert b1.source == "SUPPLIER_FEED"
        assert b1.is_primary is True
        assert p1.barcode == "8904551008770"
        assert b2.classification_code == "GS1"
        assert b2.allow_barcode_print is False
        assert b_unassigned.classification_code == "GS1"
        assert b_unassigned.status == "UNASSIGNED"
        assert b_conf.classification_code == "EAN"  # Untouched because variant v3 conflicted

        # Batch with zero READY rows rejects with HTTP 409
        with pytest.raises(HTTPException) as exc_none_ready:
            await item_domain_api.commit_bulk_reclassify_item_barcodes(
                req=ItemBarcodeBulkReclassifyCommitRequest(
                    barcodes=["8904551008749", "8904551008701"],
                    classification_code="GS1",
                    reason="No ready items batch",
                ),
                db=session,
                current_user=mgr,
            )
        assert exc_none_ready.value.status_code == 409

        # RBAC check: CASHIER gets 403 on all 3 new routes
        cashier = User(
            id="usr-cashier-recls",
            username="cashier_recls",
            email="cashier_recls@smritibooks.com",
            hashed_password="x",
            role=UserRole.CASHIER,
            company_id=company_id,
            branch_id="BR-MAIN-001",
            is_active=True,
            is_deleted=False,
        )
        for endpoint_name in (
            "reclassify_item_barcode",
            "preview_bulk_reclassify_item_barcodes",
            "commit_bulk_reclassify_item_barcodes",
        ):
            route = next(
                r for r in item_domain_api.router.routes
                if getattr(getattr(r, "endpoint", None), "__name__", None) == endpoint_name
            )
            guard_dep = next(d.dependency for d in route.dependencies if d.dependency is not None)
            with pytest.raises(HTTPException) as exc_403:
                await guard_dep(current_user=cashier, db=session)
            assert exc_403.value.status_code == 403
