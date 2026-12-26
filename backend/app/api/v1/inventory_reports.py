"""
Project      : SMRITI Retail OS
Repository   : SMRITIRetailNX
Organization : AITDL NETWORKS

Founders

* Pushpa Devi Jawahar Mallah -- Founder & Chairperson
* Jawahar Ramkripal Mallah   -- Founder, CEO & Chief Software Architect
* Websites: aitdl.com | erpnbook.com | smritibooks.com

* Version    : 3.28.0
* Created    : 2026-08-24
* Modified   : 2026-08-24
* Copyright  : (c) AITDL.com and SMRITIBooks.com. All Rights Reserved.
* License    : Proprietary Commercial Software

Sprint 8d -- Inventory & Stock Report parity.
Shoper9 MnuNo 430/450 Stock Ledger Reports.
EXE refs: SR202500, SR203000, SR241700, SR233600, SR202800, SR212600.
"""

from datetime import date, datetime, timezone, timedelta
from decimal import Decimal
from typing import Dict, List, Optional, Any
from fastapi import APIRouter, Depends, Query, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import func, and_, or_, text, case, cast, Date

from ...api.deps import get_company_db, get_tenant_context, get_current_user, TenantContext
from ...models.inventory import (
    Product,
    ProductBatchStock,
    StockMovement,
    StockTransfer,
    StockTransferItem,
    TransferStatus,
    Warehouse,
)
from ...models.sales import SalesInvoice, SalesInvoiceItem
from ...services.stock_ledger_query import (
    compute_signed_movement_quantity,
    get_authoritative_stock_by_product,
    get_signed_movement_quantity_expr,
    get_unclassified_movement_count_expr,
)
from ...services.stock_movement_types import INFLOW_MOVEMENT_TYPES

router = APIRouter(prefix="/inventory-reports")

# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------

def _tenant_inv(stmt, model, tenant):
    if tenant and tenant.company_id:
        stmt = stmt.where(model.company_id == tenant.company_id)
    if tenant and tenant.branch_id:
        stmt = stmt.where(
            (model.branch_id == tenant.branch_id) | (model.branch_id.is_(None))
        )
    return stmt

def _date_inv(stmt, model, from_date, to_date):
    if from_date:
        stmt = stmt.where(model.created_at >= from_date)
    if to_date:
        next_day = date(to_date.year, to_date.month, to_date.day) + timedelta(days=1)
        stmt = stmt.where(model.created_at < next_day)
    return stmt


# ---------------------------------------------------------------------------
# RPT-INV-001: Stock Balance Summary  (Shoper9: SR202500.EXE MnuNo 430/431)
# GET /api/v1/inventory-reports/balance
# ---------------------------------------------------------------------------

@router.get("/balance")
async def stock_balance(
    category:          Optional[str] = Query(default=None, description="Filter by category"),
    warehouse:         Optional[str] = Query(default=None, description="Filter by warehouse"),
    zero_stock:        bool = Query(default=False, description="Include zero-stock items"),
    stock_filter:      str = Query(default="all", description="all | positive | zero | negative"),
    valuation_basis:   str = Query(default="cost", description="cost | selling"),
    include_locations: bool = Query(default=False, description="Include per-godown breakdown and in-transit totals"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-INV-001 -- Stock Balance Summary (Shoper9: SR202500.EXE MnuNo 430/431).
    Current stock-on-hand per product derived from StockMovement aggregation.
    """
    p_stmt = select(Product).where(Product.is_deleted == False, Product.is_active == True)
    p_stmt = _tenant_inv(p_stmt, Product, tenant)
    if category:
        p_stmt = p_stmt.where(Product.category.ilike(f"%{category}%"))
    products = (await db.execute(p_stmt)).scalars().all()

    balances = await get_authoritative_stock_by_product(
        db,
        tenant.company_id,
        branch_id=tenant.branch_id,
        warehouse=warehouse,
    ) if tenant and tenant.company_id else {}

    signed_qty = get_signed_movement_quantity_expr()
    in_qty_expr = case((signed_qty > 0, signed_qty), else_=Decimal(0))
    in_val_expr = case((signed_qty > 0, signed_qty * func.coalesce(StockMovement.unit_cost, Decimal(0))), else_=Decimal(0))

    mv_stmt = select(
        StockMovement.product_id,
        func.sum(in_qty_expr).label("total_in"),
        func.sum(in_val_expr).label("total_value_in"),
    ).where(StockMovement.is_deleted == False)
    mv_stmt = _tenant_inv(mv_stmt, StockMovement, tenant)
    if warehouse:
        mv_stmt = mv_stmt.where(
            or_(
                StockMovement.warehouse_id == warehouse,
                StockMovement.location_id == warehouse,
                StockMovement.warehouse.ilike(f"%{warehouse}%"),
            )
        )
    mv_stmt = mv_stmt.group_by(StockMovement.product_id)
    mv_rows = (await db.execute(mv_stmt)).fetchall()

    movement_costs: Dict[str, Dict[str, Decimal]] = {
        row.product_id: {
            "in": Decimal(str(row.total_in or 0)),
            "value_in": Decimal(str(row.total_value_in or 0)),
        }
        for row in mv_rows
    }

    batch_value_stmt = select(
        ProductBatchStock.product_id,
        func.sum(
            (ProductBatchStock.quantity - func.coalesce(ProductBatchStock.damaged_quantity, 0))
            * func.coalesce(ProductBatchStock.purchase_rate, Decimal(0))
        ).label("stock_value"),
    ).where(
        ProductBatchStock.is_deleted.is_(False),
    )
    batch_value_stmt = _tenant_inv(batch_value_stmt, ProductBatchStock, tenant)
    if tenant and tenant.branch_id:
        batch_value_stmt = batch_value_stmt.where(
            or_(ProductBatchStock.branch_id == tenant.branch_id, ProductBatchStock.branch_id.is_(None))
        )
    if warehouse:
        batch_value_stmt = batch_value_stmt.join(
            Warehouse, ProductBatchStock.warehouse_id == Warehouse.id
        ).where(
            or_(
                ProductBatchStock.warehouse_id == warehouse,
                Warehouse.name.ilike(f"%{warehouse}%"),
            )
        )
    batch_values = {
        row.product_id: Decimal(str(row.stock_value or 0))
        for row in (await db.execute(batch_value_stmt.group_by(ProductBatchStock.product_id))).all()
    }

    warehouses_meta: List[Dict[str, Any]] = []
    per_product_wh_qty: Dict[str, Dict[str, float]] = {}
    in_transit_by_product: Dict[str, float] = {}

    if include_locations:
        wh_stmt = select(Warehouse).where(
            Warehouse.is_deleted.is_(False),
            Warehouse.is_active.is_(True),
            Warehouse.is_transit.is_(False),
        )
        if tenant and tenant.company_id:
            wh_stmt = wh_stmt.where(Warehouse.company_id == tenant.company_id)
        wh_stmt = wh_stmt.order_by(Warehouse.is_default_for_branch.desc(), Warehouse.code.asc())
        wh_rows = (await db.execute(wh_stmt)).scalars().all()
        warehouses_meta = [
            {
                "id": w.id,
                "code": w.code,
                "name": w.name,
                "branch_id": w.branch_id,
                "is_default_for_branch": bool(getattr(w, "is_default_for_branch", False)),
                "is_central_godown": bool(getattr(w, "is_central_godown", False)),
            }
            for w in wh_rows
        ]

        loc_stmt = select(
            ProductBatchStock.product_id,
            ProductBatchStock.warehouse_id,
            func.sum(
                ProductBatchStock.quantity - func.coalesce(ProductBatchStock.damaged_quantity, 0)
            ).label("qty"),
        ).where(ProductBatchStock.is_deleted.is_(False))
        loc_stmt = _tenant_inv(loc_stmt, ProductBatchStock, tenant)
        loc_stmt = loc_stmt.group_by(ProductBatchStock.product_id, ProductBatchStock.warehouse_id)
        for row in (await db.execute(loc_stmt)).all():
            per_product_wh_qty.setdefault(row.product_id, {})[row.warehouse_id] = float(
                Decimal(str(row.qty or 0))
            )

        tr_stmt = (
            select(
                StockTransferItem.product_id,
                func.sum(
                    func.greatest(
                        StockTransferItem.quantity_dispatched
                        - func.coalesce(StockTransferItem.quantity_received, 0),
                        0,
                    )
                ).label("transit_qty"),
            )
            .join(StockTransfer, StockTransferItem.transfer_id == StockTransfer.id)
            .where(
                StockTransfer.is_deleted.is_(False),
                StockTransfer.status == TransferStatus.IN_TRANSIT.value,
            )
        )
        if tenant and tenant.company_id:
            tr_stmt = tr_stmt.where(StockTransfer.company_id == tenant.company_id)
        tr_stmt = tr_stmt.group_by(StockTransferItem.product_id)
        for row in (await db.execute(tr_stmt)).all():
            in_transit_by_product[row.product_id] = float(Decimal(str(row.transit_qty or 0)))

    lines = []
    total_items = 0
    total_value = Decimal(0)
    sf = stock_filter.lower() if isinstance(stock_filter, str) and stock_filter else "all"
    vb = valuation_basis.lower() if isinstance(valuation_basis, str) and valuation_basis else "cost"
    for prod in products:
        on_hand = balances.get(prod.id, Decimal(0))
        if sf == "positive" and on_hand <= 0:
            continue
        elif sf == "zero" and on_hand != 0:
            continue
        elif sf == "negative" and on_hand >= 0:
            continue
        elif sf == "all" and not zero_stock and on_hand <= 0:
            continue
        if vb == "selling":
            sell_price = Decimal(str(getattr(prod, "price", None) or getattr(prod, "mrp", None) or 0))
            avg_cost = sell_price
            value = on_hand * sell_price
        elif prod.id in batch_values:
            value = batch_values[prod.id]
            avg_cost = value / on_hand if on_hand > 0 else Decimal(0)
        else:
            costs = movement_costs.get(prod.id, {"in": Decimal(0), "value_in": Decimal(0)})
            avg_cost = costs["value_in"] / costs["in"] if costs["in"] > 0 else Decimal(0)
            value = on_hand * avg_cost
        total_value += value
        total_items += 1
        line_dict: Dict[str, Any] = {
            "product_id":   prod.id,
            "item_id":      getattr(prod, "item_id", None),
            "variant_id":   getattr(prod, "item_variant_id", None) or (str(prod.variant_id) if getattr(prod, "variant_id", None) else None),
            "product_code": getattr(prod, "sku", None) or getattr(prod, "code", prod.id),
            "product_name": prod.name,
            "category":     getattr(prod, "category", None) or "",
            "on_hand":      float(on_hand),
            "avg_cost":     float(avg_cost.quantize(Decimal("0.01"))),
            "stock_value":  float(value.quantize(Decimal("0.01"))),
            "min_level":    float(getattr(prod, "min_stock_level", None) or 0),
            "reorder_level": float(getattr(prod, "reorder_level", None) or 0),
            "status":       "LOW" if on_hand <= float(getattr(prod, "min_stock_level", None) or 0)
                            else "OK",
        }
        if include_locations:
            line_dict["warehouse_qtys"] = per_product_wh_qty.get(prod.id, {})
            line_dict["in_transit_qty"] = in_transit_by_product.get(prod.id, 0.0)
        lines.append(line_dict)

    lines.sort(key=lambda x: x["product_name"])
    payload: Dict[str, Any] = {
        "report_id":    "RPT-INV-001",
        "sh9_exe":      "SR202500",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_items":  total_items,
        "total_value":  float(total_value.quantize(Decimal("0.01"))),
        "low_stock_count": sum(1 for l in lines if l["status"] == "LOW"),
        "lines":        lines,
    }
    if include_locations:
        payload["warehouses"] = warehouses_meta
    return payload


# ---------------------------------------------------------------------------
# RPT-INV-002: Stock Movement Report  (Shoper9: SR203000.EXE MnuNo 430/432)
# GET /api/v1/inventory-reports/movement
# ---------------------------------------------------------------------------

@router.get("/movement")
async def stock_movement_report(
    from_date:     Optional[date] = Query(default=None),
    to_date:       Optional[date] = Query(default=None),
    movement_type: Optional[str]  = Query(default=None, description="IN|OUT|ADJUSTMENT|TRANSFER"),
    product_id:    Optional[str]  = Query(default=None),
    warehouse:     Optional[str]  = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-INV-002 -- Stock Movement Report (Shoper9: SR203000.EXE MnuNo 430/432).
    Detailed movement register with aggregation summary by type.
    """
    movement_filters = [StockMovement.is_deleted.is_(False)]
    if tenant and tenant.company_id:
        movement_filters.append(StockMovement.company_id == tenant.company_id)
    if tenant and tenant.branch_id:
        movement_filters.append(
            or_(StockMovement.branch_id == tenant.branch_id, StockMovement.branch_id.is_(None))
        )
    if from_date:
        movement_filters.append(StockMovement.created_at >= from_date)
    if to_date:
        movement_filters.append(
            StockMovement.created_at < datetime.combine(to_date + timedelta(days=1), datetime.min.time())
        )
    if movement_type:
        movement_filters.append(StockMovement.movement_type.ilike(f"%{movement_type}%"))
    if product_id:
        movement_filters.append(
            or_(
                StockMovement.product_id == product_id,
                StockMovement.variant_id == product_id,
                StockMovement.item_id == product_id,
            )
        )
    if warehouse:
        movement_filters.append(or_(
            StockMovement.warehouse_id == warehouse,
            StockMovement.location_id == warehouse,
            StockMovement.branch_id == warehouse,
            StockMovement.warehouse.ilike(f"%{warehouse}%"),
        ))

    unknown_count = int(
        (
            await db.execute(
                select(func.coalesce(func.sum(get_unclassified_movement_count_expr()), 0)).where(*movement_filters)
            )
        ).scalar()
        or 0
    )
    if unknown_count:
        raise HTTPException(
            status_code=409,
            detail=f"Stock movement report blocked: {unknown_count} movements have unclassified movement types.",
        )

    total_records = int(
        (await db.execute(select(func.count(StockMovement.id)).where(*movement_filters))).scalar() or 0
    )
    signed_expr = get_signed_movement_quantity_expr()
    summary_rows = (
        await db.execute(
            select(
                StockMovement.movement_type,
                func.count(StockMovement.id).label("count"),
                func.coalesce(func.sum(signed_expr), 0).label("qty"),
                func.coalesce(func.sum(case((signed_expr > 0, signed_expr), else_=0)), 0).label("qty_in"),
                func.coalesce(func.sum(case((signed_expr < 0, -signed_expr), else_=0)), 0).label("qty_out"),
                func.coalesce(
                    func.sum(func.abs(StockMovement.quantity) * func.coalesce(StockMovement.unit_cost, 0)),
                    0,
                ).label("value"),
            )
            .where(*movement_filters)
            .group_by(StockMovement.movement_type)
        )
    ).all()
    movements = (
        await db.execute(
            select(StockMovement)
            .where(*movement_filters)
            .order_by(StockMovement.created_at.desc())
            .limit(500)
        )
    ).scalars().all()

    lines = []
    for mv in movements:
        mt = (mv.movement_type or "UNKNOWN").upper()
        qty = Decimal(str(mv.quantity or 0))
        signed_value = compute_signed_movement_quantity(qty, mt)
        cost = Decimal(str(mv.unit_cost or 0))
        value = abs(qty) * cost
        lines.append({
            "movement_id":     mv.id,
            "movement_type":   mt,
            "product_id":      mv.product_id,
            "item_id":         getattr(mv, "item_id", None),
            "variant_id":      getattr(mv, "variant_id", None),
            "product_name":    getattr(mv, "product_name", None) or "",
            "sku":             getattr(mv, "sku", None) or "",
            "quantity":        float(qty),
            "signed_quantity": float(signed_value),
            "unit_cost":       float(cost),
            "value":           float(value),
            "warehouse":       getattr(mv, "warehouse", None) or "",
            "reference_type":  getattr(mv, "reference_doc_type", None) or "",
            "reference_id":    getattr(mv, "reference_doc_id", None) or "",
            "date":            str(mv.created_at)[:10] if mv.created_at else "",
        })

    return {
        "report_id":    "RPT-INV-002",
        "sh9_exe":      "SR203000",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_records": total_records,
        "returned_records": len(lines),
        "summary_by_type": {
            k: {
                "count": int(row.count),
                "qty": float(row.qty),
                "qty_in": float(row.qty_in),
                "qty_out": float(row.qty_out),
                "value": float(row.value),
            }
            for k, row in sorted(
                ((str(row.movement_type or "UNKNOWN").upper(), row) for row in summary_rows),
                key=lambda entry: entry[0],
            )
        },
        "lines": lines,
    }


# ---------------------------------------------------------------------------
# RPT-INV-003: Stock Availability  (Shoper9: SR241700.EXE MnuNo 430/445)
# GET /api/v1/inventory-reports/availability
# ---------------------------------------------------------------------------

@router.get("/availability")
async def stock_availability(
    below_reorder: bool = Query(default=False, description="Only items below reorder level"),
    below_minimum: bool = Query(default=False, description="Only items below minimum stock"),
    category:      Optional[str] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-INV-003 -- Stock Availability (Shoper9: SR241700.EXE MnuNo 430/445).
    Current availability status — identifies below-minimum and reorder-required items.
    """
    p_stmt = select(Product).where(Product.is_deleted == False, Product.is_active == True)
    p_stmt = _tenant_inv(p_stmt, Product, tenant)
    if category:
        p_stmt = p_stmt.where(Product.category.ilike(f"%{category}%"))
    products = (await db.execute(p_stmt)).scalars().all()

    bal = await get_authoritative_stock_by_product(
        db,
        tenant.company_id,
        branch_id=tenant.branch_id,
    ) if tenant and tenant.company_id else {}

    lines = []
    for prod in products:
        on_hand = bal.get(prod.id, Decimal(0))
        min_level    = Decimal(str(getattr(prod, "min_stock_level", None) or 0))
        reorder_level = Decimal(str(getattr(prod, "reorder_level", None) or 0))
        max_level    = Decimal(str(getattr(prod, "max_stock_level", None) or 0))
        is_below_min    = on_hand < min_level
        is_below_reorder = on_hand < reorder_level

        if below_minimum and not is_below_min:
            continue
        if below_reorder and not is_below_reorder:
            continue

        avail_status = (
            "CRITICAL"  if on_hand <= 0 else
            "BELOW_MIN" if is_below_min else
            "REORDER"   if is_below_reorder else
            "OK"
        )
        lines.append({
            "product_id":     prod.id,
            "product_code":   getattr(prod, "sku", None) or prod.id,
            "product_name":   prod.name,
            "category":       getattr(prod, "category", None) or "",
            "on_hand":        float(on_hand),
            "min_level":      float(min_level),
            "reorder_level":  float(reorder_level),
            "max_level":      float(max_level),
            "availability":   avail_status,
        })

    lines.sort(key=lambda x: (x["availability"] == "OK", x["product_name"]))
    return {
        "report_id":      "RPT-INV-003",
        "sh9_exe":        "SR241700",
        "generated_at":   datetime.now(timezone.utc).isoformat(),
        "total_products": len(lines),
        "critical_count": sum(1 for l in lines if l["availability"] == "CRITICAL"),
        "below_min_count": sum(1 for l in lines if l["availability"] == "BELOW_MIN"),
        "reorder_count":  sum(1 for l in lines if l["availability"] == "REORDER"),
        "lines":          lines,
    }


# ---------------------------------------------------------------------------
# RPT-INV-004: Stock Aging  (Shoper9: SR233600.EXE MnuNo 430/441)
# GET /api/v1/inventory-reports/aging
# ---------------------------------------------------------------------------

@router.get("/aging")
async def stock_aging(
    as_on_date: Optional[date] = Query(default=None, description="Age as on date (default today)"),
    buckets:    str = Query(default="30,60,90,180", description="Aging bucket days e.g. 30,60,90,180"),
    category:   Optional[str] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-INV-004 -- Stock Aging (Shoper9: SR233600.EXE MnuNo 430/441).
    Stock on-hand bucketed by days-since-last-receipt into configurable aging slots.
    """
    pivot_date = as_on_date or date.today()
    pivot = datetime.combine(pivot_date, datetime.min.time()).replace(tzinfo=timezone.utc)

    # Parse buckets
    try:
        bucket_days = [int(b.strip()) for b in buckets.split(",")]
    except ValueError:
        bucket_days = [30, 60, 90, 180]
    bucket_days = sorted(set(bucket_days))
    bucket_labels = []
    prev = 0
    for b in bucket_days:
        bucket_labels.append(f"{prev+1}-{b} days")
        prev = b
    bucket_labels.append(f"{bucket_days[-1]}+ days")

    # Get last inward movement date per product
    last_in_stmt = select(
            StockMovement.product_id,
            func.max(StockMovement.created_at).label("last_in_date"),
        ).where(
            StockMovement.is_deleted.is_(False),
            func.upper(StockMovement.movement_type).in_(tuple(INFLOW_MOVEMENT_TYPES)),
        )
    last_in_stmt = _tenant_inv(last_in_stmt, StockMovement, tenant)
    if as_on_date:
        last_in_stmt = last_in_stmt.where(
            cast(func.timezone("Asia/Kolkata", StockMovement.created_at), Date) <= as_on_date
        )
    last_in = (await db.execute(last_in_stmt.group_by(StockMovement.product_id))).fetchall()
    last_in_map = {r.product_id: r.last_in_date for r in last_in}

    # Get products with stock
    p_stmt = select(Product).where(Product.is_deleted == False, Product.is_active == True)
    p_stmt = _tenant_inv(p_stmt, Product, tenant)
    if category:
        p_stmt = p_stmt.where(Product.category.ilike(f"%{category}%"))
    products = (await db.execute(p_stmt)).scalars().all()

    bal = await get_authoritative_stock_by_product(
        db,
        tenant.company_id,
        branch_id=tenant.branch_id,
        as_of_date=pivot_date,
    ) if tenant and tenant.company_id else {}

    # Build aged summary
    bucket_totals = {lbl: 0 for lbl in bucket_labels}
    lines = []
    for prod in products:
        on_hand = bal.get(prod.id, Decimal(0))
        if on_hand <= 0:
            continue
        last_dt = last_in_map.get(prod.id)
        if last_dt:
            if last_dt.tzinfo is None:
                last_dt = last_dt.replace(tzinfo=timezone.utc)
            days_old = (pivot - last_dt).days
        else:
            days_old = 9999

        # Classify into bucket
        bucket_idx = len(bucket_days)  # default: last bucket (overflow)
        for i, b in enumerate(bucket_days):
            if days_old <= b:
                bucket_idx = i
                break
        bucket_lbl = bucket_labels[bucket_idx]
        bucket_totals[bucket_lbl] += 1

        lines.append({
            "product_id":   prod.id,
            "product_code": getattr(prod, "sku", prod.id),
            "product_name": prod.name,
            "on_hand":      float(on_hand),
            "last_receipt": str(last_dt)[:10] if last_dt else "NEVER",
            "days_old":     days_old if days_old < 9999 else None,
            "age_bucket":   bucket_lbl,
        })

    lines.sort(key=lambda x: (x["days_old"] is None, -(x["days_old"] or 0)))
    return {
        "report_id":    "RPT-INV-004",
        "sh9_exe":      "SR233600",
        "as_on_date":   str(pivot_date),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "bucket_summary": bucket_totals,
        "total_products": len(lines),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-INV-005: Goods Register (Transaction-wise)  (Shoper9: SR202800.EXE MnuNo 450/451)
# GET /api/v1/inventory-reports/goods-register
# ---------------------------------------------------------------------------

@router.get("/goods-register")
async def goods_register(
    from_date:     Optional[date] = Query(default=None),
    to_date:       Optional[date] = Query(default=None),
    movement_type: Optional[str]  = Query(default=None, description="INWARD_GRN | OUTWARD_SALE | TRANSFER"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-INV-005 -- Transaction-wise Goods Register (Shoper9: SR202800.EXE MnuNo 450/451).
    All inward and outward goods movements grouped by reference document.
    """
    stmt = select(StockMovement).where(StockMovement.is_deleted == False)
    stmt = _tenant_inv(stmt, StockMovement, tenant)
    stmt = _date_inv(stmt, StockMovement, from_date, to_date)
    if movement_type:
        stmt = stmt.where(StockMovement.movement_type.ilike(f"%{movement_type}%"))
    stmt = stmt.order_by(StockMovement.created_at.desc()).limit(1000)
    movements = (await db.execute(stmt)).scalars().all()

    # Group by reference document
    by_doc: Dict[str, dict] = {}
    for mv in movements:
        ref = getattr(mv, "reference_doc_id", None) or mv.id
        ref_type = getattr(mv, "reference_doc_type", None) or "MOVEMENT"
        if ref not in by_doc:
            by_doc[ref] = {
                "reference_id":   ref,
                "reference_type": ref_type,
                "date":           str(mv.created_at)[:10] if mv.created_at else "",
                "movement_type":  mv.movement_type or "",
                "lines":          [],
                "total_qty":      Decimal(0),
                "qty_in":         Decimal(0),
                "qty_out":        Decimal(0),
                "total_value":    Decimal(0),
            }
        qty = Decimal(str(mv.quantity or 0))
        signed_qty = compute_signed_movement_quantity(qty, mv.movement_type)
        cost = Decimal(str(mv.unit_cost or 0))
        by_doc[ref]["total_qty"] += signed_qty
        by_doc[ref]["qty_in"] += max(signed_qty, Decimal(0))
        by_doc[ref]["qty_out"] += abs(min(signed_qty, Decimal(0)))
        by_doc[ref]["total_value"] += abs(qty) * cost
        by_doc[ref]["lines"].append({
            "product_id":   mv.product_id,
            "product_name": getattr(mv, "product_name", None) or "",
            "sku":          getattr(mv, "sku", None) or "",
            "qty":          float(qty),
            "signed_qty":   float(signed_qty),
            "unit_cost":    float(cost),
            "warehouse":    getattr(mv, "warehouse", None) or "",
        })

    docs = [
        {
            **v,
            "total_qty": float(v["total_qty"]),
            "qty_in": float(v["qty_in"]),
            "qty_out": float(v["qty_out"]),
            "total_value": float(v["total_value"]),
        }
        for v in sorted(by_doc.values(), key=lambda x: x["date"], reverse=True)
    ]
    return {
        "report_id":       "RPT-INV-005",
        "sh9_exe":         "SR202800",
        "from_date":       str(from_date or ""),
        "to_date":         str(to_date or ""),
        "generated_at":    datetime.now(timezone.utc).isoformat(),
        "total_documents": len(docs),
        "documents":       docs,
    }


# ---------------------------------------------------------------------------
# RPT-INV-006: Item-wise Goods Register  (Shoper9: SR212600.EXE MnuNo 450/452)
# GET /api/v1/inventory-reports/goods-register-item
# ---------------------------------------------------------------------------

@router.get("/goods-register-item")
async def goods_register_item(
    from_date:  Optional[date] = Query(default=None),
    to_date:    Optional[date] = Query(default=None),
    product_id: Optional[str]  = Query(default=None, description="Filter by single product"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-INV-006 -- Item-wise Goods Register (Shoper9: SR212600.EXE MnuNo 450/452).
    All goods movements aggregated per item across the period.
    """
    stmt = select(StockMovement).where(StockMovement.is_deleted == False)
    stmt = _tenant_inv(stmt, StockMovement, tenant)
    stmt = _date_inv(stmt, StockMovement, from_date, to_date)
    if product_id:
        stmt = stmt.where(StockMovement.product_id == product_id)
    movements = (await db.execute(stmt)).scalars().all()

    agg: Dict[str, dict] = {}
    for mv in movements:
        pid  = mv.product_id
        qty  = Decimal(str(mv.quantity or 0))
        cost = Decimal(str(mv.unit_cost or 0))
        signed_qty = compute_signed_movement_quantity(qty, mv.movement_type)
        if pid not in agg:
            agg[pid] = {
                "product_id":   pid,
                "product_name": getattr(mv, "product_name", None) or "",
                "sku":          getattr(mv, "sku", None) or "",
                "total_in":     Decimal(0),
                "total_out":    Decimal(0),
                "value_in":     Decimal(0),
                "value_out":    Decimal(0),
                "tx_count":     0,
            }
        agg[pid]["tx_count"] += 1
        if signed_qty > 0:
            agg[pid]["total_in"]  += signed_qty
            agg[pid]["value_in"]  += abs(signed_qty) * cost
        else:
            agg[pid]["total_out"] += abs(signed_qty)
            agg[pid]["value_out"] += abs(signed_qty) * cost

    lines = [
        {
            "product_id":   d["product_id"],
            "product_name": d["product_name"],
            "sku":          d["sku"],
            "total_in":     float(d["total_in"]),
            "total_out":    float(d["total_out"]),
            "net_movement": float(d["total_in"] - d["total_out"]),
            "value_in":     float(d["value_in"]),
            "value_out":    float(d["value_out"]),
            "tx_count":     d["tx_count"],
        }
        for d in sorted(agg.values(), key=lambda x: x["product_name"])
    ]

    return {
        "report_id":    "RPT-INV-006",
        "sh9_exe":      "SR212600",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_items":  len(lines),
        "lines":        lines,
    }

# ---------------------------------------------------------------------------
# RPT-INV-007: Sales Returns Report  (Shoper9: SR210200.EXE MnuNo 410/421)
# GET /api/v1/inventory-reports/returns
# ---------------------------------------------------------------------------

@router.get("/returns")
async def sales_returns_report(
    from_date:  Optional[date] = Query(default=None),
    to_date:    Optional[date] = Query(default=None),
    reason:     Optional[str]  = Query(default=None, description="Filter by return reason keyword"),
    status:     Optional[str]  = Query(default=None, description="Filter by status e.g. APPROVED, PENDING"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-INV-007 -- Sales Returns / Returned Bills (Shoper9: SR210200.EXE MnuNo 410/421).
    All sales_returns records within period with credit note details.
    Also covers MnuNo 430/444 Void Transactions (SR239800) when status=VOIDED.
    """
    params: Dict[str, Any] = {}
    clauses = ["is_deleted = false"]
    if tenant and tenant.company_id:
        clauses.append("company_id = :company_id")
        params["company_id"] = tenant.company_id
    if from_date:
        clauses.append("created_at >= :from_date")
        params["from_date"] = from_date
    if to_date:
        params["to_date_next"] = datetime.combine(to_date, datetime.min.time()) + timedelta(days=1)
        clauses.append("created_at < :to_date_next")
    if reason:
        clauses.append("reason ILIKE :reason")
        params["reason"] = f"%{reason}%"
    if status:
        clauses.append("status = :status")
        params["status"] = status.upper()

    where = " AND ".join(clauses)
    sql = f"""
        SELECT
            id, return_no, original_invoice_id,
            COALESCE(credit_note_number, '') AS credit_note_number,
            date, reason, tax_total, grand_total, status, created_at
        FROM sales_returns
        WHERE {where}
        ORDER BY created_at DESC
        LIMIT 500
    """
    try:
        rows = (await db.execute(text(sql), params)).fetchall()
        lines = [
            {
                "return_id":          r[0],
                "return_no":          r[1],
                "original_invoice_id": r[2] or "",
                "credit_note_number": r[3],
                "return_date":        str(r[4]) if r[4] else str(r[9])[:10],
                "reason":             r[5] or "",
                "tax_total":          float(r[6] or 0),
                "grand_total":        float(r[7] or 0),
                "status":             r[8] or "",
            }
            for r in rows
        ]
    except Exception:
        lines = []

    total_value = sum(l["grand_total"] for l in lines)
    return {
        "report_id":    "RPT-INV-007",
        "sh9_exe":      "SR210200",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_returns": len(lines),
        "total_value":  round(total_value, 2),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-INV-008: Stock Adjustments / Discrepancy  (Shoper9: SR211600.EXE MnuNo 430/436)
# GET /api/v1/inventory-reports/adjustments
# ---------------------------------------------------------------------------

@router.get("/adjustments")
async def stock_adjustments_report(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    status:    Optional[str]  = Query(default=None, description="DRAFT|APPROVED|REJECTED"),
    reason:    Optional[str]  = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-INV-008 -- Stock Adjustments / Discrepancy (Shoper9: SR211600.EXE MnuNo 430/436).
    Lists all stock adjustment entries with qty and value impact.
    Covers MnuNo 430/442 Inward Discrepancy (SR233700) when reason contains 'inward'.
    """
    params: Dict[str, Any] = {}
    clauses = ["is_deleted = false"]
    if tenant and tenant.company_id:
        clauses.append("company_id = :company_id")
        params["company_id"] = tenant.company_id
    if from_date:
        clauses.append("adjustment_date >= :from_date")
        params["from_date"] = from_date
    if to_date:
        params["to_date_next"] = (datetime.combine(to_date, datetime.min.time()) + timedelta(days=1)).date()
        clauses.append("adjustment_date < :to_date_next")
    if status:
        clauses.append("status = :status")
        params["status"] = status.upper()
    if reason:
        clauses.append("reason ILIKE :reason")
        params["reason"] = f"%{reason}%"

    where = " AND ".join(clauses)
    sql = f"""
        SELECT
            id, adjustment_no, document_number,
            adjustment_date, reason,
            total_adjustment_qty, total_adjustment_value,
            status, workflow_status, notes, created_at, created_by
        FROM stock_adjustments
        WHERE {where}
        ORDER BY adjustment_date DESC
        LIMIT 500
    """
    try:
        rows = (await db.execute(text(sql), params)).fetchall()
        lines = [
            {
                "adjustment_id":       r[0],
                "adjustment_no":       r[1] or r[2] or r[0],
                "document_number":     r[2] or "",
                "adjustment_date":     str(r[3]) if r[3] else str(r[10])[:10],
                "reason":              r[4] or "",
                "total_qty":           float(r[5] or 0),
                "total_value":         float(r[6] or 0),
                "status":              r[7] or "",
                "workflow_status":     r[8] or "",
                "notes":               r[9] or "",
                "created_by":          r[11] or "",
            }
            for r in rows
        ]
    except Exception:
        lines = []

    total_qty   = sum(l["total_qty"] for l in lines)
    total_value = sum(l["total_value"] for l in lines)
    by_status: Dict[str, int] = {}
    for l in lines:
        by_status[l["status"]] = by_status.get(l["status"], 0) + 1

    return {
        "report_id":    "RPT-INV-008",
        "sh9_exe":      "SR211600",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_adjustments": len(lines),
        "total_qty_adjusted": round(total_qty, 2),
        "total_value_adjusted": round(total_value, 2),
        "by_status":    by_status,
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-MIS-007: Non-Moving & Slow-Moving Items (SMRITI Retail OS MIS > Non-Moving Items)
# GET /api/v1/inventory-reports/non-moving
# ---------------------------------------------------------------------------

@router.get("/non-moving")
async def non_moving_items(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    warehouse: Optional[str]  = Query(default=None),
    limit:     Optional[int]  = Query(default=None, ge=1, le=5000),
    offset:    int            = Query(default=0, ge=0),
    tenant: TenantContext     = Depends(get_tenant_context),
    db: AsyncSession          = Depends(get_company_db),
    current_user              = Depends(get_current_user),
):
    """RPT-MIS-007 -- Items holding positive stock with zero sales in period."""
    p_stmt = select(
        Product.id,
        Product.sku,
        Product.code,
        Product.name,
        Product.category,
        Product.brand,
        Product.cost_price,
        Product.buying_price,
    ).where(Product.is_deleted == False, Product.is_active == True)
    p_stmt = _tenant_inv(p_stmt, Product, tenant)
    products = (await db.execute(p_stmt)).all()

    balances = await get_authoritative_stock_by_product(
        db,
        tenant.company_id,
        branch_id=tenant.branch_id,
        warehouse=warehouse,
    ) if tenant and tenant.company_id else {}

    sold_stmt = (
        select(SalesInvoiceItem.product_id)
        .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
        .where(
            SalesInvoice.is_deleted == False,
            SalesInvoice.status.notin_(["CANCELLED", "DRAFT"]),
            SalesInvoiceItem.product_id.is_not(None),
        )
    )
    if tenant and tenant.company_id:
        sold_stmt = sold_stmt.where(SalesInvoice.company_id == tenant.company_id)
    if from_date:
        sold_stmt = sold_stmt.where(SalesInvoice.date >= from_date)
    if to_date:
        sold_stmt = sold_stmt.where(SalesInvoice.date <= to_date)
    sold_product_ids = {r[0] for r in (await db.execute(sold_stmt.distinct())).all()}

    lines = []
    for prod in products:
        qty = balances.get(prod.id, Decimal(0))
        if qty <= 0 or prod.id in sold_product_ids:
            continue
        unit_cost = Decimal(str(prod.cost_price if prod.cost_price is not None else (prod.buying_price or 0)))
        lines.append({
            "product_id":   prod.id,
            "product_code": prod.sku or prod.code or prod.id,
            "product_name": prod.name,
            "category":     prod.category or "General",
            "brand":        prod.brand or "—",
            "on_hand":      float(qty),
            "unit_cost":    float(unit_cost),
            "blocked_value": round(float(qty * unit_cost), 2),
        })
    lines.sort(key=lambda x: -x["blocked_value"])
    total_items = len(lines)
    total_blocked_value = round(sum(l["blocked_value"] for l in lines), 2)
    paged_lines = lines[offset:offset + limit] if limit is not None else (lines[offset:] if offset else lines)
    return {
        "report_id":    "RPT-MIS-007",
        "sh9_exe":      "NONMOVING",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_items":  total_items,
        "total_blocked_value": total_blocked_value,
        "lines":        paged_lines,
    }
