"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.16.3
Created      : 2026-08-25
Modified     : 2026-10-13
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import traceback
from decimal import Decimal
from typing import Any, List, Optional, Tuple
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import get_company_db, get_current_user, get_db, require_role
from ...models.auth import UserRole
from ...services.pricing_engine import PricingEngine
from ...services.price_revision_service import PriceRevisionService
from ...services.pricing_router_svc import (
    PricingRouterService,
    to_revision_response as _to_revision_response,
)
from ...services.system_parameter import SystemParameterService
from ...schemas.pricing import (
    PriceBookCreateRequest,
    PriceBookResponse,
    PriceBookEntryCreateRequest,
    PriceBookEntryResponse,
    CustomerPriceTierCreateRequest,
    CustomerPriceTierResponse,
    CustomerPriceAssignmentCreateRequest,
    CustomerPriceAssignmentResponse,
    PricingResolutionRequest,
    PricingResolutionResponse,
    SalesOrderPriceResolutionRequest,
    SalesOrderPriceResolutionResponse,
    SalesOrderPricingControlsResponse,
    BulkPricingRequest,
    BulkPricingResponse,
    PricingSnapshot,
    PriceRevisionCreateRequest,
    PriceRevisionResponse,
    PriceRevisionApprovalDecision,
    PriceRevisionBulkRequest,
    PriceRevisionBulkResponse,
    BulkItemFilterRequest,
    BulkItemFilterResponse,
)
from ...schemas.sales_factor import (
    SalesFactorDTO,
    SalesFactorUpsertRequest,
)

router = APIRouter()


def _extract_user_info(current_user: Any) -> Tuple[str, str]:
    if isinstance(current_user, dict):
        comp_id = current_user.get("company_id")
        user_id = current_user.get("sub", "usr-system")
    else:
        comp_id = getattr(current_user, "company_id", None)
        user_id = getattr(current_user, "id", None) or getattr(current_user, "username", "usr-system")

    if not comp_id or not str(comp_id).strip():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="SMRITI-PRICE-TENANT-REQUIRED: Authenticated tenant context is required.",
        )
    return str(comp_id).strip(), user_id


def _extract_user_and_role(current_user: Any) -> Tuple[str, str, str]:
    if isinstance(current_user, dict):
        comp_id = current_user.get("company_id")
        user_id = current_user.get("sub", "usr-system")
        role = current_user.get("role", "SYSADMIN")
    else:
        comp_id = getattr(current_user, "company_id", None)
        user_id = getattr(current_user, "id", None) or getattr(current_user, "username", "usr-system")
        role = getattr(current_user, "role", "SYSADMIN")
        if hasattr(role, "value"):
            role = role.value

    if not comp_id or not str(comp_id).strip():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="SMRITI-PRICE-TENANT-REQUIRED: Authenticated tenant context is required.",
        )
    return str(comp_id).strip(), user_id, str(role).upper()


def _validate_tenant_scope(auth_company_id: str, req_company_id: Optional[str]) -> str:
    """
    Enforces authoritative tenant trust boundary.
    The server-side authenticated company_id is authoritative.
    If req_company_id is provided and does not match auth_company_id, rejects immediately.
    """
    if not auth_company_id or not str(auth_company_id).strip():
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="SMRITI-PRICE-TENANT-REQUIRED: Authenticated tenant context is required.",
        )
    auth_cid = str(auth_company_id).strip()
    if req_company_id:
        req_cid = str(req_company_id).strip()
        if req_cid and req_cid != auth_cid:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail=f"SMRITI-PRICE-TENANT-MISMATCH: Requested company '{req_cid}' does not match authenticated tenant '{auth_cid}'.",
            )
    return auth_cid


# ============================================================================
# PRICE BOOK MANAGEMENT ENDPOINTS
# ============================================================================

@router.post("/books", response_model=PriceBookResponse, status_code=status.HTTP_201_CREATED, summary="Create Price Book")
async def create_price_book(
    req: PriceBookCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """Creates a new Price Book header with date validity and currency configuration."""
    try:
        company_id, user_id = _extract_user_info(current_user)
        pb = await PricingEngine.create_price_book(
            session=db,
            company_id=company_id,
            req=req,
            created_by=user_id,
        )
        return PriceBookResponse(
            id=pb.id,
            code=pb.code,
            name=pb.name,
            currency=pb.currency,
            is_default=pb.is_default,
            status=pb.status,
            valid_from=pb.valid_from,
            valid_to=pb.valid_to,
            description=pb.description,
            entries_count=0,
        )
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/books", response_model=List[PriceBookResponse], summary="List Price Books")
async def list_price_books(
    status_filter: Optional[str] = Query(None, alias="status"),
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(get_current_user),
):
    """Lists Price Books for the tenant."""
    company_id, _ = _extract_user_info(current_user)
    return await PricingRouterService.list_price_books(db, company_id, status_filter)


@router.post("/books/{book_id}/entries", response_model=PriceBookEntryResponse, status_code=status.HTTP_201_CREATED, summary="Add Price Book Entry")
async def add_price_book_entry(
    book_id: str,
    req: PriceBookEntryCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """Adds a volume break or item price point to a specified Price Book."""
    try:
        company_id, user_id = _extract_user_info(current_user)
        entry = await PricingEngine.add_price_book_entry(
            session=db,
            company_id=company_id,
            price_book_id=book_id,
            req=req,
            created_by=user_id,
        )
        return PriceBookEntryResponse(
            id=entry.id,
            price_book_id=entry.price_book_id,
            item_id=entry.item_id,
            variant_id=entry.variant_id,
            min_quantity=float(entry.min_quantity),
            selling_price=float(entry.selling_price),
            mrp=float(entry.mrp),
            cost_price=float(entry.cost_price) if entry.cost_price is not None else None,
        )
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# CUSTOMER PRICE TIER ENDPOINTS
# ============================================================================

@router.post("/tiers", response_model=CustomerPriceTierResponse, status_code=status.HTTP_201_CREATED, summary="Create Customer Price Tier")
async def create_customer_tier(
    req: CustomerPriceTierCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """Creates a Customer Price Tier with default percentage discount or Price Book link."""
    try:
        company_id, user_id = _extract_user_info(current_user)
        tier = await PricingEngine.create_customer_tier(
            session=db,
            company_id=company_id,
            req=req,
            created_by=user_id,
        )
        return CustomerPriceTierResponse(
            id=tier.id,
            code=tier.code,
            name=tier.name,
            price_book_id=tier.price_book_id,
            discount_percentage=float(tier.discount_percentage),
            description=tier.description,
        )
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/tiers", response_model=List[CustomerPriceTierResponse], summary="List Customer Price Tiers")
async def list_customer_tiers(
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(get_current_user),
):
    """Lists all customer price tiers."""
    company_id, _ = _extract_user_info(current_user)
    return await PricingRouterService.list_customer_tiers(db, company_id)


@router.post("/customer-assignments", response_model=CustomerPriceAssignmentResponse, status_code=status.HTTP_201_CREATED)
async def assign_customer_price_tier(
    req: CustomerPriceAssignmentCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """Create or replace the active price-tier assignment for a customer."""
    company_id, user_id = _extract_user_info(current_user)
    return await PricingRouterService.assign_customer_price_tier(db, company_id, user_id, req)


# ============================================================================
# PRICING RESOLUTION & SNAPSHOT ENDPOINTS
# ============================================================================

@router.get(
    "/sales-order-controls",
    response_model=SalesOrderPricingControlsResponse,
    summary="Get Sales Order Pricing Controls",
)
async def get_sales_order_pricing_controls(
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(get_current_user),
):
    company_id, _ = _extract_user_info(current_user)

    allow_discount_override = await SystemParameterService.resolve_parameter(
        db=db,
        param_code="SMRITI.SALES_ORDER.ALLOW_DISCOUNT_OVERRIDE",
        company_id=company_id,
    )
    allow_rate_override = await SystemParameterService.resolve_parameter(
        db=db,
        param_code="AllowRateAlterInBill",
        company_id=company_id,
    )
    return SalesOrderPricingControlsResponse(
        allow_discount_override=(
            bool(allow_discount_override.effective_value)
            if allow_discount_override else True
        ),
        allow_rate_override=(
            bool(allow_rate_override.effective_value)
            if allow_rate_override else True
        ),
    )


@router.post("/resolve", response_model=PricingResolutionResponse, summary="Resolve Effective Item Price")
async def resolve_pricing(
    req: PricingResolutionRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(
        require_role(
            UserRole.SYSADMIN,
            UserRole.MANAGER,
            UserRole.CASHIER,
            UserRole.INVENTORY_MANAGER,
            UserRole.ACCOUNTANT,
        )
    ),
):
    """Calculates hierarchical price resolution for a single item."""
    try:
        company_id, user_id = _extract_user_info(current_user)
        effective_cid = _validate_tenant_scope(company_id, req.company_id)
        res = await PricingEngine.calculate_effective_price(
            session=db,
            item_id=req.item_id,
            variant_id=req.variant_id,
            quantity=Decimal(str(req.quantity)),
            price_book_code=req.price_book_code,
            customer_tier_code=req.customer_tier_code,
            as_of_date=req.as_of_date,
            company_id=effective_cid,
        )
        return PricingResolutionResponse(**res)
    except HTTPException:
        raise
    except ValueError as ve:
        err_msg = str(ve)
        if "SMRITI-PRICE-TENANT-REQUIRED" in err_msg or "SMRITI-PRICE-TENANT-MISMATCH" in err_msg:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=err_msg)
        raise HTTPException(status_code=400, detail=err_msg)
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.post(
    "/sales-order-resolve",
    response_model=SalesOrderPriceResolutionResponse,
    summary="Resolve Sales Order Price and Discount Defaults",
)
async def resolve_sales_order_price(
    req: SalesOrderPriceResolutionRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(
        require_role(
            UserRole.SYSADMIN,
            UserRole.MANAGER,
            UserRole.CASHIER,
            UserRole.INVENTORY_MANAGER,
            UserRole.ACCOUNTANT,
        )
    ),
):
    company_id, _ = _extract_user_info(current_user)
    return await PricingRouterService.resolve_sales_order_price(db, company_id, req)


@router.post("/resolve/bulk", response_model=BulkPricingResponse, summary="Resolve Bulk Cart/Order Pricing")
async def resolve_bulk_pricing(
    req: BulkPricingRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(
        require_role(
            UserRole.SYSADMIN,
            UserRole.MANAGER,
            UserRole.CASHIER,
            UserRole.INVENTORY_MANAGER,
            UserRole.ACCOUNTANT,
        )
    ),
):
    """Calculates multi-line item prices and order subtotals."""
    try:
        company_id, user_id = _extract_user_info(current_user)
        effective_cid = _validate_tenant_scope(company_id, req.company_id)
        return await PricingEngine.calculate_bulk_pricing(session=db, req=req, company_id=effective_cid)
    except HTTPException:
        raise
    except ValueError as ve:
        err_msg = str(ve)
        if "SMRITI-PRICE-TENANT-REQUIRED" in err_msg or "SMRITI-PRICE-TENANT-MISMATCH" in err_msg:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=err_msg)
        raise HTTPException(status_code=400, detail=err_msg)
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/snapshot", response_model=PricingSnapshot, summary="Generate Transaction Pricing Snapshot")
async def generate_pricing_snapshot(
    req: BulkPricingRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(
        require_role(
            UserRole.SYSADMIN,
            UserRole.MANAGER,
            UserRole.CASHIER,
            UserRole.INVENTORY_MANAGER,
            UserRole.ACCOUNTANT,
        )
    ),
):
    """Generates an immutable pricing snapshot for storing in sales orders/invoices."""
    try:
        company_id, user_id = _extract_user_info(current_user)
        effective_cid = _validate_tenant_scope(company_id, req.company_id)
        return await PricingEngine.generate_pricing_snapshot(session=db, req=req, company_id=effective_cid)
    except HTTPException:
        raise
    except ValueError as ve:
        err_msg = str(ve)
        if "SMRITI-PRICE-TENANT-REQUIRED" in err_msg or "SMRITI-PRICE-TENANT-MISMATCH" in err_msg:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=err_msg)
        raise HTTPException(status_code=400, detail=err_msg)
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# SALES FACTOR MASTER ENDPOINTS (Add-ons, Deductions, Price Factors, Round-Off)
# ============================================================================

@router.get("/sales-factors", response_model=List[SalesFactorDTO], summary="List Sales Factors")
async def list_sales_factors(
    is_active: Optional[bool] = Query(True),
    price_group_code: Optional[str] = Query(None),
    factor_type: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(get_current_user),
):
    """Lists catalogued sales factors with optional price group and factor type filters."""
    return await PricingRouterService.list_sales_factors(db, is_active, price_group_code, factor_type)


@router.post("/sales-factors", response_model=SalesFactorDTO, status_code=status.HTTP_201_CREATED, summary="Upsert Sales Factor")
async def upsert_sales_factor(
    req: SalesFactorUpsertRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """Creates or updates a sales factor in PostgreSQL."""
    try:
        company_id, user_id = _extract_user_info(current_user)
        return await PricingRouterService.upsert_sales_factor(db, company_id, user_id, req)
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/sales-factors/{factor_id}", status_code=status.HTTP_200_OK, summary="Delete Sales Factor")
async def delete_sales_factor(
    factor_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """Deactivates a sales factor in PostgreSQL."""
    try:
        return await PricingRouterService.delete_sales_factor(db, factor_id)
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


# ============================================================================
# TEMPORAL PRICE REVISION ENDPOINTS (MRP, SELLING PRICE & COST PRICE)
# ============================================================================


@router.post("/revisions", response_model=PriceRevisionResponse, status_code=status.HTTP_201_CREATED, summary="Create Price Revision")
async def create_price_revision(
    req: PriceRevisionCreateRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """
    Creates a temporal price revision (MRP, Selling Price, Cost Price).
    Validates business constraints (Selling Price <= MRP), evaluates approval policy,
    and atomically activates immediately or schedules for future activation.
    """
    try:
        company_id, user_id, user_role = _extract_user_and_role(current_user)
        rev = await PriceRevisionService.create_revision(
            session=db,
            company_id=company_id,
            user_id=user_id,
            user_role=user_role,
            req=req,
            commit=True,
        )
        return _to_revision_response(rev)
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/revisions", response_model=List[PriceRevisionResponse], summary="List Price Revisions")
async def list_price_revisions(
    variant_id: Optional[str] = Query(None),
    item_id: Optional[str] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    price_book_id: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(get_current_user),
):
    """Lists temporal price revisions with optional variant, item, and status filters."""
    company_id, _, _ = _extract_user_and_role(current_user)
    return await PricingRouterService.list_price_revisions(
        db, company_id, variant_id, item_id, status_filter, price_book_id, limit, offset
    )


@router.post("/revisions/filter-items", response_model=BulkItemFilterResponse, summary="Filter Catalog Items for Bulk Price Revision")
async def filter_bulk_items_endpoint(
    req: BulkItemFilterRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(
        require_role(
            UserRole.SYSADMIN,
            UserRole.MANAGER,
            UserRole.CASHIER,
            UserRole.INVENTORY_MANAGER,
            UserRole.ACCOUNTANT,
        )
    ),
):
    """
    Tenant-scoped query for candidate items and variants in Bulk Price Revision Studio.
    Supports filtering by Style Code, Article No, Brand, Category, Supplier, Color, Size, Status.
    """
    try:
        company_id, _, _ = _extract_user_and_role(current_user)
        return await PriceRevisionService.filter_bulk_items(session=db, company_id=company_id, req=req)
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/revisions/filter-items", response_model=BulkItemFilterResponse, summary="Filter Catalog Items for Bulk Price Revision (Query)")
async def filter_bulk_items_get_endpoint(
    style_code: Optional[str] = Query(None),
    article_no: Optional[str] = Query(None),
    brand: Optional[str] = Query(None),
    category: Optional[str] = Query(None),
    color: Optional[str] = Query(None),
    size: Optional[str] = Query(None),
    supplier_code: Optional[str] = Query(None),
    status: Optional[str] = Query("ACTIVE"),
    query: Optional[str] = Query(None),
    search: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(get_current_user),
):
    """
    GET endpoint for candidate items and variants filtering in Bulk Price Revision Studio.
    """
    try:
        company_id, _, _ = _extract_user_and_role(current_user)
        resolved_q = query or search
        req = BulkItemFilterRequest(
            style_code=style_code,
            article_no=article_no,
            brand=brand,
            category=category,
            color=color,
            size=size,
            supplier_code=supplier_code,
            status=status,
            query=resolved_q,
            limit=limit,
            offset=offset,
        )
        return await PriceRevisionService.filter_bulk_items(session=db, company_id=company_id, req=req)
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/revisions/{revision_id}", response_model=PriceRevisionResponse, summary="Get Price Revision Detail")
async def get_price_revision_detail(
    revision_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(get_current_user),
):
    """Retrieves full audit metadata for a specific price revision."""
    company_id, _, _ = _extract_user_and_role(current_user)
    return await PricingRouterService.get_price_revision_detail(db, company_id, revision_id)


@router.post("/revisions/{revision_id}/approve", response_model=PriceRevisionResponse, summary="Approve Price Revision")
async def approve_price_revision(
    revision_id: str,
    decision: Optional[PriceRevisionApprovalDecision] = None,
    db: AsyncSession = Depends(get_company_db),
    control_db: AsyncSession = Depends(get_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """
    Approves a pending price revision. Checks role authorization or signed supervisor override token.
    Activates revision if effective date has arrived; otherwise schedules it.
    """
    try:
        company_id, user_id, user_role = _extract_user_and_role(current_user)
        supervisor_pin = decision.supervisor_pin if decision else None
        rev = await PriceRevisionService.approve_revision(
            session=db,
            company_id=company_id,
            revision_id=revision_id,
            approver_id=user_id,
            approver_role=user_role,
            supervisor_pin=supervisor_pin,
            control_db=control_db,
            commit=True,
        )
        return _to_revision_response(rev)
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/revisions/{revision_id}/reject", response_model=PriceRevisionResponse, summary="Reject Price Revision")
async def reject_price_revision(
    revision_id: str,
    decision: PriceRevisionApprovalDecision,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """Rejects a pending price revision with required business explanation."""
    try:
        company_id, user_id, user_role = _extract_user_and_role(current_user)
        if not decision.rejection_reason:
            raise HTTPException(status_code=400, detail="Rejection reason is required.")
        rev = await PriceRevisionService.reject_revision(
            session=db,
            company_id=company_id,
            revision_id=revision_id,
            rejecter_id=user_id,
            rejecter_role=user_role,
            rejection_reason=decision.rejection_reason,
            commit=True,
        )
        return _to_revision_response(rev)
    except HTTPException:
        raise
    except ValueError as ve:
        raise HTTPException(status_code=400, detail=str(ve))
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/revisions/bulk", response_model=PriceRevisionBulkResponse, summary="Bulk Create Price Revisions")
async def bulk_create_price_revisions(
    req: PriceRevisionBulkRequest,
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """Performs atomic bulk price revisions with row-level error reporting and batch tracking."""
    try:
        company_id, user_id, user_role = _extract_user_and_role(current_user)
        res = await PriceRevisionService.bulk_create_revisions(
            session=db,
            company_id=company_id,
            user_id=user_id,
            user_role=user_role,
            req=req,
        )
        return res
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/revisions/activate-scheduled", summary="Activate Scheduled Price Revisions")
async def activate_scheduled_price_revisions(
    db: AsyncSession = Depends(get_company_db),
    current_user: Any = Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.INVENTORY_MANAGER)),
):
    """Triggers activation of scheduled revisions whose effective date/time has been reached."""
    try:
        company_id, _, _ = _extract_user_and_role(current_user)
        count = await PriceRevisionService.activate_scheduled_revisions(session=db, company_id=company_id)
        return {"status": "SUCCESS", "activated_count": count}
    except HTTPException:
        raise
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))
