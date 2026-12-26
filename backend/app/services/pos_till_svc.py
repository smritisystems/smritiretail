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
Classification: Domain Service — Strict Till Accountability Controls (Track 1B)
"""

from __future__ import annotations

import base64
import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional

from fastapi import HTTPException, status
from sqlalchemy import desc, func, or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from ..api.deps import TenantContext
from ..models.pos import CashRegister, Shift, ShiftCashTransaction, TillDrawerEvent
from ..models.sales import SalesInvoice
from ..schemas.pos import (
    CashLiftRequest,
    CashLiftResponse,
    CashLimitStatusResponse,
    OpenDrawerRequest,
    OpenDrawerResponse,
    ShiftCashTransactionResponse,
    TillEventListItem,
    TillEventReceiptResponse,
)
from .supervisor_override import verify_supervisor_override_token

# Standard Epson / Generic ESC/POS Drawer Kick Command: ESC p m t1 t2 (Pin 2, 50ms on, 500ms off)
ESCPOS_DRAWER_KICK_BYTES = b"\x1b\x70\x00\x19\xfa"


class POSTillAccountabilityService:
    """
    Governs strict cash accountability at POS terminals:
      - No-sale cash drawer kick audit log (`till_drawer_events`)
      - Denomination-reconciled Cash Lift to Safe (`CENTER_CASH`) or Inter-Till Transfer (`INTER_TILL`)
      - Real-time Till Cash Limit & Threshold monitoring
      - Opening Float, Cash Lift, and Shift Reconciliation slip retrieval/reprint
    """

    def __init__(self, db: AsyncSession, tenant: TenantContext):
        self.db = db
        self.tenant = tenant

    def _branch_clause(self, model=Shift):
        if not self.tenant.branch_id:
            return True
        if self.tenant.branch_id in ("BR-MAIN-001", "MAIN", "BR-001"):
            return or_(model.branch_id.in_(["BR-MAIN-001", "MAIN", "BR-001"]), model.branch_id.is_(None))
        return or_(model.branch_id == self.tenant.branch_id, model.branch_id.is_(None))

    async def _get_register(self, register_id: str) -> CashRegister:
        stmt = select(CashRegister).where(
            CashRegister.id == register_id,
            CashRegister.company_id == self.tenant.company_id,
            CashRegister.is_deleted.is_(False),
        )
        reg = (await self.db.execute(stmt)).scalars().first()
        if not reg:
            raise HTTPException(status_code=404, detail=f"Cash register '{register_id}' not found.")
        return reg

    async def _get_shift(self, shift_id: str, *, for_update: bool = False) -> Shift:
        stmt = select(Shift).where(
            Shift.id == shift_id,
            Shift.company_id == self.tenant.company_id,
            self._branch_clause(Shift),
            Shift.is_deleted.is_(False),
        )
        if for_update:
            stmt = stmt.with_for_update()
        shift = (await self.db.execute(stmt)).scalars().first()
        if not shift:
            raise HTTPException(status_code=404, detail=f"Shift '{shift_id}' not found.")
        return shift

    async def _compute_shift_current_cash(self, shift: Shift) -> Decimal:
        invoices_res = await self.db.execute(
            select(func.coalesce(func.sum(SalesInvoice.grand_total), 0)).where(
                SalesInvoice.shift_id == shift.id,
                SalesInvoice.company_id == self.tenant.company_id,
                SalesInvoice.payment_mode == "CASH",
                SalesInvoice.status != "CANCELLED",
                SalesInvoice.is_deleted.is_(False),
            )
        )
        cash_sales = Decimal(str(invoices_res.scalar() or "0.00"))
        current_cash = (
            Decimal(str(shift.opening_balance or "0.00"))
            + cash_sales
            + Decimal(str(shift.cash_in_total or "0.00"))
            - Decimal(str(shift.cash_drops_total or "0.00"))
            - Decimal(str(shift.till_expenses_total or "0.00"))
        ).quantize(Decimal("0.01"))
        return max(Decimal("0.00"), current_cash) if shift.status == "CLOSED" and shift.closing_balance == Decimal("0.00") else current_cash

    # ──────────────────────────────────────────────────────────────────────
    # 1. Audited No-Sale Drawer Kick
    # ──────────────────────────────────────────────────────────────────────

    async def open_drawer(
        self,
        req: OpenDrawerRequest,
        *,
        user_id: str,
    ) -> OpenDrawerResponse:
        reg = await self._get_register(req.register_id)

        if req.shift_id:
            shift = await self._get_shift(req.shift_id)
            if shift.register_id != reg.id:
                raise HTTPException(
                    status_code=400,
                    detail="Shift does not belong to the specified cash register.",
                )
        else:
            stmt = select(Shift).where(
                Shift.register_id == reg.id,
                Shift.company_id == self.tenant.company_id,
                self._branch_clause(Shift),
                Shift.status == "OPEN",
                Shift.is_deleted.is_(False),
            ).order_by(Shift.opened_at.desc())
            shift = (await self.db.execute(stmt)).scalars().first()
            if not shift:
                raise HTTPException(
                    status_code=400,
                    detail="An active OPEN shift is required before opening the cash drawer.",
                )

        if shift.status != "OPEN":
            raise HTTPException(
                status_code=400,
                detail="Cannot open cash drawer on a closed shift.",
            )

        supervisor_auth_id: Optional[str] = None
        if req.supervisor_auth_token:
            claims = await verify_supervisor_override_token(
                token=req.supervisor_auth_token,
                expected_company_id=self.tenant.company_id,
                expected_user_id=user_id,
                expected_actions=("NO_SALE_DRAWER_OPEN", "NEGATIVE_CASH_DRAWER"),
                consume=True,
            )
            supervisor_auth_id = claims.get("supervisor_user_id")

        event_id = f"tde-{uuid.uuid4().hex[:12]}"
        now = datetime.now(timezone.utc)
        ev = TillDrawerEvent(
            id=event_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id or reg.branch_id,
            register_id=reg.id,
            shift_id=shift.id,
            user_id=user_id,
            reason_code=req.reason_code.strip().upper(),
            reason_text=req.reason_text.strip(),
            hardware_command_sent=bool(req.hardware_command_sent),
            supervisor_auth_id=supervisor_auth_id,
            created_at=now,
        )
        self.db.add(ev)
        await self.db.commit()
        await self.db.refresh(ev)

        return OpenDrawerResponse(
            event_id=ev.id,
            register_id=ev.register_id,
            shift_id=ev.shift_id,
            user_id=ev.user_id,
            reason_code=ev.reason_code,
            reason_text=ev.reason_text,
            hardware_command_sent=ev.hardware_command_sent,
            supervisor_auth_id=ev.supervisor_auth_id,
            escpos_pulse_base64=base64.b64encode(ESCPOS_DRAWER_KICK_BYTES).decode("ascii"),
            escpos_pulse_hex=ESCPOS_DRAWER_KICK_BYTES.hex(),
            created_at=ev.created_at,
        )

    # ──────────────────────────────────────────────────────────────────────
    # 2. Cash Limit Status Check
    # ──────────────────────────────────────────────────────────────────────

    async def get_cash_limit_status(self, shift_id: str) -> CashLimitStatusResponse:
        shift = await self._get_shift(shift_id)
        reg = await self._get_register(shift.register_id)
        current_cash = await self._compute_shift_current_cash(shift)
        max_limit = Decimal(str(reg.max_cash_limit)).quantize(Decimal("0.01")) if reg.max_cash_limit is not None else None
        threshold_pct = int(reg.alert_threshold_pct or 85)

        if max_limit is None or max_limit <= Decimal("0.00"):
            utilization_pct = 0.0
            limit_status: str = "OK"
        else:
            utilization_pct = float(((current_cash / max_limit) * Decimal("100")).quantize(Decimal("0.01")))
            if utilization_pct >= 100.0:
                limit_status = "EXCEEDED"
            elif utilization_pct >= float(threshold_pct):
                limit_status = "WARNING"
            else:
                limit_status = "OK"

        return CashLimitStatusResponse(
            shift_id=shift.id,
            register_id=reg.id,
            register_name=reg.name,
            current_cash=current_cash,
            max_cash_limit=max_limit,
            alert_threshold_pct=threshold_pct,
            utilization_pct=utilization_pct,
            status=limit_status,  # type: ignore[arg-type]
        )

    # ──────────────────────────────────────────────────────────────────────
    # 3. Safe Cash Lift / Inter-Till Transfer
    # ──────────────────────────────────────────────────────────────────────

    async def record_cash_lift(
        self,
        shift_id: str,
        req: CashLiftRequest,
        *,
        user_id: str,
    ) -> CashLiftResponse:
        req_amount = Decimal(str(req.amount)).quantize(Decimal("0.01"))
        if req_amount <= Decimal("0.00"):
            raise HTTPException(status_code=422, detail="Cash lift amount must be greater than zero.")

        # Strict denomination matrix validation: sum(face_value * count) == amount
        denom_sum = sum(
            (Decimal(str(d.face_value)) * Decimal(str(d.count)) for d in req.denominations),
            Decimal("0.00"),
        ).quantize(Decimal("0.01"))
        if denom_sum != req_amount:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=(
                    f"Denomination breakdown total ({denom_sum:.2f}) does not match "
                    f"cash lift amount ({req_amount:.2f})."
                ),
            )

        denom_payload = [
            {
                "face_value": float(Decimal(str(d.face_value)).quantize(Decimal("0.01"))),
                "count": int(d.count),
                "subtotal": float((Decimal(str(d.face_value)) * int(d.count)).quantize(Decimal("0.01"))),
            }
            for d in req.denominations
            if d.count > 0
        ]

        # Lock source shift first
        src_shift = await self._get_shift(shift_id, for_update=True)
        if src_shift.status != "OPEN":
            raise HTTPException(status_code=400, detail="Cannot perform cash lift on a closed shift.")
        src_reg = await self._get_register(src_shift.register_id)

        # Idempotency replay check on source shift
        existing_src = (
            await self.db.execute(
                select(ShiftCashTransaction).where(
                    ShiftCashTransaction.shift_id == src_shift.id,
                    ShiftCashTransaction.idempotency_key == req.idempotency_key,
                    ShiftCashTransaction.company_id == self.tenant.company_id,
                    ShiftCashTransaction.is_deleted.is_(False),
                )
            )
        ).scalars().first()
        if existing_src:
            if (
                existing_src.amount != req_amount
                or existing_src.reason != req.reason
                or (req.to_register_id and existing_src.to_register_id != req.to_register_id)
            ):
                raise HTTPException(
                    status_code=409,
                    detail=f"Idempotency key '{req.idempotency_key}' collision on cash lift.",
                )
            dest_tx = (
                await self.db.execute(
                    select(ShiftCashTransaction).where(
                        ShiftCashTransaction.idempotency_key == f"{req.idempotency_key}:in",
                        ShiftCashTransaction.company_id == self.tenant.company_id,
                        ShiftCashTransaction.is_deleted.is_(False),
                    )
                )
            ).scalars().first()
            limit_status = await self.get_cash_limit_status(src_shift.id)
            return CashLiftResponse(
                source_transaction=ShiftCashTransactionResponse.model_validate(existing_src),
                destination_transaction=ShiftCashTransactionResponse.model_validate(dest_tx) if dest_tx else None,
                destination_shift_id=dest_tx.shift_id if dest_tx else None,
                cash_limit_status=limit_status,
            )

        available_cash = await self._compute_shift_current_cash(src_shift)
        if req_amount > available_cash:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient cash in till ({available_cash:.2f}) for cash lift ({req_amount:.2f}).",
            )

        dest_reg: Optional[CashRegister] = None
        dest_shift: Optional[Shift] = None

        if req.destination_type == "INTER_TILL":
            if not req.to_register_id:
                raise HTTPException(
                    status_code=422,
                    detail="Target register (to_register_id) is required for inter-till transfer.",
                )
            if req.to_register_id == src_reg.id:
                raise HTTPException(
                    status_code=422,
                    detail="Source and destination registers cannot be the same for inter-till transfer.",
                )
            dest_reg = await self._get_register(req.to_register_id)
            if dest_reg.is_locked:
                raise HTTPException(status_code=409, detail=f"Target register '{dest_reg.name}' is locked.")
            dest_shift_stmt = (
                select(Shift)
                .where(
                    Shift.register_id == dest_reg.id,
                    Shift.company_id == self.tenant.company_id,
                    self._branch_clause(Shift),
                    Shift.status == "OPEN",
                    Shift.is_deleted.is_(False),
                )
                .order_by(Shift.opened_at.desc())
                .with_for_update()
            )
            dest_shift = (await self.db.execute(dest_shift_stmt)).scalars().first()
            if not dest_shift:
                raise HTTPException(
                    status_code=409,
                    detail=f"Target register '{dest_reg.name}' does not have an active OPEN shift to receive cash.",
                )
            event_subtype = "TILL_TRANSFER"
        else:
            if req.to_register_id:
                dest_reg = await self._get_register(req.to_register_id)
                if not dest_reg.is_center_cash:
                    raise HTTPException(
                        status_code=422,
                        detail=f"Register '{dest_reg.name}' is not configured as a Center Cash safe.",
                    )
            else:
                dest_reg = (
                    await self.db.execute(
                        select(CashRegister).where(
                            CashRegister.company_id == self.tenant.company_id,
                            CashRegister.is_center_cash.is_(True),
                            CashRegister.is_deleted.is_(False),
                        )
                    )
                ).scalars().first()
            event_subtype = "CASH_LIFT_TO_SAFE"

        from .unified_ledger import UnifiedAccountingLedgerService

        await UnifiedAccountingLedgerService.seed_default_chart_of_accounts(
            self.db, self.tenant.company_id, self.tenant.branch_id
        )
        acc_cash = await UnifiedAccountingLedgerService.get_account_by_code(
            self.db, self.tenant.company_id, "1010"
        )
        acc_safe = await UnifiedAccountingLedgerService.get_account_by_code(
            self.db, self.tenant.company_id, "1020"
        )
        target_gl_account = acc_cash if req.destination_type == "INTER_TILL" else acc_safe

        src_tx_id = f"sct-lift-{uuid.uuid4().hex[:8]}"
        src_tx = ShiftCashTransaction(
            id=src_tx_id,
            uuid=str(uuid.uuid4()),
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id or src_shift.branch_id,
            shift_id=src_shift.id,
            transaction_type="CASH_DROP",
            event_subtype=event_subtype,
            amount=req_amount,
            account_id=target_gl_account.id,
            from_register_id=src_reg.id,
            to_register_id=dest_reg.id if dest_reg else None,
            denomination_breakdown_json=denom_payload,
            reason=req.reason.strip(),
            performed_by=user_id,
            created_by=user_id,
            receipt_ref=req.receipt_ref,
            idempotency_key=req.idempotency_key,
        )
        self.db.add(src_tx)

        dest_tx: Optional[ShiftCashTransaction] = None
        if dest_shift and dest_reg:
            dest_tx = ShiftCashTransaction(
                id=f"sct-recv-{uuid.uuid4().hex[:8]}",
                uuid=str(uuid.uuid4()),
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id or dest_shift.branch_id,
                shift_id=dest_shift.id,
                transaction_type="CASH_IN",
                event_subtype="TILL_TRANSFER",
                amount=req_amount,
                account_id=acc_cash.id,
                from_register_id=src_reg.id,
                to_register_id=dest_reg.id,
                denomination_breakdown_json=denom_payload,
                reason=f"Inter-till receipt from {src_reg.name}: {req.reason.strip()}",
                performed_by=user_id,
                created_by=user_id,
                receipt_ref=req.receipt_ref,
                idempotency_key=f"{req.idempotency_key}:in",
            )
            self.db.add(dest_tx)

        try:
            await self.db.flush()
        except IntegrityError as exc:
            await self.db.rollback()
            raise HTTPException(status_code=409, detail="Duplicate cash lift idempotency key.") from exc

        voucher = await UnifiedAccountingLedgerService.post_journal_voucher(
            session=self.db,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            voucher_type="CASH_LIFT" if req.destination_type == "CENTER_CASH" else "TILL_TRANSFER",
            voucher_date=datetime.now(timezone.utc).date(),
            lines=[
                {
                    "account_id": target_gl_account.id,
                    "debit_amount": req_amount,
                    "credit_amount": Decimal("0.00"),
                    "remarks": (
                        f"Cash Lift to {dest_reg.name if dest_reg else 'CENTER CASH'} from {src_reg.name}"
                    ),
                },
                {
                    "account_id": acc_cash.id,
                    "debit_amount": Decimal("0.00"),
                    "credit_amount": req_amount,
                    "remarks": f"Cash Lift outward from Register {src_reg.name} Shift {src_shift.id}",
                },
            ],
            reference_doc_type="POS_CASH_LIFT",
            reference_doc_id=src_tx.id,
            reference_doc_no=f"LIFT-{src_tx.id[-6:].upper()}",
            narration=f"{event_subtype} - {req.reason.strip()}",
            created_by=user_id,
        )

        src_tx.gl_voucher_id = voucher.id
        src_tx.gl_voucher_no = voucher.voucher_no
        src_shift.cash_drops_total = (
            Decimal(str(src_shift.cash_drops_total or "0.00")) + req_amount
        ).quantize(Decimal("0.01"))
        src_shift.modified_at = datetime.now(timezone.utc)

        if dest_tx and dest_shift:
            dest_tx.gl_voucher_id = voucher.id
            dest_tx.gl_voucher_no = voucher.voucher_no
            dest_shift.cash_in_total = (
                Decimal(str(dest_shift.cash_in_total or "0.00")) + req_amount
            ).quantize(Decimal("0.01"))
            dest_shift.modified_at = datetime.now(timezone.utc)

        await self.db.commit()
        await self.db.refresh(src_tx)
        if dest_tx:
            await self.db.refresh(dest_tx)

        limit_status = await self.get_cash_limit_status(src_shift.id)
        return CashLiftResponse(
            source_transaction=ShiftCashTransactionResponse.model_validate(src_tx),
            destination_transaction=ShiftCashTransactionResponse.model_validate(dest_tx) if dest_tx else None,
            destination_shift_id=dest_shift.id if dest_shift else None,
            cash_limit_status=limit_status,
        )

    # ──────────────────────────────────────────────────────────────────────
    # 4. List Open Registers & Reprint Till Slips
    # ──────────────────────────────────────────────────────────────────────

    async def list_open_registers(self) -> List[Dict[str, Any]]:
        regs = (
            await self.db.execute(
                select(CashRegister).where(
                    CashRegister.company_id == self.tenant.company_id,
                    CashRegister.is_deleted.is_(False),
                )
            )
        ).scalars().all()
        open_shifts = (
            await self.db.execute(
                select(Shift).where(
                    Shift.company_id == self.tenant.company_id,
                    self._branch_clause(Shift),
                    Shift.status == "OPEN",
                    Shift.is_deleted.is_(False),
                )
            )
        ).scalars().all()
        shift_by_reg = {s.register_id: s for s in open_shifts}
        return [
            {
                "register_id": r.id,
                "name": r.name,
                "code": r.code,
                "is_center_cash": bool(r.is_center_cash),
                "is_locked": bool(r.is_locked),
                "max_cash_limit": float(r.max_cash_limit) if r.max_cash_limit is not None else None,
                "alert_threshold_pct": int(r.alert_threshold_pct or 85),
                "active_shift_id": shift_by_reg[r.id].id if r.id in shift_by_reg else None,
                "active_cashier_id": shift_by_reg[r.id].cashier_id if r.id in shift_by_reg else None,
            }
            for r in regs
        ]

    async def list_till_events(self, limit: int = 40) -> List[TillEventListItem]:
        regs = {
            r.id: r.name
            for r in (
                await self.db.execute(
                    select(CashRegister).where(
                        CashRegister.company_id == self.tenant.company_id,
                        CashRegister.is_deleted.is_(False),
                    )
                )
            ).scalars().all()
        }

        items: List[TillEventListItem] = []

        # Cash movements (lifts, transfers, drops, expenses, cash-ins)
        sct_rows = (
            await self.db.execute(
                select(ShiftCashTransaction, Shift.register_id)
                .join(Shift, ShiftCashTransaction.shift_id == Shift.id)
                .where(
                    ShiftCashTransaction.company_id == self.tenant.company_id,
                    ShiftCashTransaction.is_deleted.is_(False),
                )
                .order_by(desc(ShiftCashTransaction.created_at))
                .limit(limit)
            )
        ).all()
        for tx, reg_id in sct_rows:
            rtype = (
                "CASH_LIFT"
                if tx.event_subtype == "CASH_LIFT_TO_SAFE"
                else "TILL_TRANSFER"
                if tx.event_subtype == "TILL_TRANSFER"
                else tx.transaction_type
            )
            items.append(
                TillEventListItem(
                    event_id=tx.id,
                    receipt_type=rtype,  # type: ignore[arg-type]
                    shift_id=tx.shift_id,
                    register_id=reg_id,
                    register_name=regs.get(reg_id, reg_id),
                    amount=Decimal(str(tx.amount or "0.00")).quantize(Decimal("0.01")),
                    reason=tx.reason,
                    performed_by=tx.performed_by,
                    gl_voucher_no=tx.gl_voucher_no,
                    created_at=tx.created_at or datetime.now(timezone.utc),
                )
            )

        # Recent shifts for Opening Float and Reconciliation slips
        shifts = (
            await self.db.execute(
                select(Shift)
                .where(
                    Shift.company_id == self.tenant.company_id,
                    self._branch_clause(Shift),
                    Shift.is_deleted.is_(False),
                )
                .order_by(desc(Shift.opened_at))
                .limit(min(20, limit))
            )
        ).scalars().all()

        for s in shifts:
            items.append(
                TillEventListItem(
                    event_id=f"open:{s.id}",
                    receipt_type="OPENING_FLOAT",
                    shift_id=s.id,
                    register_id=s.register_id,
                    register_name=regs.get(s.register_id, s.register_id),
                    amount=Decimal(str(s.opening_balance or "0.00")).quantize(Decimal("0.01")),
                    reason=f"Shift {s.identity_code or s.id} Opening Float",
                    performed_by=s.cashier_id,
                    gl_voucher_no=None,
                    created_at=s.opened_at,
                )
            )
            if s.status == "CLOSED":
                items.append(
                    TillEventListItem(
                        event_id=f"recon:{s.id}",
                        receipt_type="RECONCILIATION",
                        shift_id=s.id,
                        register_id=s.register_id,
                        register_name=regs.get(s.register_id, s.register_id),
                        amount=Decimal(str(s.closing_balance or "0.00")).quantize(Decimal("0.01")),
                        reason=f"Shift Close Reconciliation (Var: {Decimal(str(s.variance or '0.00')):.2f})",
                        performed_by=s.cashier_id,
                        gl_voucher_no=None,
                        created_at=s.closed_at or s.opened_at,
                    )
                )

        items.sort(key=lambda x: x.created_at, reverse=True)
        return items[:limit]

    async def get_till_event_receipt(self, tx_id: str) -> TillEventReceiptResponse:
        regs = {
            r.id: r.name
            for r in (
                await self.db.execute(
                    select(CashRegister).where(
                        CashRegister.company_id == self.tenant.company_id,
                        CashRegister.is_deleted.is_(False),
                    )
                )
            ).scalars().all()
        }

        # Case 1: Opening Balance or Reconciliation slip keyed by prefix or direct shift_id
        if tx_id.startswith("open:") or tx_id.startswith("recon:"):
            kind, shift_id = tx_id.split(":", 1)
            shift = await self._get_shift(shift_id)
            reg_name = regs.get(shift.register_id, shift.register_id)
            if kind == "open":
                amt = Decimal(str(shift.opening_balance or "0.00")).quantize(Decimal("0.01"))
                lines = [
                    "========================================",
                    "      SMRITI RETAIL OS — TILL SLIP      ",
                    "        OPENING BALANCE RECEIPT         ",
                    "========================================",
                    f"Shift ID   : {shift.id}",
                    f"Register   : {reg_name}",
                    f"Cashier    : {shift.cashier_id}",
                    f"Opened At  : {shift.opened_at.isoformat()[:19]}",
                    "----------------------------------------",
                    f"Opening Bal: Rs. {amt:.2f}",
                    "========================================",
                ]
                return TillEventReceiptResponse(
                    event_id=tx_id,
                    receipt_type="OPENING_FLOAT",
                    slip_number=f"TILL-OPEN-{shift.id[-6:].upper()}",
                    date_time=shift.opened_at,
                    register_id=shift.register_id,
                    register_name=reg_name,
                    shift_id=shift.id,
                    cashier_id=shift.cashier_id,
                    amount=amt,
                    reason="Shift Opening Float",
                    thermal_lines=lines,
                )

            amt = Decimal(str(shift.closing_balance or "0.00")).quantize(Decimal("0.01"))
            exp = Decimal(str(shift.expected_cash or "0.00")).quantize(Decimal("0.01"))
            var = Decimal(str(shift.variance or "0.00")).quantize(Decimal("0.01"))
            lines = [
                "========================================",
                "      SMRITI RETAIL OS — TILL SLIP      ",
                "      SHIFT RECONCILIATION SUMMARY      ",
                "========================================",
                f"Shift ID   : {shift.id}",
                f"Register   : {reg_name}",
                f"Cashier    : {shift.cashier_id}",
                f"Closed At  : {(shift.closed_at or shift.opened_at).isoformat()[:19]}",
                "----------------------------------------",
                f"Opening Bal: Rs. {Decimal(str(shift.opening_balance or 0)):.2f}",
                f"Cash Sales : Rs. {Decimal(str(shift.cash_sales_total or 0)):.2f}",
                f"Cash In    : Rs. {Decimal(str(shift.cash_in_total or 0)):.2f}",
                f"Cash Drops : Rs. {Decimal(str(shift.cash_drops_total or 0)):.2f}",
                f"Till Exp.  : Rs. {Decimal(str(shift.till_expenses_total or 0)):.2f}",
                f"Expected   : Rs. {exp:.2f}",
                f"Counted    : Rs. {amt:.2f}",
                f"Variance   : Rs. {var:.2f}",
                "========================================",
            ]
            return TillEventReceiptResponse(
                event_id=tx_id,
                receipt_type="RECONCILIATION",
                slip_number=f"TILL-RECON-{shift.id[-6:].upper()}",
                date_time=shift.closed_at or shift.opened_at,
                register_id=shift.register_id,
                register_name=reg_name,
                shift_id=shift.id,
                cashier_id=shift.cashier_id,
                amount=amt,
                reason=shift.closing_notes or "Shift End Reconciliation",
                denomination_breakdown=shift.denominations,
                thermal_lines=lines,
            )

        # Case 2: ShiftCashTransaction ID (Cash Lift / Inter-Till Transfer / Cash In / Drop / Expense)
        tx_row = (
            await self.db.execute(
                select(ShiftCashTransaction, Shift)
                .join(Shift, ShiftCashTransaction.shift_id == Shift.id)
                .where(
                    ShiftCashTransaction.id == tx_id,
                    ShiftCashTransaction.company_id == self.tenant.company_id,
                    ShiftCashTransaction.is_deleted.is_(False),
                )
            )
        ).first()
        if not tx_row:
            raise HTTPException(status_code=404, detail=f"Till event '{tx_id}' not found.")

        tx, shift = tx_row
        reg_name = regs.get(shift.register_id, shift.register_id)
        rtype = (
            "CASH_LIFT"
            if tx.event_subtype == "CASH_LIFT_TO_SAFE"
            else "TILL_TRANSFER"
            if tx.event_subtype == "TILL_TRANSFER"
            else tx.transaction_type
        )
        amt = Decimal(str(tx.amount or "0.00")).quantize(Decimal("0.01"))
        from_name = regs.get(tx.from_register_id, tx.from_register_id) if tx.from_register_id else reg_name
        to_name = regs.get(tx.to_register_id, tx.to_register_id) if tx.to_register_id else "CENTER CASH / SAFE"
        lines = [
            "========================================",
            "      SMRITI RETAIL OS — TILL SLIP      ",
            f"        {rtype.replace('_', ' '):^24}        ",
            "========================================",
            f"Slip No    : {tx.id}",
            f"Date/Time  : {(tx.created_at or datetime.now(timezone.utc)).isoformat()[:19]}",
            f"Shift ID   : {shift.id}",
            f"From Till  : {from_name}",
            f"To Target  : {to_name}",
            f"Performed  : {tx.performed_by}",
            f"GL Voucher : {tx.gl_voucher_no or '-'}",
            "----------------------------------------",
            f"Amount     : Rs. {amt:.2f}",
            f"Reason     : {tx.reason[:32]}",
            "========================================",
        ]
        return TillEventReceiptResponse(
            event_id=tx.id,
            receipt_type=rtype,
            slip_number=tx.receipt_ref or tx.id,
            date_time=tx.created_at or datetime.now(timezone.utc),
            register_id=shift.register_id,
            register_name=reg_name,
            shift_id=shift.id,
            cashier_id=tx.performed_by,
            amount=amt,
            from_register_id=tx.from_register_id,
            to_register_id=tx.to_register_id,
            reason=tx.reason,
            gl_voucher_no=tx.gl_voucher_no,
            denomination_breakdown=tx.denomination_breakdown_json,
            thermal_lines=lines,
        )
