"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Phase 3 Track 3B — Credit Sale Settlement & Clear Credit Note API
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from ...api.deps import TenantContext, get_company_db, get_tenant_context, require_role
from ...models.auth import User, UserRole
from ...models.crm import Customer, CustomerCreditLedgerEntry
from ...models.payment_ledger import PaymentAllocation, PaymentTransaction
from ...models.sales import CreditNote, SalesInvoice, SalesReturn
from ...services.compliance_audit import ComplianceAuditService
from ...services.identity.engine import IdentityEngine

router = APIRouter()


class CreditCustomerSummary(BaseModel):
    customer_id: str
    code: Optional[str] = None
    name: str
    mobile: Optional[str] = None
    outstanding: float
    credit_limit: float


class OpenCreditInvoiceItem(BaseModel):
    invoice_id: str
    invoice_no: str
    date: str
    grand_total: float
    paid_amount: float
    balance_amount: float
    payment_mode: Optional[str] = None
    status: str


class OpenCreditNoteItem(BaseModel):
    id: str
    credit_note_no: str
    sales_return_id: str
    issued_amount: float
    redeemed_amount: float
    remaining_balance: float
    status: str
    reuse_allowed: bool


class CreditLedgerHistoryItem(BaseModel):
    id: str
    entry_date: str
    entry_type: str
    amount: float
    balance_after: float
    reference_type: str
    reference_id: str
    notes: Optional[str] = None


class CustomerCreditWorkspaceResponse(BaseModel):
    customer: CreditCustomerSummary
    open_invoices: List[OpenCreditInvoiceItem]
    open_credit_notes: List[OpenCreditNoteItem]
    recent_ledger: List[CreditLedgerHistoryItem]


class CreditNoteInvoiceAllocationInput(BaseModel):
    invoice_id: str = Field(..., min_length=1, max_length=50)
    amount: Decimal = Field(..., gt=0)


class ClearCreditNoteAgainstInvoicesRequest(BaseModel):
    customer_id: str = Field(..., min_length=1, max_length=50)
    credit_note_no: str = Field(..., min_length=1, max_length=100)
    allocations: List[CreditNoteInvoiceAllocationInput] = Field(..., min_length=1)
    notes: Optional[str] = Field(None, max_length=500)


class ClearCreditNoteResultResponse(BaseModel):
    credit_note_no: str
    credit_note_status: str
    remaining_credit_note_balance: float
    total_applied: float
    customer_outstanding_after: float
    updated_invoices: List[OpenCreditInvoiceItem]


class OpeningBalanceRequest(BaseModel):
    customer_id: str = Field(..., min_length=1, max_length=50)
    amount: Decimal = Field(..., gt=0)
    reference_no: str = Field(..., min_length=2, max_length=80)
    entry_type: str = Field("DEBIT", pattern="^(DEBIT|CREDIT)$")
    due_date: Optional[date] = None
    notes: Optional[str] = Field(None, max_length=500)


class OpeningBalanceResponse(BaseModel):
    ledger_id: str
    customer_id: str
    entry_type: str
    amount: float
    balance_after: float
    reference_id: str
    replayed: bool = False


def _round2(val: Decimal) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


@router.get(
    "/customers",
    response_model=List[CreditCustomerSummary],
    summary="Search Customers for Credit Settlement or Opening Balance",
)
async def list_credit_customers(
    q: Optional[str] = Query(None, max_length=100),
    with_dues_only: bool = Query(False),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    _user: User = Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.ACCOUNTANT, UserRole.SYSADMIN)),
):
    stmt = (
        select(Customer)
        .where(
            Customer.company_id == tenant.company_id,
            Customer.is_deleted.is_(False),
        )
        .order_by(Customer.outstanding.desc(), Customer.name.asc())
        .limit(limit)
    )
    if with_dues_only:
        stmt = stmt.where(Customer.outstanding > 0)
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Customer.name.ilike(term),
                Customer.code.ilike(term),
                Customer.mobile.ilike(term),
            )
        )
    customers = (await db.execute(stmt)).scalars().all()
    return [
        CreditCustomerSummary(
            customer_id=c.id,
            code=c.code,
            name=c.name,
            mobile=c.mobile,
            outstanding=float(c.outstanding or 0),
            credit_limit=float(getattr(c, "credit_limit", 0) or 0),
        )
        for c in customers
    ]


@router.get(
    "/customers/{customer_id}/workspace",
    response_model=CustomerCreditWorkspaceResponse,
    summary="Load Customer Open Credit Invoices, Open Credit Notes & Ledger History",
)
async def get_customer_credit_workspace(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    _user: User = Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.ACCOUNTANT, UserRole.SYSADMIN)),
):
    cust = (
        await db.execute(
            select(Customer).where(
                Customer.id == customer_id,
                Customer.company_id == tenant.company_id,
                Customer.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not cust:
        raise HTTPException(status_code=404, detail=f"Customer '{customer_id}' not found.")

    inv_rows = (
        await db.execute(
            select(SalesInvoice)
            .where(
                SalesInvoice.company_id == tenant.company_id,
                SalesInvoice.customer_id == customer_id,
                SalesInvoice.is_deleted.is_(False),
                SalesInvoice.status != "Cancelled",
                SalesInvoice.balance_amount > 0,
            )
            .order_by(SalesInvoice.date.asc(), SalesInvoice.created_at.asc())
        )
    ).scalars().all()

    cn_rows = (
        await db.execute(
            select(CreditNote)
            .where(
                CreditNote.company_id == tenant.company_id,
                CreditNote.customer_id == customer_id,
                CreditNote.is_deleted.is_(False),
                CreditNote.status.in_(("OPEN", "PARTIALLY_USED")),
                CreditNote.remaining_balance > 0,
            )
            .order_by(CreditNote.created_at.asc())
        )
    ).scalars().all()

    ledger_rows = (
        await db.execute(
            select(CustomerCreditLedgerEntry)
            .where(
                CustomerCreditLedgerEntry.company_id == tenant.company_id,
                CustomerCreditLedgerEntry.customer_id == customer_id,
                CustomerCreditLedgerEntry.is_deleted.is_(False),
            )
            .order_by(CustomerCreditLedgerEntry.entry_date.desc())
            .limit(25)
        )
    ).scalars().all()

    return CustomerCreditWorkspaceResponse(
        customer=CreditCustomerSummary(
            customer_id=cust.id,
            code=cust.code,
            name=cust.name,
            mobile=cust.mobile,
            outstanding=float(cust.outstanding or 0),
            credit_limit=float(getattr(cust, "credit_limit", 0) or 0),
        ),
        open_invoices=[
            OpenCreditInvoiceItem(
                invoice_id=inv.id,
                invoice_no=inv.invoice_no,
                date=str(inv.date),
                grand_total=float(inv.grand_total or 0),
                paid_amount=float(inv.paid_amount or 0),
                balance_amount=float(inv.balance_amount or 0),
                payment_mode=inv.payment_mode,
                status=inv.status or "Submitted",
            )
            for inv in inv_rows
        ],
        open_credit_notes=[
            OpenCreditNoteItem(
                id=cn.id,
                credit_note_no=cn.credit_note_no,
                sales_return_id=cn.sales_return_id,
                issued_amount=float(cn.issued_amount or 0),
                redeemed_amount=float(cn.redeemed_amount or 0),
                remaining_balance=float(cn.remaining_balance or 0),
                status=cn.status,
                reuse_allowed=bool(cn.reuse_allowed),
            )
            for cn in cn_rows
        ],
        recent_ledger=[
            CreditLedgerHistoryItem(
                id=le.id,
                entry_date=le.entry_date.isoformat() if le.entry_date else "",
                entry_type=le.entry_type,
                amount=float(le.amount or 0),
                balance_after=float(le.balance_after or 0),
                reference_type=le.reference_type,
                reference_id=le.reference_id,
                notes=le.notes,
            )
            for le in ledger_rows
        ],
    )


@router.post(
    "/clear-credit-note",
    response_model=ClearCreditNoteResultResponse,
    summary="Clear Open Credit Note Balance Against Outstanding Credit Invoices",
)
async def clear_credit_note_against_invoices(
    req: ClearCreditNoteAgainstInvoicesRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.ACCOUNTANT, UserRole.SYSADMIN)),
):
    """Atomically knocks off a customer's Credit Note balance against one or more credit invoices."""
    cust = (
        await db.execute(
            select(Customer)
            .where(
                Customer.id == req.customer_id,
                Customer.company_id == tenant.company_id,
                Customer.is_deleted.is_(False),
            )
            .with_for_update()
        )
    ).scalars().first()
    if not cust:
        raise HTTPException(status_code=404, detail=f"Customer '{req.customer_id}' not found.")

    cn = (
        await db.execute(
            select(CreditNote)
            .where(
                CreditNote.company_id == tenant.company_id,
                CreditNote.credit_note_no == req.credit_note_no.strip(),
                CreditNote.is_deleted.is_(False),
            )
            .with_for_update()
        )
    ).scalars().first()
    if not cn:
        raise HTTPException(status_code=404, detail=f"Credit Note '{req.credit_note_no}' not found.")
    if cn.customer_id and cn.customer_id != cust.id:
        raise HTTPException(
            status_code=422,
            detail="Credit Note belongs to a different customer account.",
        )
    if cn.status in ("VOID", "EXPIRED", "REDEEMED") or Decimal(str(cn.remaining_balance or 0)) <= Decimal("0.00"):
        raise HTTPException(
            status_code=422,
            detail=f"Credit Note '{cn.credit_note_no}' has status '{cn.status}' with zero redeemable balance.",
        )

    alloc_map: dict[str, Decimal] = {}
    for al in req.allocations:
        inv_id = al.invoice_id.strip()
        alloc_map[inv_id] = alloc_map.get(inv_id, Decimal("0.00")) + _round2(al.amount)

    total_apply = sum(alloc_map.values(), Decimal("0.00"))
    cn_rem = _round2(Decimal(str(cn.remaining_balance)))
    if total_apply <= Decimal("0.00"):
        raise HTTPException(status_code=422, detail="Total clearance amount must be positive.")
    if total_apply > cn_rem:
        raise HTTPException(
            status_code=422,
            detail=f"Total clearance ₹{total_apply} exceeds available Credit Note balance ₹{cn_rem}.",
        )

    invs = (
        await db.execute(
            select(SalesInvoice)
            .where(
                SalesInvoice.company_id == tenant.company_id,
                SalesInvoice.customer_id == cust.id,
                SalesInvoice.id.in_(list(alloc_map.keys())),
                SalesInvoice.is_deleted.is_(False),
            )
            .with_for_update()
        )
    ).scalars().all()
    if len(invs) != len(alloc_map):
        raise HTTPException(status_code=404, detail="One or more target credit invoices were not found for this customer.")

    inv_by_id = {inv.id: inv for inv in invs}
    for inv_id, apply_amt in alloc_map.items():
        inv = inv_by_id[inv_id]
        if str(inv.status or "").upper() == "CANCELLED":
            raise HTTPException(status_code=422, detail=f"Cancelled invoice '{inv.invoice_no}' cannot be settled.")
        inv_bal = _round2(Decimal(str(inv.balance_amount or 0)))
        if apply_amt > inv_bal:
            raise HTTPException(
                status_code=422,
                detail=f"Clearance ₹{apply_amt} exceeds remaining balance ₹{inv_bal} on invoice '{inv.invoice_no}'.",
            )

    now = datetime.now(timezone.utc)
    clear_batch_tag = uuid.uuid4().hex[:6].upper()
    updated_invs: list[OpenCreditInvoiceItem] = []

    for inv_id, apply_amt in alloc_map.items():
        inv = inv_by_id[inv_id]
        inv.paid_amount = _round2(Decimal(str(inv.paid_amount or 0)) + apply_amt)
        inv.balance_amount = max(Decimal("0.00"), _round2(Decimal(str(inv.balance_amount or 0)) - apply_amt))
        inv.modified_at = now
        inv.updated_by = current_user.id

        pay_id = IdentityEngine.generate_technical_id()
        pay_no = f"CNCLR-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
        db.add(
            PaymentTransaction(
                id=pay_id,
                company_id=tenant.company_id,
                branch_id=tenant.branch_id,
                transaction_no=pay_no,
                reference_doc_type="SALES_INVOICE",
                reference_doc_id=inv.id,
                party_id=cust.id,
                tender_type="CREDIT_NOTE",
                amount=apply_amt,
                currency="INR",
                idempotency_key=f"CN-CLR-{cn.id}-{inv.id}-{clear_batch_tag}",
                status="SUCCESS",
                gateway_reference=f"CN:{cn.credit_note_no}",
                captured_at=now,
                is_active=True,
                is_deleted=False,
                created_by=current_user.id,
            )
        )
        db.add(
            PaymentAllocation(
                id=f"pal-{uuid.uuid4().hex[:12]}",
                company_id=tenant.company_id,
                branch_id=tenant.branch_id,
                payment_id=pay_id,
                invoice_id=inv.id,
                allocated_amount=apply_amt,
                discount_allowed=Decimal("0.00"),
                settled_at=now,
                created_by=current_user.id,
            )
        )
        updated_invs.append(
            OpenCreditInvoiceItem(
                invoice_id=inv.id,
                invoice_no=inv.invoice_no,
                date=str(inv.date),
                grand_total=float(inv.grand_total or 0),
                paid_amount=float(inv.paid_amount or 0),
                balance_amount=float(inv.balance_amount or 0),
                payment_mode=inv.payment_mode,
                status=inv.status or "Submitted",
            )
        )

    if cn.reuse_allowed:
        cn.redeemed_amount = _round2(Decimal(str(cn.redeemed_amount or 0)) + total_apply)
        cn.remaining_balance = max(Decimal("0.00"), _round2(Decimal(str(cn.issued_amount)) - cn.redeemed_amount))
        cn.status = "REDEEMED" if cn.remaining_balance <= Decimal("0.00") else "PARTIALLY_USED"
    else:
        cn.redeemed_amount = _round2(Decimal(str(cn.issued_amount)))
        cn.remaining_balance = Decimal("0.00")
        cn.status = "REDEEMED"
    cn.modified_at = now
    cn.updated_by = current_user.id
    if not cn.exchange_invoice_id and invs:
        cn.exchange_invoice_id = invs[0].id
    if cn.sales_return_id and invs:
        src_sr = (
            await db.execute(select(SalesReturn).where(SalesReturn.id == cn.sales_return_id))
        ).scalars().first()
        if src_sr and not src_sr.exchange_invoice_id:
            src_sr.exchange_invoice_id = invs[0].id

    cust.outstanding = max(Decimal("0.00"), _round2(Decimal(str(cust.outstanding or 0)) - total_apply))
    cust.modified_at = now
    cust.updated_by = current_user.id

    db.add(
        CustomerCreditLedgerEntry(
            id=f"ccle-{uuid.uuid4().hex[:12]}",
            customer_id=cust.id,
            company_id=tenant.company_id,
            branch_id=tenant.branch_id,
            entry_date=now,
            entry_type="CREDIT",
            amount=total_apply,
            balance_after=cust.outstanding,
            reference_type="CREDIT_NOTE_CLEARANCE",
            reference_id=f"{cn.credit_note_no}:{clear_batch_tag}",
            notes=req.notes or f"Cleared Credit Note {cn.credit_note_no} against {len(invs)} invoice(s)",
            created_by=current_user.id,
        )
    )

    await ComplianceAuditService.record_audit_event(
        session=db,
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        event_type="CREDIT_NOTE_CLEARED_RECEIVABLE",
        entity_name="CreditNote",
        entity_id=cn.id,
        actor_user_id=current_user.id,
        action_summary=f"Cleared ₹{total_apply:.2f} from {cn.credit_note_no} against customer {cust.name}.",
        after_state={
            "credit_note_no": cn.credit_note_no,
            "customer_id": cust.id,
            "total_applied": float(total_apply),
            "remaining_balance": float(cn.remaining_balance),
            "customer_outstanding_after": float(cust.outstanding),
        },
    )

    await db.commit()
    return ClearCreditNoteResultResponse(
        credit_note_no=cn.credit_note_no,
        credit_note_status=cn.status,
        remaining_credit_note_balance=float(cn.remaining_balance),
        total_applied=float(total_apply),
        customer_outstanding_after=float(cust.outstanding),
        updated_invoices=updated_invs,
    )


@router.post(
    "/opening-balance",
    response_model=OpeningBalanceResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Set Idempotent Customer Credit Opening Balance",
)
async def post_customer_credit_opening_balance(
    req: OpeningBalanceRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.MANAGER, UserRole.ACCOUNTANT, UserRole.SYSADMIN)),
):
    """Posts an audited opening receivable (DEBIT) or advance credit (CREDIT) for a customer."""
    ref_id = f"{req.customer_id.strip()}:{req.reference_no.strip()}"
    existing = (
        await db.execute(
            select(CustomerCreditLedgerEntry).where(
                CustomerCreditLedgerEntry.company_id == tenant.company_id,
                CustomerCreditLedgerEntry.reference_type == "OPENING_BALANCE",
                CustomerCreditLedgerEntry.reference_id == ref_id,
                CustomerCreditLedgerEntry.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if existing:
        if _round2(Decimal(str(existing.amount))) == _round2(req.amount) and existing.entry_type == req.entry_type:
            return OpeningBalanceResponse(
                ledger_id=existing.id,
                customer_id=existing.customer_id,
                entry_type=existing.entry_type,
                amount=float(existing.amount),
                balance_after=float(existing.balance_after),
                reference_id=existing.reference_id,
                replayed=True,
            )
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Opening balance reference '{req.reference_no}' already exists with different parameters.",
        )

    cust = (
        await db.execute(
            select(Customer)
            .where(
                Customer.id == req.customer_id,
                Customer.company_id == tenant.company_id,
                Customer.is_deleted.is_(False),
            )
            .with_for_update()
        )
    ).scalars().first()
    if not cust:
        raise HTTPException(status_code=404, detail=f"Customer '{req.customer_id}' not found.")

    now = datetime.now(timezone.utc)
    amt = _round2(req.amount)
    curr_out = _round2(Decimal(str(cust.outstanding or 0)))
    next_out = _round2(curr_out + amt) if req.entry_type == "DEBIT" else max(Decimal("0.00"), _round2(curr_out - amt))
    cust.outstanding = next_out
    cust.modified_at = now
    cust.updated_by = current_user.id

    le_id = f"ccle-{uuid.uuid4().hex[:12]}"
    db.add(
        CustomerCreditLedgerEntry(
            id=le_id,
            customer_id=cust.id,
            company_id=tenant.company_id,
            branch_id=tenant.branch_id,
            entry_date=now,
            entry_type=req.entry_type,
            amount=amt,
            balance_after=next_out,
            reference_type="OPENING_BALANCE",
            reference_id=ref_id,
            due_date=req.due_date,
            notes=req.notes or f"Credit Opening Balance ({req.reference_no.strip()})",
            created_by=current_user.id,
        )
    )

    await ComplianceAuditService.record_audit_event(
        session=db,
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        event_type="CREDIT_OPENING_BALANCE_POSTED",
        entity_name="Customer",
        entity_id=cust.id,
        actor_user_id=current_user.id,
        action_summary=f"Opening {req.entry_type} ₹{amt:.2f} posted for customer {cust.name} (ref {req.reference_no}).",
        after_state={
            "customer_id": cust.id,
            "entry_type": req.entry_type,
            "amount": float(amt),
            "balance_after": float(next_out),
            "reference_id": ref_id,
        },
    )

    await db.commit()
    return OpeningBalanceResponse(
        ledger_id=le_id,
        customer_id=cust.id,
        entry_type=req.entry_type,
        amount=float(amt),
        balance_after=float(next_out),
        reference_id=ref_id,
        replayed=False,
    )
