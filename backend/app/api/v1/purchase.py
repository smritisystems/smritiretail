"""
Project      : SMRITI Retail OS
Repository   : SMRITIRetailNX
Organization : AITDL NETWORKS

Founders

* Pushpa Devi Jawahar Mallah
  * Founder & Chairperson
  * Phone: +91 9324117007
  * Email: founder@aitdl.com

* Jawahar Ramkripal Mallah
  * Founder, Chief Executive Officer (CEO) & Chief Software Architect
  * Email: founder@aitdl.com

* Websites: aitdl.com | erpnbook.com | smritibooks.com

* Version    : 3.35.0
* Created    : 2026-07-11
* Modified   : 2026-11-03
* Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
* License    : Proprietary Commercial Software
Classification: Internal
"""

from decimal import Decimal
from typing import List, Optional, Dict, Any
from fastapi import APIRouter, Depends, Query, Response, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import get_company_db, get_tenant_context, require_role, TenantContext, get_current_user
from ...models.auth import User, UserRole
from ...schemas.purchase import (
    SupplierCreate, SupplierUpdate, SupplierResponse,
    PurchaseOrderCreate, PurchaseOrderResponse, PurchaseOrderItemResponse,
    PurchaseOrderCancelRequest, PurchaseOrderAmendRequest, PurchaseOrderConfirmRequest,
    PurchaseOrderItemBarcodeRequest,
    PurchaseReceiptCreate, PurchaseReceiptUpdate, PurchaseReceiptResponse, PurchaseReceiptItemResponse,
    PurchaseJurisdictionConfigCreate, PurchaseConfigJurisdictionRequest, PurchaseReorderConvertRequest,
    DebitNoteCreate, DebitNoteResponse, DebitNoteCancelRequest, PurchaseBillCreate, PurchaseBillResponse,
    ThreeWayMatchingCommitRequest, ThreeWayMatchingCommitResponse,
)
from ...schemas.inward_cost import (
    InwardCostComponentTypeResponse,
    InwardCostComponentResponse,
    CostAllocationPreviewResponse,
    WhyThisCostBreakdownResponse,
)
from ...services.purchase import PurchaseService
from ...services.purchase_router_svc import (
    PurchaseRouterService,
    approval_reasons_fallback,
    cancel_reasons_fallback,
)

router = APIRouter()

# ─────────────────────────── Suppliers ───────────────────────────

@router.post(
    "/suppliers",
    response_model=SupplierResponse,
    status_code=201,
    include_in_schema=False,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))],
)
@router.post(
    "/suppliers/",
    response_model=SupplierResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))],
)
async def create_supplier(
    req: SupplierCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Create a new supplier. MANAGER or SYSADMIN only."""
    service = PurchaseService(db, tenant)
    return await service.create_supplier(req)


@router.get(
    "/suppliers",
    response_model=List[SupplierResponse],
    include_in_schema=False,
)
@router.get(
    "/suppliers/",
    response_model=List[SupplierResponse],
)
async def list_suppliers(
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """List all suppliers for the current tenant."""
    service = PurchaseService(db, tenant)
    return await service.list_suppliers()


@router.get(
    "/suppliers/{supplier_id}",
    response_model=SupplierResponse,
)
async def get_supplier(
    supplier_id: str,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Get a supplier by ID."""
    service = PurchaseService(db, tenant)
    return await service.get_supplier(supplier_id)



# ─────────────────────────── Purchase Orders — Contract URL Aliases (Phase 4A) ─────────────────────────
# Contract URLs: when mounted at /api/v1/purchase, /orders/ resolves to /api/v1/purchase/orders/
# Legacy /purchase-orders/ routes remain for backward compatibility (deprecated at v3.20.0).

@router.get("/orders", response_model=List[PurchaseOrderResponse], include_in_schema=False)
@router.get("/orders/", response_model=List[PurchaseOrderResponse], summary="List Purchase Orders (Contract URL)")
async def list_purchase_orders_contract(
    pending_only: bool = Query(default=False, description="Filter only pending/open POs (exclude RECEIVED and CANCELLED)"),
    supplier_id: Optional[str] = Query(default=None, description="Filter by supplier ID"),
    status: Optional[str] = Query(default=None, description="Filter by status: DRAFT, SUBMITTED, CONFIRMED, PARTIALLY_RECEIVED, RECEIVED, COMPLETED, CANCELLED (comma-separated for multiple)"),
    page: Optional[int] = Query(default=None, ge=1, description="Page number"),
    page_size: Optional[int] = Query(default=None, ge=1, le=500, description="Page size"),
    sort: Optional[str] = Query(default=None, description="Sort field"),
    order: Optional[str] = Query(default=None, description="Sort order: asc or desc"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List purchase orders with line items — canonical contract URL. Phase B: supports ?status=DRAFT,SUBMITTED filter."""
    return await PurchaseRouterService(db, tenant_ctx).list_purchase_orders_enriched(
        pending_only=pending_only,
        supplier_id=supplier_id,
        status=status,
        page=page,
        page_size=page_size,
        sort=sort,
        order=order,
    )


@router.get(
    "/orders/next-number",
    summary="Get Next Available Purchase Order Number",
    response_model=dict,
)
async def get_next_order_number(
    prefix: Optional[str] = Query(default=None, description="Order number prefix, e.g. PO13"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Return the next available sequential order number for the given prefix.
    Response: {"prefix": "PO13", "next_number": 47, "next_order_no": "PO13-47"}
    """
    return await PurchaseService(db, tenant_ctx).get_next_order_number(prefix)



@router.post("/orders", response_model=PurchaseOrderResponse, status_code=201,
             include_in_schema=False,
             dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))])
@router.post("/orders/", response_model=PurchaseOrderResponse, status_code=201,
             summary="Create Purchase Order (Contract URL)",
             dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))])
async def create_purchase_order_contract(
    order_in: PurchaseOrderCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Create a purchase order — canonical contract URL."""
    if not order_in.warehouse_id:
        raise HTTPException(
            status_code=422,
            detail={
                "code": "PURCHASE_WAREHOUSE_REQUIRED",
                "title": "Receiving warehouse required",
                "explanation": "Select where this order should be delivered before saving it.",
                "suggested_action": "Choose an active warehouse from the Delivery Location / Warehouse list.",
            },
        )
    policy = await POPolicyConfigService(db, tenant_ctx).get_policy()
    return await PurchaseService(db, tenant_ctx).create_purchase_order(
        order_in,
        strict_item_master_only=bool(policy.strict_item_master_only),
        cost_tax_mode=str(policy.cost_tax_mode or "EXCLUSIVE"),
        allow_backdated_po=bool(policy.allow_backdated_po),
    )


@router.get("/orders/{order_id}", response_model=PurchaseOrderResponse, summary="Get Purchase Order (Contract URL)")
async def get_purchase_order_contract(
    order_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Get a purchase order by ID — canonical contract URL."""
    return await PurchaseRouterService(db, tenant_ctx).get_purchase_order_enriched(order_id)


@router.put("/orders/{order_id}", response_model=PurchaseOrderResponse, summary="Update Purchase Order (Draft)",
            dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))])
@router.put("/orders/{order_id}/", response_model=PurchaseOrderResponse, include_in_schema=False,
            dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))])
async def update_purchase_order_contract(
    order_id: str,
    order_in: PurchaseOrderCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Update a purchase order in DRAFT status — canonical contract URL."""
    policy = await POPolicyConfigService(db, tenant_ctx).get_policy()
    return await PurchaseService(db, tenant_ctx).update_purchase_order(
        order_id,
        order_in,
        strict_item_master_only=bool(policy.strict_item_master_only),
        cost_tax_mode=str(policy.cost_tax_mode or "EXCLUSIVE"),
        allow_backdated_po=bool(policy.allow_backdated_po),
    )


@router.post("/orders/{order_id}/cancel", response_model=dict, status_code=200,
             summary="Cancel Purchase Order (Contract URL)",
             dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))])
async def cancel_purchase_order_contract(
    order_id: str,
    req: PurchaseOrderCancelRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Cancel a purchase order — canonical contract URL. Phase C: forwards structured reason_code."""
    return await PurchaseService(db, tenant_ctx).cancel_purchase_order(
        order_id, req.reason, reason_code=req.reason_code
    )


@router.post("/orders/{order_id}/amend", response_model=PurchaseOrderResponse, status_code=201,
             summary="Amend Purchase Order (Contract URL)",
             dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))])
async def amend_purchase_order_contract(
    order_id: str,
    req: PurchaseOrderAmendRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Amend a purchase order — canonical contract URL. Phase D: sets parent_order_id + amend_revision chain."""
    new_order = await PurchaseService(db, tenant_ctx).amend_purchase_order(order_id, req)
    return new_order


@router.get(
    "/orders/{order_id}/amendment-history",
    response_model=List[dict],
    summary="Get PO Amendment History (Phase D)",
    tags=["PO Lifecycle"],
)
async def get_amendment_history(
    order_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Return the full revision chain for a purchase order.
    Walks parent_order_id back to the original (rev 0), then collects all
    related amendments. Returns chain sorted by amend_revision ascending.
    Safe for any PO regardless of status.
    """
    return await PurchaseService(db, tenant_ctx).get_amendment_history(order_id)


# ─────────────────────────── Purchase Receipts (GRN) ───────────────────────────

def _extract_attachments(notes: Optional[str]) -> Optional[List[Dict[str, Any]]]:
    if not notes:
        return None
    import re
    import json
    import base64

    # 1. Base64 encoding pattern
    m_b64 = re.search(r'\[ATTACHMENTS_METADATA_B64:([A-Za-z0-9+/=]+)\]', notes)
    if m_b64:
        try:
            decoded = base64.b64decode(m_b64.group(1)).decode("utf-8")
            return json.loads(decoded)
        except Exception:
            pass

    # 2. Raw JSON array pattern (fallback/legacy)
    m_raw = re.search(r'\[ATTACHMENTS_METADATA:(\[.*?\])\]', notes)
    if m_raw:
        try:
            return json.loads(m_raw.group(1))
        except Exception:
            pass

    return None


@router.get(
    "/receipts/next-number",
    summary="Get Next Available Goods Received Note (GRN) Number",
    response_model=dict,
)
@router.get(
    "/purchase-receipts/next-number",
    summary="Get Next Available Goods Received Note (GRN) Number",
    response_model=dict,
)
async def get_next_receipt_number(
    prefix: Optional[str] = Query(default=None, description="GRN number prefix, e.g. GRN"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Return the next available sequential GRN number for the given prefix.
    Response: {"prefix": "GRN", "financial_year": "26-27", "next_number": 29, "next_receipt_no": "GRN/26-27/0029"}
    """
    return await PurchaseService(db, tenant_ctx).get_next_receipt_number(prefix)


@router.post(
    "/receipts",
    response_model=PurchaseReceiptResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE, UserRole.INVENTORY_MANAGER))],
)
@router.post(
    "/receipts/",
    response_model=PurchaseReceiptResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE, UserRole.INVENTORY_MANAGER))],
)
@router.post(
    "/purchase-receipts/",
    response_model=PurchaseReceiptResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE, UserRole.INVENTORY_MANAGER))],
)
async def create_purchase_receipt(
    req: PurchaseReceiptCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Post a Goods Receipt Note (GRN).
    MANAGER or SYSADMIN only.
    """
    policy = await POPolicyConfigService(db, tenant).get_policy()
    service = PurchaseService(db, tenant)
    receipt = await service.create_purchase_receipt(
        req,
        assign_barcodes_on_post=(str(policy.barcode_assignment_stage or "ON_GRN_POST").upper() == "ON_GRN_POST"),
        grn_barcode_allocation_mode=str(policy.grn_barcode_allocation_mode or "POOL_FIRST"),
        assigned_by=getattr(tenant, "user_id", None) or "GRN_POST",
        cost_tax_mode=str(policy.cost_tax_mode or "EXCLUSIVE"),
    )
    receipt_loaded, items = await service.get_purchase_receipt(receipt.id)



    return PurchaseReceiptResponse(
        id=receipt_loaded.id,
        identity_code=receipt_loaded.identity_code,
        receipt_no=receipt_loaded.receipt_no,
        supplier_id=receipt_loaded.supplier_id,
        warehouse_id=receipt_loaded.warehouse_id,
        order_id=receipt_loaded.order_id,
        status=receipt_loaded.status,
        notes=receipt_loaded.notes,
        subtotal=receipt_loaded.subtotal,
        tax_total=receipt_loaded.tax_total,
        grand_total=receipt_loaded.grand_total,
        company_id=receipt_loaded.company_id,
        branch_id=receipt_loaded.branch_id,
        items=[PurchaseReceiptItemResponse.model_validate(i) for i in items],
        cost_components=[InwardCostComponentResponse.model_validate(c) for c in (receipt_loaded.cost_components or [])],
        attachments=_extract_attachments(receipt_loaded.notes),
    )


@router.get(
    "/receipts",
    response_model=List[PurchaseReceiptResponse],
)
@router.get(
    "/receipts/",
    response_model=List[PurchaseReceiptResponse],
)
@router.get(
    "/purchase-receipts/",
    response_model=List[PurchaseReceiptResponse],
)
async def list_purchase_receipts(
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """List all purchase receipts (GRNs) for the current tenant."""
    service = PurchaseService(db, tenant)
    receipts = await service.list_purchase_receipts()



    results = []
    for r in receipts:
        results.append(
            PurchaseReceiptResponse(
                id=r.id,
                identity_code=r.identity_code,
                receipt_no=r.receipt_no,
                supplier_id=r.supplier_id,
                warehouse_id=r.warehouse_id,
                order_id=r.order_id,
                status=r.status,
                notes=r.notes,
                created_at=r.created_at,
                subtotal=r.subtotal,
                tax_total=r.tax_total,
                grand_total=r.grand_total,
                company_id=r.company_id,
                branch_id=r.branch_id,
                items=[PurchaseReceiptItemResponse.model_validate(i) for i in (r.items or [])],
                cost_components=[InwardCostComponentResponse.model_validate(c) for c in (r.cost_components or [])],
                attachments=_extract_attachments(r.notes),
            )
        )
    return results


@router.get(
    "/receipts/{receipt_id}",
    response_model=PurchaseReceiptResponse,
)
@router.get(
    "/purchase-receipts/{receipt_id}",
    response_model=PurchaseReceiptResponse,
)
async def get_purchase_receipt(
    receipt_id: str,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Get a purchase receipt with its line items."""
    service = PurchaseService(db, tenant)
    receipt, items = await service.get_purchase_receipt(receipt_id)
    cost_components = await PurchaseRouterService(db, tenant).get_receipt_cost_components(receipt_id)

    return PurchaseReceiptResponse(
        id=receipt.id,
        identity_code=receipt.identity_code,
        receipt_no=receipt.receipt_no,
        supplier_id=receipt.supplier_id,
        warehouse_id=receipt.warehouse_id,
        order_id=receipt.order_id,
        status=receipt.status,
        notes=receipt.notes,
        created_at=receipt.created_at,
        subtotal=receipt.subtotal,
        tax_total=receipt.tax_total,
        grand_total=receipt.grand_total,
        company_id=receipt.company_id,
        branch_id=receipt.branch_id,
        items=[PurchaseReceiptItemResponse.model_validate(i) for i in items],
        cost_components=[InwardCostComponentResponse.model_validate(c) for c in cost_components],
        attachments=_extract_attachments(receipt.notes),
    )


@router.put(
    "/receipts/{receipt_id}",
    response_model=PurchaseReceiptResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
@router.patch(
    "/receipts/{receipt_id}",
    response_model=PurchaseReceiptResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def update_purchase_receipt(
    receipt_id: str,
    req: PurchaseReceiptUpdate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Update notes and attachments on an existing purchase receipt."""
    service = PurchaseService(db, tenant)
    receipt, items = await service.update_purchase_receipt(receipt_id, req)
    cost_components = await PurchaseRouterService(db, tenant).get_receipt_cost_components(receipt_id)

    return PurchaseReceiptResponse(
        id=receipt.id,
        identity_code=receipt.identity_code,
        receipt_no=receipt.receipt_no,
        supplier_id=receipt.supplier_id,
        warehouse_id=receipt.warehouse_id,
        order_id=receipt.order_id,
        status=receipt.status,
        notes=receipt.notes,
        subtotal=receipt.subtotal,
        tax_total=receipt.tax_total,
        grand_total=receipt.grand_total,
        company_id=receipt.company_id,
        branch_id=receipt.branch_id,
        items=[PurchaseReceiptItemResponse.model_validate(i) for i in items],
        cost_components=[InwardCostComponentResponse.model_validate(c) for c in cost_components],
        attachments=_extract_attachments(receipt.notes),
    )


# ─────────────────────────── Inward Landed Cost & Freight Engine ───────────────────────────

@router.get(
    "/inward-cost-types",
    response_model=List[InwardCostComponentTypeResponse],
)
async def list_inward_cost_types(
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
):
    """List all supported inward landed cost types (e.g. Freight, Cartage, Loading, Insurance)."""
    return await PurchaseRouterService(db, tenant).list_inward_cost_types()


@router.post(
    "/landed-cost/preview",
    response_model=CostAllocationPreviewResponse,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE))],
)
async def preview_landed_cost_allocation(
    payload: Dict[str, Any],
):
    """
    Preview how a landed cost amount distributes across items with exact 100% penny balancing.
    Payload:
      - component_type: str
      - total_amount: Decimal/float
      - allocation_method: str ('VALUE' | 'QUANTITY')
      - items: list of item dicts
    """
    return PurchaseRouterService.preview_landed_cost_allocation(payload)


@router.get(
    "/receipts/{receipt_id}/cost-components",
    response_model=List[InwardCostComponentResponse],
)
async def get_receipt_cost_components(
    receipt_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
):
    """Get all inward cost components attached to a GRN."""
    return await PurchaseRouterService(db, tenant).get_receipt_cost_components(receipt_id)


@router.get(
    "/receipts/{receipt_id}/landed-cost/breakdown/{item_id}",
    response_model=WhyThisCostBreakdownResponse,
)
async def get_receipt_item_cost_breakdown(
    receipt_id: str,
    item_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
):
    """
    Forensic explainability drill-down: 'Why is my landed cost ₹X?'
    Returns base purchase rate, discounts, and itemized cost component additions.
    """
    return await PurchaseRouterService(db, tenant).get_receipt_item_cost_breakdown(receipt_id, item_id)



# ─────────────────────────── Supplier UPDATE / DELETE ───────────────────────────

@router.put(
    "/suppliers/{supplier_id}",
    response_model=SupplierResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))],
)
async def update_supplier(
    supplier_id: str,
    req: SupplierUpdate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Partially update a supplier. MANAGER or SYSADMIN only."""
    service = PurchaseService(db, tenant)
    return await service.update_supplier(supplier_id, req)


@router.delete(
    "/suppliers/{supplier_id}",
    status_code=204,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_supplier(
    supplier_id: str,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Soft-delete a supplier. MANAGER or SYSADMIN only."""
    service = PurchaseService(db, tenant)
    await service.delete_supplier(supplier_id)
    return Response(status_code=204)


# ─────────────────────────── Purchase Order CANCEL / AMEND ───────────────────────────

@router.post(
    "/purchase-orders/{order_id}/cancel",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))],
)
async def cancel_purchase_order(
    order_id: str,
    req: PurchaseOrderCancelRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Cancel a purchase order (sets status=CANCELLED, soft-deletes).
    Only Confirmed/Draft orders can be cancelled.
    MANAGER or SYSADMIN only.
    """
    service = PurchaseService(db, tenant)
    return await service.cancel_purchase_order(order_id, req.reason)


@router.post(
    "/purchase-orders/{order_id}/amend",
    response_model=PurchaseOrderResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.PURCHASE_EXECUTIVE))],
)
async def amend_purchase_order(
    order_id: str,
    req: PurchaseOrderAmendRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Amend a Confirmed purchase order.
    Cancels the original and creates a new Confirmed PO with the supplied items.
    MANAGER or SYSADMIN only.
    """
    service = PurchaseService(db, tenant)
    new_order = await service.amend_purchase_order(order_id, req)
    _, items = await service.get_purchase_order(new_order.id)
    resp = PurchaseOrderResponse.model_validate(new_order)
    resp.items = [PurchaseOrderItemResponse.model_validate(i) for i in items]
    return resp


# ─────────────────────────── Reorder Suggestions ───────────────────────────

@router.get(
    "/reorder-suggestions",
    response_model=List[dict],
)
async def list_reorder_suggestions(
    supplier_id: Optional[str] = Query(None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Get inventory reorder suggestions."""
    service = PurchaseService(db, tenant)
    return await service.list_reorder_suggestions(supplier_id)


# ─────────────────────────── Jurisdiction Config ───────────────────────────

@router.get(
    "/jurisdiction",
    response_model=str,
)
async def get_jurisdiction(
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Get state jurisdiction."""
    service = PurchaseService(db, tenant)
    return await service.get_jurisdiction()


@router.post(
    "/jurisdiction",
    response_model=str,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def set_jurisdiction(
    req: PurchaseJurisdictionConfigCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Set state jurisdiction. MANAGER or SYSADMIN only."""
    service = PurchaseService(db, tenant)
    return await service.set_jurisdiction(req.company_state)


# ─────────────────────────── Phase 4B: Settings Alias (AD-1 resolved) ─────────
# /purchase/settings is an alias for /purchase/jurisdiction (already implemented).

@router.get("/settings", summary="Purchase Settings — company jurisdiction (AD-1)")
async def get_purchase_settings(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Return the company's current tax jurisdiction state. Alias for GET /jurisdiction."""
    service = PurchaseService(db, tenant_ctx)
    state = await service.get_jurisdiction()
    return {"company_state": state, "source": "purchase_jurisdiction_config"}


@router.post(
    "/settings/jurisdiction",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Update company jurisdiction (AD-1)",
)
async def update_purchase_jurisdiction(
    req: PurchaseJurisdictionConfigCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Update company_state tax jurisdiction. MANAGER or SYSADMIN only."""
    service = PurchaseService(db, tenant_ctx)
    state = await service.set_jurisdiction(req.company_state)
    return {"company_state": state, "message": "Tax jurisdiction updated."}


# ─────────────────────────── Legacy Purchase Config Aliases ─────────────────────────

@router.get("/config", summary="Purchase Config Legacy Alias")
async def get_purchase_config(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Legacy purchase configuration compatibility alias."""
    service = PurchaseService(db, tenant_ctx)
    state = await service.get_jurisdiction()
    return {"companyState": state}


@router.post(
    "/config/jurisdiction",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Legacy Purchase Config Jurisdiction Alias",
)
async def update_purchase_config_jurisdiction(
    req: PurchaseConfigJurisdictionRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Legacy purchase jurisdiction alias for Express frontend compatibility."""
    if req.state is None:
        return {"companyState": None}

    service = PurchaseService(db, tenant_ctx)
    state = await service.set_jurisdiction(req.state)
    return {"companyState": state}


@router.post(
    "/reorder-suggestions/convert",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Legacy Purchase Reorder Suggestions Convert Alias",
)
async def convert_reorder_suggestions(
    req: PurchaseReorderConvertRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Convert selected low-stock suggestions into a draft purchase order."""
    order = await PurchaseService(db, tenant_ctx).convert_reorder_suggestions_to_draft(
        req.supplierId, req.selectedProductIds
    )
    order_data = PurchaseOrderResponse.model_validate(order).model_dump()
    return {"order": order_data}


# ─────────────────────────── Phase A: Submit PO (DRAFT → SUBMITTED) ─────────────────────────────

@router.post(
    "/orders/{order_id}/submit",
    response_model=dict,
    summary="Submit Purchase Order (DRAFT → SUBMITTED)",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def submit_purchase_order(
    order_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user=Depends(get_current_user),
):
    """Submit a DRAFT purchase order for approval (sets status to SUBMITTED). MANAGER or SYSADMIN only."""
    submitted_by = (
        getattr(current_user, "username", None)
        or getattr(current_user, "email", None)
        or str(getattr(current_user, "id", ""))
    )
    submitted_by_role = getattr(current_user, "role", None)
    if hasattr(submitted_by_role, "value"):
        submitted_by_role = submitted_by_role.value
    return await PurchaseService(db, tenant_ctx).submit_purchase_order(
        order_id,
        submitted_by=submitted_by,
        submitted_by_role=str(submitted_by_role or "MANAGER").upper(),
    )


# ─────────────────────────── Phase A: Confirm PO (SUBMITTED → CONFIRMED) ─────────────────────────

@router.post(
    "/orders/{order_id}/confirm",
    response_model=dict,
    summary="Confirm Purchase Order (SUBMITTED → CONFIRMED)",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def confirm_purchase_order(
    order_id: str,
    req: PurchaseOrderConfirmRequest = None,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user=Depends(get_current_user),
):
    """Confirm a SUBMITTED purchase order (sets status to CONFIRMED). MANAGER or SYSADMIN only."""
    confirmed_by = (
        getattr(current_user, "username", None)
        or getattr(current_user, "email", None)
        or str(getattr(current_user, "id", ""))
    )
    confirmed_by_role = getattr(current_user, "role", None)
    if hasattr(confirmed_by_role, "value"):
        confirmed_by_role = confirmed_by_role.value
    notes = req.notes if req else None
    policy = await POPolicyConfigService(db, tenant_ctx).get_policy()
    return await PurchaseService(db, tenant_ctx).confirm_purchase_order(
        order_id,
        confirmed_by=confirmed_by,
        notes=notes,
        confirmed_by_role=str(confirmed_by_role or "MANAGER").upper(),
        allow_provisional_articles=bool(policy.allow_provisional_articles_in_po and not policy.strict_item_master_only),
    )


@router.post(
    "/orders/{order_id}/items/{line_id}/barcode",
    response_model=dict,
    summary="Assign a supplier or generated internal barcode to a confirmed purchase order line",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def assign_purchase_order_item_barcode(
    order_id: str,
    line_id: str,
    req: PurchaseOrderItemBarcodeRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user=Depends(get_current_user),
):
    assigned_by = (
        getattr(current_user, "username", None)
        or getattr(current_user, "email", None)
        or str(getattr(current_user, "id", ""))
    )
    policy = await POPolicyConfigService(db, tenant_ctx).get_policy()
    barcode = await PurchaseService(db, tenant_ctx).assign_purchase_order_item_barcode(
        order_id,
        line_id,
        req,
        assigned_by=assigned_by,
        enforce_grn_only=(str(policy.barcode_assignment_stage or "ON_GRN_POST").upper() == "ON_GRN_POST"),
    )
    return {
        "id": barcode.id,
        "barcode": barcode.barcode,
        "barcode_type": barcode.barcode_type,
        "item_id": barcode.item_id,
        "variant_id": barcode.variant_id,
        "is_primary": barcode.is_primary,
        "status": barcode.status,
    }


# ─────────────────────────── Phase 4B: Reports ────────────────────────────────

@router.get("/reports/outstanding", summary="Supplier Outstanding Report")
async def get_outstanding_report(
    supplier_id: Optional[str] = Query(default=None, description="Optional supplier identifier or party ID to filter scorecard"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List suppliers with POs, outstanding values, and scorecard SLA metrics."""
    return await PurchaseService(db, tenant_ctx).get_outstanding_suppliers(supplier_id=supplier_id)


@router.get("/reports/pending-delivery", summary="Pending Delivery Report")
async def get_pending_delivery_report(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List CONFIRMED POs that have not yet received a GRN (purchase receipt)."""
    return await PurchaseService(db, tenant_ctx).get_pending_delivery_pos()


# ─────────────────────────── Phase 4B: Supplier Default Rate (AD-2) ──────────

@router.get(
    "/suppliers/{supplier_id}/default-rate",
    summary="Supplier Default Cost Rate for a Product (AD-2)",
)
async def get_supplier_default_rate(
    supplier_id: str,
    product_id: str = Query(..., description="Product ID to look up cost for"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Return the last GRN unit cost for this supplier+product combination.
    Falls back to last PO unit cost if no GRN exists.
    """
    return await PurchaseService(db, tenant_ctx).get_supplier_default_rate(supplier_id, product_id)


# ───────────────────────────────────────── Purchase Debit Notes ─────────────────────────────────────────

@router.post(
    "/debit-notes",
    response_model=DebitNoteResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE, UserRole.ACCOUNTANT))],
)
@router.post(
    "/debit-notes/",
    response_model=DebitNoteResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE, UserRole.ACCOUNTANT))],
)
async def create_debit_note(
    req: DebitNoteCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Post a purchase debit note against a supplier/GRN."""
    service = PurchaseService(db, tenant)
    res = await service.create_debit_note(req)
    return DebitNoteResponse.model_validate(res)


@router.post(
    "/debit-notes/{debit_note_id}/cancel",
    response_model=DebitNoteResponse,
    status_code=200,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.ACCOUNTANT))],
)
@router.post(
    "/debit-notes/{debit_note_id}/cancel/",
    response_model=DebitNoteResponse,
    status_code=200,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.ACCOUNTANT))],
)
async def cancel_debit_note(
    debit_note_id: str,
    req: DebitNoteCancelRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Cancel a purchase debit note, reversing GL entries and restoring supplier outstanding."""
    service = PurchaseService(db, tenant)
    res = await service.cancel_debit_note(
        debit_note_id=debit_note_id,
        supplier_id=req.supplier_id,
        claim_amount=req.claim_amount,
        tax_amount=req.tax_amount or Decimal("0.00"),
        total_debit_amount=req.total_debit_amount,
        debit_note_no=req.debit_note_no,
        reason=req.reason,
        cancelled_by=getattr(tenant, "user_id", None),
    )
    return DebitNoteResponse.model_validate(res)


# ───────────────────────────────────────── Purchase Bills / Invoices ─────────────────────────────────────────

@router.post(
    "/bills",
    response_model=PurchaseBillResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE, UserRole.ACCOUNTANT))],
)
@router.post(
    "/bills/",
    response_model=PurchaseBillResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE, UserRole.ACCOUNTANT))],
)
@router.post(
    "/invoices",
    response_model=PurchaseBillResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE, UserRole.ACCOUNTANT))],
)
@router.post(
    "/invoices/",
    response_model=PurchaseBillResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE, UserRole.ACCOUNTANT))],
)
async def create_purchase_bill(
    req: PurchaseBillCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Post a supplier purchase bill/invoice linked to a GRN."""
    service = PurchaseService(db, tenant)
    res = await service.create_purchase_bill(req)
    return PurchaseBillResponse.model_validate(res)


@router.get(
    "/bills",
    response_model=List[PurchaseBillResponse],
    summary="List Purchase Bills",
)
@router.get(
    "/bills/",
    response_model=List[PurchaseBillResponse],
    include_in_schema=False,
)
@router.get(
    "/invoices",
    response_model=List[PurchaseBillResponse],
    include_in_schema=False,
)
@router.get(
    "/invoices/",
    response_model=List[PurchaseBillResponse],
    include_in_schema=False,
)
async def list_purchase_bills(
    supplier_id: Optional[str] = Query(default=None, description="Filter bills by supplier ID"),
    status: Optional[str] = Query(default=None, description="Filter bills by status (e.g. POSTED, PAID)"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """List purchase bills for the active tenant, with optional supplier and status filtering."""
    service = PurchaseService(db, tenant)
    bills = await service.list_purchase_bills(supplier_id=supplier_id, status=status)
    return [PurchaseBillResponse.model_validate(b) for b in bills]


@router.get(
    "/bills/{bill_id}",
    response_model=PurchaseBillResponse,
    summary="Get Purchase Bill by ID",
)
@router.get(
    "/invoices/{bill_id}",
    response_model=PurchaseBillResponse,
    include_in_schema=False,
)
async def get_purchase_bill(
    bill_id: str,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Retrieve a specific purchase bill by ID."""
    service = PurchaseService(db, tenant)
    bill = await service.get_purchase_bill(bill_id)
    return PurchaseBillResponse.model_validate(bill)


@router.post(
    "/bills/{bill_id}/cancel",
    response_model=dict,
    status_code=200,
    summary="Cancel Purchase Bill",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.ACCOUNTANT))],
)
@router.post(
    "/bills/{bill_id}/cancel/",
    response_model=dict,
    status_code=200,
    include_in_schema=False,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.ACCOUNTANT))],
)
@router.post(
    "/invoices/{bill_id}/cancel",
    response_model=dict,
    status_code=200,
    include_in_schema=False,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.ACCOUNTANT))],
)
async def cancel_purchase_bill(
    bill_id: str,
    reason: Optional[str] = Query(default=None, description="Cancellation reason"),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Cancel a purchase bill, reversing GL entries and restoring supplier liability."""
    service = PurchaseService(db, tenant)
    return await service.cancel_purchase_bill(
        bill_id=bill_id,
        reason=reason,
        cancelled_by=getattr(tenant, "user_id", None),
    )



# ═══════════════════════════════════════════════════════════════════════════════
# PO Vendor Product Control — v6.42.0 (Execution Command Rule 32 Phase 4–7)
# ═══════════════════════════════════════════════════════════════════════════════

from ...schemas.vendor_product_assignment import (
    VendorProductAssignmentCreate,
    VendorProductAssignmentUpdate,
    VendorProductAssignmentOut,
    VendorProductAssignmentListOut,
    POProductEvaluateRequest,
    POProductBatchEvaluateRequest,
    POProductDecision,
    POProductBatchDecision,
    POProductDiagnosticRequest,
    POProductDiagnosticOut,
    POPolicyConfigOut,
    POPolicyTemplateOut,
    POPolicyApplyRequest,
    POSubmitValidationRequest,
    POSubmitValidationResult,
    POVendorChangeRequest,
    POVendorChangeResult,
    PODuplicateCheckRequest,
    PODuplicateCheckResult,
    POApprovalReasonOut,
)
from ...services.vendor_product_assignment import VendorProductAssignmentService
from ...services.po_policy_config_service import POPolicyConfigService

# ────────────────────────── Vendor Product Assignments ──────────────────────────

@router.post(
    "/vendor-product-assignments/",
    response_model=VendorProductAssignmentOut,
    status_code=201,
    tags=["PO Vendor Control"],
    summary="Create a vendor-product assignment",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def create_vpa(
    req: VendorProductAssignmentCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Assign a product (at any catalog level) to a vendor with priority and effective dates.
    Requires MANAGER or SYSADMIN role.
    """
    svc = VendorProductAssignmentService(db, tenant)
    return await svc.create_assignment(req)


@router.get(
    "/vendor-product-assignments/",
    response_model=VendorProductAssignmentListOut,
    tags=["PO Vendor Control"],
    summary="List vendor-product assignments for a vendor",
)
async def list_vpa(
    vendor_id: str = Query(..., description="Vendor party ID or legacy supplier ID."),
    level: Optional[str] = Query(None, description="Filter by assignment level (BRAND/STYLE/ARTICLE/SKU/BARCODE etc.)"),
    status: Optional[str] = Query(None, description="Filter by status (ACTIVE/INACTIVE/RESTRICTED)."),
    limit: int = Query(100, le=500),
    offset: int = Query(0),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """List all vendor-product assignments for a given vendor."""
    svc = VendorProductAssignmentService(db, tenant)
    items, total = await svc.list_assignments_for_vendor(
        vendor_id=vendor_id, level=level, status_filter=status, limit=limit, offset=offset
    )
    return VendorProductAssignmentListOut(items=items, total=total)


@router.get(
    "/vendor-product-assignments/{assignment_id}",
    response_model=VendorProductAssignmentOut,
    tags=["PO Vendor Control"],
)
async def get_vpa(
    assignment_id: str,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    svc = VendorProductAssignmentService(db, tenant)
    return await svc.get_assignment(assignment_id)


@router.put(
    "/vendor-product-assignments/{assignment_id}",
    response_model=VendorProductAssignmentOut,
    tags=["PO Vendor Control"],
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def update_vpa(
    assignment_id: str,
    req: VendorProductAssignmentUpdate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    svc = VendorProductAssignmentService(db, tenant)
    return await svc.update_assignment(assignment_id, req)


@router.delete(
    "/vendor-product-assignments/{assignment_id}",
    tags=["PO Vendor Control"],
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_vpa(
    assignment_id: str,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    svc = VendorProductAssignmentService(db, tenant)
    return await svc.soft_delete_assignment(assignment_id)


# ────────────────────────── PO Product Evaluation ──────────────────────────────

@router.post(
    "/evaluate-product",
    response_model=POProductDecision,
    tags=["PO Vendor Control"],
    summary="Evaluate a single product for a vendor in a PO context",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE))],
)
async def evaluate_product(
    req: POProductEvaluateRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Authoritative backend decision: can this vendor include this product in a PO?
    Returns status (ASSIGNED/CROSS_VENDOR/UNASSIGNED/RESTRICTED) and
    action (ALLOW/READ_ONLY/APPROVAL_REQUIRED/BLOCK) with full explanation.
    The frontend must never independently calculate authorization.
    """
    return await PurchaseRouterService(db, tenant).evaluate_product(req)



@router.post(
    "/evaluate-products",
    response_model=POProductBatchDecision,
    tags=["PO Vendor Control"],
    summary="Batch-evaluate multiple products for the PO browse dialog",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE))],
)
async def evaluate_products_batch(
    req: POProductBatchEvaluateRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Batch-evaluate up to 200 products in one request for the browse dialog
    pre-evaluation. More efficient than calling evaluate-product in a loop.
    """
    return await PurchaseRouterService(db, tenant).evaluate_products_batch(req)


@router.post(
    "/product-diagnostic",
    response_model=POProductDiagnosticOut,
    tags=["PO Vendor Control"],
    summary="Admin diagnostic: full resolution chain for vendor + product",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def product_diagnostic(
    req: POProductDiagnosticRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Admin-only diagnostic. Returns the full assignment resolution chain,
    winning assignment, active policy, and final decision for support and audit.
    """
    return await PurchaseRouterService(db, tenant).product_diagnostic(req)


# ────────────────────────── PO Policy Configuration ────────────────────────────

@router.get(
    "/purchasing-policy",
    response_model=POPolicyConfigOut,
    tags=["PO Vendor Control"],
    summary="Get the current PO purchasing policy (business-language view)",
)
async def get_purchasing_policy(
    advanced: bool = Query(False, description="If true, include canonical parameter keys (SYSADMIN only)."),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Returns the active PO purchasing policy in business language.
    Technical canonical keys are only included when advanced=True (SYSADMIN only).
    """
    svc = POPolicyConfigService(db, tenant)
    return await svc.get_policy(include_canonical=advanced)


@router.get(
    "/purchasing-policy/templates",
    response_model=List[POPolicyTemplateOut],
    tags=["PO Vendor Control"],
    summary="List available business policy templates",
)
async def list_policy_templates(
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    List all available business templates (e.g. GENERAL_RETAIL, FOOTWEAR, ENTERPRISE).
    Used by the Guided and Custom configuration modes.
    """
    svc = POPolicyConfigService(db, tenant)
    return await svc.list_templates()


@router.post(
    "/purchasing-policy/apply",
    response_model=POPolicyConfigOut,
    tags=["PO Vendor Control"],
    summary="Apply a policy template or custom configuration",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def apply_purchasing_policy(
    req: POPolicyApplyRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Apply a policy template or custom values.
    Client MUST set confirmed=True after showing the diff to the user (Rule 18 — never silent overwrite).
    """
    if not req.confirmed:
        from fastapi import HTTPException as _HTTPException
        raise _HTTPException(
            status_code=400,
            detail=(
                "Policy changes require user confirmation. "
                "Please show the user the diff between current and proposed settings, "
                "then re-submit with confirmed=True."
            ),
        )
    svc = POPolicyConfigService(db, tenant)
    return await svc.apply_policy(req)


# ────────────────────────── PO Submit Validation ───────────────────────────────

@router.post(
    "/validate-po-submit",
    response_model=POSubmitValidationResult,
    tags=["PO Vendor Control"],
    summary="Authoritative revalidation of all PO lines before submission (§16, §37)",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE))],
)
async def validate_po_submit(
    req: POSubmitValidationRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Must be called on every PO submission.
    Detects stale decisions (policy changed since browse-time).
    Returns can_submit=False if ANY line has action=BLOCK.
    All 4 evaluation paths (browse/add/save/submit) call the same POProductPolicyEngine.
    """
    return await PurchaseRouterService(db, tenant).validate_po_submit(req)


# ────────────────────────── Vendor Change Re-evaluation ────────────────────────

@router.post(
    "/evaluate-vendor-change",
    response_model=POVendorChangeResult,
    tags=["PO Vendor Control"],
    summary="Re-evaluate all PO lines for a new vendor (§4, §22)",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE))],
)
async def evaluate_vendor_change(
    req: POVendorChangeRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Called when the buyer changes vendor on a PO that already has product lines.
    Returns per-line decisions under the new vendor, plus a summary count.
    The frontend uses this for the POVendorChangeDialog results phase.
    """
    return await PurchaseRouterService(db, tenant).evaluate_vendor_change(req)


# ────────────────────────── Duplicate Product Check ────────────────────────────

@router.post(
    "/check-duplicate-product",
    response_model=PODuplicateCheckResult,
    tags=["PO Vendor Control"],
    summary="Check if a product already exists on the PO (§24)",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.PURCHASE_EXECUTIVE))],
)
async def check_duplicate_product(
    req: PODuplicateCheckRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Checks the list of existing product refs against the new product ref.
    Returns is_duplicate=True with the matching line index if found.
    Frontend uses this to show: Increase Quantity / Add Separate Line / Cancel.
    """
    ref = req.new_product_ref.strip().lower()
    for idx, existing in enumerate(req.existing_product_refs):
        if existing.strip().lower() == ref:
            return PODuplicateCheckResult(
                is_duplicate=True,
                existing_line_index=idx,
                existing_product_ref=req.existing_product_refs[idx],
                existing_qty=None,  # qty is managed client-side
            )
    return PODuplicateCheckResult(is_duplicate=False)


# ────────────────────────── Approval Reasons ───────────────────────────────────

@router.get(
    "/approval-reasons",
    response_model=List[POApprovalReasonOut],
    tags=["PO Vendor Control"],
    summary="List PO cross-vendor approval reasons for the reason dropdown (§12)",
)
async def list_approval_reasons(
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Returns the 10 seeded approval reasons from the v1477 master.
    Used by POApprovalReasonDialog to populate the reason dropdown.
    Reasons are always shown in business language — no technical codes visible to buyer.
    """
    return await PurchaseRouterService(db, tenant).list_master_reasons(
        "PO_CROSS_VENDOR_REASON", approval_reasons_fallback()
    )


# ────────────────────────── Cancellation Reasons (Phase C) ────────────────────

@router.get(
    "/cancel-reasons",
    response_model=List[POApprovalReasonOut],
    tags=["PO Lifecycle"],
    summary="List PO cancellation reasons for the cancel reason picker (Phase C)",
)
async def list_cancel_reasons(
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """
    Returns the seeded cancellation reasons from the v1511 PO_CANCEL_REASON master.
    Used by POCancelReasonDialog to populate the reason dropdown.
    Falls back to 8 static reasons if the master lookup is unavailable.
    """
    return await PurchaseRouterService(db, tenant).list_master_reasons(
        "PO_CANCEL_REASON", cancel_reasons_fallback()
    )


# ─────────────────────────── 3-Way Matching Reconciliation ───────────────────────────

@router.post(
    "/3way-matching/commit",
    response_model=ThreeWayMatchingCommitResponse,
    summary="Commit 3-Way Matching Reconciliation",
)
async def commit_three_way_matching(
    payload: ThreeWayMatchingCommitRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN)),
):
    """
    Commit 3-Way Match reconciliation across Purchase Order (PO),
    Goods Receipt Note (GRN), and Vendor Tax Invoice.
    Validates line-level drift, generates an authoritative AP reconciliation voucher number,
    and logs an immutable cryptographic audit record.
    """
    return await PurchaseRouterService(db, tenant).commit_three_way_matching(payload, current_user)
