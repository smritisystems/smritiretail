"""
Project      : SMRITI Retail OS
Repository   : SMRITIRetailNX
Organization : AITDL NETWORKS

Founders

* Pushpa Devi Jawahar Mallah — Founder & Chairperson
* Jawahar Ramkripal Mallah  — Founder, CEO & Chief Software Architect
* Websites: aitdl.com | erpnbook.com | smritibooks.com

* Version    : 3.17.2 (Branch Multi-Alias Support & Shift Resolution)
* Created    : 2026-07-11
* Modified   : 2026-09-17
* Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
* License    : Proprietary Commercial Software
"""

import uuid
from typing import Optional, List, Dict, Any
from decimal import Decimal
from datetime import datetime, timezone
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from fastapi import HTTPException

from ..models.pos import CashRegister, Shift, ShiftCashTransaction, POSShiftDenominationCount
from ..models.sales import SalesInvoice
from ..api.deps import TenantContext
from ..repositories.pos import CashRegisterRepository, ShiftRepository
from ..schemas.pos import (
    CashRegisterCreate, ShiftOpen, ShiftClose,
    ShiftCashInRequest, ShiftCashDropRequest, ShiftTillExpenseRequest,
    POSCheckoutRequest, POSProfileCreate,
)
from .identity.engine import IdentityEngine


def calculate_tender_reconciliation(
    actual: Optional[Decimal],
    expected: Decimal,
) -> tuple[Optional[Decimal], Optional[Decimal]]:
    if actual is None:
        return None, None
    actual_amount = Decimal(str(actual)).quantize(Decimal("0.01"))
    expected_amount = Decimal(str(expected)).quantize(Decimal("0.01"))
    return actual_amount, (actual_amount - expected_amount).quantize(Decimal("0.01"))



class POSService:
    def __init__(self, db: AsyncSession, tenant: TenantContext):
        self.db = db
        self.tenant = tenant

    # ──────────────────────────────────────────────────────────────
    # Cash Register
    # ──────────────────────────────────────────────────────────────

    async def create_register(self, req: CashRegisterCreate) -> CashRegister:
        reg = CashRegister(
            id=req.id, name=req.name, code=req.code, notes=req.notes,
            cashier=req.cashier, warehouse_id=req.warehouse_id, warehouse=req.warehouse,
            max_cash_limit=req.max_cash_limit,
            alert_threshold_pct=req.alert_threshold_pct,
            is_center_cash=req.is_center_cash,
            is_active=True, is_deleted=False,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(reg)
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
            raise HTTPException(
                status_code=400,
                detail="A cash register with this ID or code already exists. "
                       "Please use a different register code.",
            )
        await self.db.refresh(reg)
        return reg

    async def list_registers(self) -> list[CashRegister]:
        stmt = select(CashRegister).where(
            CashRegister.company_id == self.tenant.company_id,
            CashRegister.is_deleted.is_(False),
        )
        if self.tenant.branch_id:
            stmt = stmt.where(
                (CashRegister.branch_id == self.tenant.branch_id) | (CashRegister.branch_id.is_(None))
            )
        res = await self.db.execute(stmt)
        return res.scalars().all()

    async def get_register(self, register_id: str) -> CashRegister:
        repo = CashRegisterRepository(self.db, self.tenant)
        reg = await repo.get(register_id)
        if not reg:
            raise HTTPException(status_code=404, detail="Cash register not found.")
        return reg

    # ──────────────────────────────────────────────────────────────
    # POS Profile CRUD  (frontend POSProfile ↔ CashRegister)
    # ──────────────────────────────────────────────────────────────

    async def create_profile(self, req: POSProfileCreate) -> CashRegister:
        """Create a CashRegister from the frontend POS profile form."""
        import uuid as _uuid
        # Use provided code or auto-derive a short code
        code = req.code.strip() if getattr(req, "code", None) and req.code.strip() else f"REG-{_uuid.uuid4().hex[:6].upper()}"
        reg = CashRegister(
            id=f"PROF-{_uuid.uuid4().hex[:8].upper()}",
            name=req.name,
            code=code,
            notes=req.notes,
            cashier=req.cashier,
            warehouse_id=req.warehouse_id,
            warehouse=req.warehouse,
            is_locked=req.is_locked or False,
            max_cash_limit=req.max_cash_limit,
            alert_threshold_pct=req.alert_threshold_pct,
            is_center_cash=req.is_center_cash,
            is_active=True,
            is_deleted=False,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(reg)
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
            raise HTTPException(
                status_code=400,
                detail="A profile with this name or code already exists. Please use a different name or code.",
            )
        await self.db.refresh(reg)
        return reg

    async def update_profile(self, register_id: str, req: POSProfileCreate) -> CashRegister:
        """Update an existing CashRegister from the frontend POS profile form."""
        reg = await self.get_register(register_id)
        if req.name:
            reg.name = req.name
        if getattr(req, "code", None) and req.code.strip():
            reg.code = req.code.strip()
        if req.notes is not None:
            reg.notes = req.notes
        if req.cashier is not None:
            reg.cashier = req.cashier
        if getattr(req, "warehouse_id", None) is not None:
            # R-001: Prefer FK column. Also mirror into legacy text for backward compat.
            reg.warehouse_id = req.warehouse_id
            if req.warehouse_id and not getattr(req, "warehouse", None):
                reg.warehouse = req.warehouse_id  # keep legacy in sync if text not explicitly set
        if req.warehouse is not None and not getattr(req, "warehouse_id", None):
            # Legacy path: only write text field when no FK was provided.
            reg.warehouse = req.warehouse
        if req.is_locked is not None:
            reg.is_locked = req.is_locked
        if "max_cash_limit" in getattr(req, "model_fields_set", set()):
            reg.max_cash_limit = req.max_cash_limit
        if req.alert_threshold_pct is not None:
            reg.alert_threshold_pct = req.alert_threshold_pct
        if req.is_center_cash is not None:
            reg.is_center_cash = req.is_center_cash
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
            raise HTTPException(
                status_code=400,
                detail="A profile with this name or code already exists. Please use a different name or code.",
            )
        await self.db.refresh(reg)
        return reg

    async def clone_register(self, register_id: str) -> CashRegister:
        """Clone a CashRegister — copies all fields with a new ID and code."""
        import uuid as _uuid
        src = await self.get_register(register_id)
        clone = CashRegister(
            id=f"PROF-{_uuid.uuid4().hex[:8].upper()}",
            name=f"{src.name} (Copy)",
            code=f"REG-{_uuid.uuid4().hex[:6].upper()}",
            notes=src.notes,
            cashier=src.cashier,
            warehouse=src.warehouse,
            is_locked=False,
            is_active=True,
            is_deleted=False,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(clone)
        await self.db.commit()
        await self.db.refresh(clone)
        return clone

    async def archive_register(self, register_id: str) -> CashRegister:
        """Soft-delete a CashRegister (archive). Sets is_deleted=True, is_active=False."""
        from datetime import datetime, timezone
        reg = await self.get_register(register_id)
        reg.is_deleted = True
        reg.is_active = False
        reg.deleted_at = datetime.now(timezone.utc)
        await self.db.commit()
        await self.db.refresh(reg)
        return reg

    async def toggle_lock_register(self, register_id: str) -> CashRegister:
        """Flip the is_locked state of a CashRegister."""
        reg = await self.get_register(register_id)
        reg.is_locked = not reg.is_locked
        await self.db.commit()
        await self.db.refresh(reg)
        return reg

    def _branch_clause(self, model=Shift):
        if self.tenant.branch_id in ("BR-MAIN-001", "MAIN", "BR-001"):
            return or_(model.branch_id.in_(["BR-MAIN-001", "MAIN", "BR-001"]), model.branch_id.is_(None))
        return or_(model.branch_id == self.tenant.branch_id, model.branch_id.is_(None))

    async def list_shifts(self, register_id: str | None = None, cashier_id: str | None = None) -> list:
        """List all shifts for this tenant (supports App.tsx shifts state)."""
        q = select(Shift).where(
            Shift.company_id == self.tenant.company_id,
            self._branch_clause(Shift),
            Shift.is_deleted.is_(False),
        )
        if register_id:
            q = q.where(Shift.register_id == register_id)
        if cashier_id:
            q = q.where(Shift.cashier_id == cashier_id)
        q = q.order_by(Shift.opened_at.desc()).limit(100)
        res = await self.db.execute(q)
        return res.scalars().all()

    # ──────────────────────────────────────────────────────────────
    # Shift — open
    # ──────────────────────────────────────────────────────────────

    async def get_shift(self, shift_id: str, for_update: bool = False) -> Shift:
        stmt = select(Shift).where(
            Shift.id == shift_id,
            Shift.company_id == self.tenant.company_id,
            self._branch_clause(Shift),
            Shift.is_deleted.is_(False),
        )
        if for_update:
            stmt = stmt.with_for_update()
        res = await self.db.execute(stmt)
        shift = res.scalars().first()
        if not shift:
            raise HTTPException(status_code=404, detail=f"Shift {shift_id} not found.")
        return shift

    async def open_shift(self, req: ShiftOpen, cashier_id: str) -> Shift:
        """
        Open a new shift on a register with row lock concurrency control.
        """
        await self.get_register(req.register_id)

        # Concurrency guard: Lock check for any open shift on this register
        active_stmt = select(Shift).where(
            Shift.register_id == req.register_id,
            Shift.company_id == self.tenant.company_id,
            self._branch_clause(Shift),
            Shift.status == "OPEN",
            Shift.is_deleted.is_(False),
        ).with_for_update()
        active_shift = (await self.db.execute(active_stmt)).scalars().first()
        if active_shift:
            raise HTTPException(
                status_code=400,
                detail="This register already has an open shift. Please close the current shift before opening a new one.",
            )

        if req.opening_balance < Decimal("0.00"):
            raise HTTPException(
                status_code=400,
                detail="Opening balance cannot be negative.",
            )

        tech_id, identity_code = await IdentityEngine.allocate_internal(
            session=self.db,
            entity_type="POS_SHIFT",
            tenant_id=getattr(self.tenant, "tenant_id", None) or self.tenant.company_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            purpose="ENTITY_CREATION",
        )

        shift = Shift(
            id=tech_id,
            identity_code=identity_code,
            register_id=req.register_id,
            cashier_id=cashier_id,
            status="OPEN",
            opened_at=datetime.now(timezone.utc),
            opening_balance=req.opening_balance,
            cash_sales_total=Decimal("0.00"),
            card_sales_total=Decimal("0.00"),
            upi_sales_total=Decimal("0.00"),
            total_sales=Decimal("0.00"),
            total_invoices="0",
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(shift)
        try:
            await self.db.commit()
        except IntegrityError as e:
            await self.db.rollback()
            # Prefer structured constraint identification over fragile error-string parsing.
            # asyncpg / psycopg2 both expose the constraint name via diag or pgcode.
            # PG unique_violation code = '23505'
            is_unique_violation = False
            constraint_name: Optional[str] = None

            orig = getattr(e, "orig", None)
            if orig is not None:
                # asyncpg: orig has .sqlstate or .constraint_name
                pgcode = getattr(orig, "sqlstate", None) or getattr(orig, "pgcode", None)
                if pgcode == "23505":
                    is_unique_violation = True
                # psycopg2 wraps constraint name in diag
                diag = getattr(orig, "diag", None)
                if diag is not None:
                    constraint_name = getattr(diag, "constraint_name", None)
                # asyncpg provides constraint_name directly
                if constraint_name is None:
                    constraint_name = getattr(orig, "constraint_name", None)

            # Fallback: parse constraint name from the error string if driver did not expose it
            if constraint_name is None:
                err_str = str(orig or e).lower()
                if "uq_shifts_active_per_register" in err_str:
                    constraint_name = "uq_shifts_active_per_register"
                elif is_unique_violation and "register_id" in err_str:
                    constraint_name = "uq_shifts_active_per_register"

            if constraint_name == "uq_shifts_active_per_register":
                raise HTTPException(
                    status_code=400,
                    detail="This register already has an open shift. Please close the current shift before opening a new one.",
                )
            raise HTTPException(
                status_code=400,
                detail="A shift with this ID already exists.",
            )
        await self.db.refresh(shift)
        return shift

    # ──────────────────────────────────────────────────────────────
    # Mid-Shift Cash Movements (Cash In, Cash Drop & Till Expense)
    # ──────────────────────────────────────────────────────────────

    async def record_cash_in(
        self,
        shift_id: str,
        req: ShiftCashInRequest,
        requesting_user_id: str,
        requesting_user_role: Optional[str] = None
    ) -> ShiftCashTransaction:
        """
        Record a mid-shift cash injection (till float increase) from vault/safe into drawer.
        Automatically posts a balanced double-entry Journal Voucher:
            Debit: Cash in Hand (1010)
            Credit: Bank / Safe Account (1020 / custom)
        Includes row-level locking (SELECT FOR UPDATE) and payload-bound idempotency deduplication.
        """
        if req.amount <= Decimal("0.00"):
            raise HTTPException(status_code=400, detail="Cash In amount must be strictly greater than zero.")

        # Concurrency row-level lock on shift
        shift = await self.get_shift(shift_id, for_update=True)
        if shift.status != "OPEN":
            raise HTTPException(status_code=400, detail="Cannot record cash in on a closed shift.")

        # Idempotency deduplication — key is always present (schema-validated)
        existing_sct = (await self.db.execute(
            select(ShiftCashTransaction).where(
                ShiftCashTransaction.shift_id == shift_id,
                ShiftCashTransaction.idempotency_key == req.idempotency_key,
                ShiftCashTransaction.company_id == self.tenant.company_id,
                ShiftCashTransaction.is_deleted.is_(False),
            )
        )).scalars().first()
        if existing_sct:
            if (
                existing_sct.amount != req.amount.quantize(Decimal("0.01"))
                or existing_sct.transaction_type != "CASH_IN"
                or existing_sct.reason != req.reason
                or (req.source_account_id and existing_sct.account_id != req.source_account_id)
            ):
                raise HTTPException(
                    status_code=409,
                    detail=f"Idempotency key '{req.idempotency_key}' collision: request fingerprint differs from previous request."
                )
            return existing_sct

        # Strict service-level authorization check: only managers/admins may override default source accounts
        if req.source_account_id and requesting_user_role not in ("MANAGER", "SYSADMIN", "SUPERADMIN"):
            raise HTTPException(
                status_code=403,
                detail="Manager authorization required to specify custom GL source account overrides."
            )

        # ── Cash In Source Balance Policy ──────────────────────────────────────────
        # SMRITI POS Treasury Float Policy (ADR-POS-001):
        #   Cash In is a manager-authorized treasury float injection from a bank or
        #   vault account (e.g. Account 1020 — Bank, or a configured safe account).
        #   Source-account balance validation is deliberately NOT enforced here because:
        #     (a) Treasury float operations are pre-authorized at the manager level
        #         (enforced above via RBAC guard on requesting_user_role).
        #     (b) Source-account liquidity is governed by the accounting department
        #         through the Chart of Accounts and General Ledger, not the POS terminal.
        #     (c) Blocking a float injection due to a transient GL balance discrepancy
        #         would prevent legitimate operations at the point of sale.
        #
        #   The double-entry GL posting (Debit 1010 / Credit source account) creates
        #   the accounting record. Any resulting negative source balance is visible in
        #   the GL trial balance and must be resolved by the accounting team, not the POS.
        #
        #   If a future business requirement mandates source-balance validation,
        #   implement it as a separate manager-override approval workflow, not
        #   an inline POS guard.
        # ──────────────────────────────────────────────────────────────────────────

        from .unified_ledger import UnifiedAccountingLedgerService
        await UnifiedAccountingLedgerService.seed_default_chart_of_accounts(
            self.db, self.tenant.company_id, self.tenant.branch_id
        )

        acc_cash = await UnifiedAccountingLedgerService.get_account_by_code(self.db, self.tenant.company_id, "1010")

        if req.source_account_id:
            acc_source = await UnifiedAccountingLedgerService.get_account_by_id(self.db, self.tenant.company_id, req.source_account_id)
            if not acc_source:
                raise HTTPException(status_code=400, detail=f"Source account {req.source_account_id} not found.")
            if not acc_source.is_active or acc_source.is_deleted:
                raise HTTPException(status_code=400, detail=f"Source account {req.source_account_id} is inactive or disabled.")
            if acc_source.is_group:
                raise HTTPException(status_code=400, detail=f"Source account {req.source_account_id} is a parent group account, not a posting ledger.")
            if acc_source.account_type != "ASSET":
                raise HTTPException(status_code=400, detail=f"Source account must be an Asset/Bank/Vault account, got {acc_source.account_type}.")
            if acc_source.id == acc_cash.id:
                raise HTTPException(status_code=400, detail="Source account cannot be the Cash in Hand drawer account.")
        else:
            acc_source = await UnifiedAccountingLedgerService.get_account_by_code(self.db, self.tenant.company_id, "1020")

        # idempotency_key is guaranteed non-None by schema validation
        sct_id = f"sct-in-{uuid.uuid4().hex[:8]}"
        sct = ShiftCashTransaction(
            id=sct_id,
            uuid=str(uuid.uuid4()),
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            shift_id=shift.id,
            transaction_type="CASH_IN",
            amount=req.amount.quantize(Decimal("0.01")),
            account_id=acc_source.id,
            reason=req.reason,
            performed_by=requesting_user_id,
            created_by=requesting_user_id,
            receipt_ref=req.receipt_ref,
            idempotency_key=req.idempotency_key,
        )
        try:
            self.db.add(sct)
            await self.db.flush()
        except IntegrityError:
            await self.db.rollback()
            # Key is guaranteed present — attempt to recover the conflicting record
            res = await self.db.execute(
                select(ShiftCashTransaction).where(
                    ShiftCashTransaction.shift_id == shift_id,
                    ShiftCashTransaction.idempotency_key == req.idempotency_key,
                    ShiftCashTransaction.company_id == self.tenant.company_id,
                )
            )
            existing = res.scalars().first()
            if existing:
                if (
                    existing.amount != req.amount.quantize(Decimal("0.01"))
                    or existing.transaction_type != "CASH_IN"
                    or existing.reason != req.reason
                    or (req.source_account_id and existing.account_id != req.source_account_id)
                ):
                    raise HTTPException(
                        status_code=409,
                        detail=f"Idempotency key '{req.idempotency_key}' collision: request fingerprint differs from previous request."
                    )
                return existing
            raise HTTPException(status_code=400, detail="Database integrity error during cash movement insertion.")

        lines = [
            {
                "account_id": acc_cash.id,
                "debit_amount": req.amount.quantize(Decimal("0.01")),
                "credit_amount": Decimal("0.00"),
                "remarks": f"Mid-shift cash in to Register {shift.register_id} Shift {shift.id}: {req.reason}"
            },
            {
                "account_id": acc_source.id,
                "debit_amount": Decimal("0.00"),
                "credit_amount": req.amount.quantize(Decimal("0.01")),
                "remarks": f"Cash vault transfer to register {shift.register_id}"
            }
        ]

        voucher = await UnifiedAccountingLedgerService.post_journal_voucher(
            session=self.db,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            voucher_type="CASH_IN",
            voucher_date=datetime.now(timezone.utc).date(),
            lines=lines,
            reference_doc_type="POS_CASH_IN",
            reference_doc_id=sct.id,
            reference_doc_no=f"IN-{shift.id[:8]}",
            narration=f"POS Cash In - {req.reason}",
            created_by=requesting_user_id
        )

        sct.gl_voucher_id = voucher.id
        sct.gl_voucher_no = voucher.voucher_no

        shift.cash_in_total = (Decimal(str(shift.cash_in_total or 0.00)) + req.amount).quantize(Decimal("0.01"))
        shift.modified_at = datetime.now(timezone.utc)

        await self.db.commit()
        await self.db.refresh(sct)
        return sct

    async def record_cash_drop(
        self,
        shift_id: str,
        req: ShiftCashDropRequest,
        requesting_user_id: str,
        requesting_user_role: Optional[str] = None
    ) -> ShiftCashTransaction:
        """
        Record a mid-shift cash drop (till skim) from drawer to safe/bank.
        Automatically posts a balanced double-entry Journal Voucher:
            Debit: Bank / Safe Account (1020 / custom)
            Credit: Cash in Hand (1010)
        Includes row-level locking (SELECT FOR UPDATE) and payload-bound idempotency deduplication.
        """
        if req.amount <= Decimal("0.00"):
            raise HTTPException(status_code=400, detail="Cash drop amount must be strictly greater than zero.")

        # Concurrency row-level lock on shift
        shift = await self.get_shift(shift_id, for_update=True)
        if shift.status != "OPEN":
            raise HTTPException(status_code=400, detail="Cannot record a cash drop on a closed shift.")

        # Idempotency deduplication — key is always present (schema-validated)
        existing_sct = (await self.db.execute(
            select(ShiftCashTransaction).where(
                ShiftCashTransaction.shift_id == shift_id,
                ShiftCashTransaction.idempotency_key == req.idempotency_key,
                ShiftCashTransaction.company_id == self.tenant.company_id,
                ShiftCashTransaction.is_deleted.is_(False),
            )
        )).scalars().first()
        if existing_sct:
            if (
                existing_sct.amount != req.amount.quantize(Decimal("0.01"))
                or existing_sct.transaction_type != "CASH_DROP"
                or existing_sct.reason != req.reason
                or (req.target_account_id and existing_sct.account_id != req.target_account_id)
            ):
                raise HTTPException(
                    status_code=409,
                    detail=f"Idempotency key '{req.idempotency_key}' collision: request fingerprint differs from previous request."
                )
            return existing_sct

        # Strict service-level authorization check: only managers/admins may override default target accounts
        if req.target_account_id and requesting_user_role not in ("MANAGER", "SYSADMIN", "SUPERADMIN"):
            raise HTTPException(
                status_code=403,
                detail="Manager authorization required to specify custom GL target account overrides."
            )

        # Check available cash in drawer under row lock
        invoices_res = await self.db.execute(
            select(func.coalesce(func.sum(SalesInvoice.grand_total), 0)).where(
                SalesInvoice.shift_id == shift_id,
                SalesInvoice.payment_mode == "CASH",
                SalesInvoice.is_deleted.is_(False),
            )
        )
        cash_sales = Decimal(str(invoices_res.scalar() or 0.00))
        available_cash = (
            shift.opening_balance +
            cash_sales +
            Decimal(str(shift.cash_in_total or 0.00)) -
            Decimal(str(shift.cash_drops_total or 0.00)) -
            Decimal(str(shift.till_expenses_total or 0.00))
        )
        if req.amount > available_cash:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient cash in drawer ({available_cash:.2f}) for requested amount ({req.amount:.2f})."
            )

        from .unified_ledger import UnifiedAccountingLedgerService
        await UnifiedAccountingLedgerService.seed_default_chart_of_accounts(
            self.db, self.tenant.company_id, self.tenant.branch_id
        )

        acc_cash = await UnifiedAccountingLedgerService.get_account_by_code(self.db, self.tenant.company_id, "1010")

        if req.target_account_id:
            acc_target = await UnifiedAccountingLedgerService.get_account_by_id(self.db, self.tenant.company_id, req.target_account_id)
            if not acc_target:
                raise HTTPException(status_code=400, detail=f"Target account {req.target_account_id} not found.")
            if not acc_target.is_active or acc_target.is_deleted:
                raise HTTPException(status_code=400, detail=f"Target account {req.target_account_id} is inactive or disabled.")
            if acc_target.is_group:
                raise HTTPException(status_code=400, detail=f"Target account {req.target_account_id} is a parent group account, not a posting ledger.")
            if acc_target.account_type != "ASSET":
                raise HTTPException(status_code=400, detail=f"Target account must be an Asset/Bank/Vault account, got {acc_target.account_type}.")
            if acc_target.id == acc_cash.id:
                raise HTTPException(status_code=400, detail="Target account cannot be the Cash in Hand drawer account.")
        else:
            acc_target = await UnifiedAccountingLedgerService.get_account_by_code(self.db, self.tenant.company_id, "1020")

        # idempotency_key is guaranteed non-None by schema validation
        sct_id = f"sct-drop-{uuid.uuid4().hex[:8]}"
        sct = ShiftCashTransaction(
            id=sct_id,
            uuid=str(uuid.uuid4()),
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            shift_id=shift.id,
            transaction_type="CASH_DROP",
            amount=req.amount.quantize(Decimal("0.01")),
            account_id=acc_target.id,
            reason=req.reason,
            performed_by=requesting_user_id,
            created_by=requesting_user_id,
            receipt_ref=req.receipt_ref,
            idempotency_key=req.idempotency_key,
        )
        try:
            self.db.add(sct)
            await self.db.flush()
        except IntegrityError:
            await self.db.rollback()
            if req.idempotency_key:
                res = await self.db.execute(
                    select(ShiftCashTransaction).where(
                        ShiftCashTransaction.shift_id == shift_id,
                        ShiftCashTransaction.idempotency_key == req.idempotency_key,
                        ShiftCashTransaction.company_id == self.tenant.company_id,
                    )
                )
                existing = res.scalars().first()
                if existing:
                    if (
                        existing.amount != req.amount.quantize(Decimal("0.01"))
                        or existing.transaction_type != "CASH_DROP"
                        or existing.reason != req.reason
                        or (req.target_account_id and existing.account_id != req.target_account_id)
                    ):
                        raise HTTPException(
                            status_code=409,
                            detail=f"Idempotency key '{req.idempotency_key}' collision: request fingerprint differs from previous request."
                        )
                    return existing
            raise HTTPException(status_code=400, detail="Database integrity error during cash movement insertion.")

        lines = [
            {
                "account_id": acc_target.id,
                "debit_amount": req.amount.quantize(Decimal("0.01")),
                "credit_amount": Decimal("0.00"),
                "remarks": f"Mid-shift cash drop from Register {shift.register_id} Shift {shift.id}: {req.reason}"
            },
            {
                "account_id": acc_cash.id,
                "debit_amount": Decimal("0.00"),
                "credit_amount": req.amount.quantize(Decimal("0.01")),
                "remarks": f"Cash drawer transfer on Register {shift.register_id}"
            }
        ]

        voucher = await UnifiedAccountingLedgerService.post_journal_voucher(
            session=self.db,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            voucher_type="CASH_DROP",
            voucher_date=datetime.now(timezone.utc).date(),
            lines=lines,
            reference_doc_type="POS_CASH_DROP",
            reference_doc_id=sct.id,
            reference_doc_no=f"DROP-{shift.id[:8]}",
            narration=f"POS Cash Drop - {req.reason}",
            created_by=requesting_user_id
        )

        sct.gl_voucher_id = voucher.id
        sct.gl_voucher_no = voucher.voucher_no

        shift.cash_drops_total = (Decimal(str(shift.cash_drops_total or 0.00)) + req.amount).quantize(Decimal("0.01"))
        shift.modified_at = datetime.now(timezone.utc)

        await self.db.commit()
        await self.db.refresh(sct)
        return sct

    async def record_till_expense(
        self,
        shift_id: str,
        req: ShiftTillExpenseRequest,
        requesting_user_id: str,
        requesting_user_role: Optional[str] = None
    ) -> ShiftCashTransaction:
        """
        Record a mid-shift petty expense payout from drawer.
        Automatically posts a balanced double-entry Journal Voucher:
            Debit: Expense Account (5000 / custom)
            Credit: Cash in Hand (1010)
        Includes row-level locking (SELECT FOR UPDATE) and payload-bound idempotency deduplication.
        """
        if req.amount <= Decimal("0.00"):
            raise HTTPException(status_code=400, detail="Till expense amount must be strictly greater than zero.")

        # Concurrency row-level lock on shift
        shift = await self.get_shift(shift_id, for_update=True)
        if shift.status != "OPEN":
            raise HTTPException(status_code=400, detail="Cannot record till expense on a closed shift.")

        # Idempotency deduplication — key is always present (schema-validated)
        existing_sct = (await self.db.execute(
            select(ShiftCashTransaction).where(
                ShiftCashTransaction.shift_id == shift_id,
                ShiftCashTransaction.idempotency_key == req.idempotency_key,
                ShiftCashTransaction.company_id == self.tenant.company_id,
                ShiftCashTransaction.is_deleted.is_(False),
            )
        )).scalars().first()
        if existing_sct:
            if (
                existing_sct.amount != req.amount.quantize(Decimal("0.01"))
                or existing_sct.transaction_type != "TILL_EXPENSE"
                or existing_sct.reason != req.reason
                or (req.expense_account_id and existing_sct.account_id != req.expense_account_id)
            ):
                raise HTTPException(
                    status_code=409,
                    detail=f"Idempotency key '{req.idempotency_key}' collision: request fingerprint differs from previous request."
                )
            return existing_sct

        # Strict service-level authorization check: only managers/admins may override default expense accounts
        if req.expense_account_id and requesting_user_role not in ("MANAGER", "SYSADMIN", "SUPERADMIN"):
            raise HTTPException(
                status_code=403,
                detail="Manager authorization required to specify custom GL expense account overrides."
            )

        # Check available cash in drawer under row lock
        invoices_res = await self.db.execute(
            select(func.coalesce(func.sum(SalesInvoice.grand_total), 0)).where(
                SalesInvoice.shift_id == shift_id,
                SalesInvoice.payment_mode == "CASH",
                SalesInvoice.is_deleted.is_(False),
            )
        )
        cash_sales = Decimal(str(invoices_res.scalar() or 0.00))
        available_cash = (
            shift.opening_balance +
            cash_sales +
            Decimal(str(shift.cash_in_total or 0.00)) -
            Decimal(str(shift.cash_drops_total or 0.00)) -
            Decimal(str(shift.till_expenses_total or 0.00))
        )
        if req.amount > available_cash:
            raise HTTPException(
                status_code=400,
                detail=f"Insufficient cash in drawer ({available_cash:.2f}) for requested amount ({req.amount:.2f})."
            )

        from .unified_ledger import UnifiedAccountingLedgerService
        await UnifiedAccountingLedgerService.seed_default_chart_of_accounts(
            self.db, self.tenant.company_id, self.tenant.branch_id
        )

        acc_cash = await UnifiedAccountingLedgerService.get_account_by_code(self.db, self.tenant.company_id, "1010")

        if req.expense_account_id:
            acc_exp = await UnifiedAccountingLedgerService.get_account_by_id(self.db, self.tenant.company_id, req.expense_account_id)
            if not acc_exp:
                raise HTTPException(status_code=400, detail=f"Expense account {req.expense_account_id} not found.")
            if not acc_exp.is_active or acc_exp.is_deleted:
                raise HTTPException(status_code=400, detail=f"Expense account {req.expense_account_id} is inactive or disabled.")
            if acc_exp.is_group:
                raise HTTPException(status_code=400, detail=f"Expense account {req.expense_account_id} is a parent group account, not a posting ledger.")
            if acc_exp.account_type != "EXPENSE" and not acc_exp.account_code.startswith("5"):
                raise HTTPException(status_code=400, detail=f"Expense account must be of type EXPENSE, got {acc_exp.account_type}.")
        else:
            acc_exp = await UnifiedAccountingLedgerService.get_account_by_code(self.db, self.tenant.company_id, "5000")

        # idempotency_key is guaranteed non-None by schema validation
        sct_id = f"sct-exp-{uuid.uuid4().hex[:8]}"
        sct = ShiftCashTransaction(
            id=sct_id,
            uuid=str(uuid.uuid4()),
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            shift_id=shift.id,
            transaction_type="TILL_EXPENSE",
            amount=req.amount.quantize(Decimal("0.01")),
            account_id=acc_exp.id,
            reason=req.reason,
            receipt_ref=req.receipt_ref,
            performed_by=requesting_user_id,
            created_by=requesting_user_id,
            idempotency_key=req.idempotency_key,
        )
        try:
            self.db.add(sct)
            await self.db.flush()
        except IntegrityError:
            await self.db.rollback()
            # Key is guaranteed present — attempt to recover the conflicting record
            res = await self.db.execute(
                select(ShiftCashTransaction).where(
                    ShiftCashTransaction.shift_id == shift_id,
                    ShiftCashTransaction.idempotency_key == req.idempotency_key,
                    ShiftCashTransaction.company_id == self.tenant.company_id,
                )
            )
            existing = res.scalars().first()
            if existing:
                if (
                    existing.amount != req.amount.quantize(Decimal("0.01"))
                    or existing.transaction_type != "TILL_EXPENSE"
                    or existing.reason != req.reason
                    or (req.expense_account_id and existing.account_id != req.expense_account_id)
                ):
                    raise HTTPException(
                        status_code=409,
                        detail=f"Idempotency key '{req.idempotency_key}' collision: request fingerprint differs from previous request."
                    )
                return existing
            raise HTTPException(status_code=400, detail="Database integrity error during cash movement insertion.")

        lines = [
            {
                "account_id": acc_exp.id,
                "debit_amount": req.amount.quantize(Decimal("0.01")),
                "credit_amount": Decimal("0.00"),
                "remarks": f"Mid-shift till expense from Register {shift.register_id} Shift {shift.id}: {req.reason}"
            },
            {
                "account_id": acc_cash.id,
                "debit_amount": Decimal("0.00"),
                "credit_amount": req.amount.quantize(Decimal("0.01")),
                "remarks": f"Cash drawer payout on Register {shift.register_id}"
            }
        ]

        voucher = await UnifiedAccountingLedgerService.post_journal_voucher(
            session=self.db,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            voucher_type="TILL_EXPENSE",
            voucher_date=datetime.now(timezone.utc).date(),
            lines=lines,
            reference_doc_type="POS_TILL_EXPENSE",
            reference_doc_id=sct.id,
            reference_doc_no=f"EXP-{shift.id[:8]}",
            narration=f"POS Till Expense - {req.reason}",
            created_by=requesting_user_id
        )

        sct.gl_voucher_id = voucher.id
        sct.gl_voucher_no = voucher.voucher_no

        shift.till_expenses_total = (Decimal(str(shift.till_expenses_total or 0.00)) + req.amount).quantize(Decimal("0.01"))
        shift.modified_at = datetime.now(timezone.utc)

        await self.db.commit()
        await self.db.refresh(sct)
        return sct

    # ──────────────────────────────────────────────────────────────
    # Shift — close
    # ──────────────────────────────────────────────────────────────

    async def _aggregate_shift_sales(self, shift_id: str) -> dict[str, Any]:
        from ..models.sales import SalesInvoice

        invoices_res = await self.db.execute(
            select(SalesInvoice).where(
                SalesInvoice.shift_id == shift_id,
                SalesInvoice.company_id == self.tenant.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
        )
        invoices = invoices_res.scalars().all()
        invoice_ids = [invoice.id for invoice in invoices]
        tx_by_invoice: Dict[str, List[Any]] = {}
        if invoice_ids:
            from ..models.payment_ledger import PaymentTransaction

            tx_res = await self.db.execute(
                select(PaymentTransaction).where(
                    PaymentTransaction.reference_doc_id.in_(invoice_ids),
                    PaymentTransaction.company_id == self.tenant.company_id,
                    PaymentTransaction.is_deleted.is_(False),
                )
            )
            for transaction in tx_res.scalars().all():
                tx_by_invoice.setdefault(transaction.reference_doc_id, []).append(transaction)

        cash_total = Decimal("0.00")
        card_total = Decimal("0.00")
        upi_total = Decimal("0.00")
        total = Decimal("0.00")
        tax_total = Decimal("0.00")
        discount_total = Decimal("0.00")

        for invoice in invoices:
            grand_total = Decimal(str(invoice.grand_total or 0.00))
            invoice_transactions = tx_by_invoice.get(invoice.id, [])
            if invoice_transactions:
                for transaction in invoice_transactions:
                    amount = Decimal(str(transaction.amount or 0.00))
                    tender_type = (transaction.tender_type or "CASH").upper()
                    if tender_type == "CASH":
                        cash_total += amount
                    elif tender_type in ("CARD", "CREDIT_CARD", "DEBIT_CARD"):
                        card_total += amount
                    elif tender_type in ("UPI", "QR", "NETBANKING"):
                        upi_total += amount
            else:
                payment_mode = (invoice.payment_mode or "CASH").upper()
                if payment_mode == "CASH":
                    cash_total += grand_total
                elif payment_mode in ("CARD", "CREDIT_CARD", "DEBIT_CARD"):
                    card_total += grand_total
                elif payment_mode in ("UPI", "QR", "NETBANKING"):
                    upi_total += grand_total

            total += grand_total
            tax_total += Decimal(str(invoice.tax_total or 0.00))
            discount_total += Decimal(str(invoice.discount_amount or 0.00))

        return {
            "cash_sales_total": cash_total.quantize(Decimal("0.01")),
            "card_sales_total": card_total.quantize(Decimal("0.01")),
            "upi_sales_total": upi_total.quantize(Decimal("0.01")),
            "total_sales": total.quantize(Decimal("0.01")),
            "total_invoices": len(invoices),
            "tax_total": tax_total.quantize(Decimal("0.01")),
            "discount_total": discount_total.quantize(Decimal("0.01")),
        }

    async def close_shift(
        self,
        shift_id: str,
        req: ShiftClose,
        requesting_user_id: str,
        requesting_user_role: Optional[str] = None
    ) -> Shift:
        """
        Close a shift with pessimistic row locking and payload-bound idempotency protection.
        """
        shift = await self.get_shift(shift_id, for_update=True)
        if shift.status == "CLOSED":
            if req.idempotency_key:
                requested_notes = (req.closing_notes or "").strip()
                persisted_notes = (shift.closing_notes or "").strip()
                if req.closing_balance is not None and shift.closing_balance is not None:
                    if req.closing_balance.quantize(Decimal("0.01")) != shift.closing_balance:
                        raise HTTPException(
                            status_code=409,
                            detail="Idempotency key collision: closing payload differs from previously closed shift."
                        )
                if requested_notes and persisted_notes and requested_notes != persisted_notes:
                    raise HTTPException(
                        status_code=409,
                        detail="Idempotency key collision: closing notes differ from previously closed shift."
                    )
                for field_name, requested_value in (
                    ("actual_card_counted", req.actual_card_counted),
                    ("actual_upi_counted", req.actual_upi_counted),
                ):
                    persisted_value = getattr(shift, field_name, None)
                    if (
                        requested_value is not None
                        and persisted_value is not None
                        and requested_value.quantize(Decimal("0.01")) != persisted_value
                    ):
                        raise HTTPException(
                            status_code=409,
                            detail=f"Idempotency key collision: {field_name} differs from the previously closed shift.",
                        )
                return shift
            raise HTTPException(
                status_code=400,
                detail="This shift has already been closed.",
            )

        # Operational Authorization Check:
        # Only the cashier who opened the shift, or a MANAGER/SYSADMIN/SUPERADMIN can close it
        if requesting_user_id != shift.cashier_id and requesting_user_role not in ("MANAGER", "SYSADMIN", "SUPERADMIN"):
            raise HTTPException(
                status_code=403,
                detail="Cashiers are only permitted to close their own shifts. Manager authorization required to close another cashier's shift."
            )

        sales_totals = await self._aggregate_shift_sales(shift_id)
        cash_total = sales_totals["cash_sales_total"]
        card_total = sales_totals["card_sales_total"]
        upi_total = sales_totals["upi_sales_total"]
        total = sales_totals["total_sales"]
        actual_card_counted, card_variance = calculate_tender_reconciliation(
            req.actual_card_counted, card_total
        )
        actual_upi_counted, upi_variance = calculate_tender_reconciliation(
            req.actual_upi_counted, upi_total
        )

        if req.denominations is not None:
            counted_balance = req.denominations.calculate_total()
            closing_balance = counted_balance
        elif req.closing_balance is not None:
            closing_balance = Decimal(str(req.closing_balance)).quantize(Decimal("0.01"))
        else:
            raise HTTPException(
                status_code=400,
                detail="Must provide either closing_balance or physical denomination breakdown."
            )

        # Net expected cash in register:
        # Expected = Opening + Cash Sales + Cash In - Cash Drops - Till Expenses
        expected = (
            shift.opening_balance +
            cash_total +
            Decimal(str(shift.cash_in_total or 0.00)) -
            Decimal(str(shift.cash_drops_total or 0.00)) -
            Decimal(str(shift.till_expenses_total or 0.00))
        ).quantize(Decimal("0.01"))
        variance = (closing_balance - expected).quantize(Decimal("0.01"))
        closing_notes = (req.closing_notes or "").strip()
        if not closing_notes and any(
            tender_variance is not None and abs(tender_variance) >= Decimal("0.01")
            for tender_variance in (variance, card_variance, upi_variance)
        ):
            raise HTTPException(
                status_code=422,
                detail="Add a short explanation for the cash, card, or UPI difference before closing.",
            )

        # Persist physical denomination details only after all closeout checks pass.
        if req.denominations is not None:
            shift.denominations = req.denominations.model_dump(mode="json")

            # Persist historical shift-end denomination breakdown to pos_shift_denomination_counts (Phase 3)
            denom_multiplier_map = {
                "notes_2000": Decimal("2000.00"),
                "notes_500": Decimal("500.00"),
                "notes_200": Decimal("200.00"),
                "notes_100": Decimal("100.00"),
                "notes_50": Decimal("50.00"),
                "notes_20": Decimal("20.00"),
                "notes_10": Decimal("10.00"),
                "notes_5": Decimal("5.00"),
                "notes_2": Decimal("2.00"),
                "notes_1": Decimal("1.00"),
                "coins": Decimal("1.00"),
                "coins_total": Decimal("1.00"),
            }
            for k, val in shift.denominations.items():
                if k not in denom_multiplier_map:
                    continue
                mult = denom_multiplier_map[k]
                try:
                    cnt = int(Decimal(str(val or 0)))
                except Exception:
                    cnt = 0
                if cnt > 0:
                    self.db.add(
                        POSShiftDenominationCount(
                            id=f"sdc-{uuid.uuid4().hex[:12]}",
                            tenant_id=getattr(self.tenant, "tenant_id", None) or getattr(self.tenant, "company_id", "COMP-001"),
                            company_id=getattr(self.tenant, "company_id", None) or getattr(self.tenant, "tenant_id", "COMP-001"),
                            shift_id=shift.id,
                            denomination_value=mult,
                            expected_count=0,
                            actual_count=cnt,
                            expected_amount=Decimal("0.00"),
                            actual_amount=Decimal(str(cnt)) * mult,
                            variance_amount=Decimal(str(cnt)) * mult,
                            reconciled_by=requesting_user_id,
                            reconciled_at=datetime.now(timezone.utc),
                            notes=f"Denomination {k}",
                        )
                    )

        shift.status           = "CLOSED"
        shift.closed_at        = datetime.now(timezone.utc)
        shift.cash_sales_total = cash_total.quantize(Decimal("0.01"))
        shift.card_sales_total = card_total.quantize(Decimal("0.01"))
        shift.upi_sales_total  = upi_total.quantize(Decimal("0.01"))
        shift.total_sales      = total.quantize(Decimal("0.01"))
        shift.total_invoices   = str(sales_totals["total_invoices"])
        shift.closing_balance  = closing_balance
        shift.expected_cash    = expected
        shift.variance         = variance
        shift.actual_card_counted = actual_card_counted
        shift.card_variance       = card_variance
        shift.actual_upi_counted  = actual_upi_counted
        shift.upi_variance        = upi_variance
        shift.closing_notes    = closing_notes or None
        shift.modified_at      = datetime.now(timezone.utc)

        await self.db.flush()

        # Trigger automated double-entry GL balancing voucher for shift close variance
        from .unified_ledger import UnifiedAccountingLedgerService
        await UnifiedAccountingLedgerService.post_shift_close_to_gl(
            session=self.db,
            company_id=self.tenant.company_id,
            shift_id=shift.id,
            branch_id=self.tenant.branch_id,
            created_by=requesting_user_id
        )

        # Stage transactional outbox event for shift close
        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            event_type="SHIFT_CLOSED",
            aggregate_type="SHIFT",
            aggregate_id=shift.id,
            payload={
                "shift_id": shift.id,
                "register_id": shift.register_id,
                "cashier_id": shift.cashier_id,
                "branch_id": self.tenant.branch_id,
                "opening_balance": float(shift.opening_balance or 0),
                "closing_balance": float(shift.closing_balance or 0),
                "expected_cash": float(shift.expected_cash or 0),
                "variance": float(shift.variance or 0),
                "actual_card_counted": (
                    float(shift.actual_card_counted)
                    if shift.actual_card_counted is not None
                    else None
                ),
                "card_variance": (
                    float(shift.card_variance)
                    if shift.card_variance is not None
                    else None
                ),
                "actual_upi_counted": (
                    float(shift.actual_upi_counted)
                    if shift.actual_upi_counted is not None
                    else None
                ),
                "upi_variance": (
                    float(shift.upi_variance)
                    if shift.upi_variance is not None
                    else None
                ),
                "closed_at": shift.closed_at.isoformat() if shift.closed_at else None,
                "closed_by": requesting_user_id
            },
            target_channel="POS_STREAM"
        )

        await self.db.commit()
        await self.db.refresh(shift)
        return shift


    # ──────────────────────────────────────────────────────────────
    # Shift — queries
    # ──────────────────────────────────────────────────────────────

    async def get_active_shift(self, register_id: str) -> Shift:
        """Get the currently open shift for a register."""
        repo = ShiftRepository(self.db, self.tenant)
        shift = await repo.get_active_shift(register_id)
        if not shift:
            raise HTTPException(
                status_code=404,
                detail="No open shift found for this register. "
                       "Please open a shift before processing sales.",
            )
        return shift

    async def get_z_report(
        self,
        shift_id: str,
        requesting_user_id: str | None = None,
        requesting_user_role: str | None = None,
    ) -> dict:
        """
        Generate authoritative Z-Report data for a shift, including sales breakdown,
        cash drops, till expenses, physical denomination counts, cash tender reconciliation,
        and linked General Ledger balancing voucher.
        """
        shift = await self.get_shift(shift_id)
        role = getattr(requesting_user_role, "value", requesting_user_role)
        if role == "CASHIER" and requesting_user_id != shift.cashier_id:
            raise HTTPException(status_code=403, detail="Cashiers can only view their own shift report.")

        sales_totals = await self._aggregate_shift_sales(shift.id)
        cash_drops_total = shift.cash_drops_total or Decimal("0.00")
        till_expenses_total = shift.till_expenses_total or Decimal("0.00")
        cash_in_total = shift.cash_in_total or Decimal("0.00")
        expected_cash = (
            shift.opening_balance
            + sales_totals["cash_sales_total"]
            + cash_in_total
            - cash_drops_total
            - till_expenses_total
        ).quantize(Decimal("0.01"))

        # Look up linked GL journal voucher if any
        from ..models.accounting import JournalVoucher
        stmt = select(JournalVoucher).where(
            JournalVoucher.company_id == self.tenant.company_id,
            JournalVoucher.reference_doc_type == "POS_SHIFT",
            JournalVoucher.reference_doc_id == shift.id,
            JournalVoucher.is_deleted.is_(False)
        )
        voucher = (await self.db.execute(stmt)).scalar_one_or_none()

        # Fetch cash movements
        sct_stmt = select(ShiftCashTransaction).where(
            ShiftCashTransaction.shift_id == shift.id,
            ShiftCashTransaction.company_id == self.tenant.company_id,
            ShiftCashTransaction.is_deleted.is_(False)
        ).order_by(ShiftCashTransaction.created_at.asc())
        cash_movements = (await self.db.execute(sct_stmt)).scalars().all()

        # Fetch per-invoice price-level breakdown for this shift
        # _resolved_price_level is written into rule_snapshots by section 0C of canonical_sales_writer.
        # Invoices created before this feature was added will not have this key — counted as UNKNOWN.
        from sqlalchemy import text as sa_text
        pl_rows = await self.db.execute(sa_text("""
            SELECT
                COALESCE(
                    rule_snapshots->>'_resolved_price_level_effective',
                    'UNKNOWN'
                ) as price_level,
                COUNT(*) as invoice_count,
                COALESCE(SUM(grand_total), 0) as total_value
            FROM sales_invoices
            WHERE shift_id = :sid
              AND company_id = :cid
              AND is_deleted = false
            GROUP BY price_level
            ORDER BY invoice_count DESC
        """), {"sid": shift.id, "cid": self.tenant.company_id})
        price_level_breakdown = {
            row.price_level: {"invoice_count": int(row.invoice_count), "total_value": float(row.total_value)}
            for row in pl_rows.fetchall()
        }

        return {
            "shift_id": shift.id,
            "register_id": shift.register_id,
            "cashier_id": shift.cashier_id,
            "status": shift.status,
            "opened_at": shift.opened_at,
            "closed_at": shift.closed_at,
            "opening_balance": shift.opening_balance,
            "cash_sales_total": sales_totals["cash_sales_total"],
            "card_sales_total": sales_totals["card_sales_total"],
            "upi_sales_total": sales_totals["upi_sales_total"],
            "total_sales": sales_totals["total_sales"],
            "total_invoices": sales_totals["total_invoices"],
            "tax_total": sales_totals["tax_total"],
            "discount_total": sales_totals["discount_total"],
            "cash_drops_total": cash_drops_total,
            "till_expenses_total": till_expenses_total,
            "cash_in_total": cash_in_total,
            "expected_cash": expected_cash,
            "closing_balance": shift.closing_balance or Decimal("0.00"),
            "variance": shift.variance or Decimal("0.00"),
            "actual_card_counted": shift.actual_card_counted,
            "card_variance": shift.card_variance,
            "actual_upi_counted": shift.actual_upi_counted,
            "upi_variance": shift.upi_variance,
            "denominations": shift.denominations,
            "closing_notes": shift.closing_notes,
            "gl_voucher_id": voucher.id if voucher else None,
            "gl_voucher_no": voucher.voucher_no if voucher else None,
            "price_level_breakdown": price_level_breakdown,  # Rec 10: line count by effective price level
            "company_id": shift.company_id,
            "branch_id": shift.branch_id,
            "cash_movements": [
                {
                    "id": m.id,
                    "shift_id": m.shift_id,
                    "transaction_type": m.transaction_type,
                    "amount": m.amount,
                    "account_id": m.account_id,
                    "reason": m.reason,
                    "performed_by": m.performed_by,
                    "gl_voucher_id": m.gl_voucher_id,
                    "gl_voucher_no": m.gl_voucher_no,
                    "receipt_ref": m.receipt_ref,
                    "created_at": m.created_at
                }
                for m in cash_movements
            ]
        }



    # ---------------------------------------------------------------
    # POS Checkout (Phase 1 -- Canonical Dual-Key Write Authority)
    # ---------------------------------------------------------------

    async def pos_checkout(self, req: POSCheckoutRequest) -> dict:
        """
        Process a POS sale with Gate 11C Dual-Key Canonical Write Authority:
        1. Validate shift is OPEN and belongs to this tenant.
        2. Idempotency replay check via CanonicalSalesPostingWriter.
        3. Allocate bill discount to line items.
        4. Build CanonicalPostingRequest with tenders, items, shift, and context.
        5. Delegate to CanonicalSalesPostingWriter.post_sales_transaction(commit=True).
        6. Return {"invoice": SalesInvoice, "shift": Shift, "cached": bool}.
        """
        from ..schemas.canonical_posting import (
            CanonicalPostingRequest,
            CanonicalPostingContext,
            CanonicalPostingLineItem,
            CanonicalTenderItem,
        )
        from .canonical_sales_writer import CanonicalSalesPostingWriter
        from .customer_discount_policy import resolve_customer_discount_policy, validate_customer_discount_policy
        from ..models.sales import SalesInvoice
        from sqlalchemy.orm import selectinload

        # Validate shift with pessimistic row locking to prevent race with shift close.
        shift = await self.get_shift(req.shift_id, for_update=True)
        if shift.status != "OPEN":
            raise HTTPException(
                status_code=400,
                detail="The shift is not open. Please open a shift before processing sales.",
            )

        base_total = sum(item.quantity * item.price for item in req.items)
        bill_discount = Decimal("0.00")
        has_server_promotion = bool(req.promotion_campaign_id or req.promotion_coupon_code or req.promotion_coupon_id)
        if not has_server_promotion and req.bill_discount_val and req.bill_discount_val > 0:
            bill_discount = (
                base_total * req.bill_discount_val / Decimal("100")
                if req.bill_discount_type == "percent"
                else req.bill_discount_val
            ).quantize(Decimal("0.01"))
        bill_discount = min(max(bill_discount, Decimal("0.00")), base_total)

        customer_policy = await resolve_customer_discount_policy(
            self.db,
            req.customer_id,
            self.tenant.company_id,
            self.tenant.branch_id,
        )
        validate_customer_discount_policy(customer_policy, bill_discount, base_total)

        canon_items = []
        for item in req.items:
            # Statutory Price Validation: Unit Rate cannot exceed statutory MRP
            if item.mrp and item.mrp > Decimal("0.00") and item.price > item.mrp:
                raise HTTPException(
                    status_code=400,
                    detail=f"Selling price (₹{item.price:,.2f}) cannot exceed MRP (₹{item.mrp:,.2f}) for item '{item.name}'."
                )
            line_base = item.quantity * item.price
            allocated_discount = (bill_discount * line_base / base_total) if base_total else Decimal("0.00")
            disc_pct = (allocated_discount / line_base * Decimal("100")) if line_base else Decimal("0.00")
            canon_items.append(
                CanonicalPostingLineItem(
                    variant_id=item.variant_id,
                    product_id=item.product_id,
                    code=item.code,
                    name=item.name,
                    quantity=item.quantity,
                    unit_price=item.price,
                    hsn_code=item.hsn_code,
                    gst_rate=item.gst_rate,
                    disc_pct=disc_pct,
                    disc_amt=allocated_discount,
                    is_tax_inclusive=item.is_tax_inclusive,
                    mrp=item.mrp,
                    category=item.category,
                    brand=item.brand,
                    salesperson_id=item.salesperson_id,
                    salesperson_code=getattr(item, "salesperson_code", None),
                    salesperson_name=item.salesperson_name,
                    batch_id=item.batch_id,
                    serial_id=item.serial_id,
                    warehouse_location_id=item.warehouse_location_id,
                    customer_po_line_id=getattr(item, "customer_po_line_id", None),
                    source_line_type=getattr(item, "source_line_type", None),
                    source_line_id=getattr(item, "source_line_id", None),
                )
            )

        pm = (req.payment_mode or "CASH").upper()
        # The canonical writer creates the tender after authoritative promotion,
        # discount, tax, and rounding calculation. Client totals are display-only.
        tenders = []
        if req.tenders:
            total_tender_amt = Decimal("0.00")
            has_wallet_tender = False
            wallet_tender_amt = Decimal("0.00")
            has_loyalty_tender = False
            loyalty_tender_amt = Decimal("0.00")
            for t in req.tenders:
                t_amt = Decimal(str(t.amount)).quantize(Decimal("0.01"))
                if t_amt <= Decimal("0.00"):
                    raise HTTPException(
                        status_code=400,
                        detail=f"Tender amount for mode '{t.tender_type}' must be greater than zero."
                    )
                t_type = t.tender_type.upper()
                if t_type in ("WALLET", "STORE_CREDIT", "CREDIT_NOTE"):
                    has_wallet_tender = True
                    wallet_tender_amt += t_amt
                elif t_type in ("LOYALTY", "LOYALTY_POINTS"):
                    has_loyalty_tender = True
                    loyalty_tender_amt += t_amt
                total_tender_amt += t_amt
                tenders.append(
                    CanonicalTenderItem(
                        tender_type=t_type,
                        amount=t_amt,
                        reference_no=t.reference_no,
                        notes=t.notes,
                    )
                )

            if has_wallet_tender:
                if not req.customer_id:
                    raise HTTPException(
                        status_code=400,
                        detail="Customer identification (customer_id) is mandatory when tendering via STORE_CREDIT / WALLET."
                    )
                wallet_info = await self.get_customer_wallet_balance(req.customer_id)
                avail = wallet_info["available_wallet_balance"]
                if wallet_tender_amt > avail:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Tender amount ₹{wallet_tender_amt:,.2f} exceeds available customer store credit / wallet balance ₹{avail:,.2f}."
                    )

            if has_loyalty_tender:
                if not req.customer_id:
                    raise HTTPException(
                        status_code=400,
                        detail="Customer identification (customer_id) is mandatory when tendering via LOYALTY / LOYALTY_POINTS."
                    )
                loyalty_info = await self.get_customer_loyalty_balance(req.customer_id)
                if not loyalty_info.get("is_enrolled"):
                    raise HTTPException(
                        status_code=400,
                        detail=f"Customer '{req.customer_id}' is not enrolled in the loyalty program."
                    )
                avail_monetary = loyalty_info["available_monetary_value"]
                if loyalty_tender_amt > avail_monetary:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Tender amount ₹{loyalty_tender_amt:,.2f} exceeds available customer loyalty points balance ₹{avail_monetary:,.2f} ({loyalty_info['current_points_balance']:,.2f} pts)."
                    )

            if len(tenders) > 1:
                pm = "SPLIT"
            elif len(tenders) == 1:
                pm = tenders[0].tender_type

        effective_sales_channel = getattr(req, "sales_channel", None) or "POS_RETAIL"
        effective_source_channel = "CUSTOMER_PO" if getattr(req, "customer_po_id", None) else effective_sales_channel

        resolved_warehouse_id = (
            getattr(req, "dispatch_from_location_id", None)
            or getattr(req, "warehouse_id", None)
        )
        canon_req = CanonicalPostingRequest(
            context=CanonicalPostingContext(
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id,
                warehouse_id=getattr(req, "warehouse_id", None) or resolved_warehouse_id or getattr(self.tenant, "warehouse_id", None),
                dispatch_from_location_id=resolved_warehouse_id,
                shift_id=req.shift_id,
                cashier_id=getattr(self.tenant, "user_id", None) or shift.cashier_id,
                source_channel=effective_source_channel,
                sales_channel=effective_sales_channel,
                client_invoice_no=req.invoice_no,
                idempotency_key=req.invoice_no,
                allow_negative_stock=False,
            ),
            customer_id=req.customer_id,
            customer_name=req.customer_name or "Walk-in Customer",
            billing_location_id=req.billing_location_id,
            billing_store_code=req.billing_store_code,
            billing_address=req.billing_address,
            delivery_location_id=req.delivery_location_id,
            delivery_store_code=req.delivery_store_code,
            delivery_gstin=req.delivery_gstin,
            delivery_location_snapshot=req.delivery_location_snapshot,
            shipping_address=req.shipping_address,
            dispatch_from_location_id=resolved_warehouse_id,
            place_of_supply=req.place_of_supply_code,
            payment_mode=pm,
            items=canon_items,
            tenders=tenders,
            customer_po_id=getattr(req, "customer_po_id", None),
            po_reference_no=getattr(req, "customer_po_reference", None) or getattr(req, "customer_po", None),
            source_document_type=getattr(req, "source_document_type", None) or ("CUSTOMER_PO" if getattr(req, "customer_po_id", None) else None),
            source_document_id=getattr(req, "source_document_id", None) or getattr(req, "customer_po_id", None),
            sales_channel=effective_sales_channel,
            promotion_campaign_id=req.promotion_campaign_id,
            promotion_coupon_code=req.promotion_coupon_code,
            promotion_coupon_id=req.promotion_coupon_id,
        )

        canon_result = await CanonicalSalesPostingWriter.post_sales_transaction(
            session=self.db,
            req=canon_req,
            commit=True,
        )

        q_inv = (
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(
                SalesInvoice.id == canon_result.invoice_id,
                SalesInvoice.company_id == self.tenant.company_id,
            )
        )
        res_inv = await self.db.execute(q_inv)
        db_inv = res_inv.scalars().first()

        await self.db.refresh(shift)
        return {"invoice": db_inv, "shift": shift, "cached": canon_result.is_replayed}

    async def get_customer_wallet_balance(self, customer_id: str) -> dict:
        """
        Calculates authoritative available store credit / wallet balance for a customer.
        Reuses the exact P2.5 semantic formula:
        - CREDIT entries: store credit issued (returns, top-ups)
        - DEBIT entries: modern wallet redemption (notes like '%wallet redemption%', wallet reference types, or compound reference_id)
        - Excludes historical credit-sales.
        """
        from ..models.crm import Customer, CustomerCreditLedgerEntry
        from sqlalchemy import case, and_, or_, func

        stmt_cust = select(Customer).where(
            Customer.id == customer_id,
            Customer.company_id == self.tenant.company_id,
            Customer.is_deleted.is_(False),
        )
        cust = (await self.db.execute(stmt_cust)).scalars().first()
        if not cust:
            raise HTTPException(
                status_code=404,
                detail=f"Customer '{customer_id}' not found."
            )

        stmt_credit = select(
            func.coalesce(
                func.sum(
                    case(
                        (CustomerCreditLedgerEntry.entry_type == "CREDIT", CustomerCreditLedgerEntry.amount),
                        (
                            and_(
                                CustomerCreditLedgerEntry.entry_type == "DEBIT",
                                or_(
                                    CustomerCreditLedgerEntry.notes.ilike("%wallet redemption%"),
                                    CustomerCreditLedgerEntry.reference_type.in_(("WALLET_REDEMPTION", "STORE_CREDIT", "WALLET")),
                                    CustomerCreditLedgerEntry.reference_id.like("%:%"),
                                ),
                            ),
                            -CustomerCreditLedgerEntry.amount,
                        ),
                        else_=Decimal("0.00"),
                    )
                ),
                0,
            ),
            func.coalesce(
                func.sum(
                    case(
                        (CustomerCreditLedgerEntry.entry_type == "CREDIT", CustomerCreditLedgerEntry.amount),
                        else_=Decimal("0.00"),
                    )
                ),
                0,
            ),
            func.coalesce(
                func.sum(
                    case(
                        (
                            and_(
                                CustomerCreditLedgerEntry.entry_type == "DEBIT",
                                or_(
                                    CustomerCreditLedgerEntry.notes.ilike("%wallet redemption%"),
                                    CustomerCreditLedgerEntry.reference_type.in_(("WALLET_REDEMPTION", "STORE_CREDIT", "WALLET")),
                                    CustomerCreditLedgerEntry.reference_id.like("%:%"),
                                ),
                            ),
                            CustomerCreditLedgerEntry.amount,
                        ),
                        else_=Decimal("0.00"),
                    )
                ),
                0,
            ),
        ).where(
            CustomerCreditLedgerEntry.customer_id == customer_id,
            CustomerCreditLedgerEntry.company_id == self.tenant.company_id,
            CustomerCreditLedgerEntry.is_deleted.is_(False),
        )
        res_credit = (await self.db.execute(stmt_credit)).first()
        avail = Decimal(str(res_credit[0] or "0.00")).quantize(Decimal("0.01"))
        total_issued = Decimal(str(res_credit[1] or "0.00")).quantize(Decimal("0.01"))
        total_redeemed = Decimal(str(res_credit[2] or "0.00")).quantize(Decimal("0.01"))

        return {
            "customer_id": cust.id,
            "customer_name": cust.name,
            "available_wallet_balance": max(Decimal("0.00"), avail),
            "total_credit_issued": total_issued,
            "total_wallet_redeemed": total_redeemed,
            "credit_limit": getattr(cust, "credit_limit", None),
            "current_outstanding": Decimal(str(cust.outstanding or "0.00")),
        }

    async def get_customer_loyalty_balance(self, customer_id: str) -> dict:
        """
        Calculates authoritative available loyalty points balance and monetary value for a customer.
        """
        from ..models.crm import Customer
        from ..models.loyalty import LoyaltyMember, LoyaltyTier

        stmt_cust = select(Customer).where(
            Customer.id == customer_id,
            Customer.company_id == self.tenant.company_id,
            Customer.is_deleted.is_(False),
        )
        cust = (await self.db.execute(stmt_cust)).scalars().first()
        if not cust:
            raise HTTPException(
                status_code=404,
                detail=f"Customer '{customer_id}' not found."
            )

        stmt_lm = select(LoyaltyMember).where(
            LoyaltyMember.customer_id == customer_id,
            LoyaltyMember.company_id == self.tenant.company_id,
            LoyaltyMember.is_deleted.is_(False),
        )
        lm = (await self.db.execute(stmt_lm)).scalars().first()
        if not lm:
            return {
                "customer_id": cust.id,
                "customer_name": cust.name,
                "is_enrolled": False,
                "member_id": None,
                "card_number": None,
                "current_points_balance": Decimal("0.00"),
                "redemption_ratio": Decimal("1.00"),
                "available_monetary_value": Decimal("0.00"),
                "total_points_earned": Decimal("0.00"),
                "total_points_redeemed": Decimal("0.00"),
            }

        ratio = Decimal("1.00")
        if lm.loyalty_tier_id:
            stmt_tier = select(LoyaltyTier.redemption_ratio).where(
                LoyaltyTier.id == lm.loyalty_tier_id,
                LoyaltyTier.is_deleted.is_(False),
            )
            t_ratio = await self.db.scalar(stmt_tier)
            if t_ratio and Decimal(str(t_ratio)) > 0:
                ratio = Decimal(str(t_ratio))

        pts = Decimal(str(lm.current_points_balance or 0.00)).quantize(Decimal("0.01"))
        monetary_val = (pts * ratio).quantize(Decimal("0.01"))

        return {
            "customer_id": cust.id,
            "customer_name": cust.name,
            "is_enrolled": True,
            "member_id": lm.id,
            "card_number": lm.card_number,
            "current_points_balance": pts,
            "redemption_ratio": ratio,
            "available_monetary_value": max(Decimal("0.00"), monetary_val),
            "total_points_earned": Decimal(str(lm.total_points_earned or 0.00)).quantize(Decimal("0.01")),
            "total_points_redeemed": Decimal(str(lm.total_points_redeemed or 0.00)).quantize(Decimal("0.01")),
        }


