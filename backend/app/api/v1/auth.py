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

* Version    : 3.22.0
* Created    : 2026-07-11
* Modified   : 2026-08-13
* Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
* License    : Proprietary Commercial Software
"""

import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from ...api.deps import TenantContext, get_db, get_current_user, get_tenant_context
from ...services.auth import AuthService
from ...services.supervisor_override import (
    SUPERVISOR_OVERRIDE_TTL_SECONDS,
    SUPERVISOR_ROLES,
    clear_supervisor_pin_failures,
    create_supervisor_override_token,
    enforce_supervisor_pin_rate_limit,
    ensure_supervisor_not_locked,
    normalize_action_type,
    record_supervisor_pin_failure,
)
from ...core.config import is_trusted_request_origin, settings
from ...core.security import decode_token, verify_password
from ...schemas.auth import (
    LoginRequest, TokenResponse, AccessTokenResponse,
    RefreshRequest, BootstrapRequest, UserResponse, TenantContextSwitchRequest,
    SetCompanyDefaultBranchRequest,
    SupervisorPinVerifyRequest, SupervisorPinVerifyResponse,
)
from ...schemas.masters_tier2 import CompanyResponse, BranchResponse
from ...models.auth import User, UserRole
from ...models.tenant import Company, Branch
from ...models.company_registry import CompanyDatabaseRegistry
from ...models.user_assignment import UserCompanyAssignment, UserBranchAssignment

router = APIRouter()

COOKIE_TRANSPORT_HEADER = "x-auth-transport"


def _uses_cookie_transport(request: Request) -> bool:
    origin = request.headers.get("origin")
    return (
        request.headers.get(COOKIE_TRANSPORT_HEADER, "").lower() == "cookie"
        or is_trusted_request_origin(origin, request)
    )


def _cookie_secure(request: Optional[Request] = None) -> bool:
    if settings.ENVIRONMENT.strip().lower() in {"development", "test"}:
        return False
    if request is None:
        return True
    forwarded_proto = (request.headers.get("x-forwarded-proto") or "").split(",")[0].strip().lower()
    if forwarded_proto:
        return forwarded_proto == "https"
    origin = (request.headers.get("origin") or "").strip().lower()
    if origin.startswith("https://"):
        return True
    if origin.startswith("http://"):
        return False
    referer = (request.headers.get("referer") or "").strip().lower()
    if referer.startswith("https://"):
        return True
    if referer.startswith("http://"):
        return False
    return request.url.scheme == "https"


def _token_max_age(token: str) -> int:
    expires_at = decode_token(token).get("exp")
    return max(0, int(expires_at - time.time())) if expires_at else 0


def _set_auth_cookies(
    response: Response,
    tokens: dict,
    csrf_token: Optional[str] = None,
    request: Optional[Request] = None,
) -> None:
    secure = _cookie_secure(request)
    access_token = tokens.get("access_token")
    refresh_token = tokens.get("refresh_token")
    if access_token:
        response.set_cookie(
            "access_token",
            access_token,
            max_age=_token_max_age(access_token),
            path="/",
            secure=secure,
            httponly=True,
            samesite="lax",
        )
    if refresh_token:
        refresh_max_age = _token_max_age(refresh_token)
        response.set_cookie(
            "refresh_token",
            refresh_token,
            max_age=refresh_max_age,
            path="/",
            secure=secure,
            httponly=True,
            samesite="lax",
        )
        response.set_cookie(
            "csrf_token",
            csrf_token or secrets.token_urlsafe(32),
            max_age=refresh_max_age,
            path="/",
            secure=secure,
            httponly=False,
            samesite="lax",
        )


def _clear_auth_cookies(response: Response, request: Optional[Request] = None) -> None:
    secure = _cookie_secure(request)
    for name, httponly in (
        ("access_token", True),
        ("refresh_token", True),
        ("csrf_token", False),
        ("smriti_jwt_token", False),
        ("token", False),
    ):
        response.delete_cookie(
            name,
            path="/",
            secure=secure,
            httponly=httponly,
            samesite="lax",
        )


def _hide_auth_tokens(tokens: dict) -> dict:
    result = dict(tokens)
    result["access_token"] = None
    if "refresh_token" in result:
        result["refresh_token"] = None
    return result


@router.post("/bootstrap", response_model=UserResponse, status_code=201)
async def bootstrap_admin(
    req: BootstrapRequest,
    db: AsyncSession = Depends(get_db),
):
    """
    First-run endpoint. Creates the global SYSADMIN account.

    Only works when zero users exist. Returns 403 on all subsequent calls.
    No authentication required (cannot authenticate before the first user exists).
    """
    service = AuthService(db)
    user = await service.bootstrap_admin(req)
    return user


@router.post("/login", response_model=TokenResponse)
async def login(
    req: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
):
    """
    Authenticate with username + password.

    Browser clients opt into HttpOnly-cookie transport; API clients receive bearer tokens.
    """
    service = AuthService(db)
    tokens = await service.login(req)
    if _uses_cookie_transport(request):
        _set_auth_cookies(response, tokens, request=request)
        return _hide_auth_tokens(tokens)
    return tokens


@router.get("/tenants")
async def list_tenant_options(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Authenticated endpoint for tenant selection after login.
    Returns companies and branches that the current user may access,
    strictly filtered to companies having an active, READY database registry.
    """
    if current_user.role == UserRole.SYSADMIN:
        # SYSADMIN has access to all registered ready companies
        q_companies = (
            select(Company)
            .join(CompanyDatabaseRegistry, Company.id == CompanyDatabaseRegistry.company_id)
            .where(
                CompanyDatabaseRegistry.status == "READY",
                Company.is_active.is_(True),
                Company.is_deleted.is_(False),
            )
            .order_by(Company.name.asc())
        )
        companies = (await db.execute(q_companies)).scalars().all()
        ready_comp_ids = [c.id for c in companies]

        if ready_comp_ids:
            q_branches = (
                select(Branch)
                .where(
                    Branch.company_id.in_(ready_comp_ids),
                    Branch.is_active.is_(True),
                    Branch.is_deleted.is_(False),
                )
                .order_by(Branch.name.asc())
            )
            branches = (await db.execute(q_branches)).scalars().all()
        else:
            branches = []

    else:
        # Non-SYSADMIN: Check user_company_assignments first, fallback to user.company_id
        assigned_comp_res = await db.execute(
            select(UserCompanyAssignment.company_id).where(
                UserCompanyAssignment.user_id == current_user.id,
                UserCompanyAssignment.is_active.is_(True),
                UserCompanyAssignment.is_deleted.is_(False),
            )
        )
        assigned_comp_ids = list(assigned_comp_res.scalars().all())

        if not assigned_comp_ids and current_user.company_id:
            assigned_comp_ids = [current_user.company_id]

        if not assigned_comp_ids:
            return {"companies": [], "branches": []}

        # Filter assigned companies to only those with a READY database registry
        q_companies = (
            select(Company)
            .join(CompanyDatabaseRegistry, Company.id == CompanyDatabaseRegistry.company_id)
            .where(
                Company.id.in_(assigned_comp_ids),
                CompanyDatabaseRegistry.status == "READY",
                Company.is_active.is_(True),
                Company.is_deleted.is_(False),
            )
            .order_by(Company.name.asc())
        )
        companies = (await db.execute(q_companies)).scalars().all()
        ready_comp_ids = [c.id for c in companies]

        if not ready_comp_ids:
            return {"companies": [], "branches": []}

        # Check assigned branches
        assigned_br_res = await db.execute(
            select(UserBranchAssignment.branch_id).where(
                UserBranchAssignment.user_id == current_user.id,
                UserBranchAssignment.company_id.in_(ready_comp_ids),
                UserBranchAssignment.is_active.is_(True),
                UserBranchAssignment.is_deleted.is_(False),
            )
        )
        assigned_br_ids = list(assigned_br_res.scalars().all())

        if assigned_br_ids:
            q_branches = (
                select(Branch)
                .where(
                    Branch.id.in_(assigned_br_ids),
                    Branch.company_id.in_(ready_comp_ids),
                    Branch.is_default.is_(True),
                    Branch.is_active.is_(True),
                    Branch.is_deleted.is_(False),
                )
                .order_by(Branch.name.asc())
            )
        elif current_user.branch_id:
            q_branches = (
                select(Branch)
                .where(
                    Branch.id == current_user.branch_id,
                    Branch.company_id.in_(ready_comp_ids),
                    Branch.is_default.is_(True),
                    Branch.is_active.is_(True),
                    Branch.is_deleted.is_(False),
                )
                .order_by(Branch.name.asc())
            )
        else:
            q_branches = (
                select(Branch)
                .where(
                    Branch.company_id.in_(ready_comp_ids),
                    Branch.is_default.is_(True),
                    Branch.is_active.is_(True),
                    Branch.is_deleted.is_(False),
                )
                .order_by(Branch.name.asc())
            )
        branches = (await db.execute(q_branches)).scalars().all()

    return {
        "companies": [CompanyResponse.from_orm_model(c) for c in companies],
        "branches": [BranchResponse.from_orm_model(b) for b in branches],
    }


@router.put("/default-branch")
async def set_company_default_branch(
    req: SetCompanyDefaultBranchRequest,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Set the one active default branch for a company; only SYSADMIN may change it."""
    if current_user.role != UserRole.SYSADMIN:
        raise HTTPException(status_code=403, detail="Only a system administrator can change the company default branch.")

    company_res = await db.execute(
        select(Company).where(
            Company.id == req.company_id,
            Company.is_active.is_(True),
            Company.is_deleted.is_(False),
        ).with_for_update()
    )
    if company_res.scalars().first() is None:
        raise HTTPException(status_code=404, detail="Company not found or inactive.")

    branch_res = await db.execute(
        select(Branch).where(
            Branch.id == req.branch_id,
            Branch.company_id == req.company_id,
            Branch.is_active.is_(True),
            Branch.is_deleted.is_(False),
        )
    )
    branch = branch_res.scalars().first()
    if branch is None:
        raise HTTPException(status_code=404, detail="Branch not found or inactive for this company.")

    branches_res = await db.execute(
        select(Branch).where(Branch.company_id == req.company_id)
    )
    for company_branch in branches_res.scalars().all():
        company_branch.is_default = company_branch.id == branch.id

    await db.commit()
    return {
        "company_id": req.company_id,
        "branch_id": branch.id,
        "branch_code": branch.code,
        "branch_name": branch.name,
        "is_default": True,
    }



@router.post("/refresh", response_model=AccessTokenResponse)
async def refresh_token(
    request: Request,
    response: Response,
    req: Optional[RefreshRequest] = None,
    db: AsyncSession = Depends(get_db),
):
    """
    Exchange a valid refresh token for a new access token.

    Returns 401 if the refresh token is expired, tampered, or has been logged out.
    """
    service = AuthService(db)
    cookie_transport = _uses_cookie_transport(request)
    refresh_token = (req.refresh_token if req else None) or (
        request.cookies.get("refresh_token") if cookie_transport else None
    )
    if not refresh_token:
        if cookie_transport:
            error_response = JSONResponse(
                status_code=401,
                content={"detail": "A valid refresh token is required."},
            )
            _clear_auth_cookies(error_response, request=request)
            return error_response
        raise HTTPException(status_code=401, detail="A valid refresh token is required.")
    try:
        tokens = await service.refresh(refresh_token)
    except HTTPException as exc:
        if cookie_transport:
            error_response = JSONResponse(
                status_code=exc.status_code,
                content={"detail": exc.detail},
                headers=exc.headers,
            )
            _clear_auth_cookies(error_response, request=request)
            return error_response
        raise
    if cookie_transport:
        _set_auth_cookies(response, tokens, request.cookies.get("csrf_token"), request=request)
        return _hide_auth_tokens(tokens)
    return tokens


@router.post("/logout", status_code=200)
async def logout(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    req: Optional[RefreshRequest] = None,
    db: AsyncSession = Depends(get_db),
):
    """
    Invalidate the supplied refresh token.

    The access token will still work until it expires (max 60 min).
    Future refresh attempts with the blacklisted token will return 401.
    """
    service = AuthService(db)
    refresh_token = (req.refresh_token if req else None) or (
        request.cookies.get("refresh_token") if _uses_cookie_transport(request) else None
    )
    if refresh_token:
        await service.logout(refresh_token, current_user.id)
    if _uses_cookie_transport(request):
        _clear_auth_cookies(response, request=request)
    return {"message": "You have been logged out successfully."}


@router.post("/switch-context", response_model=TokenResponse)
async def switch_context(
    req: TenantContextSwitchRequest,
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Dynamically switch active company/branch context for multi-company users.

    Validates that the user has active assignments to the target company and branch,
    and returns updated JWT tokens scoped to the new tenant context.
    """
    service = AuthService(db)
    tokens = await service.switch_context(current_user, req)
    if _uses_cookie_transport(request):
        _set_auth_cookies(response, tokens, request.cookies.get("csrf_token"), request=request)
        return _hide_auth_tokens(tokens)
    return tokens


@router.get("/me", response_model=UserResponse)
async def get_me(
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """
    Return the current authenticated user's profile with authoritative corporate identity.
    """
    resp = UserResponse.model_validate(current_user)

    if current_user.company_id:
        try:
            comp_res = await db.execute(
                select(Company).where(
                    (Company.id == current_user.company_id) | (Company.company_code == current_user.company_id),
                    Company.is_deleted == False,
                )
            )
            comp = comp_res.scalars().first()
            if comp:
                resp.company_name = comp.name or comp.legal_name
                resp.company_code = comp.company_code or comp.id
        except Exception:
            pass

    if current_user.branch_id:
        try:
            br_res = await db.execute(
                select(Branch).where(
                    (Branch.id == current_user.branch_id) | (Branch.code == current_user.branch_id),
                    Branch.is_deleted == False,
                )
            )
            br = br_res.scalars().first()
            if br:
                resp.branch_name = br.name
                resp.branch_code = br.code or br.id
        except Exception:
            pass

    return resp


@router.post("/verify-supervisor-pin", response_model=SupervisorPinVerifyResponse)
async def verify_supervisor_pin(
    req: SupervisorPinVerifyRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
    tenant: TenantContext = Depends(get_tenant_context),
):
    """
    Verify Supervisor PIN for ProPOS real-time operational overrides
    (negative cash drawer pulls, line item price overrides, forced shift resets, excess variances).
    """
    uname = (req.username or "").strip()
    action_type = normalize_action_type(req.action_type)
    client_ip = request.client.host if request.client else "unknown"

    enforce_supervisor_pin_rate_limit(
        company_id=tenant.company_id,
        requester_user_id=current_user.id,
        client_ip=client_ip,
    )
    ensure_supervisor_not_locked(company_id=tenant.company_id, username=uname)

    q = select(User).where(
        (User.username.ilike(uname)) | (User.employee_id.ilike(uname)) | (User.employee_code.ilike(uname)),
        User.is_active.is_(True),
        User.is_deleted.is_(False),
    )
    res = await db.execute(q)
    user = res.scalars().first()

    if not user:
        _, locked_until = record_supervisor_pin_failure(tenant.company_id, uname)
        if locked_until is not None:
            ensure_supervisor_not_locked(tenant.company_id, uname, locked_until)
        return SupervisorPinVerifyResponse(
            verified=False,
            message="Supervisor account not found or inactive.",
        )

    # Check account expiration
    expires_at = getattr(user, "account_expires_at", None)
    if expires_at is not None:
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if datetime.now(timezone.utc) >= expires_at:
            return SupervisorPinVerifyResponse(
                verified=False,
                message="Supervisor account has expired.",
            )

    # Check DB-backed lockout as well as in-memory lockout
    ensure_supervisor_not_locked(
        company_id=tenant.company_id,
        username=uname,
        db_locked_until=getattr(user, "locked_until", None),
    )

    # Enforce company membership unless user is global SYSADMIN or explicitly assigned
    user_in_company = (
        user.company_id == tenant.company_id
        or (user.role == UserRole.SYSADMIN and user.company_id is None)
    )
    if not user_in_company:
        assign_res = await db.execute(
            select(UserCompanyAssignment.id).where(
                UserCompanyAssignment.user_id == user.id,
                UserCompanyAssignment.company_id == tenant.company_id,
                UserCompanyAssignment.is_active.is_(True),
                UserCompanyAssignment.is_deleted.is_(False),
            ).limit(1)
        )
        user_in_company = assign_res.scalar_one_or_none() is not None

    if not user_in_company:
        _, locked_until = record_supervisor_pin_failure(tenant.company_id, uname)
        if locked_until is not None:
            ensure_supervisor_not_locked(tenant.company_id, uname, locked_until)
        return SupervisorPinVerifyResponse(
            verified=False,
            message="Supervisor account is not assigned to this company.",
        )

    # Validate supervisor role
    if user.role not in SUPERVISOR_ROLES:
        _, locked_until = record_supervisor_pin_failure(tenant.company_id, uname)
        if locked_until is not None:
            ensure_supervisor_not_locked(tenant.company_id, uname, locked_until)
        return SupervisorPinVerifyResponse(
            verified=False,
            message="User does not have supervisor or manager privileges.",
        )

    # Verify PIN / credential against stored cryptographic hash (no hardcoded fallback)
    if not verify_password(req.pin, user.hashed_password):
        attempts, locked_until = record_supervisor_pin_failure(tenant.company_id, uname)
        if isinstance(db, AsyncSession):
            from ..services.supervisor_override import PIN_LOCKOUT_SECONDS, PIN_LOCKOUT_THRESHOLD
            lock_candidate = datetime.now(timezone.utc) + timedelta(seconds=PIN_LOCKOUT_SECONDS)
            upd = await db.execute(
                text(
                    "UPDATE users SET failed_login_attempts = COALESCE(failed_login_attempts, 0) + 1, "
                    "locked_until = CASE WHEN COALESCE(failed_login_attempts, 0) + 1 >= :thresh "
                    "THEN :lock_ts ELSE locked_until END "
                    "WHERE id = :uid RETURNING failed_login_attempts, locked_until"
                ),
                {"thresh": PIN_LOCKOUT_THRESHOLD, "lock_ts": lock_candidate, "uid": user.id},
            )
            row = upd.first()
            await db.commit()
            if row and row[1] is not None:
                locked_until = row[1]
        else:
            user.failed_login_attempts = max(int(getattr(user, "failed_login_attempts", 0) or 0) + 1, attempts)
            if locked_until is not None:
                user.locked_until = locked_until
            if getattr(db, "commit", None):
                await db.commit()
        if locked_until is not None:
            ensure_supervisor_not_locked(tenant.company_id, uname, locked_until)
        return SupervisorPinVerifyResponse(
            verified=False,
            message="Invalid Supervisor PIN.",
        )

    clear_supervisor_pin_failures(tenant.company_id, uname)
    if int(getattr(user, "failed_login_attempts", 0) or 0) > 0 or getattr(user, "locked_until", None) is not None:
        user.failed_login_attempts = 0
        user.locked_until = None
        if getattr(db, "commit", None):
            await db.commit()

    supervisor_id = user.employee_code or user.employee_id or user.id
    supervisor_name = user.full_name or user.display_name or user.username
    auth_token, _jti, _exp = create_supervisor_override_token(
        company_id=tenant.company_id,
        user_id=current_user.id,
        supervisor_user_id=user.id,
        supervisor_id=supervisor_id,
        supervisor_role=user.role.value,
        action_type=action_type,
        reference_id=req.reference_id,
        max_amount=req.max_amount,
        ttl_seconds=SUPERVISOR_OVERRIDE_TTL_SECONDS,
    )

    return SupervisorPinVerifyResponse(
        verified=True,
        supervisor_id=supervisor_id,
        supervisor_name=supervisor_name,
        action_type=action_type,
        auth_token=auth_token,
        authorized_at=datetime.now(timezone.utc).isoformat(),
        expires_in_seconds=SUPERVISOR_OVERRIDE_TTL_SECONDS,
        reason=req.reason or "Store Manager On-Duty Authorization",
    )
