import uuid

import pytest
from httpx import ASGITransport, AsyncClient

from app.api.deps import get_company_db, get_db
from app.core.security import create_access_token, hash_password
from app.main import app
from app.models.auth import User, UserRole
from app.models.tenant import Company
from app.tests.conftest import clear_db


@pytest.fixture(autouse=True)
async def override_database(db_session):
    await clear_db(db_session)

    async def _get_db():
        yield db_session

    app.dependency_overrides[get_db] = _get_db
    app.dependency_overrides[get_company_db] = _get_db
    try:
        yield
    finally:
        await clear_db(db_session)
        app.dependency_overrides.pop(get_db, None)
        app.dependency_overrides.pop(get_company_db, None)


async def _make_user(db_session, suffix: str, company_id: str) -> tuple[User, dict[str, str]]:
    company = Company(
        id=company_id,
        name=f"Profile Company {suffix}",
        gst_number=f"27ABC{suffix.upper():0<6}1Z5",
        is_active=True,
    )
    user = User(
        id=f"profile-user-{suffix}",
        username=f"profile_user_{suffix}",
        hashed_password=hash_password("Test@1234"),
        role=UserRole.PURCHASE_EXECUTIVE,
        is_active=True,
        is_deleted=False,
        company_id=company_id,
    )
    db_session.add_all([company, user])
    await db_session.commit()
    token = create_access_token({
        "sub": user.id,
        "username": user.username,
        "role": user.role.value,
        "company_id": company_id,
        "jti": str(uuid.uuid4()),
        "type": "access",
    })
    return user, {"Authorization": f"Bearer {token}"}


@pytest.mark.asyncio
async def test_article_profiles_crud_default_and_company_scope(db_session):
    suffix = uuid.uuid4().hex[:6]
    company_id = f"profile-company-{suffix}"
    _, headers = await _make_user(db_session, suffix, company_id)

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        first = await client.post("/api/v1/article-profiles", headers=headers, json={
            "name": "  Ladies   Sandal  ",
            "category": "Footwear",
            "brand": "House",
            "hsn_code": "640299",
            "gst_rate": 5,
            "uom": "PAIR",
            "size_scale_key": "FOOTWEAR_EU",
            "size_values": ["36", "37", "38"],
            "upper_material": "Synthetic",
            "mrp_markup_percent": 30,
            "mrp_margin_basis": "markup_on_cost",
            "is_default": True,
        })
        assert first.status_code == 201
        assert first.json()["name"] == "Ladies Sandal"
        assert first.json()["is_default"] is True

        second = await client.post("/api/v1/article-profiles", headers=headers, json={
            "name": "Men Formal",
            "gst_rate": 18,
            "uom": "PAIR",
            "is_default": True,
        })
        assert second.status_code == 201
        assert second.json()["is_default"] is True

        listed = await client.get("/api/v1/article-profiles", headers=headers)
        assert listed.status_code == 200
        profiles = listed.json()
        assert len(profiles) == 2
        assert next(profile for profile in profiles if profile["id"] == first.json()["id"])["is_default"] is False
        assert next(profile for profile in profiles if profile["id"] == second.json()["id"])["is_default"] is True

        updated = await client.put(
            f"/api/v1/article-profiles/{first.json()['id']}",
            headers=headers,
            json={"name": "Ladies Sandal", "is_default": True},
        )
        assert updated.status_code == 200
        assert updated.json()["is_default"] is True

        deleted = await client.delete(
            f"/api/v1/article-profiles/{second.json()['id']}",
            headers=headers,
        )
        assert deleted.status_code == 204
        listed_after_delete = await client.get("/api/v1/article-profiles", headers=headers)
        assert [profile["id"] for profile in listed_after_delete.json()] == [first.json()["id"]]


@pytest.mark.asyncio
async def test_article_profile_rejects_invalid_tax_and_duplicate_name(db_session):
    suffix = uuid.uuid4().hex[:6]
    _, headers = await _make_user(db_session, suffix, f"profile-company-{suffix}")

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        invalid_tax = await client.post("/api/v1/article-profiles", headers=headers, json={
            "name": "Invalid Tax",
            "gst_rate": 101,
        })
        assert invalid_tax.status_code == 422

        payload = {"name": "Kids Casual", "category": "Footwear"}
        first = await client.post("/api/v1/article-profiles", headers=headers, json=payload)
        duplicate = await client.post("/api/v1/article-profiles", headers=headers, json=payload)
        assert first.status_code == 201
        assert duplicate.status_code == 409
