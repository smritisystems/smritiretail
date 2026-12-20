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
"""

from dataclasses import dataclass
from typing import Optional, Union

from ..models.auth import UserRole


@dataclass(frozen=True)
class TenantContext:
    """Tenant & branch identity carried through authenticated FastAPI dependencies and core policy guards."""

    company_id: str
    branch_id: str
    role: Optional[Union[UserRole, str]] = None
    user_id: Optional[str] = None

    @property
    def tenant_id(self) -> str:
        return self.company_id
