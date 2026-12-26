"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: API Router — Strict Till Accountability Controls (Track 1B)
"""

from typing import Any, Dict, List

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import TenantContext, get_company_db, get_tenant_context, require_role
from ...models.auth import User, UserRole
from ...schemas.pos import (
    CashLiftRequest,
    CashLiftResponse,
    CashLimitStatusResponse,
    OpenDrawerRequest,
    OpenDrawerResponse,
    TillEventListItem,
    TillEventReceiptResponse,
)
from ...services.pos_till_svc import POSTillAccountabilityService
from ...services.thermal_receipt_dsl import (
    ThermalReceiptPayload,
    build_thermal_preview_response,
)

router = APIRouter()

TILL_ALLOWED_ROLES = (UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN)


@router.post(
    "/open-drawer",
    response_model=OpenDrawerResponse,
    status_code=201,
    summary="Audited No-Sale Cash Drawer Kick",
)
async def open_cash_drawer(
    req: OpenDrawerRequest,
    current_user: User = Depends(require_role(*TILL_ALLOWED_ROLES)),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Logs an immutable drawer-open audit event and returns the ESC/POS drawer kick pulse."""
    return await POSTillAccountabilityService(db, tenant).open_drawer(
        req, user_id=current_user.id
    )


@router.post(
    "/shifts/{shift_id}/cash-lift",
    response_model=CashLiftResponse,
    status_code=201,
    summary="Safe Cash Lift or Inter-Till Cash Transfer",
)
async def record_cash_lift(
    shift_id: str,
    req: CashLiftRequest,
    current_user: User = Depends(require_role(*TILL_ALLOWED_ROLES)),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Lifts cash to Center Cash/Safe or transfers directly to another open till with denomination validation."""
    return await POSTillAccountabilityService(db, tenant).record_cash_lift(
        shift_id, req, user_id=current_user.id
    )


@router.get(
    "/shifts/{shift_id}/cash-limit-status",
    response_model=CashLimitStatusResponse,
    summary="Get Till Cash Limit & Alert Status",
)
async def get_cash_limit_status(
    shift_id: str,
    current_user: User = Depends(require_role(*TILL_ALLOWED_ROLES)),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Returns current drawer cash, ceiling, utilization percentage, and alert status (OK/WARNING/EXCEEDED)."""
    _ = current_user
    return await POSTillAccountabilityService(db, tenant).get_cash_limit_status(shift_id)


@router.get(
    "/registers/open",
    response_model=List[Dict[str, Any]],
    summary="List Registers and Active Open Shifts for Cash Lift / Transfer",
)
async def list_open_registers(
    current_user: User = Depends(require_role(*TILL_ALLOWED_ROLES)),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Lists active registers, center-cash flags, and currently open shifts."""
    _ = current_user
    return await POSTillAccountabilityService(db, tenant).list_open_registers()


@router.get(
    "/till-events",
    response_model=List[TillEventListItem],
    summary="List Recent Till Events for Reprint",
)
async def list_till_events(
    limit: int = Query(40, ge=1, le=200),
    current_user: User = Depends(require_role(*TILL_ALLOWED_ROLES)),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Lists recent Opening Float, Cash Lift, Inter-Till Transfer, Expense, and Reconciliation events."""
    _ = current_user
    return await POSTillAccountabilityService(db, tenant).list_till_events(limit=limit)


@router.get(
    "/till-events/{tx_id}/receipt",
    response_model=TillEventReceiptResponse,
    summary="Get Till Event Reprint Receipt Payload",
)
async def get_till_event_receipt(
    tx_id: str,
    current_user: User = Depends(require_role(*TILL_ALLOWED_ROLES)),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
):
    """Returns structured print payload & 40-col thermal slip lines for a till event."""
    _ = current_user
    return await POSTillAccountabilityService(db, tenant).get_till_event_receipt(tx_id)


@router.post(
    "/thermal-preview",
    summary="Render Fast 40/80-Col ESC/POS Thermal Receipt DSL",
)
async def render_fast_thermal_preview(
    payload: ThermalReceiptPayload,
    current_user: User = Depends(require_role(*TILL_ALLOWED_ROLES)),
):
    """
    Renders raw monospaced 40-col or 80-col Thermal Receipt DSL + base64 ESC/POS
    bytes in sub-millisecond time without PDF rendering overhead.
    """
    _ = current_user
    return build_thermal_preview_response(payload)
