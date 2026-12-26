"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.70.34
Created      : 2026-07-11
Modified     : 2026-10-16
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import uuid
import logging
from typing import List, Optional, Dict, Any
from decimal import Decimal
from datetime import datetime, timezone, date
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import delete, func, or_, String
from sqlalchemy.orm import selectinload
from sqlalchemy.exc import IntegrityError
from fastapi import HTTPException

from ..models.sales import (
    SalesInvoice, SalesInvoiceItem,
    SalesQuotation, SalesQuotationItem,
    SalesOrder, SalesOrderItem, SalesOrderInvoiceAllocation,
    SalesOrderReservation, SalesOrderAdvanceReceipt,
    SalesReturn, SalesReturnItem,
    CreditNote,
)
from ..models.inventory import Product, StockMovement
from ..models.tenant import Company, Branch
from ..models.crm import Customer, CustomerCreditLedgerEntry
from ..models.payment_ledger import PaymentTransaction
from ..core.gst_engine import (
    GST_STATE_CODES,
    round_currency,
)
from ..schemas.sales import (
    SalesInvoiceCreate,
    SalesInvoiceUpdate,
    SalesQuotationCreate,
    SalesQuotationUpdate,
    SalesOrderCreate,
    SalesOrderUpdate,
    SalesOrderLineActionRequest,
    SalesOrderAdvanceReceiptCreate,
    SalesReturnCreate,
    SalesReturnPreviewRequest,
    SalesReturnUpdate,
    BlindReturnPreviewRequest,
    CreditNoteRedeemRequest,
)
from .crm import CrmService
from .inventory import InventoryService
from .inventory_warehouse_resolver import InventoryWarehouseResolver
from .sales_return_policy import SalesReturnPolicyResolver
from .sales_return_refund_adapter import SalesReturnRefundAdapter
from .documents_engine import DocumentsEngine
from .compliance_audit import ComplianceAuditService
from ..api.deps import TenantContext
from .identity.engine import IdentityEngine

logger = logging.getLogger("smriti.sales")




def _integrity_error_detail(error: IntegrityError) -> str:
    """Return a safe, actionable database constraint message for API clients."""
    original = getattr(error, "orig", error)
    constraint = getattr(getattr(original, "diag", None), "constraint_name", None)
    message = str(original)

    if constraint:
        return f"Invoice could not be saved because database constraint '{constraint}' was violated. Refresh the customer/location selections and document number, then retry."
    return f"Invoice could not be saved because of a database integrity conflict: {message}"


_ACTIVE_RETURN_STATUSES = (
    "approved",
    "processed",
    "completed",
    "submitted",
    "draft",
    "confirmed",
    "active",
)


def _resolve_invoice_line_charge_totals(
    orig_invoice: SalesInvoice,
) -> Dict[str, tuple[Decimal, Decimal]]:
    """
    Determine authoritative charged (line_total, line_tax) per SalesInvoiceItem.
    Apportions negative invoice-level deltas (post-tax deductions or negative round-off)
    and positive rounding adjustments proportionally across positive lines so cumulative
    full returns match orig_invoice.grand_total.
    """
    items = list(orig_invoice.items or [])
    raw_totals: Dict[str, Decimal] = {}
    raw_taxes: Dict[str, Decimal] = {}
    for item in items:
        key = str(item.id)
        raw_total_attr = getattr(item, "total_amount", None)
        if raw_total_attr is not None:
            raw_tot = Decimal(str(raw_total_attr))
        else:
            raw_tot = round_currency(
                Decimal(str(item.quantity or 0)) * Decimal(str(item.price or 0))
                + Decimal(str(getattr(item, "tax_amount", 0) or 0))
            )
        raw_totals[key] = raw_tot
        raw_taxes[key] = max(Decimal("0.00"), Decimal(str(getattr(item, "tax_amount", 0) or 0)))

    lines_sum = sum(raw_totals.values(), Decimal("0.00"))
    inv_grand = (
        Decimal(str(orig_invoice.grand_total))
        if orig_invoice.grand_total is not None
        else lines_sum
    )
    inv_delta = inv_grand - lines_sum
    round_off = Decimal(str(getattr(orig_invoice, "rounding_amount", None) or 0))

    apportion_delta = Decimal("0.00")
    if inv_delta < Decimal("0.00"):
        apportion_delta = inv_delta
    elif inv_delta > Decimal("0.00") and round_off > Decimal("0.00"):
        apportion_delta = min(inv_delta, round_off)

    eligible_keys = [k for k, v in raw_totals.items() if v > Decimal("0.00")]
    eligible_sum = sum((raw_totals[k] for k in eligible_keys), Decimal("0.00"))

    adjustments: Dict[str, Decimal] = {k: Decimal("0.00") for k in raw_totals}
    if apportion_delta != Decimal("0.00") and eligible_keys and eligible_sum > Decimal("0.00"):
        allocated = Decimal("0.00")
        for idx, key in enumerate(eligible_keys):
            if idx == len(eligible_keys) - 1:
                adj = apportion_delta - allocated
            else:
                adj = round_currency(apportion_delta * raw_totals[key] / eligible_sum)
                allocated += adj
            adjustments[key] = adj

    resolved: Dict[str, tuple[Decimal, Decimal]] = {}
    for key, raw_tot in raw_totals.items():
        eff_total = max(Decimal("0.00"), raw_tot + adjustments[key])
        eff_tax = max(Decimal("0.00"), min(eff_total, raw_taxes[key]))
        resolved[key] = (eff_total, eff_tax)
    return resolved


class SalesService:
    def __init__(self, db: AsyncSession, tenant_ctx: TenantContext, control_db: Optional[AsyncSession] = None):
        self.db = db
        self.tenant_ctx = tenant_ctx
        self.control_db = control_db
        self.crm_service = CrmService(db, tenant_ctx)
        self.inventory_service = InventoryService(db, tenant_ctx)
        self.sales_return_policy_resolver = SalesReturnPolicyResolver(control_db=control_db, company_db=db)


    # ??????????????????????????????????????????????????????????????
    # Sales Invoice
    # ??????????????????????????????????????????????????????????????

    async def create_sales_invoice(
        self,
        invoice_in: SalesInvoiceCreate,
        idempotency_key: Optional[str] = None,
        commit: bool = True,
        authorized_credit_override: bool = False,
        credit_override_actor: Optional[str] = None,
        authorized_transaction_mode_change: bool = False,
        authorized_price_override: bool = False,
        authorized_discount_override: bool = False,
        authorized_adjustment_override: bool = False,
        source_billing_authorized: bool = False,
        verified_override_action: Optional[str] = None,
    ) -> SalesInvoice:
        """
        Delegates to CanonicalSalesPostingWriter as the sole authoritative transactional writer.
        This method serves as a canonical ingress adapter for SalesInvoiceCreate payloads.
        """
        from .sales_invoice_ingress import create_sales_invoice_via_canonical
        return await create_sales_invoice_via_canonical(
            self.db,
            self.tenant_ctx,
            invoice_in,
            idempotency_key=idempotency_key,
            commit=commit,
            authorized_credit_override=authorized_credit_override,
            credit_override_actor=credit_override_actor,
            authorized_transaction_mode_change=authorized_transaction_mode_change,
            authorized_price_override=authorized_price_override,
            authorized_discount_override=authorized_discount_override,
            authorized_adjustment_override=authorized_adjustment_override,
            source_billing_authorized=source_billing_authorized,
            verified_override_action=verified_override_action,
        )


    async def post_pos_transaction(
        self,
        invoice_in: SalesInvoiceCreate,
        shift_id: str,
        payment_request=None,
        payment_mode: Optional[str] = None,
        commit: bool = True,
    ) -> SalesInvoice:
        """Compose POS invoice, stock, outbox, and optional payment in one unit of work."""
        invoice = await self.create_sales_invoice(
            invoice_in,
            idempotency_key=invoice_in.invoice_no,
            commit=False,
        )
        invoice.shift_id = shift_id
        await self.db.flush()

        if payment_request is None and (payment_mode or "CASH").upper() != "CREDIT":
            from ..schemas.payments import PaymentTenderItem, ProcessPaymentRequest
            payment_request = ProcessPaymentRequest(
                reference_doc_type="POS_BILL",
                reference_doc_id=invoice.id,
                party_id=invoice.customer_id,
                tenders=[PaymentTenderItem(
                    tender_type=(payment_mode or "CASH").upper(),
                    amount=float(invoice.grand_total),
                )],
                idempotency_key=f"POS-PAY-{invoice.id}",
                branch_id=self.tenant_ctx.branch_id,
                auto_allocate=True,
            )

        if payment_request is not None:
            from .payments_engine import PaymentsEngine
            await PaymentsEngine.process_payment(
                session=self.db,
                company_id=self.tenant_ctx.company_id,
                req=payment_request,
                created_by=getattr(self.tenant_ctx, "user_id", None),
                commit=False,
            )

        if commit:
            await self.db.commit()
        else:
            await self.db.flush()

        result = await self.db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(
                SalesInvoice.id == invoice.id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.branch_id == invoice.branch_id,
            )
        )
        return result.scalars().first()

    # ??????????????????????????????????????????????????????????????
    # Sales Quotation
    # ??????????????????????????????????????????????????????????????

    async def create_sales_quotation(self, q_in: SalesQuotationCreate) -> SalesQuotation:
        existing = await self.db.execute(
            select(SalesQuotation).filter(
                SalesQuotation.quotation_no == q_in.quotation_no,
                SalesQuotation.is_deleted == False,
                SalesQuotation.company_id == self.tenant_ctx.company_id,
                SalesQuotation.branch_id == self.tenant_ctx.branch_id
            )
        )
        if existing.scalars().first():
            raise HTTPException(status_code=400, detail="Sales quotation with this quotation number already exists")

        tax_total = Decimal("0.00")
        grand_total = Decimal("0.00")
        q_items = []

        for item in q_in.items:
            gst_rate = item.gst_rate
            item_tax = (item.quantity * item.price * (gst_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
            item_total = (item.quantity * item.price + item_tax).quantize(Decimal("0.01"))
            tax_total += item_tax
            grand_total += item_total

            q_items.append(SalesQuotationItem(
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
                product_id=item.product_id,
                code=item.code,
                name=item.name,
                quantity=item.quantity,
                price=item.price,
                hsn_code=item.hsn_code,
                gst_rate=item.gst_rate,
                tax_amount=item_tax,
                total_amount=item_total
            ))

        db_q = SalesQuotation(
            id=q_in.id,
            quotation_no=q_in.quotation_no,
            date=q_in.date,
            customer_name=q_in.customer_name,
            tax_total=tax_total,
            grand_total=grand_total,
            status=q_in.status,
            sales_order_id=q_in.sales_order_id,
            items=q_items,
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id
        )

        self.db.add(db_q)
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
            raise HTTPException(status_code=400, detail="Sales quotation already exists")

        # Re-fetch with eager items to avoid MissingGreenlet during response serialization
        result = await self.db.execute(
            select(SalesQuotation)
            .options(selectinload(SalesQuotation.items))
            .where(SalesQuotation.id == db_q.id)
        )
        return result.scalars().first()

    async def reserve_sales_order(self, order_id: str, idempotency_key: str) -> Dict[str, Any]:
        """Reserve barcode-keyed stock atomically for all open Sales Order lines."""
        existing = await self.db.execute(
            select(SalesOrderReservation).where(
                SalesOrderReservation.order_id == order_id,
                SalesOrderReservation.idempotency_key == idempotency_key,
                SalesOrderReservation.is_deleted == False,
            )
        )
        existing_rows = existing.scalars().all()
        if existing_rows:
            return {"status": "already_reserved", "order_id": order_id, "reservations": [row.id for row in existing_rows]}

        order_result = await self.db.execute(
            select(SalesOrder).options(selectinload(SalesOrder.items)).where(
                SalesOrder.id == order_id,
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.branch_id == self.tenant_ctx.branch_id,
                SalesOrder.is_deleted == False,
            ).with_for_update()
        )
        order = order_result.scalars().first()
        if not order:
            raise HTTPException(status_code=404, detail="Sales order not found")
        if str(order.status).lower() in {"cancelled", "completed", "closed"}:
            raise HTTPException(status_code=409, detail=f"Sales order status '{order.status}' cannot be reserved")

        reservations: List[SalesOrderReservation] = []
        for line in order.items:
            quantity = Decimal(str(line.pending_quantity or line.quantity or 0))
            if quantity <= 0 or str(line.line_status).upper() in {"CANCELLED", "CLOSED", "BILLED"}:
                continue
            product_result = await self.db.execute(
                select(Product).where(
                    Product.id == line.product_id,
                    Product.company_id == self.tenant_ctx.company_id,
                    Product.is_deleted == False,
                ).with_for_update()
            )
            product = product_result.scalars().first()
            if not product:
                await self.db.rollback()
                raise HTTPException(status_code=400, detail=f"Product for Sales Order line {line.id} was not found")
            barcode = str(product.barcode or line.ean or "").strip()
            if not barcode:
                await self.db.rollback()
                raise HTTPException(status_code=400, detail=f"Sales Order line {line.id} has no barcode")
            available = Decimal(str(product.stock or 0)) - Decimal(str(product.reserved_stock or 0))
            if available < quantity:
                await self.db.rollback()
                raise HTTPException(status_code=409, detail=f"Insufficient barcode stock for {barcode}: available {available}, requested {quantity}")
            product.reserved_stock = Decimal(str(product.reserved_stock or 0)) + quantity
            reservation = SalesOrderReservation(
                id=f"sor-{uuid.uuid4().hex[:24]}",
                order_id=order.id,
                order_item_id=line.id,
                product_id=product.id,
                barcode=barcode,
                requested_quantity=quantity,
                reserved_quantity=quantity,
                idempotency_key=idempotency_key,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
                metadata_json={"order_no": order.order_no, "po_number": order.po_number},
            )
            self.db.add(reservation)
            reservations.append(reservation)

        if not reservations:
            raise HTTPException(status_code=400, detail="Sales order has no open lines to reserve")
        order.status = "Confirmed"
        order.fulfillment_status = "RESERVED"
        await self.db.commit()
        return {"status": "reserved", "order_id": order.id, "reservations": [row.id for row in reservations]}

    async def release_sales_order_reservations(self, order_id: str, reason: str) -> Dict[str, Any]:
        """Release open barcode reservations and return stock to availability."""
        result = await self.db.execute(
            select(SalesOrderReservation).where(
                SalesOrderReservation.order_id == order_id,
                SalesOrderReservation.company_id == self.tenant_ctx.company_id,
                SalesOrderReservation.branch_id == self.tenant_ctx.branch_id,
                SalesOrderReservation.status.in_(["ACTIVE", "PARTIAL"]),
                SalesOrderReservation.is_deleted == False,
            ).with_for_update()
        )
        rows = result.scalars().all()
        released = Decimal("0.0000")
        for row in rows:
            product_result = await self.db.execute(select(Product).where(Product.id == row.product_id).with_for_update())
            product = product_result.scalars().first()
            open_quantity = max(Decimal("0.0000"), Decimal(str(row.reserved_quantity or 0)) - Decimal(str(row.released_quantity or 0)) - Decimal(str(row.consumed_quantity or 0)))
            if product and open_quantity:
                product.reserved_stock = max(Decimal("0.0000"), Decimal(str(product.reserved_stock or 0)) - open_quantity)
            row.released_quantity = Decimal(str(row.released_quantity or 0)) + open_quantity
            row.status = "RELEASED"
            row.release_reason = reason
            released += open_quantity
        await self.db.commit()
        return {"status": "released", "order_id": order_id, "reservation_count": len(rows), "released_quantity": str(released)}

    async def list_sales_quotations(self) -> List[SalesQuotation]:
        res = await self.db.execute(
            select(SalesQuotation)
            .options(selectinload(SalesQuotation.items))
            .where(
                SalesQuotation.company_id == self.tenant_ctx.company_id,
                SalesQuotation.branch_id == self.tenant_ctx.branch_id,
                SalesQuotation.is_deleted == False
            )
        )
        return res.scalars().all()

    async def get_sales_quotation(self, q_id: str) -> tuple[SalesQuotation, List[SalesQuotationItem]]:
        res = await self.db.execute(
            select(SalesQuotation)
            .options(selectinload(SalesQuotation.items))
            .where(
                SalesQuotation.id == q_id,
                SalesQuotation.company_id == self.tenant_ctx.company_id,
                SalesQuotation.branch_id == self.tenant_ctx.branch_id,
                SalesQuotation.is_deleted == False
            )
        )
        q = res.scalars().first()
        if not q:
            raise HTTPException(status_code=404, detail="Sales quotation not found")
        return q, q.items

    # ??????????????????????????????????????????????????????????????
    # Sales Order
    # ??????????????????????????????????????????????????????????????

    async def create_sales_order(self, so_in: SalesOrderCreate, idempotency_key: Optional[str] = None) -> SalesOrder:
        from .transaction_integrity_engine import TransactionIntegrityEngine
        from .sales_order_calculations import calculate_sales_order_line_amounts

        async with TransactionIntegrityEngine.guard(
            session=self.db,
            company_id=self.tenant_ctx.company_id,
            entity_type="SALES_ORDER",
            idempotency_key=idempotency_key,
            business_key=so_in.order_no,
            request_payload=so_in,
            branch_id=self.tenant_ctx.branch_id,
            user_id=getattr(self.tenant_ctx, "user_id", None),
            commit=True,
        ) as guard:
            if guard.is_replayed:
                if guard.record and guard.record.document_id:
                    res = await self.db.execute(
                        select(SalesOrder)
                        .options(
                            selectinload(SalesOrder.items),
                            selectinload(SalesOrder.allocations)
                        )
                        .where(SalesOrder.id == guard.record.document_id)
                    )
                    cached_so = res.scalars().first()
                    if cached_so:
                        return cached_so

            existing = await self.db.execute(
                select(SalesOrder).filter(
                    SalesOrder.order_no == so_in.order_no,
                    SalesOrder.is_deleted == False,
                    SalesOrder.company_id == self.tenant_ctx.company_id,
                )
            )
            if existing.scalars().first():
                raise HTTPException(
                    status_code=400,
                    detail=f"Duplicate document number: Sales order with order number '{so_in.order_no}' already exists under this tenant."
                )

            if not so_in.items:
                raise HTTPException(status_code=400, detail="Sales order must contain at least one item.")

            tax_total = Decimal("0.00")
            grand_total = Decimal("0.00")
            so_items = []

            for index, item in enumerate(so_in.items, start=1):
                item_product_id = (item.product_id or item.code or "").strip()
                item_code = (item.code or "").strip()
                item_name = (item.name or "").strip()

                if not item_product_id:
                    raise HTTPException(status_code=400, detail=f"Item {index}: product ID is required.")

                product_stmt = select(Product).filter(
                    (Product.id == item_product_id) | (Product.code == item_product_id) | (Product.code == item_code),
                    Product.is_deleted == False,
                    Product.company_id == self.tenant_ctx.company_id,
                )
                product_res = await self.db.execute(product_stmt)
                product = product_res.scalars().first()

                if not product:
                    raise HTTPException(status_code=400, detail=f"Item {index}: '{item_product_id}' was not found in the database. Please select a valid item before saving.")

                barcode = str(product.barcode or "").strip()
                if not barcode:
                    raise HTTPException(status_code=400, detail=f"Item {index}: barcode is required for inventory movement.")
                requested_barcode = str(item.ean or "").strip()
                accepted_barcodes = {barcode, *(str(value).strip() for value in (product.secondary_barcodes or []) if value)}
                if requested_barcode and requested_barcode not in accepted_barcodes:
                    raise HTTPException(
                        status_code=400,
                        detail=f"Item {index}: barcode '{requested_barcode}' does not match the selected product barcode."
                    )

                if not item_name:
                    raise HTTPException(status_code=400, detail=f"Item {index}: '{item_code or item_product_id}' was not found in the database. Please select a valid item before saving.")

                if Decimal(str(item.quantity)) <= 0:
                    raise HTTPException(status_code=400, detail=f"Item {index}: quantity must be greater than zero.")

                if Decimal(str(item.price)) < 0:
                    raise HTTPException(status_code=400, detail=f"Item {index}: price cannot be negative.")

                gst_rate = item.gst_rate if item.gst_rate != Decimal("18.00") or not product.gst_percentage else Decimal(str(product.gst_percentage))
                try:
                    discount_amount, taxable_value, item_tax, item_total = calculate_sales_order_line_amounts(
                        item.quantity,
                        item.price,
                        item.discount_percent,
                        item.discount_amount,
                        gst_rate,
                    )
                except ValueError as error:
                    raise HTTPException(status_code=400, detail=f"Item {index}: {error}") from error
                tax_total += item_tax
                grand_total += item_total

                so_items.append(SalesOrderItem(
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    product_id=product.id,
                    item_id=product.item_id,
                    variant_id=item.variant_id or product.item_variant_id,
                    code=product.code,
                    name=product.name,
                    quantity=item.quantity,
                    price=item.price,
                    discount_percent=item.discount_percent,
                    discount_amount=discount_amount,
                    hsn_code=item.hsn_code or product.hsn_code,
                    gst_rate=gst_rate,
                    tax_amount=item_tax,
                    total_amount=item_total,
                    sr_no=item.sr_no,
                    article_no=item.article_no,
                    ean=barcode,
                    vendor_style=item.vendor_style,
                    color=item.color,
                    size=item.size,
                    uom=item.uom or "EA",
                    mrp=item.mrp or product.mrp,
                    base_cost=item.base_cost,
                    taxable_value=item.taxable_value or taxable_value,
                    igst_amount=item.igst_amount,
                    cgst_amount=item.cgst_amount,
                    sgst_amount=item.sgst_amount,
                    line_total=item.line_total or item_total,
                    delivery_date=item.delivery_date,
                    site_code=item.site_code or so_in.site_code,
                    billed_quantity=item.billed_quantity,
                    pending_quantity=item.pending_quantity or item.quantity,
                    overbilled_quantity=item.overbilled_quantity,
                    line_status=item.line_status,
                    closure_reason=item.closure_reason,
                    closed_at=item.closed_at,
                    closed_by=item.closed_by,
                    measurements_json=item.measurements_json,
                    item_remarks=item.item_remarks,
                    linked_purchase_order_id=item.linked_purchase_order_id,
                ))

            if getattr(so_in, "id", None):
                tech_id = so_in.id
            else:
                tech_id, _identity_code = await IdentityEngine.allocate_internal(
                    session=self.db,
                    entity_type="SALES_ORDER",
                    tenant_id=getattr(self.tenant_ctx, "tenant_id", None),
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    purpose="ENTITY_CREATION",
                )

            db_so = SalesOrder(
                id=tech_id,
                order_no=so_in.order_no,
                date=so_in.date,
                customer_name=so_in.customer_name,
                tax_total=tax_total,
                grand_total=grand_total,
                status=so_in.status,
                source_quotation_id=so_in.source_quotation_id,
                po_number=so_in.po_number,
                po_date=so_in.po_date,
                delivery_date=so_in.delivery_date,
                trial_date=so_in.trial_date,
                site_code=so_in.site_code,
                site_name=so_in.site_name,
                delivery_address=so_in.delivery_address,
                vendor_code=so_in.vendor_code,
                customer_id=so_in.customer_id,
                customer_gstin=so_in.customer_gstin,
                salesperson_id=so_in.salesperson_id,
                remarks=so_in.remarks,
                delivery_terms=so_in.delivery_terms,
                payment_terms=so_in.payment_terms,
                basic_total=sum((item.quantity * item.price for item in so_in.items), Decimal("0.00")).quantize(Decimal("0.01")),
                is_interstate=so_in.is_interstate,
                total_qty=sum((item.quantity for item in so_in.items), Decimal("0.0000")),
                billed_qty=sum((item.billed_quantity for item in so_in.items), Decimal("0.0000")),
                billed_value=sum((item.billed_quantity * item.price for item in so_in.items), Decimal("0.00")).quantize(Decimal("0.01")),
                pending_qty=sum((item.pending_quantity or item.quantity for item in so_in.items), Decimal("0.0000")),
                pending_value=sum(((item.pending_quantity or item.quantity) * item.price for item in so_in.items), Decimal("0.00")).quantize(Decimal("0.01")),
                fulfillment_status=so_in.fulfillment_status,
                po_metadata=so_in.po_metadata or {},
                items=so_items,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
            )

            self.db.add(db_so)
            await self.db.flush()
            guard.complete(
                document_id=db_so.id,
                document_no=db_so.order_no,
                response_payload={"id": db_so.id, "order_no": db_so.order_no, "grand_total": str(grand_total)}
            )

        # Re-fetch with eager items to avoid MissingGreenlet during response serialization
        result = await self.db.execute(
            select(SalesOrder)
            .options(
                selectinload(SalesOrder.items),
                selectinload(SalesOrder.allocations),
                selectinload(SalesOrder.advances),
                selectinload(SalesOrder.reservations),
            )
            .where(SalesOrder.id == db_so.id)
        )
        return result.scalars().first()


    async def list_sales_orders(
        self,
        customer_id: Optional[str] = None,
        status: Optional[str] = None,
        search_term: Optional[str] = None,
        fulfillment_status: Optional[str] = None,
        from_date: Optional[date] = None,
        to_date: Optional[date] = None,
        skip: int = 0,
        limit: int = 1000,
        exact_customer_id: Optional[str] = None,
    ) -> List[SalesOrder]:
        stmt = (
            select(SalesOrder)
            .options(
                selectinload(SalesOrder.items),
                selectinload(SalesOrder.allocations),
                selectinload(SalesOrder.advances),
                selectinload(SalesOrder.reservations),
            )
            .where(
                SalesOrder.is_deleted == False
            )
        )
        if self.tenant_ctx and self.tenant_ctx.company_id:
            stmt = stmt.where(
                (SalesOrder.company_id == self.tenant_ctx.company_id) | (SalesOrder.company_id.is_(None))
            )
        if self.tenant_ctx and self.tenant_ctx.branch_id:
            stmt = stmt.where(
                (SalesOrder.branch_id == self.tenant_ctx.branch_id) | (SalesOrder.branch_id.is_(None))
            )
        if customer_id:
            stmt = stmt.where(
                (SalesOrder.customer_id == customer_id) | (SalesOrder.customer_name.ilike(f"%{customer_id}%"))
            )
        if exact_customer_id:
            stmt = stmt.where(SalesOrder.customer_id == exact_customer_id)
        if status:
            stmt = stmt.where(SalesOrder.status == status)
        if search_term:
            term = f"%{search_term.strip()}%"
            phone_matches = select(Customer.id).where(
                Customer.company_id == self.tenant_ctx.company_id,
                Customer.is_deleted == False,
                or_(Customer.mobile.ilike(term), Customer.name.ilike(term)),
            )
            stmt = stmt.where(or_(
                SalesOrder.order_no.ilike(term),
                SalesOrder.po_number.ilike(term),
                SalesOrder.customer_name.ilike(term),
                SalesOrder.site_code.ilike(term),
                SalesOrder.site_name.ilike(term),
                SalesOrder.customer_id.in_(phone_matches),
                func.cast(SalesOrder.date, String).ilike(term),
            ))
        if fulfillment_status:
            stmt = stmt.where(SalesOrder.fulfillment_status == fulfillment_status)
        if from_date:
            stmt = stmt.where(SalesOrder.date >= from_date)
        if to_date:
            stmt = stmt.where(SalesOrder.date <= to_date)

        stmt = stmt.order_by(SalesOrder.date.desc(), SalesOrder.created_at.desc()).offset(skip).limit(limit)
        res = await self.db.execute(stmt)
        return res.scalars().all()

    async def list_po_address_candidates(self, customer_id: str) -> List[Dict[str, Any]]:
        """Return deduplicated invoice/PO address snapshots for review before import."""
        result = await self.db.execute(
            select(SalesInvoice).where(
                SalesInvoice.customer_id == customer_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.branch_id == self.tenant_ctx.branch_id,
                SalesInvoice.is_deleted == False,
                SalesInvoice.po_reference.is_not(None),
                SalesInvoice.billing_address.is_not(None),
            ).order_by(SalesInvoice.date.desc())
        )
        candidates: Dict[str, Dict[str, Any]] = {}
        for invoice in result.scalars().all():
            address = " ".join(str(invoice.billing_address or "").split()).strip()
            if not address:
                continue
            key = address.upper()
            candidate = candidates.setdefault(key, {
                "suggested_store_code": f"PO-{str(invoice.po_reference).strip().upper()}",
                "address": address,
                "gstin": invoice.customer_gstin,
                "po_references": [],
                "invoice_numbers": [],
                "last_seen": invoice.date,
            })
            if invoice.po_reference and invoice.po_reference not in candidate["po_references"]:
                candidate["po_references"].append(invoice.po_reference)
            if invoice.invoice_no and invoice.invoice_no not in candidate["invoice_numbers"]:
                candidate["invoice_numbers"].append(invoice.invoice_no)
        return list(candidates.values())

    async def get_customer_reconciliation(self, customer_id: str) -> List[Dict[str, Any]]:
        """Return PO/Sales Order/reservation/invoice status for operational reconciliation."""
        result = await self.db.execute(
            select(SalesOrder)
            .options(selectinload(SalesOrder.items), selectinload(SalesOrder.allocations), selectinload(SalesOrder.reservations))
            .where(
                SalesOrder.customer_id == customer_id,
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.branch_id == self.tenant_ctx.branch_id,
                SalesOrder.is_deleted == False,
            )
            .order_by(SalesOrder.date.desc())
        )
        rows = []
        for order in result.scalars().all():
            active_reservations = [r for r in order.reservations if r.status in {"ACTIVE", "PARTIAL"} and not r.is_deleted]
            rows.append({
                "order_id": order.id,
                "order_no": order.order_no,
                "po_number": order.po_number,
                "date": order.date,
                "status": order.status,
                "fulfillment_status": order.fulfillment_status,
                "total_quantity": str(order.total_qty or 0),
                "billed_quantity": str(order.billed_qty or 0),
                "pending_quantity": str(order.pending_qty or 0),
                "reservation_status": "RESERVED" if active_reservations else "NOT_RESERVED",
                "reserved_quantity": str(sum((Decimal(str(r.reserved_quantity or 0)) for r in active_reservations), Decimal("0.0000"))),
                "invoice_count": len(order.allocations),
                "site_code": order.site_code,
                "customer_gstin": order.customer_gstin,
            })
        return rows

    async def get_sales_order(self, so_id: str) -> tuple[SalesOrder, List[SalesOrderItem], List[SalesOrderInvoiceAllocation]]:
        stmt = (
            select(SalesOrder)
            .options(
                selectinload(SalesOrder.items),
                selectinload(SalesOrder.allocations),
                selectinload(SalesOrder.advances),
                selectinload(SalesOrder.reservations),
            )
            .where(
                (SalesOrder.id == so_id) | (SalesOrder.order_no == so_id) | (SalesOrder.po_number == so_id),
                SalesOrder.is_deleted == False
            )
        )
        if self.tenant_ctx and self.tenant_ctx.company_id:
            stmt = stmt.where(
                (SalesOrder.company_id == self.tenant_ctx.company_id) | (SalesOrder.company_id.is_(None))
            )
        res = await self.db.execute(stmt)
        so = res.scalars().first()
        if not so:
            raise HTTPException(status_code=404, detail="Sales order not found")
        return so, list(so.items or []), list(so.allocations or [])

    async def convert_sales_order_to_invoice(
        self,
        order_id: str,
        selected_item_ids: Optional[List[str]] = None,
    ) -> SalesInvoice:
        """
        1-Click conversion of a Sales Order into an official Statutory Tax Invoice.
        Maps lines, calculates GST, generates allocation, updates SO fulfillment status.
        """
        so, items, allocations = await self.get_sales_order(order_id)
        if not items:
            raise HTTPException(status_code=400, detail="Sales order has no line items to convert")

        await self.db.execute(
            select(SalesOrder.id).where(
                SalesOrder.id == so.id,
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.branch_id == self.tenant_ctx.branch_id,
                SalesOrder.is_deleted == False,
            ).with_for_update()
        )
        if so.pending_qty is not None and Decimal(str(so.pending_qty)) <= 0 and allocations:
            existing_invoice = await self.db.execute(
                select(SalesInvoice).where(SalesInvoice.id == allocations[-1].invoice_id)
            )
            invoice = existing_invoice.scalars().first()
            if invoice:
                return invoice
            raise HTTPException(status_code=409, detail="Sales order is already fully invoiced")

        seq_alloc = await DocumentsEngine.allocate_next_number_in_transaction(
            session=self.db,
            company_id=self.tenant_ctx.company_id,
            document_type="SALES_INVOICE",
            branch_id=self.tenant_ctx.branch_id,
            company_code=self.tenant_ctx.company_id,
            created_by=getattr(self.tenant_ctx, "user_id", None) or "SYSTEM",
        )
        invoice_no = seq_alloc.document_no
        invoice_id = IdentityEngine.generate_technical_id()

        items_to_convert = [
            item for item in items
            if Decimal(str(item.pending_quantity or item.quantity or 0)) > 0
            and str(item.line_status).upper() not in {"CANCELLED", "CLOSED", "BILLED"}
        ]
        if selected_item_ids:
            items_to_convert = [i for i in items if str(i.id) in selected_item_ids or str(i.product_id) in selected_item_ids]
            if not items_to_convert:
                items_to_convert = items
        if not items_to_convert:
            raise HTTPException(status_code=409, detail="Sales order has no pending quantities to invoice")

        inv_items = []
        total_taxable = Decimal("0.00")
        total_tax = Decimal("0.00")
        total_grand = Decimal("0.00")
        total_pairs = 0

        # State / Supply logic: Authoritative resolution order
        company_state_code = None
        # 1. Branch GSTIN / state_code
        if getattr(so, "branch_id", None):
            b_res = await self.db.execute(
                select(Branch).where(Branch.id == so.branch_id, Branch.is_deleted == False)
            )
            b_obj = b_res.scalars().first()
            if b_obj:
                b_gst = getattr(b_obj, "gstin", None) or getattr(b_obj, "gst_number", None)
                if b_gst and len(b_gst) >= 2 and b_gst[:2].isdigit():
                    company_state_code = b_gst[:2]
                elif getattr(b_obj, "state_code", None):
                    company_state_code = str(b_obj.state_code).zfill(2)

        # 2. Company GSTIN / state_code
        if not company_state_code and getattr(so, "company_id", None):
            c_res = await self.db.execute(
                select(Company).where(Company.id == so.company_id, Company.is_deleted == False)
            )
            c_obj = c_res.scalars().first()
            if c_obj:
                if c_obj.gst_number and len(c_obj.gst_number) >= 2 and c_obj.gst_number[:2].isdigit():
                    company_state_code = c_obj.gst_number[:2]
                elif getattr(c_obj, "state_code", None):
                    company_state_code = str(c_obj.state_code).zfill(2)

        # 3. SystemParameterService
        if not company_state_code:
            from ..services.system_parameter import SystemParameterService
            state_param = await SystemParameterService.resolve_parameter(
                db=self.db,
                param_code="SMRITI.TAX.DEFAULT_STATE_CODE",
                company_id=getattr(so, "company_id", None),
                branch_id=getattr(so, "branch_id", None),
            )
            if state_param and state_param.effective_value:
                company_state_code = str(state_param.effective_value).zfill(2)

        # 4. Explicit Failure
        if not company_state_code:
            raise HTTPException(
                status_code=400,
                detail="SMRITI-JURISDICTION-001: Seller tax jurisdiction cannot be resolved for sales order. Company/Branch GSTIN, state code, or SMRITI.TAX.DEFAULT_STATE_CODE must be configured.",
            )
        customer_gstin = so.customer_gstin or ""
        pos_code = company_state_code
        if customer_gstin and len(customer_gstin) >= 2 and customer_gstin[:2].isdigit():
            pos_code = customer_gstin[:2]
        is_interstate = (pos_code != company_state_code)
        pos_state_name = GST_STATE_CODES.get(pos_code) or "Transaction State"

        for ln, item in enumerate(items_to_convert, start=1):
            qty = Decimal(str(item.pending_quantity or item.quantity or 1))
            total_pairs += int(qty)
            price = Decimal(str(item.price or 0))
            taxable_val = (price * qty).quantize(Decimal("0.01"))
            gst_rate = Decimal(str(item.gst_rate or Decimal("5.00")))
            mrp_val = Decimal(str(getattr(item, "mrp", None) or (price / Decimal("0.5624") if price > 0 else Decimal("0.00")))).quantize(Decimal("0.01"))
            disc_val = Decimal(str(getattr(item, "disc_pct", None) or Decimal("43.76"))).quantize(Decimal("0.01"))

            if is_interstate:
                igst_val = (taxable_val * (gst_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
                cgst_val = Decimal("0.00")
                sgst_val = Decimal("0.00")
                tot_amt = taxable_val + igst_val
            else:
                half_gst = gst_rate / Decimal("2.00")
                cgst_val = (taxable_val * (half_gst / Decimal("100.00"))).quantize(Decimal("0.01"))
                sgst_val = (taxable_val * (half_gst / Decimal("100.00"))).quantize(Decimal("0.01"))
                igst_val = Decimal("0.00")
                tot_amt = taxable_val + cgst_val + sgst_val

            total_taxable += taxable_val
            total_tax += (cgst_val + sgst_val + igst_val)
            total_grand += tot_amt

            inv_items.append(SalesInvoiceItem(
                invoice_id=invoice_id,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
                product_id=item.product_id,
                item_id=item.item_id,
                variant_id=item.variant_id,
                code=item.code,
                name=item.name,
                quantity=qty,
                price=price,
                hsn_code=item.hsn_code or "64041990",
                gst_rate=gst_rate,
                tax_amount=(cgst_val + sgst_val + igst_val),
                total_amount=tot_amt,
                mrp=mrp_val,
                disc_pct=disc_val,
                taxable_value=taxable_val,
                igst_amount=igst_val,
                cgst_amount=cgst_val,
                sgst_amount=sgst_val,
                line_no=ln,
            ))
            item.billed_quantity = Decimal(str(item.billed_quantity or 0)) + qty
            item.pending_quantity = max(Decimal("0.0000"), Decimal(str(item.quantity or 0)) - item.billed_quantity)
            item.line_status = "BILLED" if item.pending_quantity <= 0 else "PARTIALLY_BILLED"

        from .seller_resolver import resolve_seller_context_async
        seller_ctx = await resolve_seller_context_async(
            db=self.db,
            company_id=self.tenant_ctx.company_id if self.tenant_ctx else "COMP-001",
            invoice=so,
            doc_type="TAX_INVOICE",
        )

        db_inv = SalesInvoice(
            id=invoice_id,
            invoice_no=invoice_no,
            date=datetime.now(timezone.utc).date(),
            customer_name=so.customer_name or "Reliance Retail Limited",
            customer_gstin=customer_gstin,
            customer_id=so.customer_id,
            billing_address=so.delivery_address or "Reliance Retail Limited",
            shipping_address=so.delivery_address or "Reliance Retail Store",
            sis_code=so.site_code or "1977",
            pos_state=pos_state_name,
            po_reference=so.po_number or so.order_no,
            taxable_value=total_taxable,
            tax_total=total_tax,
            grand_total=total_grand,
            is_interstate=is_interstate,
            bank_name=seller_ctx.bank_name,
            account_no=seller_ctx.account_no,
            ifsc_code=seller_ctx.ifsc_code,
            status="Draft",
            items=inv_items,
            company_id=self.tenant_ctx.company_id if self.tenant_ctx else None,
            branch_id=self.tenant_ctx.branch_id if self.tenant_ctx else None,
            rule_snapshots={
                "seller_name": seller_ctx.company_name,
                "seller_gstin": seller_ctx.company_gstin,
                "seller_address": seller_ctx.company_address,
                "bank_branch": seller_ctx.bank_branch,
                "account_holder_name": seller_ctx.company_name,
                "source_order_id": so.id,
                "source_order_no": so.order_no,
            }
        )
        self.db.add(db_inv)

        # Create allocation
        alloc = SalesOrderInvoiceAllocation(
            id=f"alloc-{uuid.uuid4().hex[:8]}",
            order_id=so.id,
            order_no=so.order_no,
            po_number=so.po_number or so.order_no,
            invoice_id=invoice_id,
            invoice_no=invoice_no,
            invoice_date=datetime.now(timezone.utc).date(),
            po_quantity=so.total_qty or total_pairs,
            po_value=so.grand_total or total_grand,
            billed_quantity=Decimal(str(total_pairs)),
            billed_value=total_grand,
            pending_quantity=max(Decimal("0.00"), Decimal(str(so.total_qty or total_pairs)) - Decimal(str(total_pairs))),
            pending_value=max(Decimal("0.00"), Decimal(str(so.grand_total or total_grand)) - total_grand),
            status="ALLOCATED",
            allocation_metadata={"auto_converted": True},
            company_id=self.tenant_ctx.company_id if self.tenant_ctx else None,
            branch_id=self.tenant_ctx.branch_id if self.tenant_ctx else None,
        )
        self.db.add(alloc)

        # Update Sales Order metrics
        so.billed_qty = (Decimal(str(so.billed_qty or 0)) + Decimal(str(total_pairs)))
        so.billed_value = (Decimal(str(so.billed_value or 0)) + total_grand)
        so.pending_qty = max(Decimal("0.00"), Decimal(str(so.total_qty or 0)) - so.billed_qty)
        so.pending_value = max(Decimal("0.00"), Decimal(str(so.grand_total or 0)) - so.billed_value)

        if so.pending_qty <= 0:
            so.fulfillment_status = "FULFILLED"
            so.status = "Completed"
        else:
            so.fulfillment_status = "PARTIALLY_FULFILLED"
            so.status = "In Progress"

        self.db.add(so)
        await self.db.commit()

        # Re-fetch with relationships
        res = await self.db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(SalesInvoice.id == invoice_id)
        )
        return res.scalars().first()

    # ────────────────────────────────────────────────────────────
    # Sales Return
    # ────────────────────────────────────────────────────────────

    async def get_sales_return_context(self, invoice_id: str) -> Dict[str, Any]:
        """
        Authoritative Sales Return Context for ProPOS.
        Enforces tenant isolation, branch authorization, and invoice validation.
        Computes remaining returnable quantities and attaches resolved policy snapshot.
        """
        inv_res = await self.db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .filter(
                (SalesInvoice.id == invoice_id) | (SalesInvoice.invoice_no == invoice_id),
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted == False
            )
        )
        invoice = inv_res.scalars().first()
        if not invoice:
            raise HTTPException(status_code=404, detail=f"Sales invoice '{invoice_id}' not found.")

        # Branch authorization check if invoice has branch_id
        if invoice.branch_id and self.tenant_ctx.branch_id and invoice.branch_id != self.tenant_ctx.branch_id:
            raise HTTPException(status_code=403, detail="Cross-branch return access denied without inter-branch authorization.")

        line_aggregates = await self._load_previous_return_aggregates(invoice)
        returned_quantities = line_aggregates["qty_by_line"]
        charge_totals = _resolve_invoice_line_charge_totals(invoice)

        # Resolve policy with full contextual scope
        policy = await self.sales_return_policy_resolver.resolve(
            tenant=self.tenant_ctx.company_id,
            branch=self.tenant_ctx.branch_id,
            document_type="SALES_INVOICE",
            customer_context={"customer_id": invoice.customer_id} if invoice.customer_id else None,
        )

        lines = []
        for item in invoice.items:
            orig_qty = item.quantity or Decimal("1.0")
            ret_qty = returned_quantities.get(str(item.id), Decimal("0.0"))
            rem_qty = max(Decimal("0.0"), orig_qty - ret_qty)
            eff_total, eff_tax = charge_totals[str(item.id)] if str(item.id) in charge_totals else (
                Decimal(str(getattr(item, "total_amount", None) or (orig_qty * item.price))),
                Decimal(str(getattr(item, "tax_amount", 0) or 0.0)),
            )
            lines.append({
                "invoice_item_id": str(item.id),
                "product_id": item.product_id or item.code,
                "code": item.code,
                "name": item.name,
                "original_quantity": float(orig_qty),
                "returned_quantity": float(ret_qty),
                "remaining_quantity": float(rem_qty),
                "unit_price": float(item.price),
                "gst_rate": float(item.gst_rate or 0.0),
                "tax_amount": float(eff_tax),
                "total_amount": float(eff_total),
            })

        # Fetch customer details if exists
        customer_info = None
        if invoice.customer_id:
            try:
                cust = await self.crm_service.get_customer(invoice.customer_id)
                if cust:
                    customer_info = {
                        "id": cust.id,
                        "name": cust.name,
                        "phone": getattr(cust, "mobile", getattr(cust, "phone", None)),
                        "email": getattr(cust, "email", None),
                        "outstanding": float(cust.outstanding or 0.0),
                    }
                else:
                    customer_info = {"id": invoice.customer_id, "name": getattr(invoice, "customer_name", None)}
            except Exception:
                customer_info = {"id": invoice.customer_id, "name": getattr(invoice, "customer_name", None)}


        return_window_days = policy.values.get("return_window_days")
        if return_window_days is None:
            raise HTTPException(status_code=500, detail="SALES_RETURN_POLICY_NOT_CONFIGURED: missing return_window_days in the effective policy.")
        refund_modes = policy.values.get("refund_modes")
        if refund_modes is None:
            raise HTTPException(status_code=500, detail="SALES_RETURN_POLICY_NOT_CONFIGURED: missing refund_modes in the effective policy.")
        return_reasons = policy.values.get("return_reasons")
        if return_reasons is None:
            raise HTTPException(status_code=500, detail="SALES_RETURN_POLICY_NOT_CONFIGURED: missing return_reasons in the effective policy.")
        auth_policy = policy.values.get("authorization_policy")
        if not isinstance(auth_policy, dict) or "supervisor_threshold" not in auth_policy:
            raise HTTPException(status_code=500, detail="SALES_RETURN_POLICY_NOT_CONFIGURED: missing authorization_policy.supervisor_threshold in the effective policy.")

        return {
            "invoice_id": invoice.id,
            "invoice_no": invoice.invoice_no,
            "invoice_date": invoice.date.isoformat() if hasattr(invoice.date, "isoformat") else str(invoice.date),
            "status": invoice.status,
            "customer": customer_info,
            "payment_context": {
                "payment_mode": invoice.payment_mode or "CASH",
            },
            "branch_id": invoice.branch_id,
            "terminal_id": getattr(invoice, "terminal_id", "TERM-01"),
            "shift_id": getattr(invoice, "shift_id", None),
            "lines": lines,
            "effective_policy": {
                "policy_id": policy.policy_id,
                "policy_version": policy.policy_version,
                "resolution_scope": policy.resolution_scope,
                "return_window_days": return_window_days,
                "allowed_refund_modes": refund_modes,
                "allowed_return_reasons": return_reasons,
                "supervisor_threshold": float(auth_policy["supervisor_threshold"]),
            },
        }

    async def _load_previous_return_aggregates(
        self, orig_invoice: SalesInvoice
    ) -> Dict[str, Dict[str, Decimal]]:
        """Aggregate previously returned quantity, total_amount, and tax_amount per invoice line."""
        qty_by_product: Dict[str, Decimal] = {}
        qty_by_line: Dict[str, Decimal] = {}
        total_by_line: Dict[str, Decimal] = {}
        tax_by_line: Dict[str, Decimal] = {}
        unlinked_by_product: Dict[str, tuple[Decimal, Decimal, Decimal]] = {}

        previous_returns = await self.db.execute(
            select(
                SalesReturnItem.product_id,
                SalesReturnItem.sales_invoice_item_id,
                func.sum(SalesReturnItem.quantity).label("total_returned"),
                func.sum(SalesReturnItem.total_amount).label("total_refunded"),
                func.sum(SalesReturnItem.tax_amount).label("total_tax_refunded"),
            )
            .join(SalesReturn, SalesReturn.id == SalesReturnItem.return_id)
            .where(
                SalesReturn.original_invoice_id == orig_invoice.id,
                SalesReturn.company_id == self.tenant_ctx.company_id,
                SalesReturn.is_deleted.is_(False),
                func.coalesce(func.lower(SalesReturn.status), "completed").in_(
                    _ACTIVE_RETURN_STATUSES
                ),
                SalesReturnItem.product_id.is_not(None),
            )
            .group_by(SalesReturnItem.product_id, SalesReturnItem.sales_invoice_item_id)
        )
        for product_id, line_id, quantity, total_amt, tax_amt in previous_returns.all():
            qty = Decimal(str(quantity or 0))
            tot = Decimal(str(total_amt or 0))
            tx = Decimal(str(tax_amt or 0))
            qty_by_product[product_id] = qty_by_product.get(product_id, Decimal("0")) + qty
            if line_id is not None:
                lk = str(line_id)
                qty_by_line[lk] = qty_by_line.get(lk, Decimal("0")) + qty
                total_by_line[lk] = total_by_line.get(lk, Decimal("0.00")) + tot
                tax_by_line[lk] = tax_by_line.get(lk, Decimal("0.00")) + tx
            else:
                prev_q, prev_t, prev_tx = unlinked_by_product.get(
                    product_id, (Decimal("0"), Decimal("0.00"), Decimal("0.00"))
                )
                unlinked_by_product[product_id] = (prev_q + qty, prev_t + tot, prev_tx + tx)

        # Distribute any unlinked prior returns deterministically across matching lines
        for prod_id, (u_qty, u_tot, u_tx) in unlinked_by_product.items():
            matching = [it for it in (orig_invoice.items or []) if it.product_id == prod_id]
            rem_q = u_qty
            rem_tot = u_tot
            rem_tx = u_tx
            for idx, it in enumerate(matching):
                lk = str(it.id)
                cap = max(Decimal("0"), Decimal(str(it.quantity or 0)) - qty_by_line.get(lk, Decimal("0")))
                take_q = rem_q if idx == len(matching) - 1 else min(cap, rem_q)
                if take_q > Decimal("0") and rem_q > Decimal("0"):
                    share_tot = rem_tot if idx == len(matching) - 1 or take_q == rem_q else round_currency(u_tot * take_q / u_qty)
                    share_tx = rem_tx if idx == len(matching) - 1 or take_q == rem_q else round_currency(u_tx * take_q / u_qty)
                else:
                    share_tot = Decimal("0.00")
                    share_tx = Decimal("0.00")
                qty_by_line[lk] = qty_by_line.get(lk, Decimal("0")) + take_q
                total_by_line[lk] = total_by_line.get(lk, Decimal("0.00")) + share_tot
                tax_by_line[lk] = tax_by_line.get(lk, Decimal("0.00")) + share_tx
                rem_q -= take_q
                rem_tot -= share_tot
                rem_tx -= share_tx

        return {
            "qty_by_product": qty_by_product,
            "qty_by_line": qty_by_line,
            "total_by_line": total_by_line,
            "tax_by_line": tax_by_line,
        }

    def _resolve_and_price_return_lines(
        self,
        orig_invoice: SalesInvoice,
        req_items: List[Any],
        aggregates: Dict[str, Dict[str, Decimal]],
    ) -> tuple[List[Dict[str, Any]], Decimal, Decimal]:
        """
        Validate return lines against orig_invoice and compute authoritative per-line refunds
        and GST via cumulative differential proration against stored line totals:
          refund = round(effective_line_total * cum_returned_qty / billed_qty) - already_refunded
        """
        invoice_items_by_id = {
            str(item.id): item for item in (orig_invoice.items or [])
        }
        charge_totals = _resolve_invoice_line_charge_totals(orig_invoice)

        returned_qty_by_product = dict(aggregates["qty_by_product"])
        returned_qty_by_line = dict(aggregates["qty_by_line"])
        refunded_total_by_line = dict(aggregates["total_by_line"])
        refunded_tax_by_line = dict(aggregates["tax_by_line"])
        requested_quantities_by_line: Dict[str, Decimal] = {}
        requested_quantities_by_product: Dict[str, Decimal] = {}

        priced_lines: List[Dict[str, Any]] = []
        tax_total = Decimal("0.00")
        grand_total = Decimal("0.00")

        for item in req_items:
            matching_lines = [
                it for it in (orig_invoice.items or []) if it.product_id == item.product_id
            ]
            if not matching_lines:
                raise HTTPException(
                    status_code=422,
                    detail=f"Product {item.product_id} is not present on the original invoice",
                )

            total_prod_qty = sum(
                Decimal(str(line_item.quantity or 0)) for line_item in matching_lines
            )
            prod_returned = returned_qty_by_product.get(item.product_id, Decimal("0"))
            prod_remaining = max(Decimal("0"), total_prod_qty - prod_returned)
            requested_quantities_by_product[item.product_id] = (
                requested_quantities_by_product.get(item.product_id, Decimal("0"))
                + Decimal(str(item.quantity))
            )
            if (
                Decimal(str(item.quantity)) <= Decimal("0")
                or requested_quantities_by_product[item.product_id] > prod_remaining
            ):
                raise HTTPException(
                    status_code=422,
                    detail=(
                        f"Return quantity {item.quantity} exceeds remaining quantity "
                        f"{prod_remaining} for product {item.product_id}"
                    ),
                )

            req_inv_item_id = getattr(item, "sales_invoice_item_id", None) or getattr(
                item, "invoice_item_id", None
            )
            if req_inv_item_id:
                if str(req_inv_item_id) not in invoice_items_by_id:
                    raise HTTPException(
                        status_code=422,
                        detail=(
                            f"INVOICE_LINE_NOT_FOUND: Specified invoice item "
                            f"{req_inv_item_id} not found on invoice {orig_invoice.id}"
                        ),
                    )
                invoice_item = invoice_items_by_id[str(req_inv_item_id)]
                if invoice_item.product_id != item.product_id:
                    raise HTTPException(
                        status_code=422,
                        detail=(
                            f"INVOICE_LINE_PRODUCT_MISMATCH: Specified invoice item "
                            f"{req_inv_item_id} belongs to product {invoice_item.product_id}, "
                            f"not {item.product_id}"
                        ),
                    )

                line_key = str(req_inv_item_id)
                line_orig_qty = Decimal(str(invoice_item.quantity or 0))
                line_returned = returned_qty_by_line.get(line_key, Decimal("0"))
                line_remaining = max(Decimal("0"), line_orig_qty - line_returned)
                requested_quantities_by_line[line_key] = (
                    requested_quantities_by_line.get(line_key, Decimal("0"))
                    + Decimal(str(item.quantity))
                )
                if requested_quantities_by_line[line_key] > line_remaining:
                    raise HTTPException(
                        status_code=422,
                        detail=(
                            f"Return quantity {item.quantity} exceeds remaining quantity "
                            f"{line_remaining} for invoice line {req_inv_item_id}"
                        ),
                    )
                persisted_inv_item_id = (
                    int(req_inv_item_id)
                    if str(req_inv_item_id).isdigit()
                    else invoice_item.id
                )
                inv_item_id_val = str(req_inv_item_id)
            else:
                if len(matching_lines) > 1:
                    distinct_prices = {
                        Decimal(str(ln_it.price or 0)) for ln_it in matching_lines
                    }
                    distinct_taxes = {
                        Decimal(str(ln_it.gst_rate or 0)) for ln_it in matching_lines
                    }
                    if len(distinct_prices) > 1 or len(distinct_taxes) > 1:
                        raise HTTPException(
                            status_code=422,
                            detail=(
                                f"AMBIGUOUS_MULTI_LINE_RETURN: Product {item.product_id} appears on multiple lines "
                                f"with differing prices or tax rates on invoice {orig_invoice.id}. "
                                f"Exact 'sales_invoice_item_id' must be specified."
                            ),
                        )
                invoice_item = next(
                    (
                        ln_it
                        for ln_it in matching_lines
                        if max(
                            Decimal("0"),
                            Decimal(str(ln_it.quantity or 0))
                            - returned_qty_by_line.get(str(ln_it.id), Decimal("0"))
                            - requested_quantities_by_line.get(str(ln_it.id), Decimal("0")),
                        )
                        >= Decimal(str(item.quantity))
                    ),
                    matching_lines[0],
                )
                line_key = str(invoice_item.id)
                persisted_inv_item_id = None
                inv_item_id_val = None

            billed_qty = Decimal(str(invoice_item.quantity or 0))
            eff_line_total, eff_line_tax = charge_totals[str(invoice_item.id)] if str(invoice_item.id) in charge_totals else (
                Decimal(str(getattr(invoice_item, "total_amount", None) or 0)),
                Decimal(str(getattr(invoice_item, "tax_amount", 0) or 0)),
            )
            prev_qty = returned_qty_by_line.get(line_key, Decimal("0"))
            prev_refunded_total = refunded_total_by_line.get(line_key, Decimal("0.00"))
            prev_refunded_tax = refunded_tax_by_line.get(line_key, Decimal("0.00"))
            req_qty = Decimal(str(item.quantity))
            cum_qty = prev_qty + req_qty

            if billed_qty > Decimal("0"):
                cum_target_total = round_currency(eff_line_total * cum_qty / billed_qty)
                cum_target_tax = round_currency(eff_line_tax * cum_qty / billed_qty)
            else:
                cum_target_total = Decimal("0.00")
                cum_target_tax = Decimal("0.00")

            item_total = max(Decimal("0.00"), cum_target_total - prev_refunded_total)
            item_tax = max(
                Decimal("0.00"),
                min(item_total, cum_target_tax - prev_refunded_tax),
            )

            returned_qty_by_line[line_key] = cum_qty
            refunded_total_by_line[line_key] = prev_refunded_total + item_total
            refunded_tax_by_line[line_key] = prev_refunded_tax + item_tax
            returned_qty_by_product[item.product_id] = (
                returned_qty_by_product.get(item.product_id, Decimal("0")) + req_qty
            )

            tax_total += item_tax
            grand_total += item_total

            priced_lines.append(
                {
                    "req_item": item,
                    "invoice_item": invoice_item,
                    "persisted_inv_item_id": persisted_inv_item_id,
                    "inv_item_id_val": inv_item_id_val,
                    "item_tax": item_tax,
                    "item_total": item_total,
                }
            )

        return priced_lines, tax_total, grand_total

    async def preview_sales_return(
        self, invoice_id: str, preview_in: SalesReturnPreviewRequest
    ) -> Dict[str, Any]:
        """Server-authoritative return refund quote used by UI before submission."""
        inv_res = await self.db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .filter(
                (SalesInvoice.id == invoice_id) | (SalesInvoice.invoice_no == invoice_id),
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
        )
        orig_invoice = inv_res.scalars().first()
        if not orig_invoice:
            raise HTTPException(
                status_code=404, detail=f"Sales invoice '{invoice_id}' not found."
            )
        if (
            orig_invoice.branch_id
            and self.tenant_ctx.branch_id
            and orig_invoice.branch_id != self.tenant_ctx.branch_id
        ):
            raise HTTPException(
                status_code=403,
                detail="Cross-branch return access denied without inter-branch authorization.",
            )

        policy = await self.sales_return_policy_resolver.resolve(
            tenant=self.tenant_ctx.company_id,
            branch=self.tenant_ctx.branch_id,
            document_type="SALES_INVOICE",
            customer_context=(
                {"customer_id": orig_invoice.customer_id}
                if orig_invoice.customer_id
                else None
            ),
            transaction_context={"is_blind_return": preview_in.is_blind_return},
        )
        window_days = policy.values.get("return_window_days")
        if window_days is None:
            raise HTTPException(
                status_code=500,
                detail="SALES_RETURN_POLICY_NOT_CONFIGURED: missing return_window_days in the effective policy.",
            )
        auth_policy = policy.values.get("authorization_policy")
        if not isinstance(auth_policy, dict) or "supervisor_threshold" not in auth_policy:
            raise HTTPException(
                status_code=500,
                detail="SALES_RETURN_POLICY_NOT_CONFIGURED: missing authorization_policy.supervisor_threshold in the effective policy.",
            )
        supervisor_threshold = Decimal(str(auth_policy["supervisor_threshold"]))

        active_items = [
            it for it in (preview_in.items or []) if Decimal(str(it.quantity or 0)) > Decimal("0")
        ]
        if active_items:
            aggregates = await self._load_previous_return_aggregates(orig_invoice)
            priced_lines, tax_total, grand_total = self._resolve_and_price_return_lines(
                orig_invoice, active_items, aggregates
            )
        else:
            priced_lines = []
            tax_total = Decimal("0.00")
            grand_total = Decimal("0.00")

        required_actions: List[str] = []
        if preview_in.is_blind_return and not policy.values.get(
            "is_blind_return_allowed", False
        ):
            required_actions.append("BLIND_RETURN")

        server_today = datetime.now(timezone.utc).date()
        if orig_invoice.date:
            inv_d = (
                orig_invoice.date
                if isinstance(orig_invoice.date, date)
                else datetime.strptime(str(orig_invoice.date), "%Y-%m-%d").date()
            )
            if (server_today - inv_d).days > int(window_days):
                required_actions.append("EXPIRED_RETURN_WINDOW")

        threshold_exceeded = grand_total > supervisor_threshold
        if threshold_exceeded:
            required_actions.append("HIGH_VALUE_RETURN")

        return {
            "invoice_id": orig_invoice.id,
            "lines": [
                {
                    "invoice_item_id": str(pl["invoice_item"].id),
                    "product_id": str(pl["invoice_item"].product_id or pl["invoice_item"].code),
                    "quantity": Decimal(str(pl["req_item"].quantity)),
                    "tax_amount": pl["item_tax"],
                    "total_amount": pl["item_total"],
                }
                for pl in priced_lines
            ],
            "tax_total": tax_total,
            "grand_total": grand_total,
            "supervisor_threshold": supervisor_threshold,
            "threshold_exceeded": threshold_exceeded,
            "required_actions": required_actions,
        }

    async def _resolve_return_wor_params(self) -> Dict[str, Any]:
        """Resolve Store Policy parameters governing unreferenced returns & reusable credit notes."""
        from ..models.system_parameter import SystemParameter
        from .system_parameter import SystemParameterService

        allow_rate_alt = False
        apply_lsq = True
        min_cn_val = Decimal("100.00")
        reuse_cn = True
        try:
            p_rate = await SystemParameterService.resolve_parameter(
                db=self.db,
                param_code="AllowRateAlterationWOR",
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
            )
            if isinstance(p_rate, SystemParameter):
                allow_rate_alt = bool(p_rate.effective_value)
            p_lsq = await SystemParameterService.resolve_parameter(
                db=self.db,
                param_code="ApplyLSQForReturnWOR",
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
            )
            if isinstance(p_lsq, SystemParameter):
                apply_lsq = bool(p_lsq.effective_value)
            p_min = await SystemParameterService.resolve_parameter(
                db=self.db,
                param_code="MinValForCreditNote",
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
            )
            if isinstance(p_min, SystemParameter) and p_min.effective_value is not None:
                min_cn_val = Decimal(str(p_min.effective_value)).quantize(Decimal("0.01"))
            p_reuse = await SystemParameterService.resolve_parameter(
                db=self.db,
                param_code="ReUseCreditNote",
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
            )
            if isinstance(p_reuse, SystemParameter):
                reuse_cn = bool(p_reuse.effective_value)
        except Exception:
            pass
        return {
            "allow_rate_alteration_wor": allow_rate_alt,
            "apply_lsq_for_return_wor": apply_lsq,
            "min_val_for_credit_note": min_cn_val,
            "reuse_credit_note": reuse_cn,
        }

    async def find_invoices_by_customer_phone(self, phone: str, limit: int = 15) -> List[Dict[str, Any]]:
        """Lost-receipt lookup: find recent non-cancelled invoices matching customer mobile digits."""
        cleaned = "".join(ch for ch in (phone or "") if ch.isdigit())
        search_term = cleaned[-10:] if len(cleaned) >= 6 else (phone or "").strip()
        if not search_term:
            return []

        stmt = (
            select(SalesInvoice, Customer)
            .outerjoin(Customer, Customer.id == SalesInvoice.customer_id)
            .options(selectinload(SalesInvoice.items))
            .where(
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
                SalesInvoice.status != "Cancelled",
                or_(
                    Customer.mobile.ilike(f"%{search_term}%"),
                    Customer.code.ilike(f"%{search_term}%"),
                    SalesInvoice.invoice_no.ilike(f"%{search_term}%"),
                ),
            )
            .order_by(SalesInvoice.date.desc(), SalesInvoice.created_at.desc())
            .limit(limit)
        )
        rows = (await self.db.execute(stmt)).all()
        results: List[Dict[str, Any]] = []
        for inv, cust in rows:
            results.append(
                {
                    "invoice_id": inv.id,
                    "invoice_no": inv.invoice_no,
                    "date": inv.date,
                    "customer_id": inv.customer_id,
                    "customer_name": cust.name if cust else "Walk-in Customer",
                    "customer_phone": cust.mobile if cust else None,
                    "grand_total": Decimal(str(inv.grand_total or "0.00")),
                    "payment_mode": inv.payment_mode,
                    "status": inv.status or "Submitted",
                    "item_count": len(inv.items or []),
                }
            )
        return results

    async def _price_blind_return_lines(
        self,
        req_items: List[Any],
        allow_rate_alt: bool,
        apply_lsq: bool,
        use_item_price_fallback: bool = False,
    ) -> tuple[List[Dict[str, Any]], Decimal, Decimal]:
        """Resolve catalog price, GST split, and Store Policy rate checks for unreferenced returns."""
        priced_lines: List[Dict[str, Any]] = []
        tax_total = Decimal("0.00")
        grand_total = Decimal("0.00")

        for req_item in req_items:
            qty = Decimal(str(getattr(req_item, "quantity", 0) or 0))
            if qty <= Decimal("0"):
                raise HTTPException(
                    status_code=422,
                    detail=f"Return quantity must be positive for product {req_item.product_id}.",
                )

            p_res = await self.db.execute(
                select(Product).where(
                    Product.id == req_item.product_id,
                    Product.company_id == self.tenant_ctx.company_id,
                    Product.is_deleted.is_(False),
                )
            )
            prod = p_res.scalars().first()
            if not prod:
                raise HTTPException(
                    status_code=404,
                    detail=f"Product with ID {req_item.product_id} not found.",
                )

            selling_price = Decimal(str(prod.price or 0)).quantize(Decimal("0.01"))
            mrp_price = Decimal(str(prod.mrp or 0)).quantize(Decimal("0.01"))
            if apply_lsq and mrp_price > Decimal("0.00") and selling_price > Decimal("0.00"):
                catalog_price = min(selling_price, mrp_price)
                lsq_applied = True
            else:
                catalog_price = selling_price if selling_price > Decimal("0.00") else mrp_price
                lsq_applied = False

            raw_override = getattr(req_item, "override_rate", None)
            if raw_override is None and use_item_price_fallback:
                raw_price = getattr(req_item, "price", None)
                if raw_price is not None and Decimal(str(raw_price)) > Decimal("0.00"):
                    raw_override = Decimal(str(raw_price))

            rate_altered = False
            if raw_override is not None:
                override_dec = Decimal(str(raw_override)).quantize(Decimal("0.01"))
                if abs(override_dec - catalog_price) > Decimal("0.01"):
                    if not allow_rate_alt:
                        raise HTTPException(
                            status_code=422,
                            detail=(
                                f"Rate alteration on unreferenced sales return for '{prod.name}' "
                                "is disabled by Store Policy (AllowRateAlterationWOR)."
                            ),
                        )
                    applied_price = override_dec
                    rate_altered = True
                else:
                    applied_price = catalog_price
            else:
                applied_price = catalog_price

            gst_rate = (
                Decimal("0.00")
                if getattr(prod, "tax_exempt", False)
                else Decimal(str(getattr(prod, "gst_percentage", 18) or 0)).quantize(Decimal("0.01"))
            )
            tax_inclusive = bool(getattr(prod, "tax_inclusive", True))
            if tax_inclusive:
                item_total = round_currency(qty * applied_price)
                taxable = (
                    round_currency(item_total * Decimal("100") / (Decimal("100") + gst_rate))
                    if gst_rate > Decimal("0")
                    else item_total
                )
                item_tax = max(Decimal("0.00"), item_total - taxable)
            else:
                taxable = round_currency(qty * applied_price)
                item_tax = round_currency(taxable * gst_rate / Decimal("100"))
                item_total = taxable + item_tax

            tax_total += item_tax
            grand_total += item_total

            priced_lines.append(
                {
                    "req_item": req_item,
                    "product": prod,
                    "catalog_unit_price": catalog_price,
                    "applied_unit_price": applied_price,
                    "gst_rate": gst_rate,
                    "item_tax": item_tax,
                    "item_total": item_total,
                    "rate_altered": rate_altered,
                    "lsq_applied": lsq_applied,
                }
            )

        return priced_lines, tax_total, grand_total

    async def preview_blind_sales_return(self, preview_in: BlindReturnPreviewRequest) -> Dict[str, Any]:
        """Server-authoritative preview for unreferenced (without-bill) sales returns."""
        policy = await self.sales_return_policy_resolver.resolve(
            tenant=self.tenant_ctx.company_id,
            branch=self.tenant_ctx.branch_id,
            document_type="SALES_INVOICE",
            customer_context=(
                {"customer_id": preview_in.customer_id} if preview_in.customer_id else None
            ),
            transaction_context={"is_blind_return": True},
        )
        auth_policy = policy.values.get("authorization_policy")
        if not isinstance(auth_policy, dict) or "supervisor_threshold" not in auth_policy:
            raise HTTPException(
                status_code=500,
                detail="SALES_RETURN_POLICY_NOT_CONFIGURED: missing authorization_policy.supervisor_threshold in the effective policy.",
            )
        supervisor_threshold = Decimal(str(auth_policy["supervisor_threshold"]))
        wor_params = await self._resolve_return_wor_params()

        active_items = [
            it for it in (preview_in.items or []) if Decimal(str(it.quantity or 0)) > Decimal("0")
        ]
        if active_items:
            priced_lines, tax_total, grand_total = await self._price_blind_return_lines(
                active_items,
                allow_rate_alt=wor_params["allow_rate_alteration_wor"],
                apply_lsq=wor_params["apply_lsq_for_return_wor"],
                use_item_price_fallback=False,
            )
        else:
            priced_lines = []
            tax_total = Decimal("0.00")
            grand_total = Decimal("0.00")

        required_actions: List[str] = []
        if not policy.values.get("is_blind_return_allowed", False):
            required_actions.append("BLIND_RETURN")
        threshold_exceeded = grand_total > supervisor_threshold
        if threshold_exceeded:
            required_actions.append("HIGH_VALUE_RETURN")

        min_val_cn = wor_params["min_val_for_credit_note"]
        return {
            "lines": [
                {
                    "product_id": pl["product"].id,
                    "code": pl["product"].code,
                    "name": pl["product"].name,
                    "quantity": Decimal(str(pl["req_item"].quantity)),
                    "catalog_unit_price": pl["catalog_unit_price"],
                    "applied_unit_price": pl["applied_unit_price"],
                    "gst_rate": pl["gst_rate"],
                    "tax_amount": pl["item_tax"],
                    "total_amount": pl["item_total"],
                    "rate_altered": pl["rate_altered"],
                    "lsq_applied": pl["lsq_applied"],
                }
                for pl in priced_lines
            ],
            "tax_total": tax_total,
            "grand_total": grand_total,
            "supervisor_threshold": supervisor_threshold,
            "threshold_exceeded": threshold_exceeded,
            "required_actions": required_actions,
            "allow_rate_alteration_wor": wor_params["allow_rate_alteration_wor"],
            "apply_lsq_for_return_wor": wor_params["apply_lsq_for_return_wor"],
            "min_val_for_credit_note": min_val_cn,
            "below_min_credit_note_value": grand_total > Decimal("0.00") and grand_total < min_val_cn,
            "reuse_credit_note": wor_params["reuse_credit_note"],
        }

    async def create_sales_return(self, sr_in: SalesReturnCreate, idempotency_key: Optional[str] = None) -> SalesReturn:
        has_orig_invoice_id = bool(sr_in.original_invoice_id and str(sr_in.original_invoice_id).strip())
        ref_type_upper = str(getattr(sr_in, "return_reference_type", "") or "").strip().upper()
        is_blind_unreferenced = (not has_orig_invoice_id) and (
            bool(getattr(sr_in, "is_blind_return", False)) or ref_type_upper == "WITHOUT_REFERENCE"
        )
        if not has_orig_invoice_id and not is_blind_unreferenced:
            raise HTTPException(
                status_code=422,
                detail="Original sales invoice reference is required unless is_blind_return is true.",
            )

        orig_invoice: Optional[SalesInvoice] = None
        if has_orig_invoice_id:
            # Lock the invoice while validating returnable quantities and creating effects.
            inv_res = await self.db.execute(
                select(SalesInvoice).options(selectinload(SalesInvoice.items)).filter(
                    SalesInvoice.id == sr_in.original_invoice_id,
                    SalesInvoice.company_id == self.tenant_ctx.company_id,
                    (SalesInvoice.branch_id == self.tenant_ctx.branch_id) | (SalesInvoice.branch_id.is_(None)),
                    SalesInvoice.is_deleted == False
                ).with_for_update()
            )
            orig_invoice = inv_res.scalars().first()
            if not orig_invoice:
                raise HTTPException(status_code=404, detail="Original sales invoice not found")

        effective_customer_id = (
            orig_invoice.customer_id
            if orig_invoice
            else getattr(sr_in, "customer_id", None)
        )

        # Resolve policy across contextual precedence
        policy = await self.sales_return_policy_resolver.resolve(
            tenant=self.tenant_ctx.company_id,
            branch=self.tenant_ctx.branch_id,
            document_type="SALES_INVOICE",
            customer_context={"customer_id": effective_customer_id} if effective_customer_id else None,
            transaction_context={"is_blind_return": bool(getattr(sr_in, "is_blind_return", False) or is_blind_unreferenced)},
        )

        raw_sup_token = getattr(sr_in, "supervisor_auth_token", None)
        sup_token_map_raw = getattr(sr_in, "supervisor_auth_tokens", None) or {}
        sup_token_map = {
            str(k).strip().upper(): str(v).strip()
            for k, v in sup_token_map_raw.items()
            if k and v and str(v).strip()
        }

        def _token_for_condition(cond_action: str) -> Optional[str]:
            if cond_action in sup_token_map:
                return sup_token_map[cond_action]
            if raw_sup_token and str(raw_sup_token).strip():
                return str(raw_sup_token).strip()
            return None

        require_ref_bind = orig_invoice is not None
        if orig_invoice is not None:
            expected_return_refs = [
                str(ref).strip()
                for ref in (getattr(orig_invoice, "id", None), getattr(orig_invoice, "invoice_no", None))
                if ref is not None and str(ref).strip()
            ]
        else:
            expected_return_refs = [
                str(ref).strip()
                for ref in (getattr(sr_in, "return_no", None), getattr(sr_in, "id", None))
                if ref is not None and str(ref).strip()
            ]
        window_expired = False
        blind_needs_auth = False

        # Return window check against authoritative server UTC date (prevents backdated return date bypass)
        server_today = datetime.now(timezone.utc).date()
        window_days = policy.values.get("return_window_days")
        if window_days is None:
            raise HTTPException(status_code=500, detail="SALES_RETURN_POLICY_NOT_CONFIGURED: missing return_window_days in the effective policy.")
        if orig_invoice and orig_invoice.date and sr_in.date:
            inv_d = orig_invoice.date if isinstance(orig_invoice.date, date) else datetime.strptime(str(orig_invoice.date), "%Y-%m-%d").date()
            sr_d = sr_in.date if isinstance(sr_in.date, date) else datetime.strptime(str(sr_in.date), "%Y-%m-%d").date()
            if sr_d < inv_d:
                raise HTTPException(
                    status_code=422,
                    detail=f"Return date ({sr_d}) cannot be earlier than original invoice date ({inv_d}).",
                )
            effective_days_diff = max((server_today - inv_d).days, (sr_d - inv_d).days)
            if effective_days_diff > int(window_days):
                window_expired = True
                if not _token_for_condition("EXPIRED_RETURN_WINDOW"):
                    raise HTTPException(
                        status_code=422,
                        detail=f"Return window of {window_days} days has expired for this invoice (issued {inv_d}, server date {server_today}). Supervisor authorization required.",
                    )

        # Blind return check
        if getattr(sr_in, "is_blind_return", False) or is_blind_unreferenced:
            blind_allowed = policy.values.get("is_blind_return_allowed", False)
            if not blind_allowed:
                blind_needs_auth = True
                if not _token_for_condition("BLIND_RETURN"):
                    raise HTTPException(
                        status_code=422,
                        detail="Blind returns without original bill reference require supervisor authorization.",
                    )

        from .supervisor_override import RETURN_OVERRIDE_ACTIONS, verify_supervisor_override_token

        if window_expired:
            await verify_supervisor_override_token(
                token=_token_for_condition("EXPIRED_RETURN_WINDOW"),
                expected_company_id=self.tenant_ctx.company_id,
                expected_user_id=getattr(self.tenant_ctx, "user_id", None),
                expected_actions={"EXPIRED_RETURN_WINDOW"},
                expected_references=expected_return_refs,
                require_reference_binding=require_ref_bind,
                control_db=self.control_db,
                consume=False,
            )

        if blind_needs_auth:
            await verify_supervisor_override_token(
                token=_token_for_condition("BLIND_RETURN"),
                expected_company_id=self.tenant_ctx.company_id,
                expected_user_id=getattr(self.tenant_ctx, "user_id", None),
                expected_actions={"BLIND_RETURN"},
                expected_references=expected_return_refs,
                require_reference_binding=require_ref_bind,
                control_db=self.control_db,
                consume=False,
            )

        # Pre-validate any unsolicited token(s) supplied for threshold or general override before opening TIE transaction
        unsolicited_tokens = []
        if not window_expired and not blind_needs_auth:
            if raw_sup_token and str(raw_sup_token).strip():
                unsolicited_tokens.append((str(raw_sup_token).strip(), RETURN_OVERRIDE_ACTIONS))
            for act_key, tok_val in sup_token_map.items():
                unsolicited_tokens.append((tok_val, {act_key} if act_key in RETURN_OVERRIDE_ACTIONS else RETURN_OVERRIDE_ACTIONS))
        elif "HIGH_VALUE_RETURN" in sup_token_map:
            unsolicited_tokens.append((sup_token_map["HIGH_VALUE_RETURN"], {"HIGH_VALUE_RETURN"}))

        for pre_tok, pre_actions in unsolicited_tokens:
            await verify_supervisor_override_token(
                token=pre_tok,
                expected_company_id=self.tenant_ctx.company_id,
                expected_user_id=getattr(self.tenant_ctx, "user_id", None),
                expected_actions=pre_actions,
                expected_references=expected_return_refs,
                require_reference_binding=require_ref_bind,
                control_db=self.control_db,
                consume=False,
            )

        wor_params: Optional[Dict[str, Any]] = None

        from .transaction_integrity_engine import TransactionIntegrityEngine

        async with TransactionIntegrityEngine.guard(
            session=self.db,
            company_id=self.tenant_ctx.company_id,
            entity_type="SALES_RETURN",
            idempotency_key=idempotency_key,
            business_key=sr_in.return_no,
            request_payload=sr_in,
            branch_id=self.tenant_ctx.branch_id,
            user_id=getattr(self.tenant_ctx, "user_id", None),
            commit=True,
        ) as guard:
            if guard.is_replayed:
                if guard.record and guard.record.document_id:
                    res = await self.db.execute(
                        select(SalesReturn)
                        .options(selectinload(SalesReturn.items))
                        .where(SalesReturn.id == guard.record.document_id)
                    )
                    cached_sr = res.scalars().first()
                    if cached_sr:
                        return cached_sr

            if orig_invoice is not None:
                # Pessimistic row-level lock on original invoice to serialize concurrent returns against it
                await self.db.execute(
                    select(SalesInvoice)
                    .where(
                        SalesInvoice.id == orig_invoice.id,
                        SalesInvoice.company_id == self.tenant_ctx.company_id
                    )
                    .with_for_update()
                )

            existing = await self.db.execute(
                select(SalesReturn).filter(
                    SalesReturn.return_no == sr_in.return_no,
                    SalesReturn.is_deleted == False,
                    SalesReturn.company_id == self.tenant_ctx.company_id,
                )
            )
            if existing.scalars().first():
                raise HTTPException(
                    status_code=400,
                    detail=f"Duplicate document number: Sales return '{sr_in.return_no}' already exists under active company context."
                )

            sr_items: List[SalesReturnItem] = []
            inventory_return_lines: List[tuple[Any, Any]] = []

            if orig_invoice is not None:
                aggregates = await self._load_previous_return_aggregates(orig_invoice)
                for req_item in sr_in.items:
                    p_res = await self.db.execute(
                        select(Product).where(
                            Product.id == req_item.product_id,
                            Product.company_id == self.tenant_ctx.company_id,
                            Product.is_deleted.is_(False),
                        )
                    )
                    if not p_res.scalars().first():
                        raise HTTPException(
                            status_code=404,
                            detail=f"Product with ID {req_item.product_id} not found",
                        )

                priced_lines, tax_total, grand_total = self._resolve_and_price_return_lines(
                    orig_invoice, sr_in.items, aggregates
                )

                for pl in priced_lines:
                    item = pl["req_item"]
                    invoice_item = pl["invoice_item"]
                    persisted_inv_item_id = pl["persisted_inv_item_id"]
                    item_tax = pl["item_tax"]
                    item_total = pl["item_total"]
                    original_unit_price = invoice_item.price
                    original_gst_rate = invoice_item.gst_rate or Decimal("0.00")
                    line_cond = str(getattr(item, "condition", None) or "GOOD").upper()
                    if line_cond not in ("GOOD", "DEFECTIVE", "DAMAGED"):
                        line_cond = "GOOD"

                    sr_items.append(SalesReturnItem(
                        company_id=self.tenant_ctx.company_id,
                        branch_id=self.tenant_ctx.branch_id,
                        sales_invoice_item_id=persisted_inv_item_id,
                        product_id=item.product_id,
                        item_id=invoice_item.item_id,
                        variant_id=invoice_item.variant_id,
                        code=item.code,
                        name=item.name,
                        quantity=item.quantity,
                        price=original_unit_price,
                        gst_rate=original_gst_rate,
                        tax_amount=item_tax,
                        total_amount=item_total,
                        reason_code=getattr(item, "reason_code", None) or getattr(sr_in, "reason_code", None),
                        condition=line_cond,
                        salesperson_id=getattr(item, "salesperson_id", None),
                    ))
                    inventory_return_lines.append((item, invoice_item))
            else:
                if not sr_in.items:
                    raise HTTPException(
                        status_code=422,
                        detail="At least one returned line item is required for an unreferenced sales return.",
                    )
                wor_params = await self._resolve_return_wor_params()
                priced_lines, tax_total, grand_total = await self._price_blind_return_lines(
                    sr_in.items,
                    allow_rate_alt=wor_params["allow_rate_alteration_wor"],
                    apply_lsq=wor_params["apply_lsq_for_return_wor"],
                    use_item_price_fallback=True,
                )
                for pl in priced_lines:
                    item = pl["req_item"]
                    prod = pl["product"]
                    line_cond = str(getattr(item, "condition", None) or "GOOD").upper()
                    if line_cond not in ("GOOD", "DEFECTIVE", "DAMAGED"):
                        line_cond = "GOOD"

                    sr_items.append(SalesReturnItem(
                        company_id=self.tenant_ctx.company_id,
                        branch_id=self.tenant_ctx.branch_id,
                        sales_invoice_item_id=None,
                        product_id=prod.id,
                        item_id=getattr(prod, "item_id", None),
                        variant_id=None,
                        code=prod.code,
                        name=prod.name,
                        quantity=item.quantity,
                        price=pl["applied_unit_price"],
                        gst_rate=pl["gst_rate"],
                        tax_amount=pl["item_tax"],
                        total_amount=pl["item_total"],
                        reason_code=getattr(item, "reason_code", None) or getattr(sr_in, "reason_code", None),
                        condition=line_cond,
                        salesperson_id=getattr(item, "salesperson_id", None),
                    ))
                    inventory_return_lines.append((item, prod))

            # Check supervisor authorization threshold if applicable
            auth_policy = policy.values.get("authorization_policy")
            if not isinstance(auth_policy, dict) or "supervisor_threshold" not in auth_policy:
                raise HTTPException(status_code=500, detail="SALES_RETURN_POLICY_NOT_CONFIGURED: missing authorization_policy.supervisor_threshold in the effective policy.")
            threshold_val = auth_policy.get("supervisor_threshold")
            supervisor_threshold = Decimal(str(threshold_val))
            threshold_needs_auth = grand_total > supervisor_threshold
            hv_token = _token_for_condition("HIGH_VALUE_RETURN")
            if threshold_needs_auth and not hv_token:
                raise HTTPException(
                    status_code=422,
                    detail=(
                        f"Return amount ₹{grand_total:,.2f} exceeds supervisor authorization threshold "
                        f"₹{supervisor_threshold:,.2f}. Supervisor authorization required."
                    ),
                )

            consumed_any = False
            if window_expired:
                await verify_supervisor_override_token(
                    token=_token_for_condition("EXPIRED_RETURN_WINDOW"),
                    expected_company_id=self.tenant_ctx.company_id,
                    expected_user_id=getattr(self.tenant_ctx, "user_id", None),
                    expected_actions={"EXPIRED_RETURN_WINDOW"},
                    expected_references=expected_return_refs,
                    require_reference_binding=require_ref_bind,
                    control_db=self.control_db,
                    consume=True,
                )
                consumed_any = True

            if blind_needs_auth:
                await verify_supervisor_override_token(
                    token=_token_for_condition("BLIND_RETURN"),
                    expected_company_id=self.tenant_ctx.company_id,
                    expected_user_id=getattr(self.tenant_ctx, "user_id", None),
                    expected_actions={"BLIND_RETURN"},
                    expected_references=expected_return_refs,
                    require_reference_binding=require_ref_bind,
                    control_db=self.control_db,
                    consume=True,
                )
                consumed_any = True

            if threshold_needs_auth:
                await verify_supervisor_override_token(
                    token=hv_token,
                    expected_company_id=self.tenant_ctx.company_id,
                    expected_user_id=getattr(self.tenant_ctx, "user_id", None),
                    expected_actions={"HIGH_VALUE_RETURN"},
                    expected_references=expected_return_refs,
                    actual_amount=grand_total,
                    require_reference_binding=require_ref_bind,
                    require_max_amount_binding=True,
                    control_db=self.control_db,
                    consume=True,
                )
                consumed_any = True

            if not consumed_any and raw_sup_token and str(raw_sup_token).strip():
                await verify_supervisor_override_token(
                    token=str(raw_sup_token).strip(),
                    expected_company_id=self.tenant_ctx.company_id,
                    expected_user_id=getattr(self.tenant_ctx, "user_id", None),
                    expected_actions=RETURN_OVERRIDE_ACTIONS,
                    expected_references=expected_return_refs,
                    require_reference_binding=require_ref_bind,
                    control_db=self.control_db,
                    consume=True,
                )

            if wor_params is None:
                wor_params = await self._resolve_return_wor_params()

            # Credit Note is policy-driven or explicitly requested as refund_mode == CREDIT_NOTE
            credit_note_policy = (policy.values.get("credit_note_policy") or {}) if isinstance(policy.values.get("credit_note_policy"), dict) else {}
            credit_note_required = bool(credit_note_policy.get("required", False))
            auto_generate_credit_note = bool(credit_note_policy.get("auto_generate", False))
            req_refund_mode = str(getattr(sr_in, "refund_mode", "CREDIT_NOTE") or "CREDIT_NOTE").upper()
            credit_note_no = sr_in.credit_note_number

            if (credit_note_required or auto_generate_credit_note or req_refund_mode == "CREDIT_NOTE") and (
                not credit_note_no or credit_note_no == f"CN-{sr_in.return_no}"
            ):
                try:
                    cn_alloc = await DocumentsEngine.allocate_next_number_in_transaction(
                        session=self.db,
                        company_id=self.tenant_ctx.company_id,
                        document_type="CREDIT_NOTE",
                        branch_id=self.tenant_ctx.branch_id,
                        created_by=getattr(self.tenant_ctx, "user_id", None) or "system",
                    )
                    credit_note_no = cn_alloc.document_no
                except Exception:
                    credit_note_no = sr_in.credit_note_number or (f"CN-{sr_in.return_no}" if req_refund_mode == "CREDIT_NOTE" else None)
            elif req_refund_mode != "CREDIT_NOTE" and not credit_note_required and not auto_generate_credit_note:
                credit_note_no = None

            sr_tech_id = sr_in.id or IdentityEngine.generate_technical_id()
            db_sr = SalesReturn(
                id=sr_tech_id,
                uuid=sr_tech_id,
                return_no=sr_in.return_no,
                original_invoice_id=orig_invoice.id if orig_invoice else None,
                return_reference_type="WITHOUT_REFERENCE" if is_blind_unreferenced else "WITH_REFERENCE",
                exchange_invoice_id=getattr(sr_in, "exchange_invoice_id", None),
                credit_note_number=credit_note_no,
                date=sr_in.date,
                reason_code=getattr(sr_in, "reason_code", None),
                reason=sr_in.reason,
                tax_total=tax_total,
                grand_total=grand_total,
                is_interstate=sr_in.is_interstate,
                status=sr_in.status or "Completed",
                items=sr_items,

                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
                customer_id=effective_customer_id,
                idempotency_key=idempotency_key,
                policy_id=policy.policy_id,
                policy_version=policy.policy_version,
                policy_scope=policy.resolution_scope,
                policy_snapshot={
                    "values": policy.values,
                    "resolution_source": policy.resolution_source,
                    "resolved_at": policy.resolved_at,
                    "refund_mode": req_refund_mode,
                    "wor_params": {
                        "allow_rate_alteration_wor": wor_params["allow_rate_alteration_wor"],
                        "apply_lsq_for_return_wor": wor_params["apply_lsq_for_return_wor"],
                        "reuse_credit_note": wor_params["reuse_credit_note"],
                    },
                },
            )

            self.db.add(db_sr)
            await self.db.flush()

            _ret_creator = getattr(self.tenant_ctx, "user_id", None) or "system"

            # Process authoritative refund effect & CreditNote ledger via SalesReturnRefundAdapter
            await SalesReturnRefundAdapter.process_sales_return_refund(
                session=self.db,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
                sales_return=db_sr,
                orig_invoice=orig_invoice,
                policy=policy,
                requested_refund_mode=req_refund_mode,
                idempotency_key=idempotency_key,
                actor_user_id=_ret_creator,
                reuse_credit_note=wor_params["reuse_credit_note"],
            )

            # Loyalty REVERSAL hook (atomic, pre-commit)
            from .sales_hook import write_loyalty_redeem
            await write_loyalty_redeem(
                db=self.db,
                return_id=db_sr.id,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
                customer_id=effective_customer_id,
                return_total=grand_total,
                creator=_ret_creator,
            )

            # Commission REVERSAL hook (atomic, pre-commit when referencing an invoice)
            if orig_invoice is not None:
                from .sales_hook import write_commission_reversal
                await write_commission_reversal(
                    db=self.db,
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    sales_return_id=db_sr.id,
                    return_no=db_sr.return_no,
                    orig_invoice_id=orig_invoice.id,
                    orig_invoice_no=orig_invoice.invoice_no,
                    return_total=grand_total,
                    orig_grand_total=Decimal(str(orig_invoice.grand_total or "0.00")),
                    creator=_ret_creator,
                )

            # Record CREDIT_NOTE_CREATED audit event only when an actual credit note was created.
            if db_sr.credit_note_number:
                await ComplianceAuditService.record_audit_event(
                    session=self.db,
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    event_type="CREDIT_NOTE_CREATED",
                    entity_name="SalesReturn",
                    entity_id=db_sr.id,
                    actor_user_id=_ret_creator,
                    action_summary=(
                        f"Credit note {db_sr.credit_note_number} generated "
                        f"{'for invoice ' + str(db_sr.original_invoice_id) if db_sr.original_invoice_id else '(unreferenced)'} "
                        f"via return {db_sr.return_no}"
                    ),
                    after_state={
                        "credit_note_number": db_sr.credit_note_number,
                        "return_no": db_sr.return_no,
                        "invoice_id": db_sr.original_invoice_id,
                        "grand_total": float(db_sr.grand_total),
                    },
                )

            # Record RETURN_CREATED audit event
            await ComplianceAuditService.record_audit_event(
                session=self.db,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
                event_type="RETURN_CREATED",
                entity_name="SalesReturn",
                entity_id=db_sr.id,
                actor_user_id=_ret_creator,
                action_summary=(
                    f"Sales return {db_sr.return_no} ({db_sr.return_reference_type}) created"
                    f"{' for invoice ' + str(db_sr.original_invoice_id) if db_sr.original_invoice_id else ''}"
                ),
                after_state={
                    "invoice_id": db_sr.original_invoice_id,
                    "return_reference_type": db_sr.return_reference_type,
                    "return_no": db_sr.return_no,
                    "policy_id": db_sr.policy_id,
                    "policy_version": db_sr.policy_version,
                    "policy_scope": db_sr.policy_scope,
                    "tax_total": float(db_sr.tax_total),
                    "grand_total": float(db_sr.grand_total),
                },
            )

            await self.db.flush()

            if str(db_sr.status or "").strip().upper() in {"APPROVED", "PROCESSED", "COMPLETED"}:
                from .stock_ledger import MovementRequest, StockLedger

                resolved_warehouse_id = orig_invoice.warehouse_id if orig_invoice else None
                if not resolved_warehouse_id:
                    wh = await InventoryWarehouseResolver(self.db).resolve(
                        company_id=self.tenant_ctx.company_id,
                        branch_id=self.tenant_ctx.branch_id,
                    )
                    resolved_warehouse_id = wh.id if wh else None

                for line_no, (return_item, ref_obj) in enumerate(inventory_return_lines, start=1):
                    line_cond = str(getattr(return_item, "condition", None) or "GOOD").upper()
                    await StockLedger.post(
                        self.db,
                        MovementRequest(
                            company_id=self.tenant_ctx.company_id,
                            branch_id=self.tenant_ctx.branch_id,
                            product_id=return_item.product_id,
                            item_id=getattr(ref_obj, "item_id", None),
                            variant_id=getattr(ref_obj, "variant_id", None) if orig_invoice else None,
                            movement_type="RETURN_INWARD",
                            quantity=Decimal(str(return_item.quantity)),
                            reference_doc_type="SALES_RETURN",
                            reference_doc_id=db_sr.id,
                            warehouse_id=resolved_warehouse_id,
                            batch_no=getattr(ref_obj, "batch_no", None),
                            line_ref=f"return-line-{line_no}",
                            remarks=f"Restock from sales return {db_sr.return_no} [Condition: {line_cond}]",
                            user=_ret_creator,
                            source_module="Sales",
                            business_date=db_sr.date,
                        ),
                    )

            guard.complete(
                document_id=db_sr.id,
                document_no=db_sr.return_no,
                response_payload={"id": db_sr.id, "return_no": db_sr.return_no, "grand_total": str(grand_total)}
            )

        # Re-fetch with eager items to avoid MissingGreenlet during response serialization
        result = await self.db.execute(
            select(SalesReturn)
            .options(selectinload(SalesReturn.items))
            .where(SalesReturn.id == db_sr.id)
        )
        return result.scalars().first()

    async def get_credit_note(self, credit_note_no: str) -> CreditNote:
        """Fetch an authoritative Credit Note by number scoped to active company."""
        res = await self.db.execute(
            select(CreditNote).where(
                CreditNote.company_id == self.tenant_ctx.company_id,
                CreditNote.credit_note_no == credit_note_no,
                CreditNote.is_deleted.is_(False),
            )
        )
        cn = res.scalars().first()
        if not cn:
            raise HTTPException(
                status_code=404,
                detail=f"Credit note '{credit_note_no}' not found.",
            )
        return cn

    async def redeem_credit_note(
        self,
        credit_note_no: str,
        req: CreditNoteRedeemRequest,
        actor_user_id: Optional[str] = None,
    ) -> CreditNote:
        """Atomically redeem a Credit Note (full or partial balance) against a sales/exchange invoice."""
        from .identity.engine import IdentityEngine

        res = await self.db.execute(
            select(CreditNote)
            .where(
                CreditNote.company_id == self.tenant_ctx.company_id,
                CreditNote.credit_note_no == credit_note_no,
                CreditNote.is_deleted.is_(False),
            )
            .with_for_update()
        )
        cn = res.scalars().first()
        if not cn:
            raise HTTPException(
                status_code=404,
                detail=f"Credit note '{credit_note_no}' not found.",
            )
        if cn.status in ("VOID", "EXPIRED", "REDEEMED") or Decimal(str(cn.remaining_balance or 0)) <= Decimal("0.00"):
            raise HTTPException(
                status_code=422,
                detail=f"Credit note '{credit_note_no}' is already {cn.status} and cannot be redeemed.",
            )
        if cn.expires_at and cn.expires_at < datetime.now(timezone.utc):
            cn.status = "EXPIRED"
            await self.db.commit()
            raise HTTPException(
                status_code=422,
                detail=f"Credit note '{credit_note_no}' has expired.",
            )

        inv_res = await self.db.execute(
            select(SalesInvoice).where(
                SalesInvoice.id == req.invoice_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
        )
        target_inv = inv_res.scalars().first()
        if not target_inv:
            raise HTTPException(
                status_code=404,
                detail=f"Exchange invoice '{req.invoice_id}' not found.",
            )

        rem = Decimal(str(cn.remaining_balance)).quantize(Decimal("0.01"))
        requested_amt = Decimal(str(req.amount)).quantize(Decimal("0.01")) if req.amount is not None else rem
        if requested_amt > rem:
            raise HTTPException(
                status_code=422,
                detail=f"Requested redemption ₹{requested_amt} exceeds remaining Credit Note balance ₹{rem}.",
            )

        now = datetime.now(timezone.utc)
        apply_amt = requested_amt

        if cn.reuse_allowed:
            cn.redeemed_amount = (Decimal(str(cn.redeemed_amount or 0)) + apply_amt).quantize(Decimal("0.01"))
            cn.remaining_balance = max(
                Decimal("0.00"),
                (Decimal(str(cn.issued_amount)) - cn.redeemed_amount).quantize(Decimal("0.01")),
            )
            cn.status = "REDEEMED" if cn.remaining_balance <= Decimal("0.00") else "PARTIALLY_USED"
        else:
            # Single-use credit note: close out any residual balance so CHECK (redeemed + remaining = issued) holds
            cn.redeemed_amount = Decimal(str(cn.issued_amount)).quantize(Decimal("0.01"))
            cn.remaining_balance = Decimal("0.00")
            cn.status = "REDEEMED"

        cn.exchange_invoice_id = target_inv.id
        cn.updated_by = actor_user_id or "system"
        cn.modified_at = now

        # Back-link originating SalesReturn.exchange_invoice_id on first exchange
        if cn.sales_return_id:
            sr_res = await self.db.execute(
                select(SalesReturn).where(SalesReturn.id == cn.sales_return_id)
            )
            src_sr = sr_res.scalars().first()
            if src_sr and not src_sr.exchange_invoice_id:
                src_sr.exchange_invoice_id = target_inv.id

        # Record tender settlement entry in PaymentTransaction
        tx_id = IdentityEngine.generate_technical_id()
        tx_no = f"CNRD-{now.strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
        self.db.add(
            PaymentTransaction(
                id=tx_id,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
                transaction_no=tx_no,
                reference_doc_type="SALES_INVOICE",
                reference_doc_id=target_inv.id,
                party_id=target_inv.customer_id or cn.customer_id,
                tender_type="CREDIT_NOTE",
                amount=apply_amt,
                currency="INR",
                idempotency_key=f"CN-REDEEM-{cn.id}-{target_inv.id}",
                status="SUCCESS",
                gateway_reference=f"CN:{cn.credit_note_no}",
                captured_at=now,
                is_active=True,
                is_deleted=False,
                created_by=actor_user_id or "system",
            )
        )

        await ComplianceAuditService.record_audit_event(
            session=self.db,
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
            event_type="CREDIT_NOTE_REDEEMED",
            entity_name="CreditNote",
            entity_id=cn.id,
            actor_user_id=actor_user_id or "system",
            action_summary=f"Credit note {cn.credit_note_no} redeemed for ₹{apply_amt} on invoice {target_inv.invoice_no}",
            after_state={
                "credit_note_no": cn.credit_note_no,
                "exchange_invoice_id": target_inv.id,
                "applied_amount": float(apply_amt),
                "remaining_balance": float(cn.remaining_balance),
                "status": cn.status,
            },
        )

        await self.db.commit()
        await self.db.refresh(cn)
        return cn


    async def list_sales_returns(
        self,
        customer_id: Optional[str] = None,
        search_term: Optional[str] = None,
        skip: int = 0,
        limit: int = 100,
    ) -> List[SalesReturn]:
        stmt = (
            select(SalesReturn, SalesInvoice.customer_name)
            .options(selectinload(SalesReturn.items))
            .outerjoin(SalesInvoice, SalesReturn.original_invoice_id == SalesInvoice.id)
            .where(
                SalesReturn.company_id == self.tenant_ctx.company_id,
                (SalesReturn.branch_id == self.tenant_ctx.branch_id) | (SalesReturn.branch_id.is_(None)),
                SalesReturn.is_deleted == False
            )
        )
        if customer_id:
            stmt = stmt.where(SalesReturn.customer_id == customer_id)
        if search_term:
            term = f"%{search_term.strip()}%"
            stmt = stmt.where(or_(
                SalesReturn.return_no.ilike(term),
                SalesReturn.credit_note_number.ilike(term),
                SalesInvoice.invoice_no.ilike(term),
                SalesInvoice.customer_name.ilike(term),
                func.cast(SalesReturn.date, String).ilike(term),
            ))
        stmt = stmt.order_by(SalesReturn.date.desc(), SalesReturn.created_at.desc()).offset(skip).limit(limit)
        res = await self.db.execute(stmt)
        rows = res.unique().all()
        sales_returns = []
        for sales_return, customer_name in rows:
            sales_return.customer_name = customer_name
            sales_returns.append(sales_return)
        return sales_returns

    async def get_sales_return(self, sr_id: str) -> tuple[SalesReturn, List[SalesReturnItem]]:
        res = await self.db.execute(
            select(SalesReturn)
            .options(selectinload(SalesReturn.items))
            .where(
                SalesReturn.id == sr_id,
                SalesReturn.company_id == self.tenant_ctx.company_id,
                (SalesReturn.branch_id == self.tenant_ctx.branch_id) | (SalesReturn.branch_id.is_(None)),
                SalesReturn.is_deleted == False
            )
        )
        sr = res.scalars().first()

        if not sr:
            raise HTTPException(status_code=404, detail="Sales return not found")
        return sr, sr.items

    # ???????????????????????????????????????????????????????????????
    # Phase 2 — UPDATE / CANCEL / DELETE
    # ???????????????????????????????????????????????????????????????

    # ?? Invoice UPDATE ??????????????????????????????????????????????

    async def update_sales_invoice(
        self, invoice_id: str, update_in: SalesInvoiceUpdate
    ) -> SalesInvoice:
        """
        Partial-update a sales invoice.
        If items are supplied, old items are replaced and totals are server-side re-computed.
        Stock adjustments are NOT made on update; use Sales Returns for stock reversal.
        """
        res = await self.db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(
                SalesInvoice.id         == invoice_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                (SalesInvoice.branch_id == self.tenant_ctx.branch_id) | (SalesInvoice.branch_id.is_(None)),
                SalesInvoice.is_deleted == False,
            )
        )
        invoice = res.scalars().first()
        if not invoice:
            raise HTTPException(status_code=404, detail="Sales invoice not found")

        if str(invoice.status or "").upper() not in {"DRAFT", "HOLD"}:
            raise HTTPException(
                status_code=409,
                detail="Posted tax invoices are immutable. Use the approved cancellation, amendment, credit-note, or debit-note workflow.",
            )

        if str(invoice.source_document_type or "").strip().upper().startswith(("SALES_ORDER", "PACKING_SLIP")):
            raise HTTPException(
                status_code=409,
                detail="Source-backed drafts are immutable. Cancel and recreate the draft from its verified Sales Order or Packing Slip.",
            )

        # Apply scalar patches
        for attr in ("status", "customer_id", "date", "is_interstate",
                     "eway_bill_no", "invoice_no", "customer_name",
                     "customer_gstin", "pos_state"):
            val = getattr(update_in, attr)
            if val is not None:
                setattr(invoice, attr, val)

        if update_in.items is not None:
            # Reassign the collection — delete-orphan cascade handles deleting old items
            # and the unit-of-work inserts new ones in the correct order.
            tax_total   = Decimal("0.00")
            grand_total = Decimal("0.00")
            new_items   = []
            for item in update_in.items:
                product = None
                product_scope = (
                    Product.company_id == self.tenant_ctx.company_id,
                    Product.is_deleted == False,
                )
                if item.variant_id:
                    variant_res = await self.db.execute(
                        select(Product).where(
                            Product.item_variant_id == item.variant_id,
                            *product_scope,
                        )
                    )
                    product = variant_res.scalars().first()

                if not product:
                    identifiers = {
                        str(value).strip()
                        for value in (item.product_id, item.code)
                        if value and str(value).strip()
                    }
                    if identifiers:
                        product_res = await self.db.execute(
                            select(Product).where(
                                or_(
                                    Product.id.in_(identifiers),
                                    Product.code.in_(identifiers),
                                ),
                                *product_scope,
                            )
                        )
                        product = product_res.scalars().first()

                if not product and item.item_id and not item.variant_id:
                    item_res = await self.db.execute(
                        select(Product).where(
                            Product.item_id == item.item_id,
                            *product_scope,
                        ).limit(2)
                    )
                    matching_products = item_res.scalars().all()
                    if len(matching_products) == 1:
                        product = matching_products[0]

                if not product:
                    unresolved_id = item.product_id or item.variant_id or item.item_id or item.code
                    raise HTTPException(
                        status_code=400,
                        detail=f"Item '{unresolved_id}' could not be matched to an active product. Refresh the item from the catalogue and retry.",
                    )
                gst_rate = item.gst_rate if item.gst_rate != Decimal("18.00") or not product.gst_percentage else Decimal(str(product.gst_percentage))
                item_tax   = (item.quantity * item.price
                               * (gst_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
                item_total = (item.quantity * item.price + item_tax).quantize(Decimal("0.01"))
                tax_total   += item_tax
                grand_total += item_total
                canonical_item_id = getattr(item, "item_id", None) or getattr(product, "item_id", None)
                canonical_variant_id = getattr(item, "variant_id", None) or getattr(product, "item_variant_id", None)
                if not (canonical_item_id and canonical_variant_id):
                    from .product_resolution_service import ProductResolutionService
                    c_res = await ProductResolutionService.resolve_by_product_id(
                        session=self.db,
                        company_id=self.tenant_ctx.company_id,
                        product_id=product.id,
                    )
                    if c_res.success and c_res.item_id and c_res.variant_id:
                        canonical_item_id = canonical_item_id or c_res.item_id
                        canonical_variant_id = canonical_variant_id or c_res.variant_id

                new_items.append(SalesInvoiceItem(
                    invoice_id=invoice.id,
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    product_id=product.id,
                    item_id=canonical_item_id,
                    variant_id=canonical_variant_id,
                    code=item.code, name=item.name,
                    quantity=item.quantity, price=item.price,
                    hsn_code=item.hsn_code, gst_rate=item.gst_rate,
                    tax_amount=item_tax, total_amount=item_total,
                ))
            invoice.items       = new_items  # orphans scheduled for DELETE, new for INSERT
            invoice.tax_total   = tax_total
            invoice.grand_total = grand_total
        else:
            if update_in.tax_total   is not None: invoice.tax_total   = update_in.tax_total
            if update_in.grand_total is not None: invoice.grand_total = update_in.grand_total

        invoice.modified_at = datetime.now(timezone.utc)
        self.db.add(invoice)

        # Synchronize PSV on invoice update
        try:
            from .psv_projection import PSVProjectionService
            await PSVProjectionService.sync_updated_invoice(
                session=self.db,
                invoice_id=invoice.id,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
            )
        except Exception as psv_exc:
            logger.warning("PSV synchronization notice on invoice update: %s", psv_exc)

        await self.db.commit()

        result = await self.db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(SalesInvoice.id == invoice.id)
        )
        return result.scalars().first()

    # ─────────────────────────── Submit Draft Sales Invoice ───────────────────────────

    async def submit_draft_sales_invoice(self, invoice_id: str, user: Optional[Any] = None) -> SalesInvoice:
        """
        Promotes an unposted Draft or Suspended Sales Invoice to POSTED.
        Executes authoritative stock deduction via SalesStockAuthority and double-entry GL ledger posting
        via UnifiedAccountingLedgerService through UniversalLifecycleEngine.
        """
        res = await self.db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(
                SalesInvoice.id == invoice_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted == False,
            )
        )
        invoice = res.scalars().first()
        if not invoice:
            raise HTTPException(status_code=404, detail="Sales invoice not found")

        curr_status = str(invoice.status or "").strip().upper()
        if curr_status not in ("DRAFT", "HOLD", "SUSPENDED"):
            raise HTTPException(
                status_code=400,
                detail=f"Only DRAFT or HELD sales invoices can be submitted. Current status: '{invoice.status}'."
            )

        source_document_type = str(invoice.source_document_type or "").strip().upper()
        if source_document_type.startswith(("SALES_ORDER", "PACKING_SLIP")):
            raise HTTPException(
                status_code=409,
                detail="Source-backed drafts are not posted from the invoice draft screen. Re-select the source and use the authorized source-billing workflow.",
            )

        if not invoice.items:
            raise HTTPException(status_code=400, detail="Cannot submit a sales invoice with zero line items.")

        from .lifecycle import UniversalLifecycleEngine, LifecycleTransitionContext
        acting_user = user
        if not acting_user:
            from app.models.auth import User, UserRole
            acting_user = User(
                id=getattr(self.tenant_ctx, "user_id", None) or "SYSTEM",
                username="cashier",
                role=UserRole.CASHIER,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
            )

        state_res = await UniversalLifecycleEngine.get_lifecycle_state(
            db=self.db,
            doc_type="SalesInvoice",
            doc_id=invoice.id,
            tenant_ctx=self.tenant_ctx,
            user=acting_user,
        )

        await UniversalLifecycleEngine.execute_transition(
            db=self.db,
            tenant_ctx=self.tenant_ctx,
            user=acting_user,
            ctx=LifecycleTransitionContext(
                doc_type="SalesInvoice",
                doc_id=invoice.id,
                action="POST",
                expected_version=state_res.version,
                notes=f"Draft invoice {invoice.invoice_no} submitted and posted",
            ),
        )
        await self.db.commit()

        result = await self.db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(SalesInvoice.id == invoice.id)
        )
        return result.scalars().first()

    # ─────────────────────────── Invoice CANCEL (DELETE) ───────────────────────────

    async def cancel_sales_invoice(self, invoice_id: str) -> SalesInvoice:
        """
        Cancel a sales invoice: set status='Cancelled', soft-delete (is_deleted=True),
        and reverse deducted batch stock into warehouse (if invoice was already posted).
        """
        branch_ids = [self.tenant_ctx.branch_id]
        if self.tenant_ctx.branch_id == "BR-MAIN-001":
            branch_ids.append("MAIN")
        res = await self.db.execute(
            select(SalesInvoice)
            .options(selectinload(SalesInvoice.items))
            .where(
                SalesInvoice.id         == invoice_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.branch_id.in_(branch_ids),
                SalesInvoice.is_deleted == False,
            )
            .with_for_update()
        )
        invoice = res.scalars().first()
        if not invoice:
            raise HTTPException(status_code=404, detail="Sales invoice not found")

        from .source_billing import SourceBillingService
        await SourceBillingService(self.db, self.tenant_ctx).reverse_invoice_allocations(invoice)

        is_posted = str(invoice.status or "").strip().upper() in ("POSTED", "SUBMITTED", "CONFIRMED")
        if is_posted:
            from .inventory_wms import InventoryWmsService
            wms_service = InventoryWmsService(self.db, self.tenant_ctx)
            resolver = InventoryWarehouseResolver(self.db)
            wh_id = invoice.warehouse_id
            if not wh_id:
                wh = await resolver.resolve(company_id=self.tenant_ctx.company_id, branch_id=self.tenant_ctx.branch_id)
                wh_id = wh.id

            stock_res = await self.db.execute(
                select(StockMovement)
                .where(
                    StockMovement.company_id == self.tenant_ctx.company_id,
                    StockMovement.reference_doc_type.in_(
                        ("SALES_INVOICE", "Sales Invoice", "SALES INVOICE")
                    ),
                    StockMovement.reference_doc_id == invoice.id,
                    StockMovement.movement_type == "OUTWARD_SALE",
                    StockMovement.is_deleted.is_(False),
                )
                .order_by(StockMovement.created_at, StockMovement.id)
            )
            stock_movements = stock_res.scalars().all()
            if stock_movements:
                for movement in stock_movements:
                    await wms_service.atomic_mutate_batch_stock(
                        product_id=movement.product_id,
                        warehouse_id=movement.warehouse_id or wh_id,
                        batch_no=movement.batch or "BATCH-OPENING",
                        qty_delta=abs(Decimal(str(movement.quantity))),
                        movement_type="SALES_CANCEL",
                        reference_doc_type="Sales Invoice",
                        reference_doc_id=invoice.invoice_no,
                        remarks=f"Stock restored for cancelled sales invoice: {invoice.invoice_no}",
                        item_id=movement.item_id,
                        variant_id=movement.variant_id,
                    )
            else:
                # Legacy invoices may not have an authoritative outward movement.
                for item in invoice.items:
                    if item.product_id and item.quantity > 0:
                        await wms_service.atomic_mutate_batch_stock(
                            product_id=item.product_id,
                            warehouse_id=wh_id,
                            batch_no=item.batch_no or "BATCH-OPENING",
                            qty_delta=Decimal(str(item.quantity)),
                            movement_type="SALES_CANCEL",
                            reference_doc_type="Sales Invoice",
                            reference_doc_id=invoice.invoice_no,
                            remarks=f"Stock restored for cancelled sales invoice: {invoice.invoice_no}",
                            item_id=item.item_id,
                            variant_id=item.variant_id,
                        )

            # Revert customer outstanding if credit sale
            if invoice.customer_id and invoice.customer_id != "CUST-WALKIN":
                cust = await self.crm_service.get_customer(invoice.customer_id)
                if cust and invoice.grand_total:
                    cust.outstanding = max(Decimal("0.00"), Decimal(str(cust.outstanding or "0.00")) - Decimal(str(invoice.grand_total)))
                    cust.modified_at = datetime.now(timezone.utc)
                    self.db.add(cust)

                    credit_entry = CustomerCreditLedgerEntry(
                        id=f"ccle-{uuid.uuid4().hex[:12]}",
                        company_id=self.tenant_ctx.company_id,
                        branch_id=self.tenant_ctx.branch_id,
                        customer_id=cust.id,
                        entry_date=datetime.now(timezone.utc),
                        entry_type="CREDIT",
                        amount=Decimal(str(invoice.grand_total)),
                        balance_after=cust.outstanding,
                        reference_type="SALES_INVOICE_CANCEL",
                        reference_id=invoice.id,
                        notes=f"Reversal for cancelled sales invoice {invoice.invoice_no}",
                    )
                    self.db.add(credit_entry)

            # Authoritative GL Reversal Posting (Phase 1 Canonical Integrity)
            from .unified_ledger import UnifiedAccountingLedgerService
            await UnifiedAccountingLedgerService.post_sales_cancellation_to_gl(
                session=self.db,
                company_id=self.tenant_ctx.company_id,
                invoice_id=invoice.id,
                branch_id=self.tenant_ctx.branch_id,
                reason="Sales invoice cancellation",
                cancelled_by=getattr(self.tenant_ctx, "user_id", None) or "SYSTEM",
            )


        # Stage Transactional Outbox Event
        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="SALES_POSTING",
            payload={
                "event_type": "SalesInvoiceCancelledEvent",
                "invoice_id": invoice.id,
                "invoice_no": invoice.invoice_no,
                "company_id": self.tenant_ctx.company_id,
                "branch_id": self.tenant_ctx.branch_id,
                "grand_total": str(invoice.grand_total),
                "customer_id": invoice.customer_id,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            },
            correlation_id=f"cancel_{invoice.id}",
            event_type="SALES_INVOICE_CANCELLED",
            aggregate_type="SALES_INVOICE",
            aggregate_id=invoice.id,
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
        )

        # Suffix invoice_no with _VOID so the unique (company_id, invoice_no)
        # constraint slot is freed, allowing the same number to be reissued
        # after a correction without a unique-key violation.
        original_no         = invoice.invoice_no
        invoice.invoice_no  = f"{original_no}_VOID_{invoice.id[:8]}"
        invoice.status      = "Cancelled"
        invoice.is_deleted  = True
        invoice.modified_at = datetime.now(timezone.utc)
        self.db.add(invoice)

        # Synchronize PSV cancellation
        from .psv_projection import PSVProjectionService
        await PSVProjectionService.cancel_posted_invoice(
            session=self.db,
            invoice_id=invoice.id,
            company_id=self.tenant_ctx.company_id,
        )

        await self.db.commit()
        await self.db.refresh(invoice)
        return invoice

    # ?? Quotation UPDATE ????????????????????????????????????????????

    async def update_sales_quotation(
        self, q_id: str, update_in: SalesQuotationUpdate
    ) -> SalesQuotation:
        res = await self.db.execute(
            select(SalesQuotation)
            .options(selectinload(SalesQuotation.items))
            .where(
                SalesQuotation.id         == q_id,
                SalesQuotation.company_id == self.tenant_ctx.company_id,
                SalesQuotation.branch_id  == self.tenant_ctx.branch_id,
                SalesQuotation.is_deleted == False,
            )
        )
        q = res.scalars().first()
        if not q:
            raise HTTPException(status_code=404, detail="Sales quotation not found")

        for attr in ("quotation_no", "date", "customer_name", "status", "sales_order_id"):
            val = getattr(update_in, attr)
            if val is not None:
                setattr(q, attr, val)

        if update_in.items is not None:
            await self.db.execute(
                delete(SalesQuotationItem).where(SalesQuotationItem.quotation_id == q.id)
            )
            tax_total   = Decimal("0.00")
            grand_total = Decimal("0.00")
            for item in update_in.items:
                item_tax   = (item.quantity * item.price
                               * (item.gst_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
                item_total = (item.quantity * item.price + item_tax).quantize(Decimal("0.01"))
                tax_total   += item_tax
                grand_total += item_total
                self.db.add(SalesQuotationItem(
                    quotation_id=q.id,
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    product_id=item.product_id, code=item.code, name=item.name,
                    quantity=item.quantity, price=item.price,
                    hsn_code=item.hsn_code, gst_rate=item.gst_rate,
                    tax_amount=item_tax, total_amount=item_total,
                ))
            q.tax_total   = tax_total
            q.grand_total = grand_total
        else:
            if update_in.tax_total   is not None: q.tax_total   = update_in.tax_total
            if update_in.grand_total is not None: q.grand_total = update_in.grand_total

        q.modified_at = datetime.now(timezone.utc)
        self.db.add(q)
        await self.db.commit()

        result = await self.db.execute(
            select(SalesQuotation)
            .options(selectinload(SalesQuotation.items))
            .where(SalesQuotation.id == q.id)
        )
        return result.scalars().first()

    # ?? Quotation DELETE ????????????????????????????????????????????

    async def delete_sales_quotation(self, q_id: str) -> None:
        res = await self.db.execute(
            select(SalesQuotation).where(
                SalesQuotation.id         == q_id,
                SalesQuotation.company_id == self.tenant_ctx.company_id,
                SalesQuotation.branch_id  == self.tenant_ctx.branch_id,
                SalesQuotation.is_deleted == False,
            )
        )
        q = res.scalars().first()
        if not q:
            raise HTTPException(status_code=404, detail="Sales quotation not found")
        q.is_deleted  = True
        q.modified_at = datetime.now(timezone.utc)
        self.db.add(q)
        await self.db.commit()

    # ?? Order UPDATE ????????????????????????????????????????????????

    async def update_sales_order(
        self, so_id: str, update_in: SalesOrderUpdate
    ) -> SalesOrder:
        from .sales_order_calculations import calculate_sales_order_line_amounts

        res = await self.db.execute(
            select(SalesOrder)
            .options(selectinload(SalesOrder.items), selectinload(SalesOrder.reservations))
            .where(
                SalesOrder.id == so_id,
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.branch_id == self.tenant_ctx.branch_id,
                SalesOrder.is_deleted == False,
            )
            .with_for_update()
        )
        so = res.scalars().first()
        if not so:
            raise HTTPException(status_code=404, detail="Sales order not found")

        for attr in (
            "order_no", "date", "customer_name", "status", "source_quotation_id",
            "po_number", "po_date", "delivery_date", "trial_date", "site_code",
            "site_name", "delivery_address", "vendor_code", "customer_id",
            "customer_gstin", "salesperson_id", "remarks", "delivery_terms",
            "payment_terms", "po_metadata", "is_interstate",
        ):
            val = getattr(update_in, attr, None)
            if val is not None:
                setattr(so, attr, val)

        if update_in.items is not None:
            if Decimal(str(so.billed_qty or 0)) > 0:
                raise HTTPException(
                    status_code=409,
                    detail="Cannot replace line items on a Sales Order that already has billed quantities. Use line closure or create a new order.",
                )
            active_res = [
                r for r in (so.reservations or [])
                if not r.is_deleted and str(r.status) in {"ACTIVE", "PARTIAL"}
            ]
            if active_res:
                raise HTTPException(
                    status_code=409,
                    detail="Release active stock reservations before modifying Sales Order items.",
                )
            so.items.clear()
            await self.db.flush()
            tax_total = Decimal("0.00")
            grand_total = Decimal("0.00")
            basic_total = Decimal("0.00")
            total_qty = Decimal("0.0000")
            for idx, item in enumerate(update_in.items, start=1):
                item_product_id = (item.product_id or item.code or "").strip()
                item_code = (item.code or "").strip()
                product = (await self.db.execute(select(Product).filter(
                    (Product.id == item_product_id) | (Product.code == item_product_id) | (Product.code == item_code),
                    Product.is_deleted.is_(False),
                    Product.company_id == self.tenant_ctx.company_id,
                ))).scalars().first()
                if not product:
                    raise HTTPException(status_code=400, detail=f"Product '{item_product_id or item_code}' not found in active tenant.")
                gst_rate = item.gst_rate if item.gst_rate != Decimal("18.00") or not product.gst_percentage else Decimal(str(product.gst_percentage))
                discount_amount, taxable_value, item_tax, item_total = calculate_sales_order_line_amounts(
                    item.quantity,
                    item.price,
                    item.discount_percent,
                    item.discount_amount,
                    gst_rate,
                )
                tax_total += item_tax
                grand_total += item_total
                basic_total += (Decimal(str(item.quantity)) * Decimal(str(item.price))).quantize(Decimal("0.01"))
                total_qty += Decimal(str(item.quantity))
                so.items.append(SalesOrderItem(
                    order_id=so.id,
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    product_id=product.id,
                    item_id=product.item_id,
                    variant_id=item.variant_id or product.item_variant_id,
                    code=product.code,
                    name=product.name,
                    quantity=item.quantity,
                    price=item.price,
                    discount_percent=item.discount_percent,
                    discount_amount=discount_amount,
                    hsn_code=item.hsn_code or product.hsn_code,
                    gst_rate=gst_rate,
                    tax_amount=item_tax,
                    total_amount=item_total,
                    sr_no=item.sr_no or idx,
                    article_no=item.article_no,
                    ean=item.ean or product.barcode,
                    vendor_style=item.vendor_style,
                    color=item.color,
                    size=item.size,
                    uom=item.uom or "EA",
                    mrp=item.mrp or product.mrp,
                    taxable_value=taxable_value,
                    line_total=item_total,
                    delivery_date=item.delivery_date or so.delivery_date,
                    site_code=item.site_code or so.site_code,
                    billed_quantity=Decimal("0.0000"),
                    pending_quantity=item.quantity,
                    line_status="OPEN",
                    measurements_json=item.measurements_json,
                    item_remarks=item.item_remarks,
                    linked_purchase_order_id=item.linked_purchase_order_id,
                ))
            so.basic_total = basic_total
            so.tax_total = tax_total
            so.grand_total = grand_total
            so.total_qty = total_qty
            so.pending_qty = total_qty
            so.pending_value = grand_total
        else:
            if update_in.tax_total is not None:
                so.tax_total = update_in.tax_total
            if update_in.grand_total is not None:
                so.grand_total = update_in.grand_total

        so.modified_at = datetime.now(timezone.utc)
        self.db.add(so)
        await self.db.commit()

        updated_order, _, _ = await self.get_sales_order(so.id)
        return updated_order

    # ?? Order DELETE ????????????????????????????????????????????????

    async def delete_sales_order(self, so_id: str) -> None:
        res = await self.db.execute(
            select(SalesOrder).where(
                SalesOrder.id         == so_id,
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.branch_id  == self.tenant_ctx.branch_id,
                SalesOrder.is_deleted == False,
            )
        )
        so = res.scalars().first()
        if not so:
            raise HTTPException(status_code=404, detail="Sales order not found")
        so.is_deleted  = True
        so.modified_at = datetime.now(timezone.utc)
        self.db.add(so)
        await self.db.commit()

    async def close_or_cancel_sales_order_line(
        self,
        order_id: str,
        line_id: int,
        action: str,
        request: SalesOrderLineActionRequest,
        user_name: str,
    ) -> SalesOrderItem:
        if action not in {"close", "cancel"}:
            raise HTTPException(status_code=400, detail="Sales Order line action must be close or cancel.")
        result = await self.db.execute(
            select(SalesOrderItem)
            .join(SalesOrder, SalesOrder.id == SalesOrderItem.order_id)
            .where(
                SalesOrderItem.id == line_id,
                SalesOrderItem.order_id == order_id,
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.branch_id == self.tenant_ctx.branch_id,
                SalesOrder.is_deleted == False,
            )
            .with_for_update()
        )
        line = result.scalars().first()
        if not line:
            raise HTTPException(status_code=404, detail="Sales Order line not found")
        if line.line_status in {"BILLED", "CANCELLED", "CLOSED"}:
            raise HTTPException(status_code=400, detail=f"Cannot change line with status '{line.line_status}'.")
        line.line_status = "CANCELLED" if action == "cancel" else "CLOSED"
        line.closure_reason = request.reason.strip()
        line.closed_at = datetime.now(timezone.utc)
        line.closed_by = user_name
        line.pending_quantity = Decimal("0.0000")
        self.db.add(line)

        # Auto-release any active stock reservations tied to this line
        res_rows = (await self.db.execute(
            select(SalesOrderReservation).where(
                SalesOrderReservation.order_item_id == line.id,
                SalesOrderReservation.company_id == self.tenant_ctx.company_id,
                SalesOrderReservation.status.in_(["ACTIVE", "PARTIAL"]),
                SalesOrderReservation.is_deleted == False,
            ).with_for_update()
        )).scalars().all()
        for res_row in res_rows:
            open_qty = max(
                Decimal("0.0000"),
                Decimal(str(res_row.reserved_quantity or 0))
                - Decimal(str(res_row.released_quantity or 0))
                - Decimal(str(res_row.consumed_quantity or 0)),
            )
            if open_qty > 0:
                prod = (await self.db.execute(
                    select(Product).where(Product.id == res_row.product_id).with_for_update()
                )).scalars().first()
                if prod:
                    prod.reserved_stock = max(Decimal("0.0000"), Decimal(str(prod.reserved_stock or 0)) - open_qty)
                res_row.released_quantity = Decimal(str(res_row.released_quantity or 0)) + open_qty
            res_row.status = "RELEASED"
            res_row.release_reason = f"Line {line.line_status}: {line.closure_reason}"

        # Recompute parent SalesOrder pending totals & lifecycle state
        order = (await self.db.execute(
            select(SalesOrder).options(selectinload(SalesOrder.items)).where(SalesOrder.id == order_id).with_for_update()
        )).scalars().first()
        if order:
            remaining_qty = Decimal("0.0000")
            remaining_val = Decimal("0.00")
            all_terminal = True
            for item in order.items:
                if item.line_status not in {"BILLED", "CLOSED", "CANCELLED"}:
                    all_terminal = False
                    pq = Decimal(str(item.pending_quantity or 0))
                    remaining_qty += pq
                    remaining_val += (pq * Decimal(str(item.price or 0))).quantize(Decimal("0.01"))
            order.pending_qty = remaining_qty
            order.pending_value = remaining_val
            if all_terminal:
                order.fulfillment_status = "FULLY_BILLED" if Decimal(str(order.billed_qty or 0)) > 0 else "CLOSED"
                order.status = "Completed" if Decimal(str(order.billed_qty or 0)) > 0 else "Closed"

        await self.db.commit()
        await self.db.refresh(line)
        return line

    async def list_sales_order_advances(self, order_id: str) -> List[SalesOrderAdvanceReceipt]:
        so, _, _ = await self.get_sales_order(order_id)
        res = await self.db.execute(
            select(SalesOrderAdvanceReceipt)
            .where(
                SalesOrderAdvanceReceipt.order_id == so.id,
                SalesOrderAdvanceReceipt.company_id == self.tenant_ctx.company_id,
                SalesOrderAdvanceReceipt.is_deleted == False,
            )
            .order_by(SalesOrderAdvanceReceipt.received_at.desc())
        )
        return list(res.scalars().all())

    async def record_sales_order_advance(
        self,
        order_id: str,
        adv_in: SalesOrderAdvanceReceiptCreate,
        user_id: Optional[str] = None,
    ) -> SalesOrderAdvanceReceipt:
        from ..models.pos import Shift, ShiftCashTransaction

        order = (await self.db.execute(
            select(SalesOrder).where(
                SalesOrder.id == order_id,
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.branch_id == self.tenant_ctx.branch_id,
                SalesOrder.is_deleted == False,
            ).with_for_update()
        )).scalars().first()
        if not order:
            raise HTTPException(status_code=404, detail="Sales order not found")
        if str(order.status or "").upper() in {"CANCELLED", "CLOSED", "REJECTED", "COMPLETED"}:
            raise HTTPException(status_code=409, detail=f"Cannot collect advance for Sales Order in status '{order.status}'.")

        amount = Decimal(str(adv_in.amount)).quantize(Decimal("0.01"))
        if amount <= 0:
            raise HTTPException(status_code=422, detail="Advance receipt amount must be greater than zero.")
        current_paid = Decimal(str(order.advance_paid_total or 0))
        grand_total = Decimal(str(order.grand_total or 0))
        if grand_total > 0 and (current_paid + amount) > grand_total:
            raise HTTPException(
                status_code=409,
                detail=f"Total advance ({current_paid + amount}) cannot exceed Sales Order value ({grand_total}).",
            )

        tender_type = str(adv_in.tender_type or "CASH").strip().upper().replace(" ", "_")
        if tender_type not in {"CASH", "CARD", "UPI", "CHEQUE", "BANK_TRANSFER"}:
            raise HTTPException(status_code=422, detail=f"Unsupported advance tender type '{adv_in.tender_type}'.")

        shift_id = adv_in.shift_id
        if not shift_id and self.tenant_ctx.branch_id:
            open_shift = (await self.db.execute(
                select(Shift).where(
                    Shift.company_id == self.tenant_ctx.company_id,
                    Shift.branch_id == self.tenant_ctx.branch_id,
                    Shift.status == "OPEN",
                    Shift.is_deleted == False,
                ).order_by(Shift.opened_at.desc()).limit(1)
            )).scalars().first()
            if open_shift:
                shift_id = open_shift.id

        seq_alloc = await DocumentsEngine.allocate_next_number_in_transaction(
            session=self.db,
            company_id=self.tenant_ctx.company_id,
            document_type="ADVANCE_RCPT",
            branch_id=self.tenant_ctx.branch_id,
            company_code=self.tenant_ctx.company_id,
            created_by=user_id or "SYSTEM",
        )
        adv_id = f"adv-{uuid.uuid4().hex[:20]}"
        receipt = SalesOrderAdvanceReceipt(
            id=adv_id,
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
            order_id=order.id,
            customer_id=order.customer_id,
            shift_id=shift_id,
            payment_mode_id=adv_in.payment_mode_id,
            receipt_no=seq_alloc.document_no,
            reason_code=adv_in.reason_code or "ADV-RCPT",
            tender_type=tender_type,
            amount=amount,
            adjusted_amount=Decimal("0.00"),
            refunded_amount=Decimal("0.00"),
            reference_no=adv_in.reference_no,
            remarks=adv_in.remarks,
            status="ACTIVE",
            received_by=user_id,
            created_by=user_id,
        )
        self.db.add(receipt)
        order.advance_paid_total = (current_paid + amount).quantize(Decimal("0.01"))

        if tender_type == "CASH" and shift_id:
            shift_obj = (await self.db.execute(
                select(Shift).where(Shift.id == shift_id, Shift.status == "OPEN").with_for_update()
            )).scalars().first()
            if shift_obj:
                shift_obj.cash_in_total = Decimal(str(shift_obj.cash_in_total or 0)) + amount
                self.db.add(ShiftCashTransaction(
                    id=f"sct-{uuid.uuid4().hex[:20]}",
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    shift_id=shift_id,
                    transaction_type="CASH_IN",
                    event_subtype="SO_ADVANCE_RECEIPT",
                    amount=amount,
                    reason=f"Sales Order Advance {seq_alloc.document_no} for {order.order_no}",
                    performed_by=user_id or "SYSTEM",
                    receipt_ref=seq_alloc.document_no,
                ))

        await self.db.commit()
        await self.db.refresh(receipt)
        return receipt

    async def refund_sales_order_advance(
        self,
        order_id: str,
        advance_id: str,
        reason: str,
        user_id: Optional[str] = None,
    ) -> SalesOrderAdvanceReceipt:
        order = (await self.db.execute(
            select(SalesOrder).where(
                SalesOrder.id == order_id,
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.branch_id == self.tenant_ctx.branch_id,
                SalesOrder.is_deleted == False,
            ).with_for_update()
        )).scalars().first()
        if not order:
            raise HTTPException(status_code=404, detail="Sales order not found")

        receipt = (await self.db.execute(
            select(SalesOrderAdvanceReceipt).where(
                SalesOrderAdvanceReceipt.id == advance_id,
                SalesOrderAdvanceReceipt.order_id == order.id,
                SalesOrderAdvanceReceipt.company_id == self.tenant_ctx.company_id,
                SalesOrderAdvanceReceipt.is_deleted == False,
            ).with_for_update()
        )).scalars().first()
        if not receipt:
            raise HTTPException(status_code=404, detail="Advance receipt not found")
        remaining = Decimal(str(receipt.amount or 0)) - Decimal(str(receipt.adjusted_amount or 0)) - Decimal(str(receipt.refunded_amount or 0))
        if remaining <= 0:
            raise HTTPException(status_code=409, detail="No unadjusted advance balance remains to refund.")
        receipt.refunded_amount = Decimal(str(receipt.refunded_amount or 0)) + remaining
        receipt.status = "REFUNDED"
        receipt.remarks = f"{receipt.remarks or ''} | Refunded: {reason.strip()}".strip(" |")
        receipt.updated_by = user_id
        order.advance_paid_total = max(
            Decimal("0.00"),
            Decimal(str(order.advance_paid_total or 0)) - remaining,
        )
        await self.db.commit()
        await self.db.refresh(receipt)
        return receipt

    async def recall_sales_orders(self, q: Optional[str] = None, limit: int = 25) -> List[Dict[str, Any]]:
        """Fast POS counter recall search by Order No, Customer Name, Mobile Phone, or PO Number."""
        stmt = (
            select(SalesOrder, Customer.mobile)
            .outerjoin(Customer, Customer.id == SalesOrder.customer_id)
            .options(selectinload(SalesOrder.items))
            .where(
                SalesOrder.company_id == self.tenant_ctx.company_id,
                SalesOrder.is_deleted == False,
                SalesOrder.fulfillment_status != "FULLY_BILLED",
                SalesOrder.status.notin_(["Cancelled", "Closed", "Rejected", "Completed"]),
            )
        )
        if self.tenant_ctx.branch_id:
            stmt = stmt.where(
                (SalesOrder.branch_id == self.tenant_ctx.branch_id) | (SalesOrder.branch_id.is_(None))
            )
        if q and q.strip():
            term = f"%{q.strip()}%"
            stmt = stmt.where(
                or_(
                    SalesOrder.order_no.ilike(term),
                    SalesOrder.customer_name.ilike(term),
                    SalesOrder.po_number.ilike(term),
                    Customer.mobile.ilike(term),
                )
            )
        stmt = stmt.order_by(SalesOrder.date.desc(), SalesOrder.created_at.desc()).limit(limit)
        rows = (await self.db.execute(stmt)).all()
        results: List[Dict[str, Any]] = []
        for so, phone in rows:
            paid = Decimal(str(so.advance_paid_total or 0))
            adj = Decimal(str(so.advance_adjusted_total or 0))
            results.append({
                "id": so.id,
                "order_no": so.order_no,
                "date": so.date,
                "delivery_date": so.delivery_date,
                "trial_date": so.trial_date,
                "customer_id": so.customer_id,
                "customer_name": so.customer_name,
                "customer_phone": phone,
                "customer_gstin": so.customer_gstin,
                "po_number": so.po_number,
                "total_qty": so.total_qty or Decimal("0"),
                "billed_qty": so.billed_qty or Decimal("0"),
                "pending_qty": so.pending_qty or Decimal("0"),
                "grand_total": so.grand_total or Decimal("0"),
                "pending_value": so.pending_value or Decimal("0"),
                "advance_paid_total": paid,
                "advance_adjusted_total": adj,
                "advance_available_total": max(Decimal("0.00"), paid - adj),
                "status": so.status,
                "fulfillment_status": so.fulfillment_status or "UNFULFILLED",
                "line_count": len(so.items or []),
            })
        return results

    # ?? Return UPDATE ???????????????????????????????????????????????

    async def update_sales_return(
        self, sr_id: str, update_in: SalesReturnUpdate
    ) -> SalesReturn:
        res = await self.db.execute(
            select(SalesReturn)
            .options(selectinload(SalesReturn.items))
            .where(
                SalesReturn.id         == sr_id,
                SalesReturn.company_id == self.tenant_ctx.company_id,
                SalesReturn.branch_id  == self.tenant_ctx.branch_id,
                SalesReturn.is_deleted == False,
            )
        )
        sr = res.scalars().first()
        if not sr:
            raise HTTPException(status_code=404, detail="Sales return not found")

        for attr in ("return_no", "original_invoice_id", "credit_note_number",
                     "date", "reason", "is_interstate", "status"):
            val = getattr(update_in, attr)
            if val is not None:
                setattr(sr, attr, val)

        if update_in.items is not None:
            await self.db.execute(
                delete(SalesReturnItem).where(SalesReturnItem.return_id == sr.id)
            )
            orig_inv_res = await self.db.execute(
                select(SalesInvoice).options(selectinload(SalesInvoice.items)).where(
                    SalesInvoice.id == sr.original_invoice_id,
                    SalesInvoice.company_id == self.tenant_ctx.company_id,
                )
            )
            orig_inv = orig_inv_res.scalars().first()
            orig_inv_map = {it.product_id: it for it in orig_inv.items} if orig_inv else {}

            tax_total   = Decimal("0.00")
            grand_total = Decimal("0.00")
            for item in update_in.items:
                item_tax   = (item.quantity * item.price
                               * (item.gst_rate / Decimal("100.00"))).quantize(Decimal("0.01"))
                item_total = (item.quantity * item.price + item_tax).quantize(Decimal("0.01"))
                tax_total   += item_tax
                grand_total += item_total

                inv_it = orig_inv_map.get(item.product_id)
                ret_item_id = getattr(item, "item_id", None) or (inv_it.item_id if inv_it else None)
                ret_variant_id = getattr(item, "variant_id", None) or (inv_it.variant_id if inv_it else None)

                self.db.add(SalesReturnItem(
                    return_id=sr.id,
                    company_id=self.tenant_ctx.company_id,
                    branch_id=self.tenant_ctx.branch_id,
                    product_id=item.product_id,
                    item_id=ret_item_id,
                    variant_id=ret_variant_id,
                    code=item.code, name=item.name,
                    quantity=item.quantity, price=item.price,
                    gst_rate=item.gst_rate,
                    tax_amount=item_tax, total_amount=item_total,
                ))
            sr.tax_total   = tax_total
            sr.grand_total = grand_total
        else:
            if update_in.tax_total   is not None: sr.tax_total   = update_in.tax_total
            if update_in.grand_total is not None: sr.grand_total = update_in.grand_total

        sr.modified_at = datetime.now(timezone.utc)
        self.db.add(sr)
        await self.db.commit()

        result = await self.db.execute(
            select(SalesReturn)
            .options(selectinload(SalesReturn.items))
            .where(SalesReturn.id == sr.id)
        )
        return result.scalars().first()

    # ?? Return DELETE ???????????????????????????????????????????????

    async def delete_sales_return(self, sr_id: str) -> None:
        res = await self.db.execute(
            select(SalesReturn).where(
                SalesReturn.id         == sr_id,
                SalesReturn.company_id == self.tenant_ctx.company_id,
                SalesReturn.branch_id  == self.tenant_ctx.branch_id,
                SalesReturn.is_deleted == False,
            )
        )
        sr = res.scalars().first()
        if not sr:
            raise HTTPException(status_code=404, detail="Sales return not found")
        sr.is_deleted  = True
        sr.modified_at = datetime.now(timezone.utc)
        self.db.add(sr)
        await self.db.commit()


    # ??????????????????????????? Phase 4B: Workflow ?????????????????????????????

    async def approve_sales_invoice(self, invoice_id: str) -> SalesInvoice:
        """
        Approve a sales invoice: Draft → Confirmed.
        Sets status='Confirmed' and updates modified_at.
        """
        res = await self.db.execute(
            select(SalesInvoice).where(
                SalesInvoice.id         == invoice_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.branch_id  == self.tenant_ctx.branch_id,
                SalesInvoice.is_deleted == False,
            )
        )
        invoice = res.scalars().first()
        if not invoice:
            raise HTTPException(status_code=404, detail="Sales invoice not found")
        if invoice.status not in ("Draft", "Submitted"):
            raise HTTPException(
                status_code=400,
                detail=f"Cannot approve an invoice with status '{invoice.status}'.",
            )
        invoice.status      = "Confirmed"
        invoice.modified_at = datetime.now(timezone.utc)
        self.db.add(invoice)
        await self.db.commit()
        await self.db.refresh(invoice)
        return invoice

    # ??????????????????????????? Phase 4B: Convert Quotation ????????????????????

    async def convert_quotation_to_invoice(self, q_id: str) -> SalesInvoice:
        """
        Convert a sales quotation to a sales invoice.
        - Quotation status must be Draft or Approved.
        - Creates a new SalesInvoice from the quotation's lines.
        - Marks the quotation status as 'Converted'.
        """
        q_res = await self.db.execute(
            select(SalesQuotation)
            .options(selectinload(SalesQuotation.items))
            .where(
                SalesQuotation.id         == q_id,
                SalesQuotation.company_id == self.tenant_ctx.company_id,
                SalesQuotation.branch_id  == self.tenant_ctx.branch_id,
                SalesQuotation.is_deleted == False,
            )
        )
        quotation = q_res.scalars().first()
        if not quotation:
            raise HTTPException(status_code=404, detail="Quotation not found")
        if quotation.status not in ("Draft", "Approved", "Submitted"):
            raise HTTPException(
                status_code=400,
                detail=f"Cannot convert a quotation with status '{quotation.status}'.",
            )
        if not quotation.items:
            raise HTTPException(status_code=400, detail="Quotation has no line items to convert.")

        # Build invoice from quotation
        tech_id, id_code = await IdentityEngine.allocate_internal(
            session=self.db,
            entity_type="SALES_INVOICE",
            group_code="SAL",
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
            purpose="CONVERT_QUOTATION",
        )
        invoice_id = tech_id
        invoice = SalesInvoice(
            id           = invoice_id,
            uuid         = invoice_id,
            identity_code= id_code,
            company_id   = self.tenant_ctx.company_id,
            branch_id    = self.tenant_ctx.branch_id,
            invoice_no   = id_code,
            status       = "Draft",
            payment_mode = "Cash",
            tax_total    = Decimal("0.00"),
            grand_total  = quotation.grand_total or Decimal("0.00"),
        )
        self.db.add(invoice)

        for q_item in quotation.items:
            line_price = Decimal(str(q_item.price))
            line_qty   = Decimal(str(q_item.quantity))
            line_total = line_price * line_qty
            canonical_item_id = getattr(q_item, "item_id", None)
            canonical_variant_id = getattr(q_item, "variant_id", None)
            if not (canonical_item_id and canonical_variant_id):
                p_res = await self.db.execute(select(Product).where(
                    (Product.id == q_item.product_id) | (Product.code == q_item.product_id),
                    Product.company_id == self.tenant_ctx.company_id,
                    Product.is_deleted == False,
                ))
                product = p_res.scalars().first()
                if product:
                    canonical_item_id = product.item_id
                    canonical_variant_id = product.item_variant_id
                    if not (canonical_item_id and canonical_variant_id):
                        from .product_resolution_service import ProductResolutionService
                        c_res = await ProductResolutionService.resolve_by_product_id(
                            session=self.db,
                            company_id=self.tenant_ctx.company_id,
                            product_id=product.id,
                        )
                        if c_res.success and c_res.item_id and c_res.variant_id:
                            canonical_item_id = c_res.item_id
                            canonical_variant_id = c_res.variant_id

            inv_item_id = IdentityEngine.generate_technical_id()
            inv_item = SalesInvoiceItem(
                uuid         = inv_item_id,
                company_id   = self.tenant_ctx.company_id,
                branch_id    = self.tenant_ctx.branch_id,
                invoice_id   = invoice.id,
                product_id   = q_item.product_id,
                item_id      = canonical_item_id,
                variant_id   = canonical_variant_id,
                code         = q_item.code,
                name         = q_item.name,
                quantity     = line_qty,
                price        = line_price,
                gst_rate     = q_item.gst_rate or Decimal("0"),
                tax_amount   = Decimal("0.00"),
                total_amount = line_total,
            )
            self.db.add(inv_item)

        # Mark quotation converted
        quotation.status      = "Converted"
        quotation.modified_at = datetime.now(timezone.utc)
        self.db.add(quotation)

        await self.db.commit()
        await self.db.refresh(invoice)
        return invoice
