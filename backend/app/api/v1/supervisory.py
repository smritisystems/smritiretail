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
Classification: FastAPI v1 Router — Supervisory Admin Utilities
"""

from __future__ import annotations

from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import (
    TenantContext,
    get_company_db,
    get_tenant_context,
    require_role,
)
from ...models.auth import User, UserRole
from ...models.inventory import Product
from ...models.pos import Shift, StoreBusinessDay
from ...models.retail_floor import SalesAdviceSlip
from ...models.sales import SalesInvoice, SalesOrderReservation

router = APIRouter()

SUPERVISORY_ROLES = (UserRole.SYSADMIN, UserRole.ADMIN, UserRole.MANAGER)


class ReopenDayRequest(BaseModel):
    business_date: date
    branch_id: str | None = None
    reason: str = Field(..., min_length=5, max_length=500)


class ReclassifyItemsRequest(BaseModel):
    source_category: str | None = None
    search: str | None = None
    target_category: str | None = None
    target_brand: str | None = None
    target_hsn_code: str | None = None
    dry_run: bool = True


class RecomputeTaxRequest(BaseModel):
    category: str | None = None
    rule_mode: str = Field(default="FOOTWEAR_MRP_SLAB")  # FOOTWEAR_MRP_SLAB | UNIFORM_SLAB
    target_gst_rate: Decimal | None = Field(default=None, ge=Decimal("0"), le=Decimal("100"))
    threshold_amount: Decimal = Field(default=Decimal("2500.00"), gt=Decimal("0"))
    dry_run: bool = True


@router.get("/store-days")
async def list_closed_store_days(
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*SUPERVISORY_ROLES)),
):
    rows = (
        await db.execute(
            select(StoreBusinessDay)
            .where(StoreBusinessDay.company_id == tenant.company_id, StoreBusinessDay.is_deleted.is_(False))
            .order_by(StoreBusinessDay.business_date.desc())
            .limit(30)
        )
    ).scalars().all()
    return [
        {
            "id": r.id,
            "branch_id": r.branch_id,
            "business_date": r.business_date.isoformat() if r.business_date else None,
            "status": r.status,
            "opened_at": r.opened_at.isoformat() if r.opened_at else None,
            "closed_at": r.closed_at.isoformat() if r.closed_at else None,
            "locked_at": r.locked_at.isoformat() if r.locked_at else None,
            "sign_off_notes": r.sign_off_notes,
        }
        for r in rows
    ]


@router.post("/reopen-day")
async def supervisory_reopen_day(
    payload: ReopenDayRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.SYSADMIN)),
):
    """Re-opens a CLOSED (not yet LOCKED) StoreBusinessDay with audit trail; rejects LOCKED days."""
    branch_id = payload.branch_id or tenant.branch_id
    stmt = select(StoreBusinessDay).where(
        StoreBusinessDay.company_id == tenant.company_id,
        StoreBusinessDay.business_date == payload.business_date,
        StoreBusinessDay.is_deleted.is_(False),
    )
    if branch_id:
        stmt = stmt.where(StoreBusinessDay.branch_id == branch_id)
    day = (await db.execute(stmt)).scalar_one_or_none()
    if not day:
        raise HTTPException(status_code=404, detail="SMRITI-SUP-404: No Store Business Day record found for that date.")
    if str(day.status).upper() == "LOCKED":
        raise HTTPException(
            status_code=409,
            detail="SMRITI-SUP-409: Locked store business days cannot be reopened after final audit lock.",
        )
    if str(day.status).upper() == "OPEN":
        return {"id": day.id, "status": day.status, "message": "Business day is already OPEN."}

    open_conflict = (
        await db.execute(
            select(StoreBusinessDay.id).where(
                StoreBusinessDay.company_id == tenant.company_id,
                StoreBusinessDay.branch_id == day.branch_id,
                StoreBusinessDay.status == "OPEN",
                StoreBusinessDay.id != day.id,
                StoreBusinessDay.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if open_conflict:
        raise HTTPException(
            status_code=409,
            detail=(
                "SMRITI-SUP-409: Close the currently active OPEN store day "
                "for this branch before reopening an earlier date."
            ),
        )

    day.status = "OPEN"
    day.closed_at = None
    day.closed_by = None
    note_prefix = f"[REOPENED by {current_user.username} at {datetime.now(UTC).isoformat()}: {payload.reason.strip()}]"
    day.sign_off_notes = f"{note_prefix}\n{day.sign_off_notes}" if day.sign_off_notes else note_prefix
    day.updated_by = current_user.username
    await db.commit()
    return {"id": day.id, "business_date": day.business_date.isoformat(), "status": day.status}


@router.post("/reclassify-items")
async def bulk_reclassify_items(
    payload: ReclassifyItemsRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*SUPERVISORY_ROLES)),
):
    if not any([payload.target_category, payload.target_brand, payload.target_hsn_code]):
        raise HTTPException(
            status_code=422,
            detail="SMRITI-SUP-422: Specify at least one target field (category, brand, or hsn_code).",
        )

    stmt = select(Product).where(Product.company_id == tenant.company_id, Product.is_deleted.is_(False))
    if payload.source_category:
        stmt = stmt.where(func.lower(Product.category) == payload.source_category.strip().lower())
    if payload.search and payload.search.strip():
        pat = f"%{payload.search.strip()}%"
        stmt = stmt.where(or_(Product.code.ilike(pat), Product.name.ilike(pat), Product.style_code.ilike(pat)))
    rows = (await db.execute(stmt.limit(500))).scalars().all()

    if not payload.dry_run:
        for p in rows:
            if payload.target_category:
                p.category = payload.target_category.strip()
            if payload.target_brand:
                p.brand = payload.target_brand.strip()
            if payload.target_hsn_code:
                p.hsn_code = payload.target_hsn_code.strip()
            p.updated_by = current_user.username
        await db.commit()

    return {
        "dry_run": payload.dry_run,
        "matched_count": len(rows),
        "sample": [
            {
                "id": p.id,
                "code": p.code,
                "name": p.name,
                "category": p.category,
                "brand": p.brand,
                "hsn_code": p.hsn_code,
            }
            for p in rows[:25]
        ],
    }


@router.post("/recompute-tax")
async def bulk_recompute_tax(
    payload: RecomputeTaxRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.SYSADMIN)),
):
    mode = payload.rule_mode.strip().upper()
    if mode not in {"FOOTWEAR_MRP_SLAB", "UNIFORM_SLAB"}:
        raise HTTPException(status_code=422, detail="SMRITI-SUP-422: Invalid rule_mode.")
    if mode == "UNIFORM_SLAB" and payload.target_gst_rate is None:
        raise HTTPException(status_code=422, detail="SMRITI-SUP-422: target_gst_rate required for UNIFORM_SLAB mode.")

    stmt = select(Product).where(Product.company_id == tenant.company_id, Product.is_deleted.is_(False))
    if payload.category:
        stmt = stmt.where(func.lower(Product.category) == payload.category.strip().lower())
    rows = (await db.execute(stmt.limit(1000))).scalars().all()

    changes: list[dict[str, Any]] = []
    for p in rows:
        old_rate = Decimal(str(p.gst_percentage or 0))
        if mode == "FOOTWEAR_MRP_SLAB":
            basis = Decimal(str(p.price or p.mrp or 0))
            new_rate = Decimal("5.00") if basis <= payload.threshold_amount else Decimal("18.00")
        else:
            new_rate = payload.target_gst_rate or Decimal("18.00")
        if old_rate != new_rate:
            changes.append(
                {
                    "id": p.id,
                    "code": p.code,
                    "name": p.name,
                    "old_gst": float(old_rate),
                    "new_gst": float(new_rate),
                }
            )
            if not payload.dry_run:
                p.gst_percentage = new_rate
                p.updated_by = current_user.username

    if not payload.dry_run and changes:
        await db.commit()

    return {
        "dry_run": payload.dry_run,
        "scanned_count": len(rows),
        "changed_count": len(changes),
        "changes": changes[:40],
    }


@router.get("/cost-variances")
async def audit_cost_variances(
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*SUPERVISORY_ROLES)),
):
    rows = (
        await db.execute(
            select(Product)
            .where(Product.company_id == tenant.company_id, Product.is_deleted.is_(False))
            .limit(1000)
        )
    ).scalars().all()
    anomalies = []
    for p in rows:
        cost = float(p.cost_price or 0)
        selling = float(p.price or p.mrp or 0)
        issue = None
        if cost <= 0:
            issue = "MISSING_COST"
        elif selling > 0 and cost > selling:
            issue = "COST_ABOVE_SELLING"
        if issue:
            anomalies.append(
                {
                    "product_id": p.id,
                    "code": p.code,
                    "name": p.name,
                    "cost_price": cost,
                    "selling_price": selling,
                    "issue": issue,
                }
            )
    return {"total_scanned": len(rows), "anomaly_count": len(anomalies), "items": anomalies[:50]}


@router.get("/period-readiness")
async def get_period_close_readiness(
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*SUPERVISORY_ROLES)),
):
    open_shifts = (
        await db.execute(
            select(func.count(Shift.id)).where(
                Shift.company_id == tenant.company_id,
                Shift.status == "OPEN",
                Shift.is_deleted.is_(False),
            )
        )
    ).scalar_one()
    open_days = (
        await db.execute(
            select(func.count(StoreBusinessDay.id)).where(
                StoreBusinessDay.company_id == tenant.company_id,
                StoreBusinessDay.status == "OPEN",
                StoreBusinessDay.is_deleted.is_(False),
            )
        )
    ).scalar_one()
    open_advice = (
        await db.execute(
            select(func.count(SalesAdviceSlip.id)).where(
                SalesAdviceSlip.company_id == tenant.company_id,
                SalesAdviceSlip.status == "OPEN",
                SalesAdviceSlip.is_deleted.is_(False),
            )
        )
    ).scalar_one()
    active_res = (
        await db.execute(
            select(func.count(SalesOrderReservation.id)).where(
                SalesOrderReservation.company_id == tenant.company_id,
                SalesOrderReservation.status.in_(["ACTIVE", "PARTIAL"]),
                SalesOrderReservation.is_deleted.is_(False),
            )
        )
    ).scalar_one()
    draft_inv = (
        await db.execute(
            select(func.count(SalesInvoice.id)).where(
                SalesInvoice.company_id == tenant.company_id,
                func.upper(SalesInvoice.status) == "DRAFT",
                SalesInvoice.is_deleted.is_(False),
            )
        )
    ).scalar_one()
    return {
        "open_shifts": int(open_shifts or 0),
        "open_business_days": int(open_days or 0),
        "open_advice_slips": int(open_advice or 0),
        "active_so_reservations": int(active_res or 0),
        "draft_invoices": int(draft_inv or 0),
        "ready_for_period_close": (int(open_shifts or 0) == 0 and int(open_days or 0) == 0),
    }
