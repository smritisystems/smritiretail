from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from ...api.deps import get_company_db, get_current_user, require_role
from ...models.article_profile import ArticleCreationProfile
from ...models.auth import User, UserRole
from ...schemas.article_profile import (
    ArticleProfileCreate,
    ArticleProfileResponse,
    ArticleProfileUpdate,
)

router = APIRouter()

_PROFILE_WRITERS = (
    UserRole.SYSADMIN,
    UserRole.ADMIN,
    UserRole.MANAGER,
    UserRole.STORE_MANAGER,
    UserRole.BRANCH_ADMIN,
    UserRole.INVENTORY_MANAGER,
    UserRole.PURCHASE_EXECUTIVE,
)


def _company_id(user: User) -> str:
    company_id = getattr(user, "company_id", None)
    if not company_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="A company-scoped user is required.")
    return str(company_id)


def _profile_query(company_id: str):
    return select(ArticleCreationProfile).where(
        ArticleCreationProfile.company_id == company_id,
        ArticleCreationProfile.is_deleted.is_(False),
    )


def _profile_response(profile: ArticleCreationProfile) -> ArticleProfileResponse:
    return ArticleProfileResponse.model_validate(profile)


async def _clear_default(db: AsyncSession, company_id: str, except_id: str | None = None) -> None:
    query = update(ArticleCreationProfile).where(
        ArticleCreationProfile.company_id == company_id,
        ArticleCreationProfile.is_default.is_(True),
        ArticleCreationProfile.is_deleted.is_(False),
    )
    if except_id:
        query = query.where(ArticleCreationProfile.id != except_id)
    await db.execute(query.values(is_default=False))


@router.get("", response_model=list[ArticleProfileResponse])
async def list_article_profiles(
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    company_id = _company_id(current_user)
    result = await db.scalars(
        _profile_query(company_id)
        .where(ArticleCreationProfile.is_active.is_(True))
        .order_by(ArticleCreationProfile.is_default.desc(), ArticleCreationProfile.name)
    )
    return [_profile_response(profile) for profile in result.all()]


@router.post(
    "",
    response_model=ArticleProfileResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_role(*_PROFILE_WRITERS))],
)
async def create_article_profile(
    req: ArticleProfileCreate,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    company_id = _company_id(current_user)
    values = req.model_dump()
    name = values.pop("name")
    values.pop("is_default")
    if req.is_default:
        await _clear_default(db, company_id)

    profile = ArticleCreationProfile(
        id=str(uuid4()),
        company_id=company_id,
        name=name,
        name_key=name.casefold(),
        is_default=req.is_default,
        created_by=current_user.username,
        **values,
    )
    db.add(profile)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A profile with that name already exists.") from exc
    await db.refresh(profile)
    return _profile_response(profile)


@router.put(
    "/{profile_id}",
    response_model=ArticleProfileResponse,
    dependencies=[Depends(require_role(*_PROFILE_WRITERS))],
)
async def update_article_profile(
    profile_id: str,
    req: ArticleProfileUpdate,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    company_id = _company_id(current_user)
    profile = await db.scalar(_profile_query(company_id).where(ArticleCreationProfile.id == profile_id))
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Article profile not found.")

    values = req.model_dump(exclude_unset=True)
    is_default = values.pop("is_default", None)
    if "name" in values:
        values["name_key"] = values["name"].casefold()
    if is_default:
        await _clear_default(db, company_id, except_id=profile.id)

    for field, value in values.items():
        setattr(profile, field, value)
    if is_default is not None:
        profile.is_default = is_default
    profile.updated_by = current_user.username
    profile.version = (profile.version or 1) + 1
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="A profile with that name already exists.") from exc
    await db.refresh(profile)
    return _profile_response(profile)


@router.delete(
    "/{profile_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(require_role(*_PROFILE_WRITERS))],
)
async def delete_article_profile(
    profile_id: str,
    db: AsyncSession = Depends(get_company_db),
    current_user: User = Depends(get_current_user),
):
    company_id = _company_id(current_user)
    profile = await db.scalar(_profile_query(company_id).where(ArticleCreationProfile.id == profile_id))
    if not profile:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Article profile not found.")

    profile.is_active = False
    profile.is_deleted = True
    profile.is_default = False
    profile.deleted_at = datetime.now(timezone.utc)
    profile.deleted_by = current_user.username
    profile.updated_by = current_user.username
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
