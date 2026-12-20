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
@SmritiCapability(entity="accounting", capability="accounting.trial_balance", role="ADAPTER", canonicalOwner="backend/app/services/unified_ledger.py")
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


class TrialBalanceMixin:
    """Trial Balance, P&L statements, fiscal period snapshots/locks, and vendor statements."""

    @classmethod
    async def get_trial_balance(
        cls,
        session: AsyncSession,
        company_id: str,
        as_of_date: Optional[date] = None
    ) -> Dict[str, Any]:
        """
        Calculates authoritative Trial Balance across all active accounts.
        Asserts total_debits == total_credits.
        """
        filters = [GeneralLedgerEntry.company_id == company_id, GeneralLedgerEntry.is_deleted == False]
        if as_of_date:
            filters.append(GeneralLedgerEntry.entry_date <= as_of_date)

        stmt = (
            select(
                Account.account_code,
                Account.account_name,
                Account.account_type,
                Account.root_type,
                func.coalesce(func.sum(GeneralLedgerEntry.debit_amount), 0).label("total_debit"),
                func.coalesce(func.sum(GeneralLedgerEntry.credit_amount), 0).label("total_credit")
            )
            .join(Account, GeneralLedgerEntry.account_id == Account.id)
            .where(*filters)
            .group_by(Account.id, Account.account_code, Account.account_name, Account.account_type, Account.root_type)
            .order_by(Account.account_code)
        )

        rows = (await session.execute(stmt)).all()

        trial_balance_rows = []
        grand_debit = Decimal("0.00")
        grand_credit = Decimal("0.00")

        for r in rows:
            debit = Decimal(str(r.total_debit))
            credit = Decimal(str(r.total_credit))
            net = debit - credit

            grand_debit += debit
            grand_credit += credit

            trial_balance_rows.append({
                "account_code": r.account_code,
                "account_name": r.account_name,
                "account_type": r.account_type,
                "root_type": r.root_type,
                "total_debit": float(debit),
                "total_credit": float(credit),
                "net_balance": float(net)
            })

        is_balanced = abs(grand_debit - grand_credit) < Decimal("0.001")

        return {
            "company_id": company_id,
            "as_of_date": (as_of_date or date.today()).isoformat(),
            "grand_total_debit": float(grand_debit),
            "grand_total_credit": float(grand_credit),
            "is_balanced": is_balanced,
            "accounts_count": len(trial_balance_rows),
            "accounts": trial_balance_rows
        }

    @classmethod
    async def get_profit_and_loss(
        cls,
        session: AsyncSession,
        company_id: str,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None
    ) -> Dict[str, Any]:
        """
        Calculates authoritative Profit & Loss Statement (Revenue - Expenses = Net Profit).
        """
        filters = [
            GeneralLedgerEntry.company_id == company_id,
            GeneralLedgerEntry.is_deleted == False,
            Account.account_type.in_(["REVENUE", "EXPENSE"])
        ]
        if from_date:
            filters.append(GeneralLedgerEntry.entry_date >= from_date)
        if to_date:
            filters.append(GeneralLedgerEntry.entry_date <= to_date)

        stmt = (
            select(
                Account.account_code,
                Account.account_name,
                Account.account_type,
                func.coalesce(func.sum(GeneralLedgerEntry.debit_amount), 0).label("total_debit"),
                func.coalesce(func.sum(GeneralLedgerEntry.credit_amount), 0).label("total_credit")
            )
            .join(Account, GeneralLedgerEntry.account_id == Account.id)
            .where(*filters)
            .group_by(Account.id, Account.account_code, Account.account_name, Account.account_type)
            .order_by(Account.account_code)
        )

        rows = (await session.execute(stmt)).all()

        revenue_items = []
        expense_items = []
        total_revenue = Decimal("0.00")
        total_expense = Decimal("0.00")

        for r in rows:
            debit = Decimal(str(r.total_debit))
            credit = Decimal(str(r.total_credit))

            if r.account_type == "REVENUE":
                net_revenue = credit - debit
                total_revenue += net_revenue
                revenue_items.append({
                    "account_code": r.account_code,
                    "account_name": r.account_name,
                    "amount": float(net_revenue)
                })
            elif r.account_type == "EXPENSE":
                net_expense = debit - credit
                total_expense += net_expense
                expense_items.append({
                    "account_code": r.account_code,
                    "account_name": r.account_name,
                    "amount": float(net_expense)
                })

        net_profit = total_revenue - total_expense

        return {
            "company_id": company_id,
            "from_date": from_date.isoformat() if from_date else None,
            "to_date": (to_date or date.today()).isoformat(),
            "total_revenue": float(total_revenue),
            "total_expense": float(total_expense),
            "net_profit": float(net_profit),
            "revenue_items": revenue_items,
            "expense_items": expense_items
        }

    @classmethod
    async def generate_period_balance_snapshot(
        cls,
        session: AsyncSession,
        company_id: str,
        period_date: date,
        branch_id: Optional[str] = None
    ) -> List[AccountBalanceSnapshot]:
        """
        Calculates and persists closing account balance snapshots for high-speed reporting.
        """
        await cls.seed_default_chart_of_accounts(session, company_id, branch_id)

        # Get all active accounts
        acc_stmt = select(Account).where(Account.company_id == company_id, Account.is_deleted == False)
        accounts = (await session.execute(acc_stmt)).scalars().all()

        # Aggregated totals as of period_date
        stmt = (
            select(
                GeneralLedgerEntry.account_id,
                func.coalesce(func.sum(GeneralLedgerEntry.debit_amount), 0).label("closing_debit"),
                func.coalesce(func.sum(GeneralLedgerEntry.credit_amount), 0).label("closing_credit")
            )
            .where(
                GeneralLedgerEntry.company_id == company_id,
                GeneralLedgerEntry.is_deleted == False,
                GeneralLedgerEntry.entry_date <= period_date
            )
            .group_by(GeneralLedgerEntry.account_id)
        )
        totals = {r.account_id: (Decimal(str(r.closing_debit)), Decimal(str(r.closing_credit))) for r in (await session.execute(stmt)).all()}

        snapshots: List[AccountBalanceSnapshot] = []

        for acc in accounts:
            closing_debit, closing_credit = totals.get(acc.id, (Decimal("0.00"), Decimal("0.00")))
            net_balance = (closing_debit - closing_credit).quantize(Decimal("0.01"))

            # Check existing snapshot
            snap_stmt = select(AccountBalanceSnapshot).where(
                AccountBalanceSnapshot.company_id == company_id,
                AccountBalanceSnapshot.account_id == acc.id,
                AccountBalanceSnapshot.period_date == period_date
            )
            snapshot = (await session.execute(snap_stmt)).scalar_one_or_none()

            if snapshot:
                snapshot.closing_debit = closing_debit
                snapshot.closing_credit = closing_credit
                snapshot.net_balance = net_balance
            else:
                snapshot = AccountBalanceSnapshot(
                    id=f"snap_{uuid.uuid4().hex[:12]}",
                    uuid=str(uuid.uuid4()),
                    company_id=company_id,
                    branch_id=branch_id,
                    account_id=acc.id,
                    period_date=period_date,
                    opening_debit=Decimal("0.00"),
                    opening_credit=Decimal("0.00"),
                    closing_debit=closing_debit,
                    closing_credit=closing_credit,
                    net_balance=net_balance
                )
                session.add(snapshot)

            snapshots.append(snapshot)

        await session.flush()
        return snapshots

    @classmethod
    async def create_fiscal_year_with_periods(
        cls,
        session: AsyncSession,
        company_id: str,
        start_date: date,
        end_date: date,
        code: Optional[str] = None,
        branch_id: Optional[str] = None
    ) -> FiscalYear:
        """
        Creates an authoritative Financial Year and partitions it into 12 monthly Fiscal Periods.
        """
        fy_code = code or f"FY{start_date.year}-{str(end_date.year)[-2:]}"

        stmt = select(FiscalYear).where(FiscalYear.company_id == company_id, FiscalYear.financial_year_code == fy_code)
        existing = (await session.execute(stmt)).scalar_one_or_none()
        if existing:
            return existing

        fy = FiscalYear(
            id=f"fy_{uuid.uuid4().hex[:12]}",
            uuid=str(uuid.uuid4()),
            company_id=company_id,
            branch_id=branch_id,
            financial_year_code=fy_code,
            start_date=start_date,
            end_date=end_date,
            is_closed=False,
            is_locked=False
        )
        session.add(fy)
        await session.flush()

        # Generate monthly periods
        cur_start = start_date
        month_names = ["April", "May", "June", "July", "August", "September", "October", "November", "December", "January", "February", "March"]

        for i in range(1, 13):
            # Calculate month end
            if cur_start.month == 12:
                next_month = cur_start.replace(year=cur_start.year + 1, month=1, day=1)
            else:
                next_month = cur_start.replace(month=cur_start.month + 1, day=1)
            cur_end = min(next_month - timedelta(days=1), end_date)

            p_name = f"{month_names[i - 1]} {cur_start.year}" if i <= len(month_names) else f"Period {i}"

            period = FiscalPeriod(
                id=f"fp_{uuid.uuid4().hex[:12]}",
                uuid=str(uuid.uuid4()),
                company_id=company_id,
                branch_id=branch_id,
                fiscal_year_id=fy.id,
                period_name=p_name,
                period_number=i,
                start_date=cur_start,
                end_date=cur_end,
                status="OPEN"
            )
            session.add(period)

            cur_start = cur_end + timedelta(days=1)
            if cur_start > end_date:
                break

        await session.flush()
        return fy

    @classmethod
    async def lock_fiscal_period(
        cls,
        session: AsyncSession,
        company_id: str,
        period_id: str,
        lock_status: str = "HARD_LOCKED",
        closed_by: Optional[str] = "admin"
    ) -> FiscalPeriod:
        """
        Transitions a fiscal period to SOFT_CLOSED or HARD_LOCKED to prevent modifications.
        """
        stmt = select(FiscalPeriod).where(FiscalPeriod.id == period_id, FiscalPeriod.company_id == company_id)
        period = (await session.execute(stmt)).scalar_one_or_none()
        if not period:
            raise HTTPException(status_code=404, detail=f"Fiscal period {period_id} not found.")

        period.status = lock_status
        period.closed_at = datetime.now(timezone.utc)
        period.closed_by = closed_by
        await session.flush()
        return period

    @classmethod
    async def get_vendor_statement_of_account(
        cls,
        session: AsyncSession,
        company_id: str,
        supplier_id: str,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        branch_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Generates an authoritative, audit-ready Vendor Statement of Account (Subledger)
        for Account 2010 (Accounts Payable / Sundry Creditors) and Account 2050 (Supplier Advance Liability).
        Computes Opening Balance prior to from_date, detailed chronological transaction lines with
        exact running balance, and closing unallocated advance balances.
        """
        from ..models.supplier_payment import SupplierPayment
        from ..models.party import Party

        await cls.seed_default_chart_of_accounts(session, company_id, branch_id)

        # 1. Fetch Company Info
        comp_stmt = select(Company).where(Company.id == company_id)
        comp = (await session.execute(comp_stmt)).scalar_one_or_none()
        company_name = comp.name if comp else (company_id.upper() or "SMRITI Retail")

        # 2. Fetch Supplier / Party details
        supp_stmt = select(Supplier).where(
            or_(Supplier.id == supplier_id, Supplier.code == supplier_id),
            or_(Supplier.company_id == company_id, Supplier.company_id.is_(None))
        )
        supplier = (await session.execute(supp_stmt)).scalar_one_or_none()

        party_stmt = select(Party).where(
            or_(Party.id == supplier_id, Party.party_code == supplier_id),
            or_(Party.company_id == company_id, Party.company_id.is_(None))
        )
        party = (await session.execute(party_stmt)).scalar_one_or_none()

        if not supplier and not party:
            raise HTTPException(status_code=404, detail=f"Supplier {supplier_id} not found for this company.")

        cand_ids = {supplier_id}
        if supplier:
            cand_ids.add(str(supplier.id))
            if supplier.code:
                cand_ids.add(str(supplier.code))
            if not party and supplier.code:
                party = (await session.execute(
                    select(Party).where(
                        Party.party_code == supplier.code,
                        or_(Party.company_id == company_id, Party.company_id.is_(None))
                    )
                )).scalar_one_or_none()

        if party:
            cand_ids.add(str(party.id))
            if party.party_code:
                cand_ids.add(str(party.party_code))
            if not supplier and party.party_code:
                supplier = (await session.execute(
                    select(Supplier).where(
                        Supplier.code == party.party_code,
                        or_(Supplier.company_id == company_id, Supplier.company_id.is_(None))
                    )
                )).scalar_one_or_none()
                if supplier:
                    cand_ids.add(str(supplier.id))
                    if supplier.code:
                        cand_ids.add(str(supplier.code))

        if supplier:
            supp_dict = {
                "id": supplier.id,
                "code": supplier.code,
                "name": supplier.name,
                "gstin": getattr(supplier, "gstin", None) or getattr(supplier, "gst_number", None),
                "pan": getattr(supplier, "pan", None),
                "email": getattr(supplier, "email", None),
                "phone": getattr(supplier, "phone", None) or getattr(supplier, "mobile", None),
                "address": getattr(supplier, "address", None),
                "payment_terms_days": getattr(supplier, "payment_terms_days", 30) or 30,
            }
        else:
            supp_dict = {
                "id": party.id,
                "code": party.party_code,
                "name": party.legal_name or party.trade_name or "Vendor",
                "gstin": getattr(party, "gstin", None),
                "pan": getattr(party, "pan", None),
                "email": getattr(party, "email", None),
                "phone": getattr(party, "phone", None) or getattr(party, "mobile", None),
                "address": getattr(party, "address_line1", None) or "",
                "payment_terms_days": 30,
            }

        # 3. Get Account 2010 (Accounts Payable)
        acc_creditors = await cls.get_account_by_code(session, company_id, "2010")

        # 4. Opening Balance prior to from_date
        # In Accounts Payable (liability account):
        # Credit increases liability (+), Debit decreases liability (-)
        # Opening AP Balance = sum(credit_amount) - sum(debit_amount)
        opening_balance = Decimal("0.00")
        if from_date:
            opening_stmt = (
                select(
                    func.coalesce(func.sum(GeneralLedgerEntry.credit_amount), Decimal("0.00")).label("prior_credit"),
                    func.coalesce(func.sum(GeneralLedgerEntry.debit_amount), Decimal("0.00")).label("prior_debit"),
                )
                .join(JournalVoucher, GeneralLedgerEntry.voucher_id == JournalVoucher.id)
                .where(
                    GeneralLedgerEntry.company_id == company_id,
                    GeneralLedgerEntry.account_id == acc_creditors.id,
                    GeneralLedgerEntry.party_id.in_(list(cand_ids)),
                    GeneralLedgerEntry.entry_date < from_date,
                    GeneralLedgerEntry.is_deleted == False,
                    JournalVoucher.is_cancelled == False,
                )
            )
            op_res = (await session.execute(opening_stmt)).one()
            opening_balance = (Decimal(str(op_res.prior_credit or 0)) - Decimal(str(op_res.prior_debit or 0))).quantize(Decimal("0.01"))

        # 5. Fetch GL Entries in the reporting period
        date_filters = []
        if from_date:
            date_filters.append(GeneralLedgerEntry.entry_date >= from_date)
        if to_date:
            date_filters.append(GeneralLedgerEntry.entry_date <= to_date)

        entries_stmt = (
            select(
                GeneralLedgerEntry,
                JournalVoucher,
                Account.account_code,
                Account.account_name,
            )
            .join(JournalVoucher, GeneralLedgerEntry.voucher_id == JournalVoucher.id)
            .join(Account, GeneralLedgerEntry.account_id == Account.id)
            .where(
                GeneralLedgerEntry.company_id == company_id,
                GeneralLedgerEntry.party_id.in_(list(cand_ids)),
                GeneralLedgerEntry.account_id == acc_creditors.id,
                GeneralLedgerEntry.is_deleted == False,
                JournalVoucher.is_cancelled == False,
                *date_filters,
            )
            .order_by(
                GeneralLedgerEntry.entry_date.asc(),
                GeneralLedgerEntry.posting_date.asc(),
                GeneralLedgerEntry.id.asc(),
            )
        )
        gl_rows = (await session.execute(entries_stmt)).all()

        lines = []
        running_bal = opening_balance
        total_billed = Decimal("0.00")
        total_paid = Decimal("0.00")
        total_knocked_off = Decimal("0.00")
        total_debit_notes = Decimal("0.00")

        if gl_rows:
            for row in gl_rows:
                entry = row[0]
                voucher = row[1]
                acc_code = row[2]
                acc_name = row[3]

                dr = Decimal(str(entry.debit_amount or 0)).quantize(Decimal("0.01"))
                cr = Decimal(str(entry.credit_amount or 0)).quantize(Decimal("0.01"))
                running_bal = (running_bal + cr - dr).quantize(Decimal("0.01"))

                ref_type = voucher.reference_doc_type or entry.reference_doc_type or voucher.voucher_type
                if cr > Decimal("0.00"):
                    total_billed += cr
                if dr > Decimal("0.00"):
                    if ref_type in ("SUPPLIER_ADVANCE_KNOCKOFF", "SUPPLIER_ADVANCE_BATCH_KNOCKOFF"):
                        total_knocked_off += dr
                    elif ref_type in ("DEBIT_NOTE", "PURCHASE_RETURN"):
                        total_debit_notes += dr
                    else:
                        total_paid += dr

                lines.append({
                    "id": entry.id,
                    "date": entry.entry_date,
                    "voucher_no": voucher.voucher_no,
                    "voucher_type": voucher.voucher_type,
                    "reference_doc_type": ref_type,
                    "reference_doc_no": voucher.reference_doc_no or voucher.reference_doc_id,
                    "account_code": acc_code,
                    "account_name": acc_name,
                    "narration": entry.remarks or voucher.narration,
                    "debit": dr,
                    "credit": cr,
                    "running_balance": running_bal,
                })
        else:
            # Fallback for legacy fixtures / unposted records: construct from PurchaseBill & SupplierPayment
            pb_filters = [
                PurchaseBill.company_id == company_id,
                PurchaseBill.supplier_id.in_(list(cand_ids)),
                PurchaseBill.is_deleted == False,
                PurchaseBill.status != "CANCELLED",
            ]
            if from_date:
                pb_filters.append(PurchaseBill.bill_date >= from_date)
            if to_date:
                pb_filters.append(PurchaseBill.bill_date <= to_date)

            pb_stmt = select(PurchaseBill).where(*pb_filters).order_by(PurchaseBill.bill_date.asc(), PurchaseBill.created_at.asc())
            bills = (await session.execute(pb_stmt)).scalars().all()

            sp_filters = [
                SupplierPayment.company_id == company_id,
                SupplierPayment.supplier_id.in_(list(cand_ids)),
                SupplierPayment.is_deleted == False,
            ]
            if from_date:
                sp_filters.append(SupplierPayment.payment_date >= from_date)
            if to_date:
                sp_filters.append(SupplierPayment.payment_date <= to_date)

            sp_stmt = select(SupplierPayment).where(*sp_filters).order_by(SupplierPayment.payment_date.asc(), SupplierPayment.created_at.asc())
            pays = (await session.execute(sp_stmt)).scalars().all()

            synth_items = []
            for b in bills:
                b_date = b.bill_date or (b.created_at.date() if b.created_at else date.today())
                synth_items.append({
                    "id": f"bill_{b.id}",
                    "date": b_date,
                    "voucher_no": b.bill_no or b.id,
                    "voucher_type": "PURCHASE_BILL",
                    "reference_doc_type": "PURCHASE_BILL",
                    "reference_doc_no": b.bill_no,
                    "account_code": "2010",
                    "account_name": "Accounts Payable / Sundry Creditors",
                    "narration": f"Purchase Bill {b.bill_no or b.id}",
                    "debit": Decimal("0.00"),
                    "credit": Decimal(str(b.total_amount or 0)).quantize(Decimal("0.01")),
                    "sort_date": b_date,
                })
            for p in pays:
                # Exclude advances from standard payment lines in legacy fallback
                if p.notes and "__PAYMENT_TYPE__:ADVANCE" in p.notes:
                    continue
                p_date = p.payment_date or (p.created_at.date() if p.created_at else date.today())
                synth_items.append({
                    "id": f"pay_{p.id}",
                    "date": p_date,
                    "voucher_no": p.reference_no or p.id,
                    "voucher_type": "SUPPLIER_PAYMENT",
                    "reference_doc_type": "SUPPLIER_PAYMENT",
                    "reference_doc_no": p.reference_no,
                    "account_code": "2010",
                    "account_name": "Accounts Payable / Sundry Creditors",
                    "narration": f"Supplier Payment ({p.payment_mode or 'CASH'}) {p.reference_no or p.id}",
                    "debit": Decimal(str(p.amount or 0)).quantize(Decimal("0.01")),
                    "credit": Decimal("0.00"),
                    "sort_date": p_date,
                })

            synth_items.sort(key=lambda x: x["sort_date"])
            for itm in synth_items:
                dr = itm["debit"]
                cr = itm["credit"]
                running_bal = (running_bal + cr - dr).quantize(Decimal("0.01"))
                total_billed += cr
                total_paid += dr
                itm["running_balance"] = running_bal
                del itm["sort_date"]
                lines.append(itm)

        closing_balance = running_bal

        # 6. Fetch Active Unallocated Advance Prepayments (Account 2050)
        import json
        adv_stmt = (
            select(SupplierPayment)
            .where(
                SupplierPayment.company_id == company_id,
                SupplierPayment.supplier_id.in_(list(cand_ids)),
                SupplierPayment.is_deleted == False,
                SupplierPayment.notes.like("%__PAYMENT_TYPE__:ADVANCE%"),
            )
        )
        advances = (await session.execute(adv_stmt)).scalars().all()
        unallocated_adv_total = Decimal("0.00")
        active_advances_count = 0
        for adv in advances:
            adv_amt = Decimal(str(adv.amount or 0))
            allocated_sum = Decimal("0.00")
            if adv.notes and "__ALLOCATIONS__:" in adv.notes:
                try:
                    alloc_str = adv.notes.split("__ALLOCATIONS__:", 1)[1].strip()
                    if alloc_str.startswith("["):
                        end_idx = alloc_str.find("]") + 1
                        if end_idx > 1:
                            alloc_list = json.loads(alloc_str[:end_idx])
                            allocated_sum = sum(Decimal(str(a.get("amount", 0))) for a in alloc_list)
                except Exception:
                    allocated_sum = Decimal("0.00")
            unalloc = max(Decimal("0.00"), adv_amt - allocated_sum).quantize(Decimal("0.01"))
            if unalloc > Decimal("0.00"):
                unallocated_adv_total += unalloc
                active_advances_count += 1

        # 7. Fetch Unpaid Purchase Bills count
        bill_stmt = (
            select(func.count(PurchaseBill.id))
            .where(
                PurchaseBill.company_id == company_id,
                PurchaseBill.supplier_id.in_(list(cand_ids)),
                PurchaseBill.is_deleted == False,
                PurchaseBill.status.notin_(["CANCELLED", "DRAFT", "PAID"]),
                PurchaseBill.paid_amount < PurchaseBill.total_amount,
            )
        )
        unpaid_bills_count = (await session.execute(bill_stmt)).scalar() or 0

        net_payable = max(Decimal("0.00"), closing_balance - unallocated_adv_total).quantize(Decimal("0.01"))
        now_utc = datetime.now(timezone.utc)

        return {
            "company_id": company_id,
            "company_name": company_name,
            "from_date": from_date,
            "to_date": to_date,
            "supplier": supp_dict,
            "summary": {
                "opening_balance": opening_balance,
                "total_billed": total_billed.quantize(Decimal("0.01")),
                "total_paid": total_paid.quantize(Decimal("0.01")),
                "total_knocked_off": total_knocked_off.quantize(Decimal("0.01")),
                "total_debit_notes": total_debit_notes.quantize(Decimal("0.01")),
                "closing_balance": closing_balance,
                "unallocated_advance": unallocated_adv_total.quantize(Decimal("0.01")),
                "net_payable": net_payable,
            },
            "lines": lines,
            "unpaid_bills_count": unpaid_bills_count,
            "active_advances_count": active_advances_count,
            "generated_at": now_utc,
        }

    @classmethod
    async def get_vendor_tds_summary(
        cls,
        session: AsyncSession,
        company_id: str,
        supplier_id: str,
        financial_year: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Retrieves the statutory TDS summary for a vendor across all FY transactions:
        1. Queries Supplier and SupplierProfile for PAN and configured TDS rate/section.
        2. Validates PAN format (Section 206AA penal rate indicator).
        3. Queries Account 2030 (TDS Payable) ledger lines linked to party_id = supplier_id.
        4. Calculates cumulative purchases, cumulative TDS withheld, and threshold monitoring.
        """
        from ..models.party import Party, SupplierProfile
        from .tds_engine import StatutoryTdsEngine

        await cls.seed_default_chart_of_accounts(session, company_id)

        # 1. Fetch Supplier & Universal Party info
        supp_stmt = select(Supplier).where(
            or_(Supplier.id == supplier_id, Supplier.code == supplier_id),
            or_(Supplier.company_id == company_id, Supplier.company_id.is_(None))
        )
        supplier = (await session.execute(supp_stmt)).scalar_one_or_none()

        party_stmt = select(Party).where(
            or_(Party.id == supplier_id, Party.party_code == supplier_id),
            or_(Party.company_id == company_id, Party.company_id.is_(None))
        )
        party = (await session.execute(party_stmt)).scalar_one_or_none()

        if not supplier and not party:
            raise HTTPException(status_code=404, detail=f"Supplier {supplier_id} not found.")

        cand_ids = {supplier_id}
        if supplier:
            cand_ids.add(str(supplier.id))
            if supplier.code:
                cand_ids.add(str(supplier.code))
            if not party and supplier.code:
                party = (await session.execute(
                    select(Party).where(
                        Party.party_code == supplier.code,
                        or_(Party.company_id == company_id, Party.company_id.is_(None))
                    )
                )).scalar_one_or_none()

        if party:
            cand_ids.add(str(party.id))
            if party.party_code:
                cand_ids.add(str(party.party_code))
            if not supplier and party.party_code:
                supplier = (await session.execute(
                    select(Supplier).where(
                        Supplier.code == party.party_code,
                        or_(Supplier.company_id == company_id, Supplier.company_id.is_(None))
                    )
                )).scalar_one_or_none()
                if supplier:
                    cand_ids.add(str(supplier.id))
                    if supplier.code:
                        cand_ids.add(str(supplier.code))

        if supplier:
            supp_name = supplier.name
            supp_code = supplier.code
            gstin = getattr(supplier, "gst_number", None) or getattr(supplier, "gstin", None) or ""
            pan = getattr(supplier, "pan", None) or (gstin[2:12].upper() if len(gstin) >= 12 else None)
        else:
            supp_name = party.legal_name or party.trade_name or "Unknown Supplier"
            supp_code = party.party_code
            gstin = getattr(party, "gstin", None) or ""
            pan = getattr(party, "pan", None) or (gstin[2:12].upper() if len(gstin) >= 12 else None)

        has_valid_pan = StatutoryTdsEngine.is_valid_pan(pan)

        # 2. Fetch SupplierProfile for active TDS section & rate
        prof_stmt = select(SupplierProfile).where(
            SupplierProfile.party_id.in_(list(cand_ids)),
            SupplierProfile.company_id == company_id,
        )
        profile = (await session.execute(prof_stmt)).scalars().first()
        if not profile and supplier:
            party_match_stmt = select(Party).where(
                Party.company_id == company_id,
                or_(Party.party_code == supplier.code, Party.gstin == gstin)
            )
            matched_party = (await session.execute(party_match_stmt)).scalars().first()
            if matched_party:
                prof_stmt2 = select(SupplierProfile).where(
                    SupplierProfile.party_id == matched_party.id,
                    SupplierProfile.company_id == company_id,
                )
                profile = (await session.execute(prof_stmt2)).scalars().first()
        active_section = profile.tds_section if profile and profile.tds_section else "194Q"
        if not has_valid_pan:
            active_rate = Decimal("5.00") if active_section == "194Q" else Decimal("20.00")
        elif profile and profile.tds_rate is not None:
            active_rate = Decimal(str(profile.tds_rate)).quantize(Decimal("0.01"))
        else:
            active_rate = Decimal("0.10") if active_section == "194Q" else Decimal("2.00")

        # 3. Query Account 2030 (TDS Payable) ledger lines
        acc_tds = await cls.get_account_by_code(session, company_id, "2030")
        gl_stmt = (
            select(GeneralLedgerEntry)
            .where(
                GeneralLedgerEntry.company_id == company_id,
                GeneralLedgerEntry.account_id == acc_tds.id,
                GeneralLedgerEntry.party_id.in_(list(cand_ids)),
                GeneralLedgerEntry.is_deleted == False,
            )
        )
        entries = (await session.execute(gl_stmt)).scalars().all()
        total_tds_deducted = Decimal("0.00")
        breakdown: Dict[str, Decimal] = {}

        for ent in entries:
            c_amt = Decimal(str(ent.credit_amount or 0.00))
            d_amt = Decimal(str(ent.debit_amount or 0.00))
            net_entry = c_amt - d_amt
            total_tds_deducted += net_entry
            # Group into breakdown
            sec_key = active_section
            if ent.remarks:
                for s_opt in ["194Q", "194C", "194J", "194H", "194I"]:
                    if s_opt in ent.remarks:
                        sec_key = s_opt
                        break
            breakdown[sec_key] = breakdown.get(sec_key, Decimal("0.00")) + net_entry

        # 4. Cumulative purchases in FY
        bill_stmt = (
            select(func.coalesce(func.sum(PurchaseBill.total_amount), 0))
            .where(
                PurchaseBill.company_id == company_id,
                PurchaseBill.supplier_id.in_(list(cand_ids)),
                PurchaseBill.is_deleted == False,
                PurchaseBill.status.notin_(["DRAFT", "CANCELLED"]),
            )
        )
        total_invoiced_fy = Decimal(str((await session.execute(bill_stmt)).scalar() or 0.00)).quantize(Decimal("0.01"))

        threshold_limit = Decimal("5000000.00")
        threshold_applicable = (active_section == "194Q")
        threshold_exceeded = total_invoiced_fy > threshold_limit if threshold_applicable else False

        return {
            "company_id": company_id,
            "supplier_id": supplier_id,
            "supplier_code": supp_code,
            "supplier_name": supp_name,
            "pan": pan,
            "has_valid_pan": has_valid_pan,
            "active_section": active_section,
            "active_rate": active_rate,
            "total_invoiced_fy": total_invoiced_fy,
            "total_tds_deducted_fy": max(Decimal("0.00"), total_tds_deducted).quantize(Decimal("0.01")),
            "section_breakdown": {k: v.quantize(Decimal("0.01")) for k, v in breakdown.items()},
            "threshold_applicable": threshold_applicable,
            "threshold_limit": threshold_limit,
            "threshold_exceeded": threshold_exceeded,
        }
