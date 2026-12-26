"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.99.0
Created      : 2026-07-11
Modified     : 2026-10-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

import os
from decimal import Decimal
from datetime import date
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Body
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import or_, cast, String

from ...api.deps import (
    TenantContext, get_company_db, get_tenant_context,
    get_current_user, require_role, require_permission, verify_internal_service_key
)
from ...models.auth import User, UserRole
from ...models.inventory import Product, StockMovement, ProductBatchStock, Warehouse
from ...models.item_master import Item, ItemBarcode, ItemTaxProfile, ItemVariant
from ...models.sales import SalesInvoice
from ...services.stock_movement_types import (
    ALL_MOVEMENT_TYPES, INFLOW_MOVEMENT_TYPES, OUTFLOW_MOVEMENT_TYPES, SIGNED_MOVEMENT_TYPES
)
from ...services.stock_synchronizer import StockSynchronizer
from ...services.stock_ledger import StockLedger, MovementRequest
from ...services.stock_ledger_query import get_movement_business_date_expr
from ...services.identity.engine import IdentityEngine
from ...utils.cost_mask import apply_cost_mask, extract_caller_role, resolve_cost_mask_cipher
from ...repositories.product import ProductRepository
from ...schemas.pagination import PaginatedResponse
from ...schemas.inventory import (
    ProductBarcodeSummary,
    ProductCreate,
    ProductResponse,
    ProductUpdate,
    StockMovementCreate,
    StockMovementResponse,
    StockLedgerPageResponse,
)
from ...services.inventory import InventoryService
from ...services.attributes import AttributesService
from ...services.spif import SpifService

router = APIRouter()


async def _serialize_products_with_barcodes(
    db: AsyncSession,
    company_id: str,
    products: list[Product],
) -> list[ProductResponse]:
    """Attaches canonical item_barcodes metadata and strict GS1 projection in one batched query."""
    if not products:
        return []
    variant_ids = [p.item_variant_id for p in products if getattr(p, "item_variant_id", None)]
    item_ids = [p.item_id for p in products if getattr(p, "item_id", None) and not getattr(p, "item_variant_id", None)]

    bc_by_variant: dict[str, list[ItemBarcode]] = {}
    bc_by_item: dict[str, list[ItemBarcode]] = {}
    variant_tax_map: dict[str, ItemVariant] = {}
    variant_profile_map: dict[str, ItemTaxProfile] = {}
    item_tax_map: dict[str, Item] = {}
    all_item_ids: set[str] = {p.item_id for p in products if getattr(p, "item_id", None)}

    if variant_ids or item_ids:
        conds = []
        if variant_ids:
            conds.append(ItemBarcode.variant_id.in_(variant_ids))
        if item_ids:
            conds.append(ItemBarcode.item_id.in_(item_ids))
        stmt = (
            select(ItemBarcode)
            .where(
                ItemBarcode.company_id == company_id,
                ItemBarcode.is_deleted.is_(False),
                ItemBarcode.is_active.is_(True),
                or_(*conds),
            )
            .order_by(ItemBarcode.is_primary.desc(), ItemBarcode.created_at.asc())
        )
        rows = (await db.execute(stmt)).scalars().all()
        for row in rows:
            if row.variant_id:
                bc_by_variant.setdefault(row.variant_id, []).append(row)
            elif row.item_id:
                bc_by_item.setdefault(row.item_id, []).append(row)

    if variant_ids:
        var_stmt = select(ItemVariant).where(
            ItemVariant.company_id == company_id,
            ItemVariant.id.in_(variant_ids),
            ItemVariant.is_deleted.is_(False),
        )
        for v_row in (await db.execute(var_stmt)).scalars().all():
            variant_tax_map[v_row.id] = v_row
            if v_row.item_id:
                all_item_ids.add(v_row.item_id)

        tp_stmt = select(ItemTaxProfile).where(
            ItemTaxProfile.company_id == company_id,
            ItemTaxProfile.item_variant_id.in_(variant_ids),
        )
        for tp_row in (await db.execute(tp_stmt)).scalars().all():
            variant_profile_map[tp_row.item_variant_id] = tp_row

    if all_item_ids:
        item_stmt = select(Item).where(
            Item.company_id == company_id,
            Item.id.in_(list(all_item_ids)),
            Item.is_deleted.is_(False),
        )
        for it_row in (await db.execute(item_stmt)).scalars().all():
            item_tax_map[it_row.id] = it_row

    results: list[ProductResponse] = []
    for p in products:
        resp = ProductResponse.model_validate(p)
        v_obj = variant_tax_map.get(p.item_variant_id or "") if getattr(p, "item_variant_id", None) else None
        resolved_item_id = getattr(p, "item_id", None) or (v_obj.item_id if v_obj else None)
        i_obj = item_tax_map.get(resolved_item_id or "") if resolved_item_id else None

        # Recover Item Master / Variant GST rate if product cache is unset or stale 0 when Item/Variant holds a positive rate
        var_tax = v_obj.tax_rate if v_obj and v_obj.tax_rate is not None else None
        item_tax = i_obj.tax_rate if i_obj and i_obj.tax_rate is not None else None
        authoritative_tax = var_tax if (var_tax is not None and var_tax > Decimal("0")) else item_tax
        if resp.gst_percentage is None and (var_tax is not None or item_tax is not None):
            resp.gst_percentage = var_tax if var_tax is not None else item_tax
        elif (
            resp.gst_percentage is not None
            and resp.gst_percentage == Decimal("0")
            and authoritative_tax is not None
            and authoritative_tax > Decimal("0")
        ):
            resp.gst_percentage = authoritative_tax

        if (not resp.hsn_code or resp.hsn_code == "0000") and (v_obj or i_obj):
            cand_hsn = (v_obj.hsn_code if v_obj else None) or (i_obj.hsn_code if i_obj else None) or (i_obj.hsn_sac_code if i_obj else None)
            if cand_hsn and str(cand_hsn).strip():
                resp.hsn_code = str(cand_hsn).strip().replace(".", "")

        tp_obj = variant_profile_map.get(p.item_variant_id or "") if getattr(p, "item_variant_id", None) else None
        if tp_obj is not None:
            if tp_obj.cess_rate is not None:
                resp.cess_rate = tp_obj.cess_rate
            resp.tax_inclusive = bool(tp_obj.tax_inclusive)
            if tp_obj.purchase_tax_rate is not None:
                resp.purchase_tax_rate = tp_obj.purchase_tax_rate
            if tp_obj.itc_eligibility:
                resp.itc_eligibility = tp_obj.itc_eligibility
            resp.tax_exempt = bool(tp_obj.tax_exempt)
            if (not resp.hsn_code or resp.hsn_code == "0000") and tp_obj.hsn_sac_code:
                resp.hsn_code = str(tp_obj.hsn_sac_code).strip().replace(".", "")
        elif resp.purchase_tax_rate is None:
            resp.purchase_tax_rate = resp.gst_percentage
        matched = (
            bc_by_variant.get(p.item_variant_id or "", [])
            if getattr(p, "item_variant_id", None)
            else bc_by_item.get(p.item_id or "", [])
        )
        summaries: list[ProductBarcodeSummary] = []
        for b in matched:
            cls_code = (
                b.classification_code.strip().upper()
                if getattr(b, "classification_code", None)
                else "UNREGISTERED"
            )
            summaries.append(
                ProductBarcodeSummary(
                    id=b.id,
                    barcode=b.barcode,
                    barcode_type=b.barcode_type or "EAN13",
                    classification_code=cls_code,
                    is_primary=bool(b.is_primary),
                    source=b.source,
                    encoding_standard=b.encoding_standard,
                    is_active=bool(b.is_active),
                )
            )
        gs1_bc = next((s.barcode for s in summaries if s.classification_code == "GS1" and s.is_active), None)
        resp.gs1_barcode = gs1_bc
        resp.barcodes = summaries
        results.append(resp)
    return results


@router.post(
    "",
    response_model=ProductResponse,
    status_code=201,
    dependencies=[Depends(require_permission("item_master", "ADD"))],
    include_in_schema=False,
)
@router.post(
    "/",
    response_model=ProductResponse,
    status_code=201,
    dependencies=[Depends(require_permission("item_master", "ADD"))],
)
async def create_product(
    product_in: ProductCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Create a new product. Requires MANAGER or SYSADMIN role."""
    service = InventoryService(db, tenant_ctx)
    return await service.create_product(product_in)


@router.get("", response_model=PaginatedResponse[ProductResponse], include_in_schema=False)
@router.get("/", response_model=PaginatedResponse[ProductResponse])
async def list_products(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=5000),
    q: str | None = Query(None),
    category: str | None = Query(None),
    sort: str = Query("name"),
    order: str = Query("asc"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List products with server-side pagination, search, category filter, and sorting."""
    repo = ProductRepository(db, tenant_ctx)
    items, total = await repo.get_paginated(
        page=page,
        page_size=page_size,
        q=q,
        category=category,
        sort=sort,
        order=order
    )
    enriched_items = await _serialize_products_with_barcodes(db, tenant_ctx.company_id, items)
    cipher = await resolve_cost_mask_cipher(db, tenant_ctx.company_id)
    apply_cost_mask(enriched_items, role=extract_caller_role(tenant_ctx), cipher=cipher)
    total_pages = (total + page_size - 1) // page_size if total > 0 else 0
    return PaginatedResponse(
        items=enriched_items,
        page=page,
        page_size=page_size,
        total=total,
        total_pages=total_pages,
        has_next=page < total_pages,
        has_prev=page > 1,
    )


@router.get("/search", response_model=list[ProductResponse])
async def search_products(
    q: str | None = Query(None),
    category: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    repo = ProductRepository(db, tenant_ctx)
    products = await repo.search(q=q, category=category, skip=skip, limit=limit)
    serialized = await _serialize_products_with_barcodes(db, tenant_ctx.company_id, products)
    cipher = await resolve_cost_mask_cipher(db, tenant_ctx.company_id)
    return apply_cost_mask(serialized, role=extract_caller_role(tenant_ctx), cipher=cipher)


@router.get("/ledger", response_model=StockLedgerPageResponse)
@router.get("/stock-movements", response_model=StockLedgerPageResponse)
async def list_stock_ledger(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    from_date: Optional[date] = Query(None),
    to_date: Optional[date] = Query(None),
    start_date: Optional[date] = Query(None),
    end_date: Optional[date] = Query(None),
    movement_type: Optional[str] = Query(None),
    warehouse_id: Optional[str] = Query(None),
    warehouse: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    product_id: Optional[str] = Query(None),
    sku: Optional[str] = Query(None),
    reference_doc_id: Optional[str] = Query(None),
    reference_doc_no: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List stock ledger movements. Exact tenant and branch scoped with date, type, and search filters."""
    eff_from_date = from_date or start_date
    eff_to_date = to_date or end_date
    if eff_from_date and eff_to_date and eff_from_date > eff_to_date:
        raise HTTPException(status_code=422, detail="from_date must be on or before to_date.")
    movement_business_date = get_movement_business_date_expr()

    stmt = (
        select(
            StockMovement,
            Product.barcode.label("prod_barcode"),
            Product.style_code.label("prod_style_code"),
            Product.color.label("prod_color"),
            Product.size.label("prod_size"),
            Product.brand.label("prod_brand"),
            Product.mrp.label("prod_mrp"),
            Product.buying_price.label("prod_buying_price"),
            Product.cost_price.label("prod_cost_price"),
            Product.price.label("prod_price"),
            SalesInvoice.invoice_no.label("inv_invoice_no"),
        )
        .outerjoin(Product, Product.id == StockMovement.product_id)
        .outerjoin(
            SalesInvoice,
            or_(
                SalesInvoice.id == StockMovement.reference_doc_id,
                SalesInvoice.invoice_no == StockMovement.reference_doc_id,
            ),
        )
        .filter(
            StockMovement.company_id == tenant_ctx.company_id,
            StockMovement.branch_id == tenant_ctx.branch_id,
            StockMovement.is_deleted == False
        )
    )

    if eff_from_date:
        stmt = stmt.where(movement_business_date >= eff_from_date)
    if eff_to_date:
        stmt = stmt.where(movement_business_date <= eff_to_date)

    if movement_type and movement_type.upper() != "ALL":
        stmt = stmt.where(StockMovement.movement_type == movement_type.upper())

    if product_id:
        stmt = stmt.where(StockMovement.product_id == product_id)
    if sku:
        stmt = stmt.where(StockMovement.sku == sku)

    target_wh = warehouse_id or warehouse
    if target_wh:
        stmt = stmt.where(
            or_(
                StockMovement.warehouse_id == target_wh,
                StockMovement.warehouse == target_wh,
            )
        )
    
    target_ref = reference_doc_id or reference_doc_no
    if target_ref:
        stmt = stmt.where(
            or_(
                StockMovement.reference_doc_id == target_ref,
                SalesInvoice.invoice_no == target_ref,
            )
        )

    search_term = search or q
    if search_term:
        term = f"%{search_term.strip()}%"
        stmt = stmt.where(
            or_(
                StockMovement.sku.ilike(term),
                StockMovement.product_name.ilike(term),
                StockMovement.reference_doc_id.ilike(term),
                SalesInvoice.invoice_no.ilike(term),
                StockMovement.movement_type.ilike(term),
                StockMovement.reference_doc_type.ilike(term),
                StockMovement.warehouse.ilike(term),
                StockMovement.remarks.ilike(term),
                StockMovement.batch.ilike(term),
                Product.barcode.ilike(term),
                Product.style_code.ilike(term),
                Product.brand.ilike(term),
                Product.color.ilike(term),
                Product.size.ilike(term),
                cast(StockMovement.created_at, String).ilike(term),
            )
        )

    # Load the complete filtered stream first so running balances are correct
    # even when the response is paginated.
    stmt = stmt.order_by(StockMovement.created_at.asc(), StockMovement.id.asc())

    res = await db.execute(stmt)
    all_rows = res.all()

    def split_quantity(movement: StockMovement):
        raw_qty = movement.quantity if movement.quantity is not None else Decimal("0.00")
        qty_abs = abs(raw_qty)
        m_type = (movement.movement_type or "").upper()
        if m_type in OUTFLOW_MOVEMENT_TYPES:
            is_inward = False
        elif m_type in INFLOW_MOVEMENT_TYPES:
            is_inward = True
        else:
            is_inward = raw_qty > 0
        return raw_qty, (qty_abs if is_inward else Decimal("0.00")), (qty_abs if not is_inward else Decimal("0.00"))

    running_by_sku = {}
    ledger_values = {}

    def movement_cost(row):
        movement = row[0]
        if movement.unit_cost is not None:
            return movement.unit_cost
        return row.prod_cost_price if row.prod_cost_price is not None else (
            row.prod_buying_price if row.prod_buying_price is not None else (row.prod_price or Decimal("0.00"))
        )

    has_balance_filters = any((
        eff_from_date,
        eff_to_date,
        movement_type and movement_type.upper() != "ALL",
        product_id,
        sku,
        target_wh,
        target_ref,
        search_term,
    ))
    balance_movements = [row[0] for row in all_rows]
    if has_balance_filters and all_rows:
        selected_product_ids = {row[0].product_id for row in all_rows}
        balance_stmt = select(StockMovement).where(
            StockMovement.company_id == tenant_ctx.company_id,
            StockMovement.branch_id == tenant_ctx.branch_id,
            StockMovement.is_deleted.is_(False),
            StockMovement.product_id.in_(selected_product_ids),
        )
        if eff_to_date:
            balance_stmt = balance_stmt.where(movement_business_date <= eff_to_date)
        if product_id:
            balance_stmt = balance_stmt.where(StockMovement.product_id == product_id)
        if sku:
            balance_stmt = balance_stmt.where(StockMovement.sku == sku)
        if target_wh:
            balance_stmt = balance_stmt.where(
                or_(
                    StockMovement.warehouse_id == target_wh,
                    StockMovement.warehouse == target_wh,
                )
            )
        balance_movements = (await db.execute(
            balance_stmt.order_by(StockMovement.created_at.asc(), StockMovement.id.asc())
        )).scalars().all()

    for mv in balance_movements:
        sku_key = mv.sku or mv.product_id
        raw_qty, in_qty, out_qty = split_quantity(mv)
        opening_qty = running_by_sku.get(sku_key, Decimal("0.00"))
        closing_qty = opening_qty + in_qty - out_qty
        running_by_sku[sku_key] = closing_qty
        ledger_values[mv.id] = {
            "in_qty": in_qty,
            "out_qty": out_qty,
            "opening_qty": opening_qty,
            "closing_qty": closing_qty,
        }

    for row in all_rows:
        mv = row[0]
        cost_val = movement_cost(row)
        ledger_value = ledger_values[mv.id]
        ledger_value["in_value"] = ledger_value["in_qty"] * cost_val
        ledger_value["out_value"] = ledger_value["out_qty"] * cost_val
        ledger_value["closing_value"] = ledger_value["closing_qty"] * cost_val

    displayed_ledger_values = [ledger_values[row[0].id] for row in all_rows]
    totals = {
        "total_in_qty": sum((v["in_qty"] for v in displayed_ledger_values), Decimal("0.00")),
        "total_out_qty": sum((v["out_qty"] for v in displayed_ledger_values), Decimal("0.00")),
        "total_in_value": sum((v["in_value"] for v in displayed_ledger_values), Decimal("0.00")),
        "total_out_value": sum((v["out_value"] for v in displayed_ledger_values), Decimal("0.00")),
        "total_movement_value": sum(
            (
                abs(row[0].quantity or Decimal("0.00")) * movement_cost(row)
                for row in all_rows
            ),
            Decimal("0.00"),
        ),
    }
    totals["total_moved_qty"] = totals["total_in_qty"] + totals["total_out_qty"]
    totals["net_qty"] = totals["total_in_qty"] - totals["total_out_qty"]

    rows = list(reversed(all_rows))[skip:skip + limit]
    items = []
    for row in rows:
        mv = row[0]
        cost_val = movement_cost(row)
        raw_qty = mv.quantity if mv.quantity is not None else Decimal("0.00")
        qty_abs = abs(raw_qty)
        tot_val = qty_abs * cost_val
        doc_no = row.inv_invoice_no or mv.reference_doc_id or "—"
        ledger_value = ledger_values[mv.id]

        item_dict = {
            "id": mv.id,
            "uuid": mv.uuid,
            "product_id": mv.product_id,
            "product_name": mv.product_name,
            "sku": mv.sku,
            "quantity": mv.quantity,
            "movement_type": mv.movement_type,
            "reference_doc_type": mv.reference_doc_type,
            "reference_doc_id": mv.reference_doc_id,
            "reference_doc_no": doc_no,
            "warehouse": mv.warehouse,
            "warehouse_id": getattr(mv, "warehouse_id", None),
            "bin": mv.bin,
            "batch": mv.batch,
            "serial": mv.serial,
            "unit_cost": cost_val,
            "remarks": mv.remarks,
            "user": mv.user,
            "device": mv.device,
            "branch": mv.branch,
            "source_module": mv.source_module,
            "approval": mv.approval,
            "company_id": mv.company_id,
            "branch_id": mv.branch_id,
            "business_date": mv.business_date,
            "created_at": mv.created_at,
            "modified_at": mv.modified_at,
            "barcode": row.prod_barcode,
            "style_code": row.prod_style_code,
            "color": row.prod_color,
            "size": row.prod_size,
            "brand": row.prod_brand,
            "mrp": row.prod_mrp or row.prod_price or Decimal("0.00"),
            "selling_price": row.prod_price or Decimal("0.00"),
            "buying_price": row.prod_buying_price or Decimal("0.00"),
            "cost_price": cost_val,
            "total_value": tot_val,
            "in_qty": ledger_value["in_qty"],
            "out_qty": ledger_value["out_qty"],
            "opening_qty": ledger_value["opening_qty"],
            "closing_qty": ledger_value["closing_qty"],
            "in_value": ledger_value["in_value"],
            "out_value": ledger_value["out_value"],
            "closing_value": ledger_value["closing_value"],
        }
        items.append(StockMovementResponse(**item_dict))
    cipher = await resolve_cost_mask_cipher(db, tenant_ctx.company_id)
    apply_cost_mask(items, role=extract_caller_role(tenant_ctx), cipher=cipher)
    return {
        "items": items,
        "total": len(all_rows),
        "skip": skip,
        "limit": limit,
        "totals": totals,
    }


@router.post(
    "/stock-movements",
    response_model=StockMovementResponse,
    status_code=201,
    dependencies=[Depends(verify_internal_service_key)],
)
@router.post(
    "/movements",
    response_model=StockMovementResponse,
    status_code=201,
    dependencies=[Depends(verify_internal_service_key)],
    include_in_schema=False,
)
async def create_stock_movement(
    movement_in: StockMovementCreate,
    db: AsyncSession = Depends(get_company_db),
):
    """
    Record an inventory stock movement.
    Trusted first-party call — secured by X-Internal-Service-Key.
    Validates movement_type against canonical allow-list, enforces reference docs,
    applies idempotency, updates ProductBatchStock, and synchronizes product stock cache.
    """
    import uuid

    # 1. Validate movement_type against single shared allow-list
    m_type = (movement_in.movement_type or "").upper()
    if m_type not in ALL_MOVEMENT_TYPES:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "INVALID_MOVEMENT_TYPE",
                "message": f"Unknown movement_type '{movement_in.movement_type}'. Allowed types: {sorted(list(ALL_MOVEMENT_TYPES))}"
            }
        )

    # 2. Require reference_doc_type and reference_doc_id
    ref_doc_type = str(movement_in.reference_doc_type or "").strip()
    if not ref_doc_type:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "MISSING_REFERENCE_DOC_TYPE",
                "message": "reference_doc_type is required."
            }
        )
    ref_doc_id = str(movement_in.reference_doc_id or "").strip()
    if not ref_doc_id:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "MISSING_REFERENCE_DOC_ID",
                "message": "reference_doc_id is required."
            }
        )

    # 3. Check if product exists
    product_res = await db.execute(
        select(Product).filter(Product.id == movement_in.product_id, Product.is_deleted == False)
    )
    product = product_res.scalars().first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    # 4. Resolve warehouse_id
    wh_id = None
    if movement_in.warehouse:
        wh_res = await db.execute(select(Warehouse.id).where(
            Warehouse.company_id == product.company_id,
            or_(Warehouse.id == movement_in.warehouse, Warehouse.code == movement_in.warehouse),
            Warehouse.is_deleted == False
        ))
        wh_id = wh_res.scalar_one_or_none()

    # 5. Delegate mutation exclusively through Canonical Single Door
    post_req = MovementRequest(
        company_id=product.company_id,
        product_id=product.id,
        movement_type=m_type,
        quantity=Decimal(str(movement_in.quantity)),
        reference_doc_type=ref_doc_type,
        reference_doc_id=ref_doc_id,
        branch_id=movement_in.branch_id or product.branch_id,
        warehouse_id=wh_id,
        batch_no=movement_in.batch,
        bin_no=movement_in.bin,
        remarks=movement_in.remarks,
        user=movement_in.user,
        source_module=movement_in.source_module or "Inventory",
        allow_negative_stock=False,
    )
    result = await StockLedger.post(db, post_req)
    await db.commit()
    return result.movement



@router.put(
    "/{product_id}",
    response_model=ProductResponse,
    dependencies=[Depends(require_permission("item_master", "EDIT"))],
)
async def update_product(
    product_id: str,
    product_in: ProductUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Update a product master."""
    repo = ProductRepository(db, tenant_ctx)
    product = await repo.get(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    
    update_data = product_in.model_dump(exclude_unset=True)

    if "attributes" in update_data:
        await AttributesService(db).validate_product_attributes(
            update_data.get("attributes"),
            tenant_ctx.company_id,
        )

    from ...services.catalog_validation import CatalogDimensionValidator
    governed_dims = ["brand", "category", "color", "size", "style_code", "vendor_code"]
    for dim_key in governed_dims:
        if dim_key in update_data and update_data[dim_key] and str(update_data[dim_key]).strip():
            update_data[dim_key] = await CatalogDimensionValidator.validate_and_normalize_dimension(
                dimension_field=dim_key,
                value=update_data[dim_key],
                strict=True,
            )

    immutable_fields = {"code", "sku", "barcode"}.intersection(update_data)
    if immutable_fields:
        fields = ", ".join(sorted(immutable_fields))
        raise HTTPException(
            status_code=409,
            detail=f"Immutable product identity cannot be changed after creation: {fields}",
        )

    tax_fields_touched = {
        "gst_percentage",
        "hsn_code",
        "cess_rate",
        "tax_inclusive",
        "purchase_tax_rate",
        "itc_eligibility",
        "tax_exempt",
    }.intersection(update_data)
    updated_product = await repo.update(product, update_data)
    if tax_fields_touched:
        from ...services.gst_governance import sync_variant_tax_to_linked_records
        await sync_variant_tax_to_linked_records(
            db,
            company_id=tenant_ctx.company_id,
            product=updated_product,
            gst_rate=updated_product.gst_percentage if "gst_percentage" in update_data else None,
            hsn_code=updated_product.hsn_code if "hsn_code" in update_data else None,
            cess_rate=updated_product.cess_rate if "cess_rate" in update_data else None,
            tax_inclusive=updated_product.tax_inclusive if "tax_inclusive" in update_data else None,
            purchase_tax_rate=updated_product.purchase_tax_rate if "purchase_tax_rate" in update_data else None,
            itc_eligibility=updated_product.itc_eligibility if "itc_eligibility" in update_data else None,
            tax_exempt=updated_product.tax_exempt if "tax_exempt" in update_data else None,
        )
        await db.commit()
        await db.refresh(updated_product)
    enriched = await _serialize_products_with_barcodes(db, tenant_ctx.company_id, [updated_product])
    return enriched[0] if enriched else updated_product


@router.delete(
    "/{product_id}",
    dependencies=[Depends(require_permission("item_master", "DELETE"))],
)
async def delete_product(
    product_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Soft delete a product by setting its is_deleted flag."""
    repo = ProductRepository(db, tenant_ctx)
    product = await repo.get(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    
    await repo.soft_delete(product, deleted_by=current_user.id)
    return {"success": True, "message": "Product deleted successfully"}


@router.post(
    "/{product_id}/barcodes",
    response_model=ProductResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def add_secondary_barcode(
    product_id: str,
    barcode_in: dict,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Add a secondary barcode to a product."""
    value = barcode_in.get("value")
    if not value:
        raise HTTPException(status_code=400, detail="Barcode value required")
        
    repo = ProductRepository(db, tenant_ctx)
    product = await repo.get(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
        
    # A barcode is a permanent identity once attached, including secondary aliases.
    existing = await db.execute(
        select(Product).where(
            Product.is_deleted == False,
            or_(Product.barcode == value, Product.secondary_barcodes.any(value)),
        )
    )
    existing = existing.scalars().first()
    if existing:
        raise HTTPException(status_code=409, detail="Barcode is already attached to an SKU and cannot be reused")
        
    current_secondary = list(product.secondary_barcodes or [])
    if value not in current_secondary:
        current_secondary.append(value)
        
    return await repo.update(product, {"secondary_barcodes": current_secondary})


@router.delete(
    "/{product_id}/barcodes/{value}",
    response_model=ProductResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_secondary_barcode(
    product_id: str,
    value: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Deprecated: attached barcodes are permanent identity records."""
    raise HTTPException(
        status_code=409,
        detail="Attached barcodes are immutable and cannot be deleted or reassigned",
    )


@router.post(
    "/{product_id}/image",
    response_model=ProductResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def upload_product_image(
    product_id: str,
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Upload/Replace product primary image as a base64 encoded string."""
    image_data = payload.get("image_data")
    if not image_data:
        raise HTTPException(status_code=400, detail="Base64 image_data is required")
    
    repo = ProductRepository(db, tenant_ctx)
    product = await repo.get(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    # Delete old primary image if it exists locally
    if product.primary_image_url:
        old_filename = product.primary_image_url.split("/")[-1]
        SpifService.delete_image_file(old_filename)

    try:
        filename = SpifService.process_and_save_base64_image(image_data)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to process image: {str(e)}")

    relative_url = f"/products/images/{filename}"
    return await repo.update(product, {"primary_image_url": relative_url})


@router.delete(
    "/{product_id}/image",
    response_model=ProductResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_product_image(
    product_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Delete a product's primary image."""
    repo = ProductRepository(db, tenant_ctx)
    product = await repo.get(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    if product.primary_image_url:
        filename = product.primary_image_url.split("/")[-1]
        SpifService.delete_image_file(filename)

    return await repo.update(product, {"primary_image_url": None})


@router.post(
    "/{product_id}/gallery",
    response_model=ProductResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def add_gallery_image(
    product_id: str,
    payload: dict = Body(...),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Add a new image to the product's image gallery."""
    image_data = payload.get("image_data")
    if not image_data:
        raise HTTPException(status_code=400, detail="Base64 image_data is required")
    
    repo = ProductRepository(db, tenant_ctx)
    product = await repo.get(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    try:
        filename = SpifService.process_and_save_base64_image(image_data)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to process image: {str(e)}")

    relative_url = f"/products/images/{filename}"
    current_gallery = list(product.gallery_images or [])
    current_gallery.append(relative_url)

    return await repo.update(product, {"gallery_images": current_gallery})


@router.delete(
    "/{product_id}/gallery/{filename}",
    response_model=ProductResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_gallery_image(
    product_id: str,
    filename: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Delete an image from the product's image gallery."""
    repo = ProductRepository(db, tenant_ctx)
    product = await repo.get(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    current_gallery = list(product.gallery_images or [])
    target_url = f"/products/images/{filename}"
    if target_url in current_gallery:
        current_gallery.remove(target_url)
        SpifService.delete_image_file(filename)

    return await repo.update(product, {"gallery_images": current_gallery})


@router.post(
    "/upload-image",
    dependencies=[Depends(get_current_user)],
    status_code=200,
    summary="Upload standalone image",
    description="Upload a base64 encoded image, process and optimize it via SPIF into WebP format, and return its permanent URL.",
)
async def upload_standalone_image(
    payload: dict = Body(..., example={"image_data": "data:image/png;base64,..."}),
):
    """
    Process and save a standalone base64 image (used by Purchase Studio, PO creation, etc.)
    Returns the saved WebP filename and accessible URLs.
    """
    image_data = payload.get("image_data")
    if not image_data:
        raise HTTPException(status_code=400, detail="Base64 image_data is required")

    try:
        filename = SpifService.process_and_save_base64_image(image_data)
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to process image: {str(e)}")

    url = f"/api/v1/inventory/images/{filename}"
    return {
        "success": True,
        "filename": filename,
        "url": url,
        "relative_url": f"/products/images/{filename}",
    }


DEFAULT_PRODUCT_PLACEHOLDER_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">'
    '<rect width="128" height="128" rx="16" fill="#1e293b"/>'
    '<path d="M40 44h48v40H40z" fill="none" stroke="#64748b" stroke-width="4"/>'
    '<circle cx="52" cy="56" r="6" fill="#64748b"/>'
    '<path d="M44 80l14-16 10 10 12-14 8 10" fill="none" stroke="#64748b" stroke-width="4"/>'
    '</svg>'
)


@router.get("/images/{filename}", include_in_schema=False)
async def get_product_image(filename: str):
    """Serve product image from the local SPIF static uploads folder, falling back to a clean placeholder."""
    clean_filename = os.path.basename(filename)
    filepath = SpifService.get_image_path(clean_filename)
    if not os.path.exists(filepath):
        return Response(content=DEFAULT_PRODUCT_PLACEHOLDER_SVG, media_type="image/svg+xml")
    return FileResponse(filepath, media_type="image/webp")


@router.get(
    "/reconciliation",
    summary="Run Read-Only Stock Movement Reconciliation Audit",
    description="Audits inventory transactions against physical stock invariants across 10 discrepancy taxonomies."
)
async def get_stock_reconciliation_audit(
    branch_id: Optional[str] = Query(None, description="Optional branch filter"),
    warehouse_id: Optional[str] = Query(None, description="Optional warehouse filter"),
    start_date: Optional[date] = Query(None, description="Start date filter"),
    end_date: Optional[date] = Query(None, description="End date filter"),
    product_id: Optional[str] = Query(None, description="Specific product ID"),
    sku: Optional[str] = Query(None, description="SKU or product code search"),
    limit: int = Query(500, ge=1, le=5000, description="Product batch audit limit"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """
    Executes a comprehensive, non-destructive stock movement invariant audit.
    Evaluates:
      Expected on-hand = Opening + Receipts + Sales Returns + Transfer In + Pos Adjustments
                         - Sales Dispatches - Purchase Returns - Transfer Out - Neg Adjustments - Damage
    Identifies drifts against actual ledger and cached values.
    """
    from ...services.stock_reconciliation_engine import StockReconciliationEngine
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=422, detail="start_date must be on or before end_date.")
    return await StockReconciliationEngine.run_reconciliation_audit(
        session=db,
        company_id=tenant_ctx.company_id,
        branch_id=branch_id or tenant_ctx.branch_id,
        warehouse_id=warehouse_id,
        start_date=start_date,
        end_date=end_date,
        product_id=product_id,
        sku=sku,
        limit=limit,
    )


@router.get(
    "/reconciliation/correction-proposal",
    summary="Generate Read-Only Historical Correction Proposal",
    description="Generates non-destructive historical correction proposals with before/after quantities and audit justifications."
)
async def get_historical_correction_proposal(
    branch_id: Optional[str] = Query(None, description="Optional branch filter"),
    warehouse_id: Optional[str] = Query(None, description="Optional warehouse filter"),
    start_date: Optional[date] = Query(None, description="Start date filter"),
    end_date: Optional[date] = Query(None, description="End date filter"),
    product_id: Optional[str] = Query(None, description="Specific product ID"),
    sku: Optional[str] = Query(None, description="SKU or product code search"),
    limit: int = Query(500, ge=1, le=5000, description="Product batch audit limit"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """
    Generates a structured, non-destructive historical correction proposal.
    Strictly read-only; requires explicit administrator authorization to execute.
    """
    from ...services.stock_reconciliation_engine import StockReconciliationEngine
    if start_date and end_date and start_date > end_date:
        raise HTTPException(status_code=422, detail="start_date must be on or before end_date.")
    audit_report = await StockReconciliationEngine.run_reconciliation_audit(
        session=db,
        company_id=tenant_ctx.company_id,
        branch_id=branch_id or tenant_ctx.branch_id,
        warehouse_id=warehouse_id,
        start_date=start_date,
        end_date=end_date,
        product_id=product_id,
        sku=sku,
        limit=limit,
    )
    return await StockReconciliationEngine.generate_correction_proposal(
        session=db,
        company_id=tenant_ctx.company_id,
        audit_report=audit_report,
    )


class TT2026SalesStockReconciliationRequest(BaseModel):
    invoice_ids: list[str] = Field(..., min_length=1, max_length=200)
    reason: str = Field(..., min_length=12, max_length=500)
    dry_run: bool = True
    authorize_negative_stock: bool = False


@router.post(
    "/admin/tt2026-sales-stock-reconciliation",
    summary="Preview or post stock-only TT2026 sales reconciliation",
)
async def reconcile_tt2026_sales_stock(
    payload: TT2026SalesStockReconciliationRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.SYSADMIN)),
):
    """Reconcile explicitly selected TT2026 invoices without changing invoice or GL state."""
    from ...services.tt2026_sales_stock_reconciliation import reconcile_tt2026_sales_stock as run_reconciliation

    return await run_reconciliation(
        session=db,
        tenant_ctx=tenant_ctx,
        invoice_ids=payload.invoice_ids,
        user_id=current_user.username or str(current_user.id),
        reason=payload.reason,
        dry_run=payload.dry_run,
        authorize_negative_stock=payload.authorize_negative_stock,
    )


@router.get("/{product_id}", response_model=ProductResponse)
async def get_product(
    product_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    repo = ProductRepository(db, tenant_ctx)
    product = await repo.get(product_id)
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")
    return product
