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
Classification: Phase 3 Track 3A — Credit Card & Acquirer Clearing Batch API
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from ...api.deps import TenantContext, get_company_db, get_tenant_context, require_role
from ...models.auth import User, UserRole
from ...models.payment_ledger import (
    CardClearingBatch,
    CardClearingBatchItem,
    PaymentTransaction,
)
from ...models.payment_mode import PaymentMode
from ...models.sales import SalesInvoice
from ...services.compliance_audit import ComplianceAuditService

router = APIRouter()

CARD_CLEARING_TENDERS = ("CARD", "CREDIT_CARD", "DEBIT_CARD", "UPI")


class PendingCardTxResponse(BaseModel):
    payment_tx_id: str
    transaction_no: str
    invoice_id: str
    invoice_no: Optional[str] = None
    invoice_date: Optional[str] = None
    customer_name: Optional[str] = None
    tender_type: str
    amount: float
    mdr_pct: float
    estimated_mdr: float
    estimated_net: float
    acquirer_name: Optional[str] = None
    gateway_reference: Optional[str] = None
    captured_at: Optional[str] = None


class PendingCardsSummaryResponse(BaseModel):
    items: List[PendingCardTxResponse]
    total_gross: float
    total_estimated_mdr: float
    total_estimated_net: float
    acquirers: List[str]


class SubmitCardBatchRequest(BaseModel):
    acquirer_name: str = Field(..., min_length=2, max_length=120)
    payment_mode_id: Optional[str] = Field(None, max_length=50)
    transaction_ids: List[str] = Field(..., min_length=1)
    submission_date: Optional[date] = None
    remarks: Optional[str] = Field(None, max_length=500)


class RealiseCardBatchRequest(BaseModel):
    realised_amount: Decimal = Field(..., gt=0)
    bank_reference_no: str = Field(..., min_length=2, max_length=100)
    realisation_date: Optional[date] = None
    mark_disputed: bool = False
    remarks: Optional[str] = Field(None, max_length=500)


class CardBatchItemResponse(BaseModel):
    id: str
    payment_tx_id: str
    invoice_id: Optional[str] = None
    gross_amount: float
    mdr_pct: float
    mdr_amount: float
    net_expected: float
    realised_amount: Optional[float] = None
    line_status: str


class CardBatchResponse(BaseModel):
    id: str
    batch_no: str
    acquirer_name: str
    payment_mode_id: Optional[str] = None
    submission_date: str
    total_gross_amount: float
    expected_mdr_amount: float
    expected_net_amount: float
    realised_amount: Optional[float] = None
    mdr_variance_amount: float
    bank_reference_no: Optional[str] = None
    realisation_date: Optional[str] = None
    status: str
    remarks: Optional[str] = None
    item_count: int
    items: List[CardBatchItemResponse] = []


def _round2(val: Decimal) -> Decimal:
    return Decimal(str(val)).quantize(Decimal("0.01"))


def _serialize_batch(batch: CardClearingBatch) -> CardBatchResponse:
    items = batch.items or []
    return CardBatchResponse(
        id=batch.id,
        batch_no=batch.batch_no,
        acquirer_name=batch.acquirer_name,
        payment_mode_id=batch.payment_mode_id,
        submission_date=str(batch.submission_date),
        total_gross_amount=float(batch.total_gross_amount or 0),
        expected_mdr_amount=float(batch.expected_mdr_amount or 0),
        expected_net_amount=float(batch.expected_net_amount or 0),
        realised_amount=float(batch.realised_amount) if batch.realised_amount is not None else None,
        mdr_variance_amount=float(batch.mdr_variance_amount or 0),
        bank_reference_no=batch.bank_reference_no,
        realisation_date=str(batch.realisation_date) if batch.realisation_date else None,
        status=batch.status,
        remarks=batch.remarks,
        item_count=len(items),
        items=[
            CardBatchItemResponse(
                id=it.id,
                payment_tx_id=it.payment_tx_id,
                invoice_id=it.invoice_id,
                gross_amount=float(it.gross_amount or 0),
                mdr_pct=float(it.mdr_pct or 0),
                mdr_amount=float(it.mdr_amount or 0),
                net_expected=float(it.net_expected or 0),
                realised_amount=float(it.realised_amount) if it.realised_amount is not None else None,
                line_status=it.line_status,
            )
            for it in items
        ],
    )


async def _load_mode_mdr_map(db: AsyncSession, company_id: str) -> tuple[dict[str, PaymentMode], list[str]]:
    res = await db.execute(
        select(PaymentMode).where(
            PaymentMode.company_id == company_id,
            PaymentMode.is_deleted.is_(False),
            PaymentMode.is_enabled.is_(True),
        )
    )
    modes = res.scalars().all()
    by_tender: dict[str, PaymentMode] = {}
    acquirers: list[str] = []
    seen_acq: set[str] = set()
    for m in modes:
        key = str(m.parent_tender_type or "").upper()
        if key and key not in by_tender:
            by_tender[key] = m
        if m.acquirer_name and m.acquirer_name.strip() and m.acquirer_name.strip() not in seen_acq:
            seen_acq.add(m.acquirer_name.strip())
            acquirers.append(m.acquirer_name.strip())
    return by_tender, acquirers


@router.get(
    "/cards/pending",
    response_model=PendingCardsSummaryResponse,
    summary="List Unsettled Card & Digital POS Slips Ready for Acquirer Batching",
)
async def list_pending_card_transactions(
    tender_type: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=500),
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    _user: User = Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.ACCOUNTANT, UserRole.SYSADMIN)),
):
    """Returns unsettled SUCCESS card/UPI transactions eligible for batch submission."""
    allowed_tenders = CARD_CLEARING_TENDERS
    if tender_type:
        norm = tender_type.strip().upper()
        if norm not in CARD_CLEARING_TENDERS:
            raise HTTPException(status_code=422, detail=f"Unsupported clearing tender_type '{tender_type}'.")
        allowed_tenders = (norm,)

    stmt = (
        select(PaymentTransaction, SalesInvoice)
        .outerjoin(SalesInvoice, SalesInvoice.id == PaymentTransaction.reference_doc_id)
        .where(
            PaymentTransaction.company_id == tenant.company_id,
            PaymentTransaction.is_deleted.is_(False),
            PaymentTransaction.status == "SUCCESS",
            PaymentTransaction.amount > 0,
            PaymentTransaction.reference_doc_type.in_(("SALES_INVOICE", "POS_BILL")),
            PaymentTransaction.tender_type.in_(allowed_tenders),
        )
        .order_by(PaymentTransaction.captured_at.desc(), PaymentTransaction.created_at.desc())
        .limit(limit)
    )
    if tenant.branch_id:
        stmt = stmt.where((PaymentTransaction.branch_id == tenant.branch_id) | (PaymentTransaction.branch_id.is_(None)))

    rows = (await db.execute(stmt)).all()
    mode_map, acquirers = await _load_mode_mdr_map(db, tenant.company_id)

    items: list[PendingCardTxResponse] = []
    tot_gross = Decimal("0.00")
    tot_mdr = Decimal("0.00")
    tot_net = Decimal("0.00")

    for tx, inv in rows:
        gross = _round2(Decimal(str(tx.amount or 0)))
        pm = mode_map.get(str(tx.tender_type or "").upper()) or mode_map.get("CARD")
        mdr_pct = Decimal(str(pm.mdr_pct if pm and pm.mdr_pct is not None else "0.0000"))
        est_mdr = _round2(gross * mdr_pct / Decimal("100"))
        est_net = max(Decimal("0.00"), gross - est_mdr)
        tot_gross += gross
        tot_mdr += est_mdr
        tot_net += est_net
        items.append(
            PendingCardTxResponse(
                payment_tx_id=tx.id,
                transaction_no=tx.transaction_no,
                invoice_id=tx.reference_doc_id,
                invoice_no=inv.invoice_no if inv else None,
                invoice_date=str(inv.date) if inv and inv.date else None,
                customer_name=inv.customer_name if inv else None,
                tender_type=tx.tender_type,
                amount=float(gross),
                mdr_pct=float(mdr_pct),
                estimated_mdr=float(est_mdr),
                estimated_net=float(est_net),
                acquirer_name=pm.acquirer_name if pm else None,
                gateway_reference=tx.gateway_reference,
                captured_at=tx.captured_at.isoformat() if tx.captured_at else None,
            )
        )

    return PendingCardsSummaryResponse(
        items=items,
        total_gross=float(tot_gross),
        total_estimated_mdr=float(tot_mdr),
        total_estimated_net=float(tot_net),
        acquirers=acquirers,
    )


@router.get(
    "/cards/batches",
    response_model=List[CardBatchResponse],
    summary="List Card Clearing Batches",
)
async def list_card_batches(
    status_filter: Optional[str] = Query(None, alias="status"),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    _user: User = Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.ACCOUNTANT, UserRole.SYSADMIN)),
):
    stmt = (
        select(CardClearingBatch)
        .options(selectinload(CardClearingBatch.items))
        .where(
            CardClearingBatch.company_id == tenant.company_id,
            CardClearingBatch.is_deleted.is_(False),
        )
        .order_by(CardClearingBatch.created_at.desc())
        .limit(limit)
    )
    if tenant.branch_id:
        stmt = stmt.where((CardClearingBatch.branch_id == tenant.branch_id) | (CardClearingBatch.branch_id.is_(None)))
    if status_filter:
        stmt = stmt.where(CardClearingBatch.status == status_filter.strip().upper())

    batches = (await db.execute(stmt)).scalars().all()
    return [_serialize_batch(b) for b in batches]


@router.post(
    "/cards/batches/submit",
    response_model=CardBatchResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Submit Card Transactions to Acquirer Clearing Batch",
)
async def submit_card_clearing_batch(
    req: SubmitCardBatchRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.ACCOUNTANT, UserRole.SYSADMIN)),
):
    """Groups unsettled card transactions into an immutable SUBMITTED clearing batch."""
    unique_tx_ids = list(dict.fromkeys(tx_id.strip() for tx_id in req.transaction_ids if tx_id and tx_id.strip()))
    if not unique_tx_ids:
        raise HTTPException(status_code=422, detail="At least one transaction ID is required.")

    # Lock selected payment rows
    txs = (
        await db.execute(
            select(PaymentTransaction)
            .where(
                PaymentTransaction.company_id == tenant.company_id,
                PaymentTransaction.id.in_(unique_tx_ids),
                PaymentTransaction.is_deleted.is_(False),
            )
            .with_for_update()
        )
    ).scalars().all()

    if len(txs) != len(unique_tx_ids):
        raise HTTPException(status_code=404, detail="One or more card transactions were not found in company context.")

    for tx in txs:
        if str(tx.status or "").upper() != "SUCCESS":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"SMRITI-CLR-409: Transaction {tx.transaction_no} has status '{tx.status}' and cannot be re-submitted.",
            )
        if str(tx.tender_type or "").upper() not in CARD_CLEARING_TENDERS:
            raise HTTPException(
                status_code=422,
                detail=f"Transaction {tx.transaction_no} tender '{tx.tender_type}' is not eligible for card clearing.",
            )
        if Decimal(str(tx.amount or 0)) <= Decimal("0.00"):
            raise HTTPException(status_code=422, detail=f"Transaction {tx.transaction_no} amount must be positive.")

    # Verify none already exist inside an active batch item
    existing_item = (
        await db.execute(
            select(CardClearingBatchItem)
            .where(
                CardClearingBatchItem.company_id == tenant.company_id,
                CardClearingBatchItem.payment_tx_id.in_(unique_tx_ids),
                CardClearingBatchItem.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if existing_item:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="SMRITI-CLR-409: One or more transactions already belong to an active clearing batch.",
        )

    explicit_mode: Optional[PaymentMode] = None
    if req.payment_mode_id:
        explicit_mode = (
            await db.execute(
                select(PaymentMode).where(
                    PaymentMode.id == req.payment_mode_id,
                    PaymentMode.company_id == tenant.company_id,
                    PaymentMode.is_deleted.is_(False),
                )
            )
        ).scalars().first()
        if not explicit_mode:
            raise HTTPException(status_code=404, detail="Selected payment mode not found.")

    mode_map, _ = await _load_mode_mdr_map(db, tenant.company_id)

    now = datetime.now(timezone.utc)
    sub_date = req.submission_date or now.date()
    batch_id = f"ccb-{uuid.uuid4().hex[:12]}"
    batch_no = f"CCSUB-{sub_date.strftime('%Y%m%d')}-{uuid.uuid4().hex[:5].upper()}"

    tot_gross = Decimal("0.00")
    tot_mdr = Decimal("0.00")
    tot_net = Decimal("0.00")
    batch_items: list[CardClearingBatchItem] = []

    for tx in txs:
        gross = _round2(Decimal(str(tx.amount)))
        pm = explicit_mode or mode_map.get(str(tx.tender_type or "").upper()) or mode_map.get("CARD")
        mdr_pct = Decimal(str(pm.mdr_pct if pm and pm.mdr_pct is not None else "0.0000"))
        mdr_amt = _round2(gross * mdr_pct / Decimal("100"))
        net_exp = max(Decimal("0.00"), gross - mdr_amt)

        tot_gross += gross
        tot_mdr += mdr_amt
        tot_net += net_exp

        tx.status = "SUBMITTED"
        tx.modified_at = now
        tx.updated_by = current_user.id

        batch_items.append(
            CardClearingBatchItem(
                id=f"ccbi-{uuid.uuid4().hex[:12]}",
                company_id=tenant.company_id,
                branch_id=tenant.branch_id,
                batch_id=batch_id,
                payment_tx_id=tx.id,
                invoice_id=tx.reference_doc_id if str(tx.reference_doc_type or "").upper() in ("SALES_INVOICE", "POS_BILL") else None,
                gross_amount=gross,
                mdr_pct=mdr_pct,
                mdr_amount=mdr_amt,
                net_expected=net_exp,
                line_status="SUBMITTED",
                created_by=current_user.id,
                updated_by=current_user.id,
            )
        )

    batch = CardClearingBatch(
        id=batch_id,
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        batch_no=batch_no,
        acquirer_name=req.acquirer_name.strip(),
        payment_mode_id=explicit_mode.id if explicit_mode else None,
        submission_date=sub_date,
        submitted_by=current_user.id,
        total_gross_amount=tot_gross,
        expected_mdr_amount=tot_mdr,
        expected_net_amount=tot_net,
        mdr_variance_amount=Decimal("0.00"),
        status="SUBMITTED",
        remarks=req.remarks,
        created_by=current_user.id,
        updated_by=current_user.id,
        items=batch_items,
    )
    db.add(batch)

    await ComplianceAuditService.record_audit_event(
        session=db,
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        event_type="CARD_BATCH_SUBMITTED",
        entity_name="CardClearingBatch",
        entity_id=batch.id,
        actor_user_id=current_user.id,
        action_summary=f"Card batch {batch_no} ({req.acquirer_name}) submitted for ₹{tot_gross:.2f} ({len(txs)} slips).",
        after_state={
            "batch_no": batch_no,
            "acquirer_name": batch.acquirer_name,
            "total_gross_amount": float(tot_gross),
            "expected_mdr_amount": float(tot_mdr),
            "expected_net_amount": float(tot_net),
            "tx_count": len(txs),
        },
    )

    await db.commit()
    reloaded = (
        await db.execute(
            select(CardClearingBatch)
            .options(selectinload(CardClearingBatch.items))
            .where(CardClearingBatch.id == batch.id)
        )
    ).scalars().first()
    return _serialize_batch(reloaded)


@router.post(
    "/cards/batches/{batch_id}/realise",
    response_model=CardBatchResponse,
    summary="Realise & Reconcile Bank Settlement for Card Batch",
)
async def realise_card_clearing_batch(
    batch_id: str,
    req: RealiseCardBatchRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.MANAGER, UserRole.ACCOUNTANT, UserRole.SYSADMIN)),
):
    """Records bank settlement UTR, net realised amount, MDR variance, and marks slips REALISED."""
    batch = (
        await db.execute(
            select(CardClearingBatch)
            .options(selectinload(CardClearingBatch.items))
            .where(
                CardClearingBatch.id == batch_id,
                CardClearingBatch.company_id == tenant.company_id,
                CardClearingBatch.is_deleted.is_(False),
            )
            .with_for_update()
        )
    ).scalars().first()
    if not batch:
        raise HTTPException(status_code=404, detail=f"Card clearing batch '{batch_id}' not found.")

    if batch.status in ("REALISED", "CANCELLED"):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"SMRITI-CLR-409: Batch {batch.batch_no} is already {batch.status}.",
        )

    now = datetime.now(timezone.utc)
    realised = _round2(req.realised_amount)
    expected_net = _round2(Decimal(str(batch.expected_net_amount or 0)))
    variance = _round2(expected_net - realised)

    batch.realised_amount = realised
    batch.mdr_variance_amount = variance
    batch.bank_reference_no = req.bank_reference_no.strip()
    batch.realisation_date = req.realisation_date or now.date()
    batch.realised_by = current_user.id
    batch.status = "DISPUTED" if req.mark_disputed and abs(variance) > Decimal("0.01") else "REALISED"
    if req.remarks:
        batch.remarks = req.remarks
    batch.modified_at = now
    batch.updated_by = current_user.id

    item_tx_ids = [it.payment_tx_id for it in (batch.items or [])]
    if item_tx_ids:
        txs = (
            await db.execute(
                select(PaymentTransaction)
                .where(
                    PaymentTransaction.company_id == tenant.company_id,
                    PaymentTransaction.id.in_(item_tx_ids),
                )
                .with_for_update()
            )
        ).scalars().all()
        for tx in txs:
            tx.status = "REALISED"
            tx.modified_at = now
            tx.updated_by = current_user.id

    is_exact = abs(variance) <= Decimal("0.01")
    for it in batch.items or []:
        it.realised_amount = it.net_expected if is_exact else None
        it.line_status = "REALISED" if batch.status == "REALISED" else "SHORT_PAID"
        it.modified_at = now
        it.updated_by = current_user.id

    await ComplianceAuditService.record_audit_event(
        session=db,
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        event_type="CARD_BATCH_REALISED",
        entity_name="CardClearingBatch",
        entity_id=batch.id,
        actor_user_id=current_user.id,
        action_summary=(
            f"Card batch {batch.batch_no} settled ({batch.status}) for ₹{realised:.2f} "
            f"via {batch.bank_reference_no} (variance ₹{variance:.2f})."
        ),
        after_state={
            "batch_no": batch.batch_no,
            "status": batch.status,
            "realised_amount": float(realised),
            "mdr_variance_amount": float(variance),
            "bank_reference_no": batch.bank_reference_no,
        },
    )

    await db.commit()
    reloaded = (
        await db.execute(
            select(CardClearingBatch)
            .options(selectinload(CardClearingBatch.items))
            .where(CardClearingBatch.id == batch.id)
        )
    ).scalars().first()
    return _serialize_batch(reloaded)
