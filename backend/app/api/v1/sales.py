"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.25.0
Created      : 2026-07-11
Modified     : 2026-10-16
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from typing import List, Optional
from datetime import date
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from ...api.deps import get_company_db, get_db, get_tenant_context, TenantContext, get_current_user, require_role, require_permission
from ...models.auth import User, UserRole
from ...schemas.sales import (
    SalesInvoiceCreate, SalesInvoiceUpdate, SalesInvoiceResponse,
    SalesQuotationCreate, SalesQuotationUpdate, SalesQuotationResponse, SalesQuotationItemResponse,
    SalesOrderCreate, SalesOrderUpdate, SalesOrderResponse, SalesOrderItemResponse, SalesOrderInvoiceAllocationResponse, SalesOrderLineActionRequest,
    SalesOrderAdvanceReceiptCreate, SalesOrderAdvanceRefundRequest, SalesOrderAdvanceReceiptResponse, SalesOrderRecallSummary,
    SalesReturnCreate, SalesReturnUpdate, SalesReturnResponse, SalesReturnItemResponse,
    SalesReturnContextResponse,
    SalesReturnPreviewRequest,
    SalesReturnPreviewResponse,
    BlindReturnPreviewRequest,
    BlindReturnPreviewResponse,
    CustomerInvoiceSummary,
    CreditNoteResponse,
    CreditNoteRedeemRequest,
    EWayBillCreate, EWayBillResponse,
)
from ...services.payment_amendment_svc import (
    ChangePaymentModeRequest,
    ChangePaymentModeResponse,
    PaymentAmendmentService,
)
from ...services.thermal_receipt_dsl import (
    ThermalReceiptItemLine,
    ThermalReceiptPayload,
    ThermalTenderRow,
    build_thermal_preview_response,
)

from ...repositories.sales import SalesInvoiceRepository
from ...repositories.customer import CustomerRepository
from ...services.sales import SalesService
from ...services.customer_po import CustomerPOService
from ...services.eway_bill_service import EWayBillService
from ...services.sales_router_svc import SalesRouterService
from ...schemas.customer_po import (
    CustomerPOBillingRequest, CustomerPOCreate, CustomerPOUpdate, CustomerPOResponse,
    CustomerPOUtilizationResponse, CustomerPOBillingHistoryResponse,
)

router = APIRouter()


async def _require_billing_visible_customer(customer_id: str, db: AsyncSession, tenant_ctx: TenantContext) -> None:
    visible_id = await CustomerRepository(db, tenant_ctx).get_billing_visible_id(customer_id)
    if visible_id is None:
        raise HTTPException(status_code=404, detail="Customer not found or unavailable for billing.")


@router.post("/customer-pos", response_model=CustomerPOResponse, status_code=201, summary="Create Customer PO")
async def create_customer_po(
    payload: CustomerPOCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    _user=Depends(require_permission("sales_billing", "NEW")),
):
    return await CustomerPOService(db, tenant_ctx).create(payload)


@router.get("/customer-pos", response_model=list[CustomerPOResponse], summary="List Customer POs")
async def list_customer_pos(
    customer_id: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    status: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(1000, ge=1, le=5000),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    if customer_id:
        await _require_billing_visible_customer(customer_id, db, tenant_ctx)
    return await CustomerPOService(db, tenant_ctx).list(
        customer_id=customer_id, q=q, status=status, skip=skip, limit=limit
    )


@router.get("/customer-pos/{po_id}", response_model=CustomerPOResponse, summary="Get Customer PO")
async def get_customer_po(po_id: str, db: AsyncSession = Depends(get_company_db), tenant_ctx: TenantContext = Depends(get_tenant_context)):
    return await CustomerPOService(db, tenant_ctx).get(po_id)


@router.patch("/customer-pos/{po_id}", response_model=CustomerPOResponse, summary="Update Customer PO")
async def update_customer_po(po_id: str, payload: CustomerPOUpdate, db: AsyncSession = Depends(get_company_db), tenant_ctx: TenantContext = Depends(get_tenant_context), _user=Depends(require_permission("sales_billing", "EDIT"))):
    return await CustomerPOService(db, tenant_ctx).update(po_id, payload)


@router.get("/customer-pos/{po_id}/utilization", response_model=CustomerPOUtilizationResponse, summary="Get Customer PO Utilization")
async def get_customer_po_utilization(po_id: str, db: AsyncSession = Depends(get_company_db), tenant_ctx: TenantContext = Depends(get_tenant_context)):
    return await CustomerPOService(db, tenant_ctx).utilization(po_id)


@router.get("/customer-pos/{po_id}/billing-history", response_model=list[CustomerPOBillingHistoryResponse], summary="Get Customer PO Billing History")
async def get_customer_po_billing_history(po_id: str, db: AsyncSession = Depends(get_company_db), tenant_ctx: TenantContext = Depends(get_tenant_context)):
    return await CustomerPOService(db, tenant_ctx).history(po_id)


@router.post("/customer-pos/{po_id}/validate-billing", response_model=dict, summary="Validate Customer PO Billing")
async def validate_customer_po_billing(po_id: str, payload: CustomerPOBillingRequest, db: AsyncSession = Depends(get_company_db), tenant_ctx: TenantContext = Depends(get_tenant_context), _user=Depends(require_permission("sales_billing", "VIEW"))):
    service = CustomerPOService(db, tenant_ctx)
    po, po_lines = await service.validate_billing(po_id, payload)
    policy, policy_snapshot = await service._policy()
    violations = [
        line.customer_po_line_id
        for line in payload.lines
        if line.quantity > po_lines[line.customer_po_line_id].quantity_remaining
    ]
    is_valid = True
    if violations:
        if policy == "BLOCK":
            is_valid = False
        elif policy == "ALLOW_WITH_AUTHORIZATION" and not payload.authorization:
            is_valid = False
    return {"valid": is_valid, "policy": policy, "policy_snapshot": policy_snapshot, "violations": violations, "utilization": await service.utilization(po_id)}


@router.post("/customer-pos/{po_id}/bill", response_model=SalesInvoiceResponse, status_code=201, summary="Create Tax Invoice Against Customer PO")
async def bill_customer_po(
    po_id: str,
    payload: CustomerPOBillingRequest,
    idempotency_key: Optional[str] = Header(None, alias="Idempotency-Key"),
    db: AsyncSession = Depends(get_company_db),
    control_db: AsyncSession = Depends(get_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user=Depends(get_current_user),
    _user=Depends(require_permission("sales_billing", "NEW")),
):
    key = idempotency_key or payload.idempotency_key
    invoice_payload = payload.invoice
    authorized_credit_override = False
    verified_override_action = None
    verified_supervisor_id = None
    from ...core.security_matrix import evaluate_action_permission
    from ...services.supervisor_override import BILLING_OVERRIDE_ACTIONS, verify_supervisor_override_token

    raw_override_code = invoice_payload.get("supervisor_override_code")
    if raw_override_code:
        claims = await verify_supervisor_override_token(
            token=raw_override_code,
            expected_company_id=tenant_ctx.company_id,
            expected_user_id=current_user.id,
            expected_actions=BILLING_OVERRIDE_ACTIONS,
            control_db=control_db,
            consume=True,
        )
        verified_override_action = claims.get("action_type")
        verified_supervisor_id = claims.get("supervisor_user_id")
        if hasattr(control_db, "commit"):
            await control_db.commit()

    authorized_transaction_mode_change = await evaluate_action_permission(
        control_db,
        current_user,
        tenant_ctx,
        resource="sales_billing",
        action="CHANGE_TRANSACTION_MODE",
    )
    if raw_override_code or invoice_payload.get("credit_override_reason"):
        from ...services.billing_profile_service import BillingProfileService

        has_rbac_credit = await evaluate_action_permission(
            control_db,
            current_user,
            tenant_ctx,
            resource="sales_billing",
            action="OVERRIDE_CREDIT",
        )
        if not (has_rbac_credit or verified_override_action == "CREDIT_OVERRIDE"):
            raise HTTPException(status_code=403, detail="An explicit credit-override permission or signed CREDIT_OVERRIDE token is required.")
        if not await BillingProfileService.credit_limit_override_enabled(control_db):
            raise HTTPException(status_code=403, detail="Credit-limit overrides are disabled by company policy.")
        authorized_credit_override = True
    return await CustomerPOService(db, tenant_ctx).bill(
        po_id,
        payload,
        idempotency_key=key,
        authorized_credit_override=authorized_credit_override,
        credit_override_actor=(verified_supervisor_id or current_user.id) if authorized_credit_override else None,
        authorized_transaction_mode_change=authorized_transaction_mode_change,
        verified_override_action=verified_override_action,
    )


@router.post("/customer-pos/{po_id}/close", response_model=CustomerPOResponse, summary="Close Fully Billed Customer PO")
async def close_customer_po(po_id: str, db: AsyncSession = Depends(get_company_db), tenant_ctx: TenantContext = Depends(get_tenant_context), _user=Depends(require_permission("sales_billing", "EDIT"))):
    return await CustomerPOService(db, tenant_ctx).close(po_id)


class SalesOrderReservationRequest(BaseModel):
    idempotency_key: str = Field(..., min_length=8, max_length=100)


class SalesOrderReservationReleaseRequest(BaseModel):
    reason: str = Field(..., min_length=3, max_length=500)



# ─────────────────────────── Sales Invoice — Contract URL Aliases (Phase 4A) ───────────────────────────
# Contract URLs per frontend PAL: mounted at /api/v1/sales, these resolve to /api/v1/sales/invoices
# The legacy GET / and POST / at /api/v1/sales-invoices are deprecated.

@router.post(
    "/invoices",
    response_model=SalesInvoiceResponse,
    status_code=201,
    summary="Create Sales Invoice (Contract URL)",
    dependencies=[Depends(require_permission("sales_billing", "NEW"))],
)
@router.post(
    "/invoices/",
    response_model=SalesInvoiceResponse,
    status_code=201,
    summary="Create Sales Invoice (Contract URL with Slash)",
    dependencies=[Depends(require_permission("sales_billing", "NEW"))],
)
async def create_sales_invoice_contract(
    invoice_in: SalesInvoiceCreate,
    request: Request,
    db: AsyncSession = Depends(get_company_db),
    control_db: AsyncSession = Depends(get_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user=Depends(get_current_user),
):
    """Create a sales invoice — canonical contract URL with Idempotency-Key support."""
    idempotency_key = (
        request.headers.get("x-idempotency-key")
        or request.headers.get("idempotency-key")
        or request.headers.get("Idempotency-Key")
    )
    authorized_credit_override = False
    verified_override_action = None
    verified_supervisor_id = None
    from ...core.security_matrix import evaluate_action_permission
    from ...services.supervisor_override import BILLING_OVERRIDE_ACTIONS, verify_supervisor_override_token

    raw_override_code = getattr(invoice_in, "supervisor_override_code", None)
    if raw_override_code:
        claims = await verify_supervisor_override_token(
            token=raw_override_code,
            expected_company_id=tenant_ctx.company_id,
            expected_user_id=current_user.id,
            expected_actions=BILLING_OVERRIDE_ACTIONS,
            control_db=control_db,
            consume=True,
        )
        verified_override_action = claims.get("action_type")
        verified_supervisor_id = claims.get("supervisor_user_id")
        if hasattr(control_db, "commit"):
            await control_db.commit()

    authorized_transaction_mode_change = await evaluate_action_permission(
        control_db,
        current_user,
        tenant_ctx,
        resource="sales_billing",
        action="CHANGE_TRANSACTION_MODE",
    )
    authorized_price_override = await evaluate_action_permission(
        control_db,
        current_user,
        tenant_ctx,
        resource="sales_billing",
        action="OVERRIDE_PRICE",
    )
    authorized_discount_override = await evaluate_action_permission(
        control_db,
        current_user,
        tenant_ctx,
        resource="sales_billing",
        action="OVERRIDE_DISCOUNT",
    )
    authorized_adjustment_override = await evaluate_action_permission(
        control_db,
        current_user,
        tenant_ctx,
        resource="sales_billing",
        action="MANAGE_ADJUSTMENTS",
    )
    if raw_override_code or invoice_in.credit_override_reason:
        from ...services.billing_profile_service import BillingProfileService

        has_rbac_credit = await evaluate_action_permission(
            control_db,
            current_user,
            tenant_ctx,
            resource="sales_billing",
            action="OVERRIDE_CREDIT",
        )
        if not (has_rbac_credit or verified_override_action == "CREDIT_OVERRIDE"):
            raise HTTPException(status_code=403, detail="An explicit credit-override permission or signed CREDIT_OVERRIDE token is required.")
        if not await BillingProfileService.credit_limit_override_enabled(control_db):
            raise HTTPException(status_code=403, detail="Credit-limit overrides are disabled by company policy.")
        authorized_credit_override = True
    return await SalesService(db, tenant_ctx).create_sales_invoice(
        invoice_in,
        idempotency_key=idempotency_key,
        authorized_credit_override=authorized_credit_override,
        credit_override_actor=(verified_supervisor_id or current_user.id) if authorized_credit_override else None,
        authorized_transaction_mode_change=authorized_transaction_mode_change,
        authorized_price_override=authorized_price_override,
        authorized_discount_override=authorized_discount_override,
        authorized_adjustment_override=authorized_adjustment_override,
        verified_override_action=verified_override_action,
    )


@router.get("/invoices", response_model=List[SalesInvoiceResponse], summary="List Sales Invoices (Contract URL)")
async def list_sales_invoices_contract(
    skip: int = Query(0, ge=0),
    limit: int = Query(1000, ge=1, le=5000),
    status: Optional[str] = Query(None),
    customer_id: Optional[str] = Query(None),
    q: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List sales invoices with optional status/customer filter — canonical contract URL."""
    repo = SalesInvoiceRepository(db, tenant_ctx)
    if customer_id:
        await _require_billing_visible_customer(customer_id, db, tenant_ctx)
    if status or customer_id or q:
        return await repo.search(customer_id=customer_id, status=status, search_term=q, skip=skip, limit=limit)
    return await repo.get_all(skip=skip, limit=limit)


@router.get("/invoices/suspended", response_model=List[SalesInvoiceResponse], summary="List Suspended Invoices")
async def list_suspended_sales_invoices(
    customer_id: Optional[str] = Query(None, min_length=1),
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    q: Optional[str] = Query(None, min_length=1, max_length=200),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List all currently suspended/held sales invoices for active tenant."""
    if customer_id:
        await _require_billing_visible_customer(customer_id, db, tenant_ctx)
    repo = SalesInvoiceRepository(db, tenant_ctx)
    return await repo.search(
        status="Suspended",
        customer_id=customer_id,
        search_term=q,
        skip=skip,
        limit=limit,
    )


@router.get(
    "/invoices/by-customer-phone",
    response_model=List[CustomerInvoiceSummary],
    summary="Lost-Receipt Customer Phone Invoice Lookup",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
async def find_invoices_by_customer_phone(
    phone: str = Query(..., min_length=4, max_length=30),
    limit: int = Query(15, ge=1, le=50),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Find recent non-cancelled sales invoices matching a customer mobile number or code."""
    return await SalesService(db, tenant_ctx).find_invoices_by_customer_phone(phone=phone, limit=limit)


@router.get(
    "/invoices/by-number/{invoice_no:path}",
    response_model=SalesInvoiceResponse,
    summary="Get Sales Invoice Detail by Invoice Number",
)
async def get_sales_invoice_by_number_contract(
    invoice_no: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Get single sales invoice detail by invoice number supporting slashes under active tenant context."""
    repo = SalesInvoiceRepository(db, tenant_ctx)
    inv = await repo.get(invoice_no)
    if not inv:
        raise HTTPException(status_code=404, detail="Sales invoice not found")
    return inv


@router.get(
    "/invoices/{invoice_id}",
    response_model=SalesInvoiceResponse,
    summary="Get Sales Invoice Detail",
)
async def get_sales_invoice_contract(
    invoice_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Get single sales invoice detail by ID under active tenant context."""
    repo = SalesInvoiceRepository(db, tenant_ctx)
    inv = await repo.get(invoice_id)
    if not inv:
        raise HTTPException(status_code=404, detail="Sales invoice not found")
    return inv


@router.get(
    "/invoices/{invoice_id}/html",
    response_class=Response,
    summary="Render Sales Invoice HTML Print Preview",
)
@router.get(
    "/invoices/{invoice_id}/preview",
    response_class=Response,
    summary="Render Canonical Sales Invoice Preview",
)
async def get_sales_invoice_preview_contract(
    invoice_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Render authoritative GST Tax Invoice HTML from single Canonical TaxInvoiceRenderer."""
    from ...services.invoice_pdf_service import InvoicePdfService
    html_content = await InvoicePdfService.generate_invoice_html(
        session=db,
        invoice_id=invoice_id,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id
    )
    return Response(content=html_content, media_type="text/html")


@router.get(
    "/invoices/{invoice_id}/print",
    response_class=Response,
    summary="Render Canonical Sales Invoice for Browser Print",
)
async def get_sales_invoice_print_contract(
    invoice_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Render canonical HTML invoice configured for automatic browser print."""
    from ...services.invoice_pdf_service import InvoicePdfService
    html_content = await InvoicePdfService.generate_invoice_html(
        session=db,
        invoice_id=invoice_id,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id
    )
    auto_print_html = html_content + "\n<script>window.addEventListener('load', function() { window.print(); });</script>"
    return Response(content=auto_print_html, media_type="text/html")


@router.get(
    "/invoices/{invoice_id}/reprint",
    response_class=Response,
    summary="Render Canonical Sales Invoice Reprint Document",
)
async def get_sales_invoice_reprint_contract(
    invoice_id: str,
    format: Optional[str] = "pdf",
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Retrieve immutable historical invoice document artifact by SHA256 integrity for reprinting."""
    from ...services.invoice_pdf_service import InvoicePdfService
    if format == "html":
        html_content = await InvoicePdfService.generate_invoice_html(
            session=db,
            invoice_id=invoice_id,
            company_id=tenant_ctx.company_id,
            branch_id=tenant_ctx.branch_id
        )
        return Response(content=html_content, media_type="text/html")

    pdf_bytes, meta = await InvoicePdfService.get_or_render_pdf_artifact(
        session=db,
        invoice_id=invoice_id,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id
    )
    safe_no = meta.get("invoice_no", invoice_id).replace("/", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="TaxInvoice_{safe_no}_REPRINT.pdf"'}
    )


@router.get(
    "/invoices/{invoice_id}/pdf",
    response_class=Response,
    summary="Stream Sales Invoice PDF Document",
)
async def get_sales_invoice_pdf_stream(
    invoice_id: str,
    format: Optional[str] = "binary",
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Stream rendered Tax Invoice PDF document from single Canonical TaxInvoiceRenderer."""
    from ...services.invoice_pdf_service import InvoicePdfService
    if format == "html":
        html_content = await InvoicePdfService.generate_invoice_html(
            session=db,
            invoice_id=invoice_id,
            company_id=tenant_ctx.company_id,
            branch_id=tenant_ctx.branch_id
        )
        return Response(content=html_content, media_type="text/html")

    pdf_bytes, meta = await InvoicePdfService.get_or_render_pdf_artifact(
        session=db,
        invoice_id=invoice_id,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id
    )
    safe_no = meta.get("invoice_no", invoice_id).replace("/", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="TaxInvoice_{safe_no}.pdf"'}
    )


@router.get(
    "/invoices/{invoice_id}/download",
    response_class=Response,
    summary="Download Sales Invoice PDF Attachment",
)
async def get_sales_invoice_download_attachment(
    invoice_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Download Tax Invoice PDF document as an attachment from single Canonical TaxInvoiceRenderer."""
    from ...services.invoice_pdf_service import InvoicePdfService
    pdf_bytes, meta = await InvoicePdfService.get_or_render_pdf_artifact(
        session=db,
        invoice_id=invoice_id,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id
    )
    safe_no = meta.get("invoice_no", invoice_id).replace("/", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="TaxInvoice_{safe_no}.pdf"'}
    )


# ─────────────────────────── Sales Quotation ───────────────────────────

@router.post(
    "/quotations",
    response_model=SalesQuotationResponse,
    status_code=201,
    dependencies=[Depends(require_permission("sales_billing", "NEW"))],
)
@router.post(
    "/quotations/",
    response_model=SalesQuotationResponse,
    status_code=201,
    dependencies=[Depends(require_permission("sales_billing", "NEW"))],
)
async def create_sales_quotation(
    q_in: SalesQuotationCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    return await SalesService(db, tenant_ctx).create_sales_quotation(q_in)


@router.get("/quotations", response_model=List[SalesQuotationResponse])
@router.get("/quotations/", response_model=List[SalesQuotationResponse])
async def list_sales_quotations(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    return await SalesService(db, tenant_ctx).list_sales_quotations()


@router.get("/quotations/{quotation_id}", response_model=SalesQuotationResponse)
async def get_sales_quotation(
    quotation_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    service = SalesService(db, tenant_ctx)
    q, items = await service.get_sales_quotation(quotation_id)
    resp = SalesQuotationResponse.model_validate(q)
    resp.items = [SalesQuotationItemResponse.model_validate(i) for i in items]
    return resp


@router.put(
    "/quotations/{quotation_id}",
    response_model=SalesQuotationResponse,
    dependencies=[Depends(require_permission("sales_billing", "EDIT"))],
)
async def update_sales_quotation(
    quotation_id: str,
    update_in: SalesQuotationUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Partial-update a sales quotation."""
    return await SalesService(db, tenant_ctx).update_sales_quotation(quotation_id, update_in)


@router.delete(
    "/quotations/{quotation_id}",
    status_code=204,
    dependencies=[Depends(require_permission("sales_billing", "DELETE"))],
)
async def delete_sales_quotation(
    quotation_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Soft-delete a sales quotation."""
    await SalesService(db, tenant_ctx).delete_sales_quotation(quotation_id)
    return Response(status_code=204)

@router.post(
    "/orders/{order_id}/lines/{line_id}/{action}",
    response_model=SalesOrderItemResponse,
    dependencies=[Depends(require_permission("sales_billing", "EDIT"))],
)
async def close_or_cancel_sales_order_line(
    order_id: str,
    line_id: int,
    action: str,
    request: SalesOrderLineActionRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user=Depends(get_current_user),
):
    """Close or cancel an unbilled Sales Order line without changing its invoice history."""
    user_name = getattr(current_user, "username", None) or getattr(current_user, "name", None) or "system"
    line = await SalesService(db, tenant_ctx).close_or_cancel_sales_order_line(
        order_id, line_id, action, request, user_name
    )
    return SalesOrderItemResponse.model_validate(line)


# ─────────────────────────── Sales Order ───────────────────────────

@router.post(
    "/orders",
    response_model=SalesOrderResponse,
    status_code=201,
    dependencies=[Depends(require_permission("sales_billing", "NEW"))],
)
@router.post(
    "/orders/",
    response_model=SalesOrderResponse,
    status_code=201,
    dependencies=[Depends(require_permission("sales_billing", "NEW"))],
)
async def create_sales_order(
    order_in: SalesOrderCreate,
    request: Request,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    idempotency_key = (
        request.headers.get("x-idempotency-key")
        or request.headers.get("idempotency-key")
        or request.headers.get("Idempotency-Key")
        or getattr(order_in, "idempotency_key", None)
    )
    return await SalesService(db, tenant_ctx).create_sales_order(order_in, idempotency_key=idempotency_key)


@router.get("/orders", response_model=List[SalesOrderResponse])
@router.get("/orders/", response_model=List[SalesOrderResponse])
async def list_sales_orders(
    customer: Optional[str] = Query(default=None, description="Filter by customer ID or name"),
    customer_id: Optional[str] = Query(default=None, min_length=1, description="Filter by exact customer ID"),
    status: Optional[str] = Query(default=None, description="Filter by status"),
    q: Optional[str] = Query(default=None, min_length=1, max_length=200, description="Search order number, customer, or date"),
    fulfillment_status: Optional[str] = Query(default=None, description="Filter by fulfillment status"),
    from_date: Optional[date] = Query(default=None, description="Start date YYYY-MM-DD"),
    to_date: Optional[date] = Query(default=None, description="End date YYYY-MM-DD"),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=1000, ge=1, le=5000),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List sales orders with query parameter filters and tenant isolation."""
    if customer_id:
        await _require_billing_visible_customer(customer_id, db, tenant_ctx)
    return await SalesService(db, tenant_ctx).list_sales_orders(
        customer_id=customer,
        exact_customer_id=customer_id,
        status=status,
        search_term=q,
        fulfillment_status=fulfillment_status,
        from_date=from_date,
        to_date=to_date,
        skip=skip,
        limit=limit,
    )


@router.get("/orders/po-address-candidates")
async def list_po_address_candidates(
    customer_id: str = Query(..., min_length=1),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Preview historical PO billing addresses before adding them to customer master."""
    return await SalesService(db, tenant_ctx).list_po_address_candidates(customer_id)


@router.get("/orders/reconciliation")
async def get_sales_order_reconciliation(
    customer_id: str = Query(..., min_length=1),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Reconcile PO, Sales Order, reservation, and invoice status for a customer."""
    return await SalesService(db, tenant_ctx).get_customer_reconciliation(customer_id)


@router.get(
    "/orders/recall/search",
    response_model=List[SalesOrderRecallSummary],
    summary="Fast POS Counter Recall Search for Open Sales Orders",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
async def recall_sales_orders(
    q: Optional[str] = Query(default=None, max_length=120, description="Search by Order No, Customer Name, Mobile, or PO No"),
    limit: int = Query(default=25, ge=1, le=100),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    return await SalesService(db, tenant_ctx).recall_sales_orders(q=q, limit=limit)


@router.get("/orders/{order_id}", response_model=SalesOrderResponse)
async def get_sales_order(
    order_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Get single sales order with explicit item and allocation serialization."""
    service = SalesService(db, tenant_ctx)
    order, items, allocations = await service.get_sales_order(order_id)
    resp = SalesOrderResponse.model_validate(order)
    resp.items = [SalesOrderItemResponse.model_validate(i) for i in items]
    resp.allocations = [SalesOrderInvoiceAllocationResponse.model_validate(a) for a in allocations]
    return resp


@router.put(
    "/orders/{order_id}",
    response_model=SalesOrderResponse,
    dependencies=[Depends(require_permission("sales_billing", "EDIT"))],
)
async def update_sales_order(
    order_id: str,
    update_in: SalesOrderUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Partial-update a sales order."""
    return await SalesService(db, tenant_ctx).update_sales_order(order_id, update_in)


@router.post(
    "/orders/{order_id}/reserve",
    dependencies=[Depends(require_permission("sales_billing", "EDIT"))],
)
async def reserve_sales_order(
    order_id: str,
    request_in: SalesOrderReservationRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    return await SalesService(db, tenant_ctx).reserve_sales_order(order_id, request_in.idempotency_key)


@router.post(
    "/orders/{order_id}/release-reservation",
    dependencies=[Depends(require_permission("sales_billing", "EDIT"))],
)
async def release_sales_order_reservation(
    order_id: str,
    request_in: SalesOrderReservationReleaseRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    return await SalesService(db, tenant_ctx).release_sales_order_reservations(order_id, request_in.reason)


@router.get(
    "/orders/{order_id}/advances",
    response_model=List[SalesOrderAdvanceReceiptResponse],
    summary="List Advance Deposit Receipts for a Sales Order",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
async def list_sales_order_advances(
    order_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    return await SalesService(db, tenant_ctx).list_sales_order_advances(order_id)


@router.post(
    "/orders/{order_id}/advances",
    response_model=SalesOrderAdvanceReceiptResponse,
    status_code=201,
    summary="Collect Advance Receipt Against a Sales Order",
    dependencies=[Depends(require_permission("sales_billing", "NEW"))],
)
async def record_sales_order_advance(
    order_id: str,
    advance_in: SalesOrderAdvanceReceiptCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    return await SalesService(db, tenant_ctx).record_sales_order_advance(
        order_id=order_id,
        adv_in=advance_in,
        user_id=getattr(current_user, "id", None),
    )


@router.post(
    "/orders/{order_id}/advances/{advance_id}/refund",
    response_model=SalesOrderAdvanceReceiptResponse,
    summary="Refund Unadjusted Advance Receipt on Sales Order",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER))],
)
async def refund_sales_order_advance(
    order_id: str,
    advance_id: str,
    req_in: SalesOrderAdvanceRefundRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    return await SalesService(db, tenant_ctx).refund_sales_order_advance(
        order_id=order_id,
        advance_id=advance_id,
        reason=req_in.reason,
        user_id=getattr(current_user, "id", None),
    )


@router.delete(
    "/orders/{order_id}",
    status_code=204,
    dependencies=[Depends(require_permission("sales_billing", "DELETE"))],
)
async def delete_sales_order(
    order_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Soft-delete a sales order."""
    await SalesService(db, tenant_ctx).delete_sales_order(order_id)
    return Response(status_code=204)


@router.get("/orders/{order_id}/pdf", summary="Generate & Download Sales Order Confirmation PDF")
async def get_sales_order_pdf(
    order_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Generates official A4 Sales Order Confirmation / Proforma PDF."""
    from ...services.sales_order_pdf_service import SalesOrderPdfService
    pdf_bytes, meta = await SalesOrderPdfService.get_or_render_pdf_artifact(
        session=db,
        order_id=order_id,
        company_id=tenant_ctx.company_id if tenant_ctx else None,
        branch_id=tenant_ctx.branch_id if tenant_ctx else None
    )
    safe_no = meta.get("order_no", order_id).replace("/", "_").replace("-", "_")
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="SalesOrder_{safe_no}.pdf"'}
    )


@router.get("/orders/{order_id}/preview-html", summary="Get Sales Order Preview HTML")
async def get_sales_order_preview_html(
    order_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Get standalone HTML representation for print preview."""
    service = SalesService(db, tenant_ctx)
    order, items, allocations = await service.get_sales_order(order_id)
    from ...services.seller_resolver import resolve_seller_context_async
    from ...services.sales_order_pdf_service import SalesOrderPdfService
    seller_ctx = await resolve_seller_context_async(
        db=db,
        company_id=tenant_ctx.company_id,
        invoice=order,
        doc_type="SALES_ORDER",
    )
    html = SalesOrderPdfService.generate_order_html_from_model(
        order=order,
        items=items,
        allocations=allocations,
        company_name=seller_ctx.company_name,
        company_gstin=seller_ctx.company_gstin,
        seller_ctx=seller_ctx,
    )
    return Response(content=html, media_type="text/html")


@router.post(
    "/orders/{order_id}/convert-to-invoice",
    response_model=SalesInvoiceResponse,
    status_code=201,
    summary="1-Click Convert Sales Order to Statutory Tax Invoice",
    dependencies=[Depends(require_permission("sales_billing", "NEW"))],
)
async def convert_sales_order_to_tax_invoice(
    order_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    raise HTTPException(
        status_code=410,
        detail="Legacy Sales Order conversion is retired because it allocates quantities while creating a Draft. Use /billing/sources/prepare and /billing/sources/commit.",
    )


# ─────────────────────────── Sales Return ───────────────────────────

@router.get(
    "/invoices/{invoice_id}/return-context",
    response_model=SalesReturnContextResponse,
    summary="Get Authoritative Return Context for Sales Invoice",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
@router.get(
    "/{invoice_id}/return-context",
    response_model=SalesReturnContextResponse,
    summary="Get Authoritative Return Context for Sales Invoice (Direct Route)",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
async def get_sales_invoice_return_context(
    invoice_id: str,
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Retrieve authoritative sales invoice return context including remaining quantities and effective policy."""
    service = SalesService(db, tenant_ctx, control_db=control_db)
    return await service.get_sales_return_context(invoice_id)


@router.post(
    "/invoices/{invoice_id}/return-preview",
    response_model=SalesReturnPreviewResponse,
    summary="Compute Authoritative Server Refund Preview for Sales Return",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
@router.post(
    "/{invoice_id}/return-preview",
    response_model=SalesReturnPreviewResponse,
    summary="Compute Authoritative Server Refund Preview for Sales Return (Direct Route)",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
async def preview_sales_invoice_return(
    invoice_id: str,
    preview_in: SalesReturnPreviewRequest,
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Compute exact server refund amounts, GST split, and required supervisor actions without mutating DB."""
    service = SalesService(db, tenant_ctx, control_db=control_db)
    return await service.preview_sales_return(invoice_id, preview_in)


@router.post(
    "/returns/blind-preview",
    response_model=BlindReturnPreviewResponse,
    summary="Compute Authoritative Server Refund Preview for Unreferenced Return",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
async def preview_blind_sales_return(
    preview_in: BlindReturnPreviewRequest,
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Compute exact refund totals, GST split, Store Policy rate locks, and supervisor actions without original bill."""
    service = SalesService(db, tenant_ctx, control_db=control_db)
    return await service.preview_blind_sales_return(preview_in)


@router.get(
    "/credit-notes/{credit_note_no}",
    response_model=CreditNoteResponse,
    summary="Get Redeemable Credit Note Details",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
async def get_credit_note(
    credit_note_no: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Retrieve Credit Note balance and eligibility for POS billing exchange settlement."""
    return await SalesService(db, tenant_ctx).get_credit_note(credit_note_no)


@router.post(
    "/credit-notes/{credit_note_no}/redeem",
    response_model=CreditNoteResponse,
    summary="Redeem Credit Note Balance Against Sales/Exchange Invoice",
)
async def redeem_credit_note(
    credit_note_no: str,
    req: CreditNoteRedeemRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN, UserRole.ACCOUNTANT)),
):
    """Atomically deduct redeemed balance from Credit Note and record CREDIT_NOTE tender transaction."""
    return await SalesService(db, tenant_ctx).redeem_credit_note(
        credit_note_no=credit_note_no,
        req=req,
        actor_user_id=current_user.id,
    )


@router.post(
    "/returns",

    response_model=SalesReturnResponse,
    status_code=201,
    dependencies=[Depends(require_permission("sales_billing", "RETURN"))],
)
@router.post(
    "/returns/",
    response_model=SalesReturnResponse,
    status_code=201,
    dependencies=[Depends(require_permission("sales_billing", "RETURN"))],
)
async def create_sales_return(
    sr_in: SalesReturnCreate,
    request: Request,
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    idempotency_key = (
        request.headers.get("x-idempotency-key")
        or request.headers.get("idempotency-key")
        or request.headers.get("Idempotency-Key")
        or getattr(sr_in, "idempotency_key", None)
    )
    return await SalesService(db, tenant_ctx, control_db=control_db).create_sales_return(sr_in, idempotency_key=idempotency_key)


@router.get("/returns", response_model=List[SalesReturnResponse])
@router.get("/returns/", response_model=List[SalesReturnResponse])
async def list_sales_returns(
    customer_id: Optional[str] = Query(default=None, min_length=1),
    q: Optional[str] = Query(default=None, min_length=1, max_length=200),
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=100, ge=1, le=500),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    if customer_id:
        await _require_billing_visible_customer(customer_id, db, tenant_ctx)
    return await SalesService(db, tenant_ctx).list_sales_returns(
        customer_id=customer_id, search_term=q, skip=skip, limit=limit
    )


@router.get("/returns/{return_id}", response_model=SalesReturnResponse)
async def get_sales_return(
    return_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    service = SalesService(db, tenant_ctx)
    sr, items = await service.get_sales_return(return_id)
    resp = SalesReturnResponse.model_validate(sr)
    resp.items = [SalesReturnItemResponse.model_validate(i) for i in items]
    return resp


@router.put(
    "/returns/{return_id}",
    response_model=SalesReturnResponse,
    dependencies=[Depends(require_permission("sales_billing", "EDIT"))],
)
async def update_sales_return(
    return_id: str,
    update_in: SalesReturnUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Partial-update a sales return."""
    return await SalesService(db, tenant_ctx).update_sales_return(return_id, update_in)


@router.delete(
    "/returns/{return_id}",
    status_code=204,
    dependencies=[Depends(require_permission("sales_billing", "DELETE"))],
)
async def delete_sales_return(
    return_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Soft-delete a sales return."""
    await SalesService(db, tenant_ctx).delete_sales_return(return_id)
    return Response(status_code=204)


# ─────────────────────────── Sales Invoice UPDATE / CANCEL / VOID ───────────────────────────

@router.put("/{invoice_id}", response_model=SalesInvoiceResponse, dependencies=[Depends(require_permission("sales_billing", "EDIT"))])
@router.patch("/{invoice_id}", response_model=SalesInvoiceResponse, dependencies=[Depends(require_permission("sales_billing", "EDIT"))])
@router.put("/invoices/{invoice_id}", response_model=SalesInvoiceResponse, dependencies=[Depends(require_permission("sales_billing", "EDIT"))])
@router.patch("/invoices/{invoice_id}", response_model=SalesInvoiceResponse, dependencies=[Depends(require_permission("sales_billing", "EDIT"))])
async def update_sales_invoice(
    invoice_id: str,
    update_in: SalesInvoiceUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Partial-update a sales invoice.
    If 'items' is included, old line items are replaced and totals re-computed server-side.
    Stock is NOT adjusted on update; use Sales Returns for stock reversal.
    """
    return await SalesService(db, tenant_ctx).update_sales_invoice(invoice_id, update_in)


@router.post(
    "/invoices/{invoice_id}/submit",
    response_model=SalesInvoiceResponse,
    summary="Submit & Post Draft Sales Invoice",
    dependencies=[Depends(require_permission("sales_billing", "CREATE"))],
)
async def submit_sales_invoice(
    invoice_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """
    Promote an unposted Draft or Suspended Sales Invoice to POSTED.
    Executes authoritative stock deduction via SalesStockAuthority and double-entry GL ledger posting
    via UnifiedAccountingLedgerService through UniversalLifecycleEngine.
    """
    return await SalesService(db, tenant_ctx).submit_draft_sales_invoice(invoice_id, user=current_user)


@router.delete(
    "/{invoice_id}",
    status_code=200,
    dependencies=[Depends(require_permission("sales_billing", "VOID"))],
)
@router.delete(
    "/invoices/{invoice_id}",
    status_code=200,
    dependencies=[Depends(require_permission("sales_billing", "VOID"))],
)
@router.post(
    "/invoices/{invoice_id}/void",
    status_code=200,
    dependencies=[Depends(require_permission("sales_billing", "VOID"))],
)
async def cancel_sales_invoice(
    invoice_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Cancel a sales invoice (status → 'Cancelled', soft-delete).
    Mirrors Express DELETE /api/sales/invoices/:id.
    MANAGER / SYSADMIN only.
    """
    invoice = await SalesService(db, tenant_ctx).cancel_sales_invoice(invoice_id)
    return {"success": True, "message": f"Invoice {invoice.invoice_no} cancelled successfully."}


@router.post(
    "/invoices/admin/free-cancelled-numbers",
    status_code=200,
    dependencies=[Depends(require_role(UserRole.SYSADMIN))],
    summary="SYSADMIN: Rename cancelled invoice_no to free unique-key slot for reissue",
    tags=["Sales Invoices"],
)
async def admin_free_cancelled_invoice_numbers(
    invoice_nos: List[str],
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    SYSADMIN-only. For each supplied invoice_no that is in Cancelled/is_deleted state,
    renames it to '{invoice_no}_VOID_{id[:8]}' to free the unique (company_id, invoice_no)
    slot so the number can be reissued correctly after a cancellation-and-correction workflow.
    """
    return await SalesRouterService.free_cancelled_invoice_numbers(db, tenant_ctx.company_id, invoice_nos)


# ─────────────────────────── Phase 4B: Convert Quotation ─────────────────────

@router.post(
    "/quotations/convert/{quotation_id}",
    status_code=201,
    summary="Convert Quotation to Invoice",
    dependencies=[Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def convert_quotation_to_invoice(
    quotation_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Convert a sales quotation to a sales invoice.
    Quotation status must be Draft, Submitted, or Approved.
    Sets quotation status to Converted and creates a new Draft invoice.
    """
    return await SalesService(db, tenant_ctx).convert_quotation_to_invoice(quotation_id)


# ─────────────────────────── E-Way Bill Generation ───────────────────────────

@router.get(
    "/invoices/{invoice_id}/eway-bill-payload",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
@router.get(
    "/{invoice_id}/eway-bill-payload",
    dependencies=[Depends(require_permission("sales_billing", "VIEW"))],
)
async def get_invoice_eway_bill_payload(
    invoice_id: str,
    transporter_name: Optional[str] = Query(None),
    vehicle_no: Optional[str] = Query(None),
    lr_number: Optional[str] = Query(None),
    distance_km: int = Query(50, ge=1, le=4000),
    trans_mode: str = Query("1"),
    strict_validation: Optional[bool] = Query(None),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Generate official GST NIC E-Way Bill JSON payload for B2B Sales Invoice."""
    service = EWayBillService(db, tenant_ctx)
    return await service.generate_invoice_eway_bill_payload(
        invoice_id=invoice_id,
        transporter_name=transporter_name,
        vehicle_no=vehicle_no,
        lr_number=lr_number,
        trans_distance_km=distance_km,
        trans_mode=trans_mode,
        strict_validation=strict_validation
    )


# ───────────────────────────────────────── E-Way Bills / Dispatch ─────────────────────────────────────────

@router.post(
    "/eway-bills",
    response_model=EWayBillResponse,
    status_code=201,
    dependencies=[Depends(require_permission("sales_billing", "EDIT"))],
)
@router.post(
    "/eway-bills/",
    response_model=EWayBillResponse,
    status_code=201,
    dependencies=[Depends(require_permission("sales_billing", "EDIT"))],
)
async def create_eway_bill(
    req: EWayBillCreate,
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Create a registered E-Way Bill / dispatch record for a sales invoice."""
    return await SalesRouterService.create_eway_bill(db, tenant_ctx, req)


@router.get(
    "/eway-bills",
    response_model=List[EWayBillResponse],
)
@router.get(
    "/eway-bills/",
    response_model=List[EWayBillResponse],
)
async def list_eway_bills(
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """List all registered E-Way Bills / dispatch records."""
    return await SalesRouterService.list_eway_bills(db, tenant_ctx)


@router.post(
    "/invoices/{invoice_id}/change-payment-mode",
    response_model=ChangePaymentModeResponse,
    summary="Supervised Post-Bill Change Payment Mode",
)
async def change_invoice_payment_mode(
    invoice_id: str,
    req: ChangePaymentModeRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN)),
):
    """Amend invoice tender post-billing with StoreDay/GL/Clearing locks and supervisor override."""
    return await PaymentAmendmentService(db, tenant_ctx).change_payment_mode(
        invoice_id, req, user_id=current_user.id
    )


@router.get(
    "/invoices/{invoice_id}/thermal",
    summary="Render Fast 40/80-Col ESC/POS Thermal Receipt for Invoice",
)
async def get_invoice_thermal_dsl(
    invoice_id: str,
    width_cols: int = Query(80, description="40 (58mm) or 80 (80mm)"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN, UserRole.ACCOUNTANT)),
):
    """Builds 40/80-column monospaced Thermal DSL + base64 ESC/POS stream directly from stored invoice rows."""
    from decimal import Decimal
    from sqlalchemy.future import select
    from ...models.tenant import Company, Branch
    from ...models.sales import SalesInvoice, SalesInvoiceItem
    from ...models.payment_ledger import PaymentTransaction

    if width_cols not in (40, 80):
        raise HTTPException(status_code=422, detail="width_cols must be 40 or 80.")

    inv = (
        await db.execute(
            select(SalesInvoice).where(
                SalesInvoice.id == invoice_id,
                SalesInvoice.company_id == tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
        )
    ).scalars().first()
    if not inv:
        raise HTTPException(status_code=404, detail=f"Sales invoice '{invoice_id}' not found.")

    comp = (await db.execute(select(Company).where(Company.id == tenant_ctx.company_id))).scalars().first()
    br = (await db.execute(select(Branch).where(Branch.id == (inv.branch_id or tenant_ctx.branch_id)))).scalars().first()
    inv_items = (
        await db.execute(
            select(SalesInvoiceItem).where(
                SalesInvoiceItem.invoice_id == inv.id,
                SalesInvoiceItem.is_deleted.is_(False),
            )
        )
    ).scalars().all()
    ptxs = (
        await db.execute(
            select(PaymentTransaction).where(
                PaymentTransaction.reference_doc_id == inv.id,
                PaymentTransaction.company_id == tenant_ctx.company_id,
                PaymentTransaction.status == "SUCCESS",
                PaymentTransaction.is_deleted.is_(False),
            )
        )
    ).scalars().all()

    tenders = [
        ThermalTenderRow(mode=str(t.tender_type or "CASH"), amount=Decimal(str(t.amount or 0)), reference=t.gateway_reference)
        for t in ptxs
    ]
    if not tenders:
        tenders = [ThermalTenderRow(mode=str(inv.payment_mode or "CASH"), amount=Decimal(str(inv.paid_amount or inv.grand_total or 0)))]

    payload = ThermalReceiptPayload(
        width_cols=width_cols,
        store_name=(comp.name if comp else None) or "SMRITI Retail Store",
        branch_name=br.name if br else None,
        store_address=comp.address if comp else None,
        store_gstin=comp.gst_number if comp else None,
        store_phone=comp.phone if comp else None,
        document_title="RETAIL TAX INVOICE",
        invoice_no=inv.invoice_no,
        invoice_date=str(inv.date),
        cashier_name=getattr(current_user, "username", "Cashier"),
        customer_name=getattr(inv, "customer_name", None) or "Walk-in Customer",
        is_interstate=bool(inv.is_interstate),
        is_tax_inclusive=True,
        items=[
            ThermalReceiptItemLine(
                name=it.product_name or it.sku or "Item",
                sku=it.sku,
                hsn_code=getattr(it, "hsn_code", None),
                qty=Decimal(str(it.quantity or 1)),
                rate=Decimal(str(it.rate or 0)),
                discount=Decimal(str(getattr(it, "discount_amount", 0) or 0)),
                tax_rate=Decimal(str(getattr(it, "tax_rate", 0) or getattr(it, "gst_percentage", 0) or 0)),
                tax_amount=Decimal(str(getattr(it, "tax_amount", 0) or 0)),
                line_total=Decimal(str(it.line_total or 0)),
            )
            for it in inv_items
        ],
        tenders=tenders,
        subtotal=Decimal(str(getattr(inv, "taxable_value", None) or inv.grand_total or 0)),
        total_discount=Decimal(str(getattr(inv, "discount_amount", 0) or 0)),
        total_tax=Decimal(str(inv.tax_total or 0)),
        round_off=Decimal(str(getattr(inv, "round_off", 0) or 0)),
        grand_total=Decimal(str(inv.grand_total or 0)),
        tendered_amount=Decimal(str(inv.paid_amount or inv.grand_total or 0)),
    )
    return build_thermal_preview_response(payload)


@router.get("/channel-capabilities", summary="Get Sales Channel Capabilities")
@router.get("/channel-capabilities/", summary="Get Sales Channel Capabilities")
async def get_sales_channel_capabilities() -> List[dict]:
    """
    Returns canonical sales channels and their operational capabilities,
    such as whether store-level tracking (requires_store_location) is enforced.
    """
    from ...core.sales_channels import DEFAULT_CHANNEL_CAPABILITIES, ALL_SALES_CHANNELS
    return [DEFAULT_CHANNEL_CAPABILITIES[ch] for ch in ALL_SALES_CHANNELS]
