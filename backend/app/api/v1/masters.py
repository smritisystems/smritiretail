"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.17.0
Created      : 2026-07-12
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from typing import Any, List
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import get_company_db, get_current_user, require_role
from ...models.auth import User, UserRole
from ...services.master_router_svc import MasterRouterService, normalize_master_type as normalize_type

router = APIRouter()

__all__ = ["router", "normalize_type"]


@router.get("/{entity_type}")
async def list_masters(
    entity_type: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
) -> List[Any]:
    """List all master entities of a given type."""
    return await MasterRouterService.list_masters(entity_type, db, current_user)


@router.post(
    "/{entity_type}",
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def create_master(
    entity_type: str,
    payload: dict,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """Create a new organizational master entity record."""
    return await MasterRouterService.create_master(entity_type, payload, db, current_user)


@router.put(
    "/{entity_type}/{id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def update_master(
    entity_type: str,
    id: str,
    payload: dict,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """Update organizational master entity record details."""
    return await MasterRouterService.update_master(entity_type, id, payload, db, current_user)


@router.delete(
    "/{entity_type}/{id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_master(
    entity_type: str,
    id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
) -> Any:
    """Soft delete / Retire organizational master entity record."""
    return await MasterRouterService.delete_master(entity_type, id, db, current_user)
