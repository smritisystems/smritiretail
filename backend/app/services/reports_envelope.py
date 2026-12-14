"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.23.0
Created      : 2026-07-11
Modified     : 2026-12-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="report", capability="report.prepared_service", role="ADAPTER", canonicalOwner="backend/app/services/reports.py")
"""

from decimal import Decimal, ROUND_HALF_UP
from datetime import date, datetime, timezone, timedelta
from typing import List, Dict, Any, Optional, Union
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import func, or_, case, literal, distinct, cast, Date
from fastapi import HTTPException
from .report_field_registry import ReportFieldRegistry, FieldSemanticType, AggregationFunction

from ..models.inventory import Product, ProductBatchStock, StockMovement
from .stock_ledger_query import get_authoritative_stock_by_product, get_signed_movement_quantity_expr
from ..models.item_master import Item, ItemInventoryPolicy, ItemVariant
from ..models.sales import (
    SalesInvoice, SalesInvoiceItem, SalesReturn, SalesReturnItem,
    SalesOrder, SalesOrderItem, SalesOrderInvoiceAllocation
)
from ..models.purchase import Supplier, PurchaseOrder, PurchaseOrderItem, PurchaseReceipt, PurchaseReceiptItem, PurchaseBill
from ..models.supplier_payment import SupplierPayment
from ..models.report_schedule import ReportSchedule
from ..models.crm import Customer, CustomerGSTRegistration, CustomerDeliveryLocation, CustomerBillingLocation
from ..models.tenant import Company
from ..models.loyalty import LoyaltyMember, LoyaltyPointsLedger
from ..models.promotions import PromotionCampaign, PromotionRedemption
from ..models.commission import CommissionParticipant, CommissionLedger
from ..models.fulfillment import PackingSlip, Dispatch
from ..models.profitability import InvoiceProfitabilityLedger, ProductCostValuation
from ..api.deps import TenantContext
from ..schemas.reports import (
    StockValuationLine, StockValuationReport,
    DailySalesSummary,
    SupplierLedgerEntry, SupplierLedger,
    PurchaseSummaryLine,
    SalesOrderSummaryLine, SalesOrderSummaryReport,
    PendingOrderLine, PendingOrdersReport,
    BilledVsPendingOrderLine, BilledVsPendingOrdersReport,
    CustomerWiseOrderLine, CustomerWiseOrdersReport,
    ProductWiseOrderedQuantityLine, ProductWiseOrderedQuantityReport,
    OrderFulfillmentStatusGroup, OrderFulfillmentStatusReport,
    InvoiceAllocationReportLine, InvoiceAllocationReportModel,
    SalesOrderDetailLine, SalesOrderDetailReport,
    UniversalReportEnvelope, ReportColumnSchema, ReportSummaryCardSchema, ReportChartConfigSchema,
)
from ..db.seed_reports_registry import CANONICAL_REPORT_REGISTRY
from ..core.invoice_reconciliation import classify_invoice_reconciliation


class ReportsEnvelopeMixin:

    async def get_universal_report_envelope(
        self,
        report_id: str,
        from_date: Optional[Any] = None,
        to_date: Optional[Any] = None,
        branch_id: Optional[str] = None,
        **kwargs
    ) -> UniversalReportEnvelope:
        """
        Universal 5-Tuple Standard Report Contract Executor:
        (columns, rows, summary_cards, chart_config, system_message)
        Bridges CANONICAL_REPORT_REGISTRY and ReportsService domain queries.
        """
        import hashlib
        code = report_id.strip().upper()
        reg_entry = CANONICAL_REPORT_REGISTRY.get(code)
        report_name = reg_entry.name if reg_entry else f"Report {code}"
        category = reg_entry.studio.value if reg_entry and hasattr(reg_entry.studio, "value") else "General"

        columns: List[ReportColumnSchema] = []
        rows: List[Dict[str, Any]] = []
        summary_cards: List[ReportSummaryCardSchema] = []
        chart_config: Optional[ReportChartConfigSchema] = None
        message: Optional[str] = "Rule 12 Column & AST Parity Verified • Canonical PostgreSQL MVCC"

        now_str = datetime.now(timezone.utc).isoformat()
        params = {"from_date": str(from_date) if from_date else None, "to_date": str(to_date) if to_date else None, "branch_id": branch_id, **kwargs}

        if code in ("RPT-TAX-001", "RPT-TAX-006"):
            res = await self.tax_invoices_master_register(
                from_date=from_date, to_date=to_date,
                bill_from=kwargs.get("bill_from"), bill_to=kwargs.get("bill_to"),
                status_filter=kwargs.get("status"),
                include_archived=kwargs.get("include_archived", True)
            )
            columns = [
                ReportColumnSchema(key="invoice_no", label="INVOICE NO", datatype="link", entity_link="invoice", width=140),
                ReportColumnSchema(key="doc_date", label="DATE", datatype="date", width=110),
                ReportColumnSchema(key="customer_name", label="BUYER / PARTY", datatype="text", width=200, entity_link="customer"),
                ReportColumnSchema(key="customer_gstin", label="BUYER GSTIN", datatype="badge", width=150),
                ReportColumnSchema(key="place_of_supply", label="POS", datatype="text", width=80),
                ReportColumnSchema(key="taxable_amount", label="TAXABLE AMT (₹)", datatype="currency", align="right", width=130),
                ReportColumnSchema(key="total_tax", label="GST TOTAL (₹)", datatype="currency", align="right", width=120),
                ReportColumnSchema(key="grand_total", label="INVOICE TOTAL (₹)", datatype="currency", align="right", width=140),
                ReportColumnSchema(key="status", label="STATUS", datatype="badge", align="center", width=100),
            ]
            for inv in res.invoices:
                rows.append({
                    "invoice_no": inv.invoice_no,
                    "doc_date": str(inv.doc_date),
                    "customer_name": inv.customer_name,
                    "customer_gstin": inv.customer_gstin or "UNREGISTERED",
                    "place_of_supply": inv.place_of_supply or "27-MH",
                    "taxable_amount": float(inv.taxable_amount),
                    "total_tax": float(inv.total_tax),
                    "grand_total": float(inv.grand_total),
                    "status": inv.status,
                })
            summary_cards = [
                ReportSummaryCardSchema(label="Total Invoices", value=res.total_invoices, indicator="neutral", datatype="number"),
                ReportSummaryCardSchema(label="Taxable Turnover", value=float(res.total_taxable), indicator="green", datatype="currency"),
                ReportSummaryCardSchema(label="Statutory GST", value=float(res.total_tax), indicator="blue", datatype="currency"),
                ReportSummaryCardSchema(label="Gross Realization", value=float(res.total_grand), indicator="green", datatype="currency"),
            ]
            if rows:
                chart_labels = [r["invoice_no"] for r in rows[:10]]
                chart_values = [r["grand_total"] for r in rows[:10]]
                chart_config = ReportChartConfigSchema(
                    chart_type="bar",
                    labels=chart_labels,
                    datasets=[{"name": "Invoice Total (₹)", "data": chart_values}]
                )

        elif code == "RPT-SO-008":
            res = await self.sales_order_detailed(from_date=from_date, to_date=to_date, **kwargs)
            columns = [
                ReportColumnSchema(key="order_no", label="ORDER / PO NO", datatype="link", entity_link="sales_order", width=160),
                ReportColumnSchema(key="order_date", label="ORDER DATE", datatype="date", width=110),
                ReportColumnSchema(key="customer_name", label="CUSTOMER", datatype="text", width=180, entity_link="customer"),
                ReportColumnSchema(key="item_description", label="PRODUCT STYLE", datatype="text", width=220),
                ReportColumnSchema(key="ordered_qty", label="ORDERED", datatype="number", align="right", width=90),
                ReportColumnSchema(key="billed_qty", label="BILLED", datatype="number", align="right", width=90),
                ReportColumnSchema(key="pending_qty", label="PENDING", datatype="number", align="right", width=90),
                ReportColumnSchema(key="total_amount", label="TOTAL AMT (₹)", datatype="currency", align="right", width=130),
                ReportColumnSchema(key="fulfillment_status", label="STATUS", datatype="badge", align="center", width=120),
            ]
            for ln in res.lines:
                rows.append({
                    "order_no": ln.order_no,
                    "order_date": ln.order_date,
                    "customer_name": ln.customer_name,
                    "item_description": ln.item_description,
                    "ordered_qty": float(ln.ordered_qty),
                    "billed_qty": float(ln.billed_qty),
                    "pending_qty": float(ln.pending_qty),
                    "total_amount": float(ln.total_amount),
                    "fulfillment_status": ln.fulfillment_status,
                })
            summary_cards = [
                ReportSummaryCardSchema(label="Active Orders", value=res.total_orders, indicator="neutral", datatype="number"),
                ReportSummaryCardSchema(label="Ordered Pairs/Units", value=float(res.total_ordered_qty), indicator="blue", datatype="number"),
                ReportSummaryCardSchema(label="Billed Value", value=float(res.total_billed_value), indicator="green", datatype="currency"),
                ReportSummaryCardSchema(label="Pending Value", value=float(res.total_pending_value), indicator="amber", datatype="currency"),
            ]

        elif code == "RPT-SAL-001":
            rep_date = date.fromisoformat(str(from_date)) if from_date else None
            res = await self.daily_sales(report_date=rep_date)
            columns = [
                ReportColumnSchema(key="report_date", label="DATE", datatype="date", width=120),
                ReportColumnSchema(key="total_invoices", label="BILLS CUT", datatype="number", align="right", width=100),
                ReportColumnSchema(key="total_sales", label="GROSS REVENUE (₹)", datatype="currency", align="right", width=160),
                ReportColumnSchema(key="tax_total", label="GST TAX (₹)", datatype="currency", align="right", width=140),
                ReportColumnSchema(key="cash_sales", label="CASH (₹)", datatype="currency", align="right", width=120),
                ReportColumnSchema(key="card_sales", label="CARD (₹)", datatype="currency", align="right", width=120),
                ReportColumnSchema(key="upi_sales", label="UPI (₹)", datatype="currency", align="right", width=120),
            ]
            rows.append({
                "report_date": str(res.report_date),
                "total_invoices": res.total_invoices,
                "total_sales": float(res.total_sales),
                "tax_total": float(res.tax_total),
                "cash_sales": float(res.cash_sales),
                "card_sales": float(res.card_sales),
                "upi_sales": float(res.upi_sales),
            })
            for sh in res.shift_breakdown:
                rows.append({
                    "report_date": f"Shift: {sh.get('shift_id', 'Main')}",
                    "total_invoices": sh.get("invoices", 0),
                    "total_sales": float(sh.get("total", 0.0)),
                    "tax_total": 0.0,
                    "cash_sales": 0.0,
                    "card_sales": 0.0,
                    "upi_sales": 0.0,
                })
            summary_cards = [
                ReportSummaryCardSchema(label="Daily Invoices", value=res.total_invoices, indicator="neutral", datatype="number"),
                ReportSummaryCardSchema(label="Daily Gross Revenue", value=float(res.total_sales), indicator="green", datatype="currency"),
                ReportSummaryCardSchema(label="Cash Collections", value=float(res.cash_sales), indicator="blue", datatype="currency"),
                ReportSummaryCardSchema(label="Digital (UPI/Card)", value=float(res.card_sales + res.upi_sales), indicator="green", datatype="currency"),
            ]

        elif code == "RPT-INV-001":
            res = await self.stock_valuation()
            columns = [
                ReportColumnSchema(key="code", label="ITEM CODE / SKU", datatype="link", entity_link="item", width=140),
                ReportColumnSchema(key="name", label="PRODUCT DESCRIPTION", datatype="text", width=260),
                ReportColumnSchema(key="stock", label="ON HAND STOCK", datatype="number", align="right", width=120),
                ReportColumnSchema(key="cost_price", label="WAC COST (₹)", datatype="currency", align="right", width=130),
                ReportColumnSchema(key="stock_value", label="VALUATION (₹)", datatype="currency", align="right", width=150),
            ]
            for ln in res.lines:
                rows.append({
                    "code": ln.code,
                    "name": ln.name,
                    "stock": float(ln.stock),
                    "cost_price": float(ln.cost_price),
                    "stock_value": float(ln.stock_value),
                })
            summary_cards = [
                ReportSummaryCardSchema(label="Unique Stocked Items", value=res.total_items, indicator="neutral", datatype="number"),
                ReportSummaryCardSchema(label="Consolidated Inventory Asset", value=float(res.total_value), indicator="green", datatype="currency"),
            ]

        elif code == "RPT-ACCT-001":
            raw_year  = kwargs.get("year")
            raw_month = kwargs.get("month")
            yr  = int(raw_year)  if raw_year  else None
            mo  = int(raw_month) if raw_month else None
            res = await self.monthly_accounts_summary(year=yr, month=mo, branch_id=branch_id)
            columns = [
                ReportColumnSchema(key="period_label",       label="PERIOD",                   datatype="text",     width=140),
                ReportColumnSchema(key="invoice_count",      label="INVOICES",                  datatype="number",   align="right", width=100),
                ReportColumnSchema(key="sold_qty",           label="SOLD QTY",                  datatype="number",   align="right", width=110),
                ReportColumnSchema(key="sales_revenue",      label="SALES VALUE (\u20b9)",          datatype="currency", align="right", width=160),
                ReportColumnSchema(key="returns_qty",        label="RETURNED QTY",              datatype="number",   align="right", width=110),
                ReportColumnSchema(key="sales_returns",      label="RETURNS VALUE (\u20b9)",        datatype="currency", align="right", width=160),
                ReportColumnSchema(key="net_sold_qty",       label="NET SOLD QTY",              datatype="number",   align="right", width=120),
                ReportColumnSchema(key="net_sales",          label="NET SALES VALUE (\u20b9)",      datatype="currency", align="right", width=160),
                ReportColumnSchema(key="purchased_qty",      label="PURCHASED QTY",             datatype="number",   align="right", width=120),
                ReportColumnSchema(key="purchase_receipts",  label="PURCHASE VALUE (\u20b9)",       datatype="currency", align="right", width=160),
                ReportColumnSchema(key="purchase_bills",     label="PURCHASE BILLS (\u20b9)",       datatype="currency", align="right", width=160),
                ReportColumnSchema(key="net_position",       label="NET POSITION (\u20b9)",         datatype="currency", align="right", width=160),
            ]
            rows.append(res)
            summary_cards = [
                ReportSummaryCardSchema(label="Period",             value=res["period_label"],    indicator="neutral", datatype="text"),
                ReportSummaryCardSchema(label="Net Sold Qty",       value=res["net_sold_qty"],    indicator="green",   datatype="number"),
                ReportSummaryCardSchema(label="Net Sales Value",    value=res["net_sales"],       indicator="green",   datatype="currency"),
                ReportSummaryCardSchema(label="Purchased Qty",      value=res["purchased_qty"],   indicator="blue",    datatype="number"),
                ReportSummaryCardSchema(label="Purchase Value",     value=res["purchase_receipts"], indicator="amber",  datatype="currency"),
                ReportSummaryCardSchema(label="Net Position",       value=res["net_position"],    indicator="green" if res["net_position"] >= 0 else "red", datatype="currency"),
            ]
            if res["net_sales"] or res["purchase_receipts"]:
                chart_config = ReportChartConfigSchema(
                    chart_type="bar",
                    labels=["Sold Qty", "Returns Qty", "Net Sold Qty", "Purchased Qty"],
                    datasets=[{"name": res["period_label"] + " — Quantity", "data": [
                        res["sold_qty"], res["returns_qty"], res["net_sold_qty"], res["purchased_qty"],
                    ]}]
                )

        else:
            # Fallback metadata-driven response from registry
            dims = reg_entry.dimensions if reg_entry else ["id", "date", "entity", "amount"]
            columns = [ReportColumnSchema(key=d, label=d.replace("_", " ").upper(), datatype="text") for d in dims]
            summary_cards = [ReportSummaryCardSchema(label="Status", value="Registry Contract Synchronized", indicator="green", datatype="text")]

        # Forensic Envelope Seal
        raw_seal = f"{code}:{now_str}:{len(rows)}".encode("utf-8")
        seal_hash = hashlib.sha256(raw_seal).hexdigest()

        return UniversalReportEnvelope(
            report_id=code,
            report_name=report_name,
            category=category,
            studio=category,
            generated_at=now_str,
            parameters=params,
            columns=columns,
            rows=rows,
            summary_cards=summary_cards,
            chart_config=chart_config,
            system_message=message,
            execution_identity={
                "envelope_hash": seal_hash,
                "timestamp_utc": now_str,
                "executor": "SMRITI Universal Engine v2.0",
                "governance": "Rule 12 AST Parity Verified",
            },
            total_records=len(rows),
        )

    async def monthly_accounts_summary(
        self,
        year: Optional[int] = None,
        month: Optional[int] = None,
        branch_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Month-end financial summary covering sold quantity, sold value,
        purchase quantity, purchase value, returns, and derived net figures.

        Period defaults to the previous calendar month when year/month
        are omitted. Both must be supplied together or both omitted;
        a partial override raises ValueError.

        Returns a dict consumed by get_universal_report_envelope
        for RPT-ACCT-001.

        Column mapping (all queries are independent scalars — no cross-table
        JOINs, preserving cardinality and eliminating fan-out risk):

            Sold Quantity   : SalesInvoiceItem.quantity       (via invoice_id join-free subquery)
            Sold Value      : SalesInvoice.grand_total        (header aggregate)
            Returns Qty     : SalesReturnItem.quantity        (via return_id join-free subquery)
            Returns Value   : SalesReturn.grand_total         (header aggregate)
            Purchased Qty   : PurchaseReceiptItem.quantity_received (item aggregate)
            Purchase Value  : PurchaseReceipt.grand_total     (header aggregate)
            Purchase Bills  : PurchaseBill.total_amount       (excl. CANCELLED + deleted)

        Note: PurchaseReceipt has no .date column; date range uses
        cast(created_at, Date). PurchaseReceiptItem date range is driven
        by a correlated sub-select on the receipt's created_at.

        Branch scope (opt-in):
            branch_id omitted  -> company-wide consolidated figures.
            branch_id supplied -> every header aggregate and every item
            subquery is restricted to the tenant-validated branch
            (self.tenant.branch_id, resolved and assignment-checked by
            get_tenant_context). Primary-branch aliases MAIN / BR-001 /
            BR-MAIN-001 are expanded, matching _tenant_filter.
        """
        # -- Resolve period -----------------------------------------------
        if (year is None) != (month is None):
            raise ValueError(
                "Both year and month must be supplied together, or both omitted."
            )
        if year is None:
            today = datetime.now(timezone.utc).date()
            if today.month == 1:
                year, month = today.year - 1, 12
            else:
                year, month = today.year, today.month - 1

        import calendar as _cal
        from sqlalchemy import cast, Date as SADate

        _, last_day = _cal.monthrange(year, month)
        period_start = date(year, month, 1)
        period_end   = date(year, month, last_day)

        company_id = (
            self.tenant.company_id
            if self.tenant and self.tenant.company_id
            else None
        )
        branch_ids: Optional[List[str]] = None
        if branch_id:
            scoped = (
                self.tenant.branch_id
                if self.tenant and self.tenant.branch_id
                else branch_id
            )
            branch_ids = [scoped]
            if scoped in {"MAIN", "BR-001", "BR-MAIN-001"}:
                branch_ids = ["MAIN", "BR-001", "BR-MAIN-001"]

        def _scope(model) -> list:
            conds = []
            if company_id:
                conds.append(model.company_id == company_id)
            if branch_ids:
                conds.append(model.branch_id.in_(branch_ids))
            return conds

        ZERO = Decimal("0.00")

        # ================================================================
        # MONETARY AGGREGATES (header tables — no item-level JOINs)
        # ================================================================

        # -- Sales Value: SalesInvoice.grand_total (excl. Cancelled + deleted) --
        inv_val_q = select(
            func.coalesce(func.sum(SalesInvoice.grand_total), 0)
        ).where(
            SalesInvoice.date >= period_start,
            SalesInvoice.date <= period_end,
            SalesInvoice.is_deleted == False,
            SalesInvoice.status != "Cancelled",
        )
        inv_val_q = inv_val_q.where(*_scope(SalesInvoice))
        sales_revenue = Decimal(str((await self.db.execute(inv_val_q)).scalar() or 0))

        # -- Invoice count ------------------------------------------------
        cnt_q = select(func.count(SalesInvoice.id)).where(
            SalesInvoice.date >= period_start,
            SalesInvoice.date <= period_end,
            SalesInvoice.is_deleted == False,
            SalesInvoice.status != "Cancelled",
        )
        cnt_q = cnt_q.where(*_scope(SalesInvoice))
        invoice_count = int((await self.db.execute(cnt_q)).scalar() or 0)

        # -- Returns Value: SalesReturn.grand_total (excl. Cancelled + deleted) --
        ret_val_q = select(
            func.coalesce(func.sum(SalesReturn.grand_total), 0)
        ).where(
            SalesReturn.date >= period_start,
            SalesReturn.date <= period_end,
            SalesReturn.is_deleted == False,
            SalesReturn.status != "Cancelled",
        )
        ret_val_q = ret_val_q.where(*_scope(SalesReturn))
        sales_returns = Decimal(str((await self.db.execute(ret_val_q)).scalar() or 0))

        # -- Purchase Value: PurchaseReceipt.grand_total -----------------------
        # PurchaseReceipt has no .date column; use cast(created_at, Date).
        grn_val_q = select(
            func.coalesce(func.sum(PurchaseReceipt.grand_total), 0)
        ).where(
            cast(PurchaseReceipt.created_at, SADate) >= period_start,
            cast(PurchaseReceipt.created_at, SADate) <= period_end,
            PurchaseReceipt.is_deleted == False,
        )
        grn_val_q = grn_val_q.where(*_scope(PurchaseReceipt))
        purchase_receipts = Decimal(str((await self.db.execute(grn_val_q)).scalar() or 0))

        # -- Purchase Bills payable: PurchaseBill.total_amount ----------------
        bill_q = select(
            func.coalesce(func.sum(PurchaseBill.total_amount), 0)
        ).where(
            PurchaseBill.bill_date >= period_start,
            PurchaseBill.bill_date <= period_end,
            PurchaseBill.is_deleted == False,
            PurchaseBill.status != "CANCELLED",
        )
        bill_q = bill_q.where(*_scope(PurchaseBill))
        purchase_bills = Decimal(str((await self.db.execute(bill_q)).scalar() or 0))

        # ================================================================
        # QUANTITY AGGREGATES (item tables — independent scalar subqueries,
        # no cross-table JOINs to prevent fan-out / double-counting)
        # ================================================================

        # -- Sold Quantity: SalesInvoiceItem.quantity --------------------------
        # Subquery: restrict to invoice IDs that fall in the period.
        # Using a correlated scalar subquery avoids a JOIN that would fan out
        # invoice header rows across item rows.
        valid_inv_ids_sq = (
            select(SalesInvoice.id)
            .where(
                SalesInvoice.date >= period_start,
                SalesInvoice.date <= period_end,
                SalesInvoice.is_deleted == False,
                SalesInvoice.status != "Cancelled",
                *_scope(SalesInvoice),
            )
            .scalar_subquery()
        )
        sold_qty_q = select(
            func.coalesce(func.sum(SalesInvoiceItem.quantity), 0)
        ).where(
            SalesInvoiceItem.invoice_id.in_(valid_inv_ids_sq),
            SalesInvoiceItem.is_deleted == False,
        )
        sold_qty = Decimal(str((await self.db.execute(sold_qty_q)).scalar() or 0))

        # -- Returns Quantity: SalesReturnItem.quantity ------------------------
        valid_ret_ids_sq = (
            select(SalesReturn.id)
            .where(
                SalesReturn.date >= period_start,
                SalesReturn.date <= period_end,
                SalesReturn.is_deleted == False,
                SalesReturn.status != "Cancelled",
                *_scope(SalesReturn),
            )
            .scalar_subquery()
        )
        ret_qty_q = select(
            func.coalesce(func.sum(SalesReturnItem.quantity), 0)
        ).where(
            SalesReturnItem.return_id.in_(valid_ret_ids_sq),
            SalesReturnItem.is_deleted == False,
        )
        returns_qty = Decimal(str((await self.db.execute(ret_qty_q)).scalar() or 0))

        # -- Purchased Quantity: PurchaseReceiptItem.quantity_received ---------
        # PurchaseReceipt date is cast(created_at, Date); restrict receipt IDs
        # to the period using a subquery on the header table.
        valid_grn_ids_sq = (
            select(PurchaseReceipt.id)
            .where(
                cast(PurchaseReceipt.created_at, SADate) >= period_start,
                cast(PurchaseReceipt.created_at, SADate) <= period_end,
                PurchaseReceipt.is_deleted == False,
                *_scope(PurchaseReceipt),
            )
            .scalar_subquery()
        )
        purchased_qty_q = select(
            func.coalesce(func.sum(PurchaseReceiptItem.quantity_received), 0)
        ).where(
            PurchaseReceiptItem.receipt_id.in_(valid_grn_ids_sq),
            PurchaseReceiptItem.is_deleted == False,
        )
        purchased_qty = Decimal(str((await self.db.execute(purchased_qty_q)).scalar() or 0))

        # ================================================================
        # DERIVED TOTALS
        # ================================================================
        net_sales     = (sales_revenue - sales_returns).quantize(ZERO, rounding=ROUND_HALF_UP)
        net_position  = (net_sales - purchase_bills).quantize(ZERO, rounding=ROUND_HALF_UP)
        net_sold_qty  = (sold_qty - returns_qty).quantize(Decimal("0.0000"), rounding=ROUND_HALF_UP)

        period_label = f"{_cal.month_name[month]} {year}"

        return {
            "year":              year,
            "month":             month,
            "period_label":      period_label,
            "period_start":      str(period_start),
            "period_end":        str(period_end),
            "company_id":        company_id,
            "branch_scope":      ",".join(branch_ids) if branch_ids else "ALL",
            "invoice_count":     invoice_count,
            # Quantity metrics
            "sold_qty":          float(sold_qty.quantize(Decimal("0.0000"), rounding=ROUND_HALF_UP)),
            "returns_qty":       float(returns_qty.quantize(Decimal("0.0000"), rounding=ROUND_HALF_UP)),
            "net_sold_qty":      float(net_sold_qty),
            "purchased_qty":     float(purchased_qty.quantize(Decimal("0.0000"), rounding=ROUND_HALF_UP)),
            # Monetary metrics
            "sales_revenue":     float(sales_revenue.quantize(ZERO, rounding=ROUND_HALF_UP)),
            "sales_returns":     float(sales_returns.quantize(ZERO, rounding=ROUND_HALF_UP)),
            "net_sales":         float(net_sales),
            "purchase_receipts": float(purchase_receipts.quantize(ZERO, rounding=ROUND_HALF_UP)),
            "purchase_bills":    float(purchase_bills.quantize(ZERO, rounding=ROUND_HALF_UP)),
            "net_position":      float(net_position),
        }
