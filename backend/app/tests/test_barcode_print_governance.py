"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.01.0
Created      : 2026-12-13
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal

Integration tests for:
1) GRN completion gatekeeping + configurable pre-GRN override (default blocked).
2) GS1 allowed vs Non-GS1 SKU/barcode-level Print Permission (default 'No', toggle 'Yes').
3) Admin/Manager print block overrides with immutable WORM audit trail.
4) system_parameters Cost Price Excluding GST default & Including GST normalization across PO, GRN & WAC valuation.
"""

from datetime import datetime, timedelta
from decimal import Decimal
import uuid
from zoneinfo import ZoneInfo

from fastapi import HTTPException
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.api.deps import TenantContext
from app.api.v1.barcode import authorize_barcode_print
from app.api.v1.item_domain import (
    update_item_barcode_print_permission,
    update_item_category_print_permission,
    update_item_style_print_permission,
    update_item_variant_print_permission,
)
from app.db.session import async_session
from app.models.audit import ComplianceImmutableAuditLog
from app.models.auth import User, UserRole
from app.models.inventory import Product, Warehouse
from app.models.master_lookup import MasterType, MasterValue
from app.models.profitability import ProductCostValuation
from app.models.purchase import PurchaseReceipt, PurchaseReceiptItem, Supplier
from app.models.tenant import Branch, Company
from app.schemas.barcode import PrintRequest
from app.schemas.item_master import (
    ItemBarcodeCreateRequest,
    ItemBarcodePrintPermissionRequest,
    ItemCategoryPrintPermissionRequest,
    ItemStyleCreateRequest,
    ItemVariantCreateRequest,
)
from app.schemas.purchase import (
    PurchaseOrderCreate,
    PurchaseOrderItemCreate,
    PurchaseReceiptCreate,
    PurchaseReceiptItemCreate,
)
from app.schemas.vendor_product_assignment import POPolicyApplyRequest
from app.services.barcode_classification_svc import BarcodeClassificationService
from app.services.cost_engine import CostManagementEngine
from app.services.item_domain_svc import ItemDomainService
from app.services.po_policy_config_service import POPolicyConfigService
from app.services.purchase import PurchaseService


@pytest.fixture(scope="function")
async def session_factory(disposable_company_database):
    engine = create_async_engine(disposable_company_database, poolclass=NullPool)
    factory = async_sessionmaker(bind=engine, expire_on_commit=False)
    try:
        yield factory
    finally:
        await engine.dispose()


@pytest.fixture(autouse=True)
async def seed_governance_test_context(session_factory):
    master_values = {
        "brand": ["TATTLY", "SMRITI"],
        "category": ["Footwear"],
        "color": ["BLACK"],
        "size": ["40"],
        "department": ["Footwear"],
        "uom": ["PAIR", "PRS"],
    }

    async def seed_values(session):
        for code, values in master_values.items():
            mt = await session.scalar(select(MasterType).where(MasterType.code == code))
            if mt is None:
                mt = MasterType(code=code, label=code.title(), field_schema={})
                session.add(mt)
                await session.flush()
            for value in values:
                existing = await session.scalar(
                    select(MasterValue).where(
                        MasterValue.master_type_id == mt.id,
                        func.lower(MasterValue.code) == value.lower(),
                    )
                )
                if existing is None:
                    session.add(
                        MasterValue(
                            master_type_id=mt.id,
                            company_id="COMP-001",
                            code=value,
                            name=value,
                            active=True,
                        )
                    )

    async with session_factory() as session:
        if await session.get(Company, "COMP-001") is None:
            session.add(Company(id="COMP-001", name="Print Governance Test Co", is_active=True))
            await session.flush()
        for branch_id in ("BR-001", "BR-MAIN-001"):
            if await session.get(Branch, branch_id) is None:
                session.add(
                    Branch(
                        id=branch_id,
                        company_id="COMP-001",
                        name="Print Governance Branch",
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


async def _ensure_sku_with_product(session, company_id: str, branch_id: str, *, suffix: str):
    style = await ItemDomainService.create_style(
        session,
        ItemStyleCreateRequest(
            style_code=f"ART-PRN-{suffix}",
            style_name=f"Print Guard Shoe {suffix}",
            category="Footwear",
            department="Footwear",
            brand="TATTLY",
            tax_rate=5.0,
            hsn_code="6404",
        ),
        company_id=company_id,
    )
    sku = f"SKU-PRN-{suffix}"
    variant, _, prod = await ItemDomainService.create_variant(
        session,
        ItemVariantCreateRequest(
            style_id=style.id,
            variant_sku=sku,
            color="BLACK",
            size="40",
            mrp=1499.0,
            selling_price=1299.0,
            cost_price=500.0,
        ),
        company_id=company_id,
    )
    if not prod:
        prod = Product(
            id=f"prod-{uuid.uuid4().hex[:10]}",
            company_id=company_id,
            branch_id=branch_id,
            item_id=style.id,
            item_variant_id=variant.id,
            code=sku,
            sku=sku,
            name=f"Print Guard Shoe {suffix}",
            price=Decimal("1299.00"),
            mrp=Decimal("1499.00"),
            cost_price=Decimal("500.00"),
            gst_percentage=Decimal("5.00"),
            stock=0,
            category="Footwear",
        )
        session.add(prod)
        await session.flush()
    return style, variant, prod


@pytest.mark.asyncio
async def test_grn_gate_gs1_vs_non_gs1_and_role_overrides(session_factory):
    company_id = "COMP-001"
    branch_id = "BR-MAIN-001"
    tenant_ctx = TenantContext(company_id=company_id, branch_id=branch_id)

    admin_user = User(
        id="usr-adm-pg",
        username="adm_pg",
        email="adm_pg@smritibooks.com",
        hashed_password="x",
        role=UserRole.ADMIN,
        company_id=company_id,
        branch_id=branch_id,
        is_active=True,
        is_deleted=False,
    )
    mgr_user = User(
        id="usr-mgr-pg",
        username="mgr_pg",
        email="mgr_pg@smritibooks.com",
        hashed_password="x",
        role=UserRole.MANAGER,
        company_id=company_id,
        branch_id=branch_id,
        is_active=True,
        is_deleted=False,
    )
    exec_user = User(
        id="usr-exec-pg",
        username="exec_pg",
        email="exec_pg@smritibooks.com",
        hashed_password="x",
        role=UserRole.PURCHASE_EXECUTIVE,
        company_id=company_id,
        branch_id=branch_id,
        is_active=True,
        is_deleted=False,
    )

    sfx = uuid.uuid4().hex[:6].upper()
    async with session_factory() as session:
        # Ensure clean global policy defaults exist
        svc_pol = POPolicyConfigService(session, tenant_ctx)
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="test_setup",
                custom_values={
                    "SMRITI.PURCHASE.ORDER.ENFORCE_GRN_ONLY_LABEL_PRINTING": True,
                    "SMRITI.BARCODE.ALLOW_PRE_GRN_PRINT_OVERRIDE": False,
                    "SMRITI.BARCODE.ALLOW_NON_GS1_PRINT_DEFAULT": False,
                },
            )
        )

        # Create SKU with a GS1 barcode AND SKU2 with a Non-GS1 UNREGISTERED barcode
        _, var_gs1, prod_gs1 = await _ensure_sku_with_product(session, company_id, branch_id, suffix=f"G1{sfx}")
        gs1_bc = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=var_gs1.id,
                barcode=f"8904551{uuid.uuid4().hex[:6].upper()}",
                classification_code="GS1",
                is_primary=True,
            ),
            company_id=company_id,
        )
        assert gs1_bc.allow_barcode_print is None
        listed_by_legacy_pid = await ItemDomainService.list_barcodes(session, variant_id=prod_gs1.id, company_id=company_id)
        assert len(listed_by_legacy_pid) == 1
        assert listed_by_legacy_pid[0].allow_print is True
        assert listed_by_legacy_pid[0].resolved_print_source == "GS1_DEFAULT"

        _, var_nong, prod_nong = await _ensure_sku_with_product(session, company_id, branch_id, suffix=f"N1{sfx}")
        non_gs1_bc = await ItemDomainService.create_barcode(
            session,
            ItemBarcodeCreateRequest(
                variant_id=var_nong.id,
                barcode=f"INT-NONG-{sfx}",
                classification_code="UNREGISTERED",
                is_primary=True,
            ),
            company_id=company_id,
        )
        assert non_gs1_bc.allow_barcode_print is None

        # 1) Missing GRN: blocked for everyone (including ADMIN) by default
        with pytest.raises(HTTPException) as exc_no_grn:
            await authorize_barcode_print(
                PrintRequest(
                    sourceType="ITEM_MASTER",
                    overrideReason="Emergency label",
                    items=[{"code": var_gs1.variant_sku, "barcode": gs1_bc.barcode, "variant_id": var_gs1.id, "qty": 1}],
                ),
                db=session,
                tenant_ctx=tenant_ctx,
                current_user=admin_user,
            )
        assert exc_no_grn.value.status_code == 403
        assert exc_no_grn.value.detail["code"] == "SMRITI-PRINT-GRN-REQUIRED"
        assert "complete and post the GRN" in exc_no_grn.value.detail["explanation"]
        assert exc_no_grn.value.detail["override_eligible"] is False

        # 2) Post a DRAFT GRN -> still blocked; then RECEIVED GRN -> unlocks GS1
        sup = Supplier(
            id=f"sup-pg-{sfx}",
            company_id=company_id,
            branch_id=branch_id,
            name=f"Supplier {sfx}",
            code=f"SUP-{sfx}",
        )
        wh = await session.scalar(select(Warehouse).where(Warehouse.company_id == company_id).limit(1))
        if not wh:
            wh = Warehouse(
                id=f"wh-pg-{sfx}",
                company_id=company_id,
                branch_id=branch_id,
                name="Main Warehouse",
                code=f"WHPG-{sfx}",
                is_active=True,
            )
            session.add(wh)
        session.add(sup)
        await session.flush()

        draft_grn = PurchaseReceipt(
            id=f"grn-dft-{sfx}",
            company_id=company_id,
            branch_id=branch_id,
            receipt_no=f"GRN/DFT/{sfx}",
            supplier_id=sup.id,
            warehouse_id=wh.id,
            status="DRAFT",
        )
        session.add(draft_grn)
        await session.commit()

        with pytest.raises(HTTPException) as exc_draft:
            await authorize_barcode_print(
                PrintRequest(
                    sourceType="GRN",
                    grnId=draft_grn.id,
                    items=[{"code": var_gs1.variant_sku, "barcode": gs1_bc.barcode, "variant_id": var_gs1.id, "qty": 1}],
                ),
                db=session,
                tenant_ctx=tenant_ctx,
                current_user=admin_user,
            )
        assert exc_draft.value.status_code == 409
        assert exc_draft.value.detail["code"] == "SMRITI-PRINT-GRN-NOT-POSTED"

        # Enable configurable Pre-GRN override -> regular user blocked, Admin w/ reason succeeds & writes audit log
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="adm_pg",
                custom_values={"SMRITI.BARCODE.ALLOW_PRE_GRN_PRINT_OVERRIDE": True},
            )
        )
        with pytest.raises(HTTPException):
            await authorize_barcode_print(
                PrintRequest(
                    sourceType="ITEM_MASTER",
                    overrideReason="Exec tries override",
                    items=[{"code": var_gs1.variant_sku, "barcode": gs1_bc.barcode, "variant_id": var_gs1.id, "qty": 1}],
                ),
                db=session,
                tenant_ctx=tenant_ctx,
                current_user=exec_user,
            )
        pre_grn_ok = await authorize_barcode_print(
            PrintRequest(
                sourceType="ITEM_MASTER",
                overrideReason="Urgent dispatch pre-GRN label",
                items=[{"code": var_gs1.variant_sku, "barcode": gs1_bc.barcode, "variant_id": var_gs1.id, "qty": 1}],
            ),
            db=session,
            tenant_ctx=tenant_ctx,
            current_user=admin_user,
        )
        assert pre_grn_ok["authorized"] is True
        pre_audit = await session.scalar(
            select(ComplianceImmutableAuditLog).where(
                ComplianceImmutableAuditLog.event_type == "BARCODE_PRINT_OVERRIDE",
                ComplianceImmutableAuditLog.actor_user_id == "adm_pg",
            )
        )
        assert pre_audit is not None
        assert pre_audit.worm_locked is True

        # Switch pre-GRN override back to False (default) and create a RECEIVED GRN
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="adm_pg",
                custom_values={"SMRITI.BARCODE.ALLOW_PRE_GRN_PRINT_OVERRIDE": False},
            )
        )
        posted_grn = PurchaseReceipt(
            id=f"grn-post-{sfx}",
            company_id=company_id,
            branch_id=branch_id,
            receipt_no=f"GRN/POST/{sfx}",
            supplier_id=sup.id,
            warehouse_id=wh.id,
            status="RECEIVED",
        )
        session.add(posted_grn)
        await session.flush()
        gi_gs1 = PurchaseReceiptItem(
            id=f"gi-gs1-{sfx}",
            company_id=company_id,
            branch_id=branch_id,
            receipt_id=posted_grn.id,
            product_id=prod_gs1.id,
            item_id=var_gs1.item_id,
            variant_id=var_gs1.id,
            code=var_gs1.variant_sku,
            name=prod_gs1.name,
            quantity_ordered=Decimal("5.00"),
            quantity_received=Decimal("5.00"),
            cost_price=Decimal("500.00"),
            gst_rate=Decimal("5.00"),
            tax_amount=Decimal("125.00"),
            line_total=Decimal("2625.00"),
            barcode=gs1_bc.barcode,
        )
        gi_nong = PurchaseReceiptItem(
            id=f"gi-ng-{sfx}",
            company_id=company_id,
            branch_id=branch_id,
            receipt_id=posted_grn.id,
            product_id=prod_nong.id,
            item_id=var_nong.item_id,
            variant_id=var_nong.id,
            code=var_nong.variant_sku,
            name=prod_nong.name,
            quantity_ordered=Decimal("5.00"),
            quantity_received=Decimal("5.00"),
            cost_price=Decimal("500.00"),
            gst_rate=Decimal("5.00"),
            tax_amount=Decimal("125.00"),
            line_total=Decimal("2625.00"),
            barcode=non_gs1_bc.barcode,
        )
        session.add_all([gi_gs1, gi_nong])
        await session.commit()

        # 3) GS1 item prints by default on posted GRN (even by regular Purchase Executive)
        gs1_res = await authorize_barcode_print(
            PrintRequest(
                sourceType="GRN",
                grnId=posted_grn.id,
                items=[{"grn_item_id": gi_gs1.id, "code": var_gs1.variant_sku, "barcode": gs1_bc.barcode, "qty": 2}],
            ),
            db=session,
            tenant_ctx=tenant_ctx,
            current_user=exec_user,
        )
        assert gs1_res["authorized"] is True

        # 4) Non-GS1 item is BLOCKED by default ('No' at SKU/barcode level)
        with pytest.raises(HTTPException) as exc_nong:
            await authorize_barcode_print(
                PrintRequest(
                    sourceType="GRN",
                    grnId=posted_grn.id,
                    items=[{"grn_item_id": gi_nong.id, "code": var_nong.variant_sku, "barcode": non_gs1_bc.barcode, "qty": 2}],
                ),
                db=session,
                tenant_ctx=tenant_ctx,
                current_user=exec_user,
            )
        assert exc_nong.value.status_code == 403
        assert exc_nong.value.detail["code"] == "SMRITI-PRINT-NON-GS1-BLOCKED"
        assert exc_nong.value.detail["override_eligible"] is False

        # Manager without overrideReason also gets blocked cleanly with override_eligible=True
        with pytest.raises(HTTPException) as exc_mgr_noreason:
            await authorize_barcode_print(
                PrintRequest(
                    sourceType="GRN",
                    grnId=posted_grn.id,
                    items=[{"grn_item_id": gi_nong.id, "code": var_nong.variant_sku, "barcode": non_gs1_bc.barcode, "qty": 2}],
                ),
                db=session,
                tenant_ctx=tenant_ctx,
                current_user=mgr_user,
            )
        assert exc_mgr_noreason.value.status_code == 403
        assert exc_mgr_noreason.value.detail["override_eligible"] is True

        # Manager WITH overrideReason succeeds & records WORM audit log
        mgr_override_res = await authorize_barcode_print(
            PrintRequest(
                sourceType="GRN",
                grnId=posted_grn.id,
                overrideReason="Approved temporary showroom tag",
                items=[{"grn_item_id": gi_nong.id, "code": var_nong.variant_sku, "barcode": non_gs1_bc.barcode, "qty": 2}],
            ),
            db=session,
            tenant_ctx=tenant_ctx,
            current_user=mgr_user,
        )
        assert mgr_override_res["authorized"] is True
        nong_audit = await session.scalar(
            select(ComplianceImmutableAuditLog).where(
                ComplianceImmutableAuditLog.event_type == "BARCODE_PRINT_OVERRIDE",
                ComplianceImmutableAuditLog.actor_user_id == "mgr_pg",
                ComplianceImmutableAuditLog.entity_id == non_gs1_bc.id,
            )
        )
        assert nong_audit is not None
        assert "Approved temporary showroom tag" in nong_audit.after_state_json

        # 5) Setting Barcode Print Permission to Yes ('True') lets Purchase Executive print without override
        perm_resp = await update_item_barcode_print_permission(
            barcode_id=non_gs1_bc.id,
            req=ItemBarcodePrintPermissionRequest(allow_barcode_print=True),
            db=session,
            current_user=mgr_user,
        )
        assert perm_resp.allow_barcode_print is True
        assert perm_resp.allow_non_gs1_print is True
        assert perm_resp.allow_print is True
        assert perm_resp.resolved_print_source == "BARCODE"

        exec_allowed = await authorize_barcode_print(
            PrintRequest(
                sourceType="GRN",
                grnId=posted_grn.id,
                items=[{"grn_item_id": gi_nong.id, "code": var_nong.variant_sku, "barcode": non_gs1_bc.barcode, "qty": 1}],
            ),
            db=session,
            tenant_ctx=tenant_ctx,
            current_user=exec_user,
        )
        assert exec_allowed["authorized"] is True

        # 6) Multi-level tri-state inheritance: Barcode Reset (Inherit) -> Variant=True -> Style=False -> Category=True
        await update_item_barcode_print_permission(
            barcode_id=non_gs1_bc.id,
            req=ItemBarcodePrintPermissionRequest(allow_barcode_print=None),
            db=session,
            current_user=mgr_user,
        )
        # Category 'Footwear' = Yes, Style = No (overrides Category), Variant/SKU = Yes (overrides Style)
        await update_item_category_print_permission(
            req=ItemCategoryPrintPermissionRequest(category="Footwear", allow_barcode_print=True),
            db=session,
            current_user=mgr_user,
        )
        await update_item_style_print_permission(
            style_id=var_nong.item_id,
            req=ItemBarcodePrintPermissionRequest(allow_barcode_print=False),
            db=session,
            current_user=mgr_user,
        )
        await update_item_variant_print_permission(
            variant_id=var_nong.id,
            req=ItemBarcodePrintPermissionRequest(allow_barcode_print=True),
            db=session,
            current_user=mgr_user,
        )
        sku_wins = await ItemDomainService.list_barcodes(session, variant_id=var_nong.id, company_id=company_id)
        assert sku_wins[0].allow_print is True
        assert sku_wins[0].resolved_print_source == "SKU"

        # Reset Variant back to Inherit -> Style (False / Do Not Print) wins over Category (True)
        await update_item_variant_print_permission(
            variant_id=var_nong.id,
            req=ItemBarcodePrintPermissionRequest(allow_barcode_print=None),
            db=session,
            current_user=mgr_user,
        )
        style_wins = await ItemDomainService.list_barcodes(session, variant_id=var_nong.id, company_id=company_id)
        assert style_wins[0].allow_print is False
        assert style_wins[0].resolved_print_source == "STYLE"

        # When ALLOW_BLOCKED_BARCODE_OVERRIDE is False in system_parameters, even Manager with reason is blocked
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="adm_pg",
                custom_values={"SMRITI.BARCODE.ALLOW_BLOCKED_BARCODE_OVERRIDE": False},
            )
        )
        with pytest.raises(HTTPException) as exc_strict_block:
            await authorize_barcode_print(
                PrintRequest(
                    sourceType="GRN",
                    grnId=posted_grn.id,
                    overrideReason="Try override while sysparameter disallows it",
                    items=[{"grn_item_id": gi_nong.id, "code": var_nong.variant_sku, "barcode": non_gs1_bc.barcode, "qty": 1}],
                ),
                db=session,
                tenant_ctx=tenant_ctx,
                current_user=mgr_user,
            )
        assert exc_strict_block.value.status_code == 403
        assert exc_strict_block.value.detail["code"] == "SMRITI-PRINT-BARCODE-BLOCKED"
        assert exc_strict_block.value.detail["override_eligible"] is False

        # Clean reset Category rule back to Inherit and restore ALLOW_BLOCKED_BARCODE_OVERRIDE=True
        await update_item_category_print_permission(
            req=ItemCategoryPrintPermissionRequest(category="Footwear", allow_barcode_print=None),
            db=session,
            current_user=mgr_user,
        )
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="adm_pg",
                custom_values={"SMRITI.BARCODE.ALLOW_BLOCKED_BARCODE_OVERRIDE": True},
            )
        )


@pytest.mark.asyncio
async def test_sysparameter_cost_price_excluding_vs_including_gst(session_factory):
    company_id = "COMP-001"
    branch_id = "BR-MAIN-001"
    tenant_ctx = TenantContext(company_id=company_id, branch_id=branch_id)
    sfx = uuid.uuid4().hex[:6].upper()

    async with session_factory() as session:
        # Ensure global seed defaults are in place and verify COST_PRICE_EXCLUDES_GST defaults to True (Excluding GST)
        svc_pol = POPolicyConfigService(session, tenant_ctx)
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="test_cost",
                custom_values={
                    "SMRITI.PURCHASE.ORDER.COST_TAX_MODE": "EXCLUSIVE",
                },
            )
        )
        mode, excl_flag = await CostManagementEngine.resolve_cost_tax_mode(session, company_id, branch_id)
        assert mode == "EXCLUSIVE"
        assert excl_flag is True

        sup = Supplier(
            id=f"sup-cost-{sfx}",
            company_id=company_id,
            branch_id=branch_id,
            name=f"Cost Supplier {sfx}",
            code=f"SUPC-{sfx}",
        )
        wh = await session.scalar(select(Warehouse).where(Warehouse.company_id == company_id).limit(1))
        if not wh:
            wh = Warehouse(
                id=f"wh-cost-{sfx}",
                company_id=company_id,
                branch_id=branch_id,
                name="Main Warehouse",
                code=f"WH-{sfx}",
                is_active=True,
            )
            session.add(wh)
        session.add(sup)
        await session.flush()

        _, var1, prod1 = await _ensure_sku_with_product(session, company_id, branch_id, suffix=f"C1{sfx}")
        p_svc = PurchaseService(session, tenant_ctx)

        # 1) EXCLUSIVE (default): basic cost 500 + GST @5% -> subtotal 500, tax 25, total 525
        po_excl = await p_svc.create_purchase_order(
            PurchaseOrderCreate(
                order_no=f"PO-EXC-{sfx}",
                supplier_id=sup.id,
                warehouse_id=wh.id,
                items=[
                    PurchaseOrderItemCreate(
                        product_id=prod1.id,
                        variant_id=var1.id,
                        code=prod1.code,
                        name=prod1.name,
                        quantity=Decimal("1"),
                        cost_price=Decimal("500.00"),
                        gst_rate=Decimal("5.00"),
                    )
                ],
            ),
            cost_tax_mode="EXCLUSIVE",
        )
        assert Decimal(str(po_excl.subtotal)) == Decimal("500.00")
        assert Decimal(str(po_excl.tax_total)) == Decimal("25.00")
        assert Decimal(str(po_excl.grand_total)) == Decimal("525.00")

        # 2) Toggle sysparameter to INCLUSIVE -> entered cost 525 @ 5% normalizes to base 500.00 excl. GST across PO, GRN & WAC
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="test_cost",
                custom_values={"SMRITI.COSTING.COST_PRICE_EXCLUDES_GST": False},
            )
        )
        mode_inc, excl_flag_inc = await CostManagementEngine.resolve_cost_tax_mode(session, company_id, branch_id)
        assert mode_inc == "INCLUSIVE"
        assert excl_flag_inc is False

        po_incl = await p_svc.create_purchase_order(
            PurchaseOrderCreate(
                order_no=f"PO-INC-{sfx}",
                supplier_id=sup.id,
                warehouse_id=wh.id,
                items=[
                    PurchaseOrderItemCreate(
                        product_id=prod1.id,
                        variant_id=var1.id,
                        code=prod1.code,
                        name=prod1.name,
                        quantity=Decimal("1"),
                        cost_price=Decimal("525.00"),
                        gst_rate=Decimal("5.00"),
                    )
                ],
            ),
            cost_tax_mode="INCLUSIVE",
        )
        assert Decimal(str(po_incl.subtotal)) == Decimal("500.00")
        assert Decimal(str(po_incl.tax_total)) == Decimal("25.00")
        assert Decimal(str(po_incl.grand_total)) == Decimal("525.00")

        # GRN post reads sysparameter automatically when cost_tax_mode omitted -> normalizes 525 -> 500 in receipt & WAC valuation
        grn_incl = await p_svc.create_purchase_receipt(
            PurchaseReceiptCreate(
                receipt_no=f"GRN/INC/{sfx}",
                supplier_id=sup.id,
                warehouse_id=wh.id,
                items=[
                    PurchaseReceiptItemCreate(
                        product_id=prod1.id,
                        variant_id=var1.id,
                        code=prod1.code,
                        name=prod1.name,
                        quantity_ordered=Decimal("2"),
                        quantity_received=Decimal("2"),
                        cost_price=Decimal("525.00"),
                        gst_rate=Decimal("5.00"),
                        mrp=Decimal("1499.00"),
                    )
                ],
            )
        )
        assert Decimal(str(grn_incl.subtotal)) == Decimal("1000.00")
        assert Decimal(str(grn_incl.tax_total)) == Decimal("50.00")
        assert Decimal(str(grn_incl.grand_total)) == Decimal("1050.00")

        pcv = await session.scalar(
            select(ProductCostValuation).where(ProductCostValuation.product_id == prod1.id)
        )
        assert pcv is not None
        assert Decimal(str(pcv.weighted_average_cost)) == Decimal("500.00")

        # Restore default EXCLUSIVE on company policy
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="test_cost",
                custom_values={"SMRITI.COSTING.COST_PRICE_EXCLUDES_GST": True},
            )
        )


@pytest.mark.asyncio
async def test_po_backdated_guard_sysparameter_and_bill_prefix_numbering(session_factory):
    from app.models.numbering import DocumentSeries
    from app.models.purchase import Supplier
    from app.schemas.purchase import PurchaseOrderCreate, PurchaseOrderItemCreate
    from app.schemas.vendor_product_assignment import POPolicyApplyRequest
    from app.services.po_policy_config_service import POPolicyConfigService
    from app.services.purchase import PurchaseService

    company_id = "COMP-001"
    branch_id = "BR-MAIN-001"
    tenant_ctx = TenantContext(company_id=company_id, branch_id=branch_id)
    sfx = uuid.uuid4().hex[:6].upper()
    today_ist = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    yesterday_str = (today_ist - timedelta(days=1)).isoformat()
    tomorrow_str = (today_ist + timedelta(days=1)).isoformat()

    async with session_factory() as session:
        svc_pol = POPolicyConfigService(session, tenant_ctx)
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="test_date",
                custom_values={"SMRITI.PURCHASE.ORDER.ALLOW_BACKDATED_PO": False},
            )
        )
        pol = await svc_pol.get_policy()
        assert pol.allow_backdated_po is False

        sup = Supplier(
            id=f"sup-dt-{sfx}",
            company_id=company_id,
            branch_id=branch_id,
            name=f"Date Supplier {sfx}",
            code=f"SUPDT-{sfx}",
        )
        wh = await session.scalar(select(Warehouse).where(Warehouse.company_id == company_id).limit(1))
        if not wh:
            wh = Warehouse(
                id=f"wh-dt-{sfx}",
                company_id=company_id,
                branch_id=branch_id,
                name="Main Warehouse",
                code=f"WHDT-{sfx}",
                is_active=True,
            )
            session.add(wh)
        session.add(sup)
        ds = DocumentSeries(
            id=f"ser-po-{sfx}",
            company_id=company_id,
            company_code=company_id,
            branch_id=branch_id,
            name=f"Tattly PO Series {sfx}",
            document_type="PURCHASE_ORDER",
            transaction_group="PURCHASE",
            module="Purchase",
            terminal_id="COMMON",
            is_common_across_terminals=True,
            prefix="TTPO",
            running_length=4,
            start_number=1,
            current_number=4,
            mode="Auto",
            is_active=True,
            is_deleted=False,
        )
        session.add(ds)
        await session.flush()

        _, var1, prod1 = await _ensure_sku_with_product(session, company_id, branch_id, suffix=f"D1{sfx}")
        p_svc = PurchaseService(session, tenant_ctx)

        # Bill prefix / DocumentSeries drives next PO number cleanly
        next_info = await p_svc.get_next_order_number("PO")
        assert next_info["prefix"] == "TTPO"
        assert next_info["suggested_order_no"].startswith("TTPO/")
        assert next_info["next_number"] >= 5

        # Backdated PO blocked by default
        with pytest.raises(HTTPException) as exc_past:
            await p_svc.create_purchase_order(
                PurchaseOrderCreate(
                    order_no=f"TTPO-PAST-{sfx}",
                    order_date=yesterday_str,
                    supplier_id=sup.id,
                    warehouse_id=wh.id,
                    items=[
                        PurchaseOrderItemCreate(
                            product_id=prod1.id,
                            variant_id=var1.id,
                            code=prod1.code,
                            name=prod1.name,
                            quantity=Decimal("1"),
                            cost_price=Decimal("500.00"),
                            gst_rate=Decimal("5.00"),
                        )
                    ],
                ),
                allow_backdated_po=pol.allow_backdated_po,
            )
        assert exc_past.value.status_code == 422
        assert exc_past.value.detail["code"] == "SMRITI-PO-BACKDATED-NOT-ALLOWED"

        # Future PO blocked when locked to today's date
        with pytest.raises(HTTPException) as exc_future:
            await p_svc.create_purchase_order(
                PurchaseOrderCreate(
                    order_no=f"TTPO-FUT-{sfx}",
                    order_date=tomorrow_str,
                    supplier_id=sup.id,
                    warehouse_id=wh.id,
                    items=[
                        PurchaseOrderItemCreate(
                            product_id=prod1.id,
                            variant_id=var1.id,
                            code=prod1.code,
                            name=prod1.name,
                            quantity=Decimal("1"),
                            cost_price=Decimal("500.00"),
                            gst_rate=Decimal("5.00"),
                        )
                    ],
                ),
                allow_backdated_po=pol.allow_backdated_po,
            )
        assert exc_future.value.status_code == 422
        assert exc_future.value.detail["code"] == "SMRITI-PO-DATE-MUST-BE-TODAY"

        # Today's PO succeeds and records order_date in rule_snapshots
        po_today = await p_svc.create_purchase_order(
            PurchaseOrderCreate(
                order_no=f"TTPO-TDY-{sfx}",
                order_date=today_ist.isoformat(),
                supplier_id=sup.id,
                warehouse_id=wh.id,
                items=[
                    PurchaseOrderItemCreate(
                        product_id=prod1.id,
                        variant_id=var1.id,
                        code=prod1.code,
                        name=prod1.name,
                        quantity=Decimal("1"),
                        cost_price=Decimal("500.00"),
                        gst_rate=Decimal("5.00"),
                    )
                ],
            ),
            allow_backdated_po=pol.allow_backdated_po,
        )
        assert po_today.rule_snapshots["order_date"] == today_ist.isoformat()

        # Enable ALLOW_BACKDATED_PO in sysparameter -> backdated PO succeeds cleanly
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="test_date",
                custom_values={"SMRITI.PURCHASE.ORDER.ALLOW_BACKDATED_PO": True},
            )
        )
        pol_open = await svc_pol.get_policy()
        assert pol_open.allow_backdated_po is True

        po_backdated = await p_svc.create_purchase_order(
            PurchaseOrderCreate(
                order_no=f"TTPO-OLD-{sfx}",
                order_date=yesterday_str,
                supplier_id=sup.id,
                warehouse_id=wh.id,
                items=[
                    PurchaseOrderItemCreate(
                        product_id=prod1.id,
                        variant_id=var1.id,
                        code=prod1.code,
                        name=prod1.name,
                        quantity=Decimal("1"),
                        cost_price=Decimal("500.00"),
                        gst_rate=Decimal("5.00"),
                    )
                ],
            ),
            allow_backdated_po=pol_open.allow_backdated_po,
        )
        assert po_backdated.rule_snapshots["order_date"] == yesterday_str

        # Restore strict default False
        await svc_pol.apply_policy(
            POPolicyApplyRequest(
                confirmed=True,
                applied_by="test_date",
                custom_values={"SMRITI.PURCHASE.ORDER.ALLOW_BACKDATED_PO": False},
            )
        )
