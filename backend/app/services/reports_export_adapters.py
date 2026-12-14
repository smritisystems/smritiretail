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


class ReportsExportAdaptersMixin:

    async def export_tax_invoices_master_excel(
        self, from_date=None, to_date=None, bill_from=None, bill_to=None,
        status=None, include_archived: bool = True
    ) -> bytes:
        """Exports full 6-sheet statutory Tax Invoices workbook as Excel bytes."""
        import io
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
        from openpyxl.utils import get_column_letter

        # Load data via reports methods
        reg_report = await self.tax_invoices_master_register(
            from_date, to_date, bill_from, bill_to, status,
            include_archived=include_archived,
        )
        matrix_report = await self.article_color_size_matrix(from_date, to_date)
        store_report = await self.store_wise_summary(from_date, to_date)

        wb = openpyxl.Workbook()
        wb.remove(wb.active)

        # Style tokens
        f_header = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        f_body = Font(name="Calibri", size=10, color="1E293B")
        f_body_bold = Font(name="Calibri", size=10, bold=True, color="0F172A")
        fill_h = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
        fill_tot = PatternFill(start_color="E2E8F0", end_color="E2E8F0", fill_type="solid")
        fill_can = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")
        b_thin = Border(left=Side(style='thin', color="CBD5E1"), right=Side(style='thin', color="CBD5E1"), top=Side(style='thin', color="CBD5E1"), bottom=Side(style='thin', color="CBD5E1"))
        b_tot = Border(left=Side(style='thin', color="CBD5E1"), right=Side(style='thin', color="CBD5E1"), top=Side(style='thin', color="0F172A"), bottom=Side(style='double', color="0F172A"))

        # Sheet 1: Register
        ws1 = wb.create_sheet(title="Tax Invoices Register")
        ws1.views.sheetView[0].showGridLines = True
        headers1 = [
            "Bill No", "Invoice No", "Date", "Status", "Document Type", "Store Code", 
            "Supplier Name", "Supplier GSTIN", "Supplier State", "Customer Name", "Customer GSTIN", 
            "Place of Supply", "Supply Type", "Reverse Charge", "PO Reference", "E-Way Bill", 
            "Delivery Site", "Billing Address", "Shipping Address", "Items Count", "Quantity", 
            "Taxable Value (₹)", "GST Rate", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Total Tax (₹)", 
            "Round Off (₹)", "Grand Total (₹)", "Amount in Words"
        ]
        for c_idx, h in enumerate(headers1, 1):
            c = ws1.cell(row=1, column=c_idx, value=h)
            c.font, c.fill, c.alignment, c.border = f_header, fill_h, Alignment(horizontal='center', vertical='center', wrap_text=True), b_thin

        for r_idx, line in enumerate(reg_report.lines, 2):
            is_c = line.status == "CANCELLED"
            r_fill = fill_can if is_c else PatternFill(start_color="F8FAFC" if r_idx % 2 == 0 else "FFFFFF", end_color="F8FAFC" if r_idx % 2 == 0 else "FFFFFF", fill_type="solid")
            vals = [
                line.bill_no, line.invoice_number, line.invoice_date, line.status, line.document_type,
                line.sis_code, line.supplier_name, line.supplier_gstin, line.supplier_state,
                line.customer_name, line.customer_gstin, line.place_of_supply, line.supply_type,
                line.reverse_charge, line.po_reference, line.eway_bill_no, line.site_name,
                line.billing_address, line.shipping_address, line.items_count, float(line.total_quantity),
                float(line.taxable_value), "5.00%", float(line.cgst_amount), float(line.sgst_amount),
                float(line.igst_amount), float(line.total_tax), float(line.round_off), float(line.grand_total),
                line.amount_in_words
            ]
            for c_idx, v in enumerate(vals, 1):
                cell = ws1.cell(row=r_idx, column=c_idx, value=v)
                cell.font, cell.fill, cell.border = f_body, r_fill, b_thin
                if c_idx in [1, 2, 3, 4, 5, 6, 8, 9, 11, 13, 14, 15, 16, 23]:
                    cell.alignment = Alignment(horizontal='center', vertical='center')
                elif c_idx in [20, 21, 22, 24, 25, 26, 27, 28, 29]:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    if c_idx >= 22:
                        cell.number_format = '₹ #,##0.00'

        # Total row
        last_r = len(reg_report.lines) + 1
        tot_r = last_r + 1
        ws1.cell(row=tot_r, column=1, value="TOTAL").alignment = Alignment(horizontal='center', vertical='center')
        ws1.cell(row=tot_r, column=2, value=f"{len(reg_report.lines)} Bills").alignment = Alignment(horizontal='center', vertical='center')
        ws1.cell(row=tot_r, column=21, value=float(reg_report.total_quantity)).number_format = '#,##0.00'
        ws1.cell(row=tot_r, column=22, value=float(reg_report.total_taxable)).number_format = '₹ #,##0.00'
        ws1.cell(row=tot_r, column=24, value=float(reg_report.total_cgst)).number_format = '₹ #,##0.00'
        ws1.cell(row=tot_r, column=25, value=float(reg_report.total_sgst)).number_format = '₹ #,##0.00'
        ws1.cell(row=tot_r, column=26, value=float(reg_report.total_igst)).number_format = '₹ #,##0.00'
        ws1.cell(row=tot_r, column=27, value=float(reg_report.total_tax)).number_format = '₹ #,##0.00'
        ws1.cell(row=tot_r, column=29, value=float(reg_report.total_grand_total)).number_format = '₹ #,##0.00'
        for c_idx in range(1, len(headers1) + 1):
            c = ws1.cell(row=tot_r, column=c_idx)
            c.font, c.fill, c.border = f_body_bold, fill_tot, b_tot

        # Sheet 2: Article & Size Matrix
        ws2 = wb.create_sheet(title="Article & Size Matrix")
        ws2.views.sheetView[0].showGridLines = True
        headers2 = ["Article", "Color", "Size 36", "Size 37", "Size 38", "Size 39", "Size 40", "Size 41", "Size 42", "Total Units", "Taxable Value (₹)", "IGST 5% (₹)", "Gross Total (₹)"]
        for c_idx, h in enumerate(headers2, 1):
            c = ws2.cell(row=1, column=c_idx, value=h)
            c.font, c.fill, c.alignment, c.border = f_header, fill_h, Alignment(horizontal='center', vertical='center', wrap_text=True), b_thin

        for r_idx, r in enumerate(matrix_report.rows, 2):
            r_fill = PatternFill(start_color="F8FAFC" if r_idx % 2 == 0 else "FFFFFF", end_color="F8FAFC" if r_idx % 2 == 0 else "FFFFFF", fill_type="solid")
            m_vals = [
                r.article, r.color, float(r.size_36), float(r.size_37), float(r.size_38),
                float(r.size_39), float(r.size_40), float(r.size_41), float(r.size_42),
                float(r.total_units), float(r.taxable_value), float(r.tax_amount), float(r.gross_total)
            ]
            for c_idx, v in enumerate(m_vals, 1):
                cell = ws2.cell(row=r_idx, column=c_idx, value=v)
                cell.font, cell.fill, cell.border = f_body, r_fill, b_thin
                if c_idx <= 2:
                    cell.alignment, cell.font = Alignment(horizontal='center', vertical='center'), f_body_bold
                else:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    if c_idx in [11, 12, 13]:
                        cell.number_format = '₹ #,##0.00'
                    else:
                        cell.number_format = '#,##0.00'

        # Sheet 3: Store Wise Summary
        ws3 = wb.create_sheet(title="Store-Wise Summary")
        ws3.views.sheetView[0].showGridLines = True
        headers3 = ["Store Code", "Site / Store Name", "Total Invoices", "Completed", "Cancelled", "Taxable Value (₹)", "IGST 5% (₹)", "Gross Total (₹)"]
        for c_idx, h in enumerate(headers3, 1):
            c = ws3.cell(row=1, column=c_idx, value=h)
            c.font, c.fill, c.alignment, c.border = f_header, fill_h, Alignment(horizontal='center', vertical='center', wrap_text=True), b_thin

        for r_idx, s in enumerate(store_report.lines, 2):
            r_fill = PatternFill(start_color="F8FAFC" if r_idx % 2 == 0 else "FFFFFF", end_color="F8FAFC" if r_idx % 2 == 0 else "FFFFFF", fill_type="solid")
            s_vals = [s.sis_code, s.site_name, s.total_invoices, s.completed_count, s.cancelled_count, float(s.taxable_value), float(s.tax_amount), float(s.grand_total)]
            for c_idx, v in enumerate(s_vals, 1):
                cell = ws3.cell(row=r_idx, column=c_idx, value=v)
                cell.font, cell.fill, cell.border = f_body, r_fill, b_thin
                if c_idx == 1:
                    cell.alignment = Alignment(horizontal='center', vertical='center')
                elif c_idx >= 3:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    if c_idx >= 6:
                        cell.number_format = '₹ #,##0.00'

        stream = io.BytesIO()
        wb.save(stream)
        stream.seek(0)
        return stream.getvalue()

    async def export_sales_orders_master_excel(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        customer_id: Optional[str] = None,
        status: Optional[str] = None,
    ) -> bytes:
        """Generates full 6-sheet Master Sales Orders Excel workbook."""
        import io
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
        from openpyxl.utils import get_column_letter

        # Load reports datasets
        detail_rep = await self.sales_order_detailed(from_date=from_date, to_date=to_date, customer_id=customer_id, status=status)
        summary_rep = await self.sales_order_summary(from_date=from_date, to_date=to_date, customer_id=customer_id, status=status)
        prod_rep = await self.product_wise_ordered_qty(from_date=from_date, to_date=to_date)
        alloc_rep = await self.invoice_allocations(from_date=from_date, to_date=to_date)

        wb = openpyxl.Workbook()
        wb.remove(wb.active)

        # Style tokens
        f_title = Font(name="Calibri", size=14, bold=True, color="1E3A8A")
        f_header = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        f_body = Font(name="Calibri", size=10, color="1E293B")
        f_body_bold = Font(name="Calibri", size=10, bold=True, color="0F172A")
        fill_h = PatternFill(start_color="1E3A8A", end_color="1E3A8A", fill_type="solid")
        fill_tot = PatternFill(start_color="E2E8F0", end_color="E2E8F0", fill_type="solid")
        fill_kpi = PatternFill(start_color="F1F5F9", end_color="F1F5F9", fill_type="solid")
        b_thin = Border(left=Side(style='thin', color="CBD5E1"), right=Side(style='thin', color="CBD5E1"), top=Side(style='thin', color="CBD5E1"), bottom=Side(style='thin', color="CBD5E1"))
        b_tot = Border(left=Side(style='thin', color="CBD5E1"), right=Side(style='thin', color="CBD5E1"), top=Side(style='thin', color="0F172A"), bottom=Side(style='double', color="0F172A"))

        # ─────────────────────────────────────────────────────────────────
        # Sheet 1: Executive Summary
        # ─────────────────────────────────────────────────────────────────
        ws1 = wb.create_sheet(title="Executive Summary")
        ws1.views.sheetView[0].showGridLines = True
        sup_label = ""
        try:
            from .seller_resolver import resolve_seller_context_async
            seller_ctx = await resolve_seller_context_async(
                db=self.db,
                company_id=getattr(self.tenant_context, "company_id", "COMP-001"),
                doc_type="SALES_ORDER",
            )
            if seller_ctx and seller_ctx.company_name:
                sup_label = f" | Supplier: {seller_ctx.company_name}"
                if seller_ctx.company_gstin:
                    sup_label += f" ({seller_ctx.company_gstin})"
        except Exception:
            sup_label = ""
        ws1.cell(row=2, column=1, value=f"Generated: {datetime.now().strftime('%d-%m-%Y %H:%M')}{sup_label}").font = Font(size=9, italic=True, color="64748B")

        kpis = [
            ("Total Sales Orders", f"{detail_rep.total_orders} Orders"),
            ("Total Ordered Pairs", f"{float(detail_rep.total_ordered_qty):,.0f} Pairs"),
            ("Total Order Value", float(detail_rep.total_grand_amount)),
            ("Total Billed Value", float(detail_rep.total_billed_value)),
            ("Total Pending Value", float(detail_rep.total_pending_value)),
            ("Fulfillment Rate", f"{float(detail_rep.fulfillment_rate_pct):.1f}%"),
        ]
        ws1.cell(row=4, column=1, value="KPI METRIC").font = f_header
        ws1.cell(row=4, column=1).fill = fill_h
        ws1.cell(row=4, column=1).alignment = Alignment(horizontal="center")
        ws1.cell(row=4, column=2, value="VALUE").font = f_header
        ws1.cell(row=4, column=2).fill = fill_h
        ws1.cell(row=4, column=2).alignment = Alignment(horizontal="center")

        for r_i, (k, val) in enumerate(kpis, 5):
            c1 = ws1.cell(row=r_i, column=1, value=k)
            c2 = ws1.cell(row=r_i, column=2, value=val)
            c1.font, c1.border, c1.fill = f_body_bold, b_thin, fill_kpi
            c2.font, c2.border = f_body, b_thin
            if isinstance(val, (int, float)):
                c2.number_format = '₹ #,##0.00'
                c2.alignment = Alignment(horizontal="right")
            else:
                c2.alignment = Alignment(horizontal="center")

        # ─────────────────────────────────────────────────────────────────
        # Sheet 2: Sales Order Register (Header Level)
        # ─────────────────────────────────────────────────────────────────
        ws2 = wb.create_sheet(title="Sales Order Register")
        ws2.views.sheetView[0].showGridLines = True
        h2 = ["Order No", "PO Number", "Date", "Customer Name", "Site Code", "Delivery Date", "Total Qty", "Taxable Value (₹)", "Tax Total (₹)", "Grand Total (₹)", "Billed Value (₹)", "Pending Value (₹)", "Status"]
        for c_i, h in enumerate(h2, 1):
            c = ws2.cell(row=1, column=c_i, value=h)
            c.font, c.fill, c.alignment, c.border = f_header, fill_h, Alignment(horizontal='center', vertical='center', wrap_text=True), b_thin

        for r_i, o in enumerate(summary_rep.lines, 2):
            r_fill = PatternFill(start_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", end_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", fill_type="solid")
            row_vals = [
                o.order_no, o.po_number, o.date, o.customer_name, o.site_code or "-", o.delivery_date or "-",
                float(o.total_qty), float(o.basic_total), float(o.tax_total), float(o.grand_total),
                float(o.billed_value), float(o.pending_value), o.fulfillment_status
            ]
            for c_i, v in enumerate(row_vals, 1):
                cell = ws2.cell(row=r_i, column=c_i, value=v)
                cell.font, cell.fill, cell.border = f_body, r_fill, b_thin
                if c_i in [1, 2, 3, 5, 6, 13]:
                    cell.alignment = Alignment(horizontal='center', vertical='center')
                elif c_i == 7:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    cell.number_format = '#,##0.00'
                elif c_i in [8, 9, 10, 11, 12]:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    cell.number_format = '₹ #,##0.00'

        # Totals row for Sheet 2
        tot_r2 = len(summary_rep.lines) + 2
        ws2.cell(row=tot_r2, column=1, value="TOTAL").alignment = Alignment(horizontal='center', vertical='center')
        ws2.cell(row=tot_r2, column=7, value=float(summary_rep.total_ordered_qty)).number_format = '#,##0.00'
        ws2.cell(row=tot_r2, column=8, value=float(summary_rep.totals.get("basic_total", 0))).number_format = '₹ #,##0.00'
        ws2.cell(row=tot_r2, column=9, value=float(summary_rep.totals.get("tax_total", 0))).number_format = '₹ #,##0.00'
        ws2.cell(row=tot_r2, column=10, value=float(summary_rep.total_order_value)).number_format = '₹ #,##0.00'
        ws2.cell(row=tot_r2, column=11, value=float(summary_rep.total_billed_value)).number_format = '₹ #,##0.00'
        ws2.cell(row=tot_r2, column=12, value=float(summary_rep.total_pending_value)).number_format = '₹ #,##0.00'
        for c_i in range(1, len(h2) + 1):
            c = ws2.cell(row=tot_r2, column=c_i)
            c.font, c.fill, c.border = f_body_bold, fill_tot, b_tot

        # ─────────────────────────────────────────────────────────────────
        # Sheet 3: Detailed Line Items (Item Level)
        # ─────────────────────────────────────────────────────────────────
        ws3 = wb.create_sheet(title="Detailed Line Items")
        ws3.views.sheetView[0].showGridLines = True
        h3 = [
            "Order No", "PO Number", "Order Date", "Customer", "Site Code", "Destination State",
            "Item Code", "Item Description", "HSN Code", "Ordered Qty", "Unit Rate (₹)", "MRP (₹)", "Disc %",
            "Taxable Value (₹)", "GST %", "CGST (₹)", "SGST (₹)", "IGST (₹)", "Total Amount (₹)",
            "Billed Qty", "Pending Qty", "Billed Value (₹)", "Pending Value (₹)", "Status", "Linked Invoices"
        ]
        for c_i, h in enumerate(h3, 1):
            c = ws3.cell(row=1, column=c_i, value=h)
            c.font, c.fill, c.alignment, c.border = f_header, fill_h, Alignment(horizontal='center', vertical='center', wrap_text=True), b_thin

        for r_i, l in enumerate(detail_rep.lines, 2):
            r_fill = PatternFill(start_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", end_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", fill_type="solid")
            row_vals = [
                l.order_no, l.po_number, l.order_date, l.customer_name, l.site_code or "-", l.destination_state or "-",
                l.item_code or "-", l.item_description, l.hsn_code, float(l.ordered_qty), float(l.unit_price), float(l.mrp),
                float(l.discount_pct), float(l.taxable_value), "5.00%", float(l.cgst_amount), float(l.sgst_amount),
                float(l.igst_amount), float(l.total_amount), float(l.billed_qty), float(l.pending_qty),
                float(l.billed_value), float(l.pending_value), l.fulfillment_status, ", ".join(l.linked_invoice_nos) if l.linked_invoice_nos else "-"
            ]
            for c_i, v in enumerate(row_vals, 1):
                cell = ws3.cell(row=r_i, column=c_i, value=v)
                cell.font, cell.fill, cell.border = f_body, r_fill, b_thin
                if c_i in [1, 2, 3, 5, 6, 7, 9, 15, 24, 25]:
                    cell.alignment = Alignment(horizontal='center', vertical='center')
                elif c_i in [10, 20, 21]:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    cell.number_format = '#,##0.00'
                elif c_i in [11, 12, 13, 14, 16, 17, 18, 19, 22, 23]:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    if c_i != 13:
                        cell.number_format = '₹ #,##0.00'

        # Totals row for Sheet 3
        tot_r3 = len(detail_rep.lines) + 2
        ws3.cell(row=tot_r3, column=1, value="TOTAL").alignment = Alignment(horizontal='center', vertical='center')
        ws3.cell(row=tot_r3, column=10, value=float(detail_rep.total_ordered_qty)).number_format = '#,##0.00'
        ws3.cell(row=tot_r3, column=14, value=float(detail_rep.total_taxable_value)).number_format = '₹ #,##0.00'
        ws3.cell(row=tot_r3, column=19, value=float(detail_rep.total_grand_amount)).number_format = '₹ #,##0.00'
        ws3.cell(row=tot_r3, column=20, value=float(detail_rep.total_billed_qty)).number_format = '#,##0.00'
        ws3.cell(row=tot_r3, column=21, value=float(detail_rep.total_pending_qty)).number_format = '#,##0.00'
        ws3.cell(row=tot_r3, column=22, value=float(detail_rep.total_billed_value)).number_format = '₹ #,##0.00'
        ws3.cell(row=tot_r3, column=23, value=float(detail_rep.total_pending_value)).number_format = '₹ #,##0.00'
        for c_i in range(1, len(h3) + 1):
            c = ws3.cell(row=tot_r3, column=c_i)
            c.font, c.fill, c.border = f_body_bold, fill_tot, b_tot

        # ─────────────────────────────────────────────────────────────────
        # Sheet 4: Store & Site Summary
        # ─────────────────────────────────────────────────────────────────
        ws4 = wb.create_sheet(title="Store & Site Summary")
        ws4.views.sheetView[0].showGridLines = True
        h4 = ["Site Code", "Destination State", "Orders Count", "Ordered Pairs", "Total Value (₹)", "Billed Pairs", "Billed Value (₹)", "Pending Value (₹)"]
        for c_i, h in enumerate(h4, 1):
            c = ws4.cell(row=1, column=c_i, value=h)
            c.font, c.fill, c.alignment, c.border = f_header, fill_h, Alignment(horizontal='center', vertical='center'), b_thin

        store_map: Dict[str, dict] = {}
        for l in detail_rep.lines:
            s_k = l.site_code or "UNSPECIFIED"
            if s_k not in store_map:
                store_map[s_k] = {
                    "site_code": s_k,
                    "dest_state": l.destination_state or "-",
                    "orders": set(),
                    "qty": Decimal("0.0000"),
                    "val": Decimal("0.00"),
                    "b_qty": Decimal("0.0000"),
                    "b_val": Decimal("0.00"),
                    "p_val": Decimal("0.00")
                }
            store_map[s_k]["orders"].add(l.order_no)
            store_map[s_k]["qty"] += l.ordered_qty
            store_map[s_k]["val"] += l.total_amount
            store_map[s_k]["b_qty"] += l.billed_qty
            store_map[s_k]["b_val"] += l.billed_value
            store_map[s_k]["p_val"] += l.pending_value

        for r_i, (k, d) in enumerate(store_map.items(), 2):
            r_fill = PatternFill(start_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", end_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", fill_type="solid")
            row_vals = [
                d["site_code"], d["dest_state"], len(d["orders"]), float(d["qty"]),
                float(d["val"]), float(d["b_qty"]), float(d["b_val"]), float(d["p_val"])
            ]
            for c_i, v in enumerate(row_vals, 1):
                cell = ws4.cell(row=r_i, column=c_i, value=v)
                cell.font, cell.fill, cell.border = f_body, r_fill, b_thin
                if c_i in [1, 2, 3]:
                    cell.alignment = Alignment(horizontal='center', vertical='center')
                elif c_i in [4, 6]:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    cell.number_format = '#,##0.00'
                elif c_i in [5, 7, 8]:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    cell.number_format = '₹ #,##0.00'

        # ─────────────────────────────────────────────────────────────────
        # Sheet 5: Product & Style Matrix
        # ─────────────────────────────────────────────────────────────────
        ws5 = wb.create_sheet(title="Product & Style Matrix")
        ws5.views.sheetView[0].showGridLines = True
        h5 = ["Article / Code", "Description", "Color", "Size", "Ordered Qty", "Billed Qty", "Pending Qty", "Total Value (₹)"]
        for c_i, h in enumerate(h5, 1):
            c = ws5.cell(row=1, column=c_i, value=h)
            c.font, c.fill, c.alignment, c.border = f_header, fill_h, Alignment(horizontal='center', vertical='center'), b_thin

        for r_i, p in enumerate(prod_rep.lines, 2):
            r_fill = PatternFill(start_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", end_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", fill_type="solid")
            row_vals = [
                p.article_no or p.vendor_style or "-", p.name, p.color or "-", p.size or "-",
                float(p.ordered_qty), float(p.billed_qty), float(p.pending_qty), float(p.total_value)
            ]
            for c_i, v in enumerate(row_vals, 1):
                cell = ws5.cell(row=r_i, column=c_i, value=v)
                cell.font, cell.fill, cell.border = f_body, r_fill, b_thin
                if c_i in [1, 3, 4]:
                    cell.alignment = Alignment(horizontal='center', vertical='center')
                elif c_i in [5, 6, 7]:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    cell.number_format = '#,##0.00'
                elif c_i == 8:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    cell.number_format = '₹ #,##0.00'

        # ─────────────────────────────────────────────────────────────────
        # Sheet 6: Invoice Allocations
        # ─────────────────────────────────────────────────────────────────
        ws6 = wb.create_sheet(title="Invoice Allocations")
        ws6.views.sheetView[0].showGridLines = True
        h6 = ["Order No", "PO Number", "Invoice No", "Invoice Date", "PO Qty", "PO Value (₹)", "Billed Qty", "Billed Value (₹)", "Pending Qty", "Pending Value (₹)", "Status"]
        for c_i, h in enumerate(h6, 1):
            c = ws6.cell(row=1, column=c_i, value=h)
            c.font, c.fill, c.alignment, c.border = f_header, fill_h, Alignment(horizontal='center', vertical='center'), b_thin

        for r_i, al in enumerate(alloc_rep.lines, 2):
            r_fill = PatternFill(start_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", end_color="F8FAFC" if r_i % 2 == 0 else "FFFFFF", fill_type="solid")
            row_vals = [
                al.order_no, al.po_number or "-", al.invoice_no, al.invoice_date,
                float(al.po_quantity), float(al.po_value), float(al.billed_quantity), float(al.billed_value),
                float(al.pending_quantity), float(al.pending_value), al.status
            ]
            for c_i, v in enumerate(row_vals, 1):
                cell = ws6.cell(row=r_i, column=c_i, value=v)
                cell.font, cell.fill, cell.border = f_body, r_fill, b_thin
                if c_i in [1, 2, 3, 4, 11]:
                    cell.alignment = Alignment(horizontal='center', vertical='center')
                elif c_i in [5, 7, 9]:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    cell.number_format = '#,##0.00'
                elif c_i in [6, 8, 10]:
                    cell.alignment = Alignment(horizontal='right', vertical='center')
                    cell.number_format = '₹ #,##0.00'

        # Auto-adjust column widths across all sheets
        for sheet in wb.worksheets:
            for col in sheet.columns:
                max_len = max(len(str(cell.value or '')) for cell in col)
                col_letter = get_column_letter(col[0].column)
                sheet.column_dimensions[col_letter].width = max(max_len + 3, 12)

        out = io.BytesIO()
        wb.save(out)
        return out.getvalue()

    async def export_sales_orders_csv(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        customer_id: Optional[str] = None,
        status: Optional[str] = None,
    ) -> str:
        """Generates flat CSV string for Sales Order detailed line items."""
        import io
        import csv

        rep = await self.sales_order_detailed(from_date=from_date, to_date=to_date, customer_id=customer_id, status=status)
        output = io.StringIO()
        writer = csv.writer(output)

        headers = [
            "Order No", "PO Number", "Order Date", "Customer Name", "Customer GSTIN",
            "Site Code", "Destination State", "Place of Supply", "Item Code", "Item Description",
            "HSN Code", "Ordered Qty", "Unit Price", "MRP", "Discount %", "Taxable Value",
            "GST Rate", "CGST Amount", "SGST Amount", "IGST Amount", "Total Tax", "Total Amount",
            "Billed Qty", "Pending Qty", "Billed Value", "Pending Value", "Fulfillment Status", "Linked Invoices"
        ]
        writer.writerow(headers)

        for l in rep.lines:
            writer.writerow([
                l.order_no, l.po_number, l.order_date, l.customer_name, l.customer_gstin,
                l.site_code or "", l.destination_state or "", l.place_of_supply or "",
                l.item_code or "", l.item_description, l.hsn_code, float(l.ordered_qty),
                float(l.unit_price), float(l.mrp), float(l.discount_pct), float(l.taxable_value),
                float(l.gst_rate), float(l.cgst_amount), float(l.sgst_amount), float(l.igst_amount),
                float(l.total_tax), float(l.total_amount), float(l.billed_qty), float(l.pending_qty),
                float(l.billed_value), float(l.pending_value), l.fulfillment_status,
                "; ".join(l.linked_invoice_nos) if l.linked_invoice_nos else ""
            ])

        return output.getvalue()
