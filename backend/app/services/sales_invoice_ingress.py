"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-12-20
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal

@SmritiCapability(
    entity="sales_invoice",
    capability="sales_invoice.transaction_browser",
    role="ADAPTER",
    canonicalOwner="src/components/billing/InvoicingTransactionBrowserModal.tsx"
)
"""

import uuid
from decimal import Decimal, InvalidOperation
from typing import Optional

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from ..api.deps import TenantContext
from ..core.sales_channels import channel_requires_store_location
from ..models.sales import SalesInvoice
from ..schemas.canonical_posting import (
    CanonicalAdjustmentItem,
    CanonicalPostingContext,
    CanonicalPostingLineItem,
    CanonicalPostingRequest,
    CanonicalTenderItem,
)
from ..schemas.customer_po import CustomerPOBillingLine, CustomerPOBillingRequest
from ..schemas.sales import SalesInvoiceCreate
from .canonical_sales_writer import CanonicalSalesPostingWriter
from .customer_po_policy import validate_customer_po_billing


async def create_sales_invoice_via_canonical(
    db: AsyncSession,
    tenant_ctx: TenantContext,
    invoice_in: SalesInvoiceCreate,
    *,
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
    Canonical ingress adapter for SalesInvoiceCreate payloads.
    Decouples SalesService, CustomerPOService, and SourceBillingService from cyclical imports.
    """
    if idempotency_key:
        idempotency_key = str(idempotency_key).strip()
        if not idempotency_key:
            idempotency_key = None
        elif len(idempotency_key) > 50:
            raise HTTPException(status_code=400, detail="Idempotency-Key must not exceed 50 characters.")

    if getattr(invoice_in, "customer_po_id", None):
        if getattr(invoice_in, "source_document_type", None) != "CUSTOMER_PO":
            raise HTTPException(status_code=400, detail="Customer PO invoices must declare source_document_type=CUSTOMER_PO.")
        po_request = CustomerPOBillingRequest(
            invoice={"customer_id": invoice_in.customer_id},
            lines=[
                CustomerPOBillingLine(customer_po_line_id=item.customer_po_line_id, quantity=item.quantity)
                for item in invoice_in.items
                if item.customer_po_line_id
            ],
        )
        if len(po_request.lines) != len(invoice_in.items):
            raise HTTPException(status_code=400, detail="Every Customer PO invoice line must reference a Customer PO line.")
        await validate_customer_po_billing(db, tenant_ctx, invoice_in.customer_po_id, po_request)

    source_document_type = str(getattr(invoice_in, "source_document_type", "") or "").strip().upper()
    if source_document_type.startswith(("SALES_ORDER", "PACKING_SLIP")) and not source_billing_authorized:
        raise HTTPException(
            status_code=410,
            detail="Sales Order and Packing Slip invoices must use the atomic /billing/sources/commit workflow.",
        )

    effective_idemp_key = idempotency_key or f"TX-SALES-{uuid.uuid4().hex[:16]}"
    client_inv_no = (
        invoice_in.invoice_no
        if invoice_in.invoice_no and invoice_in.invoice_no.upper() not in ["AUTO", "D1DS13-1"]
        else None
    )

    ctx = CanonicalPostingContext(
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id or "MAIN",
        warehouse_id=invoice_in.warehouse_id,
        dispatch_from_location_id=invoice_in.dispatch_from_location_id,
        shift_id=getattr(invoice_in, "shift_id", None),
        cashier_id=getattr(tenant_ctx, "user_id", None) or getattr(invoice_in, "salesperson_id", None),
        terminal_id=getattr(invoice_in, "terminal_id", None),
        counter_id=getattr(invoice_in, "counter_id", None),
        idempotency_key=effective_idemp_key,
        client_invoice_no=client_inv_no,
        source_channel=getattr(invoice_in, "source_document_type", None)
        or ("CUSTOMER_PO" if getattr(invoice_in, "customer_po_id", None) else "DIRECT"),
        sales_channel=getattr(invoice_in, "sales_channel", None),
        allow_negative_stock=False,
        supervisor_override_code=getattr(invoice_in, "supervisor_override_code", None),
    )

    if channel_requires_store_location(ctx.source_channel):
        if not getattr(invoice_in, "delivery_location_id", None) or not getattr(invoice_in, "delivery_store_code", None):
            raise HTTPException(
                status_code=400,
                detail="SMRITI-VAL-004: Delivery Location / Store Code is mandatory when billing under Modern Trade or store-tracked sales channel. Please select a valid store location.",
            )

    canonical_items = []
    for it in invoice_in.items:
        canonical_items.append(
            CanonicalPostingLineItem(
                code=it.code,
                quantity=it.quantity,
                unit_price=it.price,
                name=it.name,
                variant_id=it.variant_id,
                product_id=it.product_id,
                item_id=it.item_id,
                batch_no=it.batch_no,
                batch_id=getattr(it, "batch_id", None),
                serial_id=getattr(it, "serial_id", None),
                warehouse_location_id=getattr(it, "warehouse_location_id", None),
                gst_rate=it.gst_rate,
                hsn_code=it.hsn_code,
                disc_pct=it.disc_pct or Decimal("0.00"),
                disc_amt=it.disc_amt or Decimal("0.00"),
                is_tax_inclusive=it.is_tax_inclusive,
                mrp=it.mrp,
                customer_po_line_id=it.customer_po_line_id,
                source_line_type=it.source_line_type,
                source_line_id=it.source_line_id,
                category=it.category,
                brand=it.brand,
                salesperson_id=getattr(it, "salesperson_id", None),
                salesperson_code=getattr(it, "salesperson_code", None),
                salesperson_name=getattr(it, "salesperson_name", None),
            )
        )

    tenders = []
    paid_amount = Decimal(str(getattr(invoice_in, "paid_amount", None) or "0.00"))
    payment_mode = (invoice_in.payment_mode or "CASH").strip().upper().replace("-", "_").replace(" ", "_")
    payment_rows = (invoice_in.rule_snapshots or {}).get("payments", [])
    if payment_mode != "CREDIT" and isinstance(payment_rows, list) and payment_rows:
        tender_total = Decimal("0.00")
        tender_type_aliases = {
            "CREDIT_CARD": "CARD",
            "DEBIT_CARD": "CARD",
            "CHECK": "CHEQUE",
            "NEFT": "BANK_TRANSFER",
            "RTGS": "BANK_TRANSFER",
            "IMPS": "BANK_TRANSFER",
            "WIRE": "BANK_TRANSFER",
            "ON_ACCOUNT": "CREDIT",
        }
        for row in payment_rows:
            if not isinstance(row, dict):
                raise HTTPException(status_code=422, detail="Each settlement payment must be an object.")
            try:
                amount = Decimal(str(row.get("amount", "0.00")))
            except (InvalidOperation, TypeError, ValueError):
                raise HTTPException(status_code=422, detail="Settlement payment amount must be a valid decimal.")
            if not amount.is_finite() or amount < Decimal("0.00"):
                raise HTTPException(status_code=422, detail="Settlement payment amount must be finite and non-negative.")
            if amount == Decimal("0.00"):
                continue
            raw_tender_type = str(row.get("mode") or row.get("tender_type") or "").strip().upper().replace("-", "_").replace(" ", "_")
            tender_type = tender_type_aliases.get(raw_tender_type, raw_tender_type)
            if not tender_type:
                raise HTTPException(status_code=422, detail="Settlement payment mode is required for every positive payment.")
            tenders.append(
                CanonicalTenderItem(
                    tender_type=tender_type,
                    amount=amount,
                    reference_no=str(row.get("refNo") or row.get("reference_no") or "").strip() or None,
                    notes=str(row.get("bankDetails") or row.get("notes") or "").strip() or None,
                )
            )
            tender_total += amount
        if tenders and tender_total.quantize(Decimal("0.01")) != paid_amount.quantize(Decimal("0.01")):
            raise HTTPException(
                status_code=422,
                detail="Settlement payment allocations must equal the invoice paid amount after change is returned.",
            )
    elif paid_amount > Decimal("0.00"):
        tenders.append(
            CanonicalTenderItem(
                tender_type=(invoice_in.payment_mode or "CASH").upper(),
                amount=paid_amount,
            )
        )

    parsed_adjustments = list(getattr(invoice_in, "adjustments", None) or [])
    if not parsed_adjustments and invoice_in.rule_snapshots:
        for tr in invoice_in.rule_snapshots.get("transporterRows") or []:
            amt = Decimal(str(tr.get("amount", 0) or 0))
            if amt > 0:
                parsed_adjustments.append(
                    CanonicalAdjustmentItem(
                        code=str(tr.get("code") or "FREIGHT"),
                        name=str(tr.get("description") or "Transporter Freight"),
                        adjustment_type="ADDON",
                        rate_type="FIXED",
                        rate_value=Decimal(str(tr.get("rateAmt") or tr.get("amount") or 0)),
                        amount=amt,
                        timing="POST_TAX" if tr.get("timing") in ("BELOW_TAX", "POST_TAX") else "PRE_TAX",
                        tax_treatment=tr.get("taxTreatment") or ("SPECIFIC_SAC" if tr.get("gstRate") else "COMPOSITE"),
                        gst_rate=Decimal(str(tr.get("gstRate"))) if tr.get("gstRate") is not None else None,
                        sac_code=str(tr.get("sacCode") or "9965"),
                    )
                )
        for ar in invoice_in.rule_snapshots.get("addonRows") or []:
            amt = Decimal(str(ar.get("amount", 0) or 0))
            if amt > 0:
                parsed_adjustments.append(
                    CanonicalAdjustmentItem(
                        code=str(ar.get("code") or "ADJ"),
                        name=str(ar.get("description") or ("Addon" if ar.get("type") == "Addon" else "Deduction")),
                        adjustment_type="ADDON" if ar.get("type") == "Addon" else "DEDUCTION",
                        rate_type="PERCENTAGE" if ar.get("rateType") == "Percentage" else "FIXED",
                        rate_value=Decimal(str(ar.get("rate") or ar.get("amount") or 0)),
                        amount=amt,
                        timing="POST_TAX" if ar.get("timing") in ("BELOW_TAX", "POST_TAX") else "PRE_TAX",
                        tax_treatment=ar.get("taxTreatment") or "COMPOSITE",
                        gst_rate=Decimal(str(ar.get("gstRate"))) if ar.get("gstRate") is not None else None,
                        sac_code=str(ar.get("sacCode")) if ar.get("sacCode") else None,
                    )
                )

    incoming_billing_policy = (invoice_in.rule_snapshots or {}).get("billing_policy", {})
    req = CanonicalPostingRequest(
        context=ctx,
        items=canonical_items,
        tenders=tenders,
        customer_id=invoice_in.customer_id,
        customer_name=invoice_in.customer_name or "Walk-in Customer",
        customer_phone=getattr(invoice_in, "customer_phone", None),
        customer_gstin=invoice_in.customer_gstin,
        billed_party_gstin_id=getattr(invoice_in, "billed_party_gstin_id", None),
        billing_address=invoice_in.billing_address,
        billing_location_id=getattr(invoice_in, "billing_location_id", None),
        billing_store_code=getattr(invoice_in, "billing_store_code", None),
        shipping_address=invoice_in.shipping_address,
        delivery_location_id=getattr(invoice_in, "delivery_location_id", None),
        delivery_store_code=getattr(invoice_in, "delivery_store_code", None),
        delivery_gstin=getattr(invoice_in, "delivery_gstin", None),
        delivery_location_snapshot=getattr(invoice_in, "delivery_location_snapshot", None),
        dispatch_from_location_id=getattr(invoice_in, "dispatch_from_location_id", None),
        place_of_supply=invoice_in.place_of_supply_code or invoice_in.pos_state,
        reverse_charge=False,
        notes=getattr(invoice_in, "remarks", None),
        po_reference_no=invoice_in.po_reference,
        customer_po_id=invoice_in.customer_po_id,
        payment_mode=invoice_in.payment_mode,
        credit_override_reason=invoice_in.credit_override_reason,
        sales_channel=invoice_in.sales_channel,
        source_document_type=invoice_in.source_document_type,
        source_document_id=invoice_in.source_document_id,
        billing_configuration_snapshot={"bill_type": incoming_billing_policy.get("bill_type")}
        if isinstance(incoming_billing_policy, dict)
        else None,
        promotion_campaign_id=getattr(invoice_in, "promotion_campaign_id", None),
        promotion_coupon_code=getattr(invoice_in, "promotion_coupon_code", None),
        promotion_coupon_id=getattr(invoice_in, "promotion_coupon_id", None),
        invoice_date=invoice_in.date if invoice_in.date else None,
        adjustments=parsed_adjustments,
        is_draft=bool(
            getattr(invoice_in, "is_draft", False)
            or str(getattr(invoice_in, "status", "")).strip().upper() in ("DRAFT", "SUSPENDED", "HOLD")
        ),
    )

    result = await CanonicalSalesPostingWriter.post_sales_transaction(
        session=db,
        req=req,
        idempotency_key=effective_idemp_key,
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

    res = await db.execute(
        select(SalesInvoice)
        .options(selectinload(SalesInvoice.items))
        .where(
            SalesInvoice.id == result.invoice_id,
            SalesInvoice.company_id == tenant_ctx.company_id,
        )
    )
    return res.scalars().first()
