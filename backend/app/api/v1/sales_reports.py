"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.30.0
Created      : 2026-08-24
Modified     : 2026-08-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal

Shoper9 MnuNo 410 Sales Reports Integration (SR209600/SR209500/SR210000/SR221600/SR210200/SR231900/SR202000/SR236300/SR214100).
Canonical FastAPI + SQLAlchemy ORM backend implementation.
"""

from datetime import date, datetime, timezone, timedelta
from decimal import Decimal
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import func, distinct, desc, or_, literal

from ...api.deps import get_company_db, get_tenant_context, get_current_user, TenantContext
from ...models.sales import SalesInvoice, SalesInvoiceItem, SalesReturn, SalesReturnItem
from ...models.inventory import Product, ProductBatchStock
from ...models.pos import POSParkedCart
from ...models.item_master import ItemVariant, Item

router = APIRouter(prefix="/sales-reports")

# ---------------------------------------------------------------------------
# Shared helpers
# ---------------------------------------------------------------------------

def _t(stmt, model, tenant: TenantContext):
    """Apply company and branch tenant scoping."""
    if tenant and tenant.company_id:
        stmt = stmt.where(
            (model.company_id == tenant.company_id) | (model.company_id.is_(None))
        )
    if tenant and tenant.branch_id:
        stmt = stmt.where(
            (model.branch_id == tenant.branch_id) | (model.branch_id.is_(None))
        )
    return stmt

def _d(stmt, model, from_date: Optional[date], to_date: Optional[date]):
    """Apply date range filter on date column."""
    if from_date:
        stmt = stmt.where(model.date >= from_date)
    if to_date:
        stmt = stmt.where(model.date <= to_date)
    return stmt

def _row(inv: SalesInvoice) -> Dict[str, Any]:
    """Safely extract invoice scalar fields."""
    return {
        "invoice_id":    inv.id,
        "invoice_no":    inv.invoice_no or inv.id,
        "date":          str(inv.date) if inv.date else "",
        "customer_id":   inv.customer_id or "",
        "customer_name": inv.customer_name or "Walk-in",
        "salesperson":   inv.salesperson_name or inv.salesperson_id or "",
        "terminal":      inv.terminal_id or inv.counter_id or "",
        "branch":        inv.branch_id or "",
        "gross":         float(inv.grand_total or 0),
        "discount":      float(inv.discount_amount or 0),
        "tax":           float(inv.tax_total or 0),
        "net":           float(inv.net_amount or 0),
        "paid":          float(inv.paid_amount or 0),
        "balance":       float(inv.balance_amount or 0),
        "status":        inv.status or "",
    }


# ---------------------------------------------------------------------------
# RPT-SAL-006: Top Selling Items  (Shoper9: SR209600.EXE MnuNo 410/418)
# GET /api/v1/sales-reports/top-selling
# ---------------------------------------------------------------------------

@router.get("/top-selling")
async def top_selling_items(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    top_n:     int            = Query(default=20, ge=1, le=200, description="Number of top items to return"),
    tenant: TenantContext     = Depends(get_tenant_context),
    db: AsyncSession          = Depends(get_company_db),
    current_user              = Depends(get_current_user),
):
    """
    RPT-SAL-006 -- Top Selling Items (Shoper9: SR209600.EXE MnuNo 410/418).
    Items ranked by total quantity sold within the period from SalesInvoiceItem.
    """
    try:
        sku_col = func.coalesce(ItemVariant.variant_sku, Product.sku, SalesInvoiceItem.code)
        pid_col = func.coalesce(SalesInvoiceItem.variant_id, SalesInvoiceItem.product_id, SalesInvoiceItem.code)
        stmt = (
            select(
                pid_col.label("pid"),
                SalesInvoiceItem.name,
                sku_col.label("sku"),
                func.sum(SalesInvoiceItem.quantity).label("total_qty"),
                func.sum(SalesInvoiceItem.total_amount).label("gross_value"),
                func.sum(
                    func.coalesce(SalesInvoiceItem.mrp, SalesInvoiceItem.price) * SalesInvoiceItem.quantity - SalesInvoiceItem.total_amount
                ).label("total_discount"),
                func.count(distinct(SalesInvoice.id)).label("invoice_count"),
                SalesInvoiceItem.product_id,
                SalesInvoiceItem.item_id,
                SalesInvoiceItem.variant_id,
            )
            .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
            .outerjoin(ItemVariant, SalesInvoiceItem.variant_id == ItemVariant.id)
            .where(
                SalesInvoice.is_deleted == False,
                SalesInvoice.status.notin_(["CANCELLED", "DRAFT"])
            )
        )
        stmt = _t(stmt, SalesInvoice, tenant)
        stmt = _d(stmt, SalesInvoice, from_date, to_date)
        stmt = (
            stmt.group_by(pid_col, SalesInvoiceItem.name, sku_col, SalesInvoiceItem.product_id, SalesInvoiceItem.item_id, SalesInvoiceItem.variant_id)
            .order_by(desc("total_qty"))
            .limit(top_n)
        )

        rows = (await db.execute(stmt)).all()
        lines = [
            {
                "rank":           i + 1,
                "product_id":     r[0] or r[7],
                "product_name":   r[1] or "",
                "sku":            r[2] or "",
                "total_qty":      float(r[3] or 0),
                "gross_value":    float(r[4] or 0),
                "total_discount": max(0.0, float(r[5] or 0)),
                "invoice_count":  int(r[6] or 0),
                "item_id":        r[8],
                "variant_id":     r[9],
            }
            for i, r in enumerate(rows)
        ]

        return {
            "report_id":    "RPT-SAL-006",
            "sh9_exe":      "SR209600",
            "from_date":    str(from_date or ""),
            "to_date":      str(to_date or ""),
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "top_n":        top_n,
            "total_items":  len(lines),
            "lines":        lines,
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate top-selling items report: {str(e)}"
        )


# ---------------------------------------------------------------------------
# RPT-SAL-007: Day-wise Sales Summary  (Shoper9: SR209500.EXE MnuNo 410/423)
# GET /api/v1/sales-reports/day-wise
# ---------------------------------------------------------------------------

@router.get("/day-wise")
async def day_wise_sales(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-SAL-007 -- Day-wise Sales Summary (Shoper9: SR209500.EXE MnuNo 410/423).
    Aggregates SalesInvoice by calendar date: bill count, gross, discount, net, tax.
    """
    try:
        stmt = (
            select(
                SalesInvoice.date.label("sale_date"),
                func.count(SalesInvoice.id).label("bill_count"),
                func.sum(func.coalesce(SalesInvoice.grand_total, 0)).label("gross_sales"),
                func.sum(func.coalesce(SalesInvoice.discount_amount, 0)).label("total_discount"),
                func.sum(func.coalesce(SalesInvoice.tax_total, 0)).label("total_tax"),
                func.sum(func.coalesce(SalesInvoice.net_amount, SalesInvoice.grand_total)).label("net_sales"),
                func.count(distinct(func.coalesce(SalesInvoice.customer_id, "walkin"))).label("unique_customers"),
            )
            .where(
                SalesInvoice.is_deleted == False,
                SalesInvoice.status.notin_(["CANCELLED", "DRAFT"])
            )
        )
        stmt = _t(stmt, SalesInvoice, tenant)
        stmt = _d(stmt, SalesInvoice, from_date, to_date)
        stmt = stmt.group_by(SalesInvoice.date).order_by(desc("sale_date"))

        rows = (await db.execute(stmt)).all()
        lines = [
            {
                "date":             str(r[0]) if r[0] else "",
                "bill_count":       int(r[1] or 0),
                "gross_sales":      float(r[2] or 0),
                "total_discount":   float(r[3] or 0),
                "total_tax":        float(r[4] or 0),
                "net_sales":        float(r[5] or 0),
                "unique_customers": int(r[6] or 0),
            }
            for r in rows
        ]
        grand = {
            "bill_count":     sum(l["bill_count"] for l in lines),
            "gross_sales":    sum(l["gross_sales"] for l in lines),
            "total_discount": sum(l["total_discount"] for l in lines),
            "total_tax":      sum(l["total_tax"] for l in lines),
            "net_sales":      sum(l["net_sales"] for l in lines),
        }
        return {
            "report_id":    "RPT-SAL-007",
            "sh9_exe":      "SR209500",
            "from_date":    str(from_date or ""),
            "to_date":      str(to_date or ""),
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "total_days":   len(lines),
            "grand_total":  grand,
            "lines":        lines,
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate day-wise sales report: {str(e)}"
        )


# ---------------------------------------------------------------------------
# RPT-SAL-008: Salesperson Sales Detail  (Shoper9: SR210000.EXE MnuNo 410/419)
# GET /api/v1/sales-reports/salesperson-sales
# ---------------------------------------------------------------------------

@router.get("/salesperson-sales")
async def salesperson_sales(
    from_date:       Optional[date] = Query(default=None),
    to_date:         Optional[date] = Query(default=None),
    salesperson_id:  Optional[str]  = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-SAL-008 -- Salesperson Sales Detail (Shoper9: SR210000.EXE MnuNo 410/419).
    Invoice-level detail grouped by salesperson.
    """
    try:
        stmt = select(SalesInvoice).where(
            SalesInvoice.is_deleted == False,
            SalesInvoice.status.notin_(["CANCELLED", "DRAFT"]),
        )
        stmt = _t(stmt, SalesInvoice, tenant)
        stmt = _d(stmt, SalesInvoice, from_date, to_date)
        if salesperson_id:
            stmt = stmt.where(
                (SalesInvoice.salesperson_id == salesperson_id) |
                (SalesInvoice.salesperson_name.ilike(f"%{salesperson_id}%"))
            )
        stmt = stmt.order_by(SalesInvoice.date.desc(), SalesInvoice.created_at.desc()).limit(1000)
        invs = (await db.execute(stmt)).scalars().all()

        by_sp: Dict[str, dict] = {}
        lines = []
        for inv in invs:
            sp   = inv.salesperson_name or inv.salesperson_id or "Unassigned"
            net  = float(inv.net_amount or inv.grand_total or 0)
            disc = float(inv.discount_amount or 0)
            if sp not in by_sp:
                by_sp[sp] = {"salesperson": sp, "bill_count": 0, "net_sales": 0.0, "total_discount": 0.0}
            by_sp[sp]["bill_count"]    += 1
            by_sp[sp]["net_sales"]     += net
            by_sp[sp]["total_discount"] += disc
            lines.append({**_row(inv), "salesperson": sp})

        return {
            "report_id":     "RPT-SAL-008",
            "sh9_exe":       "SR210000",
            "from_date":     str(from_date or ""),
            "to_date":       str(to_date or ""),
            "generated_at":  datetime.now(timezone.utc).isoformat(),
            "total_invoices": len(lines),
            "summary_by_salesperson": sorted(by_sp.values(), key=lambda x: -x["net_sales"]),
            "lines":         lines,
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate salesperson sales report: {str(e)}"
        )


# ---------------------------------------------------------------------------
# RPT-SAL-009: Salesperson Summary  (Shoper9: SR221600.EXE MnuNo 410/426)
# GET /api/v1/sales-reports/salesperson-summary
# ---------------------------------------------------------------------------

@router.get("/salesperson-summary")
async def salesperson_summary(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-SAL-009 -- Salesperson Summary (Shoper9: SR221600.EXE MnuNo 410/426).
    Aggregated performance summary per salesperson: bills, gross, discount, net, avg bill value.
    """
    try:
        sp_col = func.coalesce(SalesInvoice.salesperson_name, SalesInvoice.salesperson_id, "Unassigned")
        stmt = (
            select(
                sp_col.label("salesperson"),
                func.count(SalesInvoice.id).label("bill_count"),
                func.sum(func.coalesce(SalesInvoice.grand_total, 0)).label("gross_sales"),
                func.sum(func.coalesce(SalesInvoice.discount_amount, 0)).label("total_discount"),
                func.sum(func.coalesce(SalesInvoice.tax_total, 0)).label("total_tax"),
                func.sum(func.coalesce(SalesInvoice.net_amount, SalesInvoice.grand_total)).label("net_sales"),
                func.avg(func.coalesce(SalesInvoice.grand_total, 0)).label("avg_bill_value"),
            )
            .where(
                SalesInvoice.is_deleted == False,
                SalesInvoice.status.notin_(["CANCELLED", "DRAFT"])
            )
        )
        stmt = _t(stmt, SalesInvoice, tenant)
        stmt = _d(stmt, SalesInvoice, from_date, to_date)
        stmt = stmt.group_by(sp_col).order_by(desc("net_sales"))

        rows = (await db.execute(stmt)).all()
        return {
            "report_id":    "RPT-SAL-009",
            "sh9_exe":      "SR221600",
            "from_date":    str(from_date or ""),
            "to_date":      str(to_date or ""),
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "total_salespersons": len(rows),
            "lines": [
                {
                    "salesperson":    r[0],
                    "bill_count":     int(r[1] or 0),
                    "gross_sales":    float(r[2] or 0),
                    "total_discount": float(r[3] or 0),
                    "total_tax":      float(r[4] or 0),
                    "net_sales":      float(r[5] or 0),
                    "avg_bill_value": round(float(r[6] or 0), 2),
                }
                for r in rows
            ],
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate salesperson summary report: {str(e)}"
        )


# ---------------------------------------------------------------------------
# RPT-SAL-010: Returned Bills  (Shoper9: SR210200.EXE MnuNo 410/421)
# GET /api/v1/sales-reports/returned-bills
# ---------------------------------------------------------------------------

@router.get("/returned-bills")
async def returned_bills(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-SAL-010 -- Returned Bills (Shoper9: SR210200.EXE MnuNo 410/421).
    All RETURNED status SalesInvoices or SalesReturns within the period.
    """
    try:
        stmt = select(SalesInvoice).where(
            SalesInvoice.is_deleted == False,
            SalesInvoice.status == "RETURNED",
        )
        stmt = _t(stmt, SalesInvoice, tenant)
        stmt = _d(stmt, SalesInvoice, from_date, to_date)
        stmt = stmt.order_by(SalesInvoice.date.desc(), SalesInvoice.created_at.desc()).limit(500)
        invs = (await db.execute(stmt)).scalars().all()

        lines = [_row(inv) for inv in invs]
        total_net = sum(l["net"] for l in lines)
        return {
            "report_id":     "RPT-SAL-010",
            "sh9_exe":       "SR210200",
            "from_date":     str(from_date or ""),
            "to_date":       str(to_date or ""),
            "generated_at":  datetime.now(timezone.utc).isoformat(),
            "total_returns": len(lines),
            "total_value":   round(total_net, 2),
            "lines":         lines,
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate returned bills report: {str(e)}"
        )


# ---------------------------------------------------------------------------
# RPT-SAL-011: Node-wise Sales Details  (Shoper9: SR231900.EXE MnuNo 410/427)
# GET /api/v1/sales-reports/node-wise
# ---------------------------------------------------------------------------

@router.get("/node-wise")
async def node_wise_sales(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    node_id:   Optional[str]  = Query(default=None, description="Filter by terminal/counter ID"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-SAL-011 -- Node-wise Sales Details (Shoper9: SR231900.EXE MnuNo 410/427).
    Sales aggregated per POS node/terminal/counter within the period.
    """
    try:
        node_col = func.coalesce(SalesInvoice.terminal_id, SalesInvoice.counter_id, "DEFAULT_NODE")
        stmt = (
            select(
                node_col.label("node"),
                SalesInvoice.branch_id,
                func.count(SalesInvoice.id).label("bill_count"),
                func.sum(func.coalesce(SalesInvoice.grand_total, 0)).label("gross_sales"),
                func.sum(func.coalesce(SalesInvoice.discount_amount, 0)).label("total_discount"),
                func.sum(func.coalesce(SalesInvoice.net_amount, SalesInvoice.grand_total)).label("net_sales"),
                func.sum(func.coalesce(SalesInvoice.tax_total, 0)).label("total_tax"),
            )
            .where(
                SalesInvoice.is_deleted == False,
                SalesInvoice.status.notin_(["CANCELLED", "DRAFT"])
            )
        )
        stmt = _t(stmt, SalesInvoice, tenant)
        stmt = _d(stmt, SalesInvoice, from_date, to_date)
        if node_id:
            stmt = stmt.where(
                (SalesInvoice.terminal_id == node_id) | (SalesInvoice.counter_id == node_id)
            )
        stmt = stmt.group_by(node_col, SalesInvoice.branch_id).order_by(desc("net_sales"))

        rows = (await db.execute(stmt)).all()
        return {
            "report_id":    "RPT-SAL-011",
            "sh9_exe":      "SR231900",
            "from_date":    str(from_date or ""),
            "to_date":      str(to_date or ""),
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "total_nodes":  len(rows),
            "lines": [
                {
                    "node":           r[0],
                    "branch_id":      r[1] or "",
                    "bill_count":     int(r[2] or 0),
                    "gross_sales":    float(r[3] or 0),
                    "total_discount": float(r[4] or 0),
                    "net_sales":      float(r[5] or 0),
                    "total_tax":      float(r[6] or 0),
                }
                for r in rows
            ],
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate node-wise sales report: {str(e)}"
        )


# ---------------------------------------------------------------------------
# RPT-SAL-013: Bill-wise Items (Live -- sales_invoice_items)
# (Shoper9: SR202000.EXE MnuNo 410/415)
# GET /api/v1/sales-reports/bill-items-live & /bill-wise-items
# ---------------------------------------------------------------------------

@router.get("/bill-items-live")
@router.get("/bill-wise-items")
async def bill_wise_items_live(
    from_date:   Optional[date] = Query(default=None),
    to_date:     Optional[date] = Query(default=None),
    customer_id: Optional[str]  = Query(default=None),
    product_id:  Optional[str]  = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-SAL-013 -- Bill-wise Items Live (Shoper9: SR202000.EXE MnuNo 410/415).
    Uses canonical sales_invoice_items table. Returns per-invoice line-item detail.
    """
    try:
        stmt = (
            select(
                SalesInvoice.invoice_no,
                SalesInvoice.date,
                SalesInvoice.customer_id,
                SalesInvoice.customer_name,
                SalesInvoice.payment_mode,
                SalesInvoice.grand_total,
                SalesInvoiceItem.id.label("line_id"),
                SalesInvoiceItem.line_no,
                SalesInvoiceItem.product_id,
                SalesInvoiceItem.name.label("product_name"),
                Product.sku,
                Product.size.label("size_label"),
                Product.color,
                SalesInvoiceItem.quantity,
                SalesInvoiceItem.price.label("unit_price"),
                SalesInvoiceItem.mrp,
                SalesInvoiceItem.disc_pct.label("discount_pct"),
                (func.coalesce(SalesInvoiceItem.mrp, SalesInvoiceItem.price) * SalesInvoiceItem.quantity - SalesInvoiceItem.total_amount).label("discount_amount"),
                SalesInvoiceItem.taxable_value,
                SalesInvoiceItem.gst_rate.label("tax_rate"),
                SalesInvoiceItem.tax_amount,
                SalesInvoiceItem.total_amount.label("net_amount"),
            )
            .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
            .where(
                SalesInvoice.is_deleted == False,
                SalesInvoice.status.notin_(["CANCELLED", "DRAFT"])
            )
        )
        stmt = _t(stmt, SalesInvoice, tenant)
        stmt = _d(stmt, SalesInvoice, from_date, to_date)
        if customer_id:
            stmt = stmt.where(
                (SalesInvoice.customer_id == customer_id) | (SalesInvoice.customer_name.ilike(f"%{customer_id}%"))
            )
        if product_id:
            stmt = stmt.where(
                (SalesInvoiceItem.product_id == product_id) | (SalesInvoiceItem.code == product_id)
            )
        stmt = stmt.order_by(SalesInvoice.date.desc(), SalesInvoice.invoice_no.asc(), SalesInvoiceItem.line_no.asc()).limit(2000)

        rows = (await db.execute(stmt)).all()

        invoices: Dict[str, dict] = {}
        for r in rows:
            inv_no = r[0]
            if inv_no not in invoices:
                invoices[inv_no] = {
                    "invoice_no":    r[0],
                    "date":          str(r[1]) if r[1] else "",
                    "customer_id":   r[2] or "",
                    "customer_name": r[3] or "Walk-in",
                    "payment_mode":  r[4] or "CASH",
                    "invoice_total": float(r[5] or 0),
                    "lines":         [],
                }
            invoices[inv_no]["lines"].append({
                "line_id":         r[6],
                "line_no":         r[7] or len(invoices[inv_no]["lines"]) + 1,
                "product_id":      r[8] or "",
                "product_name":    r[9] or "",
                "sku":             r[10] or "",
                "size_label":      r[11] or "",
                "color":           r[12] or "",
                "quantity":        float(r[13] or 0),
                "unit_price":      float(r[14] or 0),
                "mrp":             float(r[15] or 0),
                "discount_pct":    float(r[16] or 0),
                "discount_amount": max(0.0, float(r[17] or 0)),
                "taxable_value":   float(r[18] or 0),
                "tax_rate":        float(r[19] or 0),
                "tax_amount":      float(r[20] or 0),
                "net_amount":      float(r[21] or 0),
            })

        bills = list(invoices.values())
        return {
            "report_id":    "RPT-SAL-013",
            "sh9_exe":      "SR202000",
            "from_date":    str(from_date or ""),
            "to_date":      str(to_date or ""),
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "total_bills":  len(bills),
            "total_lines":  sum(len(b["lines"]) for b in bills),
            "bills":        bills,
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate bill-wise items report: {str(e)}"
        )


# ---------------------------------------------------------------------------
# RPT-SAL-014: Size / Attribute-wise Sales  (Shoper9: SR236300 MnuNo 410/422)
# GET /api/v1/sales-reports/size-wise & /attribute-size-wise
# ---------------------------------------------------------------------------

@router.get("/size-wise")
@router.get("/attribute-size-wise")
async def size_wise_sales(
    from_date:  Optional[date] = Query(default=None),
    to_date:    Optional[date] = Query(default=None),
    product_id: Optional[str]  = Query(default=None),
    size_label: Optional[str]  = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-SAL-014 -- Attribute + Size wise Sales (Shoper9: SR236300.EXE MnuNo 410/422).
    Aggregates sales_invoice_items by product + size + color.
    """
    try:
        size_col = func.coalesce(ItemVariant.size, Product.size, "Standard")
        color_col = func.coalesce(ItemVariant.color, Product.color, "N/A")
        sku_col = func.coalesce(ItemVariant.variant_sku, Product.sku, SalesInvoiceItem.code)
        pid_col = func.coalesce(SalesInvoiceItem.variant_id, SalesInvoiceItem.product_id, SalesInvoiceItem.code)
        stmt = (
            select(
                pid_col.label("product_id"),
                SalesInvoiceItem.name.label("product_name"),
                sku_col.label("sku"),
                size_col.label("size_label"),
                color_col.label("color"),
                func.sum(SalesInvoiceItem.quantity).label("total_qty"),
                func.sum(SalesInvoiceItem.total_amount).label("total_net"),
                func.sum(
                    func.coalesce(SalesInvoiceItem.mrp, SalesInvoiceItem.price) * SalesInvoiceItem.quantity - SalesInvoiceItem.total_amount
                ).label("total_discount"),
                func.sum(SalesInvoiceItem.tax_amount).label("total_tax"),
                func.count(distinct(SalesInvoice.id)).label("invoice_count"),
                SalesInvoiceItem.item_id,
                SalesInvoiceItem.variant_id,
            )
            .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
            .outerjoin(ItemVariant, SalesInvoiceItem.variant_id == ItemVariant.id)
            .where(
                SalesInvoice.is_deleted == False,
                SalesInvoice.status.notin_(["CANCELLED", "DRAFT"])
            )
        )
        stmt = _t(stmt, SalesInvoice, tenant)
        stmt = _d(stmt, SalesInvoice, from_date, to_date)
        if product_id:
            stmt = stmt.where(
                (SalesInvoiceItem.product_id == product_id) |
                (SalesInvoiceItem.variant_id == product_id) |
                (SalesInvoiceItem.item_id == product_id) |
                (SalesInvoiceItem.code == product_id)
            )
        if size_label:
            stmt = stmt.where(
                or_(
                    Product.size.ilike(f"%{size_label}%"),
                    ItemVariant.size.ilike(f"%{size_label}%"),
                )
            )

        stmt = (
            stmt.group_by(pid_col, SalesInvoiceItem.name, sku_col, size_col, color_col, SalesInvoiceItem.item_id, SalesInvoiceItem.variant_id)
            .order_by(desc("total_qty"))
            .limit(500)
        )

        rows = (await db.execute(stmt)).all()
        lines = [
            {
                "product_id":     r[0] or "",
                "product_name":   r[1] or "",
                "sku":            r[2] or "",
                "size_label":     r[3],
                "color":          r[4],
                "total_qty":      float(r[5] or 0),
                "total_net":      float(r[6] or 0),
                "total_discount": max(0.0, float(r[7] or 0)),
                "total_tax":      float(r[8] or 0),
                "invoice_count":  int(r[9] or 0),
                "item_id":        r[10],
                "variant_id":     r[11],
            }
            for r in rows
        ]

        return {
            "report_id":    "RPT-SAL-014",
            "sh9_exe":      "SR236300",
            "from_date":    str(from_date or ""),
            "to_date":      str(to_date or ""),
            "generated_at": datetime.now(timezone.utc).isoformat(),
            "total_rows":   len(lines),
            "grand_qty":    round(sum(l["total_qty"] for l in lines), 2),
            "grand_net":    round(sum(l["total_net"] for l in lines), 2),
            "lines":        lines,
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate size-wise sales report: {str(e)}"
        )


# ---------------------------------------------------------------------------
# RPT-SAL-015: Item-wise Sales Returns  (Shoper9: SR214100 MnuNo 410/425)
# GET /api/v1/sales-reports/item-returns-live & /item-wise-returns
# ---------------------------------------------------------------------------

@router.get("/item-returns-live")
@router.get("/item-wise-returns")
async def item_wise_returns(
    from_date:  Optional[date] = Query(default=None),
    to_date:    Optional[date] = Query(default=None),
    product_id: Optional[str]  = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    RPT-SAL-015 -- Item-wise Sales Returns (Shoper9: SR214100.EXE MnuNo 410/425).
    Queries SalesReturnItem joined with SalesReturn and Product.
    """
    try:
        stmt = (
            select(
                SalesReturnItem.product_id,
                SalesReturnItem.name.label("product_name"),
                Product.sku,
                func.count(distinct(SalesReturn.id)).label("return_count"),
                func.sum(SalesReturnItem.quantity).label("returned_qty"),
                func.sum(SalesReturnItem.total_amount).label("returned_value"),
                func.sum(SalesReturnItem.tax_amount).label("returned_tax"),
            )
            .join(SalesReturn, SalesReturnItem.return_id == SalesReturn.id)
            .outerjoin(Product, SalesReturnItem.product_id == Product.id)
            .where(
                SalesReturn.is_deleted == False,
                SalesReturn.status.notin_(["CANCELLED"])
            )
        )
        if tenant and tenant.company_id:
            stmt = stmt.where((SalesReturn.company_id == tenant.company_id) | (SalesReturn.company_id.is_(None)))
        if from_date:
            stmt = stmt.where(SalesReturn.date >= from_date)
        if to_date:
            stmt = stmt.where(SalesReturn.date <= to_date)
        if product_id:
            stmt = stmt.where(
                (SalesReturnItem.product_id == product_id) | (SalesReturnItem.code == product_id)
            )

        stmt = (
            stmt.group_by(SalesReturnItem.product_id, SalesReturnItem.name, Product.sku)
            .order_by(desc("returned_qty"))
            .limit(500)
        )

        rows = (await db.execute(stmt)).all()
        lines = [
            {
                "product_id":     r[0] or "",
                "product_name":   r[1] or "",
                "sku":            r[2] or "",
                "return_count":   int(r[3] or 0),
                "returned_qty":   float(r[4] or 0),
                "returned_value": float(r[5] or 0),
                "returned_tax":   float(r[6] or 0),
            }
            for r in rows
        ]

        return {
            "report_id":      "RPT-SAL-015",
            "sh9_exe":        "SR214100",
            "from_date":      str(from_date or ""),
            "to_date":        str(to_date or ""),
            "generated_at":   datetime.now(timezone.utc).isoformat(),
            "total_products": len(lines),
            "grand_qty":      round(sum(l["returned_qty"] for l in lines), 2),
            "grand_value":    round(sum(l["returned_value"] for l in lines), 2),
            "lines":          lines,
        }
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to generate item-wise returns report: {str(e)}"
        )


# ---------------------------------------------------------------------------
# RPT-SAL-016: Daily Sales Book  (SMRITI Retail OS: Reports > Sales > Daily Sales Book)
# GET /api/v1/sales-reports/daily-sales-book
# ---------------------------------------------------------------------------

@router.get("/daily-sales-book")
async def daily_sales_book(
    from_date:    Optional[date] = Query(default=None),
    to_date:      Optional[date] = Query(default=None),
    view_mode:    str            = Query(default="detail", description="summary (category/brand) | detail (date+category/brand)"),
    payment_mode: Optional[str]  = Query(default=None),
    warehouse_id: Optional[str]  = Query(default=None),
    tenant: TenantContext        = Depends(get_tenant_context),
    db: AsyncSession             = Depends(get_company_db),
    current_user                 = Depends(get_current_user),
):
    """
    RPT-SAL-016 -- Daily Sales Book (SMRITI Retail OS Reports > Sales > Daily Sales Book).
    Sales grouped by Category and Brand (plus Date when view_mode='detail').
    """
    group_cols = [
        func.coalesce(Product.category, "General").label("category"),
        func.coalesce(Product.brand, "Unbranded").label("brand"),
    ]
    if view_mode == "detail":
        group_cols.insert(0, SalesInvoice.date.label("sale_date"))

    cols = [
        *group_cols,
        func.count(distinct(SalesInvoice.id)).label("bill_count"),
        func.sum(SalesInvoiceItem.quantity).label("qty"),
        func.sum(SalesInvoiceItem.quantity * SalesInvoiceItem.price).label("gross_amount"),
        func.sum(SalesInvoiceItem.tax_amount).label("tax_amount"),
        func.sum(SalesInvoiceItem.total_amount).label("net_amount"),
    ]
    stmt = (
        select(*cols)
        .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
        .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
        .where(
            SalesInvoice.is_deleted == False,
            SalesInvoice.status.notin_(["CANCELLED", "DRAFT"]),
        )
    )
    stmt = _t(stmt, SalesInvoice, tenant)
    stmt = _d(stmt, SalesInvoice, from_date, to_date)
    if payment_mode and payment_mode.upper() != "ALL":
        stmt = stmt.where(SalesInvoice.payment_mode.ilike(f"%{payment_mode}%"))
    if warehouse_id and warehouse_id.upper() != "ALL":
        stmt = stmt.where(
            (SalesInvoice.dispatch_from_location_id == warehouse_id)
            | (SalesInvoice.warehouse_id == warehouse_id)
        )
    stmt = stmt.group_by(*group_cols).order_by(desc("net_amount")).limit(500)
    rows = (await db.execute(stmt)).all()

    lines = []
    for r in rows:
        if view_mode == "detail":
            sale_dt, cat, brand, bills, qty, gross, tax, net = r
        else:
            sale_dt = None
            cat, brand, bills, qty, gross, tax, net = r
        gross_f = float(gross or 0)
        net_f = float(net or 0)
        disc_f = round(max(0.0, gross_f - net_f), 2)
        entry: Dict[str, Any] = {
            "category":     cat,
            "brand":        brand,
            "bills":        int(bills or 0),
            "quantity":     float(qty or 0),
            "gross_value":  round(gross_f, 2),
            "discount":     disc_f,
            "tax_amount":   round(float(tax or 0), 2),
            "net_value":    round(net_f, 2),
        }
        if sale_dt is not None:
            entry = {"date": str(sale_dt), **entry}
        lines.append(entry)

    return {
        "report_id":    "RPT-SAL-016",
        "sh9_exe":      "SR201100",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_rows":   len(lines),
        "grand_qty":    round(sum(l["quantity"] for l in lines), 2),
        "grand_total":  round(sum(l["net_value"] for l in lines), 2),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-MIS-001: Monthly Sales Comparison
# GET /api/v1/sales-reports/monthly-comparison
# ---------------------------------------------------------------------------

@router.get("/monthly-comparison")
async def monthly_sales_comparison(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext     = Depends(get_tenant_context),
    db: AsyncSession          = Depends(get_company_db),
    current_user              = Depends(get_current_user),
):
    """RPT-MIS-001 -- Monthly Sales Comparison (SMRITI Retail OS)."""
    month_expr = func.to_char(SalesInvoice.date, "YYYY-MM").label("month")
    stmt = (
        select(
            month_expr,
            func.count(distinct(SalesInvoice.id)).label("bills"),
            func.sum(SalesInvoice.discount_amount).label("discount"),
            func.sum(SalesInvoice.tax_total).label("tax"),
            func.sum(SalesInvoice.grand_total).label("gross_sales"),
            func.sum(SalesInvoice.net_amount).label("net_sales"),
        )
        .where(
            SalesInvoice.is_deleted == False,
            SalesInvoice.status.notin_(["CANCELLED", "DRAFT"]),
        )
    )
    stmt = _t(stmt, SalesInvoice, tenant)
    stmt = _d(stmt, SalesInvoice, from_date, to_date)
    stmt = stmt.group_by(month_expr).order_by(month_expr.asc())
    rows = (await db.execute(stmt)).all()

    lines = []
    for month_str, bills, disc, tax, gross, net in rows:
        bill_count = int(bills or 0)
        net_val = float(net or gross or 0)
        lines.append({
            "month":       month_str or "",
            "bills":       bill_count,
            "gross_sales": round(float(gross or 0), 2),
            "discount":    round(float(disc or 0), 2),
            "tax_total":   round(float(tax or 0), 2),
            "net_sales":   round(net_val, 2),
            "avg_ticket":  round(net_val / bill_count, 2) if bill_count > 0 else 0.0,
        })
    return {
        "report_id":    "RPT-MIS-001",
        "sh9_exe":      "SR203700",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-MIS-002: Sales Analysis
# GET /api/v1/sales-reports/sales-analysis
# ---------------------------------------------------------------------------

@router.get("/sales-analysis")
async def sales_analysis_crosstab(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext     = Depends(get_tenant_context),
    db: AsyncSession          = Depends(get_company_db),
    current_user              = Depends(get_current_user),
):
    """RPT-MIS-002 -- Category x Payment Mode Sales Analysis (SMRITI Retail OS)."""
    stmt = (
        select(
            func.coalesce(Product.category, "General").label("category"),
            func.coalesce(SalesInvoice.payment_mode, "CASH").label("payment_mode"),
            func.coalesce(SalesInvoice.sales_channel, "POS").label("sales_channel"),
            func.count(distinct(SalesInvoice.id)).label("bills"),
            func.sum(SalesInvoiceItem.quantity).label("quantity"),
            func.sum(SalesInvoiceItem.total_amount).label("revenue"),
        )
        .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
        .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
        .where(
            SalesInvoice.is_deleted == False,
            SalesInvoice.status.notin_(["CANCELLED", "DRAFT"]),
        )
    )
    stmt = _t(stmt, SalesInvoice, tenant)
    stmt = _d(stmt, SalesInvoice, from_date, to_date)
    stmt = stmt.group_by(Product.category, SalesInvoice.payment_mode, SalesInvoice.sales_channel).order_by(desc("revenue"))
    rows = (await db.execute(stmt)).all()

    total_rev = sum(float(r[5] or 0) for r in rows)
    lines = [
        {
            "category":      r[0] or "General",
            "payment_mode":  r[1] or "CASH",
            "sales_channel": r[2] or "POS",
            "bills":         int(r[3] or 0),
            "quantity":      float(r[4] or 0),
            "revenue":       round(float(r[5] or 0), 2),
            "share_pct":     round((float(r[5] or 0) / total_rev) * 100, 1) if total_rev > 0 else 0.0,
        }
        for r in rows
    ]
    return {
        "report_id":    "RPT-MIS-002",
        "sh9_exe":      "SR203900",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_revenue": round(total_rev, 2),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-MIS-003: Pending Transactions (Drafts & Parked Bills)
# GET /api/v1/sales-reports/pending-transactions
# ---------------------------------------------------------------------------

@router.get("/pending-transactions")
async def pending_transactions(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext     = Depends(get_tenant_context),
    db: AsyncSession          = Depends(get_company_db),
    current_user              = Depends(get_current_user),
):
    """RPT-MIS-003 -- Pending Draft Invoices & Parked POS Carts (SMRITI Retail OS)."""
    inv_stmt = select(SalesInvoice).where(
        SalesInvoice.is_deleted == False,
        SalesInvoice.status.in_(["Draft", "DRAFT", "PENDING", "OPEN"]),
    )
    inv_stmt = _t(inv_stmt, SalesInvoice, tenant)
    inv_stmt = _d(inv_stmt, SalesInvoice, from_date, to_date)
    draft_invoices = (await db.execute(inv_stmt.order_by(desc(SalesInvoice.date)).limit(200))).scalars().all()

    park_stmt = select(POSParkedCart).where(
        POSParkedCart.is_deleted == False,
        POSParkedCart.status == "PARKED",
    )
    if tenant and tenant.company_id:
        park_stmt = park_stmt.where(POSParkedCart.company_id == tenant.company_id)
    parked = (await db.execute(park_stmt.order_by(desc(POSParkedCart.parked_at)).limit(200))).scalars().all()

    lines = [
        {
            "doc_type":      "DRAFT_INVOICE",
            "reference_no":  inv.invoice_no or inv.id,
            "date":          str(inv.date or ""),
            "customer":      inv.customer_name or "Walk-in",
            "cashier":       inv.salesperson_name or inv.created_by or "—",
            "amount":        float(inv.grand_total or 0),
            "status":        inv.status or "DRAFT",
        }
        for inv in draft_invoices
    ] + [
        {
            "doc_type":      "PARKED_CART",
            "reference_no":  p.hold_slip_number,
            "date":          str(p.parked_at)[:10] if p.parked_at else "",
            "customer":      p.customer_name or "Walk-in",
            "cashier":       p.cashier_id or "—",
            "amount":        float(p.total_amount or 0),
            "status":        p.status or "PARKED",
        }
        for p in parked
    ]
    return {
        "report_id":    "RPT-MIS-003",
        "sh9_exe":      "SR215600",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_pending": len(lines),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-MIS-004: Superclass / Category-wise Sales & Stock
# GET /api/v1/sales-reports/category-sales-stock
# ---------------------------------------------------------------------------

@router.get("/category-sales-stock")
async def category_sales_and_stock(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext     = Depends(get_tenant_context),
    db: AsyncSession          = Depends(get_company_db),
    current_user              = Depends(get_current_user),
):
    """RPT-MIS-004 -- Superclass / Category Sales & Stock (SMRITI Retail OS)."""
    sales_stmt = (
        select(
            func.coalesce(Product.category, "General").label("category"),
            func.sum(SalesInvoiceItem.quantity).label("sold_qty"),
            func.sum(SalesInvoiceItem.total_amount).label("sales_value"),
        )
        .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
        .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
        .where(SalesInvoice.is_deleted == False, SalesInvoice.status.notin_(["CANCELLED", "DRAFT"]))
    )
    sales_stmt = _t(sales_stmt, SalesInvoice, tenant)
    sales_stmt = _d(sales_stmt, SalesInvoice, from_date, to_date)
    sales_rows = (await db.execute(sales_stmt.group_by(Product.category))).all()
    sales_map = {r[0] or "General": (float(r[1] or 0), float(r[2] or 0)) for r in sales_rows}

    stock_stmt = (
        select(
            func.coalesce(Product.category, "General").label("category"),
            func.count(distinct(Product.id)).label("sku_count"),
            func.sum(ProductBatchStock.quantity - func.coalesce(ProductBatchStock.damaged_quantity, 0)).label("stock_qty"),
            func.sum(
                (ProductBatchStock.quantity - func.coalesce(ProductBatchStock.damaged_quantity, 0))
                * func.coalesce(ProductBatchStock.purchase_rate, Product.cost_price, 0)
            ).label("stock_value"),
        )
        .select_from(Product)
        .outerjoin(
            ProductBatchStock,
            (ProductBatchStock.product_id == Product.id) & (ProductBatchStock.is_deleted == False),
        )
        .where(Product.is_deleted == False, Product.is_active == True)
    )
    if tenant and tenant.company_id:
        stock_stmt = stock_stmt.where(Product.company_id == tenant.company_id)
    stock_rows = (await db.execute(stock_stmt.group_by(Product.category))).all()
    stock_map = {r[0] or "General": (int(r[1] or 0), float(r[2] or 0), float(r[3] or 0)) for r in stock_rows}

    categories = sorted(set(sales_map.keys()) | set(stock_map.keys()))
    lines = []
    for cat in categories:
        sold_qty, sales_val = sales_map.get(cat, (0.0, 0.0))
        sku_cnt, stk_qty, stk_val = stock_map.get(cat, (0, 0.0, 0.0))
        lines.append({
            "category":    cat,
            "sku_count":   sku_cnt,
            "sold_qty":    round(sold_qty, 2),
            "sales_value": round(sales_val, 2),
            "stock_qty":   round(stk_qty, 2),
            "stock_value": round(stk_val, 2),
        })
    lines.sort(key=lambda x: -x["sales_value"])
    return {
        "report_id":    "RPT-MIS-004",
        "sh9_exe":      "SR216000",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-MIS-006: Gross Margin Report  (SMRITI Retail OS Reports > MIS > Gross Margin)
# GET /api/v1/sales-reports/gross-margin
# ---------------------------------------------------------------------------

@router.get("/gross-margin")
async def gross_margin_report(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext     = Depends(get_tenant_context),
    db: AsyncSession          = Depends(get_company_db),
    current_user              = Depends(get_current_user),
):
    """RPT-MIS-006 -- Gross Margin Report (Cost vs Selling Price, Profit & %)."""
    cost_expr = func.coalesce(Product.cost_price, Product.buying_price, 0)
    stmt = (
        select(
            SalesInvoiceItem.product_id,
            func.coalesce(Product.sku, SalesInvoiceItem.code).label("sku"),
            SalesInvoiceItem.name.label("product_name"),
            func.coalesce(Product.category, "General").label("category"),
            func.sum(SalesInvoiceItem.quantity).label("sold_qty"),
            func.sum(SalesInvoiceItem.total_amount).label("net_sales"),
            func.sum(SalesInvoiceItem.quantity * cost_expr).label("total_cost"),
        )
        .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
        .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
        .where(SalesInvoice.is_deleted == False, SalesInvoice.status.notin_(["CANCELLED", "DRAFT"]))
    )
    stmt = _t(stmt, SalesInvoice, tenant)
    stmt = _d(stmt, SalesInvoice, from_date, to_date)
    stmt = stmt.group_by(
        SalesInvoiceItem.product_id, Product.sku, SalesInvoiceItem.code, SalesInvoiceItem.name, Product.category
    ).order_by(desc("net_sales")).limit(500)
    rows = (await db.execute(stmt)).all()

    lines = []
    for pid, sku, name, cat, qty, net_s, cost_tot in rows:
        sales_f = float(net_s or 0)
        cost_f = float(cost_tot or 0)
        gp = sales_f - cost_f
        margin_sell = (gp / sales_f * 100) if sales_f > 0 else 0.0
        margin_cost = (gp / cost_f * 100) if cost_f > 0 else 0.0
        lines.append({
            "product_id":        pid or "",
            "sku":               sku or "",
            "product_name":      name or "",
            "category":          cat or "General",
            "sold_qty":          float(qty or 0),
            "cost_value":        round(cost_f, 2),
            "sales_value":       round(sales_f, 2),
            "gross_profit":      round(gp, 2),
            "margin_selling_pct": round(margin_sell, 1),
            "markup_cost_pct":   round(margin_cost, 1),
        })
    return {
        "report_id":    "RPT-MIS-006",
        "sh9_exe":      "GRMARGIN",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_sales":  round(sum(l["sales_value"] for l in lines), 2),
        "total_cost":   round(sum(l["cost_value"] for l in lines), 2),
        "total_profit": round(sum(l["gross_profit"] for l in lines), 2),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# RPT-MRC-002: Rate Variation Report
# GET /api/v1/sales-reports/rate-variation
# ---------------------------------------------------------------------------

@router.get("/rate-variation")
async def rate_variation_report(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    tenant: TenantContext     = Depends(get_tenant_context),
    db: AsyncSession          = Depends(get_company_db),
    current_user              = Depends(get_current_user),
):
    """RPT-MRC-002 -- Rate Variation Report (Billed rate vs MRP / standard price)."""
    stmt = (
        select(
            SalesInvoice.invoice_no,
            SalesInvoice.date,
            func.coalesce(Product.sku, SalesInvoiceItem.code).label("sku"),
            SalesInvoiceItem.name.label("product_name"),
            SalesInvoiceItem.quantity,
            func.coalesce(SalesInvoiceItem.mrp, Product.mrp, Product.price, 0).label("standard_mrp"),
            SalesInvoiceItem.price.label("billed_rate"),
            SalesInvoiceItem.total_amount,
        )
        .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
        .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
        .where(
            SalesInvoice.is_deleted == False,
            SalesInvoice.status.notin_(["CANCELLED", "DRAFT"]),
            func.coalesce(SalesInvoiceItem.mrp, Product.mrp, Product.price, 0) != SalesInvoiceItem.price,
        )
    )
    stmt = _t(stmt, SalesInvoice, tenant)
    stmt = _d(stmt, SalesInvoice, from_date, to_date)
    rows = (await db.execute(stmt.order_by(desc(SalesInvoice.date)).limit(500))).all()

    lines = []
    for inv_no, dt, sku, name, qty, mrp, billed, total in rows:
        mrp_f = float(mrp or 0)
        billed_f = float(billed or 0)
        qty_f = float(qty or 0)
        diff = round((billed_f - mrp_f) * qty_f, 2)
        lines.append({
            "invoice_no":    inv_no or "",
            "date":          str(dt or ""),
            "sku":           sku or "",
            "product_name":  name or "",
            "quantity":      qty_f,
            "standard_mrp":  round(mrp_f, 2),
            "billed_rate":   round(billed_f, 2),
            "rate_variance": round(billed_f - mrp_f, 2),
            "value_impact":  diff,
            "net_amount":    round(float(total or 0), 2),
        })
    return {
        "report_id":    "RPT-MRC-002",
        "sh9_exe":      "SR203800",
        "from_date":    str(from_date or ""),
        "to_date":      str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_lines":  len(lines),
        "lines":        lines,
    }


# ---------------------------------------------------------------------------
# Lightweight Hub KPI & Trend Summary (replaces 7 heavy Hub burst requests)
# GET /api/v1/sales-reports/hub-kpis
# ---------------------------------------------------------------------------

@router.get("/hub-kpis")
async def reports_hub_kpis(
    from_date: Optional[date] = Query(default=None),
    to_date:   Optional[date] = Query(default=None),
    branch_id: Optional[str]  = Query(default=None),
    tenant: TenantContext     = Depends(get_tenant_context),
    db: AsyncSession          = Depends(get_company_db),
    current_user              = Depends(get_current_user),
):
    """Lightweight SQL-aggregated KPI and trend summary for Reporting Center Hub."""
    from ...models.inventory import StockMovement
    from ...models.purchase import PurchaseReceipt, Supplier
    from ...services.stock_ledger_query import get_authoritative_stock_by_product

    effective_branch = (
        branch_id
        if branch_id and branch_id not in ("ALL_STORES", "MAIN_STORE", "ALL")
        else None
    )

    def _scope_inv(stmt):
        if tenant and tenant.company_id:
            stmt = stmt.where(
                (SalesInvoice.company_id == tenant.company_id) | (SalesInvoice.company_id.is_(None))
            )
        if effective_branch:
            stmt = stmt.where(SalesInvoice.branch_id == effective_branch)
        elif tenant and tenant.branch_id and branch_id not in ("ALL_STORES", "MAIN_STORE", "ALL"):
            stmt = stmt.where(
                (SalesInvoice.branch_id == tenant.branch_id) | (SalesInvoice.branch_id.is_(None))
            )
        if from_date:
            stmt = stmt.where(SalesInvoice.date >= from_date)
        if to_date:
            stmt = stmt.where(SalesInvoice.date <= to_date)
        return stmt

    # 1. Sales KPIs + Daily Trend (single SQL query)
    day_stmt = _scope_inv(
        select(
            SalesInvoice.date.label("dt"),
            func.count(SalesInvoice.id).label("bills"),
            func.coalesce(func.sum(func.coalesce(func.nullif(SalesInvoice.net_amount, 0), SalesInvoice.grand_total, 0)), 0).label("net_sales"),
            func.coalesce(func.sum(SalesInvoice.tax_total), 0).label("tax_total"),
        ).where(
            SalesInvoice.is_deleted == False,
            or_(SalesInvoice.status.is_(None), SalesInvoice.status.notin_(["CANCELLED", "DRAFT"])),
        )
    ).group_by(SalesInvoice.date).order_by(SalesInvoice.date.asc())
    day_rows = (await db.execute(day_stmt)).all()

    net_sales = round(sum(float(r.net_sales or 0) for r in day_rows), 2)
    invoice_count = sum(int(r.bills or 0) for r in day_rows)
    tax_total = round(sum(float(r.tax_total or 0) for r in day_rows), 2)
    sales_series = [
        {"month": str(r.dt or ""), "value": round(float(r.net_sales or 0))}
        for r in day_rows[-14:]
    ]

    # 2. Gross margin (COGS vs net sales in SQL)
    cost_expr = func.coalesce(Product.cost_price, Product.buying_price, 0)
    margin_stmt = _scope_inv(
        select(
            func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0).label("item_sales"),
            func.coalesce(func.sum(SalesInvoiceItem.quantity * cost_expr), 0).label("item_cost"),
        )
        .select_from(SalesInvoiceItem)
        .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
        .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
        .where(
            SalesInvoice.is_deleted == False,
            or_(SalesInvoice.status.is_(None), SalesInvoice.status.notin_(["CANCELLED", "DRAFT"])),
        )
    )
    margin_row = (await db.execute(margin_stmt)).one()
    gross_margin = round(float(margin_row[0] or 0) - float(margin_row[1] or 0), 2)
    gross_margin_pct = round((gross_margin / net_sales) * 100, 1) if net_sales > 0 and gross_margin > 0 else 0.0

    # 3. Stock Value & On-Hand Qty (authoritative valuation parity)
    prod_stmt = select(Product.id, Product.cost_price).where(
        Product.is_deleted == False,
        Product.is_active == True,
    )
    if tenant and tenant.company_id:
        prod_stmt = prod_stmt.where(Product.company_id == tenant.company_id)
    prod_rows = (await db.execute(prod_stmt)).all()
    stock_balances = (
        await get_authoritative_stock_by_product(
            db,
            tenant.company_id,
            branch_id=effective_branch or tenant.branch_id,
        )
        if tenant and tenant.company_id
        else {}
    )
    stock_qty = 0.0
    stock_value = 0.0
    for pr in prod_rows:
        qty_d = float(stock_balances.get(pr.id, 0) or 0)
        if qty_d > 0:
            stock_qty += qty_d
            stock_value += qty_d * float(pr.cost_price or 0)
    stock_qty = round(stock_qty, 2)
    stock_value = round(stock_value, 2)

    stock_filters = [StockMovement.is_deleted.is_(False)]
    if tenant and tenant.company_id:
        stock_filters.append(StockMovement.company_id == tenant.company_id)

    # 4. Receivables & Payables (single scalar queries)
    rec_stmt = select(
        func.coalesce(func.sum(func.greatest(func.coalesce(SalesInvoice.grand_total, 0) - func.coalesce(SalesInvoice.paid_amount, 0), 0)), 0)
    ).where(
        SalesInvoice.is_deleted == False,
        SalesInvoice.payment_mode == "CREDIT",
        or_(SalesInvoice.status.is_(None), SalesInvoice.status.notin_(["CANCELLED", "DRAFT"])),
    )
    if tenant and tenant.company_id:
        rec_stmt = rec_stmt.where(SalesInvoice.company_id == tenant.company_id)
    receivables = round(float((await db.execute(rec_stmt)).scalar() or 0), 2)

    pay_stmt = select(func.coalesce(func.sum(Supplier.outstanding), 0)).where(Supplier.is_deleted == False)
    if tenant and tenant.company_id:
        pay_stmt = pay_stmt.where(Supplier.company_id == tenant.company_id)
    payables = round(float((await db.execute(pay_stmt)).scalar() or 0), 2)

    # 5. Purchase trend (top 8 suppliers by GRN value)
    pur_stmt = (
        select(
            func.coalesce(Supplier.name, literal("Supplier")).label("sname"),
            func.coalesce(func.sum(PurchaseReceipt.grand_total), 0).label("amt"),
        )
        .select_from(PurchaseReceipt)
        .outerjoin(Supplier, Supplier.id == PurchaseReceipt.supplier_id)
        .where(PurchaseReceipt.is_deleted == False)
    )
    if tenant and tenant.company_id:
        pur_stmt = pur_stmt.where(PurchaseReceipt.company_id == tenant.company_id)
    if from_date:
        pur_stmt = pur_stmt.where(PurchaseReceipt.created_at >= datetime.combine(from_date, datetime.min.time()))
    if to_date:
        pur_stmt = pur_stmt.where(PurchaseReceipt.created_at < datetime.combine(to_date + timedelta(days=1), datetime.min.time()))
    pur_rows = (await db.execute(pur_stmt.group_by(Supplier.name).order_by(desc("amt")).limit(8))).all()
    purchase_series = [
        {"month": str(r[0] or "Supplier")[:14], "value": round(float(r[1] or 0))}
        for r in pur_rows
    ] or [{"month": "Period Total", "value": 0}]

    # 6. Stock movement daily trend (last 14 dates in period)
    mov_day_col = func.date(StockMovement.created_at)
    mov_stmt = select(
        mov_day_col.label("dt"),
        func.coalesce(func.sum(func.abs(StockMovement.quantity) * func.coalesce(StockMovement.unit_cost, 0)), 0).label("val"),
    ).where(*stock_filters)
    if from_date:
        mov_stmt = mov_stmt.where(StockMovement.created_at >= datetime.combine(from_date, datetime.min.time()))
    if to_date:
        mov_stmt = mov_stmt.where(StockMovement.created_at < datetime.combine(to_date + timedelta(days=1), datetime.min.time()))
    mov_rows = (await db.execute(mov_stmt.group_by(mov_day_col).order_by(mov_day_col.asc()))).all()
    stock_series = [
        {"month": str(r[0] or ""), "value": round(float(r[1] or 0))}
        for r in mov_rows[-14:]
    ] or [{"month": "Current Stock", "value": round(stock_value)}]

    margin_series = [
        {"month": pt["month"], "value": round((pt["value"] * gross_margin_pct) / 100) if gross_margin_pct > 0 else 0}
        for pt in sales_series
    ]

    return {
        "from_date": str(from_date or ""),
        "to_date": str(to_date or ""),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "kpis": {
            "net_sales": net_sales,
            "invoice_count": invoice_count,
            "tax_total": tax_total,
            "stock_value": stock_value,
            "stock_qty": stock_qty,
            "receivables": receivables,
            "payables": payables,
            "gross_margin": gross_margin,
            "gross_margin_pct": gross_margin_pct,
        },
        "series": {
            "sales": sales_series or [{"month": str(to_date or date.today()), "value": round(net_sales)}],
            "purchase": purchase_series,
            "stock": stock_series,
            "margin": margin_series or [{"month": str(to_date or date.today()), "value": 0}],
        },
    }
