"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.47.0
Created      : 2026-07-12
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

import logging
from typing import List, Dict, Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Body, Response
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import get_company_db, get_tenant_context, TenantContext, get_current_user, require_role
from ...models.auth import User, UserRole
from ...schemas.barcode import (
    BarcodeLayoutCreate,
    BarcodeLayoutUpdate,
    BarcodeLayoutResponse,
    PrintRequest,
    PrintHistoryResponse,
    PrinterSettingsRequest,
    PrintJobAckRequest,
)
from ...schemas.barcode_job import (
    PrintJobCreateRequest,
    PrintJobResponse,
    PrintJobStatusUpdateRequest,
    TemplateSummaryResponse,
)
from ...services.barcode_engine import template_registry, render_svg
from ...services.barcode_router_svc import (
    BarcodeRouterService,
    generate_footwear_3stub_zpl,
    serialize_layout,
)
from ...services.printer_service import PrinterService
from ...services.qz_security import QzSecurityService

router = APIRouter()
logger = logging.getLogger("smriti.barcode")

QZ_SIGN_ALLOWED_ROLES = (
    UserRole.SYSADMIN,
    UserRole.MANAGER,
    UserRole.INVENTORY_MANAGER,
    UserRole.PURCHASE_EXECUTIVE,
    UserRole.CASHIER,
)

__all__ = [
    "router",
    "serialize_layout",
    "generate_footwear_3stub_zpl",
]


@router.get(
    "/layouts",
    response_model=List[BarcodeLayoutResponse],
)
async def list_layouts(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """List all active barcode thermal printer label layouts for current company."""
    return await BarcodeRouterService.list_layouts(db, tenant_ctx.company_id)


@router.post(
    "/layouts",
    response_model=BarcodeLayoutResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def create_layout(
    req: BarcodeLayoutCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Create a new thermal printer barcode layout design template scoped to company."""
    return await BarcodeRouterService.create_layout(
        db, tenant_ctx.company_id, tenant_ctx.branch_id, current_user.username, req
    )


@router.put(
    "/layouts/{id}",
    response_model=BarcodeLayoutResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def update_layout(
    id: str,
    req: BarcodeLayoutUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Update a thermal printer label layout configuration."""
    return await BarcodeRouterService.update_layout(
        db, id, tenant_ctx.company_id, current_user.username, req
    )


@router.delete(
    "/layouts/{id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_layout(
    id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Soft delete a barcode label layout design."""
    return await BarcodeRouterService.delete_layout(
        db, id, tenant_ctx.company_id, current_user.username
    )


@router.get("/grn-eligible", summary="List Posted GRNs Eligible for Barcode Label Printing")
async def list_grn_eligible(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    from ...services.grn_barcode_print_guard import list_posted_grns_for_label_printing
    return await list_posted_grns_for_label_printing(db, tenant_ctx.company_id)


@router.get("/grn-eligible/{grn_id}/items", summary="List Received Items in a Posted GRN for Barcode Label Printing")
async def list_grn_eligible_items(
    grn_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    from ...services.grn_barcode_print_guard import list_posted_grn_printable_items
    return await list_posted_grn_printable_items(db, tenant_ctx.company_id, grn_id)


@router.post("/authorize-print", summary="Pre-flight Check & Audit for Barcode Label Printing")
async def authorize_barcode_print(
    req: PrintRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Enforces GRN, GS1/Non-GS1 SKU barcode permission, and Admin/Manager override audit before client-side print/PRN download."""
    return await BarcodeRouterService.authorize_print(db, tenant_ctx, current_user, req)


@router.post("/print")
async def print_labels(
    req: PrintRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Generate ZPL commands stream, record print history, and dispatch stream via raw TCP socket."""
    return await BarcodeRouterService.print_labels(db, tenant_ctx, current_user, req)


@router.post(
    "/print-jobs/{job_id}/ack",
    summary="Acknowledge QZ Tray Local Print Execution",
)
async def ack_print_job(
    job_id: str,
    req: PrintJobAckRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """
    Updates PrintHistory status from Pending to Success or Failed following QZ Tray execution.
    Tenant-scoped and idempotent.
    """
    return await BarcodeRouterService.ack_print_history(
        db, job_id, tenant_ctx.company_id, current_user.username, req
    )


@router.get(
    "/print-history",
    response_model=List[PrintHistoryResponse],
)
async def list_print_history(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Fetch history logs of printed label batches for current company."""
    return await BarcodeRouterService.list_print_history(db, tenant_ctx.company_id)


@router.get("/printer-settings")
async def get_printer_settings(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Fetch default thermal printer IP, port, and dispatch mode settings for current company."""
    return await PrinterService.get_configured_printer(db, company_id=tenant_ctx.company_id)


@router.post(
    "/printer-settings",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def save_printer_settings(
    req: PrinterSettingsRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Update printer connection settings and dispatch mode for current company."""
    return await BarcodeRouterService.save_printer_settings(db, tenant_ctx.company_id, req)


@router.get(
    "/diagnostics",
    summary="Hardware-Independent Thermal Printer & Engine Diagnostics",
)
async def printer_diagnostics(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """
    Hardware-Independent Diagnostics Endpoint for SMRITI Printing Subsystem.
    Evaluates Zebra ZPL, TSC TSPL, and ESC/POS Engines and checks printer connectivity.
    """
    return await PrinterService.run_diagnostics(db, company_id=tenant_ctx.company_id)


@router.post(
    "/test-print",
    summary="Dispatch Test Pattern to Thermal or Receipt Printer",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def test_print(
    req: Dict[str, Any] = Body(...),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Generates and dispatches a test pattern or PRN stream without modifying transactional data."""
    fmt = req.get("format", "ZPL").upper()
    save_as_prn = bool(req.get("saveAsPrn", False))
    target_override = req.get("target_override")

    if fmt == "TSPL":
        payload = PrinterService.generate_tspl_label(
            item_code="TEST-SKU", barcode="8901234567890", name="SMRITI TEST LABEL", price=100.0, mrp=150.0
        )
        is_binary = False
    elif fmt == "ESCPOS":
        payload = PrinterService.generate_escpos_receipt(
            store_name="SMRITI RETAIL LAB",
            invoice_no="TEST-RECEIPT-001",
            items=[{"name": "Test Item 1", "quantity": 1, "price": 100.0, "total_amount": 100.0}],
            subtotal=100.0,
            tax_total=18.0,
            grand_total=118.0,
            cashier_name=current_user.username,
        )
        is_binary = True
    else:
        payload = PrinterService.generate_zpl_label(
            item_code="TEST-SKU", barcode="8901234567890", name="SMRITI TEST LABEL", price=100.0, mrp=150.0
        )
        is_binary = False

    return await PrinterService.dispatch_payload(
        session=db,
        payload_data=payload,
        user_name=current_user.username,
        item_code="TEST-SKU",
        item_name="SMRITI Diagnostics Test Print",
        barcode="8901234567890",
        quantity=1,
        is_binary=is_binary,
        save_as_prn=save_as_prn,
        override_target=target_override,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id,
    )


@router.get(
    "/qz/certificate",
    summary="Fetch QZ Tray Public X.509 Certificate",
    response_class=Response,
)
async def get_qz_certificate():
    """Returns the public X.509 Digital Certificate in PEM format for QZ Tray silent printing trust."""
    cert = QzSecurityService.get_public_certificate()
    return Response(content=cert, media_type="text/plain")


@router.get(
    "/qz/sign",
    summary="Cryptographically Sign QZ Tray Request (GET)",
    response_class=Response,
    dependencies=[Depends(require_role(*QZ_SIGN_ALLOWED_ROLES))],
)
@router.post(
    "/qz/sign",
    summary="Cryptographically Sign QZ Tray Request (POST)",
    response_class=Response,
    dependencies=[Depends(require_role(*QZ_SIGN_ALLOWED_ROLES))],
)
async def sign_qz_request(
    request: Optional[str] = None,
    req_body: Optional[Dict[str, Any]] = Body(default=None),
    current_user: User = Depends(get_current_user),
):
    """Cryptographically signs the QZ Tray request payload for authorized printing roles."""
    to_sign = request
    if not to_sign and req_body:
        to_sign = req_body.get("request") or req_body.get("data") or req_body.get("to_sign")

    if not to_sign or not isinstance(to_sign, str) or not to_sign.strip():
        raise HTTPException(status_code=400, detail="Missing request string to sign.")

    try:
        signature = QzSecurityService.sign_request(to_sign)
        return Response(content=signature, media_type="text/plain")
    except Exception:
        logger.exception("Failed to generate QZ signature for user=%s", current_user.username)
        raise HTTPException(status_code=500, detail="Failed to generate QZ signature.")


@router.get(
    "/templates",
    response_model=List[TemplateSummaryResponse],
    summary="List Protocol-Agnostic Label Templates",
)
async def list_label_templates():
    """Returns registered protocol-agnostic label templates with dimensions and live SVG sample previews."""
    templates = template_registry.list_all()
    return [
        TemplateSummaryResponse(
            id=t.id,
            name=t.name,
            width_mm=t.width_mm,
            height_mm=t.height_mm,
            default_dpi=t.default_dpi,
            description=t.description,
            sample_svg=render_svg(t),
        )
        for t in templates
    ]


@router.post(
    "/print-jobs",
    response_model=PrintJobResponse,
    summary="Create & Compile Industrial Barcode Print Job",
)
async def create_print_job(
    request: PrintJobCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Central Barcode Print Job Endpoint."""
    return await BarcodeRouterService.create_print_job(db, tenant_ctx, current_user, request)


@router.get(
    "/print-jobs",
    response_model=List[PrintJobResponse],
    summary="List Barcode Print Jobs",
)
async def list_print_jobs(
    limit: int = 50,
    offset: int = 0,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Returns paginated print job history for the current tenant workspace."""
    return await BarcodeRouterService.list_print_jobs(db, tenant_ctx.tenant_id, limit, offset)


@router.get(
    "/print-jobs/{job_id}",
    response_model=PrintJobResponse,
    summary="Get Print Job Details",
)
async def get_print_job(
    job_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    return await BarcodeRouterService.get_print_job(db, tenant_ctx.tenant_id, job_id)


@router.patch(
    "/print-jobs/{job_id}/status",
    response_model=PrintJobResponse,
    summary="Update Print Job Execution Status",
)
async def update_print_job_status(
    job_id: str,
    body: PrintJobStatusUpdateRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Updates the execution status (PRINTING, COMPLETED, FAILED, CANCELLED) with optional hardware error details."""
    return await BarcodeRouterService.update_print_job_status(db, tenant_ctx.tenant_id, job_id, body)


@router.post(
    "/print-jobs/{job_id}/ack",
    response_model=PrintJobResponse,
    summary="Acknowledge Print Job Execution (QZ Tray / Spooler Callback)",
)
async def acknowledge_print_job(
    job_id: str,
    body: PrintJobAckRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Called by QZ Tray client or local print agent to acknowledge success or report hardware/spooler errors."""
    return await BarcodeRouterService.acknowledge_barcode_print_job(db, tenant_ctx.tenant_id, job_id, body)
