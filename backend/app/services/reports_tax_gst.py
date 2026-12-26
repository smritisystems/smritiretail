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


class ReportsTaxGstMixin:

    @staticmethod
    def _parse_article_color_size(code: str, name: str) -> tuple:
        code_s = str(code or "").strip()
        name_s = str(name or "").strip()
        parts = code_s.split('-')
        if len(parts) >= 3 and parts[-1].isdigit():
            return '-'.join(parts[:-2]), parts[-2], parts[-1]
        name_parts = name_s.split()
        if len(name_parts) >= 3 and name_parts[-1].isdigit():
            return ' '.join(name_parts[:-2]), name_parts[-2], name_parts[-1]
        return code_s, "STANDARD", "FREE"

    @staticmethod
    def _format_pos(pos_state: str, customer_gstin: str, is_interstate: bool) -> tuple:
        from .invoice_pdf_service import GST_STATE_MAP
        code = None
        if customer_gstin and len(customer_gstin) >= 2 and customer_gstin[:2].isdigit() and customer_gstin[:2] in GST_STATE_MAP:
            code = customer_gstin[:2]
        elif pos_state:
            import re
            m = re.search(r'\(?(\d{2})\)?', str(pos_state))
            if m and m.group(1) in GST_STATE_MAP:
                code = m.group(1)
            else:
                for c, n in GST_STATE_MAP.items():
                    if n.lower() in str(pos_state).lower() or str(pos_state).lower() in n.lower():
                        code = c
                        break
        if not code:
            code = "27" if not is_interstate else "18"
        state_name = GST_STATE_MAP.get(code, str(pos_state) if pos_state else "Assam")
        supply_type = "Inter-State" if is_interstate else "Intra-State"
        return f"{state_name} ({code})", supply_type

    @staticmethod
    def _number_to_indian_words(num: float) -> str:
        from .invoice_pdf_service import number_to_indian_words
        return number_to_indian_words(num)

    async def tax_invoices_master_register(
        self,
        from_date=None,
        to_date=None,
        bill_from: Optional[int] = None,
        bill_to: Optional[int] = None,
        status_filter: Optional[str] = None,
        include_archived: bool = True,
        limit: Optional[int] = None,
        offset: int = 0,
    ):
        """RPT-TAX-006 -- Statutory GST Tax Invoices Master Register (SQL-aggregated items)."""
        from ..schemas.reports import TaxInvoiceMasterRegisterLine, TaxInvoiceMasterRegisterReport
        import re

        item_qty = func.coalesce(SalesInvoiceItem.quantity, 0)
        item_price = func.coalesce(SalesInvoiceItem.price, 0)
        item_disc = func.coalesce(SalesInvoiceItem.disc_pct, 0)
        item_tx = case(
            (
                (item_price > 1500) & (item_disc > 0),
                item_qty * (item_price * (Decimal("1.00") - (item_disc / Decimal("100.00")))),
            ),
            (
                func.coalesce(SalesInvoiceItem.taxable_value, 0) != 0,
                SalesInvoiceItem.taxable_value,
            ),
            else_=item_qty * item_price,
        )
        item_tax = case(
            (func.coalesce(SalesInvoiceItem.tax_amount, 0) != 0, SalesInvoiceItem.tax_amount),
            else_=item_tx * (func.coalesce(SalesInvoiceItem.gst_rate, Decimal("5.00")) / Decimal("100.00")),
        )
        item_agg_sq = (
            select(
                SalesInvoiceItem.invoice_id.label("invoice_id"),
                func.count(SalesInvoiceItem.id).label("items_count"),
                func.coalesce(func.sum(item_qty), 0).label("sum_qty"),
                func.coalesce(func.sum(item_tx), 0).label("sum_taxable"),
                func.coalesce(func.sum(item_tax), 0).label("sum_tax"),
            )
            .where(SalesInvoiceItem.is_deleted == False)
            .group_by(SalesInvoiceItem.invoice_id)
            .subquery()
        )

        stmt = select(
            SalesInvoice.id,
            SalesInvoice.invoice_no,
            SalesInvoice.date,
            SalesInvoice.status,
            SalesInvoice.sis_code,
            SalesInvoice.customer_name,
            SalesInvoice.customer_gstin,
            SalesInvoice.pos_state,
            SalesInvoice.is_interstate,
            SalesInvoice.po_reference,
            SalesInvoice.eway_bill_no,
            SalesInvoice.irn,
            SalesInvoice.site_name,
            SalesInvoice.billing_address,
            SalesInvoice.shipping_address,
            SalesInvoice.taxable_value,
            SalesInvoice.net_amount,
            SalesInvoice.grand_total,
            SalesInvoice.tax_total,
            SalesInvoice.rounding_amount,
            SalesInvoice.amount_in_words,
            func.coalesce(item_agg_sq.c.items_count, 0).label("items_count"),
            func.coalesce(item_agg_sq.c.sum_qty, 0).label("sum_qty"),
            func.coalesce(item_agg_sq.c.sum_taxable, 0).label("sum_taxable"),
            func.coalesce(item_agg_sq.c.sum_tax, 0).label("sum_tax"),
        ).outerjoin(item_agg_sq, item_agg_sq.c.invoice_id == SalesInvoice.id)
        if not include_archived:
            stmt = stmt.where(SalesInvoice.is_deleted == False)
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)
        if status_filter:
            stmt = stmt.where(SalesInvoice.status == status_filter)

        invoices = (await self.db.execute(stmt.order_by(SalesInvoice.date, SalesInvoice.invoice_no))).all()
        company = (
            await self.db.execute(
                select(Company.name, Company.gst_number, Company.state).where(Company.id == self.tenant.company_id)
            )
        ).first()
        comp_name = (company.name if company else None) or ""
        comp_gstin = company.gst_number if company else None
        comp_state = (company.state if company else None) or ""

        lines: List[TaxInvoiceMasterRegisterLine] = []
        tot_qty = Decimal("0.00")
        tot_taxable = Decimal("0.00")
        tot_cgst = Decimal("0.00")
        tot_sgst = Decimal("0.00")
        tot_igst = Decimal("0.00")
        tot_tax = Decimal("0.00")
        tot_grand = Decimal("0.00")
        completed_cnt = 0
        cancelled_cnt = 0
        filtered_rows = []

        for inv in invoices:
            inv_no = inv.invoice_no or inv.id
            m = re.search(r"TT2026-2027/([0-9]+)", inv_no)
            b_no = int(m.group(1)) if m else None
            if bill_from and (b_no is None or b_no < bill_from):
                continue
            if bill_to and (b_no is None or b_no > bill_to):
                continue

            inv_status = str(inv.status or "COMPLETED").upper()
            if inv_status == "CANCELLED":
                cancelled_cnt += 1
            else:
                completed_cnt += 1

            item_sum_qty = Decimal(str(inv.sum_qty or "0.00"))
            item_sum_taxable = Decimal(str(inv.sum_taxable or "0.00")).quantize(Decimal("0.01"))
            item_sum_tax = Decimal(str(inv.sum_tax or "0.00")).quantize(Decimal("0.01"))

            h_taxable = Decimal(str(inv.taxable_value or 0))
            taxable_val = h_taxable if h_taxable > 0 else item_sum_taxable
            grand_val = Decimal(str(inv.grand_total or inv.net_amount or (taxable_val + item_sum_tax) or 0))

            is_inter = True if inv.is_interstate is None else bool(inv.is_interstate)
            if is_inter:
                cgst_a = Decimal("0.00")
                sgst_a = Decimal("0.00")
                igst_a = Decimal(str(inv.tax_total or item_sum_tax or (taxable_val * Decimal("0.05")))).quantize(Decimal("0.01"))
            else:
                h_tax = Decimal(str(inv.tax_total or item_sum_tax or (taxable_val * Decimal("0.05")))).quantize(Decimal("0.01"))
                cgst_a = (h_tax / Decimal("2.00")).quantize(Decimal("0.01"))
                sgst_a = h_tax - cgst_a
                igst_a = Decimal("0.00")

            t_tax = cgst_a + sgst_a + igst_a
            tot_qty += item_sum_qty
            tot_taxable += taxable_val
            tot_cgst += cgst_a
            tot_sgst += sgst_a
            tot_igst += igst_a
            tot_tax += t_tax
            tot_grand += grand_val
            filtered_rows.append((inv, b_no, inv_no, inv_status, item_sum_qty, taxable_val, cgst_a, sgst_a, igst_a, t_tax, grand_val, is_inter))

        total_invoices = len(filtered_rows)
        paged_rows = filtered_rows[offset:offset + limit] if limit is not None else (filtered_rows[offset:] if offset else filtered_rows)

        for inv, b_no, inv_no, inv_status, item_sum_qty, taxable_val, cgst_a, sgst_a, igst_a, t_tax, grand_val, is_inter in paged_rows:
            pos_disp, sup_type = self._format_pos(inv.pos_state, inv.customer_gstin, is_inter)
            effective_rate = (
                (t_tax / taxable_val * Decimal("100.00")).quantize(Decimal("0.01"))
                if taxable_val
                else Decimal("0.00")
            )
            rnd = Decimal(str(inv.rounding_amount if inv.rounding_amount is not None else (grand_val - (taxable_val + t_tax)))).quantize(Decimal("0.01"))
            words = inv.amount_in_words or self._number_to_indian_words(float(grand_val))

            lines.append(
                TaxInvoiceMasterRegisterLine(
                    invoice_id=inv.id,
                    bill_no=b_no,
                    invoice_number=inv_no,
                    invoice_date=str(inv.date or ""),
                    status=inv_status,
                    document_type="TAX INVOICE",
                    sis_code=inv.sis_code,
                    supplier_name=comp_name,
                    supplier_gstin=comp_gstin,
                    supplier_state=comp_state,
                    customer_name=inv.customer_name or "Walk-in Customer",
                    customer_gstin=inv.customer_gstin,
                    place_of_supply=pos_disp,
                    supply_type=sup_type,
                    reverse_charge="No",
                    po_reference=inv.po_reference,
                    eway_bill_no=inv.eway_bill_no,
                    irn=inv.irn,
                    site_name=inv.site_name,
                    billing_address=inv.billing_address,
                    shipping_address=inv.shipping_address,
                    items_count=int(inv.items_count or 0),
                    total_quantity=item_sum_qty,
                    taxable_value=taxable_val,
                    gst_rate=effective_rate,
                    cgst_amount=cgst_a,
                    sgst_amount=sgst_a,
                    igst_amount=igst_a,
                    total_tax=t_tax,
                    round_off=rnd,
                    grand_total=grand_val,
                    amount_in_words=words,
                )
            )

        return TaxInvoiceMasterRegisterReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_invoices=total_invoices,
            completed_count=completed_cnt,
            cancelled_count=cancelled_cnt,
            total_quantity=tot_qty,
            total_taxable=tot_taxable,
            total_cgst=tot_cgst,
            total_sgst=tot_sgst,
            total_igst=tot_igst,
            total_tax=tot_tax,
            total_grand_total=tot_grand,
            lines=lines,
        )

    async def article_color_size_matrix(self, from_date=None, to_date=None, article_filter: Optional[str] = None, color_filter: Optional[str] = None):
        """RPT-MRC-005 -- Article, Color & Size Variant Curve Matrix."""
        from ..schemas.reports import ArticleColorSizeMatrixRow, ArticleColorSizeMatrixReport

        stmt = (
            select(SalesInvoiceItem, SalesInvoice, ItemVariant, Item)
            .join(SalesInvoice, SalesInvoice.id == SalesInvoiceItem.invoice_id)
            .outerjoin(ItemVariant, ItemVariant.id == SalesInvoiceItem.variant_id)
            .outerjoin(Item, Item.id == func.coalesce(ItemVariant.item_id, SalesInvoiceItem.item_id))
            .where(SalesInvoice.is_deleted == False)
        )
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)

        rows = (await self.db.execute(stmt)).all()

        agg: Dict[tuple, dict] = {}
        for item, inv, variant, item_obj in rows:
            if variant and getattr(variant, "color", None) and getattr(variant, "size", None):
                art = (item_obj.item_name if item_obj else None) or (item_obj.item_code if item_obj else None) or item.code
                col = str(variant.color).strip().upper()
                sz = str(variant.size).strip().upper()
            else:
                art, col, sz = self._parse_article_color_size(item.code, item.name)
            if article_filter and article_filter.upper() not in art.upper():
                continue
            if color_filter and color_filter.upper() not in col.upper():
                continue

            key = (art, col)
            qty = Decimal(str(item.quantity or 0))
            p = Decimal(str(item.price or 0))
            disc = Decimal(str(item.disc_pct or 0))
            if p > 1500 and disc > 0:
                net_rate = (p * (Decimal("1.00") - (disc / Decimal("100.00")))).quantize(Decimal("0.01"))
                tx = (qty * net_rate).quantize(Decimal("0.01"))
            else:
                tx = Decimal(str(item.taxable_value or (qty * p) or 0))
                if tx == 0 and p > 0:
                    tx = (qty * p).quantize(Decimal("0.01"))

            tax = Decimal(str(item.tax_amount or (tx * Decimal("0.05")))).quantize(Decimal("0.01"))
            tot = tx + tax

            if key not in agg:
                agg[key] = {
                    "article": art,
                    "color": col,
                    "size_36": Decimal("0"),
                    "size_37": Decimal("0"),
                    "size_38": Decimal("0"),
                    "size_39": Decimal("0"),
                    "size_40": Decimal("0"),
                    "size_41": Decimal("0"),
                    "size_42": Decimal("0"),
                    "total_units": Decimal("0"),
                    "taxable_value": Decimal("0.00"),
                    "tax_amount": Decimal("0.00"),
                    "gross_total": Decimal("0.00"),
                }

            agg[key]["total_units"] += qty
            agg[key]["taxable_value"] += tx
            agg[key]["tax_amount"] += tax
            agg[key]["gross_total"] += tot

            sz_key = f"size_{sz}"
            if sz_key in agg[key]:
                agg[key][sz_key] += qty

        matrix_rows = [
            ArticleColorSizeMatrixRow(**data)
            for key, data in sorted(agg.items(), key=lambda x: (x[0][0], x[0][1]))
        ]

        return ArticleColorSizeMatrixReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_variants=len(matrix_rows),
            total_units=sum(r.total_units for r in matrix_rows),
            total_taxable=sum(r.taxable_value for r in matrix_rows),
            total_tax=sum(r.tax_amount for r in matrix_rows),
            total_gross=sum(r.gross_total for r in matrix_rows),
            rows=matrix_rows,
        )

    async def store_wise_summary(self, from_date=None, to_date=None):
        """RPT-OPS-006 -- Store-Wise SIS Tax Invoice & Distribution Register."""
        from ..schemas.reports import StoreWiseSummaryLine, StoreWiseSummaryReport

        item_qty_sq = (
            select(
                SalesInvoiceItem.invoice_id.label("invoice_id"),
                func.coalesce(func.sum(SalesInvoiceItem.quantity), 0).label("sum_qty"),
            )
            .where(SalesInvoiceItem.is_deleted == False)
            .group_by(SalesInvoiceItem.invoice_id)
            .subquery()
        )
        stmt = (
            select(
                SalesInvoice.sis_code,
                SalesInvoice.status,
                SalesInvoice.site_name,
                SalesInvoice.shipping_address,
                SalesInvoice.grand_total,
                SalesInvoice.net_amount,
                SalesInvoice.tax_total,
                SalesInvoice.taxable_value,
                func.coalesce(item_qty_sq.c.sum_qty, 0).label("sum_qty"),
            )
            .outerjoin(item_qty_sq, item_qty_sq.c.invoice_id == SalesInvoice.id)
            .where(
                SalesInvoice.is_deleted == False,
                or_(SalesInvoice.status.is_(None), func.upper(SalesInvoice.status).notin_(('DRAFT', 'HOLD'))),
            )
        )
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)

        invoices = (await self.db.execute(stmt)).all()

        agg: Dict[str, dict] = {}
        for inv in invoices:
            sis = inv.sis_code or "UNKNOWN"
            st = str(inv.status or "COMPLETED").upper()
            site = inv.site_name or inv.shipping_address or sis
            grand = Decimal(str(inv.grand_total or inv.net_amount or "0"))
            tax = Decimal(str(inv.tax_total or "0"))
            taxable = Decimal(str(inv.taxable_value or (grand - tax) or 0)).quantize(Decimal("0.01"))
            if tax <= 0 and taxable > 0:
                tax = (grand - taxable).quantize(Decimal("0.01"))
            quantity = Decimal(str(inv.sum_qty or "0"))

            if sis not in agg:
                agg[sis] = {
                    "sis_code": sis,
                    "site_name": site,
                    "total_invoices": 0,
                    "completed_count": 0,
                    "cancelled_count": 0,
                    "total_quantity": Decimal("0"),
                    "taxable_value": Decimal("0.00"),
                    "tax_amount": Decimal("0.00"),
                    "grand_total": Decimal("0.00"),
                }

            agg[sis]["total_invoices"] += 1
            if st == "CANCELLED":
                agg[sis]["cancelled_count"] += 1
            else:
                agg[sis]["completed_count"] += 1

            agg[sis]["total_quantity"] += quantity
            agg[sis]["taxable_value"] += taxable
            agg[sis]["tax_amount"] += tax
            agg[sis]["grand_total"] += grand

        lines = [
            StoreWiseSummaryLine(**data)
            for sis, data in sorted(agg.items(), key=lambda x: x[0])
        ]

        return StoreWiseSummaryReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_stores=len(lines),
            total_invoices=sum(l.total_invoices for l in lines),
            total_units=sum(l.total_quantity for l in lines),
            total_taxable=sum(l.taxable_value for l in lines),
            total_tax=sum(l.tax_amount for l in lines),
            total_grand=sum(l.grand_total for l in lines),
            lines=lines,
        )

    async def invoice_reconciliation(self, bill_from: int = 18, bill_to: int = 137, include_archived: bool = True):
        """Classify historical invoice/master-data drift without changing posted records."""
        from ..schemas.reports import InvoiceReconciliationLine, InvoiceReconciliationReport
        import re

        if bill_from < 0 or bill_to < bill_from:
            raise HTTPException(status_code=400, detail="Invalid invoice bill range")

        prefix = "TT2026-2027/"
        stmt = select(SalesInvoice).where(SalesInvoice.invoice_no.like(f"{prefix}%"))
        if not include_archived:
            stmt = stmt.where(SalesInvoice.is_deleted == False)
        stmt = self._tenant_filter(stmt, SalesInvoice)
        invoices = (await self.db.execute(stmt.order_by(SalesInvoice.invoice_no))).scalars().all()
        selected = []
        for invoice in invoices:
            match = re.fullmatch(r"TT2026-2027/(\d+)", invoice.invoice_no or "")
            if match and bill_from <= int(match.group(1)) <= bill_to:
                selected.append((invoice, int(match.group(1))))

        registration_ids = {invoice.billed_party_gstin_id for invoice, _ in selected if invoice.billed_party_gstin_id}
        billing_ids = {invoice.billing_location_id for invoice, _ in selected if invoice.billing_location_id}
        delivery_ids = {invoice.delivery_location_id for invoice, _ in selected if invoice.delivery_location_id}
        registrations = {}
        billing_locations = {}
        delivery_locations = {}
        if registration_ids:
            result = await self.db.execute(self._tenant_filter(select(CustomerGSTRegistration).where(CustomerGSTRegistration.id.in_(registration_ids)), CustomerGSTRegistration))
            registrations = {row.id: row for row in result.scalars().all()}
        if billing_ids:
            result = await self.db.execute(self._tenant_filter(select(CustomerBillingLocation).where(CustomerBillingLocation.id.in_(billing_ids)), CustomerBillingLocation))
            billing_locations = {row.id: row for row in result.scalars().all()}
        if delivery_ids:
            result = await self.db.execute(self._tenant_filter(select(CustomerDeliveryLocation).where(CustomerDeliveryLocation.id.in_(delivery_ids)), CustomerDeliveryLocation))
            delivery_locations = {row.id: row for row in result.scalars().all()}

        lines = []
        for invoice, bill_no in selected:
            result = classify_invoice_reconciliation(
                invoice={
                    "customer_gstin": invoice.customer_gstin,
                    "delivery_gstin": invoice.delivery_gstin,
                    "place_of_supply_code": invoice.place_of_supply_code,
                    "pos_state": invoice.pos_state,
                    "billing_store_code": invoice.billing_store_code,
                    "delivery_store_code": invoice.delivery_store_code,
                    "delivery_location_snapshot": invoice.delivery_location_snapshot,
                },
                registration=vars(registrations[invoice.billed_party_gstin_id]) if invoice.billed_party_gstin_id in registrations else None,
                billing_location=vars(billing_locations[invoice.billing_location_id]) if invoice.billing_location_id in billing_locations else None,
                delivery_location=vars(delivery_locations[invoice.delivery_location_id]) if invoice.delivery_location_id in delivery_locations else None,
            )
            lines.append(InvoiceReconciliationLine(
                invoice_id=invoice.id,
                bill_no=bill_no,
                invoice_number=invoice.invoice_no,
                invoice_date=str(invoice.date or ""),
                invoice_status=str(invoice.status or "").upper(),
                customer_id=invoice.customer_id,
                customer_name=invoice.customer_name,
                **result,
            ))

        counts = {classification: sum(line.classification == classification for line in lines) for classification in ("NO_ACTION", "MASTER_DATA_DRIFT", "HISTORICAL_DATA_GAP")}
        return InvoiceReconciliationReport(
            invoice_prefix=prefix,
            bill_from=bill_from,
            bill_to=bill_to,
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_invoices=len(lines),
            no_action_count=counts["NO_ACTION"],
            master_data_drift_count=counts["MASTER_DATA_DRIFT"],
            historical_data_gap_count=counts["HISTORICAL_DATA_GAP"],
            mutation_performed=False,
            lines=lines,
        )
