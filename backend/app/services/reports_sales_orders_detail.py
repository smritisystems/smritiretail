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


class ReportsSalesOrdersDetailMixin:

    async def sales_order_detailed(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        customer_id: Optional[str] = None,
        status: Optional[str] = None,
        site_code: Optional[str] = None,
        search: Optional[str] = None,
    ) -> SalesOrderDetailReport:
        """RPT-SO-008 -- Detailed Line-Item Sales Orders Register & Fulfillment Trace."""
        from sqlalchemy.orm import selectinload

        stmt = select(SalesOrder).options(selectinload(SalesOrder.items)).where(SalesOrder.is_deleted == False)
        stmt = self._so_tenant_filter(stmt)
        if from_date:
            stmt = stmt.where(SalesOrder.date >= from_date)
        if to_date:
            stmt = stmt.where(SalesOrder.date <= to_date)
        if customer_id:
            stmt = stmt.where((SalesOrder.customer_id == customer_id) | (SalesOrder.customer_name.ilike(f"%{customer_id}%")))
        if status:
            stmt = stmt.where(SalesOrder.fulfillment_status == status)
        if site_code:
            stmt = stmt.where((SalesOrder.site_code == site_code) | (SalesOrder.site_name.ilike(f"%{site_code}%")))
        if search:
            s_term = f"%{search}%"
            stmt = stmt.where(
                (SalesOrder.order_no.ilike(s_term)) |
                (SalesOrder.po_number.ilike(s_term)) |
                (SalesOrder.customer_name.ilike(s_term)) |
                (SalesOrder.site_name.ilike(s_term))
            )
        stmt = stmt.order_by(SalesOrder.date.desc(), SalesOrder.order_no.asc())

        res = await self.db.execute(stmt)
        orders = res.scalars().all()

        # Load all allocations for linked invoice traceability
        alloc_res = await self.db.execute(select(SalesOrderInvoiceAllocation))
        all_allocs = alloc_res.scalars().all()
        alloc_map: Dict[str, List[SalesOrderInvoiceAllocation]] = {}
        for al in all_allocs:
            alloc_map.setdefault(al.order_id, []).append(al)

        lines: List[SalesOrderDetailLine] = []
        tot_ordered_qty = Decimal("0.0000")
        tot_taxable = Decimal("0.00")
        tot_tax = Decimal("0.00")
        tot_grand = Decimal("0.00")
        tot_billed_qty = Decimal("0.0000")
        tot_pending_qty = Decimal("0.0000")
        tot_billed_val = Decimal("0.00")
        tot_pending_val = Decimal("0.00")

        order_ids_seen = set()

        for o in orders:
            order_ids_seen.add(o.id)
            f_status = (o.fulfillment_status or "UNFULFILLED").upper()
            
            dest_state = "TELANGANA"
            if o.po_metadata and isinstance(o.po_metadata, dict):
                dest_state = o.po_metadata.get("site_state") or o.po_metadata.get("destination_state") or "TELANGANA"
            if o.delivery_address:
                addr_u = o.delivery_address.upper()
                if "TELANGANA" in addr_u or "HYDERABAD" in addr_u:
                    dest_state = "TELANGANA"
                elif "ASSAM" in addr_u or "DIBRUGARH" in addr_u:
                    dest_state = "ASSAM"
                elif "MAHARASHTRA" in addr_u or "MUMBAI" in addr_u:
                    dest_state = "MAHARASHTRA"
                elif "KARNATAKA" in addr_u or "BANGALORE" in addr_u:
                    dest_state = "KARNATAKA"
                elif "GUJARAT" in addr_u or "AHMEDABAD" in addr_u:
                    dest_state = "GUJARAT"

            pos = f"{dest_state} (36)" if "TELANGANA" in dest_state.upper() else f"{dest_state} (18)" if "ASSAM" in dest_state.upper() else dest_state
            is_interstate = bool(o.is_interstate) if o.is_interstate is not None else ("MAHARASHTRA" not in dest_state.upper())

            ord_allocs = alloc_map.get(o.id, [])
            inv_nos = list(set([a.invoice_no for a in ord_allocs if a.invoice_no]))
            inv_dates = list(set([str(a.invoice_date) for a in ord_allocs if a.invoice_date]))

            ord_tot_qty = Decimal(str(o.total_qty or "0.0000"))
            ord_billed_qty = Decimal(str(o.billed_qty or "0.0000"))
            billing_ratio = (ord_billed_qty / ord_tot_qty) if ord_tot_qty > 0 else (Decimal("1.00") if f_status == "FULFILLED" else Decimal("0.00"))

            items = getattr(o, "items", []) or []
            if not items:
                # If order has no discrete items recorded, generate a virtual header line
                q = Decimal(str(o.total_qty or "0.0000"))
                basic = Decimal(str(o.basic_total or "0.00"))
                tax = Decimal(str(o.tax_total or "0.00"))
                grand = Decimal(str(o.grand_total or (basic + tax)))
                if f_status == "FULFILLED":
                    b_qty = q
                elif f_status == "UNFULFILLED":
                    b_qty = Decimal("0.0000")
                else:
                    b_qty = ord_billed_qty if ord_billed_qty > 0 else (q * billing_ratio).quantize(Decimal("1"), rounding=ROUND_HALF_UP).quantize(Decimal("0.0000"))
                p_qty = max(Decimal("0.0000"), q - b_qty)
                b_val = (grand * billing_ratio).quantize(Decimal("0.01"))
                p_val = grand - b_val

                igst = tax if is_interstate else Decimal("0.00")
                cgst = (tax / 2).quantize(Decimal("0.01")) if not is_interstate else Decimal("0.00")
                sgst = (tax - cgst) if not is_interstate else Decimal("0.00")

                tot_ordered_qty += q
                tot_taxable += basic
                tot_tax += tax
                tot_grand += grand
                tot_billed_qty += b_qty
                tot_pending_qty += p_qty
                tot_billed_val += b_val
                tot_pending_val += p_val

                lines.append(SalesOrderDetailLine(
                    order_id=o.id,
                    item_id=f"{o.id}_summary",
                    order_no=o.order_no,
                    po_number=o.po_number,
                    po_date=str(o.po_date or o.date) if (o.po_date or o.date) else "",
                    order_date=str(o.date) if o.date else "",
                    delivery_date=str(o.delivery_date) if o.delivery_date else None,
                    customer_id=o.customer_id,
                    customer_name=o.customer_name or "Reliance Retail Limited",
                    customer_gstin=o.customer_gstin or "27AABCR1718E1ZL",
                    site_code=o.site_code,
                    destination_state=dest_state,
                    place_of_supply=pos,
                    item_code="FOOTWEAR-LOT",
                    item_description="Footwear Assorted Footwear Pairs",
                    hsn_code="64041990",
                    category="FOOTWEAR",
                    ordered_qty=q,
                    unit_price=basic / q if q > 0 else basic,
                    mrp=grand / q if q > 0 else grand,
                    discount_pct=Decimal("0.00"),
                    taxable_value=basic,
                    gst_rate=Decimal("5.00"),
                    cgst_amount=cgst,
                    sgst_amount=sgst,
                    igst_amount=igst,
                    total_tax=tax,
                    total_amount=grand,
                    billed_qty=b_qty,
                    pending_qty=p_qty,
                    billed_value=b_val,
                    pending_value=p_val,
                    fulfillment_status=f_status,
                    linked_invoice_nos=inv_nos,
                    linked_invoice_dates=inv_dates,
                    eway_bill_no=None,
                ))
            else:
                for itm in items:
                    q = Decimal(str(itm.quantity or "0.0000"))
                    rate = Decimal(str(itm.price or "0.00"))
                    disc = Decimal("0.00")
                    taxable = Decimal(str(itm.taxable_value or (q * rate)))
                    tax = Decimal(str(itm.tax_amount or (taxable * Decimal("0.05"))))
                    grand = Decimal(str(itm.line_total or itm.total_amount or (taxable + tax)))

                    if f_status == "FULFILLED":
                        b_qty = q
                    elif f_status == "UNFULFILLED":
                        b_qty = Decimal("0.0000")
                    else:
                        b_qty = (q * billing_ratio).quantize(Decimal("1"), rounding=ROUND_HALF_UP).quantize(Decimal("0.0000"))
                    p_qty = max(Decimal("0.0000"), q - b_qty)
                    b_val = (grand * billing_ratio).quantize(Decimal("0.01"))
                    p_val = grand - b_val

                    igst = Decimal(str(itm.igst_amount or (tax if is_interstate else 0.00)))
                    cgst = Decimal(str(itm.cgst_amount or ((tax / 2).quantize(Decimal("0.01")) if not is_interstate else 0.00)))
                    sgst = Decimal(str(itm.sgst_amount or ((tax - cgst) if not is_interstate else 0.00)))

                    tot_ordered_qty += q
                    tot_taxable += taxable
                    tot_tax += tax
                    tot_grand += grand
                    tot_billed_qty += b_qty
                    tot_pending_qty += p_qty
                    tot_billed_val += b_val
                    tot_pending_val += p_val

                    lines.append(SalesOrderDetailLine(
                        order_id=o.id,
                        item_id=str(itm.id),
                        order_no=o.order_no,
                        po_number=o.po_number,
                        po_date=str(o.po_date or o.date) if (o.po_date or o.date) else "",
                        order_date=str(o.date) if o.date else "",
                        delivery_date=str(o.delivery_date) if o.delivery_date else None,
                        customer_id=o.customer_id,
                        customer_name=o.customer_name or "Reliance Retail Limited",
                        customer_gstin=o.customer_gstin or "27AABCR1718E1ZL",
                        site_code=o.site_code,
                        destination_state=dest_state,
                        place_of_supply=pos,
                        item_code=itm.code or itm.article_no or "FOOTWEAR",
                        item_description=itm.name or itm.article_no or "Footwear Pair",
                        hsn_code=itm.hsn_code or "64041990",
                        category="FOOTWEAR",
                        ordered_qty=q,
                        unit_price=rate,
                        mrp=Decimal(str(itm.mrp or (rate * Decimal("1.75")))),
                        discount_pct=disc,
                        taxable_value=taxable,
                        gst_rate=Decimal(str(itm.gst_rate or "5.00")),
                        cgst_amount=cgst,
                        sgst_amount=sgst,
                        igst_amount=igst,
                        total_tax=tax,
                        total_amount=grand,
                        billed_qty=b_qty,
                        pending_qty=p_qty,
                        billed_value=b_val,
                        pending_value=p_val,
                        fulfillment_status=f_status,
                        linked_invoice_nos=inv_nos,
                        linked_invoice_dates=inv_dates,
                        eway_bill_no=None,
                    ))

        fulfillment_rate = ((tot_billed_qty / tot_ordered_qty) * 100).quantize(Decimal("0.01")) if tot_ordered_qty > 0 else Decimal("0.00")

        filters_payload = {
            "company_id": self.tenant.company_id if self.tenant else None,
            "branch_id": self.tenant.branch_id if self.tenant else None,
            "from_date": str(from_date) if from_date else None,
            "to_date": str(to_date) if to_date else None,
            "customer_id": customer_id,
            "status": status,
            "site_code": site_code,
            "search": search,
        }
        summary_payload = {
            "total_orders": len(order_ids_seen),
            "total_lines": len(lines),
            "total_ordered_qty": tot_ordered_qty,
            "total_grand_amount": tot_grand,
            "total_billed_value": tot_billed_val,
            "total_pending_value": tot_pending_val,
            "fulfillment_rate_pct": fulfillment_rate,
        }
        totals_payload = {
            "total_ordered_qty": tot_ordered_qty,
            "total_taxable_value": tot_taxable,
            "total_tax_amount": tot_tax,
            "total_grand_amount": tot_grand,
            "total_billed_qty": tot_billed_qty,
            "total_pending_qty": tot_pending_qty,
            "total_billed_value": tot_billed_val,
            "total_pending_value": tot_pending_val,
        }

        return SalesOrderDetailReport(
            report_id="RPT-SO-008",
            report_name="Detailed Sales Orders Register",
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            filters=filters_payload,
            summary=summary_payload,
            totals=totals_payload,
            total_orders=len(order_ids_seen),
            total_lines=len(lines),
            total_ordered_qty=tot_ordered_qty,
            total_taxable_value=tot_taxable,
            total_tax_amount=tot_tax,
            total_grand_amount=tot_grand,
            total_billed_qty=tot_billed_qty,
            total_pending_qty=tot_pending_qty,
            total_billed_value=tot_billed_val,
            total_pending_value=tot_pending_val,
            fulfillment_rate_pct=fulfillment_rate,
            lines=lines,
            rows=lines,
        )

    async def sales_order_fulfillment_variance(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        customer_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Automated Fulfillment Variance & Backorder Analytics.
        Computes SLA aging buckets, store shortages, style variances, and actionable order queues.
        """
        today = datetime.now(timezone.utc).date()
        rep = await self.sales_order_detailed(from_date=from_date, to_date=to_date, customer_id=customer_id)

        # 1. Aging Buckets
        aging_buckets = {
            "0_7_days": {"count": 0, "ordered_qty": Decimal("0.00"), "pending_qty": Decimal("0.00"), "pending_val": Decimal("0.00")},
            "8_14_days": {"count": 0, "ordered_qty": Decimal("0.00"), "pending_qty": Decimal("0.00"), "pending_val": Decimal("0.00")},
            "15_30_days": {"count": 0, "ordered_qty": Decimal("0.00"), "pending_qty": Decimal("0.00"), "pending_val": Decimal("0.00")},
            "over_30_days": {"count": 0, "ordered_qty": Decimal("0.00"), "pending_qty": Decimal("0.00"), "pending_val": Decimal("0.00")},
        }

        # 2. Store-Level Variance
        store_map: Dict[str, Dict[str, Any]] = {}
        # 3. Style-Level Variance
        style_map: Dict[str, Dict[str, Any]] = {}
        # 4. Order-Level Queue
        order_map: Dict[str, Dict[str, Any]] = {}

        for l in rep.lines:
            # Order grouping
            o_no = l.order_no
            if o_no not in order_map:
                o_date = today
                if l.order_date:
                    for fmt in ("%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y", "%Y/%m/%d"):
                        try:
                            o_date = datetime.strptime(str(l.order_date).strip(), fmt).date()
                            break
                        except Exception:
                            pass
                age_days = (today - o_date).days
                order_map[o_no] = {
                    "order_no": o_no,
                    "po_number": l.po_number,
                    "order_date": l.order_date,
                    "age_days": max(0, age_days),
                    "customer_name": l.customer_name,
                    "site_code": l.site_code or "1977",
                    "destination_state": l.destination_state or "Maharashtra",
                    "ordered_qty": Decimal("0.00"),
                    "billed_qty": Decimal("0.00"),
                    "pending_qty": Decimal("0.00"),
                    "ordered_val": Decimal("0.00"),
                    "billed_val": Decimal("0.00"),
                    "pending_val": Decimal("0.00"),
                    "linked_invoices": l.linked_invoice_nos,
                    "fulfillment_status": l.fulfillment_status,
                }
            
            order_map[o_no]["ordered_qty"] += l.ordered_qty
            order_map[o_no]["billed_qty"] += l.billed_qty
            order_map[o_no]["pending_qty"] += l.pending_qty
            order_map[o_no]["ordered_val"] += l.total_amount
            order_map[o_no]["billed_val"] += l.billed_value
            order_map[o_no]["pending_val"] += l.pending_value

            # Store grouping
            st_code = l.site_code or "Unassigned"
            if st_code not in store_map:
                store_map[st_code] = {
                    "site_code": st_code,
                    "destination_state": l.destination_state or "Unknown",
                    "total_orders": set(),
                    "ordered_qty": Decimal("0.00"),
                    "billed_qty": Decimal("0.00"),
                    "pending_qty": Decimal("0.00"),
                    "ordered_val": Decimal("0.00"),
                    "pending_val": Decimal("0.00"),
                }
            store_map[st_code]["total_orders"].add(o_no)
            store_map[st_code]["ordered_qty"] += l.ordered_qty
            store_map[st_code]["billed_qty"] += l.billed_qty
            store_map[st_code]["pending_qty"] += l.pending_qty
            store_map[st_code]["ordered_val"] += l.total_amount
            store_map[st_code]["pending_val"] += l.pending_value

            # Style grouping
            # Extract base style code (e.g. CH-24-G BLACK)
            desc_parts = l.item_description.split(" ")
            style_key = " ".join(desc_parts[:3]) if len(desc_parts) >= 3 else l.item_description
            if style_key not in style_map:
                style_map[style_key] = {
                    "style_name": style_key,
                    "hsn_code": l.hsn_code,
                    "ordered_qty": Decimal("0.00"),
                    "billed_qty": Decimal("0.00"),
                    "pending_qty": Decimal("0.00"),
                    "ordered_val": Decimal("0.00"),
                    "pending_val": Decimal("0.00"),
                }
            style_map[style_key]["ordered_qty"] += l.ordered_qty
            style_map[style_key]["billed_qty"] += l.billed_qty
            style_map[style_key]["pending_qty"] += l.pending_qty
            style_map[style_key]["ordered_val"] += l.total_amount
            style_map[style_key]["pending_val"] += l.pending_value

        # Aggregate aging from orders
        for o in order_map.values():
            age = o["age_days"]
            if age <= 7:
                bucket = "0_7_days"
            elif age <= 14:
                bucket = "8_14_days"
            elif age <= 30:
                bucket = "15_30_days"
            else:
                bucket = "over_30_days"

            aging_buckets[bucket]["count"] += 1
            aging_buckets[bucket]["ordered_qty"] += o["ordered_qty"]
            aging_buckets[bucket]["pending_qty"] += o["pending_qty"]
            aging_buckets[bucket]["pending_val"] += o["pending_val"]

        # Convert structures to serializable formats
        stores_list = []
        for s in store_map.values():
            o_qty = int(round(float(s["ordered_qty"])))
            b_qty = int(round(float(s["billed_qty"])))
            p_qty = max(0, o_qty - b_qty)
            rate = round((b_qty / o_qty * 100), 1) if o_qty > 0 else 0.0
            stores_list.append({
                "site_code": s["site_code"],
                "destination_state": s["destination_state"],
                "orders_count": len(s["total_orders"]),
                "ordered_qty": o_qty,
                "billed_qty": b_qty,
                "pending_qty": p_qty,
                "ordered_val": float(s["ordered_val"]),
                "pending_val": float(s["pending_val"]),
                "fulfillment_rate": rate,
            })
        stores_list.sort(key=lambda x: x["pending_qty"], reverse=True)

        styles_list = []
        for st in style_map.values():
            o_qty = int(round(float(st["ordered_qty"])))
            b_qty = int(round(float(st["billed_qty"])))
            p_qty = max(0, o_qty - b_qty)
            rate = round((b_qty / o_qty * 100), 1) if o_qty > 0 else 0.0
            styles_list.append({
                "style_name": st["style_name"],
                "hsn_code": st["hsn_code"],
                "ordered_qty": o_qty,
                "billed_qty": b_qty,
                "pending_qty": p_qty,
                "ordered_val": float(st["ordered_val"]),
                "pending_val": float(st["pending_val"]),
                "fulfillment_rate": rate,
            })
        styles_list.sort(key=lambda x: x["pending_qty"], reverse=True)

        orders_list = []
        for o in order_map.values():
            o_qty = int(round(float(o["ordered_qty"])))
            b_qty = int(round(float(o["billed_qty"])))
            p_qty = max(0, o_qty - b_qty)
            rate = round((b_qty / o_qty * 100), 1) if o_qty > 0 else 0.0
            orders_list.append({
                "order_no": o["order_no"],
                "po_number": o["po_number"],
                "order_date": o["order_date"],
                "age_days": o["age_days"],
                "customer_name": o["customer_name"],
                "site_code": o["site_code"],
                "destination_state": o["destination_state"],
                "ordered_qty": o_qty,
                "billed_qty": b_qty,
                "pending_qty": p_qty,
                "ordered_val": float(o["ordered_val"]),
                "billed_val": float(o["billed_val"]),
                "pending_val": float(o["pending_val"]),
                "fulfillment_rate": rate,
                "fulfillment_status": o["fulfillment_status"],
                "linked_invoices": o["linked_invoices"],
            })
        orders_list.sort(key=lambda x: (x["pending_qty"], x["age_days"]), reverse=True)

        total_booked_pairs = sum(o["ordered_qty"] for o in orders_list)
        total_billed_pairs = sum(o["billed_qty"] for o in orders_list)
        total_pending_pairs = sum(o["pending_qty"] for o in orders_list)
        total_pending_val = sum(o["pending_val"] for o in orders_list)
        overall_rate = round((total_billed_pairs / total_booked_pairs * 100), 1) if total_booked_pairs > 0 else 0.0

        return {
            "summary": {
                "total_orders": len(orders_list),
                "total_booked_pairs": total_booked_pairs,
                "total_billed_pairs": total_billed_pairs,
                "total_pending_pairs": total_pending_pairs,
                "total_pending_value": total_pending_val,
                "overall_fulfillment_rate": overall_rate,
            },
            "aging_buckets": {
                k: {
                    "count": v["count"],
                    "ordered_qty": int(round(float(v["ordered_qty"]))),
                    "pending_qty": int(round(float(v["pending_qty"]))),
                    "pending_val": float(v["pending_val"]),
                }
                for k, v in aging_buckets.items()
            },
            "stores": stores_list,
            "styles": styles_list,
            "orders": orders_list,
        }

    async def invoice_allocations(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        order_id: Optional[str] = None,
    ) -> InvoiceAllocationReportModel:
        stmt = (
            select(SalesOrderInvoiceAllocation)
            .where(SalesOrderInvoiceAllocation.is_deleted == False)
        )
        if self.tenant and self.tenant.company_id:
            stmt = stmt.where((SalesOrderInvoiceAllocation.company_id == self.tenant.company_id) | (SalesOrderInvoiceAllocation.company_id.is_(None)))
        if from_date:
            stmt = stmt.where(SalesOrderInvoiceAllocation.invoice_date >= from_date)
        if to_date:
            stmt = stmt.where(SalesOrderInvoiceAllocation.invoice_date <= to_date)
        if order_id:
            stmt = stmt.where(
                (SalesOrderInvoiceAllocation.order_id == order_id) |
                (SalesOrderInvoiceAllocation.order_no == order_id) |
                (SalesOrderInvoiceAllocation.po_number == order_id)
            )
        stmt = stmt.order_by(SalesOrderInvoiceAllocation.invoice_date.desc(), SalesOrderInvoiceAllocation.invoice_no.asc())

        res = await self.db.execute(stmt)
        allocs = res.scalars().all()

        lines = []
        tot_po_qty = Decimal("0.0000")
        tot_po_val = Decimal("0.00")
        tot_billed_qty = Decimal("0.0000")
        tot_billed_val = Decimal("0.00")
        tot_pending_qty = Decimal("0.0000")
        tot_pending_val = Decimal("0.00")

        for a in allocs:
            p_qty = Decimal(str(a.po_quantity or "0.0000"))
            p_val = Decimal(str(a.po_value or "0.00"))
            b_qty = Decimal(str(a.billed_quantity or "0.0000"))
            b_val = Decimal(str(a.billed_value or "0.00"))
            pen_qty = Decimal(str(a.pending_quantity or "0.0000"))
            pen_val = Decimal(str(a.pending_value or "0.00"))

            tot_po_qty += p_qty
            tot_po_val += p_val
            tot_billed_qty += b_qty
            tot_billed_val += b_val
            tot_pending_qty += pen_qty
            tot_pending_val += pen_val

            lines.append(InvoiceAllocationReportLine(
                id=a.id,
                order_no=a.order_no,
                po_number=a.po_number,
                invoice_no=a.invoice_no,
                invoice_date=str(a.invoice_date) if a.invoice_date else "",
                po_quantity=p_qty,
                po_value=p_val,
                billed_quantity=b_qty,
                billed_value=b_val,
                pending_quantity=pen_qty,
                pending_value=pen_val,
                status=a.status or "ALLOCATED",
            ))

        filters_payload = {
            "company_id": self.tenant.company_id if self.tenant else None,
            "branch_id": self.tenant.branch_id if self.tenant else None,
            "from_date": str(from_date) if from_date else None,
            "to_date": str(to_date) if to_date else None,
            "order_id": order_id,
        }
        summary_payload = {
            "total_allocations": len(lines),
            "total_po_value": tot_po_val,
            "total_billed_value": tot_billed_val,
            "total_pending_value": tot_pending_val,
        }
        totals_payload = {
            "total_po_quantity": tot_po_qty,
            "total_po_value": tot_po_val,
            "total_billed_qty": tot_billed_qty,
            "total_billed_value": tot_billed_val,
            "total_pending_qty": tot_pending_qty,
            "total_pending_value": tot_pending_val,
        }

        return InvoiceAllocationReportModel(
            report_id="RPT-SO-007",
            report_name="Invoice Allocation Report",
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            filters=filters_payload,
            summary=summary_payload,
            totals=totals_payload,
            total_allocations=len(lines),
            total_po_quantity=tot_po_qty,
            total_po_value=tot_po_val,
            total_billed_qty=tot_billed_qty,
            total_billed_value=tot_billed_val,
            total_pending_qty=tot_pending_qty,
            total_pending_value=tot_pending_val,
            lines=lines,
            rows=lines,
        )
