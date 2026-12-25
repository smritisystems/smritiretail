"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.4.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal — Payment Mode Master CRUD API (Shoper 9 POSPayModes Parity)
"""

from datetime import datetime, timezone
from decimal import Decimal
import uuid as uuid_pkg
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import TenantContext, get_company_db, get_current_user, get_tenant_context
from ...models.auth import User, UserRole
from ...models.payment_mode import PaymentMode

router = APIRouter(prefix="/payment-modes", tags=["Payment Modes Master"])

_WRITE_ROLES = {UserRole.SYSADMIN, UserRole.MANAGER}
_VALID_PARENTS = {
    "CASH",
    "CARD",
    "UPI",
    "CHEQUE",
    "BANK_TRANSFER",
    "CREDIT_NOTE",
    "GIFT_VOUCHER",
    "LOYALTY",
    "ADVANCE_RECEIPT",
    "ON_ACCOUNT",
    "WALLET",
}


def _require_write(user: User) -> None:
    if not user or user.role not in _WRITE_ROLES:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Managing payment modes requires Manager or Administrator permissions.",
        )


def _to_dict(m: PaymentMode) -> Dict[str, Any]:
    return {
        "id": m.id,
        "code": m.code,
        "name": m.name,
        "parent_tender_type": m.parent_tender_type,
        "shoper_pay_mode_type": m.shoper_pay_mode_type,
        "sub_code": m.sub_code,
        "is_enabled": bool(m.is_enabled),
        "is_default": bool(m.is_default),
        "allow_in_pos": bool(m.allow_in_pos),
        "allow_in_b2b": bool(m.allow_in_b2b),
        "allow_in_refund": bool(m.allow_in_refund),
        "count_as_cash_sale": bool(m.count_as_cash_sale),
        "serial_no_applicable": bool(m.serial_no_applicable),
        "percentage_of_bill_cap": float(m.percentage_of_bill_cap) if m.percentage_of_bill_cap is not None else None,
        "min_amount": float(m.min_amount) if m.min_amount is not None else None,
        "max_amount": float(m.max_amount) if m.max_amount is not None else None,
        "mdr_pct": float(m.mdr_pct or 0),
        "acquirer_name": m.acquirer_name,
        "settlement_account_id": m.settlement_account_id,
        "requires_submission": bool(m.requires_submission),
        "requires_realisation": bool(m.requires_realisation),
        "mask_digits": int(m.mask_digits or 0),
        "capture_fields_json": list(m.capture_fields_json or []),
        "sort_order": int(m.sort_order or 0),
        "notes": m.notes,
    }


class CaptureFieldRule(BaseModel):
    key: str = Field(..., min_length=1, max_length=40)
    label: str = Field(..., min_length=1, max_length=80)
    field_type: str = Field("text", max_length=20)
    required: bool = False


class PaymentModeCreateRequest(BaseModel):
    code: str = Field(..., min_length=2, max_length=40)
    name: str = Field(..., min_length=2, max_length=100)
    parent_tender_type: str = Field("CARD", max_length=30)
    shoper_pay_mode_type: Optional[int] = Field(None, ge=1, le=10)
    sub_code: Optional[str] = Field(None, max_length=30)
    is_enabled: bool = True
    is_default: bool = False
    allow_in_pos: bool = True
    allow_in_b2b: bool = True
    allow_in_refund: bool = True
    count_as_cash_sale: bool = False
    serial_no_applicable: bool = False
    percentage_of_bill_cap: Optional[Decimal] = Field(None, ge=0, le=100)
    min_amount: Optional[Decimal] = Field(None, ge=0)
    max_amount: Optional[Decimal] = Field(None, ge=0)
    mdr_pct: Decimal = Field(Decimal("0.0000"), ge=0, le=50)
    acquirer_name: Optional[str] = Field(None, max_length=120)
    settlement_account_id: Optional[str] = Field(None, max_length=50)
    requires_submission: bool = False
    requires_realisation: bool = False
    mask_digits: int = Field(0, ge=0, le=16)
    capture_fields_json: List[CaptureFieldRule] = Field(default_factory=list)
    sort_order: int = Field(100, ge=0, le=9999)
    notes: Optional[str] = None


class PaymentModeUpdateRequest(BaseModel):
    name: Optional[str] = Field(None, min_length=2, max_length=100)
    parent_tender_type: Optional[str] = Field(None, max_length=30)
    shoper_pay_mode_type: Optional[int] = Field(None, ge=1, le=10)
    sub_code: Optional[str] = Field(None, max_length=30)
    is_enabled: Optional[bool] = None
    is_default: Optional[bool] = None
    allow_in_pos: Optional[bool] = None
    allow_in_b2b: Optional[bool] = None
    allow_in_refund: Optional[bool] = None
    count_as_cash_sale: Optional[bool] = None
    serial_no_applicable: Optional[bool] = None
    percentage_of_bill_cap: Optional[Decimal] = Field(None, ge=0, le=100)
    min_amount: Optional[Decimal] = Field(None, ge=0)
    max_amount: Optional[Decimal] = Field(None, ge=0)
    mdr_pct: Optional[Decimal] = Field(None, ge=0, le=50)
    acquirer_name: Optional[str] = Field(None, max_length=120)
    settlement_account_id: Optional[str] = Field(None, max_length=50)
    requires_submission: Optional[bool] = None
    requires_realisation: Optional[bool] = None
    mask_digits: Optional[int] = Field(None, ge=0, le=16)
    capture_fields_json: Optional[List[CaptureFieldRule]] = None
    sort_order: Optional[int] = Field(None, ge=0, le=9999)
    notes: Optional[str] = None


@router.get("")
async def list_payment_modes(
    active_only: bool = Query(False),
    channel: Optional[str] = Query(None, description="pos | b2b | refund"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    stmt = (
        select(PaymentMode)
        .where(
            PaymentMode.company_id == tenant_ctx.company_id,
            PaymentMode.is_deleted.is_(False),
        )
        .order_by(PaymentMode.sort_order.asc(), PaymentMode.name.asc())
    )
    if active_only:
        stmt = stmt.where(PaymentMode.is_enabled.is_(True))
    if channel:
        c = channel.strip().lower()
        if c == "pos":
            stmt = stmt.where(PaymentMode.allow_in_pos.is_(True))
        elif c == "b2b":
            stmt = stmt.where(PaymentMode.allow_in_b2b.is_(True))
        elif c == "refund":
            stmt = stmt.where(PaymentMode.allow_in_refund.is_(True))

    rows = (await db.execute(stmt)).scalars().all()
    return [_to_dict(r) for r in rows]


@router.post("", status_code=201)
async def create_payment_mode(
    req: PaymentModeCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_write(current_user)
    clean_code = req.code.strip().upper().replace(" ", "_")
    parent = req.parent_tender_type.strip().upper()
    if parent not in _VALID_PARENTS:
        raise HTTPException(status_code=400, detail="Unsupported parent tender type.")

    dup = (
        await db.execute(
            select(PaymentMode).where(
                PaymentMode.company_id == tenant_ctx.company_id,
                PaymentMode.code == clean_code,
                PaymentMode.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if dup:
        raise HTTPException(status_code=409, detail=f"Payment mode code '{clean_code}' already exists.")

    if req.is_default:
        await db.execute(
            update(PaymentMode)
            .where(PaymentMode.company_id == tenant_ctx.company_id, PaymentMode.is_deleted.is_(False))
            .values(is_default=False)
        )

    mode = PaymentMode(
        id=f"PM-{tenant_ctx.company_id}-{clean_code}"[:50],
        uuid=str(uuid_pkg.uuid4()),
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id,
        created_by=current_user.id,
        code=clean_code,
        name=req.name.strip(),
        parent_tender_type=parent,
        shoper_pay_mode_type=req.shoper_pay_mode_type,
        sub_code=req.sub_code.strip().upper() if req.sub_code else None,
        is_enabled=req.is_enabled,
        is_default=req.is_default,
        allow_in_pos=req.allow_in_pos,
        allow_in_b2b=req.allow_in_b2b,
        allow_in_refund=req.allow_in_refund,
        count_as_cash_sale=req.count_as_cash_sale,
        serial_no_applicable=req.serial_no_applicable,
        percentage_of_bill_cap=req.percentage_of_bill_cap,
        min_amount=req.min_amount,
        max_amount=req.max_amount,
        mdr_pct=req.mdr_pct,
        acquirer_name=req.acquirer_name.strip() if req.acquirer_name else None,
        settlement_account_id=req.settlement_account_id,
        requires_submission=req.requires_submission,
        requires_realisation=req.requires_realisation,
        mask_digits=req.mask_digits,
        capture_fields_json=[f.model_dump() for f in req.capture_fields_json],
        sort_order=req.sort_order,
        notes=req.notes,
    )
    db.add(mode)
    await db.commit()
    await db.refresh(mode)
    return _to_dict(mode)


@router.put("/{mode_id}")
async def update_payment_mode(
    mode_id: str,
    req: PaymentModeUpdateRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_write(current_user)
    mode = (
        await db.execute(
            select(PaymentMode).where(
                PaymentMode.id == mode_id,
                PaymentMode.company_id == tenant_ctx.company_id,
                PaymentMode.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not mode:
        raise HTTPException(status_code=404, detail="Payment mode not found.")

    data = req.model_dump(exclude_unset=True)
    if "parent_tender_type" in data and data["parent_tender_type"]:
        parent = str(data["parent_tender_type"]).strip().upper()
        if parent not in _VALID_PARENTS:
            raise HTTPException(status_code=400, detail="Unsupported parent tender type.")
        data["parent_tender_type"] = parent

    if data.get("is_default"):
        await db.execute(
            update(PaymentMode)
            .where(PaymentMode.company_id == tenant_ctx.company_id, PaymentMode.is_deleted.is_(False))
            .values(is_default=False)
        )

    for k, v in data.items():
        if k == "capture_fields_json" and v is not None:
            setattr(mode, k, [f.model_dump() if hasattr(f, "model_dump") else f for f in v])
        else:
            setattr(mode, k, v)
    mode.updated_by = current_user.id
    mode.modified_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(mode)
    return _to_dict(mode)


@router.post("/{mode_id}/toggle")
async def toggle_payment_mode(
    mode_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_write(current_user)
    mode = (
        await db.execute(
            select(PaymentMode).where(
                PaymentMode.id == mode_id,
                PaymentMode.company_id == tenant_ctx.company_id,
                PaymentMode.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not mode:
        raise HTTPException(status_code=404, detail="Payment mode not found.")
    if mode.code == "CASH" and mode.is_enabled:
        raise HTTPException(status_code=400, detail="Primary Cash payment mode cannot be disabled.")

    mode.is_enabled = not bool(mode.is_enabled)
    mode.updated_by = current_user.id
    mode.modified_at = datetime.now(timezone.utc)
    await db.commit()
    return _to_dict(mode)


@router.delete("/{mode_id}")
async def delete_payment_mode(
    mode_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    _require_write(current_user)
    mode = (
        await db.execute(
            select(PaymentMode).where(
                PaymentMode.id == mode_id,
                PaymentMode.company_id == tenant_ctx.company_id,
                PaymentMode.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not mode:
        raise HTTPException(status_code=404, detail="Payment mode not found.")
    if mode.code == "CASH":
        raise HTTPException(status_code=400, detail="Primary Cash payment mode cannot be deleted.")

    mode.is_deleted = True
    mode.is_enabled = False
    mode.deleted_at = datetime.now(timezone.utc)
    mode.deleted_by = current_user.id
    await db.commit()
    return {"success": True}
