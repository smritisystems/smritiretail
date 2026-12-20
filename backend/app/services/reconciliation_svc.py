"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-08-23
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="accounting", capability="accounting.reconciliation", role="ADAPTER", canonicalOwner="backend/app/services/unified_ledger.py")
"""

import uuid
import logging
from decimal import Decimal
from datetime import datetime, timezone, date, timedelta
from typing import Dict, Any, List, Optional, Union
from fastapi import HTTPException
from sqlalchemy import select, func, and_, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

logger = logging.getLogger("smriti.unified_ledger")

from ..models.accounting import (
    Account,
    JournalVoucher,
    GeneralLedgerEntry,
    AccountBalanceSnapshot,
    FiscalYear,
    FiscalPeriod,
    BankStatement,
    BankStatementLine,
    CurrencyExchangeRate,
)
from ..models.sales import SalesInvoice, SalesReturn, SalesReturnItem
from ..models.purchase import (
    PurchaseReceipt,
    PurchaseBill,
    PurchaseBillItem,
    Supplier,
    PurchaseJurisdictionConfig,
)
from ..models.tenant import Company
from ..models.payment_ledger import PaymentTransaction, PaymentAllocation
from ..models.inventory import Product, StockAudit
from ..models.profitability import (
    ProductCostValuation,
    TransactionCostSnapshot,
    InvoiceProfitabilityLedger,
)


class ReconciliationMixin:
    """Bank statement reconciliation, outbox ledger dispatch, and FX settlement/revaluation."""

    @classmethod
    async def dispatch_outbox_event(
        cls,
        event: Any,
        session: Optional[AsyncSession] = None
    ) -> Optional[JournalVoucher]:
        """
        Authoritative Transactional Outbox Event Dispatcher Adapter for Unified Accounting Ledger.
        Subscribes to transactional outbox events (SALES_INVOICE_POSTED, PURCHASE_RECEIPT_POSTED,
        PAYMENT_TRANSACTION_POSTED, STOCK_AUDIT_RECONCILED, SHIFT_CLOSED, etc.) and translates
        them into balanced, double-entry General Ledger vouchers.

        Guarantees strict idempotency by verifying prior voucher existence before execution.
        Supports execution both within an existing caller session or in a dedicated per-tenant
        session resolved via the Control Plane registry.
        """
        # 1. Normalize event metadata and payload
        event_type = (
            getattr(event, "event_type", None)
            or (event.get("event_type") if isinstance(event, dict) else "")
            or ""
        ).strip().upper()

        payload = getattr(event, "payload_json", None) or (event.get("payload_json") if isinstance(event, dict) else None)
        if payload is None:
            payload = getattr(event, "payload", None) or (event.get("payload") if isinstance(event, dict) else {})
        if isinstance(payload, str):
            try:
                import json
                payload = json.loads(payload)
            except Exception:
                payload = {}

        company_id = (
            getattr(event, "company_id", None)
            or (event.get("company_id") if isinstance(event, dict) else None)
            or payload.get("company_id")
            or payload.get("company_code")
        )
        branch_id = (
            getattr(event, "branch_id", None)
            or (event.get("branch_id") if isinstance(event, dict) else None)
            or payload.get("branch_id")
        )
        aggregate_type = (
            getattr(event, "aggregate_type", None)
            or (event.get("aggregate_type") if isinstance(event, dict) else None)
            or payload.get("aggregate_type")
            or ""
        ).strip().upper()
        aggregate_id = (
            getattr(event, "aggregate_id", None)
            or (event.get("aggregate_id") if isinstance(event, dict) else None)
            or payload.get("aggregate_id")
        )

        inner_event_type = (
            payload.get("event_type") or payload.get("action") or ""
        ).strip().upper()

        if not company_id:
            logger.warning("[UnifiedLedger] Outbox event missing company_id; cannot dispatch: %s", event)
            return None

        # 2. Worker execution handler
        async def _execute_posting(target_session: AsyncSession) -> Optional[JournalVoucher]:
            # A. Sales Invoice posting
            if (
                event_type in ["SALES_INVOICE_POSTED", "CANONICAL_SALES_INVOICE_POSTED"]
                or inner_event_type in ["CANONICALSALESINVOICEPOSTEDEVENT", "SALES_INVOICE_POSTED"]
                or aggregate_type == "SALES_INVOICE"
            ):
                invoice_id = payload.get("invoice_id") or aggregate_id or payload.get("id")
                if not invoice_id:
                    logger.warning("[UnifiedLedger] Missing invoice_id for SALES_INVOICE_POSTED event: %s", payload)
                    return None
                from .psv_projection import PSVProjectionService
                await PSVProjectionService.project_posted_invoice(
                    session=target_session,
                    invoice_id=str(invoice_id),
                    company_id=str(company_id),
                    branch_id=branch_id,
                )
                return await cls.post_sales_invoice_to_gl(
                    session=target_session,
                    company_id=company_id,
                    invoice_id=str(invoice_id),
                    branch_id=branch_id
                )

            # B. Purchase Receipt posting
            elif (
                event_type in ["PURCHASE_RECEIPT_POSTED", "PURCHASE_RECEIPT_COMPLETED"]
                or inner_event_type in ["PURCHASE_RECEIPT_COMPLETED", "PURCHASE_RECEIPT_POSTED"]
                or aggregate_type == "PURCHASE_RECEIPT"
            ):
                receipt_id = payload.get("receipt_id") or aggregate_id or payload.get("id")
                if not receipt_id and payload.get("receipt_no"):
                    from ..models.purchase import PurchaseReceipt
                    stmt_rcpt = select(PurchaseReceipt).where(
                        PurchaseReceipt.receipt_no == payload["receipt_no"],
                        PurchaseReceipt.company_id == company_id
                    )
                    rcpt_obj = (await target_session.execute(stmt_rcpt)).scalars().first()
                    if rcpt_obj:
                        receipt_id = rcpt_obj.id

                if not receipt_id:
                    logger.warning("[UnifiedLedger] Missing receipt_id for PURCHASE_RECEIPT event: %s", payload)
                    return None
                return await cls.post_purchase_receipt_to_gl(
                    session=target_session,
                    company_id=company_id,
                    receipt_id=str(receipt_id),
                    branch_id=branch_id
                )

            # C. Payment Transaction posting
            elif (
                event_type in ["PAYMENT_TRANSACTION_POSTED", "PAYMENT_PROCESSED", "PAYMENT_SUCCESS"]
                or inner_event_type in ["PAYMENT_TRANSACTION_POSTED", "PAYMENT_PROCESSED"]
                or aggregate_type == "PAYMENT_TRANSACTION"
            ):
                payment_id = payload.get("payment_id") or aggregate_id or payload.get("id")
                if not payment_id:
                    logger.warning("[UnifiedLedger] Missing payment_id for PAYMENT event: %s", payload)
                    return None
                return await cls.post_payment_transaction_to_gl(
                    session=target_session,
                    company_id=company_id,
                    payment_id=str(payment_id),
                    branch_id=branch_id
                )

            # D. Physical Stock Audit posting
            elif (
                event_type in ["STOCK_AUDIT_RECONCILED", "STOCK_AUDIT_POSTED"]
                or inner_event_type in ["STOCK_AUDIT_RECONCILED"]
                or aggregate_type == "STOCK_AUDIT"
            ):
                audit_id = payload.get("audit_id") or aggregate_id or payload.get("id")
                if not audit_id:
                    logger.warning("[UnifiedLedger] Missing audit_id for STOCK_AUDIT event: %s", payload)
                    return None
                return await cls.post_stock_audit_reconciliation_to_gl(
                    session=target_session,
                    company_id=company_id,
                    audit_id=str(audit_id),
                    branch_id=branch_id
                )

            # E. Shift Close / Z-Report posting
            elif (
                event_type in ["SHIFT_CLOSED", "POS_SHIFT_CLOSED"]
                or inner_event_type in ["SHIFT_CLOSED"]
                or aggregate_type in ["SHIFT", "POS_SHIFT"]
            ):
                shift_id = payload.get("shift_id") or aggregate_id or payload.get("id")
                if not shift_id:
                    logger.warning("[UnifiedLedger] Missing shift_id for SHIFT event: %s", payload)
                    return None
                return await cls.post_shift_close_to_gl(
                    session=target_session,
                    company_id=company_id,
                    shift_id=str(shift_id),
                    branch_id=branch_id
                )

            # F. Bank Deposit / Cash Transfer posting
            elif (
                event_type in ["BANK_DEPOSIT_POSTED", "CASH_DEPOSIT_RECORDED", "BANK_DEPOSIT"]
                or inner_event_type in ["BANK_DEPOSIT_POSTED", "CASH_DEPOSIT_RECORDED"]
                or aggregate_type in ["BANK_DEPOSIT", "CASH_DEPOSIT"]
            ):
                amount = payload.get("amount") or payload.get("deposit_amount")
                if amount is None:
                    logger.warning("[UnifiedLedger] Missing amount for BANK_DEPOSIT event: %s", payload)
                    return None
                return await cls.post_bank_deposit_to_gl(
                    session=target_session,
                    company_id=company_id,
                    amount=Decimal(str(amount)),
                    bank_account_code=payload.get("bank_account_code") or "1020",
                    cash_account_code=payload.get("cash_account_code") or "1010",
                    deposit_date=payload.get("deposit_date"),
                    reference_no=payload.get("reference_no") or payload.get("slip_number") or payload.get("ref_no"),
                    reference_doc_id=payload.get("deposit_id") or aggregate_id or payload.get("id"),
                    branch_id=branch_id,
                    narration=payload.get("narration"),
                    created_by=payload.get("created_by"),
                    bank_account_id=payload.get("bank_account_id"),
                    cash_account_id=payload.get("cash_account_id")
                )

            logger.info("[UnifiedLedger] Outbox event '%s' ignored by accounting ledger dispatcher.", event_type)
            return None

        # 3. Session routing
        if session is not None:
            voucher = await _execute_posting(session)
            await session.flush()
            return voucher
        else:
            from ..db.session import resolve_company_database_name, get_company_sessionmaker
            target_db = await resolve_company_database_name(company_id)
            session_factory = get_company_sessionmaker(target_db)
            async with session_factory() as sess:
                voucher = await _execute_posting(sess)
                await sess.commit()
                return voucher

    @classmethod
    async def import_bank_statement(
        cls,
        session: AsyncSession,
        company_id: str,
        bank_account_id: str,
        statement_no: str,
        from_date: date,
        to_date: date,
        opening_balance: Decimal,
        closing_balance: Decimal,
        lines: List[Dict[str, Any]],
        statement_date: Optional[date] = None,
        branch_id: Optional[str] = None
    ) -> BankStatement:
        """
        Ingests a bank statement with discrete transaction lines for automated reconciliation.
        """
        statement = BankStatement(
            id=f"bs_{uuid.uuid4().hex[:12]}",
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            bank_account_id=bank_account_id,
            statement_no=statement_no,
            statement_date=statement_date or date.today(),
            from_date=from_date,
            to_date=to_date,
            opening_balance=opening_balance,
            closing_balance=closing_balance,
            is_reconciled=False
        )
        session.add(statement)
        await session.flush()

        for idx, line in enumerate(lines, start=1):
            t_date = line.get("transaction_date") or date.today()
            v_date = line.get("value_date") or t_date
            dep = Decimal(str(line.get("deposit_amount", 0.00))).quantize(Decimal("0.01"))
            wdr = Decimal(str(line.get("withdrawal_amount", 0.00))).quantize(Decimal("0.01"))

            bs_line = BankStatementLine(
                id=f"bsl_{uuid.uuid4().hex[:12]}",
                uuid=str(uuid.uuid4()),
                company_id=company_id,
                branch_id=branch_id,
                statement_id=statement.id,
                line_number=idx,
                transaction_date=t_date,
                value_date=v_date,
                reference_no=line.get("reference_no"),
                description=line.get("description"),
                deposit_amount=dep,
                withdrawal_amount=wdr,
                balance_after_transaction=line.get("balance_after_transaction"),
                reconciliation_status="UNMATCHED"
            )
            session.add(bs_line)

        await session.flush()
        return statement

    @classmethod
    async def auto_reconcile_bank_statement(
        cls,
        session: AsyncSession,
        company_id: str,
        statement_id: str
    ) -> Dict[str, Any]:
        """
        Performs automated two-way matching between bank statement lines and GL entries.
        Matches by amount and date tolerance (+/- 5 days).
        """
        stmt = select(BankStatement).where(BankStatement.id == statement_id, BankStatement.company_id == company_id).options(selectinload(BankStatement.lines))
        statement = (await session.execute(stmt)).scalar_one_or_none()
        if not statement:
            raise HTTPException(status_code=404, detail=f"Bank statement {statement_id} not found.")

        matched_count = 0
        unmatched_count = 0
        now_utc = datetime.now(timezone.utc)

        # Retrieve already reconciled GL entries to avoid double matching
        reconciled_gle_stmt = select(BankStatementLine.reconciled_gl_entry_id).where(
            BankStatementLine.company_id == company_id,
            BankStatementLine.reconciled_gl_entry_id.isnot(None)
        )
        used_gle_ids = set((await session.execute(reconciled_gle_stmt)).scalars().all())

        for line in statement.lines:
            if line.reconciliation_status in ["AUTO_RECONCILED", "MANUALLY_CLEARED"]:
                matched_count += 1
                continue

            date_min = line.transaction_date - timedelta(days=5)
            date_max = line.transaction_date + timedelta(days=5)

            if line.deposit_amount > Decimal("0.00"):
                # Bank Deposit = Book Debit to Bank Account
                gle_stmt = (
                    select(GeneralLedgerEntry)
                    .where(
                        GeneralLedgerEntry.company_id == company_id,
                        GeneralLedgerEntry.account_id == statement.bank_account_id,
                        GeneralLedgerEntry.debit_amount == line.deposit_amount,
                        GeneralLedgerEntry.entry_date >= date_min,
                        GeneralLedgerEntry.entry_date <= date_max,
                        GeneralLedgerEntry.is_deleted == False
                    )
                )
                candidates = (await session.execute(gle_stmt)).scalars().all()
                match = next((c for c in candidates if c.id not in used_gle_ids), None)

                if match:
                    line.reconciled_gl_entry_id = match.id
                    line.reconciliation_status = "AUTO_RECONCILED"
                    line.cleared_at = now_utc
                    used_gle_ids.add(match.id)
                    matched_count += 1
                else:
                    unmatched_count += 1

            elif line.withdrawal_amount > Decimal("0.00"):
                # Bank Withdrawal = Book Credit to Bank Account
                gle_stmt = (
                    select(GeneralLedgerEntry)
                    .where(
                        GeneralLedgerEntry.company_id == company_id,
                        GeneralLedgerEntry.account_id == statement.bank_account_id,
                        GeneralLedgerEntry.credit_amount == line.withdrawal_amount,
                        GeneralLedgerEntry.entry_date >= date_min,
                        GeneralLedgerEntry.entry_date <= date_max,
                        GeneralLedgerEntry.is_deleted == False
                    )
                )
                candidates = (await session.execute(gle_stmt)).scalars().all()
                match = next((c for c in candidates if c.id not in used_gle_ids), None)

                if match:
                    line.reconciled_gl_entry_id = match.id
                    line.reconciliation_status = "AUTO_RECONCILED"
                    line.cleared_at = now_utc
                    used_gle_ids.add(match.id)
                    matched_count += 1
                else:
                    unmatched_count += 1

        if unmatched_count == 0 and len(statement.lines) > 0:
            statement.is_reconciled = True
            statement.reconciled_at = now_utc

        await session.flush()

        return {
            "statement_id": statement.id,
            "total_lines": len(statement.lines),
            "matched_lines": matched_count,
            "unmatched_lines": unmatched_count,
            "is_fully_reconciled": statement.is_reconciled
        }

    @classmethod
    async def get_bank_reconciliation_statement(
        cls,
        session: AsyncSession,
        company_id: str,
        bank_account_id: str,
        as_of_date: Optional[date] = None
    ) -> Dict[str, Any]:
        """
        Generates an authoritative Bank Reconciliation Statement (BRS).
        Calculates:
            Balance as per Company Books
            + Unpresented Cheques / Withdrawals (credited in books, not in bank)
            - Deposits in Transit / Uncredited (debited in books, not in bank)
            = Reconciled Balance (Compared against Bank Statement Balance)
        """
        cut_off = as_of_date or date.today()

        # 1. Balance as per Books (GL Debits - Credits)
        gl_stmt = (
            select(
                func.coalesce(func.sum(GeneralLedgerEntry.debit_amount), 0).label("book_debit"),
                func.coalesce(func.sum(GeneralLedgerEntry.credit_amount), 0).label("book_credit")
            )
            .where(
                GeneralLedgerEntry.company_id == company_id,
                GeneralLedgerEntry.account_id == bank_account_id,
                GeneralLedgerEntry.entry_date <= cut_off,
                GeneralLedgerEntry.is_deleted == False
            )
        )
        gl_row = (await session.execute(gl_stmt)).one()
        book_debit = Decimal(str(gl_row.book_debit))
        book_credit = Decimal(str(gl_row.book_credit))
        book_balance = (book_debit - book_credit).quantize(Decimal("0.01"))

        # 2. Latest Bank Statement as of cut_off
        bs_stmt = (
            select(BankStatement)
            .where(
                BankStatement.company_id == company_id,
                BankStatement.bank_account_id == bank_account_id,
                BankStatement.to_date <= cut_off
            )
            .order_by(BankStatement.to_date.desc())
            .limit(1)
        )
        statement = (await session.execute(bs_stmt)).scalar_one_or_none()
        bank_statement_balance = Decimal(str(statement.closing_balance if statement else "0.00")).quantize(Decimal("0.01"))

        # 3. Uncredited Deposits (GL debits with no cleared statement line)
        reconciled_subquery = (
            select(BankStatementLine.reconciled_gl_entry_id)
            .where(
                BankStatementLine.company_id == company_id,
                BankStatementLine.reconciliation_status.in_(["AUTO_RECONCILED", "MANUALLY_CLEARED"]),
                BankStatementLine.reconciled_gl_entry_id.isnot(None)
            )
        )

        uncredited_stmt = (
            select(func.coalesce(func.sum(GeneralLedgerEntry.debit_amount), 0))
            .where(
                GeneralLedgerEntry.company_id == company_id,
                GeneralLedgerEntry.account_id == bank_account_id,
                GeneralLedgerEntry.debit_amount > 0,
                GeneralLedgerEntry.entry_date <= cut_off,
                GeneralLedgerEntry.is_deleted == False,
                GeneralLedgerEntry.id.notin_(reconciled_subquery)
            )
        )
        uncredited_deposits = Decimal(str((await session.execute(uncredited_stmt)).scalar() or "0.00")).quantize(Decimal("0.01"))

        # 4. Unpresented Cheques / Withdrawals (GL credits with no cleared statement line)
        unpresented_stmt = (
            select(func.coalesce(func.sum(GeneralLedgerEntry.credit_amount), 0))
            .where(
                GeneralLedgerEntry.company_id == company_id,
                GeneralLedgerEntry.account_id == bank_account_id,
                GeneralLedgerEntry.credit_amount > 0,
                GeneralLedgerEntry.entry_date <= cut_off,
                GeneralLedgerEntry.is_deleted == False,
                GeneralLedgerEntry.id.notin_(reconciled_subquery)
            )
        )
        unpresented_cheques = Decimal(str((await session.execute(unpresented_stmt)).scalar() or "0.00")).quantize(Decimal("0.01"))

        # Reconciled Bank Balance formula:
        # Bank Balance = Book Balance - Uncredited Deposits + Unpresented Cheques
        reconciled_balance = (book_balance - uncredited_deposits + unpresented_cheques).quantize(Decimal("0.01"))
        difference = (bank_statement_balance - reconciled_balance).quantize(Decimal("0.01"))

        return {
            "company_id": company_id,
            "bank_account_id": bank_account_id,
            "as_of_date": cut_off.isoformat(),
            "book_balance": float(book_balance),
            "bank_statement_balance": float(bank_statement_balance),
            "uncredited_deposits": float(uncredited_deposits),
            "unpresented_cheques": float(unpresented_cheques),
            "reconciled_balance": float(reconciled_balance),
            "difference": float(difference),
            "is_balanced": abs(difference) <= Decimal("0.01")
        }

    @classmethod
    async def set_exchange_rate(
        cls,
        session: AsyncSession,
        company_id: str,
        from_currency: str,
        to_currency: str = "INR",
        exchange_rate: Decimal = Decimal("1.000000"),
        effective_date: Optional[date] = None,
        rate_type: str = "SPOT",
        source: str = "MANUAL",
        branch_id: Optional[str] = None
    ) -> CurrencyExchangeRate:
        """
        Upserts an authoritative currency exchange rate.
        Enforces 3-letter ISO codes, currency disparity, valid rate types, and positive bounds.
        """
        eff_date = effective_date or date.today()
        from_curr = cls.validate_currency_code(from_currency)
        to_curr = cls.validate_currency_code(to_currency)

        if from_curr == to_curr:
            raise HTTPException(
                status_code=400,
                detail="SMRITI-GL-011: Exchange rate cannot be defined between identical currencies."
            )

        if rate_type not in ("SPOT", "CLOSING", "AVERAGE", "CUSTOM"):
            raise HTTPException(
                status_code=400,
                detail=f"SMRITI-VAL-003: Invalid rate_type '{rate_type}'. Must be SPOT, CLOSING, AVERAGE, or CUSTOM."
            )

        rate_val = Decimal(str(exchange_rate))
        if rate_val <= 0 or rate_val > Decimal("100000000.000000"):
            raise HTTPException(
                status_code=400,
                detail="SMRITI-GL-008: Currency exchange rate must be strictly positive (> 0) and <= 100,000,000."
            )

        stmt = select(CurrencyExchangeRate).where(
            CurrencyExchangeRate.company_id == company_id,
            CurrencyExchangeRate.from_currency == from_curr,
            CurrencyExchangeRate.to_currency == to_curr,
            CurrencyExchangeRate.effective_date == eff_date,
            CurrencyExchangeRate.rate_type == rate_type,
            CurrencyExchangeRate.is_deleted == False
        )
        existing = (await session.execute(stmt)).scalar_one_or_none()

        if existing:
            existing.exchange_rate = rate_val
            existing.source = source
            await session.flush()
            return existing

        rate_obj = CurrencyExchangeRate(
            id=f"fx_{uuid.uuid4().hex[:12]}",
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            from_currency=from_curr,
            to_currency=to_curr,
            exchange_rate=rate_val,
            effective_date=eff_date,
            rate_type=rate_type,
            source=source
        )
        session.add(rate_obj)
        await session.flush()
        return rate_obj

    @classmethod
    async def get_exchange_rate(
        cls,
        session: AsyncSession,
        company_id: str,
        from_currency: str,
        to_currency: str = "INR",
        as_of_date: Optional[date] = None,
        rate_type: str = "SPOT"
    ) -> Decimal:
        """
        Resolves the most recent applicable exchange rate on or before the given date.
        """
        from_curr = cls.validate_currency_code(from_currency)
        to_curr = cls.validate_currency_code(to_currency)
        if from_curr == to_curr:
            return Decimal("1.000000")

        eff_date = as_of_date or date.today()

        stmt = (
            select(CurrencyExchangeRate.exchange_rate)
            .where(
                CurrencyExchangeRate.company_id == company_id,
                CurrencyExchangeRate.from_currency == from_curr,
                CurrencyExchangeRate.to_currency == to_curr,
                CurrencyExchangeRate.rate_type == rate_type,
                CurrencyExchangeRate.effective_date <= eff_date,
                CurrencyExchangeRate.is_deleted == False
            )
            .order_by(CurrencyExchangeRate.effective_date.desc())
            .limit(1)
        )
        rate = (await session.execute(stmt)).scalar_one_or_none()
        if rate is not None:
            return Decimal(str(rate))

        raise HTTPException(
            status_code=400,
            detail=f"SMRITI-GL-007: No exchange rate configured for currency pair '{from_curr}/{to_curr}' as of {eff_date.isoformat()}."
        )

    @classmethod
    async def reconcile_foreign_settlement_fx(
        cls,
        session: AsyncSession,
        company_id: str,
        invoice_voucher_id: str,
        payment_voucher_id: str,
        settled_foreign_amount: Decimal,
        party_id: Optional[str] = None,
        branch_id: Optional[str] = None,
        created_by: Optional[str] = None
    ) -> Optional[JournalVoucher]:
        """
        Calculates and posts Realized Foreign Exchange Gain / Loss upon foreign invoice settlement.
        Enforces settlement allocation limits, document validation, and idempotency protection.
        """
        foreign_amt = Decimal(str(settled_foreign_amount)).quantize(Decimal("0.01"))
        if foreign_amt <= 0:
            raise HTTPException(status_code=400, detail="SMRITI-VAL-004: Settled foreign amount must be strictly positive.")

        inv_stmt = select(JournalVoucher).where(
            JournalVoucher.id == invoice_voucher_id,
            JournalVoucher.company_id == company_id,
            JournalVoucher.is_deleted == False
        )
        invoice_voucher = (await session.execute(inv_stmt)).scalar_one_or_none()
        if not invoice_voucher:
            raise HTTPException(status_code=404, detail=f"SMRITI-GL-404: Invoice voucher '{invoice_voucher_id}' not found.")

        pay_stmt = select(JournalVoucher).where(
            JournalVoucher.id == payment_voucher_id,
            JournalVoucher.company_id == company_id,
            JournalVoucher.is_deleted == False
        )
        payment_voucher = (await session.execute(pay_stmt)).scalar_one_or_none()
        if not payment_voucher:
            raise HTTPException(status_code=404, detail=f"SMRITI-GL-404: Payment voucher '{payment_voucher_id}' not found.")

        # Currency consistency check
        if invoice_voucher.currency != payment_voucher.currency:
            raise HTTPException(
                status_code=400,
                detail=f"SMRITI-GL-014: Currency mismatch between invoice ({invoice_voucher.currency}) and payment ({payment_voucher.currency}) vouchers."
            )

        # Over-settlement boundary protection
        max_inv_foreign = max(invoice_voucher.total_foreign_debit, invoice_voucher.total_foreign_credit)
        max_pay_foreign = max(payment_voucher.total_foreign_debit, payment_voucher.total_foreign_credit)
        if foreign_amt > max_inv_foreign or foreign_amt > max_pay_foreign:
            raise HTTPException(
                status_code=400,
                detail=f"SMRITI-GL-009: Settled foreign amount ({foreign_amt}) exceeds invoice foreign limit ({max_inv_foreign}) or payment limit ({max_pay_foreign})."
            )

        # Idempotency check: check if realization voucher already posted for this pair
        pair_ref_id = f"{invoice_voucher_id}:{payment_voucher_id}"
        existing_fx_stmt = select(JournalVoucher).where(
            JournalVoucher.company_id == company_id,
            JournalVoucher.voucher_type == "FX_REALIZATION",
            JournalVoucher.reference_doc_id == pair_ref_id,
            JournalVoucher.is_deleted == False
        )
        existing_fx = (await session.execute(existing_fx_stmt)).scalars().all()
        if existing_fx:
            return existing_fx[0]

        booking_rate = Decimal(str(invoice_voucher.exchange_rate))
        settlement_rate = Decimal(str(payment_voucher.exchange_rate))

        booking_base = (foreign_amt * booking_rate).quantize(Decimal("0.01"))
        settlement_base = (foreign_amt * settlement_rate).quantize(Decimal("0.01"))
        fx_diff = (settlement_base - booking_base).quantize(Decimal("0.01"))

        if abs(fx_diff) < Decimal("0.01"):
            return None  # Zero realized difference

        await cls.seed_default_chart_of_accounts(session, company_id, branch_id)
        acc_debtors = await cls.get_account_by_code(session, company_id, "1030")
        acc_creditors = await cls.get_account_by_code(session, company_id, "2010")
        acc_fx_gain = await cls.get_account_by_code(session, company_id, "4030")
        acc_fx_loss = await cls.get_account_by_code(session, company_id, "5050")

        is_sales = invoice_voucher.voucher_type in ("SALES_INVOICE", "JOURNAL") and not invoice_voucher.voucher_type.startswith("PURCHASE")
        lines = []

        if is_sales:
            # Customer / Debtors Settlement
            if fx_diff > 0:
                # Realized Gain: Received more INR => Debit Debtors, Credit FX Gain
                gain_amt = fx_diff
                lines = [
                    {"account_id": acc_debtors.id, "party_id": party_id, "debit_amount": gain_amt, "credit_amount": Decimal("0.00"), "remarks": f"Realized FX Gain on {invoice_voucher.voucher_no}"},
                    {"account_id": acc_fx_gain.id, "debit_amount": Decimal("0.00"), "credit_amount": gain_amt, "remarks": f"Realized FX Gain on {invoice_voucher.voucher_no}"}
                ]
            else:
                # Realized Loss: Received less INR => Debit FX Loss, Credit Debtors
                loss_amt = abs(fx_diff)
                lines = [
                    {"account_id": acc_fx_loss.id, "debit_amount": loss_amt, "credit_amount": Decimal("0.00"), "remarks": f"Realized FX Loss on {invoice_voucher.voucher_no}"},
                    {"account_id": acc_debtors.id, "party_id": party_id, "debit_amount": Decimal("0.00"), "credit_amount": loss_amt, "remarks": f"Realized FX Loss on {invoice_voucher.voucher_no}"}
                ]
        else:
            # Supplier / Creditors Settlement
            if fx_diff < 0:
                # Realized Gain: Paid less INR => Debit Creditors, Credit FX Gain
                gain_amt = abs(fx_diff)
                lines = [
                    {"account_id": acc_creditors.id, "party_id": party_id, "debit_amount": gain_amt, "credit_amount": Decimal("0.00"), "remarks": f"Realized FX Gain on {invoice_voucher.voucher_no}"},
                    {"account_id": acc_fx_gain.id, "debit_amount": Decimal("0.00"), "credit_amount": gain_amt, "remarks": f"Realized FX Gain on {invoice_voucher.voucher_no}"}
                ]
            else:
                # Realized Loss: Paid more INR => Debit FX Loss, Credit Creditors
                loss_amt = fx_diff
                lines = [
                    {"account_id": acc_fx_loss.id, "debit_amount": loss_amt, "credit_amount": Decimal("0.00"), "remarks": f"Realized FX Loss on {invoice_voucher.voucher_no}"},
                    {"account_id": acc_creditors.id, "party_id": party_id, "debit_amount": Decimal("0.00"), "credit_amount": loss_amt, "remarks": f"Realized FX Loss on {invoice_voucher.voucher_no}"}
                ]

        narration = f"Automated Realized FX Settlement Difference for {invoice_voucher.voucher_no} vs {payment_voucher.voucher_no}"
        return await cls.post_journal_voucher(
            session=session,
            company_id=company_id,
            branch_id=branch_id,
            voucher_type="FX_REALIZATION",
            voucher_date=payment_voucher.voucher_date,
            lines=lines,
            reference_doc_type="PAYMENT_SETTLEMENT",
            reference_doc_id=pair_ref_id,
            reference_doc_no=f"FX-SETTLE-{invoice_voucher.voucher_no}-{payment_voucher.voucher_no}",
            narration=narration,
            created_by=created_by or "system_fx_engine"
        )

    @classmethod
    async def calculate_unrealized_fx_revaluation(
        cls,
        session: AsyncSession,
        company_id: str,
        as_of_date: date,
        closing_rates: Dict[str, Decimal],
        branch_id: Optional[str] = None,
        created_by: Optional[str] = None,
        allow_overwrite: bool = False
    ) -> Dict[str, Any]:
        """
        Mark-to-Market (MTM) periodic revaluation of open foreign balances at closing rates.
        Posts unrealized gain/loss to Account 4040 or 5060.
        Enforces fiscal period lockouts and periodic run idempotency.
        """
        await cls.assert_fiscal_period_open(session, company_id, as_of_date)

        # Idempotency check: look for existing revaluation voucher for this company and date
        mtm_ref_no = f"MTM-{company_id}-{as_of_date.isoformat()}"
        existing_stmt = select(JournalVoucher).where(
            JournalVoucher.company_id == company_id,
            JournalVoucher.voucher_type == "FX_UNREALIZED_MTM",
            JournalVoucher.reference_doc_no == mtm_ref_no,
            JournalVoucher.is_deleted == False
        )
        existing_v = (await session.execute(existing_stmt)).scalar_one_or_none()
        if existing_v and not allow_overwrite:
            return {
                "company_id": company_id,
                "as_of_date": as_of_date.isoformat(),
                "total_unrealized_gain": float(existing_v.total_credit),
                "total_unrealized_loss": float(existing_v.total_debit),
                "revaluation_voucher_id": existing_v.id,
                "revaluation_voucher_no": existing_v.voucher_no,
                "is_idempotent_cached": True
            }
        elif existing_v and allow_overwrite:
            existing_v.is_deleted = True
            existing_v.is_posted = False
            await session.flush()

        await cls.seed_default_chart_of_accounts(session, company_id, branch_id)
        acc_debtors = await cls.get_account_by_code(session, company_id, "1030")
        acc_creditors = await cls.get_account_by_code(session, company_id, "2010")
        acc_unrealized_gain = await cls.get_account_by_code(session, company_id, "4040")
        acc_unrealized_loss = await cls.get_account_by_code(session, company_id, "5060")

        # Aggregate foreign currency balances for debtors and creditors
        stmt = (
            select(
                GeneralLedgerEntry.account_id,
                GeneralLedgerEntry.party_id,
                GeneralLedgerEntry.foreign_currency,
                func.sum(GeneralLedgerEntry.foreign_debit_amount - GeneralLedgerEntry.foreign_credit_amount).label("net_foreign"),
                func.sum(GeneralLedgerEntry.debit_amount - GeneralLedgerEntry.credit_amount).label("net_base")
            )
            .where(
                GeneralLedgerEntry.company_id == company_id,
                GeneralLedgerEntry.entry_date <= as_of_date,
                GeneralLedgerEntry.foreign_currency != "INR",
                GeneralLedgerEntry.is_deleted == False,
                GeneralLedgerEntry.account_id.in_([acc_debtors.id, acc_creditors.id])
            )
            .group_by(GeneralLedgerEntry.account_id, GeneralLedgerEntry.party_id, GeneralLedgerEntry.foreign_currency)
        )
        rows = (await session.execute(stmt)).all()

        reval_lines = []
        total_mtm_gain = Decimal("0.00")
        total_mtm_loss = Decimal("0.00")

        for r in rows:
            acc_id = r.account_id
            curr = r.foreign_currency
            net_foreign = Decimal(str(r.net_foreign or 0))
            net_base = Decimal(str(r.net_base or 0))

            if abs(net_foreign) < Decimal("0.01"):
                continue

            closing_rate = closing_rates.get(curr)
            if not closing_rate:
                continue

            closing_rate = Decimal(str(closing_rate))
            revalued_base = (net_foreign * closing_rate).quantize(Decimal("0.01"))
            diff = (revalued_base - net_base).quantize(Decimal("0.01"))

            if abs(diff) < Decimal("0.01"):
                continue

            if acc_id == acc_debtors.id:
                # Debtors asset revaluation
                if diff > 0:
                    # Unrealized Gain: Debit Debtors, Credit Unrealized Gain
                    reval_lines.append({"account_id": acc_debtors.id, "party_id": r.party_id, "debit_amount": diff, "credit_amount": Decimal("0.00")})
                    total_mtm_gain += diff
                else:
                    # Unrealized Loss: Debit Unrealized Loss, Credit Debtors
                    loss_amt = abs(diff)
                    reval_lines.append({"account_id": acc_debtors.id, "party_id": r.party_id, "debit_amount": Decimal("0.00"), "credit_amount": loss_amt})
                    total_mtm_loss += loss_amt
            elif acc_id == acc_creditors.id:
                # Creditors liability revaluation (liability increases when diff < 0)
                if diff < 0:
                    # Unrealized Gain for liability (INR amount owed decreases)
                    gain_amt = abs(diff)
                    reval_lines.append({"account_id": acc_creditors.id, "party_id": r.party_id, "debit_amount": gain_amt, "credit_amount": Decimal("0.00")})
                    total_mtm_gain += gain_amt
                else:
                    # Unrealized Loss for liability (INR amount owed increases)
                    reval_lines.append({"account_id": acc_creditors.id, "party_id": r.party_id, "debit_amount": Decimal("0.00"), "credit_amount": diff})
                    total_mtm_loss += diff

        voucher = None
        if total_mtm_gain > 0 or total_mtm_loss > 0:
            jv_lines = list(reval_lines)
            if total_mtm_gain > 0:
                jv_lines.append({"account_id": acc_unrealized_gain.id, "debit_amount": Decimal("0.00"), "credit_amount": total_mtm_gain})
            if total_mtm_loss > 0:
                jv_lines.append({"account_id": acc_unrealized_loss.id, "debit_amount": total_mtm_loss, "credit_amount": Decimal("0.00")})

            voucher = await cls.post_journal_voucher(
                session=session,
                company_id=company_id,
                branch_id=branch_id,
                voucher_type="FX_UNREALIZED_MTM",
                voucher_date=as_of_date,
                lines=jv_lines,
                reference_doc_type="PERIODIC_REVALUATION",
                reference_doc_no=mtm_ref_no,
                narration=f"Periodic Mark-to-Market FX Revaluation as of {as_of_date.isoformat()}",
                created_by=created_by or "system_mtm_engine"
            )

        return {
            "company_id": company_id,
            "as_of_date": as_of_date.isoformat(),
            "total_unrealized_gain": float(total_mtm_gain),
            "total_unrealized_loss": float(total_mtm_loss),
            "revaluation_voucher_id": voucher.id if voucher else None,
            "revaluation_voucher_no": voucher.voucher_no if voucher else None
        }
