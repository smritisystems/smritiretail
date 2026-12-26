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


class ReportsSalesAnalyticsMixin:

    async def bill_wise_sales(self, from_date=None, to_date=None, limit: Optional[int] = None, offset: int = 0):
        """RPT-TAX-002 -- Bill-wise Sales (SQL-projected without ORM item cascade)."""
        from ..schemas.reports import BillWiseSalesLine, BillWiseSalesReport

        item_count_sq = (
            select(
                SalesInvoiceItem.invoice_id.label("invoice_id"),
                func.count(SalesInvoiceItem.id).label("items_count"),
            )
            .where(SalesInvoiceItem.is_deleted == False)
            .group_by(SalesInvoiceItem.invoice_id)
            .subquery()
        )
        base_stmt = select(SalesInvoice).where(
            SalesInvoice.is_deleted == False,
            or_(SalesInvoice.status.is_(None), func.upper(SalesInvoice.status).notin_(("DRAFT", "HOLD"))),
        )
        base_stmt = self._tenant_filter(base_stmt, SalesInvoice)
        base_stmt = self._date_filter(base_stmt, SalesInvoice, from_date, to_date)
        where_clauses = base_stmt._where_criteria

        gross_col = func.coalesce(SalesInvoice.grand_total, 0)
        disc_col = func.coalesce(SalesInvoice.discount_amount, 0)
        net_col = func.coalesce(func.nullif(SalesInvoice.net_amount, 0), SalesInvoice.grand_total, 0)
        tax_col = func.coalesce(SalesInvoice.tax_total, 0)

        stmt = (
            select(
                SalesInvoice.id,
                SalesInvoice.invoice_no,
                SalesInvoice.date,
                SalesInvoice.customer_name,
                SalesInvoice.payment_mode,
                gross_col.label("gross_amount"),
                disc_col.label("discount"),
                net_col.label("net_amount"),
                tax_col.label("tax_amount"),
                func.coalesce(item_count_sq.c.items_count, 0).label("items_count"),
            )
            .outerjoin(item_count_sq, item_count_sq.c.invoice_id == SalesInvoice.id)
            .where(*where_clauses)
            .order_by(SalesInvoice.date.desc(), SalesInvoice.id)
        )

        if limit is not None or offset:
            agg_row = (
                await self.db.execute(
                    select(
                        func.count(SalesInvoice.id),
                        func.coalesce(func.sum(gross_col), 0),
                        func.coalesce(func.sum(disc_col), 0),
                        func.coalesce(func.sum(net_col), 0),
                        func.coalesce(func.sum(tax_col), 0),
                    ).where(*where_clauses)
                )
            ).one()
            total_bills = int(agg_row[0] or 0)
            tg = Decimal(str(agg_row[1] or "0.00"))
            td = Decimal(str(agg_row[2] or "0.00"))
            tn = Decimal(str(agg_row[3] or "0.00"))
            tt = Decimal(str(agg_row[4] or "0.00"))
            if offset:
                stmt = stmt.offset(offset)
            if limit is not None:
                stmt = stmt.limit(limit)
            rows = (await self.db.execute(stmt)).all()
        else:
            rows = (await self.db.execute(stmt)).all()
            total_bills = len(rows)
            tg = sum((Decimal(str(r.gross_amount or "0")) for r in rows), Decimal("0.00"))
            td = sum((Decimal(str(r.discount or "0")) for r in rows), Decimal("0.00"))
            tn = sum((Decimal(str(r.net_amount or "0")) for r in rows), Decimal("0.00"))
            tt = sum((Decimal(str(r.tax_amount or "0")) for r in rows), Decimal("0.00"))

        lines = [
            BillWiseSalesLine(
                invoice_id=r.id,
                invoice_number=r.invoice_no or r.id,
                invoice_date=str(r.date or ""),
                customer_name=r.customer_name,
                payment_mode=r.payment_mode,
                gross_amount=Decimal(str(r.gross_amount or "0")),
                discount=Decimal(str(r.discount or "0")),
                net_amount=Decimal(str(r.net_amount or "0")),
                tax_amount=Decimal(str(r.tax_amount or "0")),
                items_count=int(r.items_count or 0),
            )
            for r in rows
        ]
        return BillWiseSalesReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_bills=total_bills,
            total_gross=tg,
            total_discount=td,
            total_net=tn,
            total_tax=tt,
            lines=lines,
        )

    async def item_wise_sales(self, from_date=None, to_date=None, limit: Optional[int] = None, offset: int = 0):
        """RPT-TAX-003 -- Item-wise Sales (SQL GROUP BY aggregation)."""
        from ..schemas.reports import ItemWiseSalesLine, ItemWiseSalesReport

        key_col = func.coalesce(
            SalesInvoiceItem.variant_id,
            SalesInvoiceItem.product_id,
            SalesInvoiceItem.code,
            literal("UNKNOWN"),
        ).label("agg_key")
        pid_col = func.coalesce(SalesInvoiceItem.product_id, SalesInvoiceItem.code, literal("UNKNOWN")).label("pid")
        code_col = func.coalesce(
            func.nullif(ItemVariant.variant_sku, ""),
            func.nullif(Item.item_code, ""),
            Product.code,
            SalesInvoiceItem.code,
            literal(""),
        ).label("p_code")
        name_col = func.coalesce(
            func.nullif(Item.item_name, ""),
            Product.name,
            SalesInvoiceItem.name,
            literal("UNKNOWN"),
        ).label("p_name")
        barcode_col = Product.barcode.label("barcode")
        hsn_col = func.coalesce(
            ItemVariant.hsn_code,
            Item.hsn_code,
            SalesInvoiceItem.hsn_code,
            Product.hsn_code,
        ).label("hsn")
        item_id_col = func.coalesce(SalesInvoiceItem.item_id, ItemVariant.item_id).label("item_id")

        base_stmt = (
            select(SalesInvoice.id)
            .join(SalesInvoiceItem, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .where(SalesInvoice.is_deleted == False, self._completed_invoice_filter())
        )
        base_stmt = self._tenant_filter(base_stmt, SalesInvoice)
        base_stmt = self._date_filter(base_stmt, SalesInvoice, from_date, to_date)
        where_clauses = base_stmt._where_criteria

        net_expr = func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0)
        qty_expr = func.coalesce(func.sum(SalesInvoiceItem.quantity), 0)

        grouped_stmt = (
            select(
                key_col,
                func.max(pid_col).label("product_id"),
                func.max(item_id_col).label("item_id"),
                func.max(SalesInvoiceItem.variant_id).label("variant_id"),
                func.max(code_col).label("product_code"),
                func.max(barcode_col).label("barcode"),
                func.max(name_col).label("product_name"),
                func.max(hsn_col).label("hsn_code"),
                qty_expr.label("qty_sold"),
                net_expr.label("net_amount"),
                func.coalesce(func.sum(SalesInvoiceItem.tax_amount), 0).label("tax_amount"),
            )
            .select_from(SalesInvoice)
            .join(SalesInvoiceItem, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .outerjoin(Product, Product.id == SalesInvoiceItem.product_id)
            .outerjoin(ItemVariant, ItemVariant.id == SalesInvoiceItem.variant_id)
            .outerjoin(Item, Item.id == func.coalesce(ItemVariant.item_id, SalesInvoiceItem.item_id))
            .where(*where_clauses)
            .group_by(key_col)
            .order_by(net_expr.desc())
        )

        if limit is not None or offset:
            subq = grouped_stmt.subquery()
            tot_row = (
                await self.db.execute(
                    select(
                        func.count().label("cnt"),
                        func.coalesce(func.sum(subq.c.qty_sold), 0),
                        func.coalesce(func.sum(subq.c.net_amount), 0),
                    )
                )
            ).one()
            total_items = int(tot_row[0] or 0)
            total_qty = Decimal(str(tot_row[1] or "0.0000"))
            total_net = Decimal(str(tot_row[2] or "0.00"))
            paged_stmt = grouped_stmt
            if offset:
                paged_stmt = paged_stmt.offset(offset)
            if limit is not None:
                paged_stmt = paged_stmt.limit(limit)
            rows = (await self.db.execute(paged_stmt)).all()
        else:
            rows = (await self.db.execute(grouped_stmt)).all()
            total_items = len(rows)
            total_qty = sum((Decimal(str(r.qty_sold or "0")) for r in rows), Decimal("0.0000"))
            total_net = sum((Decimal(str(r.net_amount or "0")) for r in rows), Decimal("0.00"))

        lines: List[ItemWiseSalesLine] = []
        telemetry_logged = 0
        for r in rows:
            if r.variant_id is None and r.product_id and r.product_id != "UNKNOWN" and telemetry_logged < 25:
                telemetry_logged += 1
                try:
                    from .legacy_product_telemetry import LegacyProductTelemetrySink
                    LegacyProductTelemetrySink.record_fallback_invoked(
                        company_id=getattr(self.tenant, "company_id", "DEFAULT"),
                        caller="ReportsService.item_wise_sales",
                        product_id=str(r.product_id),
                        reason="VARIANT_ID_NULL",
                    )
                except Exception:
                    pass
            net_val = Decimal(str(r.net_amount or "0.00"))
            lines.append(
                ItemWiseSalesLine(
                    product_id=str(r.product_id or "UNKNOWN"),
                    item_id=r.item_id,
                    variant_id=r.variant_id,
                    product_code=str(r.product_code or ""),
                    sku_code=str(r.product_code or ""),
                    barcode=r.barcode,
                    product_name=str(r.product_name or r.product_id or ""),
                    hsn_code=r.hsn_code,
                    qty_sold=Decimal(str(r.qty_sold or "0.0000")),
                    gross_amount=net_val,
                    discount=Decimal("0.00"),
                    net_amount=net_val,
                    tax_amount=Decimal(str(r.tax_amount or "0.00")),
                    return_qty=Decimal("0.0000"),
                )
            )

        return ItemWiseSalesReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_items=total_items,
            total_qty=total_qty,
            total_net=total_net,
            lines=lines,
        )

    async def tax_register(self, from_date=None, to_date=None, limit: Optional[int] = None, offset: int = 0):
        """RPT-TAX-001 -- Tax Register (SQL-aggregated item taxes, zero ORM selectinload)."""
        from ..schemas.reports import TaxRegisterLine, TaxRegisterReport

        item_tax_sq = (
            select(
                SalesInvoiceItem.invoice_id.label("invoice_id"),
                func.coalesce(func.sum(SalesInvoiceItem.cgst_amount), 0).label("item_cgst"),
                func.coalesce(func.sum(SalesInvoiceItem.sgst_amount), 0).label("item_sgst"),
                func.coalesce(func.sum(SalesInvoiceItem.igst_amount), 0).label("item_igst"),
            )
            .where(SalesInvoiceItem.is_deleted == False)
            .group_by(SalesInvoiceItem.invoice_id)
            .subquery()
        )
        base_stmt = select(SalesInvoice).where(
            SalesInvoice.is_deleted == False,
            or_(SalesInvoice.status.is_(None), func.upper(SalesInvoice.status).notin_(("DRAFT", "HOLD"))),
        )
        base_stmt = self._tenant_filter(base_stmt, SalesInvoice)
        base_stmt = self._date_filter(base_stmt, SalesInvoice, from_date, to_date)
        where_clauses = base_stmt._where_criteria

        taxable_expr = func.coalesce(
            func.nullif(SalesInvoice.taxable_value, 0),
            func.nullif(SalesInvoice.net_amount, 0),
            SalesInvoice.grand_total,
            0,
        )

        stmt = (
            select(
                SalesInvoice.id,
                SalesInvoice.invoice_no,
                SalesInvoice.date,
                SalesInvoice.customer_name,
                SalesInvoice.is_interstate,
                SalesInvoice.tax_total,
                taxable_expr.label("taxable_amount"),
                func.coalesce(item_tax_sq.c.item_cgst, 0).label("item_cgst"),
                func.coalesce(item_tax_sq.c.item_sgst, 0).label("item_sgst"),
                func.coalesce(item_tax_sq.c.item_igst, 0).label("item_igst"),
            )
            .outerjoin(item_tax_sq, item_tax_sq.c.invoice_id == SalesInvoice.id)
            .where(*where_clauses)
            .order_by(SalesInvoice.date.desc(), SalesInvoice.id)
        )

        all_rows = (await self.db.execute(stmt)).all()
        total_invoices = len(all_rows)

        lines: List[TaxRegisterLine] = []
        t_taxable = Decimal("0.00")
        t_cgst = Decimal("0.00")
        t_sgst = Decimal("0.00")
        t_igst = Decimal("0.00")
        t_tax = Decimal("0.00")

        end_idx = (offset + limit) if limit is not None else total_invoices
        for idx, r in enumerate(all_rows):
            taxable = Decimal(str(r.taxable_amount or "0"))
            cgst_a = Decimal(str(r.item_cgst or "0"))
            sgst_a = Decimal(str(r.item_sgst or "0"))
            igst_a = Decimal(str(r.item_igst or "0"))
            is_interstate = bool(r.is_interstate)
            tax_tot = cgst_a + sgst_a + igst_a
            if tax_tot <= 0:
                tax_tot = Decimal(str(r.tax_total or "0"))
                if tax_tot > 0:
                    if is_interstate:
                        igst_a = tax_tot
                    else:
                        cgst_a = (tax_tot / Decimal("2")).quantize(Decimal("0.01"))
                        sgst_a = tax_tot - cgst_a

            t_taxable += taxable
            t_cgst += cgst_a
            t_sgst += sgst_a
            t_igst += igst_a
            t_tax += tax_tot

            if offset <= idx < end_idx:
                effective_rate = (
                    (tax_tot / taxable * Decimal("100.00")).quantize(Decimal("0.01"))
                    if taxable > 0
                    else Decimal("0.00")
                )
                lines.append(
                    TaxRegisterLine(
                        invoice_number=r.invoice_no or r.id,
                        invoice_date=str(r.date or ""),
                        customer_name=r.customer_name,
                        taxable_amount=taxable,
                        cgst_rate=(effective_rate / Decimal("2")).quantize(Decimal("0.01")) if cgst_a > 0 and not is_interstate else Decimal("0.00"),
                        cgst_amount=cgst_a,
                        sgst_rate=(effective_rate / Decimal("2")).quantize(Decimal("0.01")) if sgst_a > 0 and not is_interstate else Decimal("0.00"),
                        sgst_amount=sgst_a,
                        igst_rate=effective_rate if igst_a > 0 else Decimal("0.00"),
                        igst_amount=igst_a,
                        total_tax=tax_tot,
                        net_amount=taxable + tax_tot,
                    )
                )

        return TaxRegisterReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_invoices=total_invoices,
            total_taxable=t_taxable,
            total_cgst=t_cgst,
            total_sgst=t_sgst,
            total_igst=t_igst,
            total_tax=t_tax,
            lines=lines,
        )

    async def cancelled_bills(self, from_date=None, to_date=None):
        """RPT-TAX-004 -- Shoper9 SR210200 Cancelled Bills."""
        from ..schemas.reports import CancelledBillLine, CancelledBillsReport
        stmt = select(SalesInvoice).where(SalesInvoice.is_deleted == False, SalesInvoice.status == "CANCELLED")
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)
        invoices = (await self.db.execute(stmt.order_by(SalesInvoice.date))).scalars().all()
        lines, total_voided = [], Decimal(0)
        for inv in invoices:
            amt = Decimal(str(getattr(inv,"grand_total",None) or getattr(inv,"total_amount","0") or "0"))
            total_voided += amt
            lines.append(CancelledBillLine(invoice_number=getattr(inv,"invoice_number",None) or inv.id,
                invoice_date=str(getattr(inv,"date","") or ""),
                cancelled_at=str(getattr(inv,"modified_at","") or ""),
                cancelled_by=getattr(inv,"updated_by",None),
                cancel_reason=getattr(inv,"cancel_reason",None) or getattr(inv,"remarks",None),
                original_amount=amt,customer_name=getattr(inv,"customer_name",None)))
        return CancelledBillsReport(from_date=str(from_date or ""),to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_cancelled=len(lines),total_value_voided=total_voided,lines=lines)

    async def salesperson_discount(self, from_date=None, to_date=None):
        """RPT-MIS-005 -- Shoper9 SR238400 Salesperson-wise Discount."""
        from ..schemas.reports import SalespersonDiscountLine, SalespersonDiscountReport
        stmt = select(SalesInvoice).where(SalesInvoice.is_deleted == False, self._completed_invoice_filter())
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)
        invoices = (await self.db.execute(stmt)).scalars().all()
        agg: Dict[str, dict] = {}
        for inv in invoices:
            sp   = getattr(inv,"salesperson_name",None) or getattr(inv,"cashier_name",None) or "Unknown"
            disc = Decimal(str(getattr(inv,"discount_amount",None) or getattr(inv,"discount","0") or "0"))
            net  = Decimal(str(getattr(inv,"net_amount",None) or getattr(inv,"grand_total","0") or "0"))
            if sp not in agg:
                agg[sp]={"bills":0,"sales":Decimal(0),"disc":Decimal(0)}
            agg[sp]["bills"]+=1; agg[sp]["sales"]+=net; agg[sp]["disc"]+=disc
        lines=[]
        for name,d in sorted(agg.items(),key=lambda x:-x[1]["disc"]):
            pct=(d["disc"]/d["sales"]*100).quantize(Decimal("0.01")) if d["sales"]>0 else Decimal(0)
            lines.append(SalespersonDiscountLine(salesperson_name=name,total_bills=d["bills"],
                total_sales=d["sales"],total_discount=d["disc"],discount_pct=pct))
        return SalespersonDiscountReport(from_date=str(from_date or ""),to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_salespersons=len(lines),total_discount=sum(l.total_discount for l in lines),lines=lines)

    async def bill_wise_items(self, from_date=None, to_date=None, limit: Optional[int] = None, offset: int = 0):
        """RPT-TAX-005 -- Bill-wise Items Detail (SQL column projection, zero selectin cascades)."""
        from ..schemas.reports import BillWiseItemsLine, BillWiseItemsReport

        base_stmt = select(SalesInvoice.id).where(
            SalesInvoice.is_deleted == False,
            self._completed_invoice_filter(),
        )
        base_stmt = self._tenant_filter(base_stmt, SalesInvoice)
        base_stmt = self._date_filter(base_stmt, SalesInvoice, from_date, to_date)
        where_clauses = base_stmt._where_criteria

        p_code_expr = func.coalesce(
            func.nullif(ItemVariant.variant_sku, ""),
            func.nullif(Item.item_code, ""),
            func.nullif(SalesInvoiceItem.code, ""),
            Product.code,
            literal(""),
        ).label("p_code")
        p_name_expr = func.coalesce(
            func.nullif(Item.item_name, ""),
            Product.name,
            func.nullif(SalesInvoiceItem.name, ""),
            literal(""),
        ).label("p_name")
        barcode_expr = Product.barcode.label("barcode")
        hsn_expr = func.coalesce(SalesInvoiceItem.hsn_code, Product.hsn_code).label("hsn_code")
        item_id_expr = func.coalesce(SalesInvoiceItem.item_id, ItemVariant.item_id).label("item_id")
        line_tot_expr = func.coalesce(
            func.nullif(SalesInvoiceItem.total_amount, 0),
            SalesInvoiceItem.quantity * SalesInvoiceItem.price,
            0,
        ).label("line_total")

        stmt = (
            select(
                SalesInvoice.id.label("invoice_id"),
                SalesInvoice.invoice_no,
                SalesInvoice.date,
                SalesInvoice.customer_name,
                SalesInvoiceItem.line_no,
                SalesInvoiceItem.quantity,
                SalesInvoiceItem.price,
                SalesInvoiceItem.tax_amount,
                SalesInvoiceItem.gst_rate,
                SalesInvoiceItem.disc_pct,
                SalesInvoiceItem.variant_id,
                p_code_expr,
                p_name_expr,
                barcode_expr,
                hsn_expr,
                item_id_expr,
                line_tot_expr,
            )
            .select_from(SalesInvoice)
            .join(SalesInvoiceItem, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .outerjoin(Product, Product.id == SalesInvoiceItem.product_id)
            .outerjoin(ItemVariant, ItemVariant.id == SalesInvoiceItem.variant_id)
            .outerjoin(Item, Item.id == func.coalesce(ItemVariant.item_id, SalesInvoiceItem.item_id))
            .where(*where_clauses)
            .order_by(SalesInvoice.date.desc(), SalesInvoice.id, SalesInvoiceItem.line_no)
        )

        if limit is not None or offset:
            agg_row = (
                await self.db.execute(
                    select(
                        func.count(distinct(SalesInvoice.id)),
                        func.count(SalesInvoiceItem.id),
                        func.coalesce(func.sum(SalesInvoiceItem.quantity), 0),
                        func.coalesce(func.sum(line_tot_expr), 0),
                    )
                    .select_from(SalesInvoice)
                    .join(SalesInvoiceItem, SalesInvoiceItem.invoice_id == SalesInvoice.id)
                    .where(*where_clauses)
                )
            ).one()
            total_invoices = int(agg_row[0] or 0)
            total_lines = int(agg_row[1] or 0)
            total_qty = Decimal(str(agg_row[2] or "0.0000"))
            total_amt = Decimal(str(agg_row[3] or "0.00"))
            if offset:
                stmt = stmt.offset(offset)
            if limit is not None:
                stmt = stmt.limit(limit)
            rows = (await self.db.execute(stmt)).all()
        else:
            rows = (await self.db.execute(stmt)).all()
            total_invoices = len({r.invoice_id for r in rows})
            total_lines = len(rows)
            total_qty = sum((Decimal(str(r.quantity or "0")) for r in rows), Decimal("0.0000"))
            total_amt = sum((Decimal(str(r.line_total or "0")) for r in rows), Decimal("0.00"))

        lines = [
            BillWiseItemsLine(
                invoice_number=r.invoice_no or r.invoice_id,
                invoice_date=str(r.date or ""),
                customer_name=r.customer_name,
                line_no=int(r.line_no or (offset + idx + 1)),
                product_code=str(r.p_code or ""),
                sku_code=str(r.p_code or ""),
                barcode=r.barcode,
                product_name=str(r.p_name or ""),
                hsn_code=r.hsn_code,
                quantity=Decimal(str(r.quantity or "0")),
                unit_price=Decimal(str(r.price or "0")),
                discount=Decimal(str(r.disc_pct or "0")),
                gst_rate=Decimal(str(r.gst_rate if r.gst_rate is not None else "18.00")),
                tax_amount=Decimal(str(r.tax_amount or "0")),
                line_total=Decimal(str(r.line_total or "0")),
                item_id=r.item_id,
                variant_id=r.variant_id,
            )
            for idx, r in enumerate(rows)
        ]

        return BillWiseItemsReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_invoices=total_invoices,
            total_lines=total_lines,
            total_quantity=total_qty,
            total_amount=total_amt,
            lines=lines,
        )

    async def discount_summary(self, from_date=None, to_date=None):
        """RPT-OPS-001 -- Shoper9 SR202100 Discount Given Summary."""
        from ..schemas.reports import DiscountSummaryLine, DiscountSummaryReport
        stmt = select(SalesInvoice).where(SalesInvoice.is_deleted == False, self._completed_invoice_filter())
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)
        invoices = (await self.db.execute(stmt.order_by(SalesInvoice.date.desc()))).scalars().all()
        
        lines: List[DiscountSummaryLine] = []
        tot_gross = Decimal("0.00")
        tot_disc = Decimal("0.00")
        tot_net = Decimal("0.00")
        
        for inv in invoices:
            gross = Decimal(str(getattr(inv, "gross_amount", None) or getattr(inv, "total_amount", None) or getattr(inv, "grand_total", "0") or "0"))
            disc = Decimal(str(getattr(inv, "discount_amount", None) or getattr(inv, "discount", "0") or "0"))
            net = Decimal(str(getattr(inv, "net_amount", None) or getattr(inv, "grand_total", "0") or "0"))
            
            tot_gross += gross
            tot_disc += disc
            tot_net += net
            
            disc_pct = (disc / gross * Decimal("100.00")).quantize(Decimal("0.01")) if gross > 0 else Decimal("0.00")
            
            lines.append(
                DiscountSummaryLine(
                    invoice_number=getattr(inv, "invoice_number", None) or getattr(inv, "invoice_no", None) or inv.id,
                    invoice_date=str(getattr(inv, "date", "") or ""),
                    salesperson_name=getattr(inv, "salesperson_name", None) or getattr(inv, "cashier_name", None),
                    customer_name=getattr(inv, "customer_name", None),
                    gross_amount=gross,
                    discount_amount=disc,
                    net_amount=net,
                    discount_pct=disc_pct,
                    remarks=getattr(inv, "remarks", None),
                )
            )
            
        overall_pct = (tot_disc / tot_gross * Decimal("100.00")).quantize(Decimal("0.01")) if tot_gross > 0 else Decimal("0.00")
        
        return DiscountSummaryReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_bills=len(lines),
            total_gross=tot_gross,
            total_discount=tot_disc,
            total_net=tot_net,
            overall_discount_pct=overall_pct,
            lines=lines,
        )

    async def item_wise_returns(self, from_date=None, to_date=None):
        """RPT-MRC-003 -- Shoper9 SR214100 Item-wise Sales Returns (Canonical Supremacy)."""
        from ..schemas.reports import ItemWiseReturnsLine, ItemWiseReturnsReport
        stmt = (
            select(SalesReturn, SalesReturnItem, SalesInvoice, ItemVariant, Item, Product)
            .join(SalesReturnItem, SalesReturnItem.return_id == SalesReturn.id)
            .outerjoin(SalesInvoice, SalesInvoice.id == SalesReturn.original_invoice_id)
            .outerjoin(ItemVariant, ItemVariant.id == SalesReturnItem.variant_id)
            .outerjoin(Item, Item.id == func.coalesce(ItemVariant.item_id, SalesReturnItem.item_id))
            .outerjoin(Product, Product.id == SalesReturnItem.product_id)
            .where(SalesReturn.is_deleted == False, SalesReturn.status != "CANCELLED")
        )
        stmt = self._tenant_filter(stmt, SalesReturn)
        stmt = self._date_filter(stmt, SalesReturn, from_date, to_date)
        stmt = stmt.order_by(SalesReturn.date.desc())
        
        res = await self.db.execute(stmt)
        rows = res.all()
        
        lines: List[ItemWiseReturnsLine] = []
        tot_qty = Decimal("0.0000")
        tot_amt = Decimal("0.00")
        
        for ret, item, orig_inv, variant, item_obj, prod in rows:
            qty = Decimal(str(getattr(item, "quantity", 0) or 0))
            price = Decimal(str(getattr(item, "price", 0) or 0))
            amt = Decimal(str(getattr(item, "total_amount", None) or (qty * price) or 0))
            tax = Decimal(str(getattr(item, "tax_amount", 0) or 0))
            
            p_code = (variant.variant_sku if variant and getattr(variant, "variant_sku", None) else None) or (item_obj.item_code if item_obj and getattr(item_obj, "item_code", None) else None) or getattr(item, "code", "") or (prod.code if prod else "")
            p_name = (item_obj.item_name if item_obj and getattr(item_obj, "item_name", None) else None) or (prod.name if prod else None) or getattr(item, "name", "")
            
            tot_qty += qty
            tot_amt += amt
            
            lines.append(
                ItemWiseReturnsLine(
                    return_number=getattr(ret, "return_no", None) or ret.id,
                    return_date=str(getattr(ret, "date", "") or ""),
                    original_inv_no=getattr(orig_inv, "invoice_no", None) or getattr(orig_inv, "invoice_number", None) or ret.original_invoice_id,
                    product_code=p_code,
                    product_name=p_name,
                    quantity=qty,
                    unit_price=price,
                    tax_amount=tax,
                    total_amount=amt,
                    reason=getattr(ret, "reason", None),
                    item_id=getattr(item, "item_id", None) or (variant.item_id if variant else None),
                    variant_id=getattr(item, "variant_id", None),
                )
            )
            
        return ItemWiseReturnsReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_returns=len(lines),
            total_qty=tot_qty,
            total_amount=tot_amt,
            lines=lines,
        )

    async def attribute_size_sales(self, from_date=None, to_date=None, limit: Optional[int] = None, offset: int = 0):
        """RPT-MRC-001 -- Attribute+Size wise Sales (SQL GROUP BY aggregation)."""
        from ..schemas.reports import AttributeSizeSalesLine, AttributeSizeSalesReport

        base_stmt = (
            select(SalesInvoice.id)
            .join(SalesInvoiceItem, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .where(SalesInvoice.is_deleted == False, self._completed_invoice_filter())
        )
        base_stmt = self._tenant_filter(base_stmt, SalesInvoice)
        base_stmt = self._date_filter(base_stmt, SalesInvoice, from_date, to_date)
        where_clauses = base_stmt._where_criteria

        cat_col = func.coalesce(Item.category, Product.category, literal("General")).label("category")
        code_col = func.coalesce(Item.item_code, Product.code, SalesInvoiceItem.code, literal("N/A")).label("product_code")
        name_col = func.coalesce(Item.item_name, Product.name, SalesInvoiceItem.name, literal("Uncatalogued Item")).label("product_name")
        style_col = func.coalesce(ItemVariant.variant_sku, Product.style_code, Item.item_code, Product.code, SalesInvoiceItem.code, literal("N/A")).label("style_code")
        brand_col = func.coalesce(Item.brand, Product.brand, literal("Standard")).label("brand")
        color_col = func.coalesce(ItemVariant.color, Product.color, literal("N/A")).label("color")
        size_col = func.coalesce(ItemVariant.size, Product.size, literal("Standard")).label("size")

        qty_col = func.coalesce(SalesInvoiceItem.quantity, 0)
        net_col = func.coalesce(SalesInvoiceItem.total_amount, 0)
        mrp_col = func.coalesce(SalesInvoiceItem.mrp, 0)
        disc_pct_col = func.coalesce(SalesInvoiceItem.disc_pct, 0)
        disc_row_expr = case(
            ((mrp_col != 0) & (disc_pct_col != 0), mrp_col * qty_col * disc_pct_col / Decimal("100")),
            else_=func.greatest((mrp_col * qty_col) - net_col, Decimal("0")),
        )

        net_sum = func.coalesce(func.sum(net_col), 0)
        qty_sum = func.coalesce(func.sum(qty_col), 0)
        disc_sum = func.coalesce(func.sum(disc_row_expr), 0)

        grouped_stmt = (
            select(
                code_col,
                func.max(name_col).label("product_name"),
                style_col,
                func.max(cat_col).label("category"),
                brand_col,
                color_col,
                size_col,
                qty_sum.label("qty_sold"),
                disc_sum.label("discount"),
                net_sum.label("net_revenue"),
            )
            .select_from(SalesInvoiceItem)
            .join(SalesInvoice, SalesInvoice.id == SalesInvoiceItem.invoice_id)
            .outerjoin(ItemVariant, ItemVariant.id == SalesInvoiceItem.variant_id)
            .outerjoin(Item, Item.id == ItemVariant.item_id)
            .outerjoin(Product, Product.id == SalesInvoiceItem.product_id)
            .where(*where_clauses)
            .group_by(code_col, style_col, brand_col, color_col, size_col)
            .order_by(net_sum.desc())
        )

        if limit is not None or offset:
            subq = grouped_stmt.subquery()
            tot_row = (
                await self.db.execute(
                    select(
                        func.count(),
                        func.coalesce(func.sum(subq.c.qty_sold), 0),
                        func.coalesce(func.sum(subq.c.net_revenue), 0),
                    )
                )
            ).one()
            total_groups = int(tot_row[0] or 0)
            total_qty = Decimal(str(tot_row[1] or "0.0000"))
            total_net = Decimal(str(tot_row[2] or "0.00"))
            paged_stmt = grouped_stmt
            if offset:
                paged_stmt = paged_stmt.offset(offset)
            if limit is not None:
                paged_stmt = paged_stmt.limit(limit)
            rows = (await self.db.execute(paged_stmt)).all()
        else:
            rows = (await self.db.execute(grouped_stmt)).all()
            total_groups = len(rows)
            total_qty = sum((Decimal(str(r.qty_sold or "0")) for r in rows), Decimal("0.0000"))
            total_net = sum((Decimal(str(r.net_revenue or "0")) for r in rows), Decimal("0.00"))

        lines = []
        for r in rows:
            net_val = Decimal(str(r.net_revenue or "0.00"))
            disc_val = Decimal(str(r.discount or "0.00"))
            lines.append(
                AttributeSizeSalesLine(
                    product_code=r.product_code,
                    product_name=r.product_name,
                    style_code=r.style_code,
                    category=r.category or "General",
                    brand=r.brand,
                    color=r.color,
                    size=r.size,
                    qty_sold=Decimal(str(r.qty_sold or "0.0000")),
                    gross_revenue=net_val + disc_val,
                    discount=disc_val,
                    net_revenue=net_val,
                )
            )

        return AttributeSizeSalesReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_groups=total_groups,
            total_qty=total_qty,
            total_net=total_net,
            lines=lines,
        )
