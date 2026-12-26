"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.16.0
Created      : 2026-08-23
Modified     : 2026-10-07
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from typing import Dict, Any, List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ...api.deps import (
    TenantContext,
    get_company_db,
    get_current_user,
    get_db,
    get_tenant_context,
    require_role,
)
from ...models.auth import User, UserRole
from ...models.item_master import Item, ItemVariant
from ...models.master_lookup import MasterType, MasterValue
from ...services.compliance_audit import ComplianceAuditService
from ...services.univ_party_svc import UniversalPartyService
from ...services.party_master_svc import UniversalPartyMasterService
from ...services.item_master_svc import UniversalItemMasterService
from ...services.po_item_import_service import parse_po_item_master_excel
from ...services.catalog_validation import CatalogDimensionValidator
from ...services.univ_item_svc import UniversalItemService
from ...utils.cost_mask import apply_cost_mask, extract_caller_role, resolve_cost_mask_cipher
from ...schemas.party_master import (
    PartyCreateRequest,
    PartyResponse,
    PartyMergeRequest,
    PartyMergeResponse,
    LegacyCustomerAdapterResponse,
    LegacySupplierAdapterResponse,
)
from ...schemas.item_master import (
    ItemCreateRequest,
    ItemTaxonomyUpdateRequest,
    ItemResponse,
    ItemBatchItem,
    ItemSerialItem,
    MatrixVariantGenRequest,
    ItemResolutionResponse,
    LegacyProductAdapterResponse,
)

router = APIRouter()


# ---------------------------------------------------------------------------
# Universal Party Master Endpoints (P1.1)
# ---------------------------------------------------------------------------

@router.get("/parties", response_model=List[PartyResponse], summary="Search and list Universal Parties")
async def list_parties(
    role: Optional[str] = Query(None, description="Filter by role: CUSTOMER, SUPPLIER, DEALER, DISTRIBUTOR, TRANSPORTER, SALESMAN, EMPLOYEE"),
    status: Optional[str] = Query(None, description="Filter by status: ACTIVE, INACTIVE, BLOCKED"),
    query: Optional[str] = Query(None, description="Search query across name, code, GSTIN, phone"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Lists parties with polymorphic roles, address, and contact information."""
    parties = await UniversalPartyMasterService.list_parties(
        session=db,
        role_type=role,
        status=status,
        query=query,
        limit=limit,
        offset=offset,
    )
    return parties


@router.post(
    "/parties",
    response_model=PartyResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Universal Party",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE))],
)
async def create_party(
    req: PartyCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Atomically creates a Universal Party with multi-roles and operational profiles."""
    try:
        party = await UniversalPartyMasterService.create_party(session=db, req=req)
        return party
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/parties/{party_id}", response_model=PartyResponse, summary="Get Universal Party details")
async def get_party_details(
    party_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Fetches a party record with assigned roles, operational profiles, addresses, and contacts."""
    party = await UniversalPartyMasterService.get_party_by_id(db, party_id)
    if not party:
        raise HTTPException(status_code=404, detail=f"Party '{party_id}' not found.")
    return party


@router.post(
    "/parties/{party_id}/roles",
    summary="Assign or toggle role on Party",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE))],
)
async def assign_or_toggle_party_role(
    party_id: str,
    role_type: str = Query(..., description="Role: CUSTOMER, SUPPLIER, DEALER, DISTRIBUTOR, TRANSPORTER, SALESMAN, EMPLOYEE"),
    is_active: bool = Query(True),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Assigns or activates/deactivates a polymorphic role on a Party entity."""
    party = await UniversalPartyMasterService.get_party_by_id(db, party_id)
    if not party:
        raise HTTPException(status_code=404, detail=f"Party '{party_id}' not found.")
    role = await UniversalPartyMasterService.add_or_toggle_role(db, party_id, role_type, is_active)
    return {
        "status": "SUCCESS",
        "party_id": party_id,
        "role_type": role.role_type,
        "is_active": role.is_active,
    }


@router.post(
    "/parties/merge",
    response_model=PartyMergeResponse,
    summary="Merge two party entities",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER))],
)
async def merge_parties(
    req: PartyMergeRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Deduplication and merge: transfers roles and profiles from secondary to primary and marks secondary as MERGED."""
    try:
        res = await UniversalPartyMasterService.merge_parties(db, req)
        return res
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/parties/{party_id}/adapter/customer", response_model=LegacyCustomerAdapterResponse, summary="Legacy Customer Adapter")
async def get_legacy_customer_view(
    party_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Compatibility adapter: Presents Universal Party as a legacy Customer object."""
    view = await UniversalPartyMasterService.get_legacy_customer_view(db, party_id)
    if not view:
        raise HTTPException(status_code=404, detail=f"Party '{party_id}' not found.")
    return view


@router.get("/parties/{party_id}/adapter/supplier", response_model=LegacySupplierAdapterResponse, summary="Legacy Supplier Adapter")
async def get_legacy_supplier_view(
    party_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Compatibility adapter: Presents Universal Party as a legacy Supplier object."""
    view = await UniversalPartyMasterService.get_legacy_supplier_view(db, party_id)
    if not view:
        raise HTTPException(status_code=404, detail=f"Party '{party_id}' not found.")
    return view


@router.post(
    "/parties/sync",
    summary="Synchronize legacy customers and suppliers into Universal Party Master",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER))],
)
async def sync_legacy_parties(
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
) -> Dict[str, Any]:
    """Batch synchronizes all customers and suppliers into polymorphic Party records."""
    res = await UniversalPartyService.sync_all_legacy_parties(db)
    return {
        "status": "SUCCESS",
        "result": res,
    }


# ---------------------------------------------------------------------------
# Universal Item Master Endpoints (P1.2)
# ---------------------------------------------------------------------------

@router.get("/items", response_model=List[ItemResponse], summary="Search and list Universal Items")
async def list_items(
    category: Optional[str] = Query(None, description="Filter by category"),
    brand: Optional[str] = Query(None, description="Filter by brand"),
    query: Optional[str] = Query(None, description="Search query across name, code, brand"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Lists items with variants, barcodes, and warehouse locations."""
    items = await UniversalItemMasterService.list_items(
        session=db,
        category=category,
        brand=brand,
        query=query,
        limit=limit,
        offset=offset,
    )
    company_id = current_user.get("company_id") if isinstance(current_user, dict) else getattr(current_user, "company_id", None)
    cipher = await resolve_cost_mask_cipher(db, company_id)
    return apply_cost_mask(items, role=extract_caller_role(current_user), cipher=cipher)


@router.post(
    "/items",
    response_model=ItemResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Create Universal Item",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def create_item(
    req: ItemCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Atomically creates a Universal Item with variants and barcodes."""
    try:
        item = await UniversalItemMasterService.create_item(session=db, req=req)
        return item
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post(
    "/items/import-from-po-excel",
    status_code=status.HTTP_201_CREATED,
    summary="Create Items from PO Excel",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def import_items_from_po_excel(
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_company_db),
    control_db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(get_current_user),
):
    """Create grouped item-master records and variant barcodes from a consolidated PO Excel file."""
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(status_code=400, detail="Please upload an .xlsx purchase-order item file.")

    try:
        payloads = parse_po_item_master_excel(await file.read())
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Unable to read the purchase-order Excel item sheet.") from exc
    if not payloads:
        raise HTTPException(status_code=400, detail="No item rows were found in the purchase-order Excel file.")

    # Register source dimensions first, then validate the canonical values.
    validated_dimensions = {
        "category": set(),
        "style_code": set(),
        "color": set(),
        "size": set(),
    }
    for payload in payloads:
        validated_dimensions["category"].add(payload.get("category"))
        validated_dimensions["style_code"].add(payload.get("style_code"))
        for variant in payload.get("variants", []):
            attributes = variant.get("attributes_json", {})
            validated_dimensions["color"].add(attributes.get("color"))
            validated_dimensions["size"].add(attributes.get("size"))

    company_id = getattr(current_user, "company_id", None)
    branch_id = getattr(current_user, "branch_id", None)
    for dimension, values in validated_dimensions.items():
        type_code = CatalogDimensionValidator.resolve_type_code(dimension)
        master_type = await control_db.scalar(select(MasterType).where(MasterType.code == type_code))
        if not master_type:
            raise HTTPException(status_code=404, detail=f"Master Lookup type '{type_code}' is not configured.")
        for value in sorted(value for value in values if value):
            existing = await control_db.scalar(
                select(MasterValue).where(
                    MasterValue.master_type_id == master_type.id,
                    func.lower(MasterValue.code) == value.casefold(),
                    MasterValue.is_deleted.is_(False),
                    or_(MasterValue.company_id == company_id, MasterValue.company_id.is_(None)),
                    or_(MasterValue.branch_id == branch_id, MasterValue.branch_id.is_(None)),
                )
            )
            if not existing:
                control_db.add(
                    MasterValue(
                        master_type_id=master_type.id,
                        company_id=company_id,
                        branch_id=branch_id,
                        code=value,
                        name=value,
                        data={"source": "PURCHASE_ORDER_EXCEL"},
                        active=True,
                        sort_order=0,
                        is_deleted=False,
                    )
                )
        await control_db.flush()
    await control_db.commit()

    for dimension, values in validated_dimensions.items():
        for value in sorted(value for value in values if value):
            await CatalogDimensionValidator.validate_and_normalize_dimension(
                dimension_field=dimension,
                value=value,
                strict=True,
                control_db=control_db,
            )

    created = []
    skipped = []
    try:
        for payload in payloads:
            existing = await UniversalItemMasterService.get_item_by_code(db, payload["item_code"])
            if existing:
                skipped.append(payload["item_code"])
                continue
            request = ItemCreateRequest(**payload)
            item = await UniversalItemMasterService.create_item(
                session=db,
                req=request,
                commit=False,
            )
            created.append({
                "item_id": item.id,
                "item_code": item.item_code,
                "variant_count": len(payload["variants"]),
                "barcode_count": sum(len(variant["barcodes"]) for variant in payload["variants"]),
            })
        await db.commit()
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=422, detail="The purchase-order items could not be created in Item Master.") from exc

    return {
        "source": file.filename,
        "created": created,
        "skipped_existing": skipped,
        "created_item_count": len(created),
        "created_barcode_count": sum(entry["barcode_count"] for entry in created),
    }


@router.get("/items/resolve", response_model=ItemResolutionResponse, summary="Resolve canonical Item by barcode/SKU/buyer code/serial")
async def resolve_item(
    query: str = Query(..., description="Barcode, Variant SKU, Buyer Article Code, Item Code, or Serial Number"),
    customer_id: Optional[str] = Query(None, description="Optional customer ID for buyer catalog and contract price resolution"),
    branch_id: Optional[str] = Query(None, description="Optional branch or warehouse ID for localized inventory buckets"),
    as_of_date: Optional[str] = Query(None, description="Optional date (YYYY-MM-DD) for temporal contract evaluation"),
    currency: Optional[str] = Query("INR", description="Transaction currency (e.g. INR, USD)"),
    customer_group_id: Optional[str] = Query(None, description="Optional customer group ID for contract group authorization"),
    place_of_supply: Optional[str] = Query(None, description="2-digit GST state code of destination/place of supply"),
    company_state: Optional[str] = Query("27", description="2-digit GST state code of dispatching company/branch"),
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """
    Authoritative item scanner resolver delegated internally to ProductResolutionService.
    Preserves specialized contract pricing and inventory bucket resolution as fallback.
    """
    from ...services.product_resolution_service import ProductResolutionService
    from decimal import Decimal

    company_id = "COMP-001"
    if isinstance(current_user, dict):
        company_id = current_user.get("company_id", "COMP-001")
    elif current_user:
        company_id = getattr(current_user, "company_id", "COMP-001") or "COMP-001"

    # Step 1: Authoritative canonical & legacy resolution via ProductResolutionService
    res = await ProductResolutionService.resolve(
        session=db,
        company_id=company_id,
        identifier=query,
    )
    if res.success:
        from ...services.item.item_tracking_svc import ItemTrackingService

        item_code_val = ""
        if res.product:
            item_code_val = res.product.get("item_code") or res.product.get("code") or res.sku or ""
        if not item_code_val:
            item_code_val = res.sku or ""

        if res.matched_by == "BARCODE":
            matched_by = "BARCODE"
        elif res.matched_by in ("VARIANT_SKU", "SKU"):
            matched_by = "VARIANT_SKU"
        elif res.matched_by in ("ITEM_CODE", "CODE"):
            matched_by = "ITEM_CODE"
        else:
            matched_by = res.matched_by or "BARCODE"

        inv_buckets = await ItemTrackingService._compute_inventory_buckets(
            session=db,
            item_id=str(res.item_id or res.product_id or ""),
            variant_id=str(res.variant_id) if res.variant_id else None,
            branch_id=branch_id,
            item_code=item_code_val or None,
            variant_sku=res.sku or None,
        )

        resolved_dto = ItemResolutionResponse(
            matched_by=matched_by,
            item_id=res.item_id or res.product_id or "",
            product_id=res.product_id,
            item_code=item_code_val,
            item_name=res.name or "",
            variant_id=res.variant_id,
            variant_sku=res.sku,
            barcode=res.barcode or query,
            hsn_code=res.hsn_code,
            tax_rate=float(res.tax_rate or Decimal("0.00")),
            mrp=float(res.mrp or Decimal("0.00")),
            selling_price=float(res.selling_price or Decimal("0.00")),
            cost_price=float(res.cost_price or Decimal("0.00")),
            primary_uom=res.uom or "NOS",
            least_saleable_qty=float(res.least_saleable_qty or Decimal("1.0000")),
            category=res.category,
            brand=res.brand,
            color=res.color,
            size=res.size,
            customer_article=res.article_no,
            attributes_json=res.product.get("attributes_json") if res.product else None,
            effective_price=float(res.selling_price or Decimal("0.00")),
            currency=currency or "INR",
            physical_on_hand=inv_buckets["physical_on_hand"],
            in_transit_qty=inv_buckets["in_transit_qty"],
            reserved_qty=inv_buckets["reserved_qty"],
            committed_qty=inv_buckets["committed_qty"],
            quarantine_qty=inv_buckets["quarantine_qty"],
            available_to_promise=inv_buckets["available_to_promise"],
            inventory=inv_buckets,
        )
        cipher = await resolve_cost_mask_cipher(db, company_id)
        return apply_cost_mask(resolved_dto, role=extract_caller_role(current_user), cipher=cipher)

    # Step 2: Fallback to UniversalItemMasterService for specialized buyer code/serial lookup
    parsed_date = None
    if as_of_date:
        try:
            from datetime import datetime
            parsed_date = datetime.strptime(as_of_date, "%Y-%m-%d").date()
        except ValueError:
            pass
    fallback_res = await UniversalItemMasterService.resolve_item_by_barcode_or_sku(
        session=db,
        query_str=query,
        customer_id=customer_id,
        branch_id=branch_id,
        as_of_date=parsed_date,
        transaction_currency=currency,
        customer_group_id=customer_group_id,
        place_of_supply=place_of_supply,
        company_state=company_state,
    )
    if not fallback_res:
        raise HTTPException(status_code=404, detail=f"No item found matching '{query}'.")
    cipher = await resolve_cost_mask_cipher(db, company_id)
    return apply_cost_mask(fallback_res, role=extract_caller_role(current_user), cipher=cipher)


@router.get("/items/{item_id}", response_model=ItemResponse, summary="Get Universal Item details")
async def get_item_details(
    item_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Fetches complete item details with variants, barcodes, batches, and locations."""
    item = await UniversalItemMasterService.get_item_by_id(db, item_id)
    if not item:
        raise HTTPException(status_code=404, detail=f"Item '{item_id}' not found.")
    company_id = current_user.get("company_id") if isinstance(current_user, dict) else getattr(current_user, "company_id", None)
    cipher = await resolve_cost_mask_cipher(db, company_id)
    return apply_cost_mask(item, role=extract_caller_role(current_user), cipher=cipher)


@router.put(
    "/items/{item_id}",
    response_model=ItemResponse,
    summary="Update Universal Item taxonomy",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def update_item_taxonomy(
    item_id: str,
    req: ItemTaxonomyUpdateRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Update approved top-level taxonomy fields without replacing unrelated item data."""
    stmt = (
        select(Item)
        .options(
            selectinload(Item.variants).selectinload(ItemVariant.barcodes),
            selectinload(Item.barcodes),
            selectinload(Item.batches),
            selectinload(Item.serials),
            selectinload(Item.locations),
        )
        .where(
            Item.id == item_id,
            Item.company_id == tenant_ctx.company_id,
            Item.is_deleted.is_(False),
        )
        .with_for_update()
    )
    item = (await db.execute(stmt)).scalars().first()
    if not item:
        raise HTTPException(status_code=404, detail=f"Item '{item_id}' not found.")

    updates = req.model_dump(exclude_unset=True)
    before = {field: getattr(item, field) for field in updates}
    for field, value in updates.items():
        updates[field] = await CatalogDimensionValidator.validate_and_normalize_dimension(
            dimension_field=field,
            value=value,
            strict=True,
            control_db=db,
        )

    changed = {
        field: value
        for field, value in updates.items()
        if before[field] != value
    }
    if not changed:
        return item

    for field, value in changed.items():
        setattr(item, field, value)

    actor_role = getattr(current_user, "role", None)
    await ComplianceAuditService.record_audit_event(
        session=db,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id,
        event_type="ITEM_TAXONOMY_UPDATED",
        entity_name="items",
        entity_id=item.id,
        actor_user_id=str(getattr(current_user, "id", "")) or None,
        actor_role=actor_role.value if hasattr(actor_role, "value") else str(actor_role or ""),
        action_summary=f"Updated taxonomy for Item '{item.item_code}'.",
        before_state={field: before[field] for field in changed},
        after_state=changed,
    )
    await db.commit()
    return item


@router.post(
    "/items/{item_id}/variants/matrix",
    summary="Generate Size x Color matrix variants",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def generate_matrix_variants(
    item_id: str,
    req: MatrixVariantGenRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Generates Cartesian product of dimensions (e.g. Size x Color) with unique SKUs and barcodes."""
    try:
        variants = await UniversalItemMasterService.generate_matrix_variants(db, item_id, req)
        return {
            "status": "SUCCESS",
            "item_id": item_id,
            "variants_created": len(variants),
            "variants": [{"id": v.id, "variant_sku": v.variant_sku, "variant_name": v.variant_name} for v in variants],
        }
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post(
    "/items/{item_id}/batches",
    summary="Register item inventory batch",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def create_item_batch(
    item_id: str,
    req: ItemBatchItem,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Registers an inventory batch with manufacturing and expiration dates."""
    try:
        batch = await UniversalItemMasterService.create_batch(db, item_id, req)
        return {
            "status": "SUCCESS",
            "batch_id": batch.id,
            "batch_number": batch.batch_number,
        }
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.post(
    "/items/{item_id}/serials",
    summary="Register serialized unit numbers",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER))],
)
async def register_item_serials(
    item_id: str,
    req: List[ItemSerialItem],
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Registers a collection of serialized unit IDs."""
    try:
        serials = await UniversalItemMasterService.register_serial_numbers(db, item_id, req)
        return {
            "status": "SUCCESS",
            "serials_registered": len(serials),
        }
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("/items/{item_id}/adapter/product", response_model=LegacyProductAdapterResponse, summary="Legacy Product Adapter")
async def get_legacy_product_view(
    item_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
):
    """Compatibility adapter: Presents Universal Item as a legacy Product object."""
    view = await UniversalItemMasterService.get_legacy_product_view(db, item_id)
    if not view:
        raise HTTPException(status_code=404, detail=f"Item '{item_id}' not found.")
    return view


@router.post(
    "/items/sync",
    summary="Synchronize legacy products into Universal Item Master",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER))],
)
async def sync_legacy_items(
    db: AsyncSession = Depends(get_company_db),
    current_user: dict = Depends(get_current_user),
) -> Dict[str, Any]:
    """Batch synchronizes all products into Item, ItemVariant, and ItemBarcode records."""
    count = await UniversalItemService.sync_all_legacy_products(db)
    return {
        "status": "SUCCESS",
        "items_converged": count,
    }
