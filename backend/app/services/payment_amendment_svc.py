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
Classification: Domain Service — Supervised Post-Bill Invoice Payment Mode Amendment (Track 1C)
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional

from fastapi import HTTPException, status
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from ..api.deps import TenantContext
from ..models.accounting import JournalVoucher
from ..models.outbox import IntegrationOutboxEvent
from ..models.payment_ledger import InvoicePaymentAmendment, PaymentTransaction
from ..models.payment_mode import PaymentMode
from ..models.pos import StoreBusinessDay, StoreDayShiftAssignment
from ..models.sales import SalesInvoice
from .supervisor_override import verify_supervisor_override_token

RESTRICTED_TENDER_TYPES = frozenset({
    "CREDIT_NOTE",
    "CREDIT_MEMO",
    "LOYALTY",
    "LOYALTY_POINTS",
    "ONLINE_GATEWAY",
    "ONLINE_PAYMENT_GATEWAY",
    "PAYMENT_GATEWAY",
    "WALLET",
    "STORE_CREDIT",
})

LOCKED_CLEARING_STATUSES = frozenset({
    "SUBMITTED",
    "REALISED",
    "REALIZED",
    "SETTLED_IN_BATCH",
    "CLEARED",
})


class ChangePaymentModeRequest(BaseModel):
    new_payment_mode_code: str = Field(..., min_length=2, max_length=40)
    reason: str = Field(..., min_length=3, max_length=500)
    reference_no: Optional[str] = Field(None, max_length=100)
    supervisor_auth_token: str = Field(..., min_length=10)

    @field_validator("new_payment_mode_code", "reason")
    @classmethod
    def normalize_nonempty(cls, v: str) -> str:
        clean = (v or "").strip()
        if not clean:
            raise ValueError("Field cannot be blank.")
        return clean


class ChangePaymentModeResponse(BaseModel):
    amendment_id: str
    invoice_id: str
    invoice_no: str
    old_payment_mode: str
    new_payment_mode: str
    amount: Decimal
    original_payment_tx_id: str
    reversal_payment_tx_id: str
    new_payment_tx_id: str
    supervisor_auth_id: str
    amended_by: str
    created_at: datetime


class PaymentAmendmentService:
    """
    Executes post-bill payment tender amendment with strict accounting,
    business-day, clearing-batch, and supervisor authorization guards.
    """

    def __init__(self, db: AsyncSession, tenant: TenantContext):
        self.db = db
        self.tenant = tenant

    async def _resolve_payment_mode(self, code_or_type: str) -> Optional[PaymentMode]:
        norm = code_or_type.strip().upper()
        stmt = select(PaymentMode).where(
            or_(PaymentMode.company_id == self.tenant.company_id, PaymentMode.company_id.is_(None)),
            PaymentMode.is_deleted.is_(False),
            or_(PaymentMode.code == norm, PaymentMode.parent_tender_type == norm),
        )
        return (await self.db.execute(stmt)).scalars().first()

    async def change_payment_mode(
        self,
        invoice_id: str,
        req: ChangePaymentModeRequest,
        *,
        user_id: str,
    ) -> ChangePaymentModeResponse:
        # 1. Load and row-lock target invoice
        inv_stmt = (
            select(SalesInvoice)
            .where(
                SalesInvoice.id == invoice_id,
                SalesInvoice.company_id == self.tenant.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
            .with_for_update()
        )
        invoice = (await self.db.execute(inv_stmt)).scalars().first()
        if not invoice:
            raise HTTPException(status_code=404, detail=f"Sales invoice '{invoice_id}' not found.")

        if str(invoice.status or "").upper() in ("CANCELLED", "VOID"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="SMRITI-TENDER-409: Cancelled or voided invoices cannot have their payment mode amended.",
            )

        target_mode_norm = req.new_payment_mode_code.strip().upper()
        old_mode_norm = str(invoice.payment_mode or "CASH").strip().upper()
        if old_mode_norm == target_mode_norm:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="New payment mode must differ from the invoice's current payment mode.",
            )

        # 2. Safety Lock 4 (pre-check restricted tender types before token burn)
        old_mode_obj = await self._resolve_payment_mode(old_mode_norm)
        new_mode_obj = await self._resolve_payment_mode(target_mode_norm)
        old_parent = str(getattr(old_mode_obj, "parent_tender_type", None) or old_mode_norm).upper()
        new_parent = str(getattr(new_mode_obj, "parent_tender_type", None) or target_mode_norm).upper()
        if (
            old_mode_norm in RESTRICTED_TENDER_TYPES
            or old_parent in RESTRICTED_TENDER_TYPES
            or target_mode_norm in RESTRICTED_TENDER_TYPES
            or new_parent in RESTRICTED_TENDER_TYPES
        ):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "SMRITI-TENDER-409: Payment mode amendments involving Credit Notes, Loyalty Points, "
                    "Store Credit, or Online Payment Gateways are prohibited."
                ),
            )

        # 3. Safety Lock 1: Associated store_business_days closed or locked
        if invoice.shift_id:
            day_row = (
                await self.db.execute(
                    select(StoreBusinessDay)
                    .join(StoreDayShiftAssignment, StoreDayShiftAssignment.store_day_id == StoreBusinessDay.id)
                    .where(
                        StoreDayShiftAssignment.shift_id == invoice.shift_id,
                        StoreBusinessDay.company_id == self.tenant.company_id,
                        StoreBusinessDay.is_deleted.is_(False),
                    )
                )
            ).scalars().first()
            if day_row and str(day_row.status or "").upper() in ("CLOSED", "LOCKED"):
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"SMRITI-TENDER-409: Store business day ({day_row.business_date}) is {day_row.status}. Payment mode cannot be amended.",
                )

        branch_day_stmt = select(StoreBusinessDay).where(
            StoreBusinessDay.company_id == self.tenant.company_id,
            StoreBusinessDay.business_date == invoice.date,
            StoreBusinessDay.is_deleted.is_(False),
            StoreBusinessDay.status.in_(["CLOSED", "LOCKED"]),
        )
        if invoice.branch_id:
            branch_day_stmt = branch_day_stmt.where(StoreBusinessDay.branch_id == invoice.branch_id)
        closed_day = (await self.db.execute(branch_day_stmt)).scalars().first()
        if closed_day:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"SMRITI-TENDER-409: Store business day ({closed_day.business_date}) is {closed_day.status}. Payment mode cannot be amended.",
            )

        # 4. Safety Lock 2: GL / Tally posted or synced
        jv = (
            await self.db.execute(
                select(JournalVoucher).where(
                    JournalVoucher.company_id == self.tenant.company_id,
                    JournalVoucher.reference_doc_id == invoice.id,
                    JournalVoucher.is_deleted.is_(False),
                    JournalVoucher.is_cancelled.is_(False),
                )
            )
        ).scalars().first()
        if jv:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"SMRITI-TENDER-409: Invoice is already posted to General Ledger ({jv.voucher_no}).",
            )

        tally_evt = (
            await self.db.execute(
                select(IntegrationOutboxEvent).where(
                    IntegrationOutboxEvent.company_id == self.tenant.company_id,
                    IntegrationOutboxEvent.aggregate_id == invoice.id,
                    or_(
                        IntegrationOutboxEvent.target_channel.in_(["TALLY", "TALLY_SYNC", "ACCOUNTING_SYNC"]),
                        IntegrationOutboxEvent.event_type.in_(["TALLY_POSTED", "GL_POSTED", "TALLY_EXPORT"]),
                    ),
                )
            )
        ).scalars().first()
        snapshots = invoice.rule_snapshots if isinstance(invoice.rule_snapshots, dict) else {}
        if tally_evt or snapshots.get("tally_posted") or snapshots.get("gl_voucher_id"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="SMRITI-TENDER-409: Invoice is already synced to GL or Tally accounting.",
            )

        # 5. Locate original payment transaction & enforce Safety Lock 3 (Clearing Batch)
        orig_txs = (
            await self.db.execute(
                select(PaymentTransaction)
                .where(
                    PaymentTransaction.reference_doc_id == invoice.id,
                    PaymentTransaction.company_id == self.tenant.company_id,
                    PaymentTransaction.is_deleted.is_(False),
                )
                .order_by(PaymentTransaction.created_at.desc())
                .with_for_update()
            )
        ).scalars().all()

        for tx in orig_txs:
            tx_status = str(tx.status or "").upper()
            tx_tender = str(tx.tender_type or "").upper()
            if tx_status in LOCKED_CLEARING_STATUSES:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"SMRITI-TENDER-409: Original payment {tx.transaction_no} is already {tx_status} in an acquirer clearing batch.",
                )
            if tx_status == "SUCCESS" and tx_tender in RESTRICTED_TENDER_TYPES:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"SMRITI-TENDER-409: Original tender '{tx_tender}' cannot be amended.",
                )

        active_orig = next(
            (tx for tx in orig_txs if str(tx.status or "").upper() == "SUCCESS" and Decimal(str(tx.amount or 0)) > 0),
            None,
        )
        amend_amount = Decimal(
            str(active_orig.amount if active_orig else (invoice.paid_amount or invoice.grand_total or "0.00"))
        ).quantize(Decimal("0.01"))
        if amend_amount <= Decimal("0.00"):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="SMRITI-TENDER-409: Only positive settled invoice amounts can be amended.",
            )

        # 6. Enforce Supervisor Override Authorization (`action="CHANGE_PAYMENT_MODE"`)
        claims = await verify_supervisor_override_token(
            token=req.supervisor_auth_token,
            expected_company_id=self.tenant.company_id,
            expected_user_id=user_id,
            expected_actions=("CHANGE_PAYMENT_MODE",),
            expected_references=[invoice.id, invoice.invoice_no],
            actual_amount=amend_amount,
            consume=True,
        )
        supervisor_auth_id = str(claims["supervisor_user_id"])

        now = datetime.now(timezone.utc)
        # Ensure original row exists cleanly without mutating an existing SUCCESS row
        if active_orig is None:
            active_orig = PaymentTransaction(
                id=f"ptx-orig-{uuid.uuid4().hex[:10]}",
                uuid=str(uuid.uuid4()),
                company_id=self.tenant.company_id,
                branch_id=invoice.branch_id or self.tenant.branch_id,
                transaction_no=f"PTX-ORIG-{uuid.uuid4().hex[:8].upper()}",
                reference_doc_type="SALES_INVOICE",
                reference_doc_id=invoice.id,
                party_id=invoice.customer_id,
                tender_type=old_mode_norm,
                amount=amend_amount,
                currency="INR",
                idempotency_key=f"orig-{invoice.id}-{uuid.uuid4().hex[:8]}",
                status="SUCCESS",
                captured_at=now,
                created_by=user_id,
            )
            self.db.add(active_orig)
            await self.db.flush()

        # 7. Create compensating reversal + new payment_transactions row + immutable amendment record
        rev_tx = PaymentTransaction(
            id=f"ptx-rev-{uuid.uuid4().hex[:10]}",
            uuid=str(uuid.uuid4()),
            company_id=self.tenant.company_id,
            branch_id=invoice.branch_id or self.tenant.branch_id,
            transaction_no=f"PTX-REV-{uuid.uuid4().hex[:8].upper()}",
            reference_doc_type="SALES_INVOICE",
            reference_doc_id=invoice.id,
            party_id=invoice.customer_id,
            tender_type=str(active_orig.tender_type or old_mode_norm).upper(),
            amount=(-amend_amount).quantize(Decimal("0.01")),
            currency=active_orig.currency or "INR",
            idempotency_key=f"rev-{invoice.id}-{uuid.uuid4().hex[:8]}",
            status="REVERSED",
            gateway_reference=active_orig.transaction_no,
            captured_at=now,
            created_by=user_id,
        )
        new_tx = PaymentTransaction(
            id=f"ptx-new-{uuid.uuid4().hex[:10]}",
            uuid=str(uuid.uuid4()),
            company_id=self.tenant.company_id,
            branch_id=invoice.branch_id or self.tenant.branch_id,
            transaction_no=f"PTX-AMD-{uuid.uuid4().hex[:8].upper()}",
            reference_doc_type="SALES_INVOICE",
            reference_doc_id=invoice.id,
            party_id=invoice.customer_id,
            tender_type=target_mode_norm,
            amount=amend_amount,
            currency=active_orig.currency or "INR",
            idempotency_key=f"amd-{invoice.id}-{uuid.uuid4().hex[:8]}",
            status="SUCCESS",
            gateway_reference=req.reference_no or active_orig.gateway_reference,
            captured_at=now,
            created_by=user_id,
        )
        self.db.add_all([rev_tx, new_tx])
        await self.db.flush()

        amendment = InvoicePaymentAmendment(
            id=f"ipa-{uuid.uuid4().hex[:12]}",
            company_id=self.tenant.company_id,
            branch_id=invoice.branch_id or self.tenant.branch_id,
            invoice_id=invoice.id,
            original_payment_tx_id=active_orig.id,
            reversal_payment_tx_id=rev_tx.id,
            new_payment_tx_id=new_tx.id,
            old_payment_mode_id=old_mode_obj.id if old_mode_obj else None,
            new_payment_mode_id=new_mode_obj.id if new_mode_obj else None,
            old_payment_mode=old_mode_norm,
            new_payment_mode=target_mode_norm,
            amount=amend_amount,
            reason=req.reason,
            amended_by=user_id,
            supervisor_auth_id=supervisor_auth_id,
            created_at=now,
        )
        self.db.add(amendment)

        invoice.payment_mode = target_mode_norm
        invoice.updated_by = user_id
        invoice.modified_at = now

        await self.db.commit()
        await self.db.refresh(amendment)

        return ChangePaymentModeResponse(
            amendment_id=amendment.id,
            invoice_id=invoice.id,
            invoice_no=invoice.invoice_no,
            old_payment_mode=amendment.old_payment_mode,
            new_payment_mode=amendment.new_payment_mode,
            amount=amend_amount,
            original_payment_tx_id=active_orig.id,
            reversal_payment_tx_id=rev_tx.id,
            new_payment_tx_id=new_tx.id,
            supervisor_auth_id=supervisor_auth_id,
            amended_by=user_id,
            created_at=amendment.created_at,
        )
