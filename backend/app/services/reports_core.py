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


class ReportsCoreMixin:

    def __init__(self, db: AsyncSession, tenant: TenantContext):
        self.db = db
        self.tenant = tenant

    async def stock_valuation(self, limit: Optional[int] = None, offset: int = 0) -> StockValuationReport:
        stmt = select(
            Product.id,
            Product.item_id,
            Product.item_variant_id,
            Product.variant_id,
            Product.code,
            Product.name,
            Product.cost_price,
        ).where(
            Product.is_deleted == False,
            Product.is_active == True,
        )
        if self.tenant and self.tenant.company_id:
            stmt = stmt.where(Product.company_id == self.tenant.company_id)
        stmt = stmt.order_by(Product.name)
        rows = (await self.db.execute(stmt)).all()
        stock_balances = (
            await get_authoritative_stock_by_product(
                self.db,
                self.tenant.company_id,
                branch_id=self.tenant.branch_id,
            )
            if self.tenant and self.tenant.company_id
            else {}
        )

        total_items = len(rows)
        total_value = Decimal("0.00")
        for r in rows:
            stock = stock_balances.get(r.id, Decimal("0"))
            cost_price = Decimal(str(r.cost_price or "0"))
            total_value += (stock * cost_price).quantize(Decimal("0.01"))

        sliced_rows = rows[offset:offset + limit] if limit is not None else (rows[offset:] if offset else rows)
        lines = []
        for r in sliced_rows:
            stock = stock_balances.get(r.id, Decimal("0"))
            cost_price = Decimal(str(r.cost_price or "0"))
            value = (stock * cost_price).quantize(Decimal("0.01"))
            lines.append(StockValuationLine(
                product_id=r.id,
                item_id=r.item_id,
                variant_id=r.item_variant_id or (str(r.variant_id) if r.variant_id is not None else None),
                code=r.code,
                name=r.name,
                stock=stock,
                cost_price=cost_price,
                stock_value=value,
            ))

        return StockValuationReport(
            generated_at=datetime.now(timezone.utc).isoformat(),
            total_items=total_items,
            total_value=total_value.quantize(Decimal("0.01")),
            lines=lines,
        )

    async def daily_sales(self, report_date: Optional[date] = None) -> DailySalesSummary:
        stmt = select(SalesInvoice).where(
            SalesInvoice.is_deleted == False,
            or_(SalesInvoice.status.is_(None), func.upper(SalesInvoice.status) != "CANCELLED"),
        )
        if report_date:
            stmt = stmt.where(SalesInvoice.date == report_date)

        if self.tenant and self.tenant.company_id:
            stmt = stmt.where(SalesInvoice.company_id == self.tenant.company_id)

        if self.tenant and self.tenant.branch_id:
            branch_ids = [self.tenant.branch_id]
            if self.tenant.branch_id in {"MAIN", "BR-001", "BR-MAIN-001"}:
                branch_ids = ["MAIN", "BR-001", "BR-MAIN-001"]
            stmt = stmt.where(SalesInvoice.branch_id.in_(branch_ids))

        res = await self.db.execute(stmt)
        invoices = res.scalars().all()

        total_sales = Decimal("0.00")
        tax_total = Decimal("0.00")
        cash_sales = Decimal("0.00")
        card_sales = Decimal("0.00")
        upi_sales = Decimal("0.00")
        credit_sales = Decimal("0.00")

        for inv in invoices:
            net = Decimal(str(getattr(inv, "net_amount", None) or getattr(inv, "total_amount", None) or getattr(inv, "grand_total", None) or "0"))
            total_sales += net
            tax_total += Decimal(str(getattr(inv, "tax_total", None) or "0"))

            pm = (inv.payment_mode or "").upper()
            if "CASH" in pm:
                cash_sales += net
            elif "CARD" in pm:
                card_sales += net
            elif "UPI" in pm:
                upi_sales += net
            elif "CREDIT" in pm:
                credit_sales += net
            else:
                cash_sales += net

        return DailySalesSummary(
            report_date=report_date or date.today(),
            total_invoices=len(invoices),
            total_sales=total_sales,
            tax_total=tax_total,
            cash_sales=cash_sales,
            card_sales=card_sales,
            upi_sales=upi_sales,
            credit_sales=credit_sales,
            shift_breakdown=[],
        )

    async def supplier_ledger(self, supplier_id: str) -> SupplierLedger:
        sup_res = await self.db.execute(
            select(Supplier).where(
                Supplier.id         == supplier_id,
                Supplier.company_id == self.tenant.company_id,
            )
        )
        supplier = sup_res.scalar_one_or_none()
        if not supplier:
            raise HTTPException(status_code=404, detail="Supplier not found")

        po_res = await self.db.execute(
            select(PurchaseReceipt).where(
                PurchaseReceipt.supplier_id == supplier_id,
                PurchaseReceipt.company_id  == self.tenant.company_id,
            )
        )
        receipts = po_res.scalars().all()

        pay_res = await self.db.execute(
            select(SupplierPayment).where(
                SupplierPayment.supplier_id == supplier_id,
                SupplierPayment.company_id  == self.tenant.company_id,
            )
        )
        payments = pay_res.scalars().all()

        entries = []
        for r in receipts:
            amt = float(getattr(r, "total_amount", None) or getattr(r, "grand_total", 0.0) or 0.0)
            entries.append({
                "date": str(getattr(r, "receipt_date", None) or getattr(r, "created_at", "")),
                "type": "PURCHASE",
                "reference": getattr(r, "receipt_number", None) or getattr(r, "receipt_no", "") or r.id,
                "debit": amt,
                "credit": 0.0,
            })
        for p in payments:
            amt = float(getattr(p, "amount", 0.0) or 0.0)
            entries.append({
                "date": str(getattr(p, "payment_date", None) or getattr(p, "created_at", "")),
                "type": "PAYMENT",
                "reference": getattr(p, "payment_number", None) or getattr(p, "payment_no", "") or p.id,
                "debit": 0.0,
                "credit": amt,
            })

        entries.sort(key=lambda x: x["date"])

        running_balance = Decimal("0.00")
        total_purchased = Decimal("0.00")
        total_paid = Decimal("0.00")
        typed_entries = []
        for e in entries:
            deb = Decimal(str(e["debit"]))
            cred = Decimal(str(e["credit"]))
            total_purchased += deb
            total_paid += cred
            running_balance += deb - cred
            typed_entries.append(SupplierLedgerEntry(
                entry_type=e["type"],
                date=e["date"],
                reference=e["reference"],
                amount=deb if deb > 0 else cred,
                balance_after=running_balance,
            ))

        return SupplierLedger(
            supplier_id=supplier.id,
            supplier_name=supplier.name,
            opening_balance=Decimal("0.00"),
            total_purchased=total_purchased,
            total_paid=total_paid,
            closing_balance=running_balance,
            entries=typed_entries,
        )

    async def purchase_summary(self, from_date: Optional[date] = None, to_date: Optional[date] = None) -> List[PurchaseSummaryLine]:
        suppliers = (
            await self.db.execute(
                select(
                    Supplier.id,
                    Supplier.name,
                    Supplier.code,
                    Supplier.outstanding,
                ).where(
                    Supplier.company_id == self.tenant.company_id,
                    Supplier.is_deleted == False,
                )
            )
        ).all()
        if not suppliers:
            return []

        po_rows = (
            await self.db.execute(
                select(
                    PurchaseOrder.supplier_id,
                    func.count(PurchaseOrder.id).label("po_count"),
                    func.coalesce(func.sum(PurchaseOrder.grand_total), 0).label("total_ordered"),
                )
                .where(
                    PurchaseOrder.company_id == self.tenant.company_id,
                    PurchaseOrder.is_deleted == False,
                    *self._datetime_conditions(PurchaseOrder, from_date, to_date),
                )
                .group_by(PurchaseOrder.supplier_id)
            )
        ).all()
        po_map = {r.supplier_id: (int(r.po_count or 0), Decimal(str(r.total_ordered or "0.00"))) for r in po_rows}

        grn_rows = (
            await self.db.execute(
                select(
                    PurchaseReceipt.supplier_id,
                    func.count(PurchaseReceipt.id).label("grn_count"),
                    func.coalesce(func.sum(PurchaseReceipt.grand_total), 0).label("total_received"),
                )
                .where(
                    PurchaseReceipt.company_id == self.tenant.company_id,
                    PurchaseReceipt.is_deleted == False,
                    *self._datetime_conditions(PurchaseReceipt, from_date, to_date),
                )
                .group_by(PurchaseReceipt.supplier_id)
            )
        ).all()
        grn_map = {r.supplier_id: (int(r.grn_count or 0), Decimal(str(r.total_received or "0.00"))) for r in grn_rows}

        result = []
        for sup in suppliers:
            po_count, total_ordered = po_map.get(sup.id, (0, Decimal("0.00")))
            grn_count, total_received = grn_map.get(sup.id, (0, Decimal("0.00")))
            result.append(PurchaseSummaryLine(
                supplier_id=sup.id,
                supplier_name=sup.name,
                supplier_code=sup.code or "",
                po_count=po_count,
                grn_count=grn_count,
                total_ordered=total_ordered,
                total_received=total_received,
                ordered_amount=total_ordered,
                received_amount=total_received,
                outstanding=Decimal(str(sup.outstanding or "0.00")),
            ))
        return result

    async def purchase_inward_register(
        self,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        supplier_id: Optional[str] = None,
        branch_id: Optional[str] = None,
    ):
        """RPT-PUR-001 -- Purchase Inward Register (GRN Detailed Line Items)."""
        import re
        from ..schemas.reports import PurchaseInwardItemLine, PurchaseInwardRegisterReport

        stmt = (
            select(PurchaseReceipt, PurchaseReceiptItem, Supplier)
            .join(PurchaseReceiptItem, PurchaseReceiptItem.receipt_id == PurchaseReceipt.id)
            .outerjoin(Supplier, Supplier.id == PurchaseReceipt.supplier_id)
            .where(
                PurchaseReceipt.is_deleted == False,
                PurchaseReceiptItem.is_deleted == False,
            )
        )
        stmt = self._tenant_filter(stmt, PurchaseReceipt)
        if from_date:
            stmt = stmt.where(cast(PurchaseReceipt.created_at, Date) >= from_date)
        if to_date:
            stmt = stmt.where(cast(PurchaseReceipt.created_at, Date) <= to_date)
        if supplier_id:
            stmt = stmt.where(PurchaseReceipt.supplier_id == supplier_id)
        if branch_id and branch_id not in ("ALL_STORES", "ALL"):
            stmt = stmt.where(PurchaseReceipt.branch_id == branch_id)

        stmt = stmt.order_by(PurchaseReceipt.created_at.desc(), PurchaseReceipt.id, PurchaseReceiptItem.id)

        res = await self.db.execute(stmt)
        rows = res.all()

        lines: List[PurchaseInwardItemLine] = []
        unique_grns = set()
        total_qty = Decimal("0.00")
        total_taxable = Decimal("0.00")
        total_tax = Decimal("0.00")
        total_landed = Decimal("0.00")

        for pr, pri, sup in rows:
            unique_grns.add(pr.id)
            qty = Decimal(str(getattr(pri, "quantity_received", 0) or 0))
            cost = Decimal(str(getattr(pri, "cost_price", 0) or 0))
            gst = Decimal(str(getattr(pri, "gst_rate", 5.00) or 5.00))
            tax = Decimal(str(getattr(pri, "tax_amount", 0) or 0))
            line_tot = Decimal(str(getattr(pri, "line_total", 0) or (qty * cost + tax)))
            taxable = qty * cost

            total_qty += qty
            total_taxable += taxable
            total_tax += tax
            total_landed += line_tot

            sup_name = (sup.name if sup else None) or "Direct Vendor"
            sup_code = (sup.code if sup else None) or ""

            pr_notes = pr.notes or ""
            del_m = re.search(r"Delivery:\s*([^,|\]]+)", pr_notes, re.IGNORECASE)
            fr_m = re.search(r"Freight Terms:\s*([^,|\]]+)", pr_notes, re.IGNORECASE)
            transp_m = re.search(r"Transporter:\s*([^,|\]]+)", pr_notes, re.IGNORECASE)
            lr_m = re.search(r"LR:\s*([^,|\]]+)", pr_notes, re.IGNORECASE)
            coll_m = re.search(r"Collection:\s*([^,|\]]+)", pr_notes, re.IGNORECASE)

            delivery_terms = del_m.group(1).strip() if del_m else None
            freight_terms = fr_m.group(1).strip() if fr_m else None
            transporter_name = transp_m.group(1).strip() if transp_m else None
            lr_number = lr_m.group(1).strip() if lr_m else None
            collection_type = coll_m.group(1).strip() if coll_m else None

            lines.append(
                PurchaseInwardItemLine(
                    receipt_id=pr.id,
                    receipt_no=pr.receipt_no,
                    receipt_date=pr.created_at.strftime("%Y-%m-%d") if pr.created_at else "",
                    supplier_id=pr.supplier_id or "",
                    supplier_name=sup_name,
                    supplier_code=sup_code,
                    order_no=getattr(pri, "purchase_order_no", None) or pr.order_id or "",
                    product_id=pri.product_id,
                    product_code=pri.code or "",
                    product_name=pri.name or "",
                    barcode=getattr(pri, "barcode", None) or getattr(pri, "batch_no", "") or "",
                    batch_no=getattr(pri, "batch_no", "") or "",
                    quantity_received=qty,
                    cost_price=cost,
                    gst_rate=gst,
                    tax_amount=tax,
                    line_total=line_tot,
                    status=pr.status or "RECEIVED",
                    warehouse_id=pr.warehouse_id,
                    branch_id=pr.branch_id,
                    delivery_terms=delivery_terms,
                    freight_terms=freight_terms,
                    transporter_name=transporter_name,
                    lr_number=lr_number,
                    collection_type=collection_type,
                )
            )

        return PurchaseInwardRegisterReport(
            generated_at=datetime.now(timezone.utc).isoformat(),
            from_date=str(from_date) if from_date else None,
            to_date=str(to_date) if to_date else None,
            total_grns=len(unique_grns),
            total_qty=total_qty,
            total_taxable=total_taxable,
            total_tax=total_tax,
            total_landed=total_landed,
            lines=lines,
        )


    # ──────────────────────────────────────────────────────────────
    # 5. Profitability Waterfall Report
    # ──────────────────────────────────────────────────────────────
    async def profitability_report(self, cost_basis: str = "WAC") -> Dict[str, Any]:
        res = await self.db.execute(select(InvoiceProfitabilityLedger))
        ledgers = res.scalars().all()
        total_gross = sum(float(l.gross_sales_amount or 0) for l in ledgers)
        total_cogs = sum(float(l.total_cogs or 0) for l in ledgers)
        total_net_contrib = sum(float(l.net_contribution or 0) for l in ledgers)

        return {
            "cost_basis_selected": cost_basis,
            "total_invoices_analyzed": len(ledgers),
            "total_gross_sales": total_gross,
            "total_cogs": total_cogs,
            "total_net_contribution": total_net_contrib,
            "net_margin_percent": (total_net_contrib / total_gross * 100.0) if total_gross > 0 else 0.0,
            "ledgers": ledgers
        }

    # ──────────────────────────────────────────────────────────────
    # 6. Report Schedules
    # ──────────────────────────────────────────────────────────────
    async def list_schedules(self) -> List[ReportSchedule]:
        res = await self.db.execute(
            select(ReportSchedule).where(
                ReportSchedule.company_id == self.tenant.company_id,
                ReportSchedule.is_deleted == False,
            ).order_by(ReportSchedule.created_at.desc())
        )
        return res.scalars().all()

    async def create_schedule(self, payload: Any, created_by_id: str) -> ReportSchedule:
        import uuid
        cron_expr = getattr(payload, "cron_expression", None)
        if not cron_expr and getattr(payload, "frequency", None):
            freq = payload.frequency.upper()
            exec_time = getattr(payload, "execution_time", "08:00") or "08:00"
            try:
                hour, minute = exec_time.split(":")
                hour_i = int(hour)
                min_i = int(minute)
            except Exception:
                hour_i, min_i = 8, 0
            if freq == "DAILY":
                cron_expr = f"{min_i} {hour_i} * * *"
            elif freq == "WEEKLY":
                cron_expr = f"{min_i} {hour_i} * * 1"
            elif freq == "MONTHLY":
                cron_expr = f"{min_i} {hour_i} 1 * *"

        sched = ReportSchedule(
            id=f"SCH-{uuid.uuid4().hex[:12].upper()}",
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            schedule_name=payload.report_name,
            report_code=payload.report_id,
            report_id=payload.report_id,
            report_name=payload.report_name,
            frequency=payload.frequency,
            execution_time=getattr(payload, "execution_time", "08:00"),
            delivery_format=payload.delivery_format,
            delivery_channel=payload.delivery_channel,
            delivery_target=payload.delivery_target,
            cron_expression=cron_expr,
            created_by_id=created_by_id,
        )
        self.db.add(sched)
        await self.db.commit()
        await self.db.refresh(sched)
        return sched

    async def delete_schedule(self, schedule_id: str) -> None:
        res = await self.db.execute(
            select(ReportSchedule).where(
                ReportSchedule.id == schedule_id,
                ReportSchedule.company_id == self.tenant.company_id,
            )
        )
        sched = res.scalar_one_or_none()
        if not sched:
            raise HTTPException(status_code=404, detail="Report schedule not found")
        sched.is_deleted = True
        sched.is_active = False
        self.db.add(sched)
        await self.db.commit()


    def _date_filter(self, stmt, model, from_date, to_date):
        if from_date:
            stmt = stmt.where(model.date >= from_date)
        if to_date:
            stmt = stmt.where(model.date <= to_date)
        return stmt

    @staticmethod
    def _datetime_conditions(model, from_date, to_date):
        conditions = []
        if from_date:
            conditions.append(model.created_at >= datetime.combine(from_date, datetime.min.time()))
        if to_date:
            conditions.append(model.created_at < datetime.combine(to_date + timedelta(days=1), datetime.min.time()))
        return conditions

    @staticmethod
    def _completed_invoice_filter():
        from sqlalchemy import func
        return or_(
            SalesInvoice.status.is_(None),
            func.upper(SalesInvoice.status).notin_(('DRAFT', 'HOLD', 'CANCELLED')),
        )

    def _tenant_filter(self, stmt, model):
        if self.tenant and self.tenant.company_id:
            stmt = stmt.where(model.company_id == self.tenant.company_id)
        if self.tenant and self.tenant.branch_id:
            branch_ids = [self.tenant.branch_id]
            if self.tenant.branch_id in {"MAIN", "BR-001", "BR-MAIN-001"}:
                branch_ids = ["MAIN", "BR-001", "BR-MAIN-001"]
            stmt = stmt.where(model.branch_id.in_(branch_ids))
        return stmt
