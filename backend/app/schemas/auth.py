"""
Project      : SMRITI Retail OS
Repository   : SMRITIRetailNX
Organization : AITDL NETWORKS

Founders

* Pushpa Devi Jawahar Mallah
  * Founder & Chairperson
  * Phone: [REDACTED_PUBLIC_PII]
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

from decimal import Decimal
from typing import Optional
from pydantic import BaseModel, EmailStr, Field
from ..models.auth import UserRole


class LoginRequest(BaseModel):
    username: str
    password: str
    company_id: Optional[str] = None
    branch_id: Optional[str] = None


class UserResponse(BaseModel):
    id: str
    username: str
    email: Optional[str] = None
    mobile: Optional[str] = None
    role: UserRole
    is_active: bool
    status: str
    company_id: Optional[str] = None
    company_code: Optional[str] = None
    company_name: Optional[str] = None
    branch_id: Optional[str] = None
    branch_code: Optional[str] = None
    branch_name: Optional[str] = None
    password_reset_required: bool = False

    model_config = {"from_attributes": True}


class TokenResponse(BaseModel):
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    token_type: str = "bearer"
    role: UserRole
    company_id: Optional[str] = None
    company_code: Optional[str] = None
    company_name: Optional[str] = None
    branch_id: Optional[str] = None
    branch_code: Optional[str] = None
    branch_name: Optional[str] = None
    password_reset_required: bool = False
    user: Optional[UserResponse] = None


class AccessTokenResponse(BaseModel):
    """Returned by the refresh endpoint — new access token only."""
    access_token: Optional[str] = None
    token_type: str = "bearer"


class RefreshRequest(BaseModel):
    refresh_token: Optional[str] = None


class BootstrapRequest(BaseModel):
    """First-run: create the global SYSADMIN account."""
    username: str
    password: str
    email: Optional[str] = None
    mobile: Optional[str] = None


class TenantContextSwitchRequest(BaseModel):
    """Request model for dynamically switching company/branch context."""
    target_company_id: str
    target_branch_id: str


class SetCompanyDefaultBranchRequest(BaseModel):
    company_id: str
    branch_id: str


class SupervisorPinVerifyRequest(BaseModel):
    username: str = "manager"
    pin: str
    action_type: str
    reason: Optional[str] = "Store Manager On-Duty Authorization"
    reference_id: Optional[str] = None
    max_amount: Optional[Decimal] = Field(None, ge=0)


class SupervisorPinVerifyResponse(BaseModel):
    verified: bool
    supervisor_id: Optional[str] = None
    supervisor_name: Optional[str] = None
    action_type: Optional[str] = None
    auth_token: Optional[str] = None
    authorized_at: Optional[str] = None
    expires_in_seconds: Optional[int] = None
    reason: Optional[str] = None
    message: Optional[str] = None
