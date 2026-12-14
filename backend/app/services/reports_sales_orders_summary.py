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


class ReportsSalesOrdersSummaryMixin:

    def _so_tenant_filter(self, stmt):
        if self.tenant and self.tenant.company_id:
            stmt = stmt.where(
                (SalesOrder.company_id == self.tenant.company_id) | 
                (SalesOrder.company_id == "COMP-001") | 
                (SalesOrder.company_id == "smriti001") | 
                (SalesOrder.company_id.is_(None))
            )
        if self.tenant and self.tenant.branch_id:
            stmt = stmt.where(
                (SalesOrder.branch_id == self.tenant.branch_id) | 
                (SalesOrder.branch_id == "MAIN") | 
                (SalesOrder.branch_id == "BR-001") | 
                (SalesOrder.branch_id == "BR-MAIN-001") | 
                (SalesOrder.branch_id.is_(None))
            )
        return stmt

    async def sales_order_summary(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        customer_id: Optional[str] = None,
        status: Optional[str] = None,
    ) -> SalesOrderSummaryReport:
        stmt = select(SalesOrder).where(SalesOrder.is_deleted == False)
        stmt = self._so_tenant_filter(stmt)
        if from_date:
            stmt = stmt.where(SalesOrder.date >= from_date)
        if to_date:
            stmt = stmt.where(SalesOrder.date <= to_date)
        if customer_id:
            stmt = stmt.where((SalesOrder.customer_id == customer_id) | (SalesOrder.customer_name.ilike(f"%{customer_id}%")))
        if status:
            stmt = stmt.where(SalesOrder.fulfillment_status == status)
        stmt = stmt.order_by(SalesOrder.date.desc(), SalesOrder.order_no.asc())

        res = await self.db.execute(stmt)
        orders = res.scalars().all()

        lines = []
        tot_qty = Decimal("0.0000")
        tot_basic = Decimal("0.00")
        tot_tax = Decimal("0.00")
        tot_val = Decimal("0.00")
        tot_billed = Decimal("0.00")
        tot_pending = Decimal("0.00")
        status_counts: Dict[str, int] = {}

        for o in orders:
            qty = Decimal(str(o.total_qty or "0.0000"))
            basic = Decimal(str(o.basic_total or "0.00"))
            tax = Decimal(str(o.tax_total or "0.00"))
            grand = Decimal(str(o.grand_total or "0.00"))
            billed = Decimal(str(o.billed_value or "0.00"))
            pending = Decimal(str(o.pending_value or (grand - billed)))
            f_status = o.fulfillment_status or "UNFULFILLED"

            tot_qty += qty
            tot_basic += basic
            tot_tax += tax
            tot_val += grand
            tot_billed += billed
            tot_pending += pending
            status_counts[f_status] = status_counts.get(f_status, 0) + 1

            lines.append(SalesOrderSummaryLine(
                order_no=o.order_no,
                po_number=o.po_number,
                customer_name=o.customer_name or "Reliance Retail Limited",
                date=str(o.date) if o.date else "",
                delivery_date=str(o.delivery_date) if o.delivery_date else None,
                site_code=o.site_code,
                total_qty=qty,
                basic_total=basic,
                tax_total=tax,
                grand_total=grand,
                billed_value=billed,
                pending_value=pending,
                fulfillment_status=f_status,
            ))

        filters_payload = {
            "company_id": self.tenant.company_id if self.tenant else None,
            "branch_id": self.tenant.branch_id if self.tenant else None,
            "from_date": str(from_date) if from_date else None,
            "to_date": str(to_date) if to_date else None,
            "customer_id": customer_id,
            "status": status,
        }
        summary_payload = {
            "total_orders": len(lines),
            "total_ordered_qty": tot_qty,
            "total_order_value": tot_val,
            "total_billed_value": tot_billed,
            "total_pending_value": tot_pending,
            "status_counts": status_counts,
        }
        totals_payload = {
            "total_qty": tot_qty,
            "basic_total": tot_basic,
            "tax_total": tot_tax,
            "grand_total": tot_val,
            "billed_value": tot_billed,
            "pending_value": tot_pending,
        }

        return SalesOrderSummaryReport(
            report_id="RPT-SO-001",
            report_name="Sales Order Summary",
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            filters=filters_payload,
            summary=summary_payload,
            totals=totals_payload,
            total_orders=len(lines),
            total_ordered_qty=tot_qty,
            total_order_value=tot_val,
            total_billed_value=tot_billed,
            total_pending_value=tot_pending,
            status_counts=status_counts,
            lines=lines,
            rows=lines,
        )

    async def pending_orders(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        customer_id: Optional[str] = None,
    ) -> PendingOrdersReport:
        stmt = select(SalesOrder).where(
            SalesOrder.is_deleted == False,
            SalesOrder.fulfillment_status != "FULLY_BILLED"
        )
        stmt = self._so_tenant_filter(stmt)
        if from_date:
            stmt = stmt.where(SalesOrder.date >= from_date)
        if to_date:
            stmt = stmt.where(SalesOrder.date <= to_date)
        if customer_id:
            stmt = stmt.where((SalesOrder.customer_id == customer_id) | (SalesOrder.customer_name.ilike(f"%{customer_id}%")))
        stmt = stmt.order_by(SalesOrder.date.desc(), SalesOrder.order_no.asc())

        res = await self.db.execute(stmt)
        orders = res.scalars().all()

        lines = []
        tot_ordered_qty = Decimal("0.0000")
        tot_billed_qty = Decimal("0.0000")
        tot_pending_qty = Decimal("0.0000")
        tot_grand_val = Decimal("0.00")
        tot_billed_val = Decimal("0.00")
        tot_pending_val = Decimal("0.00")

        for o in orders:
            qty = Decimal(str(o.total_qty or "0.0000"))
            billed_qty = Decimal(str(o.billed_qty or "0.0000"))
            pending_qty = Decimal(str(o.pending_qty or (qty - billed_qty)))
            grand = Decimal(str(o.grand_total or "0.00"))
            billed = Decimal(str(o.billed_value or "0.00"))
            pending_val = Decimal(str(o.pending_value or (grand - billed)))
            f_status = o.fulfillment_status or "UNFULFILLED"

            tot_ordered_qty += qty
            tot_billed_qty += billed_qty
            tot_pending_qty += pending_qty
            tot_grand_val += grand
            tot_billed_val += billed
            tot_pending_val += pending_val

            lines.append(PendingOrderLine(
                order_no=o.order_no,
                po_number=o.po_number,
                customer_name=o.customer_name or "Reliance Retail Limited",
                po_date=str(o.po_date) if o.po_date else str(o.date) if o.date else None,
                delivery_date=str(o.delivery_date) if o.delivery_date else None,
                site_code=o.site_code,
                total_qty=qty,
                billed_qty=billed_qty,
                pending_qty=pending_qty,
                grand_total=grand,
                billed_value=billed,
                pending_value=pending_val,
                fulfillment_status=f_status,
            ))

        filters_payload = {
            "company_id": self.tenant.company_id if self.tenant else None,
            "branch_id": self.tenant.branch_id if self.tenant else None,
            "from_date": str(from_date) if from_date else None,
            "to_date": str(to_date) if to_date else None,
            "customer_id": customer_id,
        }
        summary_payload = {
            "total_pending_orders": len(lines),
            "total_pending_qty": tot_pending_qty,
            "total_pending_value": tot_pending_val,
        }
        totals_payload = {
            "total_qty": tot_ordered_qty,
            "billed_qty": tot_billed_qty,
            "pending_qty": tot_pending_qty,
            "grand_total": tot_grand_val,
            "billed_value": tot_billed_val,
            "pending_value": tot_pending_val,
        }

        return PendingOrdersReport(
            report_id="RPT-SO-002",
            report_name="Pending Orders",
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            filters=filters_payload,
            summary=summary_payload,
            totals=totals_payload,
            total_pending_orders=len(lines),
            total_pending_qty=tot_pending_qty,
            total_pending_value=tot_pending_val,
            lines=lines,
            rows=lines,
        )

    async def billed_vs_pending_orders(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        customer_id: Optional[str] = None,
    ) -> BilledVsPendingOrdersReport:
        stmt = select(SalesOrder).where(SalesOrder.is_deleted == False)
        stmt = self._so_tenant_filter(stmt)
        if from_date:
            stmt = stmt.where(SalesOrder.date >= from_date)
        if to_date:
            stmt = stmt.where(SalesOrder.date <= to_date)
        if customer_id:
            stmt = stmt.where((SalesOrder.customer_id == customer_id) | (SalesOrder.customer_name.ilike(f"%{customer_id}%")))
        stmt = stmt.order_by(SalesOrder.date.desc(), SalesOrder.order_no.asc())

        res = await self.db.execute(stmt)
        orders = res.scalars().all()

        lines = []
        tot_val = Decimal("0.00")
        tot_billed = Decimal("0.00")
        tot_pending = Decimal("0.00")

        for o in orders:
            grand = Decimal(str(o.grand_total or "0.00"))
            billed = Decimal(str(o.billed_value or "0.00"))
            pending = Decimal(str(o.pending_value or (grand - billed)))
            pct = (billed / grand * Decimal("100.00")).quantize(Decimal("0.01")) if grand > 0 else Decimal("0.00")
            pending_pct = (pending / grand * Decimal("100.00")).quantize(Decimal("0.01")) if grand > 0 else Decimal("0.00")
            f_status = o.fulfillment_status or "UNFULFILLED"

            tot_val += grand
            tot_billed += billed
            tot_pending += pending

            lines.append(BilledVsPendingOrderLine(
                order_no=o.order_no,
                po_number=o.po_number,
                customer_name=o.customer_name or "Reliance Retail Limited",
                date=str(o.date) if o.date else "",
                grand_total=grand,
                billed_value=billed,
                pending_value=pending,
                billing_pct=pct,
                pending_pct=pending_pct,
                fulfillment_status=f_status,
            ))

        overall_pct = (tot_billed / tot_val * Decimal("100.00")).quantize(Decimal("0.01")) if tot_val > 0 else Decimal("0.00")

        filters_payload = {
            "company_id": self.tenant.company_id if self.tenant else None,
            "branch_id": self.tenant.branch_id if self.tenant else None,
            "from_date": str(from_date) if from_date else None,
            "to_date": str(to_date) if to_date else None,
            "customer_id": customer_id,
        }
        summary_payload = {
            "total_orders": len(lines),
            "total_order_value": tot_val,
            "total_billed_value": tot_billed,
            "total_pending_value": tot_pending,
            "overall_billing_pct": overall_pct,
        }
        totals_payload = {
            "grand_total": tot_val,
            "billed_value": tot_billed,
            "pending_value": tot_pending,
            "overall_billing_pct": overall_pct,
        }

        return BilledVsPendingOrdersReport(
            report_id="RPT-SO-003",
            report_name="Billed vs Pending Orders",
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            filters=filters_payload,
            summary=summary_payload,
            totals=totals_payload,
            total_orders=len(lines),
            total_order_value=tot_val,
            total_billed_value=tot_billed,
            total_pending_value=tot_pending,
            overall_billing_pct=overall_pct,
            lines=lines,
            rows=lines,
        )

    async def customer_wise_orders(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
    ) -> CustomerWiseOrdersReport:
        stmt = select(SalesOrder).where(SalesOrder.is_deleted == False)
        stmt = self._so_tenant_filter(stmt)
        if from_date:
            stmt = stmt.where(SalesOrder.date >= from_date)
        if to_date:
            stmt = stmt.where(SalesOrder.date <= to_date)
        stmt = stmt.order_by(SalesOrder.customer_name.asc())

        res = await self.db.execute(stmt)
        orders = res.scalars().all()

        cust_map: Dict[str, dict] = {}
        for o in orders:
            cname = o.customer_name or "Reliance Retail Limited"
            gstin = o.customer_gstin or ""
            qty = Decimal(str(o.total_qty or "0.0000"))
            grand = Decimal(str(o.grand_total or "0.00"))
            billed = Decimal(str(o.billed_value or "0.00"))
            pending = Decimal(str(o.pending_value or (grand - billed)))

            if cname not in cust_map:
                cust_map[cname] = {
                    "customer_name": cname,
                    "customer_gstin": gstin,
                    "order_count": 0,
                    "total_qty": Decimal("0.0000"),
                    "total_value": Decimal("0.00"),
                    "billed_value": Decimal("0.00"),
                    "pending_value": Decimal("0.00"),
                }
            entry = cust_map[cname]
            entry["order_count"] += 1
            entry["total_qty"] += qty
            entry["total_value"] += grand
            entry["billed_value"] += billed
            entry["pending_value"] += pending

        lines = []
        tot_val = Decimal("0.00")
        tot_billed = Decimal("0.00")
        tot_pending = Decimal("0.00")
        tot_orders = 0
        tot_qty = Decimal("0.0000")

        for cname, data in cust_map.items():
            cnt = data["order_count"]
            tval = data["total_value"]
            avg_val = (tval / Decimal(cnt)).quantize(Decimal("0.01")) if cnt > 0 else Decimal("0.00")
            tot_val += tval
            tot_billed += data["billed_value"]
            tot_pending += data["pending_value"]
            tot_orders += cnt
            tot_qty += data["total_qty"]

            lines.append(CustomerWiseOrderLine(
                customer_name=cname,
                customer_gstin=data["customer_gstin"],
                order_count=cnt,
                total_qty=data["total_qty"],
                total_value=tval,
                billed_value=data["billed_value"],
                pending_value=data["pending_value"],
                avg_order_value=avg_val,
            ))

        lines.sort(key=lambda x: x.total_value, reverse=True)

        filters_payload = {
            "company_id": self.tenant.company_id if self.tenant else None,
            "branch_id": self.tenant.branch_id if self.tenant else None,
            "from_date": str(from_date) if from_date else None,
            "to_date": str(to_date) if to_date else None,
        }
        summary_payload = {
            "total_customers": len(lines),
            "total_orders": tot_orders,
            "total_value": tot_val,
            "total_billed_value": tot_billed,
            "total_pending_value": tot_pending,
        }
        totals_payload = {
            "order_count": tot_orders,
            "total_qty": tot_qty,
            "total_value": tot_val,
            "billed_value": tot_billed,
            "pending_value": tot_pending,
        }

        return CustomerWiseOrdersReport(
            report_id="RPT-SO-004",
            report_name="Customer-wise Orders",
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            filters=filters_payload,
            summary=summary_payload,
            totals=totals_payload,
            total_customers=len(lines),
            total_orders=tot_orders,
            total_value=tot_val,
            total_billed_value=tot_billed,
            total_pending_value=tot_pending,
            lines=lines,
            rows=lines,
        )

    async def product_wise_ordered_qty(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        product_id: Optional[str] = None,
    ) -> ProductWiseOrderedQuantityReport:
        stmt = (
            select(SalesOrderItem, SalesOrder)
            .join(SalesOrder, SalesOrderItem.order_id == SalesOrder.id)
            .where(SalesOrder.is_deleted == False)
        )
        if self.tenant and self.tenant.company_id:
            stmt = stmt.where((SalesOrder.company_id == self.tenant.company_id) | (SalesOrder.company_id.is_(None)))
        if from_date:
            stmt = stmt.where(SalesOrder.date >= from_date)
        if to_date:
            stmt = stmt.where(SalesOrder.date <= to_date)
        if product_id:
            stmt = stmt.where(
                (SalesOrderItem.product_id == product_id) |
                (SalesOrderItem.variant_id == product_id) |
                (SalesOrderItem.item_id == product_id) |
                (SalesOrderItem.article_no == product_id) |
                (SalesOrderItem.code == product_id)
            )

        res = await self.db.execute(stmt)
        rows_db = res.all()

        prod_map: Dict[str, dict] = {}
        for item, order in rows_db:
            key = f"{item.variant_id or item.article_no or item.code}_{item.vendor_style or ''}_{item.color or ''}_{item.size or ''}"
            qty = Decimal(str(item.quantity or "0.0000"))
            val = Decimal(str(item.total_amount or "0.00"))
            cost = Decimal(str(item.price or "0.00"))

            # Calculate item-level billing ratio based on parent order
            ord_total_qty = Decimal(str(order.total_qty or "0.0000"))
            ord_billed_qty = Decimal(str(order.billed_qty or "0.0000"))
            ratio = (ord_billed_qty / ord_total_qty) if ord_total_qty > 0 else Decimal("0.00")
            item_billed = (qty * ratio).quantize(Decimal("0.0001"))
            item_pending = qty - item_billed

            if key not in prod_map:
                prod_map[key] = {
                    "product_id": item.product_id,
                    "item_id": getattr(item, "item_id", None),
                    "variant_id": getattr(item, "variant_id", None),
                    "article_no": item.article_no or item.code,
                    "vendor_style": item.vendor_style or item.code,
                    "name": item.name,
                    "color": item.color,
                    "size": item.size,
                    "uom": item.uom or "EA",
                    "ordered_qty": Decimal("0.0000"),
                    "billed_qty": Decimal("0.0000"),
                    "pending_qty": Decimal("0.0000"),
                    "total_value": Decimal("0.00"),
                    "costs": [],
                    "order_ids": set(),
                }
            entry = prod_map[key]
            entry["ordered_qty"] += qty
            entry["billed_qty"] += item_billed
            entry["pending_qty"] += item_pending
            entry["total_value"] += val
            entry["costs"].append(cost)
            entry["order_ids"].add(order.id)

        lines = []
        tot_qty = Decimal("0.0000")
        tot_billed_qty = Decimal("0.0000")
        tot_pending_qty = Decimal("0.0000")
        tot_val = Decimal("0.00")

        for key, d in prod_map.items():
            tot_qty += d["ordered_qty"]
            tot_billed_qty += d["billed_qty"]
            tot_pending_qty += d["pending_qty"]
            tot_val += d["total_value"]
            avg_c = (sum(d["costs"]) / Decimal(len(d["costs"]))).quantize(Decimal("0.01")) if d["costs"] else Decimal("0.00")

            lines.append(ProductWiseOrderedQuantityLine(
                product_id=d["product_id"],
                item_id=d.get("item_id"),
                variant_id=d.get("variant_id"),
                article_no=d["article_no"],
                vendor_style=d["vendor_style"],
                name=d["name"],
                color=d["color"],
                size=d["size"],
                uom=d["uom"],
                ordered_qty=d["ordered_qty"],
                billed_qty=d["billed_qty"],
                pending_qty=d["pending_qty"],
                avg_cost=avg_c,
                total_value=d["total_value"],
                order_count=len(d["order_ids"]),
            ))

        lines.sort(key=lambda x: x.ordered_qty, reverse=True)

        filters_payload = {
            "company_id": self.tenant.company_id if self.tenant else None,
            "branch_id": self.tenant.branch_id if self.tenant else None,
            "from_date": str(from_date) if from_date else None,
            "to_date": str(to_date) if to_date else None,
            "product_id": product_id,
        }
        summary_payload = {
            "total_products": len(lines),
            "total_ordered_qty": tot_qty,
            "total_billed_qty": tot_billed_qty,
            "total_pending_qty": tot_pending_qty,
            "total_value": tot_val,
        }
        totals_payload = {
            "ordered_qty": tot_qty,
            "billed_qty": tot_billed_qty,
            "pending_qty": tot_pending_qty,
            "total_value": tot_val,
        }

        return ProductWiseOrderedQuantityReport(
            report_id="RPT-SO-005",
            report_name="Product-wise Ordered Quantity",
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            filters=filters_payload,
            summary=summary_payload,
            totals=totals_payload,
            total_products=len(lines),
            total_ordered_qty=tot_qty,
            total_value=tot_val,
            lines=lines,
            rows=lines,
        )

    async def order_fulfillment_status(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
    ) -> OrderFulfillmentStatusReport:
        summary_rep = await self.sales_order_summary(from_date=from_date, to_date=to_date)
        
        group_map: Dict[str, dict] = {}
        for l in summary_rep.lines:
            st = l.fulfillment_status
            if st not in group_map:
                group_map[st] = {
                    "status": st,
                    "order_count": 0,
                    "total_qty": Decimal("0.0000"),
                    "total_value": Decimal("0.00"),
                    "billed_value": Decimal("0.00"),
                    "pending_value": Decimal("0.00"),
                }
            g = group_map[st]
            g["order_count"] += 1
            g["total_qty"] += l.total_qty
            g["total_value"] += l.grand_total
            g["billed_value"] += l.billed_value
            g["pending_value"] += l.pending_value

        groups = [
            OrderFulfillmentStatusGroup(
                status=g["status"],
                order_count=g["order_count"],
                total_qty=g["total_qty"],
                total_value=g["total_value"],
                billed_value=g["billed_value"],
                pending_value=g["pending_value"],
            )
            for g in group_map.values()
        ]

        filters_payload = {
            "company_id": self.tenant.company_id if self.tenant else None,
            "branch_id": self.tenant.branch_id if self.tenant else None,
            "from_date": str(from_date) if from_date else None,
            "to_date": str(to_date) if to_date else None,
        }
        summary_payload = {
            "total_orders": summary_rep.total_orders,
            "total_value": summary_rep.total_order_value,
            "groups_count": len(groups),
        }
        totals_payload = {
            "order_count": summary_rep.total_orders,
            "total_qty": summary_rep.total_ordered_qty,
            "total_value": summary_rep.total_order_value,
            "billed_value": summary_rep.total_billed_value,
            "pending_value": summary_rep.total_pending_value,
        }

        return OrderFulfillmentStatusReport(
            report_id="RPT-SO-006",
            report_name="Order Fulfillment Status",
            from_date=str(from_date or ""),
            to_date=str(to_date or ""),
            generated_at=datetime.now(timezone.utc).isoformat(),
            filters=filters_payload,
            summary=summary_payload,
            totals=totals_payload,
            total_orders=summary_rep.total_orders,
            total_value=summary_rep.total_order_value,
            groups=groups,
            lines=summary_rep.lines,
            rows=summary_rep.lines,
        )
