"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-27
Modified     : 2026-12-27
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: FastAPI v1 Router — Retail Floor Suite (Sales Advice, Walk-ins, Service Orders & Item Tracker)
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ...api.deps import (
    TenantContext,
    get_company_db,
    get_current_user,
    get_tenant_context,
    require_role,
)
from ...models.auth import User, UserRole
from ...models.inventory import Product, ProductBatchStock, StockMovement, Warehouse
from ...models.purchase import PurchaseOrder, PurchaseOrderItem
from ...models.retail_floor import (
    SalesAdviceSlip,
    SalesAdviceSlipItem,
    ServiceOrder,
    WalkinRegister,
)
from ...models.sales import SalesInvoice, SalesInvoiceItem, SalesOrder, SalesOrderItem

router = APIRouter()

FLOOR_WRITE_ROLES = (
    UserRole.SYSADMIN,
    UserRole.ADMIN,
    UserRole.MANAGER,
    UserRole.STORE_MANAGER,
    UserRole.SALES_EXECUTIVE,
    UserRole.CASHIER,
)


class AdviceSlipItemCreate(BaseModel):
    product_id: str
    sku_code: str | None = None
    barcode: str | None = None
    item_name: str | None = None
    size_label: str | None = None
    color_label: str | None = None
    quantity: Decimal = Field(..., gt=Decimal("0"))
    unit_price: Decimal | None = Field(default=None, ge=Decimal("0"))
    gst_rate: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("100"))
    salesperson_id: str | None = None


class AdviceSlipCreate(BaseModel):
    advice_date: date | None = None
    salesperson_id: str | None = None
    salesperson_name: str | None = None
    customer_id: str | None = None
    customer_name: str | None = None
    customer_phone: str | None = None
    notes: str | None = None
    items: list[AdviceSlipItemCreate] = Field(..., min_length=1)


class AdviceMarkBilledRequest(BaseModel):
    invoice_id: str


class WalkinCreate(BaseModel):
    entry_date: date | None = None
    visitor_name: str | None = None
    visitor_phone: str | None = None
    party_size: int = Field(default=1, ge=1, le=50)
    salesperson_id: str | None = None
    salesperson_name: str | None = None
    interest_category: str | None = None
    requested_article: str | None = None
    requested_size: str | None = None
    requested_color: str | None = None
    converted_to_sale: bool = False
    linked_invoice_id: str | None = None
    lost_sale_reason: str | None = None
    remarks: str | None = None


class WalkinConvertRequest(BaseModel):
    linked_invoice_id: str


class ServiceOrderCreate(BaseModel):
    order_date: date | None = None
    promised_date: date | None = None
    customer_id: str | None = None
    customer_name: str = Field(..., min_length=1, max_length=200)
    customer_phone: str | None = None
    source_invoice_id: str | None = None
    article_code: str | None = None
    item_description: str = Field(..., min_length=1, max_length=255)
    work_type: str = Field(default="ALTERATION")
    measurements_json: dict[str, Any] | None = None
    issue_notes: str | None = None
    estimated_charge: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    advance_paid: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    assigned_staff_id: str | None = None
    assigned_staff_name: str | None = None


class ServiceOrderStatusUpdate(BaseModel):
    status: str
    estimated_charge: Decimal | None = Field(default=None, ge=Decimal("0"))
    issue_notes: str | None = None


def _serialize_slip(slip: SalesAdviceSlip) -> dict[str, Any]:
    return {
        "id": slip.id,
        "advice_no": slip.advice_no,
        "advice_date": slip.advice_date.isoformat() if slip.advice_date else None,
        "salesperson_id": slip.salesperson_id,
        "salesperson_name": slip.salesperson_name,
        "customer_id": slip.customer_id,
        "customer_name": slip.customer_name,
        "customer_phone": slip.customer_phone,
        "status": slip.status,
        "linked_invoice_id": slip.linked_invoice_id,
        "billed_at": slip.billed_at.isoformat() if slip.billed_at else None,
        "total_qty": float(slip.total_qty or 0),
        "net_amount": float(slip.net_amount or 0),
        "notes": slip.notes,
        "created_at": slip.created_at.isoformat() if slip.created_at else None,
        "items": [
            {
                "id": it.id,
                "product_id": it.product_id,
                "sku_code": it.sku_code,
                "barcode": it.barcode,
                "item_name": it.item_name,
                "size_label": it.size_label,
                "color_label": it.color_label,
                "quantity": float(it.quantity),
                "unit_price": float(it.unit_price),
                "gst_rate": float(it.gst_rate),
                "line_total": float(it.line_total),
                "salesperson_id": it.salesperson_id,
            }
            for it in (slip.items or [])
        ],
    }


def _serialize_walkin(w: WalkinRegister) -> dict[str, Any]:
    return {
        "id": w.id,
        "entry_no": w.entry_no,
        "entry_date": w.entry_date.isoformat() if w.entry_date else None,
        "visitor_name": w.visitor_name,
        "visitor_phone": w.visitor_phone,
        "party_size": w.party_size,
        "salesperson_id": w.salesperson_id,
        "salesperson_name": w.salesperson_name,
        "interest_category": w.interest_category,
        "requested_article": w.requested_article,
        "requested_size": w.requested_size,
        "requested_color": w.requested_color,
        "converted_to_sale": bool(w.converted_to_sale),
        "linked_invoice_id": w.linked_invoice_id,
        "lost_sale_reason": w.lost_sale_reason,
        "remarks": w.remarks,
        "created_at": w.created_at.isoformat() if w.created_at else None,
    }


def _serialize_service_order(s: ServiceOrder) -> dict[str, Any]:
    return {
        "id": s.id,
        "service_no": s.service_no,
        "order_date": s.order_date.isoformat() if s.order_date else None,
        "promised_date": s.promised_date.isoformat() if s.promised_date else None,
        "customer_id": s.customer_id,
        "customer_name": s.customer_name,
        "customer_phone": s.customer_phone,
        "source_invoice_id": s.source_invoice_id,
        "article_code": s.article_code,
        "item_description": s.item_description,
        "work_type": s.work_type,
        "measurements_json": s.measurements_json or {},
        "issue_notes": s.issue_notes,
        "estimated_charge": float(s.estimated_charge or 0),
        "advance_paid": float(s.advance_paid or 0),
        "balance_due": float(
            max(
                Decimal("0.00"),
                (s.estimated_charge or Decimal("0.00")) - (s.advance_paid or Decimal("0.00")),
            )
        ),
        "assigned_staff_id": s.assigned_staff_id,
        "assigned_staff_name": s.assigned_staff_name,
        "status": s.status,
        "ready_at": s.ready_at.isoformat() if s.ready_at else None,
        "delivered_at": s.delivered_at.isoformat() if s.delivered_at else None,
        "created_at": s.created_at.isoformat() if s.created_at else None,
    }


# ═════════════════════════════════════════════════════════════════════════════
# 1. SALES ADVICE SLIPS (Floor Salesperson Token -> Cashier POS Scan)
# ═════════════════════════════════════════════════════════════════════════════


@router.get("/advice-slips")
async def list_advice_slips(
    status_filter: str | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None, max_length=80),
    limit: int = Query(default=100, ge=1, le=500),
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    stmt = (
        select(SalesAdviceSlip)
        .options(selectinload(SalesAdviceSlip.items))
        .where(
            SalesAdviceSlip.company_id == tenant.company_id,
            SalesAdviceSlip.is_deleted.is_(False),
        )
    )
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(SalesAdviceSlip.status == status_filter.upper())
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                SalesAdviceSlip.advice_no.ilike(pat),
                SalesAdviceSlip.customer_name.ilike(pat),
                SalesAdviceSlip.customer_phone.ilike(pat),
                SalesAdviceSlip.salesperson_name.ilike(pat),
            )
        )
    rows = (await db.execute(stmt.order_by(desc(SalesAdviceSlip.created_at)).limit(limit))).scalars().all()
    return [_serialize_slip(r) for r in rows]


@router.get("/advice-slips/by-no/{advice_no}")
async def get_advice_slip_by_no(
    advice_no: str,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    slip = (
        await db.execute(
            select(SalesAdviceSlip)
            .options(selectinload(SalesAdviceSlip.items))
            .where(
                SalesAdviceSlip.company_id == tenant.company_id,
                func.upper(SalesAdviceSlip.advice_no) == advice_no.strip().upper(),
                SalesAdviceSlip.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not slip:
        raise HTTPException(status_code=404, detail="SMRITI-ADV-404: Sales Advice Slip not found.")
    return _serialize_slip(slip)


@router.post("/advice-slips", status_code=status.HTTP_201_CREATED)
async def create_advice_slip(
    payload: AdviceSlipCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FLOOR_WRITE_ROLES)),
):
    prod_ids = [it.product_id for it in payload.items]
    products = {
        p.id: p
        for p in (
            await db.execute(
                select(Product).where(
                    Product.company_id == tenant.company_id,
                    Product.id.in_(prod_ids),
                    Product.is_deleted.is_(False),
                )
            )
        )
        .scalars()
        .all()
    }
    if len(products) != len(set(prod_ids)):
        missing = sorted(set(prod_ids) - set(products.keys()))
        raise HTTPException(status_code=400, detail=f"SMRITI-ADV-400: Invalid catalog item(s): {', '.join(missing)}")

    count_res = (
        await db.execute(
            select(func.count(SalesAdviceSlip.id)).where(SalesAdviceSlip.company_id == tenant.company_id)
        )
    ).scalar_one()
    seq_no = int(count_res or 0) + 1
    advice_no = f"SA-{datetime.now(UTC).strftime('%y%m%d')}-{seq_no:04d}"

    slip_id = f"sa-{uuid.uuid4().hex[:12]}"
    total_qty = Decimal("0.000")
    net_amount = Decimal("0.00")
    slip_items: list[SalesAdviceSlipItem] = []

    for it in payload.items:
        prod = products[it.product_id]
        unit_price = it.unit_price if it.unit_price is not None else Decimal(str(prod.mrp or prod.price or 0))
        gst_rate = it.gst_rate if it.gst_rate is not None else Decimal(str(prod.gst_percentage or 18))
        line_total = (it.quantity * unit_price).quantize(Decimal("0.01"))
        total_qty += it.quantity
        net_amount += line_total
        slip_items.append(
            SalesAdviceSlipItem(
                id=f"sai-{uuid.uuid4().hex[:12]}",
                advice_slip_id=slip_id,
                product_id=prod.id,
                sku_code=it.sku_code or prod.code,
                barcode=it.barcode or prod.barcode or prod.code,
                item_name=it.item_name or prod.name,
                size_label=it.size_label or prod.size,
                color_label=it.color_label or prod.color,
                quantity=it.quantity,
                unit_price=unit_price,
                gst_rate=gst_rate,
                line_total=line_total,
                salesperson_id=it.salesperson_id or payload.salesperson_id,
            )
        )

    slip = SalesAdviceSlip(
        id=slip_id,
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        advice_no=advice_no,
        advice_date=payload.advice_date or datetime.now(UTC).date(),
        salesperson_id=payload.salesperson_id or current_user.id,
        salesperson_name=payload.salesperson_name or current_user.username,
        customer_id=payload.customer_id,
        customer_name=payload.customer_name,
        customer_phone=payload.customer_phone,
        status="OPEN",
        total_qty=total_qty,
        net_amount=net_amount,
        notes=payload.notes,
        created_by=current_user.username,
        updated_by=current_user.username,
        items=slip_items,
    )
    db.add(slip)
    await db.commit()
    await db.refresh(slip, attribute_names=["items"])
    return _serialize_slip(slip)


@router.post("/advice-slips/{slip_id}/mark-billed")
async def mark_advice_slip_billed(
    slip_id: str,
    payload: AdviceMarkBilledRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FLOOR_WRITE_ROLES)),
):
    slip = (
        await db.execute(
            select(SalesAdviceSlip)
            .options(selectinload(SalesAdviceSlip.items))
            .where(
                SalesAdviceSlip.company_id == tenant.company_id,
                SalesAdviceSlip.id == slip_id,
                SalesAdviceSlip.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not slip:
        raise HTTPException(status_code=404, detail="SMRITI-ADV-404: Sales Advice Slip not found.")
    if slip.status != "OPEN":
        raise HTTPException(status_code=409, detail=f"SMRITI-ADV-409: Advice Slip is already {slip.status}.")
    slip.status = "BILLED"
    slip.linked_invoice_id = payload.invoice_id
    slip.billed_at = datetime.now(UTC)
    slip.updated_by = current_user.username
    await db.commit()
    return _serialize_slip(slip)


@router.post("/advice-slips/{slip_id}/cancel")
async def cancel_advice_slip(
    slip_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FLOOR_WRITE_ROLES)),
):
    slip = (
        await db.execute(
            select(SalesAdviceSlip)
            .options(selectinload(SalesAdviceSlip.items))
            .where(
                SalesAdviceSlip.company_id == tenant.company_id,
                SalesAdviceSlip.id == slip_id,
                SalesAdviceSlip.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not slip:
        raise HTTPException(status_code=404, detail="SMRITI-ADV-404: Sales Advice Slip not found.")
    if slip.status == "BILLED":
        raise HTTPException(status_code=409, detail="SMRITI-ADV-409: Cannot cancel an already billed Advice Slip.")
    slip.status = "CANCELLED"
    slip.updated_by = current_user.username
    await db.commit()
    return _serialize_slip(slip)


# ═════════════════════════════════════════════════════════════════════════════
# 2. WALK-IN & LOST-SALE REGISTER
# ═════════════════════════════════════════════════════════════════════════════


@router.get("/walkins")
async def list_walkins(
    converted: bool | None = Query(default=None),
    limit: int = Query(default=150, ge=1, le=500),
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    stmt = select(WalkinRegister).where(
        WalkinRegister.company_id == tenant.company_id,
        WalkinRegister.is_deleted.is_(False),
    )
    if converted is not None:
        stmt = stmt.where(WalkinRegister.converted_to_sale.is_(converted))
    rows = (await db.execute(stmt.order_by(desc(WalkinRegister.created_at)).limit(limit))).scalars().all()
    return [_serialize_walkin(r) for r in rows]


@router.get("/walkins/analytics")
async def walkin_analytics(
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    rows = (
        await db.execute(
            select(WalkinRegister).where(
                WalkinRegister.company_id == tenant.company_id,
                WalkinRegister.is_deleted.is_(False),
            )
        )
    ).scalars().all()
    total = len(rows)
    converted = sum(1 for r in rows if r.converted_to_sale)
    total_visitors = sum(int(r.party_size or 1) for r in rows)
    reasons: dict[str, int] = {}
    missed_sizes: dict[str, int] = {}
    for r in rows:
        if not r.converted_to_sale:
            if r.lost_sale_reason:
                reasons[r.lost_sale_reason] = reasons.get(r.lost_sale_reason, 0) + 1
            if r.requested_size:
                missed_sizes[r.requested_size] = missed_sizes.get(r.requested_size, 0) + 1
    return {
        "total_entries": total,
        "total_visitors": total_visitors,
        "converted_count": converted,
        "lost_count": total - converted,
        "conversion_pct": round((converted / total) * 100, 1) if total > 0 else 0.0,
        "top_lost_reasons": [{"reason": k, "count": v} for k, v in sorted(reasons.items(), key=lambda x: -x[1])[:8]],
        "top_missed_sizes": [{"size": k, "count": v} for k, v in sorted(missed_sizes.items(), key=lambda x: -x[1])[:8]],
    }


@router.post("/walkins", status_code=status.HTTP_201_CREATED)
async def create_walkin_entry(
    payload: WalkinCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FLOOR_WRITE_ROLES)),
):
    count_res = (
        await db.execute(
            select(func.count(WalkinRegister.id)).where(WalkinRegister.company_id == tenant.company_id)
        )
    ).scalar_one()
    entry_no = f"WLK-{datetime.now(UTC).strftime('%y%m%d')}-{int(count_res or 0) + 1:04d}"
    row = WalkinRegister(
        id=f"wlk-{uuid.uuid4().hex[:12]}",
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        entry_no=entry_no,
        entry_date=payload.entry_date or datetime.now(UTC).date(),
        visitor_name=payload.visitor_name,
        visitor_phone=payload.visitor_phone,
        party_size=payload.party_size,
        salesperson_id=payload.salesperson_id or current_user.id,
        salesperson_name=payload.salesperson_name or current_user.username,
        interest_category=payload.interest_category,
        requested_article=payload.requested_article,
        requested_size=payload.requested_size,
        requested_color=payload.requested_color,
        converted_to_sale=payload.converted_to_sale,
        linked_invoice_id=payload.linked_invoice_id,
        lost_sale_reason=None if payload.converted_to_sale else payload.lost_sale_reason,
        remarks=payload.remarks,
        created_by=current_user.username,
        updated_by=current_user.username,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _serialize_walkin(row)


@router.patch("/walkins/{walkin_id}/convert")
async def mark_walkin_converted(
    walkin_id: str,
    payload: WalkinConvertRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FLOOR_WRITE_ROLES)),
):
    row = (
        await db.execute(
            select(WalkinRegister).where(
                WalkinRegister.company_id == tenant.company_id,
                WalkinRegister.id == walkin_id,
                WalkinRegister.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="SMRITI-WLK-404: Walk-in entry not found.")
    row.converted_to_sale = True
    row.linked_invoice_id = payload.linked_invoice_id
    row.lost_sale_reason = None
    row.updated_by = current_user.username
    await db.commit()
    return _serialize_walkin(row)


# ═════════════════════════════════════════════════════════════════════════════
# 3. SERVICE, ALTERATION & FOOTWEAR REPAIR ORDERS
# ═════════════════════════════════════════════════════════════════════════════

VALID_WORK_TYPES = {"ALTERATION", "SOLE_REPAIR", "STITCHING", "CUSTOM_FITTING", "WARRANTY_CLAIM"}
VALID_SERVICE_STATUSES = {"RECEIVED", "IN_PROCESS", "READY", "DELIVERED", "CANCELLED"}


@router.get("/service-orders")
async def list_service_orders(
    status_filter: str | None = Query(default=None, alias="status"),
    q: str | None = Query(default=None, max_length=80),
    limit: int = Query(default=150, ge=1, le=500),
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    stmt = select(ServiceOrder).where(
        ServiceOrder.company_id == tenant.company_id,
        ServiceOrder.is_deleted.is_(False),
    )
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(ServiceOrder.status == status_filter.upper())
    if q and q.strip():
        pat = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                ServiceOrder.service_no.ilike(pat),
                ServiceOrder.customer_name.ilike(pat),
                ServiceOrder.customer_phone.ilike(pat),
                ServiceOrder.article_code.ilike(pat),
                ServiceOrder.item_description.ilike(pat),
            )
        )
    rows = (await db.execute(stmt.order_by(desc(ServiceOrder.created_at)).limit(limit))).scalars().all()
    return [_serialize_service_order(r) for r in rows]


@router.post("/service-orders", status_code=status.HTTP_201_CREATED)
async def create_service_order(
    payload: ServiceOrderCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FLOOR_WRITE_ROLES)),
):
    work_type = payload.work_type.strip().upper()
    if work_type not in VALID_WORK_TYPES:
        raise HTTPException(
            status_code=422,
            detail=f"SMRITI-SRV-422: Invalid work_type. Allowed: {sorted(VALID_WORK_TYPES)}",
        )
    count_res = (
        await db.execute(
            select(func.count(ServiceOrder.id)).where(ServiceOrder.company_id == tenant.company_id)
        )
    ).scalar_one()
    service_no = f"SRV-{datetime.now(UTC).strftime('%y%m%d')}-{int(count_res or 0) + 1:04d}"
    row = ServiceOrder(
        id=f"srv-{uuid.uuid4().hex[:12]}",
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        service_no=service_no,
        order_date=payload.order_date or datetime.now(UTC).date(),
        promised_date=payload.promised_date,
        customer_id=payload.customer_id,
        customer_name=payload.customer_name.strip(),
        customer_phone=payload.customer_phone,
        source_invoice_id=payload.source_invoice_id,
        article_code=payload.article_code,
        item_description=payload.item_description.strip(),
        work_type=work_type,
        measurements_json=payload.measurements_json or {},
        issue_notes=payload.issue_notes,
        estimated_charge=payload.estimated_charge,
        advance_paid=payload.advance_paid,
        assigned_staff_id=payload.assigned_staff_id,
        assigned_staff_name=payload.assigned_staff_name,
        status="RECEIVED",
        created_by=current_user.username,
        updated_by=current_user.username,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _serialize_service_order(row)


@router.patch("/service-orders/{order_id}/status")
async def update_service_order_status(
    order_id: str,
    payload: ServiceOrderStatusUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FLOOR_WRITE_ROLES)),
):
    next_status = payload.status.strip().upper()
    if next_status not in VALID_SERVICE_STATUSES:
        raise HTTPException(
            status_code=422,
            detail=f"SMRITI-SRV-422: Invalid status. Allowed: {sorted(VALID_SERVICE_STATUSES)}",
        )
    row = (
        await db.execute(
            select(ServiceOrder).where(
                ServiceOrder.company_id == tenant.company_id,
                ServiceOrder.id == order_id,
                ServiceOrder.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="SMRITI-SRV-404: Service Order not found.")

    row.status = next_status
    if payload.estimated_charge is not None:
        row.estimated_charge = payload.estimated_charge
    if payload.issue_notes is not None:
        row.issue_notes = payload.issue_notes
    now = datetime.now(UTC)
    if next_status == "READY" and row.ready_at is None:
        row.ready_at = now
    if next_status == "DELIVERED" and row.delivered_at is None:
        row.delivered_at = now
    row.updated_by = current_user.username
    await db.commit()
    return _serialize_service_order(row)


# ═════════════════════════════════════════════════════════════════════════════
# 4. ITEM TRACKER (Single Barcode / SKU Full Lifecycle Audit Timeline)
# ═════════════════════════════════════════════════════════════════════════════


@router.get("/item-tracker")
async def track_item_lifecycle(
    q: str = Query(..., min_length=1, max_length=100, description="Barcode, SKU, style code, or product ID"),
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    term = q.strip()
    pat = f"%{term}%"
    prod = (
        await db.execute(
            select(Product)
            .where(
                Product.company_id == tenant.company_id,
                Product.is_deleted.is_(False),
                or_(
                    Product.id == term,
                    func.upper(Product.code) == term.upper(),
                    func.upper(Product.barcode) == term.upper(),
                    func.upper(Product.sku) == term.upper(),
                    Product.name.ilike(pat),
                ),
            )
            .limit(1)
        )
    ).scalar_one_or_none()

    if not prod:
        raise HTTPException(status_code=404, detail="SMRITI-TRK-404: No catalog item matched that barcode or SKU.")

    # Warehouse stock breakdown
    wh_rows = (
        await db.execute(
            select(ProductBatchStock, Warehouse)
            .join(Warehouse, Warehouse.id == ProductBatchStock.warehouse_id)
            .where(
                ProductBatchStock.company_id == tenant.company_id,
                ProductBatchStock.product_id == prod.id,
                ProductBatchStock.is_deleted.is_(False),
            )
        )
    ).all()

    movements = (
        await db.execute(
            select(StockMovement)
            .where(
                StockMovement.company_id == tenant.company_id,
                StockMovement.product_id == prod.id,
                StockMovement.is_deleted.is_(False),
            )
            .order_by(desc(StockMovement.created_at))
            .limit(60)
        )
    ).scalars().all()

    po_lines = (
        await db.execute(
            select(PurchaseOrderItem, PurchaseOrder)
            .join(PurchaseOrder, PurchaseOrder.id == PurchaseOrderItem.order_id)
            .where(
                PurchaseOrder.company_id == tenant.company_id,
                PurchaseOrderItem.product_id == prod.id,
                PurchaseOrder.is_deleted.is_(False),
            )
            .order_by(desc(PurchaseOrder.created_at))
            .limit(20)
        )
    ).all()

    so_lines = (
        await db.execute(
            select(SalesOrderItem, SalesOrder)
            .join(SalesOrder, SalesOrder.id == SalesOrderItem.order_id)
            .where(
                SalesOrder.company_id == tenant.company_id,
                SalesOrderItem.product_id == prod.id,
                SalesOrder.is_deleted.is_(False),
            )
            .order_by(desc(SalesOrder.date))
            .limit(20)
        )
    ).all()

    inv_lines = (
        await db.execute(
            select(SalesInvoiceItem, SalesInvoice)
            .join(SalesInvoice, SalesInvoice.id == SalesInvoiceItem.invoice_id)
            .where(
                SalesInvoice.company_id == tenant.company_id,
                SalesInvoiceItem.product_id == prod.id,
                SalesInvoice.is_deleted.is_(False),
            )
            .order_by(desc(SalesInvoice.date))
            .limit(25)
        )
    ).all()

    return {
        "product": {
            "id": prod.id,
            "code": prod.code,
            "barcode": prod.barcode,
            "sku": prod.sku,
            "name": prod.name,
            "brand": prod.brand,
            "category": prod.category,
            "style_code": prod.style_code,
            "color": prod.color,
            "size": prod.size,
            "hsn_code": prod.hsn_code,
            "mrp": float(prod.mrp or 0),
            "price": float(prod.price or 0),
            "stock": int(prod.stock or 0),
            "gst_percentage": float(prod.gst_percentage or 0),
        },
        "warehouse_stock": [
            {
                "warehouse_id": wh.id,
                "warehouse_code": wh.code,
                "warehouse_name": wh.name,
                "quantity": float(bs.quantity or 0),
                "reserved_quantity": float(bs.reserved_quantity or 0),
                "damaged_quantity": float(bs.damaged_quantity or 0),
            }
            for bs, wh in wh_rows
        ],
        "movements": [
            {
                "id": m.id,
                "date": m.created_at.isoformat() if m.created_at else None,
                "movement_type": m.movement_type,
                "quantity": float(m.quantity or 0),
                "reference_doc_type": m.reference_doc_type,
                "reference_doc_id": m.reference_doc_id,
                "warehouse_id": m.warehouse_id,
                "warehouse": m.warehouse,
            }
            for m in movements
        ],
        "purchase_orders": [
            {
                "id": po.id,
                "order_no": po.order_no,
                "status": po.status,
                "date": po.created_at.date().isoformat() if po.created_at else None,
                "quantity": float(poi.quantity or 0),
            }
            for poi, po in po_lines
        ],
        "sales_orders": [
            {
                "id": so.id,
                "order_no": so.order_no,
                "customer_name": so.customer_name,
                "status": so.status,
                "date": so.date.isoformat() if so.date else None,
                "quantity": float(soi.quantity or 0),
                "billed_quantity": float(soi.billed_quantity or 0),
            }
            for soi, so in so_lines
        ],
        "sales_invoices": [
            {
                "id": inv.id,
                "invoice_no": inv.invoice_no,
                "customer_name": inv.customer_name,
                "status": inv.status,
                "date": inv.date.isoformat() if inv.date else None,
                "quantity": float(ii.quantity or 0),
            }
            for ii, inv in inv_lines
        ],
    }
