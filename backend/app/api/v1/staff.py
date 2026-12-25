"""
Project      : SMRITI Retail OS
Repository   : SMRITIRetailNX
Organization : AITDL NETWORKS

Founders

* Pushpa Devi Jawahar Mallah -- Founder & Chairperson
* Jawahar Ramkripal Mallah   -- Founder, CEO & Chief Software Architect
* Websites: aitdl.com | erpnbook.com | smritibooks.com

* Version    : 6.70.54
* Created    : 2026-08-24
* Modified   : 2026-10-14
* Copyright  : (c) AITDL.com and SMRITIBooks.com. All Rights Reserved.
* License    : Proprietary Commercial Software

Sprint 10 -- Staff Management parity.
Shoper9 MnuNo 612 (SR442900/SR443900).
Personnel Catalogue backed by commission_participants table.
Incentive Definition backed by commission_rules + commission_programs.
"""

import json
import os
import uuid
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from fastapi.responses import FileResponse, Response
from pydantic import BaseModel
from sqlalchemy import or_, and_, func, case
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from ...core.logging import logger
from ...api.deps import get_db, get_company_db, get_tenant_context, get_current_user, TenantContext
from ...db.session import async_session
from ...models.commission import CommissionParticipant, CommissionProgram, CommissionRule, CommissionLedger
from ...models.auth import User, UserRole
from ...models.hr import AttendanceRecord, LeaveBalance, LeaveRequest, WageStatement
from ...models.crm import CustomerDeliveryLocation, Customer
from ...models.psv import PSVParty
from ...models.tenant import Branch, Company
from ...models.staff_placement import StaffPlacementAssignment
from ...models.staff_profile import StaffProfile
from ...models.staff_profile_history import StaffProfileHistory
from ...schemas.user import StaffUserUpdate
from ...services.user import UserService, to_staff_response
from ...services.spif import SpifService
from ...services.system_parameter import SystemParameterService
from ...services.wage_calculation_service import WageCalculationService

router = APIRouter(prefix="/staff")

# ---------------------------------------------------------------------------
# Pydantic schemas
# ---------------------------------------------------------------------------

class WageCalculationRequest(BaseModel):
    period: str  # YYYY-MM
    user_id: Optional[str] = None


class WageFinalizeRequest(BaseModel):
    period: str  # YYYY-MM
    user_id: str
    notes: Optional[str] = None


class StaffPhotoPayload(BaseModel):
    photo_data: str

class PersonnelOut(BaseModel):
    id: str
    code: Optional[str] = None
    person_name: str
    user_id: Optional[str] = None
    mobile: Optional[str] = None
    roles: List[str] = []
    participant_role: str = "SALESPERSON"
    allow_in_billing: bool = True
    status: str = "Active"
    is_active: bool = True
    deactivation_reason: Optional[str] = None
    deactivated_at: Optional[str] = None
    created_at: str = ""

    class Config:
        from_attributes = True


class PersonnelCreate(BaseModel):
    person_name: str
    code: Optional[str] = None
    mobile: Optional[str] = None
    roles: List[str] = ["SALESPERSON"]
    allow_in_billing: bool = True
    user_id: Optional[str] = None


class PersonnelUpdate(BaseModel):
    person_name: Optional[str] = None
    code: Optional[str] = None
    mobile: Optional[str] = None
    roles: Optional[List[str]] = None
    allow_in_billing: Optional[bool] = None
    is_active: Optional[bool] = None
    deactivation_reason: Optional[str] = None

class IncentiveOut(BaseModel):
    id: str
    program_id: str
    program_name: str
    participant_role: str
    calculation_type: str
    rate_percent: float
    fixed_amount: float
    min_order_amount: float
    is_active: bool

    class Config:
        from_attributes = True

class IncentiveCreate(BaseModel):
    program_id: str
    participant_role: str = "SALESPERSON"
    calculation_type: str = "PERCENTAGE"  # PERCENTAGE | FIXED_AMOUNT | SLAB_BASED
    rate_percent: float = 0.0
    fixed_amount: float = 0.0
    min_order_amount: float = 0.0
    max_commission_amount: Optional[float] = None


class AttendanceCreate(BaseModel):
    user_id: str
    attendance_date: date
    status: str = "PRESENT"
    check_in_at: Optional[datetime] = None
    check_out_at: Optional[datetime] = None
    branch_source_id: Optional[str] = None
    register_source: Optional[str] = None
    device_source: Optional[str] = None
    correction_reason: Optional[str] = None


class AttendanceRecordOut(BaseModel):
    """R-05: Typed serialization contract for GET /attendance.
    Prevents raw ORM objects reaching the client and enforces ISO datetime formatting.
    """
    id: str
    user_id: str
    attendance_date: date
    status: str
    check_in_at: Optional[datetime] = None
    check_out_at: Optional[datetime] = None
    branch_source_id: Optional[str] = None
    register_source: Optional[str] = None
    device_source: Optional[str] = None
    correction_status: Optional[str] = None
    correction_reason: Optional[str] = None
    approved_by: Optional[str] = None
    approved_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class AttendancePunchPayload(BaseModel):
    user_id: Optional[str] = None
    punch_type: Optional[str] = "AUTO"  # AUTO | IN | OUT
    device_source: Optional[str] = "WEB_PORTAL"
    register_source: Optional[str] = None
    notes: Optional[str] = None


class BiometricPunchItem(BaseModel):
    employee_code: Optional[str] = None
    user_id: Optional[str] = None
    timestamp: datetime
    punch_state: Optional[str] = "AUTO"  # AUTO | CHECK_IN | CHECK_OUT | 0 | 1
    verify_type: Optional[str] = "BIOMETRIC"  # FINGERPRINT | FACE | CARD | PASSWORD


class BiometricDevicePushPayload(BaseModel):
    device_id: str
    device_key: Optional[str] = None
    branch_id: Optional[str] = None
    punches: List[BiometricPunchItem] = []


class LeaveRequestCreate(BaseModel):
    user_id: str
    leave_type: str
    start_date: date
    end_date: date
    reason: Optional[str] = None


class LeaveDecision(BaseModel):
    status: str
    decision_reason: Optional[str] = None


class CommissionSettleRequest(BaseModel):
    user_id: Optional[str] = None
    participant_id: Optional[str] = None
    amount: Optional[float] = None
    payment_mode: str = "CASH"
    notes: Optional[str] = None



class StaffPlacementCreate(BaseModel):
    placement_type: str
    participant_id: Optional[str] = None
    internal_branch_id: Optional[str] = None
    internal_store_id: Optional[str] = None
    host_customer_id: Optional[str] = None
    host_delivery_location_id: Optional[str] = None
    role_at_location: Optional[str] = None
    stock_model: str = "OUTRIGHT_SALE"
    commission_program_id: Optional[str] = None
    effective_from: date
    effective_to: Optional[date] = None


class StaffPlacementDecision(BaseModel):
    status: str
    approval_reason: Optional[str] = None


class StaffPlacementReassign(StaffPlacementCreate):
    current_placement_id: str


def _placement_payload(row: StaffPlacementAssignment) -> dict:
    return {
        "id": row.id,
        "staff_user_id": row.staff_user_id,
        "participant_id": getattr(row, "participant_id", None),
        "company_id": row.company_id,
        "branch_id": row.branch_id,
        "placement_type": row.placement_type,
        "internal_branch_id": row.internal_branch_id,
        "internal_store_id": row.internal_store_id,
        "host_customer_id": row.host_customer_id,
        "host_delivery_location_id": row.host_delivery_location_id,
        "host_store_code": row.host_store_code_snapshot,
        "host_store_name": row.host_store_name_snapshot,
        "host_address_line1": row.host_address_line1_snapshot,
        "host_address_line2": row.host_address_line2_snapshot,
        "host_city": row.host_city_snapshot,
        "host_state": row.host_state_snapshot,
        "host_pincode": row.host_pincode_snapshot,
        "role_at_location": row.role_at_location,
        "stock_model": row.stock_model,
        "commission_program_id": row.commission_program_id,
        "effective_from": row.effective_from,
        "effective_to": row.effective_to,
        "status": row.status,
        "approval_reason": row.approval_reason,
        "approved_by": row.approved_by,
        "approved_at": row.approved_at,
    }


@router.get("/placement-options")
async def list_staff_placement_options(
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Return company-owned branches and stores for internal staff assignments."""
    branches = (await db.execute(select(Branch).where(
        Branch.company_id == tenant.company_id,
        Branch.is_deleted == False,
        Branch.is_active == True,
    ).order_by(Branch.code.asc()))).scalars().all()
    # Phase C (v1454): Store entity retired; canonical replacements are Branch and Warehouse
    return {
        "branches": [{"id": branch.id, "code": branch.code, "name": branch.name} for branch in branches],
        "stores": [],
    }


def _require_manager(current_user: User) -> None:
    if current_user.role not in (UserRole.MANAGER, UserRole.SYSADMIN):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Manager approval is required for this HR action.")


def _require_bulk_attendance_permission(current_user: User) -> None:
    allowed_roles = (
        UserRole.SYSADMIN,
        UserRole.ADMIN,
        UserRole.MANAGER,
        UserRole.STORE_MANAGER,
        UserRole.BRANCH_ADMIN,
        UserRole.HR_EXECUTIVE,
    )
    if current_user.role not in allowed_roles:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Manager or HR authorization is required for bulk attendance actions.",
        )


async def _resolve_company_local_user(control_user: User, db: AsyncSession, tenant: TenantContext) -> User:
    """Reconcile a control-plane staff identity into the company database."""
    local_user = (await db.execute(select(User).where(
        or_(
            User.id == control_user.id,
            User.username == control_user.username,
        )
    ))).scalars().first()
    if local_user:
        updated = False
        if local_user.is_deleted:
            local_user.is_deleted = False
            updated = True
        if local_user.company_id != tenant.company_id:
            local_user.company_id = tenant.company_id
            updated = True
        if not local_user.branch_id:
            local_user.branch_id = tenant.branch_id
            updated = True
        if updated:
            try:
                await db.flush()
            except Exception:
                await db.rollback()
        return local_user

    branch_id = control_user.branch_id or tenant.branch_id
    branch = (await db.execute(select(Branch).where(
        Branch.id == branch_id,
        Branch.company_id == tenant.company_id,
        Branch.is_deleted == False,
        Branch.is_active == True,
    ))).scalar_one_or_none()
    if not branch:
        branch_id = tenant.branch_id

    local_user = User(
        id=control_user.id,
        username=control_user.username,
        email=control_user.email,
        mobile=control_user.mobile,
        hashed_password=control_user.hashed_password,
        role=control_user.role,
        role_id=control_user.role_id,
        is_active=control_user.is_active,
        is_deleted=False,
        company_id=tenant.company_id,
        branch_id=branch_id,
        status=control_user.status or "Active",
        full_name=control_user.full_name,
        display_name=control_user.display_name,
        employee_id=control_user.employee_id,
        employee_code=control_user.employee_code,
        department=control_user.department,
        designation=control_user.designation,
        branch=control_user.branch,
        date_of_joining=control_user.date_of_joining,
        employment_type=control_user.employment_type,
    )
    db.add(local_user)
    try:
        await db.flush()
        return local_user
    except IntegrityError:
        await db.rollback()
        recheck = (await db.execute(select(User).where(
            or_(
                User.id == control_user.id,
                User.username == control_user.username,
            )
        ))).scalars().first()
        if recheck:
            return recheck
        raise


async def _tenant_user(
    db: AsyncSession,
    user_id: str,
    tenant: TenantContext,
    control_db: Optional[AsyncSession] = None,
) -> User:
    """
    Authoritative staff identity resolver across company database and control plane.
    Guarantees that control-plane identities (e.g. central directory users) are reconciled
    and mapped into the active company DB without phantom 404s.
    """
    # 1. Direct search in company database by primary key ID or username
    user = (await db.execute(select(User).where(
        or_(
            User.id == user_id,
            User.username == user_id,
        ),
        or_(
            User.company_id == tenant.company_id,
            User.company_id.is_(None),
        ),
        User.is_deleted == False,
    ))).scalars().first()
    if user:
        if user.company_id != tenant.company_id:
            user.company_id = tenant.company_id
            try:
                await db.flush()
            except Exception:
                pass
        return user

    # 2. Check control plane (smritisys.users) where auth/directory identities reside
    control_user = None
    if control_db is not None:
        control_user = (await control_db.execute(select(User).where(
            or_(User.id == user_id, User.username == user_id),
            or_(User.company_id == tenant.company_id, User.company_id.is_(None)),
            User.is_deleted == False,
        ))).scalars().first()
    else:
        async with async_session() as sys_db:
            control_user = (await sys_db.execute(select(User).where(
                or_(User.id == user_id, User.username == user_id),
                or_(User.company_id == tenant.company_id, User.company_id.is_(None)),
                User.is_deleted == False,
            ))).scalars().first()

    if control_user:
        return await _resolve_company_local_user(control_user, db, tenant)

    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff member was not found in the active tenant.")


def _merge_staff_profile(user: User, profile: Optional[StaffProfile]) -> dict:
    payload = to_staff_response(user).dict()
    profile_was_new = False
    if not profile:
        return payload
    profile_fields = {
        "employee_id": "employeeId",
        "employee_code": "employeeCode",
        "display_name": "displayName",
        "full_name": "fullName",
        "gender": "gender",
        "date_of_birth": "dateOfBirth",
        "alternate_mobile": "alternateMobile",
        "emergency_contact": "emergencyContact",
        "address": "address",
        "city": "city",
        "state": "state",
        "country": "country",
        "pin_code": "pinCode",
        "department": "department",
        "designation": "designation",
        "branch": "branch",
        "department_id": "departmentId",
        "designation_id": "designationId",
        "date_of_joining": "dateOfJoining",
        "reporting_manager": "reportingManager",
        "employment_type": "employmentType",
        "allowed_branches": "allowedBranches",
        "photo": "photo",
        "salary_json": "salary",
        "payment_json": "payment",
        "performance_json": "performance",
        "preferences_json": "preferences",
        "notification_settings_json": "notificationSettings",
        "status": "status",
        "allow_in_billing": "allowInBilling",
    }
    json_fields = {
        "salary_json": "salary",
        "payment_json": "payment",
        "performance_json": "performance",
        "preferences_json": "preferences",
        "notification_settings_json": "notificationSettings",
        "allowed_branches": "allowedBranches",
    }
    for source, target in profile_fields.items():
        value = getattr(profile, source)
        if value is not None:
            if source in json_fields and isinstance(value, str):
                try:
                    payload[target] = json.loads(value)
                except Exception:
                    payload[target] = value
            else:
                payload[target] = value
    return payload


def _profile_state(profile: StaffProfile) -> dict:
    return {
        column.name: getattr(profile, column.name)
        for column in StaffProfile.__table__.columns
        if column.name not in {"id", "uuid", "created_at", "modified_at"}
    }


def _location_snapshot(location: Optional[CustomerDeliveryLocation]) -> dict:
    if not location:
        return {}
    return {
        "host_store_code_snapshot": location.store_code,
        "host_store_name_snapshot": location.location_name,
        "host_address_line1_snapshot": location.address_line1,
        "host_address_line2_snapshot": location.address_line2,
        "host_city_snapshot": location.city,
        "host_state_snapshot": location.state,
        "host_pincode_snapshot": location.pincode,
    }


async def _staff_directory_record(
    user_id: str,
    tenant: TenantContext,
    control_db: AsyncSession,
    company_db: AsyncSession,
) -> dict:
    user = (await control_db.execute(select(User).where(
        User.id == user_id,
        or_(User.company_id == tenant.company_id, User.company_id.is_(None)),
        User.is_deleted == False,
    ))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff identity was not found in the active company.")
    profile = (await company_db.execute(select(StaffProfile).where(
        StaffProfile.company_id == tenant.company_id,
        StaffProfile.is_deleted == False,
        StaffProfile.user_id == user_id,
    ))).scalar_one_or_none()
    if not profile:
        local_user = (await company_db.execute(select(User).where(User.username == user.username))).scalar_one_or_none()
        if local_user:
            profile = (await company_db.execute(select(StaffProfile).where(
                StaffProfile.company_id == tenant.company_id,
                StaffProfile.user_id == local_user.id,
                StaffProfile.is_deleted == False,
            ))).scalar_one_or_none()
    return _merge_staff_profile(user, profile)


NON_BILLING_ROLES = {"AUDITOR", "ACCOUNTANT", "VIEWER", "REPORT_USER"}


@router.get("", response_model=None)
@router.get("/", response_model=None)
async def list_staff_f2_lookup(
    q: Optional[str] = Query(default=None),
    for_billing: bool = Query(default=False),
    limit: int = Query(default=200, ge=1, le=500),
    offset: int = Query(default=0, ge=0),
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    company_db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    F2 Universal Lookup endpoint for sales staff and personnel.
    Returns staff items matching LOOKUP_REGISTRY contract (code, name, role, counter).
    When for_billing=true, returns active, non-expired billing-eligible staff and
    login-less floor salespeople (from commission_participants) with allow_in_billing=true.
    """
    cid = tenant.company_id or "COMP-001"
    search_term = q.strip().lower() if q and q.strip() else None
    now_utc = datetime.now(timezone.utc)

    stmt = select(User).where(
        or_(User.company_id == cid, User.company_id.is_(None)),
        User.is_deleted == False,
    )
    if q and q.strip():
        term = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                User.username.ilike(term),
                User.full_name.ilike(term),
                User.display_name.ilike(term),
                User.employee_code.ilike(term),
            )
        )
    users = (await control_db.execute(stmt.order_by(User.username.asc()))).scalars().all()

    profiles = (await company_db.execute(select(StaffProfile).where(
        StaffProfile.company_id == cid,
        StaffProfile.is_deleted == False,
    ))).scalars().all()
    profiles_by_user = {profile.user_id: profile for profile in profiles}

    participants = (await company_db.execute(select(CommissionParticipant).where(
        CommissionParticipant.company_id == cid,
        CommissionParticipant.is_deleted.is_(False),
    ).order_by(CommissionParticipant.person_name.asc()))).scalars().all()
    participants_by_user = {p.user_id: p for p in participants if p.user_id}

    items = []
    seen_ids = set()
    for u in users:
        prof = profiles_by_user.get(u.id)
        linked_part = participants_by_user.get(u.id)
        role_str = str(getattr(u, "role", None) or "Salesperson").replace("UserRole.", "").upper()
        expires_at = getattr(u, "account_expires_at", None)
        if expires_at is not None and expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        locked_until = getattr(u, "locked_until", None)
        if locked_until is not None and locked_until.tzinfo is None:
            locked_until = locked_until.replace(tzinfo=timezone.utc)
        is_expired = bool(expires_at and now_utc >= expires_at)
        is_locked_now = bool(locked_until and now_utc < locked_until)
        is_active = bool(getattr(u, "is_active", True)) and not is_expired and not is_locked_now
        allow_in_billing = bool(getattr(prof, "allow_in_billing", True)) if prof is not None else True
        if linked_part is not None and getattr(linked_part, "allow_in_billing", True) is False:
            allow_in_billing = False

        if for_billing:
            if not is_active or not allow_in_billing:
                continue
            if role_str in NON_BILLING_ROLES:
                continue

        code = getattr(u, "employee_code", None) or (linked_part.code if linked_part and linked_part.code else None) or u.username
        name = getattr(u, "full_name", None) or getattr(u, "display_name", None) or u.username
        counter = getattr(prof, "counter", None) or "Main Counter"
        seen_ids.add(u.id)
        items.append({
            "id": u.id,
            "code": code,
            "name": name,
            "role": role_str,
            "counter": counter,
            "mobile": getattr(u, "mobile", ""),
            "email": getattr(u, "email", ""),
            "status": "Active" if is_active else ("Expired" if is_expired else ("Locked" if is_locked_now else "Inactive")),
            "allowInBilling": allow_in_billing,
            "isSystemUser": True,
        })

    # Include floor salespeople & external personnel stored in commission_participants without a User login
    for p in participants:
        if p.user_id and p.user_id in seen_ids:
            continue
        p_active = bool(getattr(p, "is_active", True)) and str(getattr(p, "status", "Active") or "Active").upper() == "ACTIVE"
        p_allow = bool(getattr(p, "allow_in_billing", True))
        if for_billing and (not p_active or not p_allow):
            continue
        p_code = (p.code or "").strip() or p.id[-6:].upper()
        p_name = p.person_name
        p_mobile = p.mobile or ""
        if search_term:
            haystack = f"{p_code} {p_name} {p_mobile}".lower()
            if search_term not in haystack:
                continue
        roles_list = p.roles if isinstance(p.roles, list) else []
        primary_role = str(roles_list[0]) if roles_list else "SALESPERSON"
        items.append({
            "id": p.user_id or p.id,
            "participantId": p.id,
            "code": p_code,
            "name": p_name,
            "role": primary_role,
            "counter": "Sales Floor",
            "mobile": p_mobile,
            "email": "",
            "status": "Active" if p_active else "Inactive",
            "allowInBilling": p_allow,
            "isSystemUser": False,
        })

    paged = items[offset:offset + limit]
    return {
        "items": paged,
        "total": len(items),
        "limit": limit,
        "offset": offset,
    }


@router.get("/directory")
async def list_staff_directory(
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    company_db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Compose Staff 360 identity from smritisys and employment from the company DB."""
    users = (await control_db.execute(select(User).where(
        or_(User.company_id == tenant.company_id, User.company_id.is_(None)),
        User.is_deleted == False,
    ).order_by(User.username.asc()))).scalars().all()
    profiles = (await company_db.execute(select(StaffProfile).where(
        StaffProfile.company_id == tenant.company_id,
        StaffProfile.is_deleted == False,
    ))).scalars().all()
    local_users = (await company_db.execute(select(User).where(
        User.id.in_([profile.user_id for profile in profiles]),
    ))).scalars().all() if profiles else []
    profiles_by_user = {profile.user_id: profile for profile in profiles}
    profiles_by_username = {
        local_user.username: profiles_by_user[local_user.id]
        for local_user in local_users
        if local_user.id in profiles_by_user
    }
    rows = [_merge_staff_profile(user, profiles_by_user.get(user.id) or profiles_by_username.get(user.username)) for user in users]
    return {"users": rows, "total": len(rows)}


@router.get("/directory/{user_id}")
async def get_staff_directory_record(
    user_id: str,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    company_db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Return one composed Staff 360 record across the two authoritative stores."""
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER) and current_user.id != user_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not have permission to view another user's profile.")
    return await _staff_directory_record(user_id, tenant, control_db, company_db)


@router.patch("/directory/{user_id}/profile")
async def update_staff_directory_profile(
    user_id: str,
    payload: StaffUserUpdate,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    company_db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Update company-owned employment data without writing HR fields to smritisys.users."""
    _require_manager(current_user)
    user = (await control_db.execute(select(User).where(
        User.id == user_id,
        or_(User.company_id == tenant.company_id, User.company_id.is_(None)),
        User.is_deleted == False,
    ))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Staff identity was not found in the active company.")

    # 1. Resolve target company_id safely against company_db
    target_company_id = tenant.company_id
    c_row = (await company_db.execute(
        select(Company.id).where(
            or_(Company.id == tenant.company_id, Company.company_code == tenant.company_id),
            Company.is_deleted == False,
        ).limit(1)
    )).scalar_one_or_none()
    if c_row:
        target_company_id = c_row

    # 2. Resolve target branch_id safely against company_db to guarantee foreign key integrity
    target_branch_id = None
    candidate_branches = [tenant.branch_id, payload.branch, "MAIN", "BR-MAIN-001"]
    for cand in candidate_branches:
        if cand and str(cand).strip():
            cand_str = str(cand).strip()
            b_row = (await company_db.execute(
                select(Branch.id).where(
                    Branch.company_id == target_company_id,
                    or_(Branch.id == cand_str, Branch.code == cand_str),
                    Branch.is_deleted == False,
                ).limit(1)
            )).scalar_one_or_none()
            if b_row:
                target_branch_id = b_row
                break

    if not target_branch_id:
        target_branch_id = (await company_db.execute(
            select(Branch.id).where(
                Branch.company_id == target_company_id,
                Branch.is_deleted == False,
            ).order_by(Branch.id.asc()).limit(1)
        )).scalar_one_or_none()

    # 3. Locate profile in company_db (without filtering is_deleted to avoid unique constraint collision)
    profile = (await company_db.execute(select(StaffProfile).where(
        StaffProfile.company_id == target_company_id,
        StaffProfile.user_id == user_id,
    ))).scalar_one_or_none()
    local_user = None
    profile_was_new = False
    if not profile:
        local_user = (await company_db.execute(select(User).where(
            User.username == user.username,
        ))).scalar_one_or_none()
        if local_user:
            profile = (await company_db.execute(select(StaffProfile).where(
                StaffProfile.company_id == target_company_id,
                StaffProfile.user_id == local_user.id,
            ))).scalar_one_or_none()

    if profile:
        # Reactivate if it was soft-deleted
        if getattr(profile, "is_deleted", False):
            profile.is_deleted = False
            profile.deleted_at = None
            profile.deleted_by = None
        # Ensure branch_id is valid on existing profile if currently null
        if not profile.branch_id and target_branch_id:
            profile.branch_id = target_branch_id
    else:
        profile_user_id = local_user.id if local_user else user_id
        profile = StaffProfile(
            company_id=target_company_id,
            branch_id=target_branch_id,
            user_id=profile_user_id,
            created_by=str(current_user.id)[:100],
        )
        company_db.add(profile)
        await company_db.flush()
        profile_was_new = True

    before_state = _profile_state(profile)

    STRING_LIMITS = {
        "employee_id": 20,
        "employee_code": 20,
        "display_name": 100,
        "full_name": 200,
        "gender": 10,
        "date_of_birth": 20,
        "alternate_mobile": 20,
        "emergency_contact": 100,
        "address": 500,
        "city": 100,
        "state": 100,
        "country": 50,
        "pin_code": 10,
        "department": 100,
        "designation": 100,
        "branch": 200,
        "department_id": 50,
        "designation_id": 50,
        "date_of_joining": 20,
        "reporting_manager": 200,
        "employment_type": 20,
        "status": 50,
    }

    field_map = {
        "fullName": "full_name", "employeeId": "employee_id", "employeeCode": "employee_code",
        "displayName": "display_name", "gender": "gender", "dateOfBirth": "date_of_birth",
        "alternateMobile": "alternate_mobile", "emergencyContact": "emergency_contact",
        "address": "address", "city": "city", "state": "state", "country": "country",
        "pinCode": "pin_code", "department": "department", "designation": "designation",
        "branch": "branch", "departmentId": "department_id", "designationId": "designation_id",
        "dateOfJoining": "date_of_joining", "reportingManager": "reporting_manager",
        "employmentType": "employment_type", "allowedBranches": "allowed_branches", "photo": "photo",
        "status": "status", "allowInBilling": "allow_in_billing",
    }
    values = payload.model_dump(exclude_unset=True)
    user_service = UserService(control_db, tenant)
    control_user_updated = False
    old_role = user.role
    old_status = user.status

    if "role" in values and values["role"] != user.role:
        if current_user.role != UserRole.SYSADMIN:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only a system administrator can change a staff access role.")
        if user.role == UserRole.SYSADMIN and values["role"] != UserRole.SYSADMIN:
            await user_service._assert_not_last_active_sysadmin(user.id, "demote")
        user.role = values["role"]
        control_user_updated = True

    if "fullName" in values and values["fullName"] != user.full_name:
        user.full_name = str(values["fullName"])[:200]
        control_user_updated = True

    if "accountExpiresAt" in values:
        user.account_expires_at = values["accountExpiresAt"]
        control_user_updated = True

    if "status" in values and values["status"] != user.status:
        if values["status"] == "Inactive":
            if current_user.id == user.id:
                raise HTTPException(status_code=400, detail="You cannot deactivate your own operator account.")
            if user.role == UserRole.SYSADMIN:
                await user_service._assert_not_last_active_sysadmin(user.id, "deactivate")
            await user_service._check_active_pos_shifts(user.id, user.company_id)
            user.is_active = False
            user.status = "Inactive"
        elif values["status"] == "Active":
            user.is_active = True
            user.is_deleted = False
            user.status = "Active"
        control_user_updated = True

    if control_user_updated:
        user.modified_at = datetime.now(timezone.utc)
        if old_status == "Inactive" and user.status == "Active":
            await user_service._record_audit("USER_REACTIVATED", user.id, actor=current_user, reason="Staff directory account reactivated")
        elif old_status == "Active" and user.status == "Inactive":
            await user_service._record_audit("USER_DEACTIVATED", user.id, actor=current_user, reason="Staff directory account deactivated")
        elif "role" in values and old_role != user.role:
            await user_service._record_audit("USER_ROLE_CHANGED", user.id, actor=current_user, old_val=str(old_role), new_val=str(user.role), reason="Staff directory role updated")
        else:
            await user_service._record_audit("USER_UPDATED", user.id, actor=current_user, reason="Staff directory identity fields updated")
        await control_db.commit()
        await control_db.refresh(user)

    for source, target in field_map.items():
        if source in values:
            value = values[source]
            if source == "allowedBranches":
                setattr(profile, target, json.dumps(value) if isinstance(value, list) else str(value))
            else:
                if value is not None and isinstance(value, str) and target in STRING_LIMITS:
                    value = value[:STRING_LIMITS[target]]
                setattr(profile, target, value)

    for source, target in {
        "salary": "salary_json", "payment": "payment_json", "performance": "performance_json",
        "preferences": "preferences_json", "notificationSettings": "notification_settings_json",
    }.items():
        if source in values:
            value = getattr(payload, source)
            setattr(profile, target, value.model_dump_json() if value is not None else None)

    profile.modified_at = datetime.now(timezone.utc)
    after_state = _profile_state(profile)
    history_branch_id = profile.branch_id or target_branch_id
    company_db.add(StaffProfileHistory(
        company_id=profile.company_id or target_company_id,
        branch_id=history_branch_id,
        created_by=str(current_user.id)[:100],
        staff_profile_id=profile.id,
        user_id=profile.user_id,
        change_type="CREATED" if profile_was_new else "UPDATED",
        before_state_json=json.dumps(before_state, default=str),
        after_state_json=json.dumps(after_state, default=str),
        changed_by=str(current_user.id)[:50],
        changed_at=datetime.now(timezone.utc),
    ))
    try:
        await company_db.commit()
        await company_db.refresh(profile)
    except SQLAlchemyError as err:
        await company_db.rollback()
        logger.error("[STAFF_PROFILE_PATCH_ERROR] Failed committing profile update for %s: %s", user_id, repr(err))
        raise

    return _merge_staff_profile(user, profile)


@router.post("/directory/{user_id}/photo")
async def upload_staff_photo(
    user_id: str,
    payload: StaffPhotoPayload,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    company_db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Upload, optimize to WebP via SPIF, and attach staff headshot photo."""
    _require_manager(current_user)
    user = (await control_db.execute(select(User).where(
        User.id == user_id,
        User.company_id == tenant.company_id,
        User.is_deleted == False,
    ))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Staff identity was not found in the active company.")

    profile = (await company_db.execute(select(StaffProfile).where(
        StaffProfile.company_id == tenant.company_id,
        StaffProfile.user_id == user_id,
        StaffProfile.is_deleted == False,
    ))).scalar_one_or_none()
    local_user = None
    if not profile:
        local_user = (await company_db.execute(select(User).where(
            User.username == user.username,
            User.is_deleted == False,
        ))).scalar_one_or_none()
        if local_user:
            profile = (await company_db.execute(select(StaffProfile).where(
                StaffProfile.company_id == tenant.company_id,
                StaffProfile.user_id == local_user.id,
                StaffProfile.is_deleted == False,
            ))).scalar_one_or_none()
    if not profile:
        profile_user_id = local_user.id if local_user else user_id
        profile = StaffProfile(
            company_id=tenant.company_id,
            branch_id=tenant.branch_id,
            user_id=profile_user_id,
            created_by=current_user.id,
        )
        company_db.add(profile)
        await company_db.flush()

    # Delete previous local photo if present
    if profile.photo and "/photos/" in profile.photo:
        old_filename = profile.photo.split("/photos/")[-1]
        SpifService.delete_image_file(old_filename)

    # Resolve configurable photo dimension & quality from SystemParameterService (FND-017, FND-P1-06)
    max_dim = SpifService.DEFAULT_MAX_DIMENSION
    quality = SpifService.DEFAULT_QUALITY
    try:
        dim_param = await SystemParameterService.resolve_parameter(
            company_db, "SMRITI.HR.PHOTO_MAX_DIM_PX", company_id=tenant.company_id
        )
        if dim_param and dim_param.effective_value:
            max_dim = int(dim_param.effective_value)

        q_param = await SystemParameterService.resolve_parameter(
            company_db, "SMRITI.HR.PHOTO_QUALITY_RATIO", company_id=tenant.company_id
        )
        if q_param and q_param.effective_value:
            quality = int(q_param.effective_value)
    except Exception:
        pass

    try:
        filename = SpifService.process_and_save_base64_image(
            payload.photo_data, max_dimension=max_dim, quality=quality
        )
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to process staff photo: {str(e)}")

    relative_url = f"/api/v1/staff/photos/{filename}"
    profile.photo = relative_url
    profile.modified_at = datetime.now(timezone.utc)
    user.photo = relative_url

    await company_db.commit()
    await control_db.commit()
    return {"success": True, "photoUrl": relative_url, "filename": filename}


@router.delete("/directory/{user_id}/photo")
async def delete_staff_photo(
    user_id: str,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    company_db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Delete staff photo."""
    _require_manager(current_user)
    profile = (await company_db.execute(select(StaffProfile).where(
        StaffProfile.company_id == tenant.company_id,
        StaffProfile.user_id == user_id,
        StaffProfile.is_deleted == False,
    ))).scalar_one_or_none()
    if profile and profile.photo:
        if "/photos/" in profile.photo:
            old_filename = profile.photo.split("/photos/")[-1]
            SpifService.delete_image_file(old_filename)
        profile.photo = None
        profile.modified_at = datetime.now(timezone.utc)
        await company_db.commit()

    user = (await control_db.execute(select(User).where(
        User.id == user_id,
        User.company_id == tenant.company_id,
        User.is_deleted == False,
    ))).scalar_one_or_none()
    if user:
        user.photo = None
        await control_db.commit()

    return {"success": True, "message": "Photo removed"}


DEFAULT_STAFF_AVATAR_SVG = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">'
    '<rect width="128" height="128" rx="64" fill="#1e293b"/>'
    '<circle cx="64" cy="50" r="22" fill="#64748b"/>'
    '<path d="M28 110c0-19.882 16.118-36 36-36s36 16.118 36 36z" fill="#64748b"/>'
    '</svg>'
)


@router.get("/photos/{filename}", include_in_schema=False)
async def get_staff_photo(filename: str):
    """Serve staff photo from the local static uploads folder, falling back to a clean default avatar."""
    clean_filename = os.path.basename(filename)
    filepath = SpifService.get_image_path(clean_filename)
    if not os.path.exists(filepath):
        return Response(content=DEFAULT_STAFF_AVATAR_SVG, media_type="image/svg+xml")
    return FileResponse(filepath, media_type="image/webp")


# ---------------------------------------------------------------------------
# STAFF-001: Personnel Catalogue  (Shoper9: SR442900.EXE MnuNo 612/6121)
# GET /api/v1/staff/personnel
# ---------------------------------------------------------------------------

def _serialize_personnel(p: CommissionParticipant) -> PersonnelOut:
    roles_list = [str(r) for r in (p.roles if isinstance(p.roles, list) else [])]
    primary_role = roles_list[0] if roles_list else "SALESPERSON"
    is_active = bool(getattr(p, "is_active", True)) and str(getattr(p, "status", "Active") or "Active").upper() == "ACTIVE"
    deactivated_at_val = getattr(p, "deactivated_at", None)
    return PersonnelOut(
        id=p.id,
        code=getattr(p, "code", None),
        person_name=p.person_name,
        user_id=getattr(p, "user_id", None),
        mobile=getattr(p, "mobile", None),
        roles=roles_list or ["SALESPERSON"],
        participant_role=primary_role,
        allow_in_billing=bool(getattr(p, "allow_in_billing", True)),
        status=getattr(p, "status", None) or ("Active" if is_active else "Inactive"),
        is_active=is_active,
        deactivation_reason=getattr(p, "deactivation_reason", None),
        deactivated_at=str(deactivated_at_val)[:10] if deactivated_at_val else None,
        created_at=str(p.created_at)[:10] if p.created_at else "",
    )


@router.get("/personnel", response_model=List[PersonnelOut])
async def list_personnel(
    role: Optional[str] = Query(default=None, description="Filter by role e.g. SALESPERSON, DRIVER"),
    active_only: bool = Query(default=True),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    STAFF-001 -- Personnel Catalogue (floor salespeople, drivers, agents, referrers).
    Backed by commission_participants table.
    """
    stmt = select(CommissionParticipant).where(
        CommissionParticipant.company_id == tenant.company_id,
        CommissionParticipant.is_deleted.is_(False),
    )
    if active_only:
        stmt = stmt.where(
            CommissionParticipant.is_active.is_(True),
            func.upper(func.coalesce(CommissionParticipant.status, "Active")) == "ACTIVE",
        )
    stmt = stmt.order_by(CommissionParticipant.person_name)
    participants = (await db.execute(stmt)).scalars().all()

    if role and role.strip():
        role_needle = role.strip().upper()
        participants = [
            p for p in participants
            if any(role_needle in str(r).upper() for r in (p.roles if isinstance(p.roles, list) else ["SALESPERSON"]))
        ]

    return [_serialize_personnel(p) for p in participants]


@router.post("/personnel", response_model=PersonnelOut, status_code=201)
async def create_personnel(
    req: PersonnelCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Register a login-less floor salesperson or commission participant."""
    _require_manager(current_user)
    clean_name = (req.person_name or "").strip()
    if not clean_name:
        raise HTTPException(status_code=400, detail="Please enter the salesperson's full name.")

    clean_code = req.code.strip().upper()[:16] if req.code and req.code.strip() else None
    if clean_code:
        existing_code = (await db.execute(select(CommissionParticipant.id).where(
            CommissionParticipant.company_id == tenant.company_id,
            CommissionParticipant.is_deleted.is_(False),
            func.upper(CommissionParticipant.code) == clean_code,
        ).limit(1))).scalar_one_or_none()
        if existing_code:
            raise HTTPException(status_code=409, detail=f"Salesperson code '{clean_code}' is already assigned. Choose a different short code.")

    roles_clean = [str(r).strip().upper() for r in (req.roles or ["SALESPERSON"]) if str(r).strip()] or ["SALESPERSON"]
    participant = CommissionParticipant(
        id=f"cp-{uuid.uuid4().hex[:12]}",
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        person_name=clean_name[:255],
        code=clean_code,
        user_id=req.user_id.strip() if req.user_id and req.user_id.strip() else None,
        mobile=req.mobile.strip()[:20] if req.mobile and req.mobile.strip() else None,
        roles=roles_clean,
        allow_in_billing=bool(req.allow_in_billing),
        status="Active",
        is_active=True,
        created_by=str(current_user.id)[:100],
        updated_by=str(current_user.id)[:100],
    )
    db.add(participant)
    await db.commit()
    await db.refresh(participant)
    return _serialize_personnel(participant)


@router.patch("/personnel/{participant_id}", response_model=PersonnelOut)
async def update_personnel(
    participant_id: str,
    req: PersonnelUpdate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Update a floor salesperson / commission participant (short code, mobile, allow_in_billing, status)."""
    _require_manager(current_user)
    participant = (await db.execute(select(CommissionParticipant).where(
        CommissionParticipant.id == participant_id,
        CommissionParticipant.company_id == tenant.company_id,
        CommissionParticipant.is_deleted.is_(False),
    ))).scalar_one_or_none()
    if not participant:
        raise HTTPException(status_code=404, detail="We couldn't find that salesperson record.")

    values = req.model_dump(exclude_unset=True)
    if "person_name" in values:
        clean_name = (values["person_name"] or "").strip()
        if not clean_name:
            raise HTTPException(status_code=400, detail="Please enter the salesperson's full name.")
        participant.person_name = clean_name[:255]
    if "code" in values:
        clean_code = values["code"].strip().upper()[:16] if values["code"] and values["code"].strip() else None
        if clean_code:
            conflict = (await db.execute(select(CommissionParticipant.id).where(
                CommissionParticipant.company_id == tenant.company_id,
                CommissionParticipant.is_deleted.is_(False),
                CommissionParticipant.id != participant.id,
                func.upper(CommissionParticipant.code) == clean_code,
            ).limit(1))).scalar_one_or_none()
            if conflict:
                raise HTTPException(status_code=409, detail=f"Salesperson code '{clean_code}' is already assigned to someone else.")
        participant.code = clean_code
    if "mobile" in values:
        participant.mobile = values["mobile"].strip()[:20] if values["mobile"] and values["mobile"].strip() else None
    if "roles" in values and values["roles"] is not None:
        participant.roles = [str(r).strip().upper() for r in values["roles"] if str(r).strip()] or ["SALESPERSON"]
    if "allow_in_billing" in values and values["allow_in_billing"] is not None:
        participant.allow_in_billing = bool(values["allow_in_billing"])
    if "is_active" in values and values["is_active"] is not None:
        active_flag = bool(values["is_active"])
        participant.is_active = active_flag
        participant.status = "Active" if active_flag else "Inactive"
        if active_flag:
            participant.deactivated_at = None
            participant.deactivation_reason = None
        else:
            participant.deactivated_at = datetime.now(timezone.utc)
            if "deactivation_reason" in values:
                reason_val = values["deactivation_reason"]
                participant.deactivation_reason = reason_val.strip()[:255] if reason_val and reason_val.strip() else None
    elif "deactivation_reason" in values and not participant.is_active:
        reason_val = values["deactivation_reason"]
        participant.deactivation_reason = reason_val.strip()[:255] if reason_val and reason_val.strip() else None

    participant.updated_by = str(current_user.id)[:100]
    participant.modified_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(participant)
    return _serialize_personnel(participant)


# ---------------------------------------------------------------------------
# STAFF-002: Incentive Definition  (Shoper9: SR443900.EXE MnuNo 612/6124)
# GET  /api/v1/staff/incentives
# POST /api/v1/staff/incentives
# ---------------------------------------------------------------------------

@router.get("/incentives")
async def list_incentives(
    program_id:  Optional[str] = Query(default=None),
    role:        Optional[str] = Query(default=None),
    active_only: bool = Query(default=True),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    STAFF-002 -- Incentive Definition (Shoper9: SR443900.EXE MnuNo 612/6124).
    Lists commission rules (incentive slabs) per program and participant role.
    """
    # Load programs for name join
    progs = (await db.execute(
        select(CommissionProgram).where(CommissionProgram.is_deleted == False)
    )).scalars().all()
    prog_map = {p.id: p.name for p in progs}

    stmt = select(CommissionRule).where(CommissionRule.is_deleted == False)
    if active_only:
        stmt = stmt.where(CommissionRule.is_active == True)
    if program_id:
        stmt = stmt.where(CommissionRule.program_id == program_id)
    if role:
        stmt = stmt.where(CommissionRule.participant_role.ilike(f"%{role}%"))
    stmt = stmt.order_by(CommissionRule.participant_role)
    rules = (await db.execute(stmt)).scalars().all()

    lines = [
        {
            "id":                 r.id,
            "program_id":         r.program_id,
            "program_name":       prog_map.get(r.program_id, ""),
            "participant_role":   getattr(r, "participant_role", "") or "",
            "calculation_type":   getattr(r, "calculation_type", "PERCENTAGE") or "PERCENTAGE",
            "rate_percent":       float(getattr(r, "rate_percent", 0) or 0),
            "fixed_amount":       float(getattr(r, "fixed_amount", 0) or 0),
            "min_order_amount":   float(getattr(r, "min_order_amount", 0) or 0),
            "max_commission_amount": float(getattr(r, "max_commission_amount", 0) or 0)
                                     if getattr(r, "max_commission_amount", None) else None,
            "is_active":          bool(getattr(r, "is_active", True)),
        }
        for r in rules
    ]

    return {
        "report_id":    "STAFF-002",
        "sh9_exe":      "SR443900",
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total_rules":  len(lines),
        "programs_available": len(prog_map),
        "lines":        lines,
    }


@router.post("/incentives", status_code=status.HTTP_201_CREATED)
async def create_incentive(
    payload: IncentiveCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    STAFF-002 (write) -- Create Incentive Rule (Shoper9: SR443900.EXE MnuNo 612/6124).
    Adds a new commission rule (incentive slab) to an existing program.
    Role guard: ADMIN or SYSADMIN.
    """
    role = getattr(current_user, "role", "").upper()
    if role not in ("ADMIN", "SYSADMIN", "SUPERADMIN"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={
                "code":    "SMRITI-PERM-001",
                "message": "You do not have permission to define incentive rules.",
                "action":  "Contact your system administrator to request access.",
            },
        )

    # Verify program exists
    prog = (await db.execute(
        select(CommissionProgram).where(
            CommissionProgram.id == payload.program_id,
            CommissionProgram.is_deleted == False,
        )
    )).scalar_one_or_none()
    if not prog:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code":    "SMRITI-VAL-001",
                "message": f"Commission program '{payload.program_id}' was not found.",
                "action":  "Check the program ID or create a new program first.",
            },
        )

    new_rule = CommissionRule(
        program_id=payload.program_id,
        participant_role=payload.participant_role,
        calculation_type=payload.calculation_type,
        rate_percent=payload.rate_percent,
        fixed_amount=payload.fixed_amount,
        min_order_amount=payload.min_order_amount,
        max_commission_amount=payload.max_commission_amount,
        is_active=True,
        created_by=getattr(current_user, "id", None) or "system",
    )
    db.add(new_rule)
    await db.commit()
    await db.refresh(new_rule)

    return {
        "id":               new_rule.id,
        "program_id":       new_rule.program_id,
        "program_name":     prog.name,
        "participant_role": new_rule.participant_role,
        "calculation_type": new_rule.calculation_type,
        "rate_percent":     float(new_rule.rate_percent or 0),
        "created_at":       datetime.now(timezone.utc).isoformat(),
    }


# ---------------------------------------------------------------------------
# STAFF-003: Commission Programs List  (supporting endpoint for UI)
# GET /api/v1/staff/programs
# ---------------------------------------------------------------------------

@router.get("/programs")
async def list_programs(
    db: AsyncSession = Depends(get_company_db),
    current_user=Depends(get_current_user),
):
    """
    STAFF-003 -- Commission Programs (supporting endpoint).
    Lists all commission programs available for incentive definition.
    """
    progs = (await db.execute(
        select(CommissionProgram)
        .where(CommissionProgram.is_deleted == False)
        .order_by(CommissionProgram.name)
    )).scalars().all()

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "total":        len(progs),
        "programs": [
            {
                "id":          p.id,
                "name":        p.name,
                "description": getattr(p, "description", None) or "",
                "is_active":   bool(getattr(p, "is_active", True)),
            }
            for p in progs
        ],
    }


# ---------------------------------------------------------------------------
# STAFF-003B: Real-Time Sales Commission & Incentive Summary
# GET /api/v1/staff/commissions/summary
# ---------------------------------------------------------------------------

@router.get("/commissions/summary")
async def get_commissions_summary(
    user_id: Optional[str] = Query(default=None),
    participant_id: Optional[str] = Query(default=None),
    period: Optional[str] = Query(default=None, description="Month format YYYY-MM"),
    from_date: Optional[date] = Query(default=None),
    to_date: Optional[date] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    control_db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """
    Authoritative Real-Time Sales Commission & Incentive Summary.
    Aggregates PostgreSQL commission_ledgers transactions (EARNED, REVERSED)
    for a staff member or all participants within the tenant.
    """
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        user_id = current_user.id

    target_participant_ids = []
    if participant_id:
        target_participant_ids.append(participant_id)
    elif user_id:
        parts = (await db.execute(
            select(CommissionParticipant.id).where(
                CommissionParticipant.company_id == tenant.company_id,
                or_(CommissionParticipant.user_id == user_id, CommissionParticipant.id == user_id),
                CommissionParticipant.is_deleted == False
            )
        )).scalars().all()
        target_participant_ids.extend(parts)
        if not target_participant_ids:
            target_participant_ids.append(f"cp-missing-{user_id}")

    conditions = [
        CommissionLedger.company_id == tenant.company_id,
        CommissionLedger.is_deleted == False,
    ]
    if target_participant_ids:
        conditions.append(CommissionLedger.participant_id.in_(target_participant_ids))

    if period:
        try:
            yr, mo = [int(x) for x in period.split("-")]
            start_dt = datetime(yr, mo, 1, 0, 0, 0)
            if mo == 12:
                end_dt = datetime(yr + 1, 1, 1, 0, 0, 0)
            else:
                end_dt = datetime(yr, mo + 1, 1, 0, 0, 0)
            conditions.append(CommissionLedger.timestamp >= start_dt)
            conditions.append(CommissionLedger.timestamp < end_dt)
        except Exception:
            pass
    else:
        if from_date:
            conditions.append(CommissionLedger.timestamp >= datetime.combine(from_date, datetime.min.time()))
        if to_date:
            conditions.append(CommissionLedger.timestamp <= datetime.combine(to_date, datetime.max.time()))

    agg_stmt = select(
        func.count(CommissionLedger.id).label("tx_count"),
        func.coalesce(func.sum(case((CommissionLedger.gross_sales_amount > 0, CommissionLedger.gross_sales_amount), else_=0)), 0).label("gross_sales"),
        func.coalesce(func.sum(case((CommissionLedger.gross_sales_amount < 0, CommissionLedger.gross_sales_amount), else_=0)), 0).label("returned_sales"),
        func.coalesce(func.sum(case((CommissionLedger.transaction_type == 'EARNED', CommissionLedger.commission_amount), else_=0)), 0).label("earned_comm"),
        func.coalesce(func.sum(case((CommissionLedger.transaction_type == 'REVERSED', CommissionLedger.commission_amount), else_=0)), 0).label("reversed_comm"),
        func.coalesce(func.sum(case((CommissionLedger.transaction_type == 'PAID', CommissionLedger.commission_amount), else_=0)), 0).label("paid_comm"),
    ).where(and_(*conditions))

    agg_res = (await db.execute(agg_stmt)).fetchone()
    tx_count = agg_res.tx_count if agg_res else 0
    gross_sales = float(agg_res.gross_sales or 0) if agg_res else 0.0
    returned_sales = float(agg_res.returned_sales or 0) if agg_res else 0.0
    earned_comm = float(agg_res.earned_comm or 0) if agg_res else 0.0
    reversed_comm = float(agg_res.reversed_comm or 0) if agg_res else 0.0
    paid_comm = float(agg_res.paid_comm or 0) if agg_res else 0.0
    net_sales = round(gross_sales + returned_sales, 2)
    net_comm = round(earned_comm + reversed_comm, 2)
    unsettled_comm = round(earned_comm + reversed_comm + paid_comm, 2)

    ledger_stmt = select(CommissionLedger).where(and_(*conditions)).order_by(CommissionLedger.timestamp.desc()).limit(50)
    ledgers = (await db.execute(ledger_stmt)).scalars().all()

    entries = [
        {
            "id": l.id,
            "participant_id": l.participant_id,
            "participant_role": l.participant_role,
            "transaction_type": l.transaction_type,
            "gross_sales_amount": float(l.gross_sales_amount or 0),
            "commission_amount": float(l.commission_amount or 0),
            "reference_invoice_id": l.reference_invoice_id,
            "reference_return_id": l.reference_return_id,
            "narration": l.narration,
            "timestamp": l.timestamp.isoformat() if l.timestamp else None,
        }
        for l in ledgers
    ]

    return {
        "success": True,
        "company_id": tenant.company_id,
        "user_id": user_id,
        "participant_id": target_participant_ids[0] if len(target_participant_ids) == 1 else None,
        "period": period or (from_date.isoformat() if from_date else "ALL"),
        "transaction_count": tx_count,
        "gross_sales": gross_sales,
        "returned_sales": abs(returned_sales),
        "net_sales": net_sales,
        "earned_commission": earned_comm,
        "reversed_commission": abs(reversed_comm),
        "paid_commission": abs(paid_comm),
        "net_commission": net_comm,
        "unsettled_commission": max(0.0, unsettled_comm),
        "entries": entries,
    }


@router.post("/commissions/settle")
async def settle_commission(
    payload: CommissionSettleRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    Settle & Disburse Accrued Employee Commissions.
    Calculates current unsettled commission balance from PostgreSQL commission_ledgers
    and appends an authoritative, immutable balancing 'PAID' ledger entry.
    Restricted to SYSADMIN and MANAGER roles.
    """
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only Store Managers and System Administrators may disburse and settle commissions."
        )

    # Resolve target participant
    target_part: Optional[CommissionParticipant] = None
    if payload.participant_id:
        target_part = (await db.execute(
            select(CommissionParticipant).where(
                CommissionParticipant.company_id == tenant.company_id,
                CommissionParticipant.id == payload.participant_id,
                CommissionParticipant.is_deleted == False
            )
        )).scalars().first()
    elif payload.user_id:
        target_part = (await db.execute(
            select(CommissionParticipant).where(
                CommissionParticipant.company_id == tenant.company_id,
                or_(CommissionParticipant.user_id == payload.user_id, CommissionParticipant.id == payload.user_id),
                CommissionParticipant.is_deleted == False
            )
        )).scalars().first()

    if not target_part:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active commission participant found for this staff member."
        )

    # Compute current unsettled balance
    bal_stmt = select(
        func.coalesce(func.sum(CommissionLedger.commission_amount), 0).label("balance")
    ).where(
        CommissionLedger.company_id == tenant.company_id,
        CommissionLedger.participant_id == target_part.id,
        CommissionLedger.is_deleted == False,
    )
    current_balance = float((await db.execute(bal_stmt)).scalar() or 0.0)

    if current_balance <= 0.0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"No positive commission balance available to settle (current balance: ₹{current_balance:.2f})."
        )

    if payload.amount is not None:
        if payload.amount <= 0:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Settlement amount must be greater than zero."
            )
        if payload.amount > current_balance:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Settlement amount (₹{payload.amount:.2f}) cannot exceed current accrued balance (₹{current_balance:.2f})."
            )
        disburse_amt = Decimal(str(round(payload.amount, 2)))
    else:
        disburse_amt = Decimal(str(round(current_balance, 2)))

    payout_ref = f"PAYOUT-{datetime.now().strftime('%Y%m%d')}-{uuid.uuid4().hex[:6].upper()}"
    role = target_part.roles[0] if (target_part.roles and isinstance(target_part.roles, list)) else "SALESPERSON"

    ledger_entry = CommissionLedger(
        id=f"cml-pay-{uuid.uuid4().hex[:12]}",
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        participant_id=target_part.id,
        participant_role=role,
        transaction_type="PAID",
        gross_sales_amount=Decimal("0.00"),
        commission_amount=-disburse_amt,
        reference_invoice_id=None,
        reference_return_id=None,
        narration=f"Disbursed via {payload.payment_mode} - Ref: {payout_ref}{(' - ' + payload.notes) if payload.notes else ''}",
        timestamp=datetime.now(timezone.utc).replace(tzinfo=None),
        created_by=current_user.id,
    )
    db.add(ledger_entry)
    await db.commit()
    await db.refresh(ledger_entry)

    new_balance = round(current_balance - float(disburse_amt), 2)
    return {
        "success": True,
        "payout_ref": payout_ref,
        "participant_id": target_part.id,
        "participant_name": target_part.person_name,
        "disbursed_amount": float(disburse_amt),
        "remaining_balance": new_balance,
        "ledger_id": ledger_entry.id,
        "payment_mode": payload.payment_mode,
        "message": f"Successfully disbursed ₹{float(disburse_amt):.2f} commission ({payload.payment_mode}). Reference: {payout_ref}.",
    }


# ---------------------------------------------------------------------------
# STAFF-004: Attendance and leave foundations
# ---------------------------------------------------------------------------

@router.get("/attendance", response_model=None)
async def list_attendance(
    user_id: Optional[str] = Query(default=None),
    from_date: Optional[date] = Query(default=None),
    to_date: Optional[date] = Query(default=None),
    branch_id: Optional[str] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        user_id = current_user.id
    stmt = select(AttendanceRecord).where(
        AttendanceRecord.company_id == tenant.company_id,
        AttendanceRecord.is_deleted == False,
    )
    if user_id:
        target_user = await _tenant_user(db, user_id, tenant, control_db=control_db)
        user_ids = list({user_id, target_user.id})
        stmt = stmt.where(AttendanceRecord.user_id.in_(user_ids))
    if from_date:
        stmt = stmt.where(AttendanceRecord.attendance_date >= from_date)
    if to_date:
        stmt = stmt.where(AttendanceRecord.attendance_date <= to_date)
    if branch_id:  # R-11 filter (also available on list endpoint)
        stmt = stmt.where(AttendanceRecord.branch_source_id == branch_id)
    rows = (await db.execute(stmt.order_by(AttendanceRecord.attendance_date.desc()))).scalars().all()
    # R-05: Serialize through AttendanceRecordOut for consistent JSON contract
    return {
        "records": [AttendanceRecordOut.from_orm(r).dict() for r in rows],
        "total": len(rows),
    }


@router.get("/attendance/summary")
async def get_attendance_summary(
    user_id: Optional[str] = Query(default=None),
    period: Optional[str] = Query(default=None, description="Month format YYYY-MM"),
    from_date: Optional[date] = Query(default=None),
    to_date: Optional[date] = Query(default=None),
    branch_id: Optional[str] = Query(default=None, description="Filter by branch source ID for multi-branch headcount"),
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    Authoritative Period Attendance KPI Summary.
    Aggregates PostgreSQL attendance_records to provide exact counts of present,
    absent, leave, late, total hours worked, and average daily shift hours.
    R-11: Accepts optional branch_id for per-branch headcount in multi-branch tenants.
    """
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        user_id = current_user.id

    conditions = [
        AttendanceRecord.company_id == tenant.company_id,
        AttendanceRecord.is_deleted == False,
    ]
    if user_id:
        target_user = await _tenant_user(db, user_id, tenant, control_db=control_db)
        user_ids = list({user_id, target_user.id})
        conditions.append(AttendanceRecord.user_id.in_(user_ids))
    # R-11: Per-branch filter for multi-branch headcount reporting
    if branch_id:
        conditions.append(AttendanceRecord.branch_source_id == branch_id)

    if period:
        try:
            yr, mo = [int(x) for x in period.split("-")]
            start_date = date(yr, mo, 1)
            if mo == 12:
                end_date = date(yr + 1, 1, 1) - timedelta(days=1)
            else:
                end_date = date(yr, mo + 1, 1) - timedelta(days=1)
            conditions.append(AttendanceRecord.attendance_date >= start_date)
            conditions.append(AttendanceRecord.attendance_date <= end_date)
        except Exception:
            pass
    else:
        if from_date:
            conditions.append(AttendanceRecord.attendance_date >= from_date)
        if to_date:
            conditions.append(AttendanceRecord.attendance_date <= to_date)

    records = (await db.execute(
        select(AttendanceRecord).where(and_(*conditions)).order_by(AttendanceRecord.attendance_date.desc())
    )).scalars().all()

    present_days = 0
    late_days = 0
    half_days = 0
    absent_days = 0
    leave_days = 0
    holiday_days = 0
    weekly_off_days = 0
    total_hours_worked = 0.0

    for r in records:
        st = (r.status or "").upper()
        if st == "PRESENT":
            present_days += 1
        elif st == "LATE":
            late_days += 1
            present_days += 1
        elif st == "HALF_DAY":
            half_days += 1
        elif st == "ABSENT":
            absent_days += 1
        elif st == "LEAVE":
            leave_days += 1
        elif st == "HOLIDAY":
            holiday_days += 1
        elif st == "WEEKLY_OFF":
            weekly_off_days += 1

        if r.check_in_at and r.check_out_at:
            delta = (r.check_out_at - r.check_in_at).total_seconds() / 3600.0
            if delta > 0:
                total_hours_worked += delta

    total_days = len(records)
    effective_days = present_days + (half_days * 0.5)
    avg_daily_hours = round(total_hours_worked / effective_days, 2) if effective_days > 0 else 0.0

    return {
        "success": True,
        "company_id": tenant.company_id,
        "user_id": user_id,
        "period": period or (from_date.isoformat() if from_date else "ALL"),
        "total_days": total_days,
        "present_days": present_days,
        "late_days": late_days,
        "half_days": half_days,
        "absent_days": absent_days,
        "leave_days": leave_days,
        "holiday_days": holiday_days,
        "weekly_off_days": weekly_off_days,
        "total_hours_worked": round(total_hours_worked, 2),
        "avg_daily_hours": avg_daily_hours,
    }


@router.get("/attendance/muster-roll")
async def get_muster_roll(
    period: str = Query(..., description="Month in YYYY-MM format"),
    branch_id: Optional[str] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    Form II Statutory Muster Roll Matrix.
    Aggregates active staff x 1..31 days into matrix structure with daily statuses,
    check-in/check-out timestamps, overtime, and totals.
    """
    return await WageCalculationService.get_muster_roll_matrix(
        db=db,
        company_id=tenant.company_id,
        period=period,
        branch_id=branch_id,
    )


@router.get("/attendance/muster-roll/export-csv")
async def export_muster_roll_csv(
    period: str = Query(..., description="Month in YYYY-MM format"),
    branch_id: Optional[str] = Query(default=None),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    Statutory Form II Muster Roll CSV Export.
    Generates standard formatted muster roll compatible with Excel and Labour Compliance inspection.
    """
    matrix = await WageCalculationService.get_muster_roll_matrix(
        db=db,
        company_id=tenant.company_id,
        period=period,
        branch_id=branch_id,
    )
    days_in_month = matrix.get("days_in_month", 31)
    rows = matrix.get("rows", [])

    import csv
    import io

    output = io.StringIO()
    writer = csv.writer(output)

    # Form II Statutory Header
    writer.writerow(["FORM II - MUSTER ROLL (Rule 27(1))"])
    writer.writerow([f"Company ID: {tenant.company_id}", f"Period: {period}"])
    writer.writerow([])

    # Table Header
    day_headers = [str(d) for d in range(1, days_in_month + 1)]
    header = ["Emp Code", "Name", "Department", "Designation"] + day_headers + [
        "Present", "Half Day", "Absent", "Leave", "Weekly Off", "Holiday", "Worked Hrs", "OT Hrs", "Payable Days"
    ]
    writer.writerow(header)

    for r in rows:
        summ = r.get("summary", {})
        days = r.get("days", {})
        day_cells = [days.get(str(d), {}).get("code", "-") for d in range(1, days_in_month + 1)]
        row_data = [
            r.get("employee_code", ""),
            r.get("full_name", ""),
            r.get("department", ""),
            r.get("designation", ""),
        ] + day_cells + [
            summ.get("present_days", 0),
            summ.get("half_days", 0),
            summ.get("absent_days", 0),
            summ.get("paid_leave_days", 0),
            summ.get("weekly_off_days", 0),
            summ.get("holiday_days", 0),
            summ.get("total_worked_hours", 0),
            summ.get("total_overtime_hours", 0),
            summ.get("effective_payable_days", 0),
        ]
        writer.writerow(row_data)

    csv_content = output.getvalue()
    return Response(
        content=csv_content,
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=Muster_Roll_{period}.csv"},
    )


@router.post("/wages/calculate")
async def calculate_wages(
    payload: WageCalculationRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    Calculates period wages (daily wages or monthly salary with LOP deduction,
    overtime, commissions, and allowances) for all staff or specified employee.
    """
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        if payload.user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access denied.")

    wages = await WageCalculationService.calculate_period_wages(
        db=db,
        company_id=tenant.company_id,
        period=payload.period,
        user_id=payload.user_id,
    )
    return {
        "success": True,
        "period": payload.period,
        "company_id": tenant.company_id,
        "total_statements": len(wages),
        "wages": wages,
    }


@router.post("/wages/finalize")
async def finalize_wage(
    payload: WageFinalizeRequest,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    Freezes and finalizes monthly payroll statement in wage_statements ledger.
    Once finalized, past attendance edits cannot alter wage numbers.
    """
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only managers or sysadmins may finalize wages.")

    statement = await WageCalculationService.finalize_wage_statement(
        db=db,
        company_id=tenant.company_id,
        period=payload.period,
        user_id=payload.user_id,
        finalized_by=current_user.id,
        notes=payload.notes,
    )
    return {
        "success": True,
        "message": "Wage statement finalized successfully.",
        "statement_id": statement.id,
        "user_id": statement.user_id,
        "period": statement.period,
        "net_wages": float(statement.net_wages),
        "status": statement.status,
    }


@router.post("/attendance", status_code=status.HTTP_201_CREATED)
async def create_attendance(
    payload: AttendanceCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        if payload.user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Employees may only record attendance for themselves.")
    target_user = await _tenant_user(db, payload.user_id, tenant, control_db=control_db)
    resolved_user_id = target_user.id
    allowed_statuses = {"PRESENT", "ABSENT", "LATE", "HALF_DAY", "LEAVE", "HOLIDAY", "WEEKLY_OFF"}
    if payload.status not in allowed_statuses:
        raise HTTPException(status_code=422, detail=f"Unsupported attendance status: {payload.status}")
    user_ids = list({payload.user_id, resolved_user_id})
    existing = (await db.execute(select(AttendanceRecord).where(
        AttendanceRecord.company_id == tenant.company_id,
        AttendanceRecord.user_id.in_(user_ids),
        AttendanceRecord.attendance_date == payload.attendance_date,
        AttendanceRecord.is_deleted == False,
    ))).scalar_one_or_none()
    if existing:
        raise HTTPException(status_code=409, detail="Attendance already exists for this staff member and date.")
    record = AttendanceRecord(
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        created_by=current_user.id,
        user_id=resolved_user_id,
        attendance_date=payload.attendance_date,
        status=payload.status,
        check_in_at=payload.check_in_at,
        check_out_at=payload.check_out_at,
        branch_source_id=payload.branch_source_id or tenant.branch_id,
        register_source=payload.register_source,
        device_source=payload.device_source,
        correction_status="PENDING" if payload.correction_reason else "NONE",
        correction_reason=payload.correction_reason,
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)
    return record


@router.post("/attendance/bulk", status_code=status.HTTP_201_CREATED)
async def bulk_create_attendance(
    payload: List[AttendanceCreate],
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    R-10: Bulk Attendance Mark Endpoint.
    Allows authorized managers/HR to mark attendance for multiple staff in one request.
    Idempotent per (user_id, attendance_date) — skips duplicates and preserves biometric records.
    Role permissions: SYSADMIN, ADMIN, MANAGER, STORE_MANAGER, BRANCH_ADMIN, HR_EXECUTIVE.
    """
    _require_bulk_attendance_permission(current_user)

    if not payload:
        raise HTTPException(status_code=422, detail="At least one attendance record is required.")
    if len(payload) > 500:
        raise HTTPException(status_code=422, detail="Maximum 500 records per bulk request.")

    allowed_statuses = {"PRESENT", "ABSENT", "LATE", "HALF_DAY", "LEAVE", "HOLIDAY", "WEEKLY_OFF"}
    created, skipped, errors = [], [], []

    # Finalized payroll protection: identify affected periods and locked wage statements
    periods = {item.attendance_date.strftime("%Y-%m") for item in payload}
    finalized_wages = (await db.execute(
        select(WageStatement.user_id, WageStatement.period).where(
            WageStatement.company_id == tenant.company_id,
            WageStatement.period.in_(list(periods)),
            WageStatement.status == "FINALIZED",
            WageStatement.is_deleted == False,
        )
    )).all()
    finalized_set = {(row.user_id, row.period) for row in finalized_wages}

    # Authoritative branch scoping for branch managers
    is_global_operator = current_user.role in (UserRole.SYSADMIN, UserRole.ADMIN, UserRole.HR_EXECUTIVE)
    operator_branch = current_user.branch_id or tenant.branch_id

    for item in payload:
        if item.status not in allowed_statuses:
            errors.append({
                "user_id": item.user_id,
                "attendance_date": str(item.attendance_date),
                "error": f"Unsupported status '{item.status}'",
            })
            continue

        try:
            target_user = await _tenant_user(db, item.user_id, tenant, control_db=control_db)
            if target_user.company_id and target_user.company_id != tenant.company_id:
                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Staff member not found in this company.")
            resolved_uid = target_user.id
        except HTTPException:
            errors.append({
                "user_id": item.user_id,
                "attendance_date": str(item.attendance_date),
                "error": "Staff member not found in this company.",
            })
            continue

        # Strict branch isolation for non-global operators
        target_branch = target_user.branch_id or tenant.branch_id
        if not is_global_operator and operator_branch and target_branch and operator_branch != target_branch:
            errors.append({
                "user_id": item.user_id,
                "attendance_date": str(item.attendance_date),
                "error": f"Staff member belongs to branch '{target_branch}', not authorized for your branch '{operator_branch}'.",
            })
            continue

        # Check finalized payroll lock
        item_period = item.attendance_date.strftime("%Y-%m")
        if (resolved_uid, item_period) in finalized_set or (item.user_id, item_period) in finalized_set:
            skipped.append({
                "user_id": item.user_id,
                "attendance_date": str(item.attendance_date),
                "reason": f"Payroll for period {item_period} is finalized. Attendance is locked.",
            })
            continue

        # Check duplicate and preserve biometric / clock-in records
        user_ids = list({item.user_id, resolved_uid})
        existing = (await db.execute(select(AttendanceRecord).where(
            AttendanceRecord.company_id == tenant.company_id,
            AttendanceRecord.user_id.in_(user_ids),
            AttendanceRecord.attendance_date == item.attendance_date,
            AttendanceRecord.is_deleted == False,
        ))).scalar_one_or_none()

        if existing:
            if existing.check_in_at is not None or existing.check_out_at is not None or (existing.device_source and "BIOMETRIC" in existing.device_source.upper()):
                skipped.append({
                    "user_id": item.user_id,
                    "attendance_date": str(item.attendance_date),
                    "reason": "Existing biometric/punch record preserved.",
                })
            else:
                skipped.append({
                    "user_id": item.user_id,
                    "attendance_date": str(item.attendance_date),
                    "reason": f"Attendance already recorded as {existing.status}.",
                })
            continue

        # Authoritative branch assignment (never trust client branch claim)
        effective_branch = target_branch if not is_global_operator else (item.branch_source_id or target_branch or tenant.branch_id)
        reason_val = (item.correction_reason or "").strip() or None
        if item.status in ("ABSENT", "LEAVE") and not reason_val:
            reason_val = "Manager bulk manual marking"

        record = AttendanceRecord(
            company_id=tenant.company_id,
            branch_id=effective_branch,
            created_by=current_user.id,
            user_id=resolved_uid,
            attendance_date=item.attendance_date,
            status=item.status,
            check_in_at=item.check_in_at,
            check_out_at=item.check_out_at,
            branch_source_id=effective_branch,
            register_source=item.register_source or "MANAGER_BULK",
            device_source=item.device_source or "WEB_PORTAL",
            correction_status="PENDING" if reason_val and item.status in ("ABSENT", "LEAVE") else "NONE",
            correction_reason=reason_val,
        )
        db.add(record)
        created.append({
            "id": record.id,
            "user_id": resolved_uid,
            "attendance_date": str(item.attendance_date),
            "status": item.status,
        })

    try:
        await db.commit()
    except Exception as e:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Database transaction failure during bulk attendance: {str(e)}",
        )

    # Compliance Immutable Audit Log Integration
    if created:
        batch_id = f"batch-att-{uuid.uuid4().hex[:10]}"
        try:
            from ...services.compliance_audit import ComplianceAuditService
            status_counts = {}
            for c in created:
                status_counts[c["status"]] = status_counts.get(c["status"], 0) + 1
            summary_str = ", ".join(f"{k}: {v}" for k, v in status_counts.items())

            await ComplianceAuditService.record_audit_event(
                session=db,
                company_id=tenant.company_id,
                event_type="BULK_ATTENDANCE_RECORDED",
                entity_name="attendance_records",
                entity_id=batch_id,
                action_summary=f"Bulk attendance recorded for {len(created)} staff by {current_user.username} ({current_user.role}): {summary_str}",
                actor_user_id=current_user.id,
                actor_role=current_user.role,
                branch_id=tenant.branch_id,
                before_state=None,
                after_state={
                    "batch_id": batch_id,
                    "created_count": len(created),
                    "skipped_count": len(skipped),
                    "error_count": len(errors),
                    "created": created,
                    "skipped": skipped,
                    "errors": errors,
                },
            )
            await db.commit()
        except Exception as audit_err:
            logger.warning(f"Could not record compliance audit event: {audit_err}")

    return {
        "success": True,
        "created": len(created),
        "skipped": len(skipped),
        "errors": len(errors),
        "created_records": created,
        "skipped_records": skipped,
        "error_records": errors,
        "records": created,
    }


class AttendanceCorrectionPayload(BaseModel):
    """Request body for PATCH /attendance/{record_id}/correction."""
    correction_status: str  # PENDING | APPROVED | REJECTED
    correction_reason: Optional[str] = None


@router.patch("/attendance/{record_id}/correction")
async def update_attendance_correction(
    record_id: str,
    payload: AttendanceCorrectionPayload,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    R-12: Attendance correction lifecycle endpoint.

    Roles:
      - Any authenticated user may submit a correction request (→ PENDING)
        for their own record only.
      - SYSADMIN / ADMIN / MANAGER / STORE_MANAGER / BRANCH_ADMIN may
        approve (→ APPROVED) or reject (→ REJECTED) any record in their tenant.

    On APPROVED/REJECTED the endpoint stamps approved_by = current_user.id
    and approved_at = now(UTC).
    """
    from datetime import timezone as _tz
    manager_roles = {UserRole.SYSADMIN, UserRole.ADMIN, UserRole.MANAGER,
                     UserRole.STORE_MANAGER, UserRole.BRANCH_ADMIN}
    is_manager = current_user.role in manager_roles

    allowed_statuses = {"PENDING", "APPROVED", "REJECTED"}
    if payload.correction_status not in allowed_statuses:
        raise HTTPException(
            status_code=422,
            detail=f"correction_status must be one of: {', '.join(sorted(allowed_statuses))}.",
        )

    # Managers may only set APPROVED / REJECTED; employees only PENDING
    if payload.correction_status in {"APPROVED", "REJECTED"} and not is_manager:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only managers may approve or reject attendance corrections.",
        )

    record: AttendanceRecord | None = (
        await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.id == record_id,
                AttendanceRecord.company_id == tenant.company_id,
                AttendanceRecord.is_deleted == False,
            )
        )
    ).scalar_one_or_none()

    if not record:
        raise HTTPException(status_code=404, detail="Attendance record not found.")

    # Non-managers may only submit corrections for their own records
    if not is_manager and record.user_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Employees may only request corrections for their own attendance records.",
        )

    record.correction_status = payload.correction_status
    if payload.correction_reason is not None:
        record.correction_reason = payload.correction_reason

    if payload.correction_status in {"APPROVED", "REJECTED"}:
        record.approved_by = current_user.id
        record.approved_at = datetime.now(_tz.utc)

    await db.commit()
    await db.refresh(record)
    return {
        "success": True,
        "id": record.id,
        "correction_status": record.correction_status,
        "correction_reason": record.correction_reason,
        "approved_by": record.approved_by,
        "approved_at": record.approved_at.isoformat() if record.approved_at else None,
    }


@router.post("/attendance/punch")
async def record_attendance_punch(
    payload: AttendancePunchPayload,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    Interactive Punch Clocking Endpoint.
    Records clock-in or clock-out for a staff member.
    Idempotent and auto-determines IN vs OUT transition if punch_type='AUTO'.
    """
    target_user_id = payload.user_id or current_user.id
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        if target_user_id != current_user.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Employees may only punch attendance for themselves."
            )
    target_user = await _tenant_user(db, target_user_id, tenant, control_db=control_db)
    resolved_user_id = target_user.id

    now_utc = datetime.now(timezone.utc)
    today = now_utc.date()

    # F-02: Resolve late detection thresholds from SystemParameterService
    _shift_start = "09:00"
    _late_threshold_mins = 15
    _half_day_hours = 4.0
    try:
        _p1 = await SystemParameterService.resolve_parameter(
            db, "SMRITI.HR.SHIFT_START_TIME", company_id=tenant.company_id
        )
        if _p1 and _p1.effective_value:
            _shift_start = _p1.effective_value.strip()
        _p2 = await SystemParameterService.resolve_parameter(
            db, "SMRITI.HR.LATE_THRESHOLD_MINUTES", company_id=tenant.company_id
        )
        if _p2 and _p2.effective_value:
            _late_threshold_mins = int(_p2.effective_value)
        _p3 = await SystemParameterService.resolve_parameter(
            db, "SMRITI.HR.HALF_DAY_HOURS_THRESHOLD", company_id=tenant.company_id
        )
        if _p3 and _p3.effective_value:
            _half_day_hours = float(_p3.effective_value)
    except Exception:
        pass

    def _compute_clock_in_status(punch_time: datetime) -> str:
        """Return LATE if punch_time exceeds shift start + grace period, else PRESENT."""
        try:
            sh, sm = [int(x) for x in _shift_start.split(":")]
            from datetime import time as _time
            local_date = punch_time.date()
            # Compare against today's shift start in UTC
            shift_start_dt = datetime(
                local_date.year, local_date.month, local_date.day, sh, sm, 0,
                tzinfo=timezone.utc
            )
            if punch_time > shift_start_dt + timedelta(minutes=_late_threshold_mins):
                return "LATE"
        except Exception:
            pass
        return "PRESENT"

    user_ids = list({target_user_id, resolved_user_id})
    existing = (await db.execute(select(AttendanceRecord).where(
        AttendanceRecord.company_id == tenant.company_id,
        AttendanceRecord.user_id.in_(user_ids),
        AttendanceRecord.attendance_date == today,
        AttendanceRecord.is_deleted == False,
    ))).scalar_one_or_none()

    punch_mode = (payload.punch_type or "AUTO").upper()

    if not existing:
        # First punch of today -> Clock IN (with late detection)
        clock_in_status = _compute_clock_in_status(now_utc)
        record = AttendanceRecord(
            company_id=tenant.company_id,
            branch_id=tenant.branch_id,
            created_by=current_user.id,
            user_id=resolved_user_id,
            attendance_date=today,
            status=clock_in_status,  # F-02: PRESENT or LATE
            check_in_at=now_utc,
            check_out_at=None,
            branch_source_id=tenant.branch_id,
            register_source=payload.register_source,
            device_source=payload.device_source or "WEB_PORTAL",
            correction_status="NONE",
            correction_reason=payload.notes,
        )
        db.add(record)
        try:
            await db.commit()
            await db.refresh(record)
        except IntegrityError:
            await db.rollback()
            existing = (await db.execute(select(AttendanceRecord).where(
                AttendanceRecord.company_id == tenant.company_id,
                AttendanceRecord.user_id.in_(user_ids),
                AttendanceRecord.attendance_date == today,
                AttendanceRecord.is_deleted == False,
            ))).scalar_one_or_none()
            if existing:
                return {
                    "success": True,
                    "action": "ALREADY_CHECKED_IN",
                    "message": f"Already clocked in at {existing.check_in_at.strftime('%H:%M') if existing.check_in_at else now_utc.strftime('%H:%M')}",
                    "record": {
                        "id": existing.id,
                        "user_id": existing.user_id,
                        "attendance_date": existing.attendance_date.isoformat(),
                        "status": existing.status,
                        "check_in_at": existing.check_in_at.isoformat() if existing.check_in_at else None,
                        "check_out_at": existing.check_out_at.isoformat() if existing.check_out_at else None,
                        "device_source": existing.device_source,
                    }
                }
            raise
        late_note = " (marked LATE)" if clock_in_status == "LATE" else ""
        return {
            "success": True,
            "action": "CHECKED_IN",
            "message": f"Successfully clocked in at {now_utc.strftime('%H:%M')}{late_note}",
            "record": {
                "id": record.id,
                "user_id": record.user_id,
                "attendance_date": record.attendance_date.isoformat(),
                "status": record.status,
                "check_in_at": record.check_in_at.isoformat() if record.check_in_at else None,
                "check_out_at": record.check_out_at.isoformat() if record.check_out_at else None,
                "device_source": record.device_source,
            }
        }
    else:
        # Record exists
        if punch_mode == "IN" and not existing.check_in_at:
            existing.check_in_at = now_utc
            action_done = "CHECKED_IN"
            msg = f"Clock-in updated at {now_utc.strftime('%H:%M')}"
        elif punch_mode == "IN" and existing.check_in_at:
            return {
                "success": True,
                "action": "ALREADY_CHECKED_IN",
                "message": f"Already clocked in at {existing.check_in_at.strftime('%H:%M')}",
                "record": {
                    "id": existing.id,
                    "user_id": existing.user_id,
                    "attendance_date": existing.attendance_date.isoformat(),
                    "status": existing.status,
                    "check_in_at": existing.check_in_at.isoformat() if existing.check_in_at else None,
                    "check_out_at": existing.check_out_at.isoformat() if existing.check_out_at else None,
                    "device_source": existing.device_source,
                }
            }
        else:
            # AUTO or OUT -> Clock OUT with half-day auto-detection (F-07)
            existing.check_out_at = now_utc
            if payload.device_source:
                cur_dev = existing.device_source or ""
                if payload.device_source not in cur_dev:
                    existing.device_source = f"{cur_dev}, {payload.device_source}".strip(", ")[:100]
                elif not existing.device_source:
                    existing.device_source = payload.device_source[:100]
            action_done = "CHECKED_OUT"
            # F-07: Recompute status based on hours worked
            if existing.check_in_at:
                hours_worked = (now_utc - existing.check_in_at).total_seconds() / 3600.0
                if hours_worked < _half_day_hours:
                    existing.status = "HALF_DAY"
                elif existing.status not in ("LATE",):  # preserve LATE status
                    existing.status = "PRESENT"
            half_day_note = " (HALF_DAY — less than {:.0f}h worked)".format(_half_day_hours) if existing.status == "HALF_DAY" else ""
            msg = f"Successfully clocked out at {now_utc.strftime('%H:%M')}{half_day_note}"

        existing.modified_at = now_utc
        existing.updated_by = current_user.id
        await db.commit()
        await db.refresh(existing)
        return {
            "success": True,
            "action": action_done,
            "message": msg,
            "record": {
                "id": existing.id,
                "user_id": existing.user_id,
                "attendance_date": existing.attendance_date.isoformat(),
                "status": existing.status,
                "check_in_at": existing.check_in_at.isoformat() if existing.check_in_at else None,
                "check_out_at": existing.check_out_at.isoformat() if existing.check_out_at else None,
                "device_source": existing.device_source,
            }
        }


@router.post("/attendance/device-push")
async def receive_biometric_device_push(
    payload: BiometricDevicePushPayload,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    control_db: AsyncSession = Depends(get_db),
):
    """
    IoT Biometric Device Push Webhook.
    Receives raw punch streams from hardware terminals (ZKTeco, eSSL, Matrix).
    Resolves employee codes to tenant users and upserts attendance records.

    Security: Validates device_key against system parameter SMRITI.HR.DEVICE_PUSH_API_KEY.
    If the parameter is not set, the endpoint rejects all pushes to enforce explicit opt-in.
    """
    # F-03: Device key authentication guard
    try:
        registered_key_param = await SystemParameterService.resolve_parameter(
            db, "SMRITI.HR.DEVICE_PUSH_API_KEY", company_id=tenant.company_id
        )
        registered_key = registered_key_param.effective_value if registered_key_param else None
    except Exception:
        registered_key = None

    if not registered_key:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Biometric device push is not enabled for this account. "
                   "Set SMRITI.HR.DEVICE_PUSH_API_KEY in System Parameters to activate IoT attendance push.",
        )
    if payload.device_key != registered_key:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Device authentication failed. The device key provided does not match "
                   "the key registered in System Parameters (SMRITI.HR.DEVICE_PUSH_API_KEY).",
        )

    if not payload.punches:
        return {"processed": 0, "success": True, "message": "No punches to process"}

    profiles = (await db.execute(
        select(StaffProfile).where(
            StaffProfile.company_id == tenant.company_id,
            StaffProfile.is_deleted == False,
        )
    )).scalars().all()

    code_to_uid = {}
    for p in profiles:
        if p.employee_code:
            code_to_uid[p.employee_code.strip().upper()] = p.user_id
        if p.employee_id:
            code_to_uid[p.employee_id.strip().upper()] = p.user_id

    users = (await control_db.execute(
        select(User).where(
            or_(User.company_id == tenant.company_id, User.company_id.is_(None)),
            User.is_deleted == False,
        )
    )).scalars().all()
    for u in users:
        if u.employee_code:
            code_to_uid.setdefault(u.employee_code.strip().upper(), u.id)
        if u.employee_id:
            code_to_uid.setdefault(u.employee_id.strip().upper(), u.id)
        code_to_uid.setdefault(u.username.strip().upper(), u.id)
        code_to_uid.setdefault(u.id.upper(), u.id)

    processed_count = 0
    errors = []

    for item in payload.punches:
        # F-14: Normalize employee code — strip whitespace, uppercase, remove leading zeros
        raw_code = (item.employee_code or item.user_id or "").strip().upper().lstrip("0") or "0"
        resolved_uid = code_to_uid.get(raw_code) or code_to_uid.get(
            (item.employee_code or item.user_id or "").strip().upper()
        )
        if not resolved_uid:
            errors.append(f"Unrecognized employee code '{raw_code}'")
            continue

        punch_time = item.timestamp
        if punch_time.tzinfo is None:
            punch_time = punch_time.replace(tzinfo=timezone.utc)
        punch_date = punch_time.date()

        existing = (await db.execute(
            select(AttendanceRecord).where(
                AttendanceRecord.company_id == tenant.company_id,
                AttendanceRecord.user_id == resolved_uid,
                AttendanceRecord.attendance_date == punch_date,
                AttendanceRecord.is_deleted == False,
            )
        )).scalar_one_or_none()

        device_tag = f"IoT-{payload.device_id}:{item.verify_type or 'BIO'}"
        state = str(item.punch_state or "AUTO").upper()

        if not existing:
            new_rec = AttendanceRecord(
                company_id=tenant.company_id,
                branch_id=payload.branch_id or tenant.branch_id,
                created_by="system-biometric",
                user_id=resolved_uid,
                attendance_date=punch_date,
                status="PRESENT",
                check_in_at=punch_time,
                check_out_at=None,
                branch_source_id=payload.branch_id or tenant.branch_id,
                register_source="BIOMETRIC_TERMINAL",
                device_source=device_tag,
            )
            db.add(new_rec)
        else:
            if state in ("CHECK_IN", "0"):
                if not existing.check_in_at or punch_time < existing.check_in_at:
                    existing.check_in_at = punch_time
            elif state in ("CHECK_OUT", "1"):
                if not existing.check_out_at or punch_time > existing.check_out_at:
                    existing.check_out_at = punch_time
            else:
                if existing.check_in_at and punch_time > existing.check_in_at:
                    existing.check_out_at = punch_time
                elif not existing.check_in_at:
                    existing.check_in_at = punch_time

            existing.modified_at = datetime.now(timezone.utc)
            if existing.device_source and device_tag not in existing.device_source:
                existing.device_source = f"{existing.device_source}, {device_tag}"[:100]
            elif not existing.device_source:
                existing.device_source = device_tag[:100]

        processed_count += 1

    await db.commit()
    return {
        "success": True,
        "processed": processed_count,
        "device_id": payload.device_id,
        "errors": errors,
    }


@router.get("/leave/balances")
async def list_leave_balances(
    user_id: Optional[str] = Query(default=None),
    leave_year: int = Query(default_factory=lambda: date.today().year),
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        user_id = current_user.id
    stmt = select(LeaveBalance).where(
        LeaveBalance.company_id == tenant.company_id,
        LeaveBalance.leave_year == leave_year,
        LeaveBalance.is_deleted == False,
    )
    resolved_user_id = user_id
    if user_id:
        target_user = await _tenant_user(db, user_id, tenant, control_db=control_db)
        resolved_user_id = target_user.id
        user_ids = list({user_id, resolved_user_id})
        stmt = stmt.where(LeaveBalance.user_id.in_(user_ids))
    rows = (await db.execute(stmt.order_by(LeaveBalance.user_id, LeaveBalance.leave_type))).scalars().all()

    # Auto-seed standard statutory retail leave entitlements (12 CL, 12 SL, 15 EL) if none exist for targeted user
    if len(rows) == 0 and resolved_user_id:
        defaults = [
            ("CL", 12),
            ("SL", 12),
            ("EL", 15),
        ]
        created_rows = []
        for l_type, entitled in defaults:
            lb = LeaveBalance(
                id=f"lb-{uuid.uuid4().hex[:12]}",
                company_id=tenant.company_id,
                branch_id=tenant.branch_id,
                user_id=resolved_user_id,
                leave_year=leave_year,
                leave_type=l_type,
                entitled_days=entitled,
                used_days=0,
                pending_days=0,
                created_by=current_user.id,
            )
            db.add(lb)
            created_rows.append(lb)
        try:
            await db.commit()
            for r in created_rows:
                await db.refresh(r)
            rows = created_rows
        except IntegrityError:
            await db.rollback()
            rows = (await db.execute(stmt.order_by(LeaveBalance.user_id, LeaveBalance.leave_type))).scalars().all()

    return {"balances": rows, "total": len(rows), "leave_year": leave_year}


@router.get("/leave/requests")
async def list_leave_requests(
    user_id: Optional[str] = Query(default=None),
    request_status: Optional[str] = Query(default=None, alias="status"),
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        user_id = current_user.id
    stmt = select(LeaveRequest).where(
        LeaveRequest.company_id == tenant.company_id,
        LeaveRequest.is_deleted == False,
    )
    if user_id:
        target_user = await _tenant_user(db, user_id, tenant, control_db=control_db)
        user_ids = list({user_id, target_user.id})
        stmt = stmt.where(LeaveRequest.user_id.in_(user_ids))
    if request_status:
        stmt = stmt.where(LeaveRequest.status == request_status)
    rows = (await db.execute(stmt.order_by(LeaveRequest.start_date.desc()))).scalars().all()
    return {"requests": rows, "total": len(rows)}


@router.post("/leave/requests", status_code=status.HTTP_201_CREATED)
async def create_leave_request(
    payload: LeaveRequestCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    if current_user.role not in (UserRole.SYSADMIN, UserRole.MANAGER):
        if payload.user_id != current_user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Employees may only submit leave requests for themselves.")
    target_user = await _tenant_user(db, payload.user_id, tenant, control_db=control_db)
    resolved_user_id = target_user.id
    if payload.end_date < payload.start_date:
        raise HTTPException(status_code=422, detail="Leave end date cannot be before start date.")
    total_days = (payload.end_date - payload.start_date).days + 1
    request = LeaveRequest(
        company_id=tenant.company_id,
        branch_id=tenant.branch_id,
        created_by=current_user.id,
        user_id=resolved_user_id,
        leave_type=payload.leave_type,
        start_date=payload.start_date,
        end_date=payload.end_date,
        total_days=total_days,
        reason=payload.reason,
    )
    db.add(request)

    # Auto-adjust or provision pending_days on LeaveBalance
    leave_year = payload.start_date.year
    user_ids = list({payload.user_id, resolved_user_id})
    lb = (await db.execute(select(LeaveBalance).where(
        LeaveBalance.company_id == tenant.company_id,
        LeaveBalance.user_id.in_(user_ids),
        LeaveBalance.leave_year == leave_year,
        LeaveBalance.leave_type == payload.leave_type,
        LeaveBalance.is_deleted == False,
    ))).scalar_one_or_none()
    if lb:
        lb.pending_days = (lb.pending_days or 0) + total_days
    else:
        entitled = 15 if payload.leave_type == "EL" else 12
        lb = LeaveBalance(
            id=f"lb-{uuid.uuid4().hex[:12]}",
            company_id=tenant.company_id,
            branch_id=tenant.branch_id,
            user_id=resolved_user_id,
            leave_year=leave_year,
            leave_type=payload.leave_type,
            entitled_days=entitled,
            used_days=0,
            pending_days=total_days,
            created_by=current_user.id,
        )
        db.add(lb)

    await db.commit()
    await db.refresh(request)
    return request


@router.patch("/leave/requests/{request_id}/decision")
async def decide_leave_request(
    request_id: str,
    payload: LeaveDecision,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    _require_manager(current_user)
    if payload.status not in {"APPROVED", "REJECTED"}:
        raise HTTPException(status_code=422, detail="Leave decision must be APPROVED or REJECTED.")
    request = (await db.execute(select(LeaveRequest).where(
        LeaveRequest.id == request_id,
        LeaveRequest.company_id == tenant.company_id,
        LeaveRequest.is_deleted == False,
    ))).scalar_one_or_none()
    if not request:
        raise HTTPException(status_code=404, detail="Leave request was not found in the active tenant.")
    if request.status != "PENDING":
        raise HTTPException(status_code=409, detail="Only pending leave requests can be decided.")

    # R-07: SELECT FOR UPDATE to prevent concurrent approval race condition.
    # Two managers approving the same leave simultaneously could both pass the
    # balance check and overdraw entitled_days. The row lock serializes access.
    leave_year = request.start_date.year
    lb = (await db.execute(
        select(LeaveBalance).where(
            LeaveBalance.company_id == tenant.company_id,
            LeaveBalance.user_id == request.user_id,
            LeaveBalance.leave_year == leave_year,
            LeaveBalance.leave_type == request.leave_type,
            LeaveBalance.is_deleted == False,
        ).with_for_update()
    )).scalar_one_or_none()

    if not lb:
        entitled = 15 if request.leave_type == "EL" else 12
        lb = LeaveBalance(
            id=f"lb-{uuid.uuid4().hex[:12]}",
            company_id=tenant.company_id,
            branch_id=tenant.branch_id,
            user_id=request.user_id,
            leave_year=leave_year,
            leave_type=request.leave_type,
            entitled_days=entitled,
            used_days=0,
            pending_days=0,
            created_by=current_user.id,
        )
        db.add(lb)

    if payload.status == "APPROVED":
        request.status = "APPROVED"
        lb.used_days = (lb.used_days or 0) + request.total_days
        if lb.pending_days and lb.pending_days >= request.total_days:
            lb.pending_days -= request.total_days
        else:
            lb.pending_days = 0
    elif payload.status == "REJECTED":
        request.status = "REJECTED"
        if lb.pending_days and lb.pending_days >= request.total_days:
            lb.pending_days -= request.total_days
        else:
            lb.pending_days = 0

    request.approver_id = current_user.id
    request.decision_reason = payload.decision_reason
    request.decided_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(request)
    return request


@router.get("/placements")
async def list_staff_placements(
    user_id: Optional[str] = Query(default=None),
    participant_id: Optional[str] = Query(default=None),
    active_only: bool = Query(default=False),
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    placement_user_ids = [user_id] if user_id else []
    if user_id:
        control_user = (await control_db.execute(select(User).where(
            User.id == user_id,
            User.company_id == tenant.company_id,
            User.is_deleted == False,
        ))).scalar_one_or_none()
        if control_user:
            local_user = (await db.execute(select(User).where(
                User.username == control_user.username,
                User.is_deleted == False,
            ))).scalar_one_or_none()
            if local_user and local_user.id not in placement_user_ids:
                placement_user_ids.append(local_user.id)

    stmt = select(StaffPlacementAssignment).where(
        StaffPlacementAssignment.company_id == tenant.company_id,
        StaffPlacementAssignment.is_deleted == False,
    )
    if user_id and participant_id:
        stmt = stmt.where(
            or_(
                StaffPlacementAssignment.staff_user_id.in_(placement_user_ids),
                StaffPlacementAssignment.participant_id == participant_id,
            )
        )
    elif user_id:
        stmt = stmt.where(StaffPlacementAssignment.staff_user_id.in_(placement_user_ids))
    elif participant_id:
        stmt = stmt.where(StaffPlacementAssignment.participant_id == participant_id)
    if active_only:
        today = date.today()
        stmt = stmt.where(
            StaffPlacementAssignment.status == "ACTIVE",
            StaffPlacementAssignment.effective_from <= today,
            (StaffPlacementAssignment.effective_to.is_(None) | (StaffPlacementAssignment.effective_to >= today)),
        )
    rows = (await db.execute(stmt.order_by(StaffPlacementAssignment.effective_from.desc()))).scalars().all()
    branch_ids = {row.internal_branch_id for row in rows if row.internal_branch_id}
    branches = (await db.execute(select(Branch).where(Branch.id.in_(branch_ids)))).scalars().all() if branch_ids else []
    branch_by_id = {branch.id: branch for branch in branches}
    # Phase C (v1454): Store entity retired; store_by_id mapping is empty
    store_by_id = {}
    placements = []
    for row in rows:
        payload = _placement_payload(row)
        branch = branch_by_id.get(row.internal_branch_id)
        if branch:
            payload["internal_branch_code"] = branch.code
            payload["internal_branch_name"] = branch.name
        store = store_by_id.get(row.internal_store_id)
        if store:
            payload["internal_store_code"] = store.code
            payload["internal_store_name"] = store.name
        placements.append(payload)
    return {"placements": placements, "total": len(rows)}


async def _create_placement_record(
    payload: StaffPlacementCreate,
    tenant: TenantContext,
    db: AsyncSession,
    current_user: User,
    placement_user_id: Optional[str] = None,
    placement_participant_id: Optional[str] = None,
) -> dict:
    if payload.effective_to and payload.effective_to < payload.effective_from:
        raise HTTPException(status_code=422, detail="Placement end date cannot be before its start date.")
    if payload.placement_type not in {"INTERNAL_BRANCH", "CUSTOMER_STORE", "THIRD_PARTY_STORE"}:
        raise HTTPException(status_code=422, detail="Unsupported placement type.")
    if payload.stock_model not in {"OUTRIGHT_SALE", "CONSIGNMENT", "STOCK_ON_APPROVAL"}:
        raise HTTPException(status_code=422, detail="Unsupported stock model.")

    location = None
    if payload.placement_type == "INTERNAL_BRANCH":
        if not payload.internal_branch_id:
            raise HTTPException(status_code=422, detail="Internal placements require a branch.")
        branch = (await db.execute(select(Branch).where(
            Branch.id == payload.internal_branch_id,
            Branch.company_id == tenant.company_id,
            Branch.is_deleted == False,
            Branch.is_active == True,
        ))).scalar_one_or_none()
        if not branch:
            raise HTTPException(status_code=404, detail="Internal branch was not found in the active company.")
    else:
        if not payload.host_customer_id or not payload.host_delivery_location_id:
            raise HTTPException(status_code=422, detail="Partner placements require a host customer and store code location.")
        location = (await db.execute(select(CustomerDeliveryLocation).where(
            CustomerDeliveryLocation.id == payload.host_delivery_location_id,
            CustomerDeliveryLocation.customer_id == payload.host_customer_id,
            CustomerDeliveryLocation.company_id == tenant.company_id,
            CustomerDeliveryLocation.status == "ACTIVE",
            CustomerDeliveryLocation.is_deleted == False,
        ))).scalar_one_or_none()
        if not location:
            raise HTTPException(status_code=404, detail="Active partner store code was not found for this customer.")

    loc_filter = (
        StaffPlacementAssignment.internal_branch_id == payload.internal_branch_id
        if payload.placement_type == "INTERNAL_BRANCH"
        else StaffPlacementAssignment.host_delivery_location_id == payload.host_delivery_location_id
    )
    identity_filter = (
        StaffPlacementAssignment.staff_user_id == placement_user_id
        if placement_user_id
        else StaffPlacementAssignment.participant_id == placement_participant_id
    )

    existing_at_store = (await db.execute(select(StaffPlacementAssignment).where(
        StaffPlacementAssignment.company_id == tenant.company_id,
        identity_filter,
        loc_filter,
        StaffPlacementAssignment.status.in_(("PENDING", "ACTIVE")),
        StaffPlacementAssignment.is_deleted == False,
    ))).scalar_one_or_none()
    if existing_at_store:
        raise HTTPException(status_code=409, detail="This salesperson already has a pending or active placement at this store location.")

    if payload.role_at_location == "STORE_MANAGER":
        existing_mgr = (await db.execute(select(StaffPlacementAssignment).where(
            StaffPlacementAssignment.company_id == tenant.company_id,
            loc_filter,
            StaffPlacementAssignment.role_at_location == "STORE_MANAGER",
            StaffPlacementAssignment.status == "ACTIVE",
            StaffPlacementAssignment.is_deleted == False,
        ))).scalar_one_or_none()
        if existing_mgr:
            raise HTTPException(status_code=409, detail="This store already has an active Store Manager. Reassign or close the existing manager first.")

    if payload.role_at_location == "PRIMARY_REPRESENTATIVE":
        existing_primary_rep = (await db.execute(select(StaffPlacementAssignment).where(
            StaffPlacementAssignment.company_id == tenant.company_id,
            loc_filter,
            StaffPlacementAssignment.role_at_location == "PRIMARY_REPRESENTATIVE",
            StaffPlacementAssignment.status == "ACTIVE",
            StaffPlacementAssignment.is_deleted == False,
        ))).scalar_one_or_none()
        if existing_primary_rep:
            raise HTTPException(status_code=409, detail="This partner store already has an active Primary Representative.")

    row = StaffPlacementAssignment(
        company_id=tenant.company_id,
        branch_id=payload.internal_branch_id if payload.placement_type == "INTERNAL_BRANCH" else tenant.branch_id,
        created_by=current_user.id,
        staff_user_id=placement_user_id,
        participant_id=placement_participant_id,
        placement_type=payload.placement_type,
        internal_branch_id=payload.internal_branch_id,
        internal_store_id=payload.internal_store_id,
        host_customer_id=payload.host_customer_id,
        host_delivery_location_id=payload.host_delivery_location_id,
        role_at_location=payload.role_at_location,
        stock_model=payload.stock_model,
        commission_program_id=payload.commission_program_id,
        effective_from=payload.effective_from,
        effective_to=payload.effective_to,
        status="PENDING",
    )
    for field, value in _location_snapshot(location).items():
        setattr(row, field, value)
    db.add(row)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(status_code=409, detail="This salesperson already has a pending or active placement.")
    await db.refresh(row)
    return _placement_payload(row)


@router.post("/users/{user_id}/placements", status_code=status.HTTP_201_CREATED)
async def create_staff_placement(
    user_id: str,
    payload: StaffPlacementCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    _require_manager(current_user)
    control_user = (await control_db.execute(select(User).where(
        User.id == user_id,
        User.company_id == tenant.company_id,
        User.is_deleted.is_(False),
    ))).scalar_one_or_none()
    if not control_user:
        raise HTTPException(status_code=404, detail="Staff identity was not found in the active company.")
    local_user = await _resolve_company_local_user(control_user, db, tenant)
    return await _create_placement_record(
        payload=payload,
        tenant=tenant,
        db=db,
        current_user=current_user,
        placement_user_id=local_user.id,
        placement_participant_id=payload.participant_id,
    )


@router.post("/personnel/{participant_id}/placements", status_code=status.HTTP_201_CREATED)
async def create_personnel_placement(
    participant_id: str,
    payload: StaffPlacementCreate,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Assign a login-less floor salesperson to an internal branch or partner store."""
    _require_manager(current_user)
    participant = (await db.execute(select(CommissionParticipant).where(
        CommissionParticipant.id == participant_id,
        CommissionParticipant.company_id == tenant.company_id,
        CommissionParticipant.is_deleted.is_(False),
    ))).scalar_one_or_none()
    if not participant:
        raise HTTPException(status_code=404, detail="Salesperson record was not found in the active company.")
    return await _create_placement_record(
        payload=payload,
        tenant=tenant,
        db=db,
        current_user=current_user,
        placement_user_id=getattr(participant, "user_id", None),
        placement_participant_id=participant.id,
    )


@router.patch("/placements/{placement_id}/decision")
async def decide_staff_placement(
    placement_id: str,
    payload: StaffPlacementDecision,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    _require_manager(current_user)
    if payload.status not in {"ACTIVE", "REJECTED", "CANCELLED"}:
        raise HTTPException(status_code=422, detail="Placement decision must be ACTIVE, REJECTED, or CANCELLED.")
    row = (await db.execute(select(StaffPlacementAssignment).where(
        StaffPlacementAssignment.id == placement_id,
        StaffPlacementAssignment.company_id == tenant.company_id,
        StaffPlacementAssignment.is_deleted == False,
    ))).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="Staff placement was not found in the active tenant.")
    if row.status != "PENDING":
        raise HTTPException(status_code=409, detail="Only pending staff placements can be decided.")
    row.status = payload.status
    row.approval_reason = payload.approval_reason
    row.approved_by = current_user.id
    row.approved_at = date.today()
    await db.commit()
    await db.refresh(row)
    return _placement_payload(row)


@router.post("/users/{user_id}/placements/reassign", status_code=status.HTTP_201_CREATED)
async def reassign_staff_placement(
    user_id: str,
    payload: StaffPlacementReassign,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Close the current placement and create a new pending placement atomically."""
    _require_manager(current_user)
    control_user = (await control_db.execute(select(User).where(
        User.id == user_id,
        User.company_id == tenant.company_id,
        User.is_deleted.is_(False),
    ))).scalar_one_or_none()
    if not control_user:
        raise HTTPException(status_code=404, detail="Staff identity was not found in the active company.")
    local_user = await _resolve_company_local_user(control_user, db, tenant)
    placement_user_ids = [user_id, local_user.id]

    old = (await db.execute(select(StaffPlacementAssignment).where(
        StaffPlacementAssignment.id == payload.current_placement_id,
        StaffPlacementAssignment.company_id == tenant.company_id,
        StaffPlacementAssignment.staff_user_id.in_(placement_user_ids),
        StaffPlacementAssignment.status == "ACTIVE",
        StaffPlacementAssignment.is_deleted == False,
    ))).scalar_one_or_none()
    if not old:
        raise HTTPException(status_code=404, detail="Active staff placement was not found in the active company.")
    if payload.effective_from <= old.effective_from:
        raise HTTPException(status_code=422, detail="The new placement must start after the current placement starts.")
    if payload.effective_to and payload.effective_to < payload.effective_from:
        raise HTTPException(status_code=422, detail="Placement end date cannot be before its start date.")
    if payload.placement_type not in {"INTERNAL_BRANCH", "CUSTOMER_STORE", "THIRD_PARTY_STORE"}:
        raise HTTPException(status_code=422, detail="Unsupported placement type.")
    if payload.stock_model not in {"OUTRIGHT_SALE", "CONSIGNMENT", "STOCK_ON_APPROVAL"}:
        raise HTTPException(status_code=422, detail="Unsupported stock model.")

    location = None
    if payload.placement_type == "INTERNAL_BRANCH":
        if not payload.internal_branch_id:
            raise HTTPException(status_code=422, detail="Internal placements require a branch.")
        branch = (await db.execute(select(Branch).where(
            Branch.id == payload.internal_branch_id,
            Branch.company_id == tenant.company_id,
            Branch.is_deleted == False,
            Branch.is_active == True,
        ))).scalar_one_or_none()
        if not branch:
            raise HTTPException(status_code=404, detail="Internal branch was not found in the active company.")
        # Phase C (v1454): Store entity retired; internal_store_id retained as optional legacy reference
    else:
        if not payload.host_customer_id or not payload.host_delivery_location_id:
            raise HTTPException(status_code=422, detail="Partner placements require a host customer and store code location.")
        location = (await db.execute(select(CustomerDeliveryLocation).where(
            CustomerDeliveryLocation.id == payload.host_delivery_location_id,
            CustomerDeliveryLocation.customer_id == payload.host_customer_id,
            CustomerDeliveryLocation.company_id == tenant.company_id,
            CustomerDeliveryLocation.status == "ACTIVE",
            CustomerDeliveryLocation.is_deleted == False,
        ))).scalar_one_or_none()
        if not location:
            raise HTTPException(status_code=404, detail="Active partner store code was not found for this customer.")

    old.effective_to = payload.effective_from - timedelta(days=1)
    old.status = "EXPIRED"
    old.updated_by = current_user.id
    new_row = StaffPlacementAssignment(
        company_id=tenant.company_id,
        branch_id=payload.internal_branch_id if payload.placement_type == "INTERNAL_BRANCH" else tenant.branch_id,
        created_by=current_user.id,
        staff_user_id=old.staff_user_id,
        placement_type=payload.placement_type,
        internal_branch_id=payload.internal_branch_id,
        internal_store_id=payload.internal_store_id,
        host_customer_id=payload.host_customer_id,
        host_delivery_location_id=payload.host_delivery_location_id,
        role_at_location=payload.role_at_location,
        stock_model=payload.stock_model,
        commission_program_id=payload.commission_program_id,
        effective_from=payload.effective_from,
        effective_to=payload.effective_to,
        status="PENDING",
    )
    for field, value in _location_snapshot(location).items():
        setattr(new_row, field, value)
    db.add(new_row)
    await db.commit()
    await db.refresh(new_row)
    return {"previous": _placement_payload(old), "replacement": _placement_payload(new_row)}


# ---------------------------------------------------------------------------
# Store Directory & Responsibility Visibility Endpoints
# ---------------------------------------------------------------------------

@router.get("/stores/directory")
async def list_store_directory(
    search: Optional[str] = Query(default=None),
    store_type: Optional[str] = Query(default="ALL"),  # ALL | INTERNAL_BRANCH | CUSTOMER_STORE
    status: Optional[str] = Query(default="ALL"),      # ALL | ACTIVE | INACTIVE
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=50, ge=1, le=500),
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """
    Unified Store Directory resolving internal company branches and customer retail stores.
    Displays Store Code, Store Name, Location, Status, Store Manager, Primary Rep,
    assigned staff count, and verified live physical attendance count.
    """
    today = date.today()

    # 1. Gather active placements for tenant
    placement_stmt = select(StaffPlacementAssignment).where(
        StaffPlacementAssignment.company_id == tenant.company_id,
        StaffPlacementAssignment.status == "ACTIVE",
        StaffPlacementAssignment.is_deleted == False,
        StaffPlacementAssignment.effective_from <= today,
        (StaffPlacementAssignment.effective_to.is_(None) | (StaffPlacementAssignment.effective_to >= today)),
    )
    active_placements = (await db.execute(placement_stmt)).scalars().all()

    # Resolve staff user details
    user_ids = {p.staff_user_id for p in active_placements if p.staff_user_id}
    users = (await control_db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all() if user_ids else []
    user_map = {u.id: u for u in users}

    # Resolve today's verified physical attendance
    att_stmt = select(AttendanceRecord).where(
        AttendanceRecord.company_id == tenant.company_id,
        AttendanceRecord.attendance_date == today,
        AttendanceRecord.status == "PRESENT",
        AttendanceRecord.check_out_at.is_(None),
        AttendanceRecord.is_deleted == False,
    )
    today_attendance = (await db.execute(att_stmt)).scalars().all()
    present_user_ids = {a.user_id for a in today_attendance if a.user_id}

    # Resolve active PSV party delivery locations
    psv_locs = (await db.execute(select(PSVParty.delivery_location_id).where(
        PSVParty.company_id == tenant.company_id,
        PSVParty.delivery_location_id.is_not(None),
    ))).scalars().all()
    psv_loc_set = set(psv_locs)

    # Index placements by branch_id and delivery_location_id
    placements_by_branch: dict[str, list[StaffPlacementAssignment]] = {}
    placements_by_location: dict[str, list[StaffPlacementAssignment]] = {}

    for p in active_placements:
        if p.internal_branch_id:
            placements_by_branch.setdefault(p.internal_branch_id, []).append(p)
        if p.host_delivery_location_id:
            placements_by_location.setdefault(p.host_delivery_location_id, []).append(p)

    def extract_role_user(placement_list: list[StaffPlacementAssignment], target_role: str):
        for pl in placement_list:
            if pl.role_at_location == target_role:
                usr = user_map.get(pl.staff_user_id)
                name_val = getattr(usr, "full_name", None) or getattr(usr, "display_name", None) or getattr(usr, "username", None) or (pl.staff_user_id or "Unknown")
                phone_val = getattr(usr, "mobile", "") or getattr(usr, "phone", "") or ""
                return {
                    "id": pl.staff_user_id,
                    "name": name_val,
                    "username": getattr(usr, "username", "") if usr else "",
                    "phone": phone_val,
                    "effective_from": pl.effective_from.isoformat() if pl.effective_from else "",
                }
        return None

    store_items = []

    # 2. Process Internal Branches
    if store_type in ("ALL", "INTERNAL_BRANCH"):
        b_stmt = select(Branch).where(
            Branch.company_id == tenant.company_id,
            Branch.is_deleted == False,
        )
        if status == "ACTIVE":
            b_stmt = b_stmt.where(Branch.is_active == True)
        elif status == "INACTIVE":
            b_stmt = b_stmt.where(Branch.is_active == False)
        branches = (await db.execute(b_stmt)).scalars().all()

        for b in branches:
            b_placements = placements_by_branch.get(b.id, [])
            b_user_ids = {p.staff_user_id for p in b_placements}
            present_cnt = len(b_user_ids & present_user_ids)
            mgr = extract_role_user(b_placements, "STORE_MANAGER")
            primary_rep = extract_role_user(b_placements, "PRIMARY_REPRESENTATIVE") or extract_role_user(b_placements, "SALES_REPRESENTATIVE")

            store_items.append({
                "id": f"INTERNAL_BRANCH:{b.id}",
                "canonical_id": b.id,
                "store_code": b.code,
                "store_name": b.name,
                "store_type": "INTERNAL_BRANCH",
                "host_id": tenant.company_id,
                "host_name": "Company Owned Store",
                "internal_branch_id": b.id,
                "delivery_location_id": None,
                "address": b.address or "",
                "city": b.city or "",
                "state": b.state or "",
                "pincode": b.pincode or "",
                "gstin": b.gstin or "",
                "phone": b.phone or "",
                "email": b.email or "",
                "status": "ACTIVE" if b.is_active else "INACTIVE",
                "store_manager": mgr,
                "primary_representative": primary_rep,
                "assigned_staff_count": len(b_user_ids),
                "verified_present_today_count": present_cnt,
                "psv_active": False,
            })

    # 3. Process Customer Partner Retail Stores
    if store_type in ("ALL", "CUSTOMER_STORE"):
        cdl_stmt = select(CustomerDeliveryLocation, Customer).join(
            Customer, CustomerDeliveryLocation.customer_id == Customer.id
        ).where(
            CustomerDeliveryLocation.company_id == tenant.company_id,
            CustomerDeliveryLocation.is_deleted == False,
        )
        if status == "ACTIVE":
            cdl_stmt = cdl_stmt.where(CustomerDeliveryLocation.status == "ACTIVE")
        elif status == "INACTIVE":
            cdl_stmt = cdl_stmt.where(CustomerDeliveryLocation.status == "INACTIVE")
        cdl_rows = (await db.execute(cdl_stmt)).all()

        for cdl, cust in cdl_rows:
            cdl_placements = placements_by_location.get(cdl.id, [])
            cdl_user_ids = {p.staff_user_id for p in cdl_placements}
            present_cnt = len(cdl_user_ids & present_user_ids)
            mgr = extract_role_user(cdl_placements, "STORE_MANAGER")
            primary_rep = extract_role_user(cdl_placements, "PRIMARY_REPRESENTATIVE") or extract_role_user(cdl_placements, "SALES_REPRESENTATIVE")

            store_items.append({
                "id": f"CUSTOMER_STORE:{cdl.id}",
                "canonical_id": cdl.id,
                "store_code": cdl.store_code,
                "store_name": cdl.location_name,
                "store_type": "CUSTOMER_STORE",
                "host_id": cust.id,
                "host_name": cust.name,
                "internal_branch_id": None,
                "delivery_location_id": cdl.id,
                "address": f"{cdl.address_line1 or ''} {cdl.address_line2 or ''}".strip(),
                "city": cdl.city or "",
                "state": cdl.state or "",
                "pincode": cdl.pincode or "",
                "gstin": cdl.gstin or "",
                "phone": cdl.phone or "",
                "email": cdl.email or "",
                "status": cdl.status,
                "store_manager": mgr,
                "primary_representative": primary_rep,
                "assigned_staff_count": len(cdl_user_ids),
                "verified_present_today_count": present_cnt,
                "psv_active": cdl.id in psv_loc_set,
            })

    # Search filter
    if search:
        q = search.lower().strip()
        store_items = [
            s for s in store_items
            if q in s["store_code"].lower()
            or q in s["store_name"].lower()
            or q in s["host_name"].lower()
            or q in s["city"].lower()
            or q in s["state"].lower()
            or (s["store_manager"] and q in s["store_manager"]["name"].lower())
            or (s["primary_representative"] and q in s["primary_representative"]["name"].lower())
        ]

    # Summary metrics
    total_stores = len(store_items)
    total_internal = sum(1 for s in store_items if s["store_type"] == "INTERNAL_BRANCH")
    total_partner = sum(1 for s in store_items if s["store_type"] == "CUSTOMER_STORE")
    total_staff = sum(s["assigned_staff_count"] for s in store_items)
    total_present = sum(s["verified_present_today_count"] for s in store_items)
    stores_with_manager = sum(1 for s in store_items if s["store_manager"] is not None)

    # Sort and paginate
    store_items.sort(key=lambda x: (x["store_type"], x["store_code"]))
    start_idx = (page - 1) * page_size
    paged_items = store_items[start_idx : start_idx + page_size]

    return {
        "items": paged_items,
        "total": total_stores,
        "page": page,
        "page_size": page_size,
        "summary": {
            "total_stores": total_stores,
            "total_internal_branches": total_internal,
            "total_partner_stores": total_partner,
            "stores_with_manager": stores_with_manager,
            "total_assigned_staff": total_staff,
            "total_verified_present_today": total_present,
        },
    }


@router.get("/stores/{store_code}/details")
async def get_store_details(
    store_code: str,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve full store details by Store Code or composite ID (internal branch or customer store)."""
    today = date.today()

    branch = None
    cdl_row = None

    if store_code.startswith("INTERNAL_BRANCH:"):
        target_bid = store_code.split(":", 1)[1]
        branch = (await db.execute(select(Branch).where(
            Branch.id == target_bid,
            Branch.company_id == tenant.company_id,
            Branch.is_deleted == False,
        ))).scalar_one_or_none()
    elif store_code.startswith("CUSTOMER_STORE:"):
        target_cid = store_code.split(":", 1)[1]
        cdl_row = (await db.execute(
            select(CustomerDeliveryLocation, Customer)
            .join(Customer, CustomerDeliveryLocation.customer_id == Customer.id)
            .where(
                CustomerDeliveryLocation.id == target_cid,
                CustomerDeliveryLocation.company_id == tenant.company_id,
                CustomerDeliveryLocation.is_deleted == False,
            )
        )).first()
    else:
        # Try Branch first by code
        branch = (await db.execute(select(Branch).where(
            Branch.code == store_code,
            Branch.company_id == tenant.company_id,
            Branch.is_deleted == False,
        ))).scalar_one_or_none()

        if not branch:
            cdl_row = (await db.execute(
                select(CustomerDeliveryLocation, Customer)
                .join(Customer, CustomerDeliveryLocation.customer_id == Customer.id)
                .where(
                    CustomerDeliveryLocation.store_code == store_code,
                    CustomerDeliveryLocation.company_id == tenant.company_id,
                    CustomerDeliveryLocation.is_deleted == False,
                )
            )).first()

    if branch:
        store_type = "INTERNAL_BRANCH"
        store_id = branch.id
        store_code_val = branch.code
        store_name = branch.name
        host_id = tenant.company_id
        host_name = "Company Owned Branch"
        address = branch.address or ""
        city = branch.city or ""
        state = branch.state or ""
        pincode = branch.pincode or ""
        gstin = branch.gstin or ""
        phone = branch.phone or ""
        email = branch.email or ""
        status_val = "ACTIVE" if branch.is_active else "INACTIVE"
        psv_active = False
        loc_filter = (StaffPlacementAssignment.internal_branch_id == branch.id)
    elif cdl_row:
        cdl, cust = cdl_row
        store_type = "CUSTOMER_STORE"
        store_id = cdl.id
        store_code_val = cdl.store_code
        store_name = cdl.location_name
        host_id = cust.id
        host_name = cust.name
        address = f"{cdl.address_line1 or ''} {cdl.address_line2 or ''}".strip()
        city = cdl.city or ""
        state = cdl.state or ""
        pincode = cdl.pincode or ""
        gstin = cdl.gstin or ""
        phone = cdl.phone or ""
        email = cdl.email or ""
        status_val = cdl.status
        loc_filter = (StaffPlacementAssignment.host_delivery_location_id == cdl.id)

        psv = (await db.execute(select(PSVParty).where(
            PSVParty.delivery_location_id == cdl.id,
            PSVParty.company_id == tenant.company_id,
        ))).scalar_one_or_none()
        psv_active = psv is not None
    else:
        raise HTTPException(status_code=404, detail=f"Store Code '{store_code}' not found in active company.")

    # Get active placements
    placements = (await db.execute(select(StaffPlacementAssignment).where(
        StaffPlacementAssignment.company_id == tenant.company_id,
        loc_filter,
        StaffPlacementAssignment.status == "ACTIVE",
        StaffPlacementAssignment.is_deleted == False,
        StaffPlacementAssignment.effective_from <= today,
        (StaffPlacementAssignment.effective_to.is_(None) | (StaffPlacementAssignment.effective_to >= today)),
    ))).scalars().all()

    user_ids = [p.staff_user_id for p in placements if p.staff_user_id]
    participant_ids = [p.participant_id for p in placements if getattr(p, "participant_id", None)]
    users = (await control_db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all() if user_ids else []
    user_map = {u.id: u for u in users}
    participants = (await db.execute(select(CommissionParticipant).where(CommissionParticipant.id.in_(participant_ids)))).scalars().all() if participant_ids else []
    participant_map = {part.id: part for part in participants}

    att_records = (await db.execute(select(AttendanceRecord).where(
        AttendanceRecord.company_id == tenant.company_id,
        AttendanceRecord.user_id.in_(user_ids),
        AttendanceRecord.attendance_date == today,
        AttendanceRecord.status == "PRESENT",
        AttendanceRecord.check_out_at.is_(None),
        AttendanceRecord.is_deleted == False,
    ))).scalars().all() if user_ids else []
    att_map = {a.user_id: a for a in att_records}

    roster = []
    store_manager = None
    primary_rep = None

    for p in placements:
        u = user_map.get(p.staff_user_id) if p.staff_user_id else None
        part = participant_map.get(getattr(p, "participant_id", None))
        att = att_map.get(p.staff_user_id) if p.staff_user_id else None
        name_val = (
            (getattr(u, "full_name", None) or getattr(u, "display_name", None) or getattr(u, "username", None))
            if u else (getattr(part, "person_name", None) if part else None)
        ) or (p.staff_user_id or getattr(p, "participant_id", None) or "Unknown")
        phone_val = (getattr(u, "mobile", "") or getattr(u, "phone", "") or "") if u else (getattr(part, "mobile", "") or "")
        entry = {
            "placement_id": p.id,
            "staff_user_id": p.staff_user_id,
            "participant_id": getattr(p, "participant_id", None),
            "name": name_val,
            "username": getattr(u, "username", "") if u else (getattr(part, "code", "") or ""),
            "phone": phone_val,
            "role_at_location": p.role_at_location or "Staff",
            "stock_model": p.stock_model,
            "effective_from": p.effective_from.isoformat() if p.effective_from else "",
            "effective_to": p.effective_to.isoformat() if p.effective_to else None,
            "verified_attendance": {
                "is_present": att is not None,
                "check_in_at": att.check_in_at.isoformat() if att and att.check_in_at else None,
                "status": att.status if att else "NOT_LOGGED",
            },
        }
        roster.append(entry)
        if p.role_at_location == "STORE_MANAGER" and not store_manager:
            store_manager = entry
        elif p.role_at_location == "PRIMARY_REPRESENTATIVE" and not primary_rep:
            primary_rep = entry

    return {
        "id": f"{store_type}:{store_id}",
        "canonical_id": store_id,
        "store_code": store_code_val,
        "store_name": store_name,
        "store_type": store_type,
        "host_id": host_id,
        "host_name": host_name,
        "address": address,
        "city": city,
        "state": state,
        "pincode": pincode,
        "gstin": gstin,
        "phone": phone,
        "email": email,
        "status": status_val,
        "psv_active": psv_active,
        "store_manager": store_manager,
        "primary_representative": primary_rep,
        "assigned_staff_count": len(roster),
        "verified_present_today_count": sum(1 for r in roster if r["verified_attendance"]["is_present"]),
        "active_roster": roster,
    }


@router.get("/stores/{store_code}/roster")
async def get_store_roster(
    store_code: str,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve current staff roster and verified today's attendance for a store."""
    details = await get_store_details(store_code, tenant, control_db, db, current_user)
    return {"store_code": store_code, "store_name": details["store_name"], "roster": details["active_roster"]}


@router.get("/stores/{store_code}/history")
async def get_store_placement_history(
    store_code: str,
    tenant: TenantContext = Depends(get_tenant_context),
    control_db: AsyncSession = Depends(get_db),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve historical staff placement timeline for a store code."""
    # Find matching branch or delivery location
    branch = (await db.execute(select(Branch).where(
        Branch.code == store_code,
        Branch.company_id == tenant.company_id,
        Branch.is_deleted == False,
    ))).scalar_one_or_none()

    if branch:
        loc_filter = (StaffPlacementAssignment.internal_branch_id == branch.id)
    else:
        cdl = (await db.execute(select(CustomerDeliveryLocation).where(
            CustomerDeliveryLocation.store_code == store_code,
            CustomerDeliveryLocation.company_id == tenant.company_id,
            CustomerDeliveryLocation.is_deleted == False,
        ))).scalar_one_or_none()
        if not cdl:
            raise HTTPException(status_code=404, detail=f"Store Code '{store_code}' not found.")
        loc_filter = (StaffPlacementAssignment.host_delivery_location_id == cdl.id)

    rows = (await db.execute(select(StaffPlacementAssignment).where(
        StaffPlacementAssignment.company_id == tenant.company_id,
        loc_filter,
        StaffPlacementAssignment.is_deleted == False,
    ).order_by(StaffPlacementAssignment.effective_from.desc()))).scalars().all()

    user_ids = {r.staff_user_id for r in rows if r.staff_user_id}
    users = (await control_db.execute(select(User).where(User.id.in_(user_ids)))).scalars().all() if user_ids else []
    user_map = {u.id: u for u in users}

    history = []
    for r in rows:
        u = user_map.get(r.staff_user_id)
        history.append({
            "id": r.id,
            "staff_user_id": r.staff_user_id,
            "staff_name": u.name if u else r.staff_user_id,
            "role_at_location": r.role_at_location,
            "stock_model": r.stock_model,
            "effective_from": r.effective_from.isoformat() if r.effective_from else "",
            "effective_to": r.effective_to.isoformat() if r.effective_to else None,
            "status": r.status,
            "approval_reason": r.approval_reason,
            "approved_at": r.approved_at.isoformat() if r.approved_at else None,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        })
    return {"store_code": store_code, "history": history, "total": len(history)}


@router.get("/stores/{store_code}/customers")
async def get_store_serviced_customers(
    store_code: str,
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    """Retrieve customers serviced by or mapped to a given Store Code."""
    # Find customers that have this store code as a delivery location
    cdls = (await db.execute(select(CustomerDeliveryLocation).where(
        CustomerDeliveryLocation.store_code == store_code,
        CustomerDeliveryLocation.company_id == tenant.company_id,
        CustomerDeliveryLocation.is_deleted == False,
    ))).scalars().all()

    customer_ids = {c.customer_id for c in cdls}
    if customer_ids:
        customers = (await db.execute(select(Customer).where(
            Customer.id.in_(customer_ids),
            Customer.company_id == tenant.company_id,
            Customer.is_deleted == False,
        ))).scalars().all()
    else:
        customers = []

    result = [
        {
            "id": c.id,
            "code": c.code,
            "name": c.name,
            "phone": c.phone,
            "email": c.email,
            "status": c.status,
            "credit_limit": float(c.credit_limit or 0),
            "outstanding": float(c.outstanding or 0),
        }
        for c in customers
    ]
    return {"store_code": store_code, "customers": result, "total": len(result)}
