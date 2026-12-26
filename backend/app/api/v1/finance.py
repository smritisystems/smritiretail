"""
Project      : SMRITI Retail OS
Repository   : SMRITIRetailNX
Organization : AITDL NETWORKS

Founders

* Pushpa Devi Jawahar Mallah -- Founder & Chairperson
* Jawahar Ramkripal Mallah   -- Founder, CEO & Chief Software Architect
* Websites: aitdl.com | erpnbook.com | smritibooks.com

* Version    : 3.28.0
* Created    : 2026-08-24
* Modified   : 2026-08-24
* Copyright  : (c) AITDL.com and SMRITIBooks.com. All Rights Reserved.
* License    : Proprietary Commercial Software

Sprint 8b -- Business Ledger parity.
Cash Report endpoints derived from Shoper9 MnuNo 460 gap analysis.
Shoper9 EXE refs: SR203100, SR210600, SR212700, SR212900, SR234400,
                  SR203300, SR203200, SR242900.
"""

from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Optional, Dict
from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import desc

from ...api.deps import get_company_db, get_tenant_context, get_current_user, TenantContext
from ...models.sales import SalesInvoice, SalesReturn
from ...models.pos import CashRegister, Shift, ShiftCashTransaction

router = APIRouter()

# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------

def _build_date_clause(model, from_date, to_date):
    clauses = [model.is_deleted == False]
    if from_date:
        clauses.append(model.date >= from_date)
    if to_date:
        clauses.append(model.date <= to_date)
    return clauses

def _tenant_clauses(model, tenant):
    clauses = []
    if tenant and tenant.company_id:
        clauses.append(
            (model.company_id == tenant.company_id)
            | (model.company_id.is_(None))
        )
    if tenant and tenant.branch_id:
        clauses.append(
            (model.branch_id == tenant.branch_id) | (model.branch_id.is_(None))
        )
    return clauses


# ---------------------------------------------------------------------------
# RPT-FIN-001: Cash Transaction Report  (Shoper9: SR203100.EXE MnuNo 460/461)
# GET /api/v1/finance/cash-transactions
# ---------------------------------------------------------------------------

@router.get("/cash-transactions")
async def cash_transactions(
    from_date: Optional[date] = Query(default=None, description="Start date YYYY-MM-DD"),
    to_date:   Optional[date] = Query(default=None, description="End date YYYY-MM-DD"),
    payment_mode: Optional[str] = Query(default=None, description="CASH / CARD / UPI / CREDIT"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-FIN-001 -- Cash Transaction Report (Shoper9: SR203100.EXE).
    All cash-mode invoice transactions for the period with payment breakdown.
    MnuNo 460/461.
    """
    clauses = _build_date_clause(SalesInvoice, from_date, to_date)
    clauses += _tenant_clauses(SalesInvoice, tenant)
    if payment_mode:
        clauses.append(SalesInvoice.payment_mode.ilike(f"%{payment_mode}%"))

    res = await db.execute(
        select(SalesInvoice).where(*clauses).order_by(SalesInvoice.date)
    )
    invoices = res.scalars().all()

    lines = []
    by_mode: Dict[str, Decimal] = {}
    total = Decimal(0)

    for inv in invoices:
        net = Decimal(str(
            getattr(inv, "net_amount", None) or
            getattr(inv, "grand_total", None) or
            getattr(inv, "total_amount", "0") or "0"
        ))
        pm = (getattr(inv, "payment_mode", None) or "CASH").upper()
        total += net
        by_mode[pm] = by_mode.get(pm, Decimal(0)) + net
        lines.append({
            "invoice_id":     inv.id,
            "invoice_number": getattr(inv, "invoice_no", None) or inv.id,
            "date":           str(getattr(inv, "date", "") or ""),
            "payment_mode":   pm,
            "cashier":        getattr(inv, "salesperson_name", None) or getattr(inv, "cashier_name", "") or "Counter",
            "customer":       getattr(inv, "customer_name", None) or "Walk-in",
            "net_amount":     float(net),
        })

    return {
        "report_id":      "RPT-FIN-001",
        "sh9_exe":        "SR203100",
        "from_date":      str(from_date or ""),
        "to_date":        str(to_date or ""),
        "total_records":  len(lines),
        "total_amount":   float(total),
        "by_payment_mode": {k: float(v) for k, v in by_mode.items()},
        "lines":          lines,
    }


# ---------------------------------------------------------------------------
# RPT-FIN-002: Counter-wise Details  (Shoper9: SR210600.EXE MnuNo 460/464)
# GET /api/v1/finance/counter-wise
# ---------------------------------------------------------------------------

@router.get("/counter-wise")
async def counter_wise_details(
    from_date: Optional[date] = Query(default=None, description="Start date YYYY-MM-DD"),
    to_date:   Optional[date] = Query(default=None, description="End date YYYY-MM-DD"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-FIN-002 -- Counter-wise Details (Shoper9: SR210600.EXE).
    Sales aggregated by POS register/counter.
    MnuNo 460/464.
    """
    clauses = _build_date_clause(SalesInvoice, from_date, to_date)
    clauses += _tenant_clauses(SalesInvoice, tenant)

    res = await db.execute(
        select(SalesInvoice).where(*clauses).order_by(SalesInvoice.date)
    )
    invoices = res.scalars().all()

    by_counter: Dict[str, dict] = {}
    for inv in invoices:
        counter = (
            getattr(inv, "register_id", None) or
            getattr(inv, "pos_register", None) or
            getattr(inv, "counter_id", None) or "MAIN"
        )
        net = Decimal(str(
            getattr(inv, "net_amount", None) or
            getattr(inv, "grand_total", "0") or "0"
        ))
        if counter not in by_counter:
            by_counter[counter] = {"bills": 0, "total": Decimal(0), "cash": Decimal(0), "card": Decimal(0)}
        pm = (getattr(inv, "payment_mode", None) or "CASH").upper()
        by_counter[counter]["bills"] += 1
        by_counter[counter]["total"] += net
        if "CARD" in pm:
            by_counter[counter]["card"] += net
        else:
            by_counter[counter]["cash"] += net

    counters = [
        {
            "counter_id":    k,
            "bills":         d["bills"],
            "total_sales":   float(d["total"]),
            "cash_sales":    float(d["cash"]),
            "card_sales":    float(d["card"]),
            "avg_ticket":    float(d["total"] / d["bills"]) if d["bills"] > 0 else 0.0,
        }
        for k, d in sorted(by_counter.items(), key=lambda x: -x[1]["total"])
    ]

    return {
        "report_id":    "RPT-FIN-002",
        "sh9_exe":      "SR210600",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "total_counters": len(counters),
        "counters":     counters,
        "lines":        counters,
    }


# ---------------------------------------------------------------------------
# RPT-FIN-003: Credit Note Status  (Shoper9: SR212700.EXE MnuNo 460/465)
# GET /api/v1/finance/credit-note-status
# ---------------------------------------------------------------------------

@router.get("/credit-note-status")
async def credit_note_status(
    from_date: Optional[date] = Query(default=None, description="Start date YYYY-MM-DD"),
    to_date:   Optional[date] = Query(default=None, description="End date YYYY-MM-DD"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-FIN-003 -- Credit Note Status (Shoper9: SR212700.EXE).
    All sales returns / credit notes issued in the period.
    MnuNo 460/465.
    """
    clauses = [SalesReturn.is_deleted == False, SalesReturn.status != "CANCELLED"]
    clauses += _tenant_clauses(SalesReturn, tenant)
    if from_date:
        clauses.append(SalesReturn.date >= from_date)
    if to_date:
        clauses.append(SalesReturn.date <= to_date)

    res = await db.execute(
        select(SalesReturn, SalesInvoice.customer_name)
        .outerjoin(SalesInvoice, SalesReturn.original_invoice_id == SalesInvoice.id)
        .where(*clauses)
        .order_by(desc(SalesReturn.date))
    )
    notes = res.all()

    total_issued = Decimal(0)
    total_utilised = Decimal(0)
    lines = []
    for n, inv_customer_name in notes:
        amt = Decimal(str(getattr(n, "grand_total", 0) or 0))
        st_upper = str(getattr(n, "status", "") or "").upper()
        refunded = amt if st_upper in ("COMPLETED", "SETTLED", "APPROVED", "SUBMITTED") else Decimal(0)
        bal = max(Decimal(0), amt - refunded)
        total_issued += amt
        total_utilised += refunded
        lines.append({
            "credit_note_number": getattr(n, "credit_note_number", None) or getattr(n, "return_no", None) or n.id,
            "return_no":          getattr(n, "return_no", None) or n.id,
            "date":               str(getattr(n, "date", "") or ""),
            "customer":           inv_customer_name or "Walk-in",
            "reason":             getattr(n, "reason", None) or "",
            "amount_issued":      float(amt),
            "amount_utilised":    float(refunded),
            "balance":            float(bal),
            "status":             "OPEN" if bal > 0 else "SETTLED",
        })

    return {
        "report_id":       "RPT-FIN-003",
        "sh9_exe":         "SR212700",
        "from_date":       str(from_date or ""),
        "to_date":         str(to_date or ""),
        "total_notes":     len(lines),
        "total_issued":    float(total_issued),
        "total_utilised":  float(total_utilised),
        "total_balance":   float(total_issued - total_utilised),
        "lines":           lines,
    }


# ---------------------------------------------------------------------------
# RPT-FIN-004: Counter Summary across Cashiers  (Shoper9: SR212900.EXE MnuNo 460/466)
# GET /api/v1/finance/counter-summary
# ---------------------------------------------------------------------------

@router.get("/counter-summary")
async def counter_summary(
    report_date: Optional[date] = Query(default=None, description="Report date YYYY-MM-DD"),
    from_date:   Optional[date] = Query(default=None),
    to_date:     Optional[date] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-FIN-004 -- Counter Summary across Cashiers (Shoper9: SR212900.EXE).
    Per-cashier/salesperson aggregated sales.
    MnuNo 460/466.
    """
    clauses = [SalesInvoice.is_deleted == False, SalesInvoice.status != "CANCELLED"]
    clauses += _tenant_clauses(SalesInvoice, tenant)
    if report_date:
        clauses.append(SalesInvoice.date == report_date)
    else:
        if from_date:
            clauses.append(SalesInvoice.date >= from_date)
        if to_date:
            clauses.append(SalesInvoice.date <= to_date)

    res = await db.execute(select(SalesInvoice).where(*clauses))
    invoices = res.scalars().all()

    by_cashier: Dict[str, dict] = {}
    for inv in invoices:
        cashier = (
            getattr(inv, "salesperson_name", None) or
            getattr(inv, "created_by", None) or "Counter Staff"
        )
        counter = getattr(inv, "counter_id", None) or getattr(inv, "terminal_id", None) or "MAIN"
        key = f"{counter}:{cashier}"
        net = Decimal(str(
            getattr(inv, "net_amount", None) or
            getattr(inv, "grand_total", "0") or "0"
        ))
        disc = Decimal(str(getattr(inv, "discount_amount", None) or "0"))
        pm = (getattr(inv, "payment_mode", None) or "CASH").upper()
        if key not in by_cashier:
            by_cashier[key] = {
                "cashier": cashier, "counter": counter,
                "bills": 0, "total": Decimal(0), "discount": Decimal(0),
                "cash": Decimal(0), "card": Decimal(0), "upi": Decimal(0), "credit": Decimal(0),
            }
        by_cashier[key]["bills"] += 1
        by_cashier[key]["total"] += net
        by_cashier[key]["discount"] += disc
        if "CARD" in pm:
            by_cashier[key]["card"] += net
        elif "UPI" in pm:
            by_cashier[key]["upi"] += net
        elif "CREDIT" in pm:
            by_cashier[key]["credit"] += net
        else:
            by_cashier[key]["cash"] += net

    summary = [
        {
            "counter_id":     d["counter"],
            "cashier_name":   d["cashier"],
            "bills_handled":  d["bills"],
            "cash_sales":     float(d["cash"]),
            "card_sales":     float(d["card"]),
            "upi_sales":      float(d["upi"]),
            "credit_sales":   float(d["credit"]),
            "total_discount": float(d["discount"]),
            "total_sales":    float(d["total"]),
            "avg_ticket":     round(float(d["total"] / d["bills"]), 2) if d["bills"] > 0 else 0.0,
        }
        for d in sorted(by_cashier.values(), key=lambda x: -x["total"])
    ]

    return {
        "report_id":      "RPT-FIN-004",
        "sh9_exe":        "SR212900",
        "report_date":    str(report_date or ""),
        "from_date":      str(from_date or ""),
        "to_date":        str(to_date or ""),
        "total_cashiers": len(summary),
        "grand_total":    float(sum(Decimal(str(s["total_sales"])) for s in summary)),
        "summary":        summary,
        "lines":          summary,
    }


# ---------------------------------------------------------------------------
# RPT-FIN-005: Advance Receipt Status  (Shoper9: SR234400.EXE MnuNo 460/467)
# GET /api/v1/finance/advance-receipts
# ---------------------------------------------------------------------------

@router.get("/advance-receipts")
async def advance_receipt_status(
    from_date: Optional[date] = Query(default=None, description="Start date YYYY-MM-DD"),
    to_date:   Optional[date] = Query(default=None, description="End date YYYY-MM-DD"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-FIN-005 -- Advance Receipt Status (Shoper9: SR234400.EXE).
    Advance/deposit payments received but not yet adjusted against invoices.
    MnuNo 460/467.
    """
    clauses = [SalesInvoice.is_deleted == False]
    clauses += _tenant_clauses(SalesInvoice, tenant)

    # Advance receipts are invoices with type ADVANCE / DEPOSIT or have advance_amount > 0
    try:
        clauses.append(SalesInvoice.invoice_type.in_(["ADVANCE", "DEPOSIT", "ADVANCE_RECEIPT"]))
    except AttributeError:
        # Fallback: look for payment_mode = ADVANCE
        try:
            clauses.append(SalesInvoice.payment_mode.ilike("%advance%"))
        except AttributeError:
            pass

    if from_date:
        clauses.append(SalesInvoice.date >= from_date)
    if to_date:
        clauses.append(SalesInvoice.date <= to_date)

    res = await db.execute(
        select(SalesInvoice).where(*clauses).order_by(SalesInvoice.date)
    )
    receipts = res.scalars().all()

    total_received = Decimal(0)
    total_adjusted = Decimal(0)
    lines = []
    for r in receipts:
        amt  = Decimal(str(getattr(r, "grand_total", None) or getattr(r, "total_amount", "0") or "0"))
        adj  = Decimal(str(getattr(r, "amount_adjusted", None) or getattr(r, "adjusted_amount", "0") or "0"))
        bal  = amt - adj
        total_received += amt
        total_adjusted += adj
        lines.append({
            "receipt_number": getattr(r, "invoice_number", None) or r.id,
            "date":           str(getattr(r, "date", "") or ""),
            "customer":       getattr(r, "customer_name", None) or "",
            "amount_received": float(amt),
            "amount_adjusted": float(adj),
            "balance":         float(bal),
            "status":          "PENDING" if bal > 0 else "ADJUSTED",
        })

    return {
        "report_id":       "RPT-FIN-005",
        "sh9_exe":         "SR234400",
        "from_date":       str(from_date or ""),
        "to_date":         str(to_date or ""),
        "total_receipts":  len(lines),
        "total_received":  float(total_received),
        "total_adjusted":  float(total_adjusted),
        "total_pending":   float(total_received - total_adjusted),
        "lines":           lines,
    }

# ---------------------------------------------------------------------------
# RPT-FIN-006: Reconciliation Report  (Shoper9: SR239600.EXE MnuNo 460/469)
# GET /api/v1/finance/reconciliation
# ---------------------------------------------------------------------------

@router.get("/reconciliation")
async def reconciliation_report(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-FIN-006 -- Reconciliation Report (Shoper9: SR239600.EXE MnuNo 460/469).
    Compares expected cash vs actual declared cash per POS shift & counter.
    """
    clauses = [Shift.is_deleted == False]
    clauses += _tenant_clauses(Shift, tenant)
    if from_date:
        clauses.append(Shift.opened_at >= datetime.combine(from_date, datetime.min.time()).replace(tzinfo=timezone.utc))
    if to_date:
        clauses.append(Shift.opened_at <= datetime.combine(to_date, datetime.max.time()).replace(tzinfo=timezone.utc))

    stmt = (
        select(Shift, CashRegister.code, CashRegister.name)
        .outerjoin(CashRegister, Shift.register_id == CashRegister.id)
        .where(*clauses)
        .order_by(desc(Shift.opened_at))
        .limit(200)
    )
    rows = (await db.execute(stmt)).all()
    lines = []
    for sh, reg_code, reg_name in rows:
        opening = float(sh.opening_balance or 0)
        cash_sales = float(sh.cash_sales_total or 0)
        cash_in = float(sh.cash_in_total or 0)
        drops = float(sh.cash_drops_total or 0)
        expenses = float(sh.till_expenses_total or 0)
        expected = float(sh.expected_cash) if sh.expected_cash is not None else round(opening + cash_sales + cash_in - drops - expenses, 2)
        declared = float(sh.closing_balance) if sh.closing_balance is not None else expected
        variance = float(sh.variance) if sh.variance is not None else round(declared - expected, 2)
        lines.append({
            "shift_id":        sh.id,
            "counter":         reg_code or reg_name or sh.register_id,
            "cashier_id":      sh.cashier_id,
            "opening_balance": opening,
            "cash_sales":      cash_sales,
            "expected_cash":   expected,
            "declared_cash":   declared,
            "variance":        variance,
            "status":          sh.status or "",
            "date":            str(sh.opened_at)[:10] if sh.opened_at else "",
        })
    return {
        "report_id":      "RPT-FIN-006",
        "sh9_exe":        "SR239600",
        "from_date":      str(from_date or ""),
        "to_date":        str(to_date or ""),
        "generated_at":   datetime.now(timezone.utc).isoformat(),
        "total_shifts":   len(lines),
        "total_variance": round(sum(l["variance"] for l in lines), 2),
        "lines":          lines,
    }


# ---------------------------------------------------------------------------
# RPT-FIN-007: Till Status Report  (Shoper9: SR239600.EXE MnuNo 460/470)
# GET /api/v1/finance/till-status
# ---------------------------------------------------------------------------

@router.get("/till-status")
async def till_status(
    as_on_date: Optional[date] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-FIN-007 -- Till Status Report (Shoper9: SR239600.EXE MnuNo 460/470).
    Current shift & drawer status per POS register.
    """
    clauses = [Shift.is_deleted == False]
    clauses += _tenant_clauses(Shift, tenant)
    if as_on_date:
        clauses.append(Shift.opened_at <= datetime.combine(as_on_date, datetime.max.time()).replace(tzinfo=timezone.utc))

    stmt = (
        select(Shift, CashRegister.code, CashRegister.name)
        .outerjoin(CashRegister, Shift.register_id == CashRegister.id)
        .where(*clauses)
        .order_by(desc(Shift.opened_at))
        .limit(100)
    )
    rows = (await db.execute(stmt)).all()
    lines = []
    for sh, reg_code, reg_name in rows:
        cash_est = float(sh.closing_balance) if sh.closing_balance is not None else float(
            Decimal(str(sh.opening_balance or 0))
            + Decimal(str(sh.cash_sales_total or 0))
            + Decimal(str(sh.cash_in_total or 0))
            - Decimal(str(sh.cash_drops_total or 0))
            - Decimal(str(sh.till_expenses_total or 0))
        )
        lines.append({
            "shift_id":        sh.id,
            "counter":         reg_code or reg_name or sh.register_id,
            "cashier":         sh.cashier_id,
            "opening_balance": float(sh.opening_balance or 0),
            "cash_sales":      float(sh.cash_sales_total or 0),
            "upi_sales":       float(sh.upi_sales_total or 0),
            "card_sales":      float(sh.card_sales_total or 0),
            "cash_in_hand":    round(cash_est, 2),
            "status":          sh.status or "",
            "opened_at":       str(sh.opened_at)[:19] if sh.opened_at else "",
        })
    open_tills = sum(1 for l in lines if str(l["status"]).upper() in ("OPEN", "ACTIVE"))
    return {
        "report_id":          "RPT-FIN-007",
        "sh9_exe":            "SR239600",
        "as_on_date":         str(as_on_date or date.today()),
        "generated_at":       datetime.now(timezone.utc).isoformat(),
        "open_tills":         open_tills,
        "total_cash_in_hand": round(sum(l["cash_in_hand"] for l in lines), 2),
        "lines":              lines,
    }


# ---------------------------------------------------------------------------
# RPT-FIN-008: Till Activity Log  (Shoper9: SR240400.EXE MnuNo 460/471)
# GET /api/v1/finance/till-activity
# ---------------------------------------------------------------------------

@router.get("/till-activity")
async def till_activity_log(
    from_date:  Optional[date] = Query(default=None),
    to_date:    Optional[date] = Query(default=None),
    counter_id: Optional[str]  = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-FIN-008 -- Till Activity Log (Shoper9: SR240400.EXE MnuNo 460/471).
    Chronological log of all till cash drops, expenses, cash-ins, and shifts.
    """
    clauses = [ShiftCashTransaction.is_deleted == False]
    clauses += _tenant_clauses(ShiftCashTransaction, tenant)
    if from_date:
        clauses.append(ShiftCashTransaction.created_at >= datetime.combine(from_date, datetime.min.time()).replace(tzinfo=timezone.utc))
    if to_date:
        clauses.append(ShiftCashTransaction.created_at <= datetime.combine(to_date, datetime.max.time()).replace(tzinfo=timezone.utc))

    stmt = (
        select(ShiftCashTransaction, Shift.register_id)
        .join(Shift, ShiftCashTransaction.shift_id == Shift.id)
        .where(*clauses)
        .order_by(desc(ShiftCashTransaction.created_at))
        .limit(500)
    )
    rows = (await db.execute(stmt)).all()
    lines = [
        {
            "transaction_id":   tx.id,
            "shift_id":         tx.shift_id,
            "counter":          reg_id or "MAIN",
            "event_type":       tx.transaction_type,
            "amount":           float(tx.amount or 0),
            "reason":           tx.reason or "",
            "performed_by":     tx.performed_by or "",
            "voucher_no":       tx.gl_voucher_no or "",
            "timestamp":        str(tx.created_at)[:19] if tx.created_at else "",
        }
        for tx, reg_id in rows
        if not counter_id or reg_id == counter_id
    ]
    return {
        "report_id":    "RPT-FIN-008",
        "sh9_exe":      "SR240400",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_events": len(lines),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-FIN-009: Credit Sale Report  (Shoper9: SR242900.EXE MnuNo 460/4702)
# GET /api/v1/finance/credit-sale
# ---------------------------------------------------------------------------

@router.get("/credit-sale")
async def credit_sale_report(
    from_date:    Optional[date] = Query(default=None),
    to_date:      Optional[date] = Query(default=None),
    overdue_only: bool = Query(default=False),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-FIN-009 -- Credit Sale Report (Shoper9: SR242900.EXE MnuNo 460/4702).
    SalesInvoices with payment_mode=CREDIT or positive unpaid balance.
    """
    clauses = _build_date_clause(SalesInvoice, from_date, to_date)
    clauses += _tenant_clauses(SalesInvoice, tenant)
    clauses.append(SalesInvoice.status != "CANCELLED")
    clauses.append((SalesInvoice.payment_mode == "CREDIT") | (SalesInvoice.balance_amount > 0))

    res = await db.execute(select(SalesInvoice).where(*clauses).order_by(desc(SalesInvoice.date)).limit(500))
    rows = res.scalars().all()
    today = date.today()
    lines = []
    for inv in rows:
        net = float(inv.net_amount or inv.grand_total or 0)
        paid = float(inv.paid_amount or 0)
        bal = float(inv.balance_amount if inv.balance_amount is not None else max(0.0, net - paid))
        inv_date = inv.date
        is_overdue = bool(inv_date and (today - inv_date).days > 30 and bal > 0)
        if overdue_only and not is_overdue:
            continue
        lines.append({
            "invoice_id":     inv.id,
            "invoice_number": inv.invoice_no or inv.id,
            "invoice_date":   str(inv_date or ""),
            "customer":       inv.customer_name or "Walk-in",
            "customer_id":    inv.customer_id or "",
            "net_amount":     net,
            "paid_amount":    paid,
            "balance":        bal,
            "status":         inv.status or "",
            "overdue":        is_overdue,
        })
    return {
        "report_id":         "RPT-FIN-009",
        "sh9_exe":           "SR242900",
        "from_date":         str(from_date or ""),
        "to_date":           str(to_date or ""),
        "generated_at":      datetime.now(timezone.utc).isoformat(),
        "total_invoices":    len(lines),
        "total_outstanding": round(sum(l["balance"] for l in lines), 2),
        "overdue_count":     sum(1 for l in lines if l["overdue"]),
        "lines":             lines,
    }
