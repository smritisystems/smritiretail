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

    async def bill_wise_sales(self, from_date=None, to_date=None):
        """RPT-TAX-002 -- Shoper9 SR202400 Bill-wise Sales."""
        from ..schemas.reports import BillWiseSalesLine, BillWiseSalesReport
        from sqlalchemy.orm import selectinload
        stmt = (
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(
                SalesInvoice.is_deleted == False,
                or_(SalesInvoice.status.is_(None), func.upper(SalesInvoice.status).notin_(('DRAFT', 'HOLD'))),
            )
        )
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)
        invoices = (await self.db.execute(stmt.order_by(SalesInvoice.date.desc()))).scalars().all()
        lines, tg, td, tn, tt = [], Decimal("0.00"), Decimal("0.00"), Decimal("0.00"), Decimal("0.00")
        for inv in invoices:
            g = Decimal(str(getattr(inv, "gross_amount", None) or getattr(inv, "total_amount", None) or getattr(inv, "grand_total", "0") or "0"))
            d = Decimal(str(getattr(inv, "discount_amount", None) or getattr(inv, "discount", "0") or "0"))
            n = Decimal(str(getattr(inv, "net_amount", None) or getattr(inv, "grand_total", "0") or "0"))
            t = Decimal(str(getattr(inv, "tax_amount", None) or getattr(inv, "tax_total", None) or getattr(inv, "gst_amount", "0") or "0"))
            tg += g
            td += d
            tn += n
            tt += t
            lines.append(
                BillWiseSalesLine(
                    invoice_id=inv.id,
                    invoice_number=getattr(inv, "invoice_number", None) or getattr(inv, "invoice_no", None) or inv.id,
                    invoice_date=str(getattr(inv, "date", "") or ""),
                    customer_name=getattr(inv, "customer_name", None),
                    payment_mode=getattr(inv, "payment_mode", None),
                    gross_amount=g,
                    discount=d,
                    net_amount=n,
                    tax_amount=t,
                    items_count=len(inv.items or []),
                )
            )
        return BillWiseSalesReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_bills=len(lines),
            total_gross=tg,
            total_discount=td,
            total_net=tn,
            total_tax=tt,
            lines=lines,
        )

    async def item_wise_sales(self, from_date=None, to_date=None):
        """RPT-TAX-003 -- Shoper9 SR202200 Item-wise Sales (Canonical Supremacy)."""
        from ..schemas.reports import ItemWiseSalesLine, ItemWiseSalesReport
        stmt = (
            select(SalesInvoice, SalesInvoiceItem, Product, ItemVariant, Item)
            .join(SalesInvoiceItem, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .outerjoin(Product, Product.id == SalesInvoiceItem.product_id)
            .outerjoin(ItemVariant, ItemVariant.id == SalesInvoiceItem.variant_id)
            .outerjoin(Item, Item.id == func.coalesce(ItemVariant.item_id, SalesInvoiceItem.item_id))
            .where(SalesInvoice.is_deleted == False, self._completed_invoice_filter())
        )
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)
        rows = (await self.db.execute(stmt)).all()
        
        agg: Dict[str, dict] = {}
        for inv, item, product, variant, item_obj in rows:
            key = getattr(item, "variant_id", None) or getattr(item, "product_id", None) or getattr(item, "code", None) or "UNKNOWN"
            pid = getattr(item, "product_id", None) or getattr(item, "code", None) or "UNKNOWN"
            if not getattr(item, "variant_id", None) and pid != "UNKNOWN":
                try:
                    from .legacy_product_telemetry import LegacyProductTelemetrySink
                    LegacyProductTelemetrySink.record_fallback_invoked(
                        company_id=getattr(self.tenant, "company_id", "DEFAULT"),
                        caller="ReportsService.item_wise_sales",
                        product_id=str(pid),
                        reason="VARIANT_ID_NULL",
                    )
                except Exception:
                    pass
            qty = Decimal(str(getattr(item, "quantity", 0) or 0))
            net = Decimal(str(getattr(item, "total_amount", None) or getattr(item, "amount", 0) or 0))
            tax = Decimal(str(getattr(item, "tax_amount", 0) or 0))
            disc = Decimal(str(getattr(item, "discount_amount", 0) or 0))
            gross = net + disc
            
            p_code = (variant.variant_sku if variant and getattr(variant, "variant_sku", None) else None) or (item_obj.item_code if item_obj and getattr(item_obj, "item_code", None) else None) or (product.code if product else None) or getattr(item, "code", "") or getattr(item, "product_code", "")
            p_name = (item_obj.item_name if item_obj and getattr(item_obj, "item_name", None) else None) or (product.name if product else None) or getattr(item, "name", "") or getattr(item, "product_name", pid)
            barcode = (variant.barcode if variant and getattr(variant, "barcode", None) else None) or (getattr(product, "barcode", None) if product else None)
            hsn = (getattr(variant, "hsn_code", None) if variant else None) or (getattr(item_obj, "hsn_code", None) if item_obj else None) or getattr(item, "hsn_code", None) or (getattr(product, "hsn_code", None) if product else None)
            
            if key not in agg:
                agg[key] = {
                    "product_id": pid,
                    "item_id": getattr(item, "item_id", None) or (variant.item_id if variant else None),
                    "variant_id": getattr(item, "variant_id", None),
                    "code": p_code,
                    "barcode": barcode,
                    "name": p_name,
                    "hsn": hsn,
                    "qty": Decimal("0.0000"),
                    "gross": Decimal("0.00"),
                    "disc": Decimal("0.00"),
                    "net": Decimal("0.00"),
                    "tax": Decimal("0.00"),
                    "rqty": Decimal("0.0000"),
                }
            agg[key]["qty"] += qty
            agg[key]["gross"] += gross
            agg[key]["net"] += net
            agg[key]["tax"] += tax
            agg[key]["disc"] += disc
            
        lines = [
            ItemWiseSalesLine(
                product_id=d["product_id"],
                item_id=d["item_id"],
                variant_id=d["variant_id"],
                product_code=d["code"],
                sku_code=d["code"],
                barcode=d["barcode"],
                product_name=d["name"],
                hsn_code=d["hsn"],
                qty_sold=d["qty"],
                gross_amount=d["gross"],
                discount=d["disc"],
                net_amount=d["net"],
                tax_amount=d["tax"],
                return_qty=d["rqty"],
            )
            for key, d in sorted(agg.items(), key=lambda x: -x[1]["net"])
        ]
        return ItemWiseSalesReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_items=len(lines),
            total_qty=sum(l.qty_sold for l in lines),
            total_net=sum(l.net_amount for l in lines),
            lines=lines,
        )

    async def tax_register(self, from_date=None, to_date=None):
        """RPT-TAX-001 -- Shoper9 SR202300 Tax Register."""
        from ..schemas.reports import TaxRegisterLine, TaxRegisterReport
        from sqlalchemy.orm import selectinload
        stmt = (
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(
                SalesInvoice.is_deleted == False,
                or_(SalesInvoice.status.is_(None), func.upper(SalesInvoice.status).notin_(('DRAFT', 'HOLD'))),
            )
        )
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)
        invoices = (await self.db.execute(stmt.order_by(SalesInvoice.date.desc()))).scalars().all()
        
        lines: List[TaxRegisterLine] = []
        t_taxable = Decimal("0.00")
        t_cgst = Decimal("0.00")
        t_sgst = Decimal("0.00")
        t_igst = Decimal("0.00")
        t_tax = Decimal("0.00")
        
        for inv in invoices:
            taxable = Decimal(str(getattr(inv, "taxable_value", None) or getattr(inv, "taxable_amount", None) or getattr(inv, "net_amount", None) or getattr(inv, "grand_total", "0") or "0"))
            item_cgst = sum((Decimal(str(item.cgst_amount or "0")) for item in (inv.items or [])), Decimal("0.00"))
            item_sgst = sum((Decimal(str(item.sgst_amount or "0")) for item in (inv.items or [])), Decimal("0.00"))
            item_igst = sum((Decimal(str(item.igst_amount or "0")) for item in (inv.items or [])), Decimal("0.00"))
            header_cgst = Decimal(str(getattr(inv, "cgst_amount", "0") or "0"))
            header_sgst = Decimal(str(getattr(inv, "sgst_amount", "0") or "0"))
            header_igst = Decimal(str(getattr(inv, "igst_amount", "0") or "0"))
            cgst_a = item_cgst or header_cgst
            sgst_a = item_sgst or header_sgst
            igst_a = item_igst or header_igst
            tax_tot = (cgst_a + sgst_a + igst_a)
            if tax_tot <= 0:
                tax_tot = Decimal(str(getattr(inv, "tax_total", None) or getattr(inv, "tax_amount", "0") or "0"))
                if tax_tot > 0:
                    if getattr(inv, "is_interstate", False):
                        igst_a = tax_tot
                    else:
                        cgst_a = (tax_tot / Decimal("2")).quantize(Decimal("0.01"))
                        sgst_a = tax_tot - cgst_a

            effective_rate = (tax_tot / taxable * Decimal("100.00")).quantize(Decimal("0.01")) if taxable > 0 else Decimal("0.00")
            is_interstate = bool(getattr(inv, "is_interstate", False))
            
            t_taxable += taxable
            t_cgst += cgst_a
            t_sgst += sgst_a
            t_igst += igst_a
            t_tax += tax_tot
            
            lines.append(
                TaxRegisterLine(
                    invoice_number=getattr(inv, "invoice_number", None) or getattr(inv, "invoice_no", None) or inv.id,
                    invoice_date=str(getattr(inv, "date", "") or ""),
                    customer_name=getattr(inv, "customer_name", None),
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
            total_invoices=len(lines),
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

    async def bill_wise_items(self, from_date=None, to_date=None):
        """RPT-TAX-005 -- Shoper9 SR202000 Bill-wise Items Detail (Canonical Supremacy)."""
        from ..schemas.reports import BillWiseItemsLine, BillWiseItemsReport
        stmt = (
            select(SalesInvoice, SalesInvoiceItem, Product, ItemVariant, Item)
            .join(SalesInvoiceItem, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .outerjoin(Product, Product.id == SalesInvoiceItem.product_id)
            .outerjoin(ItemVariant, ItemVariant.id == SalesInvoiceItem.variant_id)
            .outerjoin(Item, Item.id == func.coalesce(ItemVariant.item_id, SalesInvoiceItem.item_id))
            .where(SalesInvoice.is_deleted == False, self._completed_invoice_filter())
        )
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)
        stmt = stmt.order_by(SalesInvoice.date.desc(), SalesInvoice.id, SalesInvoiceItem.line_no)
        
        res = await self.db.execute(stmt)
        rows = res.all()
        
        lines: List[BillWiseItemsLine] = []
        unique_invs = set()
        total_qty = Decimal("0.0000")
        total_amt = Decimal("0.00")
        
        for inv, item, product, variant, item_obj in rows:
            unique_invs.add(inv.id)
            qty = Decimal(str(getattr(item, "quantity", 0) or 0))
            price = Decimal(str(getattr(item, "price", 0) or 0))
            line_tot = Decimal(str(getattr(item, "total_amount", None) or getattr(item, "amount", 0) or (qty * price) or 0))
            tax_amt = Decimal(str(getattr(item, "tax_amount", 0) or 0))
            gst = Decimal(str(getattr(item, "gst_rate", 18.00) or 18.00))
            disc = Decimal(str(getattr(item, "disc_pct", 0) or 0))
            
            p_code = (variant.variant_sku if variant and getattr(variant, "variant_sku", None) else None) or (item_obj.item_code if item_obj and getattr(item_obj, "item_code", None) else None) or getattr(item, "code", "") or getattr(item, "product_code", "") or (product.code if product else "")
            p_name = (item_obj.item_name if item_obj and getattr(item_obj, "item_name", None) else None) or (product.name if product else None) or getattr(item, "name", "") or getattr(item, "product_name", "")
            barcode = (variant.barcode if variant and getattr(variant, "barcode", None) else None) or (getattr(product, "barcode", None) if product else None)
            
            total_qty += qty
            total_amt += line_tot
            
            lines.append(
                BillWiseItemsLine(
                    invoice_number=getattr(inv, "invoice_number", None) or getattr(inv, "invoice_no", None) or inv.id,
                    invoice_date=str(getattr(inv, "date", "") or ""),
                    customer_name=getattr(inv, "customer_name", None),
                    line_no=int(getattr(item, "line_no", None) or len(lines) + 1),
                    product_code=p_code,
                    sku_code=p_code,
                    barcode=barcode,
                    product_name=p_name,
                    hsn_code=getattr(item, "hsn_code", None) or (getattr(product, "hsn_code", None) if product else None),
                    quantity=qty,
                    unit_price=price,
                    discount=disc,
                    gst_rate=gst,
                    tax_amount=tax_amt,
                    line_total=line_tot,
                    item_id=getattr(item, "item_id", None) or (variant.item_id if variant else None),
                    variant_id=getattr(item, "variant_id", None),
                )
            )
            
        return BillWiseItemsReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_invoices=len(unique_invs),
            total_lines=len(lines),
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

    async def attribute_size_sales(self, from_date=None, to_date=None):
        """RPT-MRC-001 -- Shoper9 SR236300 Attribute+Size wise Sales (Canonical Item/Variant First)."""
        from ..schemas.reports import AttributeSizeSalesLine, AttributeSizeSalesReport
        stmt = (
            select(SalesInvoiceItem, ItemVariant, Item, Product)
            .join(SalesInvoice, SalesInvoice.id == SalesInvoiceItem.invoice_id)
            .outerjoin(ItemVariant, ItemVariant.id == SalesInvoiceItem.variant_id)
            .outerjoin(Item, Item.id == ItemVariant.item_id)
            .outerjoin(Product, Product.id == SalesInvoiceItem.product_id)
            .where(SalesInvoice.is_deleted == False, self._completed_invoice_filter())
        )
        stmt = self._tenant_filter(stmt, SalesInvoice)
        stmt = self._date_filter(stmt, SalesInvoice, from_date, to_date)
        
        res = await self.db.execute(stmt)
        rows = res.all()
        
        agg: Dict[tuple, dict] = {}
        for item, variant, item_obj, prod in rows:
            cat = (item_obj.category if item_obj else (prod.category if prod else None)) or "General"
            product_code = (item_obj.item_code if item_obj else (prod.code if prod else None)) or getattr(item, "code", None) or "N/A"
            product_name = (item_obj.item_name if item_obj else (prod.name if prod else None)) or getattr(item, "name", None) or "Uncatalogued Item"
            style_code = (variant.variant_sku if variant else (prod.style_code if prod else None)) or product_code
            brand = (item_obj.brand if item_obj else (prod.brand if prod else None)) or "Standard"
            color = (getattr(variant, "color", None) if variant else (prod.color if prod else None)) or "N/A"
            size = (getattr(variant, "size", None) if variant else (prod.size if prod else None)) or "Standard"
            
            key = (product_code, style_code, brand, color, size)
            qty = Decimal(str(getattr(item, "quantity", 0) or 0))
            net = Decimal(str(getattr(item, "total_amount", None) or getattr(item, "amount", 0) or 0))
            explicit_discount = getattr(item, "discount_amount", None)
            if explicit_discount is not None:
                disc = Decimal(str(explicit_discount or 0))
            else:
                mrp = Decimal(str(getattr(item, "mrp", 0) or 0))
                disc_pct = Decimal(str(getattr(item, "disc_pct", 0) or 0))
                disc = (mrp * qty * disc_pct / Decimal("100")) if mrp and disc_pct else max((mrp * qty) - net, Decimal("0"))
            gross = net + disc
            
            if key not in agg:
                agg[key] = {
                    "product_code": product_code,
                    "product_name": product_name,
                    "style_code": style_code,
                    "category": cat,
                    "brand": brand,
                    "color": color,
                    "size": size,
                    "qty_sold": Decimal("0.0000"),
                    "gross_revenue": Decimal("0.00"),
                    "discount": Decimal("0.00"),
                    "net_revenue": Decimal("0.00"),
                }
            agg[key]["qty_sold"] += qty
            agg[key]["gross_revenue"] += gross
            agg[key]["discount"] += disc
            agg[key]["net_revenue"] += net
            
        lines = [
            AttributeSizeSalesLine(**data)
            for key, data in sorted(agg.items(), key=lambda x: -x[1]["net_revenue"])
        ]
        
        return AttributeSizeSalesReport(
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_groups=len(lines),
            total_qty=sum(l.qty_sold for l in lines),
            total_net=sum(l.net_revenue for l in lines),
            lines=lines,
        )
