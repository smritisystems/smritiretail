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

import uuid
import logging
from typing import Optional
from datetime import datetime, timezone, timedelta
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy.exc import IntegrityError

logger = logging.getLogger(__name__)
from fastapi import HTTPException
from ..models.auth import User, RefreshTokenBlacklist, UserRole
from ..models.tenant import Branch
from ..models.user_assignment import UserCompanyAssignment, UserBranchAssignment
from ..schemas.auth import LoginRequest, BootstrapRequest, TenantContextSwitchRequest
from ..core.security import (
    hash_password, verify_password, validate_password_strength,
    create_access_token, create_refresh_token, decode_token,
)
from ..core.config import settings


def _build_token_payload(user: User, company_id: str = None, branch_id: str = None) -> dict:
    """Build the common JWT payload for a given user."""
    return {
        "sub":        user.id,
        "username":   user.username,
        "role":       user.role.value,
        "company_id": company_id if company_id is not None else user.company_id,
        "branch_id":  branch_id if branch_id is not None else user.branch_id,
        "jti":        str(uuid.uuid4()),   # unique ID per token — used for blacklisting
    }


class AuthService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def resolve_company_default_branch(self, company_id: str) -> Branch:
        """Resolve the single active branch configured as the company's default."""
        branch_res = await self.db.execute(
            select(Branch).where(
                Branch.company_id == company_id,
                Branch.is_default.is_(True),
                Branch.is_active.is_(True),
                Branch.is_deleted.is_(False),
            )
        )
        branch = branch_res.scalars().first()
        if branch is None:
            raise HTTPException(
                status_code=409,
                detail=f"Company '{company_id}' has no active default branch. Configure one before continuing.",
            )
        return branch

    async def _resolve_token_expirations(
        self,
        company_id: Optional[str] = None,
        branch_id: Optional[str] = None,
    ) -> tuple[Optional[int], Optional[int]]:
        """
        Resolve tenant-specific access and refresh token expirations.
        Behavior:
        1. Parameter absent -> returns None (caller applies documented system defaults).
        2. Parameter exists and is valid -> returns parsed positive integer.
        3. Parameter exists but is invalid -> raises HTTPException(500, SMRITI-AUTH-CFG-001).
        4. Resolution fails unexpectedly -> logs error with context and raises HTTPException(500, SMRITI-AUTH-CFG-002).
        """
        from .system_parameter import SystemParameterService
        exp_min: Optional[int] = None
        exp_days: Optional[int] = None

        if not company_id:
            return exp_min, exp_days

        try:
            min_p = await SystemParameterService.resolve_parameter(
                db=self.db,
                param_code="SMRITI.AUTH.TOKEN_EXPIRE_MINUTES",
                company_id=company_id,
                branch_id=branch_id,
            )
            if min_p and min_p.effective_value is not None:
                try:
                    val_min = int(str(min_p.effective_value).strip())
                    if val_min <= 0:
                        raise ValueError(f"Value must be positive, got {val_min}")
                    exp_min = val_min
                except (ValueError, TypeError) as conv_err:
                    logger.error(
                        f"SMRITI-AUTH-CFG-001: Invalid security configuration for SMRITI.AUTH.TOKEN_EXPIRE_MINUTES: '{min_p.effective_value}'. Error: {conv_err}"
                    )
                    raise HTTPException(
                        status_code=500,
                        detail=f"SMRITI-AUTH-CFG-001: Invalid security configuration for SMRITI.AUTH.TOKEN_EXPIRE_MINUTES: '{min_p.effective_value}'. Must be a positive integer.",
                    )

            days_p = await SystemParameterService.resolve_parameter(
                db=self.db,
                param_code="SMRITI.AUTH.REFRESH_TOKEN_EXPIRE_DAYS",
                company_id=company_id,
                branch_id=branch_id,
            )
            if days_p and days_p.effective_value is not None:
                try:
                    val_days = int(str(days_p.effective_value).strip())
                    if val_days <= 0:
                        raise ValueError(f"Value must be positive, got {val_days}")
                    exp_days = val_days
                except (ValueError, TypeError) as conv_err:
                    logger.error(
                        f"SMRITI-AUTH-CFG-001: Invalid security configuration for SMRITI.AUTH.REFRESH_TOKEN_EXPIRE_DAYS: '{days_p.effective_value}'. Error: {conv_err}"
                    )
                    raise HTTPException(
                        status_code=500,
                        detail=f"SMRITI-AUTH-CFG-001: Invalid security configuration for SMRITI.AUTH.REFRESH_TOKEN_EXPIRE_DAYS: '{days_p.effective_value}'. Must be a positive integer.",
                    )

        except HTTPException:
            raise
        except Exception as e:
            logger.error(
                f"SMRITI-AUTH-CFG-002: Unexpected failure resolving security parameters for company='{company_id}', branch='{branch_id}': {e}",
                exc_info=True,
            )
            raise HTTPException(
                status_code=500,
                detail=f"SMRITI-AUTH-CFG-002: Security parameter resolution failed: {str(e)}",
            )

        return exp_min, exp_days

    # ------------------------------------------------------------------
    # Bootstrap — first-run SYSADMIN creation
    # ------------------------------------------------------------------
    async def bootstrap_admin(self, req: BootstrapRequest) -> User:
        """
        Create the global SYSADMIN account.
        Only succeeds when zero users exist in the database.
        """
        count_res = await self.db.execute(select(User))
        if count_res.scalars().first() is not None:
            raise HTTPException(
                status_code=403,
                detail="System already has registered users. Bootstrap is only allowed on a fresh installation."
            )

        validate_password_strength(req.password)
        admin = User(
            id=f"usr-{uuid.uuid4().hex[:6]}",
            username=req.username,
            email=req.email,
            mobile=req.mobile,
            hashed_password=hash_password(req.password),
            role=UserRole.SYSADMIN,
            is_active=True,
            is_deleted=False,
            company_id=None,   # SYSADMIN is global
            branch_id=None,
            status="PendingPasswordChange",
        )
        self.db.add(admin)
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()
            raise HTTPException(
                status_code=400,
                detail="A user with this username or email already exists."
            )
        await self.db.refresh(admin)
        return admin

    async def _resolve_tenant_details(
        self,
        company_id: Optional[str] = None,
        branch_id: Optional[str] = None,
    ) -> tuple[Optional[str], Optional[str], Optional[str], Optional[str]]:
        """Resolve company name, company code, branch name, branch code."""
        from ..models.tenant import Company, Branch
        comp_name = None
        comp_code = None
        br_name = None
        br_code = None

        if company_id:
            try:
                comp_res = await self.db.execute(
                    select(Company).where(
                        (Company.id == company_id) | (Company.company_code == company_id),
                        Company.is_deleted == False,
                    )
                )
                comp = comp_res.scalars().first()
                if comp:
                    comp_name = comp.name or comp.legal_name
                    comp_code = comp.company_code or comp.id
            except Exception as e:
                logger.warning(f"Notice: unable to query company details: {e}")

        if branch_id:
            try:
                br_res = await self.db.execute(
                    select(Branch).where(
                        (Branch.id == branch_id) | (Branch.code == branch_id),
                        Branch.is_deleted == False,
                    )
                )
                br = br_res.scalars().first()
                if br:
                    br_name = br.name
                    br_code = br.code or br.id
            except Exception as e:
                logger.warning(f"Notice: unable to query branch details: {e}")

        return comp_name, comp_code, br_name, br_code

    # ------------------------------------------------------------------
    # Login
    # ------------------------------------------------------------------
    async def login(self, req: LoginRequest) -> dict:
        """Authenticate the user and return access + refresh tokens."""
        uname = str(req.username).strip()
        alt_uname = uname[4:] if uname.startswith("usr_") else f"usr_{uname}"
        res = await self.db.execute(
            select(User).where(
                (User.username == uname) | (User.username == alt_uname) | (User.email == uname),
                User.is_deleted == False
            )
        )
        user = res.scalars().first()

        if not user or not user.is_active:
            raise HTTPException(
                status_code=401,
                detail="Incorrect username or password.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        locked_until = getattr(user, "locked_until", None)
        if locked_until is not None:
            if locked_until.tzinfo is None:
                locked_until = locked_until.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) < locked_until:
                raise HTTPException(
                    status_code=403,
                    detail="This user account is temporarily locked due to repeated failed sign-in attempts. Ask your store administrator to unlock it.",
                )

        if req.company_id is not None and user.company_id is not None and user.company_id != req.company_id:
            raise HTTPException(
                status_code=401,
                detail="Incorrect username or password.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        if not verify_password(req.password, user.hashed_password):
            attempts = int(getattr(user, "failed_login_attempts", 0) or 0) + 1
            user.failed_login_attempts = attempts
            if attempts >= 5:
                user.locked_until = datetime.now(timezone.utc) + timedelta(minutes=30)
                if getattr(self.db, "commit", None):
                    await self.db.commit()
                raise HTTPException(
                    status_code=403,
                    detail="Too many failed password attempts. This account is now locked for 30 minutes or until unlocked by an administrator.",
                )
            if getattr(self.db, "commit", None):
                await self.db.commit()
            raise HTTPException(
                status_code=401,
                detail="Incorrect username or password.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        if int(getattr(user, "failed_login_attempts", 0) or 0) > 0 or getattr(user, "locked_until", None) is not None:
            user.failed_login_attempts = 0
            user.locked_until = None
            if getattr(self.db, "commit", None):
                await self.db.commit()

        expires_at = getattr(user, "account_expires_at", None)
        if expires_at is not None:
            if expires_at.tzinfo is None:
                expires_at = expires_at.replace(tzinfo=timezone.utc)
            if datetime.now(timezone.utc) >= expires_at:
                raise HTTPException(
                    status_code=403,
                    detail="This user account has expired. Ask your store administrator to extend or reactivate access.",
                )

        # Resolve default company/branch from user_company_assignments for ALL roles.
        # SYSADMIN users have company_id=NULL on the User record by design (they are global),
        # but are assigned a default working company via user_company_assignments.
        # NOTE: The UserCompanyAssignment ORM model does not map branch_id (it exists in the
        # DB table but not in the SQLAlchemy model). We use a raw SQL query to retrieve both
        # company_id and branch_id in one shot to avoid silent None from unmapped attributes.
        resolved_company_id = user.company_id
        resolved_branch_id = user.branch_id

        if not resolved_company_id:
            try:
                from sqlalchemy import text as sa_text
                raw_res = await self.db.execute(
                    sa_text(
                        "SELECT company_id, branch_id FROM user_company_assignments "
                        "WHERE user_id = :uid AND is_default = true "
                        "AND is_deleted = false AND is_active = true LIMIT 1"
                    ),
                    {"uid": user.id},
                )
                row = raw_res.fetchone()
                if row:
                    resolved_company_id = row[0]
                    if row[1]:
                        resolved_branch_id = row[1]
            except Exception as e:
                logger.warning(f"Notice: unable to query user_company_assignments: {e}")

        if resolved_company_id:
            default_branch = await self.resolve_company_default_branch(resolved_company_id)
            resolved_branch_id = default_branch.id

        # For non-SYSADMIN users, company+branch must be resolved or login is rejected.
        # SYSADMIN users may operate without a company (global admin access).
        if user.role != UserRole.SYSADMIN and (not resolved_company_id or not resolved_branch_id):
            raise HTTPException(
                status_code=403,
                detail=(
                    "Your operator account is not assigned to a company and branch. "
                    "A SYSADMIN must assign tenant access before you can sign in."
                ),
            )


        if resolved_company_id and not user.company_id:
            user.company_id = resolved_company_id
        if resolved_branch_id and not user.branch_id:
            user.branch_id = resolved_branch_id

        exp_min, exp_days = await self._resolve_token_expirations(
            company_id=resolved_company_id,
            branch_id=resolved_branch_id,
        )

        payload = _build_token_payload(user, company_id=resolved_company_id, branch_id=resolved_branch_id)
        comp_name, comp_code, br_name, br_code = await self._resolve_tenant_details(
            company_id=resolved_company_id,
            branch_id=resolved_branch_id,
        )

        return {
            "access_token":  create_access_token(payload, expires_minutes=exp_min),
            "refresh_token": create_refresh_token(payload, expires_days=exp_days),
            "token_type":    "bearer",
            "role":          user.role,
            "company_id":    resolved_company_id,
            "company_code":  comp_code,
            "company_name":  comp_name,
            "branch_id":     resolved_branch_id,
            "branch_code":   br_code,
            "branch_name":   br_name,
            "password_reset_required": user.status == "PendingPasswordChange",
            "user":          user,
        }

    # ------------------------------------------------------------------
    # Switch Context (Multi-Company/Branch)
    # ------------------------------------------------------------------
    async def switch_context(self, user: User, req: TenantContextSwitchRequest) -> dict:
        """Dynamically switch active company/branch context and return updated tokens."""
        if user.role != UserRole.SYSADMIN:
            # Verify company assignment
            comp_res = await self.db.execute(
                select(UserCompanyAssignment).where(
                    UserCompanyAssignment.user_id == user.id,
                    UserCompanyAssignment.company_id == req.target_company_id,
                    UserCompanyAssignment.is_deleted == False,
                    UserCompanyAssignment.is_active == True,
                )
            )
            if not comp_res.scalars().first():
                raise HTTPException(
                    status_code=403,
                    detail="Access denied: You are not assigned to the specified target company.",
                )

        default_branch = await self.resolve_company_default_branch(req.target_company_id)
        if req.target_branch_id != default_branch.id:
            raise HTTPException(
                status_code=409,
                detail="Branch switching is disabled. Use the configured company default branch.",
            )
        target_branch_id = default_branch.id
        if user.role != UserRole.SYSADMIN:
            # Verify branch assignment
            br_res = await self.db.execute(
                select(UserBranchAssignment).where(
                    UserBranchAssignment.user_id == user.id,
                    UserBranchAssignment.branch_id == target_branch_id,
                    UserBranchAssignment.is_deleted == False,
                    UserBranchAssignment.is_active == True,
                )
            )
            if not br_res.scalars().first():
                raise HTTPException(
                    status_code=403,
                    detail="Access denied: You are not assigned to the specified target branch.",
                )

        exp_min, exp_days = await self._resolve_token_expirations(
            company_id=req.target_company_id,
            branch_id=target_branch_id,
        )

        payload = _build_token_payload(user, company_id=req.target_company_id, branch_id=target_branch_id)
        user.company_id = req.target_company_id
        user.branch_id = target_branch_id
        comp_name, comp_code, br_name, br_code = await self._resolve_tenant_details(
            company_id=req.target_company_id,
            branch_id=target_branch_id,
        )

        return {
            "access_token":  create_access_token(payload, expires_minutes=exp_min),
            "refresh_token": create_refresh_token(payload, expires_days=exp_days),
            "token_type":    "bearer",
            "role":          user.role,
            "company_id":    req.target_company_id,
            "company_code":  comp_code,
            "company_name":  comp_name,
            "branch_id":     target_branch_id,
            "branch_code":   br_code,
            "branch_name":   br_name,
            "password_reset_required": user.status == "PendingPasswordChange",
            "user":          user,
        }

    # ------------------------------------------------------------------
    # Refresh
    # ------------------------------------------------------------------
    async def refresh(self, refresh_token: str) -> dict:
        """Issue a new access token given a valid, non-blacklisted refresh token."""
        payload = decode_token(refresh_token)

        if payload.get("type") != "refresh":
            raise HTTPException(
                status_code=401,
                detail="Invalid token type. A refresh token is required.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        jti = payload.get("jti")
        if jti:
            blacklisted = await self.db.execute(
                select(RefreshTokenBlacklist).where(RefreshTokenBlacklist.token_jti == jti)
            )
            if blacklisted.scalars().first():
                raise HTTPException(
                    status_code=401,
                    detail="This session has been logged out. Please log in again.",
                    headers={"WWW-Authenticate": "Bearer"},
                )

        # Load user to ensure still active
        user_res = await self.db.execute(
            select(User).where(User.id == payload.get("sub"), User.is_deleted == False)
        )
        user = user_res.scalars().first()
        if not user or not user.is_active:
            raise HTTPException(
                status_code=401,
                detail="User account is no longer active.",
                headers={"WWW-Authenticate": "Bearer"},
            )

        exp_min, _ = await self._resolve_token_expirations(
            company_id=payload.get("company_id") or user.company_id,
            branch_id=payload.get("branch_id") or user.branch_id,
        )

        new_payload = _build_token_payload(user, company_id=payload.get("company_id"), branch_id=payload.get("branch_id"))
        return {
            "access_token": create_access_token(new_payload, expires_minutes=exp_min),
            "token_type":   "bearer",
        }

    # ------------------------------------------------------------------
    # Logout
    # ------------------------------------------------------------------
    async def logout(self, refresh_token: str, user_id: str) -> None:
        """Blacklist the refresh token so it cannot be used again."""
        payload = decode_token(refresh_token)
        jti = payload.get("jti") or str(uuid.uuid4())
        exp = payload.get("exp")
        expires_at = (
            datetime.fromtimestamp(exp, tz=timezone.utc)
            if exp
            else datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
        )

        entry = RefreshTokenBlacklist(
            token_jti=jti,
            user_id=user_id,
            expires_at=expires_at,
        )
        self.db.add(entry)
        try:
            await self.db.commit()
        except IntegrityError:
            await self.db.rollback()  # already blacklisted — idempotent

    # ------------------------------------------------------------------
    # Get current user by ID
    # ------------------------------------------------------------------
    async def get_user_by_id(self, user_id: str) -> User:
        res = await self.db.execute(
            select(User).where(User.id == user_id, User.is_deleted == False)
        )
        user = res.scalars().first()
        if not user or not user.is_active:
            raise HTTPException(
                status_code=401,
                detail="User account is inactive or does not exist.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        return user
