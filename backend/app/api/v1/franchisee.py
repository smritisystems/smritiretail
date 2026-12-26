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
Classification: FastAPI v1 Router — Franchisee Remittances to HO, Outstanding & Bank Pay-in Slips
"""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import desc, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import (
    TenantContext,
    get_company_db,
    get_current_user,
    get_tenant_context,
    require_role,
)
from ...models.auth import User, UserRole
from ...models.chain_governance import ChainNodePolicy
from ...models.franchisee import FranchiseePayinSlip, FranchiseeRemittance
from ...models.sales import SalesInvoice
from ...models.tenant import Branch

router = APIRouter()

FRAN_SUBMIT_ROLES = (
    UserRole.SYSADMIN,
    UserRole.ADMIN,
    UserRole.MANAGER,
    UserRole.STORE_MANAGER,
    UserRole.BRANCH_ADMIN,
    UserRole.ACCOUNTANT,
)
FRAN_VERIFY_ROLES = (UserRole.SYSADMIN, UserRole.ADMIN, UserRole.MANAGER, UserRole.ACCOUNTANT)


class RemittanceCreate(BaseModel):
    franchisee_branch_id: str
    remittance_date: date | None = None
    payment_mode: str = Field(default="BANK_TRANSFER")
    reference_no: str | None = None
    amount: Decimal = Field(..., gt=Decimal("0"))
    remarks: str | None = None


class RemittanceVerify(BaseModel):
    approve: bool = True
    remarks: str | None = None


class PayinSlipCreate(BaseModel):
    franchisee_branch_id: str
    deposit_date: date | None = None
    bank_account_id: str | None = None
    bank_name: str = Field(..., min_length=2, max_length=160)
    cash_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    cheque_amount: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0"))
    cheque_count: int = Field(default=0, ge=0)
    denomination_json: dict[str, Any] | None = None
    remarks: str | None = None


class PayinSlipStatusUpdate(BaseModel):
    status: str


def _ser_remittance(r: FranchiseeRemittance) -> dict[str, Any]:
    return {
        "id": r.id,
        "remittance_no": r.remittance_no,
        "remittance_date": r.remittance_date.isoformat() if r.remittance_date else None,
        "franchisee_branch_id": r.franchisee_branch_id,
        "franchisee_name": r.franchisee_name,
        "payment_mode": r.payment_mode,
        "reference_no": r.reference_no,
        "amount": float(r.amount or 0),
        "status": r.status,
        "verified_by": r.verified_by,
        "verified_at": r.verified_at.isoformat() if r.verified_at else None,
        "remarks": r.remarks,
    }


def _ser_payin(s: FranchiseePayinSlip) -> dict[str, Any]:
    return {
        "id": s.id,
        "slip_no": s.slip_no,
        "deposit_date": s.deposit_date.isoformat() if s.deposit_date else None,
        "franchisee_branch_id": s.franchisee_branch_id,
        "franchisee_name": s.franchisee_name,
        "bank_account_id": s.bank_account_id,
        "bank_name": s.bank_name,
        "cash_amount": float(s.cash_amount or 0),
        "cheque_amount": float(s.cheque_amount or 0),
        "total_amount": float(s.total_amount or 0),
        "cheque_count": int(s.cheque_count or 0),
        "denomination_json": s.denomination_json or {},
        "status": s.status,
        "remarks": s.remarks,
    }


@router.get("/outstanding")
async def get_franchisee_outstanding(
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    branches = (
        await db.execute(
            select(Branch).where(Branch.company_id == tenant.company_id, Branch.is_deleted.is_(False))
        )
    ).scalars().all()
    policies = {
        p.node_ref_id: p
        for p in (
            await db.execute(
                select(ChainNodePolicy).where(
                    ChainNodePolicy.company_id == tenant.company_id,
                    ChainNodePolicy.node_kind == "INTERNAL_BRANCH",
                    ChainNodePolicy.is_deleted.is_(False),
                )
            )
        )
        .scalars()
        .all()
    }

    sales_by_branch = dict(
        (
            await db.execute(
                select(SalesInvoice.branch_id, func.coalesce(func.sum(SalesInvoice.grand_total), 0))
                .where(
                    SalesInvoice.company_id == tenant.company_id,
                    SalesInvoice.is_deleted.is_(False),
                    func.upper(SalesInvoice.status).notin_(["DRAFT", "CANCELLED", "VOID"]),
                )
                .group_by(SalesInvoice.branch_id)
            )
        ).all()
    )

    remit_by_branch = dict(
        (
            await db.execute(
                select(
                    FranchiseeRemittance.franchisee_branch_id,
                    func.coalesce(func.sum(FranchiseeRemittance.amount), 0),
                )
                .where(
                    FranchiseeRemittance.company_id == tenant.company_id,
                    FranchiseeRemittance.is_deleted.is_(False),
                    FranchiseeRemittance.status == "VERIFIED",
                )
                .group_by(FranchiseeRemittance.franchisee_branch_id)
            )
        ).all()
    )

    pending_by_branch = dict(
        (
            await db.execute(
                select(
                    FranchiseeRemittance.franchisee_branch_id,
                    func.coalesce(func.sum(FranchiseeRemittance.amount), 0),
                )
                .where(
                    FranchiseeRemittance.company_id == tenant.company_id,
                    FranchiseeRemittance.is_deleted.is_(False),
                    FranchiseeRemittance.status == "SUBMITTED",
                )
                .group_by(FranchiseeRemittance.franchisee_branch_id)
            )
        ).all()
    )

    rows = []
    for br in branches:
        pol = policies.get(br.id)
        node_type = pol.chain_node_type if pol else ("HEAD_OFFICE" if br.is_default else "COCO_RETAIL")
        billed = Decimal(str(sales_by_branch.get(br.id, 0) or 0))
        verified_remitted = Decimal(str(remit_by_branch.get(br.id, 0) or 0))
        pending_remitted = Decimal(str(pending_by_branch.get(br.id, 0) or 0))
        net_due = billed - verified_remitted
        rows.append(
            {
                "branch_id": br.id,
                "branch_code": br.code,
                "branch_name": br.name,
                "chain_node_type": node_type,
                "credit_limit": float(pol.credit_limit) if pol and pol.credit_limit is not None else None,
                "gross_billed": float(billed),
                "verified_remitted": float(verified_remitted),
                "pending_verification": float(pending_remitted),
                "net_outstanding": float(net_due),
            }
        )
    return rows


@router.get("/remittances")
async def list_remittances(
    branch_id: str | None = Query(default=None),
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    stmt = select(FranchiseeRemittance).where(
        FranchiseeRemittance.company_id == tenant.company_id,
        FranchiseeRemittance.is_deleted.is_(False),
    )
    if branch_id:
        stmt = stmt.where(FranchiseeRemittance.franchisee_branch_id == branch_id)
    rows = (await db.execute(stmt.order_by(desc(FranchiseeRemittance.created_at)).limit(150))).scalars().all()
    return [_ser_remittance(r) for r in rows]


@router.post("/remittances", status_code=status.HTTP_201_CREATED)
async def create_remittance(
    payload: RemittanceCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FRAN_SUBMIT_ROLES)),
):
    branch = (
        await db.execute(
            select(Branch).where(
                Branch.company_id == tenant.company_id,
                Branch.id == payload.franchisee_branch_id,
                Branch.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not branch:
        raise HTTPException(status_code=404, detail="SMRITI-FRAN-404: Branch / Franchisee not found.")

    seq = (
        await db.execute(
            select(func.count(FranchiseeRemittance.id)).where(
                FranchiseeRemittance.company_id == tenant.company_id
            )
        )
    ).scalar_one()
    remit_no = f"FHO-{datetime.now(UTC).strftime('%y%m%d')}-{int(seq or 0) + 1:04d}"
    row = FranchiseeRemittance(
        id=f"frem-{uuid.uuid4().hex[:12]}",
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        remittance_no=remit_no,
        remittance_date=payload.remittance_date or datetime.now(UTC).date(),
        franchisee_branch_id=branch.id,
        franchisee_name=branch.name,
        payment_mode=payload.payment_mode.strip().upper(),
        reference_no=payload.reference_no,
        amount=payload.amount,
        status="SUBMITTED",
        remarks=payload.remarks,
        created_by=current_user.username,
        updated_by=current_user.username,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _ser_remittance(row)


@router.post("/remittances/{remittance_id}/verify")
async def verify_remittance(
    remittance_id: str,
    payload: RemittanceVerify,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FRAN_VERIFY_ROLES)),
):
    row = (
        await db.execute(
            select(FranchiseeRemittance).where(
                FranchiseeRemittance.company_id == tenant.company_id,
                FranchiseeRemittance.id == remittance_id,
                FranchiseeRemittance.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="SMRITI-FRAN-404: Remittance not found.")
    if row.status != "SUBMITTED":
        raise HTTPException(status_code=409, detail=f"SMRITI-FRAN-409: Remittance already {row.status}.")
    row.status = "VERIFIED" if payload.approve else "REJECTED"
    row.verified_by = current_user.id
    row.verified_at = datetime.now(UTC)
    if payload.remarks:
        row.remarks = payload.remarks
    row.updated_by = current_user.username
    await db.commit()
    return _ser_remittance(row)


@router.get("/payin-slips")
async def list_payin_slips(
    branch_id: str | None = Query(default=None),
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    stmt = select(FranchiseePayinSlip).where(
        FranchiseePayinSlip.company_id == tenant.company_id,
        FranchiseePayinSlip.is_deleted.is_(False),
    )
    if branch_id:
        stmt = stmt.where(FranchiseePayinSlip.franchisee_branch_id == branch_id)
    rows = (await db.execute(stmt.order_by(desc(FranchiseePayinSlip.created_at)).limit(150))).scalars().all()
    return [_ser_payin(r) for r in rows]


@router.post("/payin-slips", status_code=status.HTTP_201_CREATED)
async def create_payin_slip(
    payload: PayinSlipCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FRAN_SUBMIT_ROLES)),
):
    branch = (
        await db.execute(
            select(Branch).where(
                Branch.company_id == tenant.company_id,
                Branch.id == payload.franchisee_branch_id,
                Branch.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not branch:
        raise HTTPException(status_code=404, detail="SMRITI-FRAN-404: Branch / Franchisee not found.")

    total_amount = (payload.cash_amount + payload.cheque_amount).quantize(Decimal("0.01"))
    if total_amount <= 0:
        raise HTTPException(status_code=422, detail="SMRITI-FRAN-422: Cash + Cheque deposit total must exceed 0.")

    seq = (
        await db.execute(
            select(func.count(FranchiseePayinSlip.id)).where(
                FranchiseePayinSlip.company_id == tenant.company_id
            )
        )
    ).scalar_one()
    slip_no = f"PIS-{datetime.now(UTC).strftime('%y%m%d')}-{int(seq or 0) + 1:04d}"
    row = FranchiseePayinSlip(
        id=f"pis-{uuid.uuid4().hex[:12]}",
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        slip_no=slip_no,
        deposit_date=payload.deposit_date or datetime.now(UTC).date(),
        franchisee_branch_id=branch.id,
        franchisee_name=branch.name,
        bank_account_id=payload.bank_account_id,
        bank_name=payload.bank_name.strip(),
        cash_amount=payload.cash_amount,
        cheque_amount=payload.cheque_amount,
        total_amount=total_amount,
        cheque_count=payload.cheque_count,
        denomination_json=payload.denomination_json or {},
        status="GENERATED",
        remarks=payload.remarks,
        created_by=current_user.username,
        updated_by=current_user.username,
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return _ser_payin(row)


@router.patch("/payin-slips/{slip_id}/status")
async def update_payin_slip_status(
    slip_id: str,
    payload: PayinSlipStatusUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(*FRAN_VERIFY_ROLES)),
):
    next_st = payload.status.strip().upper()
    if next_st not in {"GENERATED", "DEPOSITED", "CLEARED"}:
        raise HTTPException(status_code=422, detail="SMRITI-FRAN-422: Status must be GENERATED, DEPOSITED, or CLEARED.")
    row = (
        await db.execute(
            select(FranchiseePayinSlip).where(
                FranchiseePayinSlip.company_id == tenant.company_id,
                FranchiseePayinSlip.id == slip_id,
                FranchiseePayinSlip.is_deleted.is_(False),
            )
        )
    ).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="SMRITI-FRAN-404: Pay-in slip not found.")
    row.status = next_st
    row.updated_by = current_user.username
    await db.commit()
    return _ser_payin(row)
