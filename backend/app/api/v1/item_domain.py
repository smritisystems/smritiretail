"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.82.0
Created      : 2026-09-28
Modified     : 2026-10-15
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Domain API Gateway
"""

from typing import Dict, Any, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import get_company_db, get_db, get_current_user, require_role, require_permission
from ...models.auth import UserRole
from ...services.item_domain_svc import ItemDomainService, BusinessLogicError
from ...utils.cost_mask import apply_cost_mask, extract_caller_role, resolve_cost_mask_cipher
from ...schemas.item_master import (
    ItemStyleCreateRequest,
    ItemStyleResponse,
    ItemVariantCreateRequest,
    ItemVariantResponse,
    ItemVariantUpdateRequest,
    ItemVariantDeletionStatusResponse,
    ItemVariantHardDeleteResponse,
    ItemBarcodeCreateRequest,
    ItemBarcodePrintPermissionRequest,
    ItemBarcodeReclassifyRequest,
    ItemBarcodeBulkReclassifyPreviewRequest,
    ItemBarcodeBulkReclassifyPreviewResponse,
    ItemBarcodeBulkReclassifyCommitRequest,
    ItemBarcodeBulkReclassifyCommitResponse,
    ItemBarcodeResponse,
    ItemCategoryPrintPermissionRequest,
    ItemLookupsResponse,
    ItemReadinessResponse,
    BulkGstUpdateRequest,
    BulkGstUpdateResponse,
)

router = APIRouter()


# ---------------------------------------------------------------------------
# 1. ItemStyle Domain Endpoints
# ---------------------------------------------------------------------------

@router.get("/item-styles", response_model=List[ItemStyleResponse], summary="List Item Styles")
async def list_item_styles(
    category: Optional[str] = Query(None, description="Filter by category"),
    brand: Optional[str] = Query(None, description="Filter by brand"),
    query: Optional[str] = Query(None, description="Search across style code, name, brand"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Lists parent ItemStyles with variant and barcode count telemetry."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    styles = await ItemDomainService.list_styles(
        session=db,
        category=category,
        brand=brand,
        query=query,
        limit=limit,
        offset=offset,
        company_id=company_id,
    )
    return styles


@router.post(
    "/item-styles",
    deprecated=True,
    status_code=status.HTTP_410_GONE,
    summary="Create Item Style (Deprecated)",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def create_item_style(
    req: Optional[ItemStyleCreateRequest] = None,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Deprecated endpoint. Returns HTTP 410 Gone."""
    raise HTTPException(
        status_code=status.HTTP_410_GONE,
        detail="This endpoint is deprecated. Use POST /api/v1/inventory/ or POST /api/v1/universal/items.",
    )


@router.get("/item-styles/{style_id}", response_model=ItemStyleResponse, summary="Get Item Style by ID or Code")
async def get_item_style_details(
    style_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Fetches ItemStyle by surrogate ID or style_code."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    style = await ItemDomainService.get_style(db, style_id, company_id=company_id)
    if not style:
        raise HTTPException(status_code=404, detail=f"Item style '{style_id}' not found.")

    v_count = len([v for v in style.variants if not v.is_deleted])
    b_count = sum(len([b for b in v.barcodes if not b.is_deleted]) for v in style.variants)

    return ItemStyleResponse(
        id=style.id,
        style_code=style.item_code,
        style_name=style.item_name,
        item_type=style.item_type,
        category=style.category,
        department=style.department,
        brand=style.brand,
        vendor_code=style.vendor_code,
        hsn_code=style.hsn_code,
        tax_rate=float(style.tax_rate or 18.0),
        primary_uom=style.primary_uom,
        gender=style.gender,
        product_type=style.product_type,
        heel_type=style.heel_type,
        upper_material=style.upper_material,
        outsole_material=style.outsole_material,
        collection_type=style.collection_type,
        status=style.status or "ACTIVE",
        is_inventory_yn=style.is_inventory_yn,
        is_billable_yn=style.is_billable_yn,
        is_service_yn=style.is_service_yn,
        variant_count=v_count,
        barcode_count=b_count,
    )


# ---------------------------------------------------------------------------
# 2. ItemVariant Domain Endpoints (Physical Variant Identity)
# ---------------------------------------------------------------------------

@router.get("/item-variants", response_model=List[ItemVariantResponse], summary="List Item Variants")
async def list_item_variants(
    style_id: Optional[str] = Query(None, description="Filter by parent style ID"),
    color: Optional[str] = Query(None, description="Filter by color"),
    size: Optional[str] = Query(None, description="Filter by size"),
    query: Optional[str] = Query(None, description="Search by variant SKU or name"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Lists physical variants strictly governed by Style + Color + Size."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    variants = await ItemDomainService.list_variants(
        session=db,
        style_id=style_id,
        color=color,
        size=size,
        query=query,
        limit=limit,
        offset=offset,
        company_id=company_id,
    )
    cipher = await resolve_cost_mask_cipher(db, company_id)
    return apply_cost_mask(variants, role=extract_caller_role(current_user), cipher=cipher)


@router.post(
    "/item-variants",
    response_model=ItemVariantResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Physical Item Variant",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def create_item_variant(
    req: ItemVariantCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Creates or resolves physical ItemVariant strictly governed by Style + Color + Size.
    MRP does NOT participate in variant identity. Pricing is recorded in the Pricing Domain.
    Persists Phase 2 domain configurations (UOM, Pricing, Tax, Purchasing, Sales, Inventory Policy).
    """
    company_id = getattr(current_user, "company_id", "COMP-001")
    branch_id = getattr(current_user, "branch_id", None)
    try:
        variant, pbe, barcode = await ItemDomainService.create_variant(
            session=db,
            req=req,
            company_id=company_id,
            branch_id=branch_id,
        )
        loaded = await ItemDomainService.get_variant(db, variant.id, company_id=company_id)
        return ItemVariantResponse(**ItemDomainService._serialize_variant_response(loaded or variant))
    except BusinessLogicError as ble:
        if ble.code == "ITEM_MASTER_VALIDATION_ERROR":
            raise HTTPException(
                status_code=422,
                detail={
                    "error": {
                        "code": "ITEM_MASTER_VALIDATION_ERROR",
                        "message": "Please correct the highlighted fields.",
                        "status": 422,
                        "fields": [
                            {
                                "field": "sku",
                                "message": ble.message,
                            }
                        ],
                    }
                },
            )
        if ble.code in ("SMRITI-SKU-COLLISION", "SMRITI-SYNTHETIC-BARCODE-PROHIBITED"):
            raise HTTPException(status_code=409 if ble.code == "SMRITI-SKU-COLLISION" else 422, detail=ble.message)
        raise HTTPException(status_code=400, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get("/item-domain/propose-sku", summary="Propose Candidate Internal SKU (Read-Only Proposal)")
@router.get("/propose-sku", summary="Propose Candidate Internal SKU (Read-Only Proposal)")
async def propose_internal_sku(
    style_code: Optional[str] = Query(None, description="Optional style code"),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Proposes an internal candidate SKU (e.g. SMR-ITM-000184).
    Zero persistence, zero counter burn. Requires explicit user approval before saving.
    """
    company_id = getattr(current_user, "company_id", "COMP-001")
    return await ItemDomainService.propose_sku(db, company_id=company_id, style_code=style_code)


@router.get("/item-variants/{variant_id}", response_model=ItemVariantResponse, summary="Get Item Variant by ID or SKU")
async def get_item_variant_details(
    variant_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Fetches physical variant with all Phase 2 policies, barcodes, and readiness telemetry."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    variant = await ItemDomainService.get_variant(db, variant_id, company_id=company_id)
    if not variant:
        raise HTTPException(status_code=404, detail=f"Item variant '{variant_id}' not found.")
    dto = ItemVariantResponse(**ItemDomainService._serialize_variant_response(variant))
    cipher = await resolve_cost_mask_cipher(db, company_id)
    return apply_cost_mask(dto, role=extract_caller_role(current_user), cipher=cipher)


@router.get("/item-variants/{variant_id}/readiness", response_model=ItemReadinessResponse, summary="Get Item Variant Readiness Evaluation")
async def get_item_variant_readiness(
    variant_id: str,
    require_barcode: bool = Query(False, description="Whether active primary barcode is mandatory for sale"),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Evaluates readiness of an ItemVariant, returning structured blocking reasons."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    try:
        readiness = await ItemDomainService.get_variant_readiness(
            session=db,
            variant_id=variant_id,
            company_id=company_id,
            require_barcode=require_barcode,
        )
        return ItemReadinessResponse(**readiness)
    except BusinessLogicError as ble:
        raise HTTPException(status_code=404, detail=ble.message)


@router.put(
    "/item-variants/{variant_id}/settings",
    response_model=ItemVariantResponse,
    summary="Update Item Variant Phase 2 Settings",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def update_item_variant_settings(
    variant_id: str,
    settings: Dict[str, Any],
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Updates Phase 2 domain settings (UOM, Pricing, Tax, Purchasing, Sales, Inventory Policy) for a variant."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    branch_id = getattr(current_user, "branch_id", None)
    try:
        updated = await ItemDomainService.save_variant_phase2_settings(
            session=db,
            variant_id=variant_id,
            data=settings,
            company_id=company_id,
            branch_id=branch_id,
        )
        return ItemVariantResponse(**ItemDomainService._serialize_variant_response(updated))
    except BusinessLogicError as ble:
        raise HTTPException(status_code=400, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.get(
    "/item-variants/{variant_id}/deletion-status",
    response_model=ItemVariantDeletionStatusResponse,
    summary="Check Variant Hard-Deletion Eligibility & Transaction Dependencies",
)
async def check_item_variant_deletion_status(
    variant_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Evaluates whether an ItemVariant can safely be permanently hard-deleted.
    Checks across all 11 transactional tables (Sales, Purchase, Inventory, Stock Movements).
    Returns can_hard_delete: bool, transaction_count: int, and itemized blocking_reasons.
    """
    company_id = getattr(current_user, "company_id", "COMP-001")
    try:
        status_data = await ItemDomainService.check_variant_deletion_status(
            session=db,
            variant_id_or_sku=variant_id,
            company_id=company_id,
        )
        return ItemVariantDeletionStatusResponse(**status_data)
    except BusinessLogicError as ble:
        raise HTTPException(status_code=404, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete(
    "/item-variants/{variant_id}/hard-delete",
    response_model=ItemVariantHardDeleteResponse,
    summary="Permanently Hard Delete an Un-transacted Item Variant",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def hard_delete_item_variant(
    variant_id: str,
    delete_parent_if_empty: bool = Query(True, description="Whether to also purge parent ItemStyle if no variants remain"),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Guarded permanent physical deletion of an un-transacted ItemVariant.
    Purges variant, barcodes, price revisions, settings, and legacy product entry.
    Frees unique SKU and Barcode strings for reuse.
    Emits an immutable WORM audit log in ComplianceImmutableAuditLog.
    Returns HTTP 409 Conflict if ANY transaction exists.
    Restricted to Manager and SysAdmin roles.
    """
    company_id = getattr(current_user, "company_id", "COMP-001")
    user_id = getattr(current_user, "id", "SYSTEM")
    try:
        res = await ItemDomainService.hard_delete_variant(
            session=db,
            variant_id_or_sku=variant_id,
            company_id=company_id,
            current_user=current_user,
        )
        return ItemVariantHardDeleteResponse(**res)
    except BusinessLogicError as ble:
        if ble.code in ("SMRITI-CANNOT-DELETE-TRANSACTED", "SMRITI-VARIANT-TRANSACTED"):
            raise HTTPException(status_code=409, detail=ble.message)
        if ble.code in ("SMRITI-VARIANT-NOT-FOUND", "SMRITI-DATA-004"):
            raise HTTPException(status_code=404, detail=ble.message)
        raise HTTPException(status_code=400, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.put(
    "/item-variants/{variant_id}",
    response_model=ItemVariantResponse,
    summary="Update Item Variant (Identity Correction or Commercial Fields)",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def update_item_variant(
    variant_id: str,
    req: ItemVariantUpdateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Updates an ItemVariant.
    If un-transacted: allows correcting Color, Size, SKU, and Barcode (with collision checks).
    If transacted: locks identity fields; allows updating commercial prices, tax, and active status.
    """
    company_id = getattr(current_user, "company_id", "COMP-001")
    try:
        updated = await ItemDomainService.update_variant(
            session=db,
            variant_id_or_sku=variant_id,
            req=req,
            company_id=company_id,
            current_user=current_user,
        )
        return ItemVariantResponse(**ItemDomainService._serialize_variant_response(updated))
    except HTTPException:
        raise
    except BusinessLogicError as ble:
        if ble.code == "SMRITI-IDENTITY-TRANSACTED":
            raise HTTPException(status_code=409, detail=ble.message)
        if ble.code in ("SMRITI-SKU-COLLISION", "SMRITI-BARCODE-COLLISION", "SMRITI-VARIANT-COMBINATION-COLLISION"):
            raise HTTPException(status_code=409, detail=ble.message)
        if ble.code in ("SMRITI-VARIANT-NOT-FOUND", "SMRITI-DATA-004"):
            raise HTTPException(status_code=404, detail=ble.message)
        raise HTTPException(status_code=400, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch(
    "/item-variants/{variant_id}/status",
    response_model=ItemVariantResponse,
    summary="Toggle Variant Active Status (Deactivate / Activate)",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def toggle_item_variant_status(
    variant_id: str,
    is_active: bool = Query(..., description="Target active status (true to activate, false to deactivate)"),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Activates or deactivates an ItemVariant.
    Deactivated variants are barred from new POS billing and procurement.
    All historical data is preserved.
    """
    company_id = getattr(current_user, "company_id", "COMP-001")
    try:
        req = ItemVariantUpdateRequest(is_active=is_active)
        updated = await ItemDomainService.update_variant(
            session=db,
            variant_id_or_sku=variant_id,
            req=req,
            company_id=company_id,
            current_user=current_user,
        )
        return ItemVariantResponse(**ItemDomainService._serialize_variant_response(updated))
    except BusinessLogicError as ble:
        if ble.code in ("SMRITI-VARIANT-NOT-FOUND", "SMRITI-DATA-004"):
            raise HTTPException(status_code=404, detail=ble.message)
        raise HTTPException(status_code=400, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


# ---------------------------------------------------------------------------
# 3. ItemBarcode Domain Endpoints (Physical Optical Identity)
# ---------------------------------------------------------------------------

@router.get("/item-domain/item-barcodes", response_model=List[ItemBarcodeResponse], summary="List Item Barcodes")
@router.get("/item-barcodes", response_model=List[ItemBarcodeResponse], summary="List Item Barcodes")
async def list_item_barcodes(
    variant_id: Optional[str] = Query(None, description="Filter by physical variant ID"),
    barcode: Optional[str] = Query(None, description="Filter by exact barcode"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Lists registered barcodes with multi-MRP price linkages."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    barcodes = await ItemDomainService.list_barcodes(
        session=db,
        variant_id=variant_id,
        barcode=barcode,
        limit=limit,
        offset=offset,
        company_id=company_id,
    )
    return barcodes


@router.post(
    "/item-domain/item-barcodes",
    response_model=ItemBarcodeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Item Barcode",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
                UserRole.INVENTORY_MANAGER,
            )
        )
    ],
)
@router.post(
    "/item-barcodes",
    response_model=ItemBarcodeResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Item Barcode",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
                UserRole.INVENTORY_MANAGER,
            )
        )
    ],
)
async def create_item_barcode(
    req: ItemBarcodeCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Registers a physical barcode linked to a specific physical variant and price point."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    branch_id = getattr(current_user, "branch_id", None)
    try:
        b_obj = await ItemDomainService.create_barcode(
            session=db,
            req=req,
            company_id=company_id,
            branch_id=branch_id,
        )
        return (await ItemDomainService.build_barcode_responses(db, [b_obj], company_id=company_id))[0]
    except BusinessLogicError as ble:
        raise HTTPException(status_code=409, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.delete(
    "/item-domain/item-barcodes/{barcode_id}",
    response_model=dict,
    summary="Delete / Retire Item Barcode",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
@router.delete(
    "/item-barcodes/{barcode_id}",
    response_model=dict,
    summary="Delete / Retire Item Barcode",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
async def delete_item_barcode(
    barcode_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Soft-deletes an un-transacted or non-printed secondary barcode entry from a variant. Restricted to Manager/Admin roles."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    try:
        return await ItemDomainService.delete_barcode(
            session=db,
            barcode_id=barcode_id,
            company_id=company_id,
            current_user=current_user,
        )
    except BusinessLogicError as ble:
        status_code = 404 if ble.code == "SMRITI-BARCODE-NOT-FOUND" else 409
        raise HTTPException(status_code=status_code, detail=ble.message)


@router.patch(
    "/item-domain/item-barcodes/{barcode_id}/print-permission",
    response_model=ItemBarcodeResponse,
    summary="Update Barcode-Level Tri-State Print Permission",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
@router.patch(
    "/item-barcodes/{barcode_id}/print-permission",
    response_model=ItemBarcodeResponse,
    summary="Update Barcode-Level Tri-State Print Permission",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
async def update_item_barcode_print_permission(
    barcode_id: str,
    req: ItemBarcodePrintPermissionRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Updates allow_barcode_print (None=Inherit, True=Yes, False=No) at the Barcode level with WORM audit log."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    fields_set = getattr(req, "model_fields_set", set())
    eff_perm = (
        req.allow_barcode_print
        if ("allow_barcode_print" in fields_set or req.allow_non_gs1_print is None)
        else req.allow_non_gs1_print
    )
    try:
        return await ItemDomainService.update_barcode_print_permission(
            session=db,
            barcode_id=barcode_id,
            allow_barcode_print=eff_perm,
            company_id=company_id,
            current_user=current_user,
        )
    except BusinessLogicError as ble:
        status_code = 404 if ble.code == "SMRITI-BARCODE-NOT-FOUND" else 409
        raise HTTPException(status_code=status_code, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch(
    "/item-domain/item-barcodes/{barcode_id}/classification",
    response_model=ItemBarcodeResponse,
    summary="Reclassify / Promote Item Barcode to GS1",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
@router.patch(
    "/item-barcodes/{barcode_id}/classification",
    response_model=ItemBarcodeResponse,
    summary="Reclassify / Promote Item Barcode to GS1",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
async def reclassify_item_barcode(
    barcode_id: str,
    req: ItemBarcodeReclassifyRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """One-way in-place promotion of UNREGISTERED/EAN barcode to GS1 with strict Mod-10 check digit and WORM audit."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    try:
        return await ItemDomainService.reclassify_barcode(
            session=db,
            barcode_id=barcode_id,
            classification_code=req.classification_code,
            company_id=company_id,
            reason=req.reason,
            promote_to_primary=req.promote_to_primary,
            current_user=current_user,
        )
    except BusinessLogicError as ble:
        if ble.code == "SMRITI-BARCODE-NOT-FOUND":
            status_code = 404
        elif ble.code in {"CONFLICT_VARIANT_HAS_GS1"}:
            status_code = 409
        else:
            status_code = 400
        raise HTTPException(status_code=status_code, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post(
    "/item-domain/item-barcodes/bulk-reclassify/preview",
    response_model=ItemBarcodeBulkReclassifyPreviewResponse,
    summary="Dry-Run Preview Bulk GS1 Reclassification",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
@router.post(
    "/item-barcodes/bulk-reclassify/preview",
    response_model=ItemBarcodeBulkReclassifyPreviewResponse,
    summary="Dry-Run Preview Bulk GS1 Reclassification",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
async def preview_bulk_reclassify_item_barcodes(
    req: ItemBarcodeBulkReclassifyPreviewRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Evaluates pasted barcodes against strict GTIN + Mod-10, variant GS1 conflicts, and print-permission impact."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    try:
        return await ItemDomainService.preview_bulk_reclassify_barcodes(
            session=db,
            barcodes=req.barcodes,
            classification_code=req.classification_code,
            company_id=company_id,
        )
    except BusinessLogicError as ble:
        raise HTTPException(status_code=400, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.post(
    "/item-domain/item-barcodes/bulk-reclassify/commit",
    response_model=ItemBarcodeBulkReclassifyCommitResponse,
    summary="Commit Bulk GS1 Reclassification",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
@router.post(
    "/item-barcodes/bulk-reclassify/commit",
    response_model=ItemBarcodeBulkReclassifyCommitResponse,
    summary="Commit Bulk GS1 Reclassification",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
async def commit_bulk_reclassify_item_barcodes(
    req: ItemBarcodeBulkReclassifyCommitRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Atomically promotes READY barcodes to GS1, demotes prior non-GS1 primaries, syncs Product.barcode, and logs WORM audit."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    try:
        return await ItemDomainService.commit_bulk_reclassify_barcodes(
            session=db,
            barcodes=req.barcodes,
            classification_code=req.classification_code,
            reason=req.reason,
            company_id=company_id,
            promote_to_primary=req.promote_to_primary,
            current_user=current_user,
        )
    except BusinessLogicError as ble:
        status_code = 409 if ble.code in {"SMRITI-BARCODE-RECLASSIFY-NONE-READY", "CONFLICT_VARIANT_HAS_GS1"} else 400
        raise HTTPException(status_code=status_code, detail=ble.message)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc))


@router.patch(
    "/item-domain/item-variants/{variant_id}/print-permission",
    response_model=dict,
    summary="Update SKU/Variant-Level Tri-State Print Permission",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
@router.patch(
    "/item-variants/{variant_id}/print-permission",
    response_model=dict,
    summary="Update SKU/Variant-Level Tri-State Print Permission",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
async def update_item_variant_print_permission(
    variant_id: str,
    req: ItemBarcodePrintPermissionRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Updates allow_barcode_print (None=Inherit, True=Yes, False=No) at the SKU/Product variant level."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    eff_perm = req.allow_barcode_print if "allow_barcode_print" in getattr(req, "model_fields_set", set()) else req.allow_non_gs1_print
    try:
        return await ItemDomainService.update_variant_print_permission(
            session=db,
            variant_id=variant_id,
            allow_barcode_print=eff_perm,
            company_id=company_id,
            current_user=current_user,
        )
    except BusinessLogicError as ble:
        raise HTTPException(status_code=404 if "NOT-FOUND" in ble.code else 409, detail=ble.message)


@router.patch(
    "/item-domain/item-styles/{style_id}/print-permission",
    response_model=dict,
    summary="Update Style/Article-Level Tri-State Print Permission",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
@router.patch(
    "/item-styles/{style_id}/print-permission",
    response_model=dict,
    summary="Update Style/Article-Level Tri-State Print Permission",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
async def update_item_style_print_permission(
    style_id: str,
    req: ItemBarcodePrintPermissionRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Updates allow_barcode_print (None=Inherit, True=Yes, False=No) at the Style/Article level."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    eff_perm = req.allow_barcode_print if "allow_barcode_print" in getattr(req, "model_fields_set", set()) else req.allow_non_gs1_print
    try:
        return await ItemDomainService.update_style_print_permission(
            session=db,
            style_id=style_id,
            allow_barcode_print=eff_perm,
            company_id=company_id,
            current_user=current_user,
        )
    except BusinessLogicError as ble:
        raise HTTPException(status_code=404 if "NOT-FOUND" in ble.code else 409, detail=ble.message)


@router.patch(
    "/item-domain/item-categories/print-permission",
    response_model=dict,
    summary="Update Category-Level Tri-State Print Permission",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
@router.patch(
    "/item-categories/print-permission",
    response_model=dict,
    summary="Update Category-Level Tri-State Print Permission",
    dependencies=[
        Depends(
            require_role(
                UserRole.SYSADMIN,
                UserRole.ADMIN,
                UserRole.MANAGER,
                UserRole.STORE_MANAGER,
                UserRole.BRANCH_ADMIN,
            )
        )
    ],
)
async def update_item_category_print_permission(
    req: ItemCategoryPrintPermissionRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Updates allow_barcode_print (None=Inherit, True=Yes, False=No) at the Category lookup level."""
    company_id = getattr(current_user, "company_id", "COMP-001")
    return await ItemDomainService.update_category_print_permission(
        session=db,
        category=req.category,
        allow_barcode_print=req.allow_barcode_print,
        company_id=company_id,
        current_user=current_user,
    )


# ---------------------------------------------------------------------------
# 4. Governed Master Lookups Domain Endpoint
# ---------------------------------------------------------------------------

@router.get("/item-domain/lookups", response_model=ItemLookupsResponse, summary="Get Governed Catalog Lookups")
async def get_item_governed_lookups(
    control_db: AsyncSession = Depends(get_db),
    tenant_db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Fetches approved lookup values across all governed dimensions from the System Master
    (master_values) including Barcode Classification (GS1, UNREGISTERED, EAN).
    """
    company_id = getattr(current_user, "company_id", None)
    lookups = await ItemDomainService.get_governed_lookups(
        control_db,
        company_id=company_id,
        tenant_db=tenant_db,
    )
    return ItemLookupsResponse(dimensions=lookups)


# ---------------------------------------------------------------------------
# 5. Catalog Review Triage & Activation Domain Endpoint
# ---------------------------------------------------------------------------

@router.post(
    "/item-domain/triage",
    summary="Triage Catalog Review Items and Activate Footwear Styles",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER))],
)
async def triage_catalog_review_items(
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Audits and resolves items currently in REQUIRES_REVIEW status:
    - Preserves QUAR-* items as REQUIRES_REVIEW
    - Sets primary_uom (PRS) and tax_rate (5.00% for footwear)
    - Transitions legitimate styles to ACTIVE
    - Activates child item_variants and aligns tax rates
    - Backfills child company_id values across all catalog tables
    """
    from ...services.item.item_review_triage_svc import ItemReviewTriageService
    result = await ItemReviewTriageService.triage_requires_review_items(db, auto_commit=True)
    backfill = await ItemReviewTriageService.backfill_child_company_ids(db, auto_commit=True)
    return {
        "status": "SUCCESS",
        "triage": result,
        "backfill": backfill,
    }


@router.post(
    "/item-domain/bulk-update-gst",
    response_model=BulkGstUpdateResponse,
    summary="Bulk Update or Auto-Fix Missing / Zero GST Rates Across Item Master",
    dependencies=[Depends(require_permission("item_master", "EDIT"))],
)
async def bulk_update_item_master_gst(
    req: BulkGstUpdateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Atomically updates GST rates across items, item_variants, products, and item_tax_profiles.
    Supports setting an explicit slab on selected products or auto-fixing NULL/0% (and optionally 12%)
    to 5% (<= Rs.2,500) / 18% (> Rs.2,500) while preserving QUAR-* quarantine items.
    """
    from decimal import Decimal
    from ...services.gst_governance import bulk_update_gst_across_catalog

    company_id = getattr(current_user, "company_id", "COMP-001")
    try:
        res = await bulk_update_gst_across_catalog(
            db,
            company_id=company_id,
            mode=req.mode,
            target_gst_rate=Decimal(str(req.target_gst_rate)) if req.target_gst_rate is not None else None,
            use_price_slab=req.use_price_slab,
            product_ids=req.product_ids,
            include_retired_12=req.include_retired_12,
        )
        await db.commit()
        return BulkGstUpdateResponse(**res)
    except ValueError as val_err:
        raise HTTPException(status_code=422, detail=str(val_err))
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))


