"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.35.0
Created      : 2026-09-18
Modified     : 2026-09-18
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import uuid
import pytest
from decimal import Decimal
from datetime import datetime, timezone
from sqlalchemy import select, delete
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker

from app.core.config import settings
from app.services.identity.engine import IdentityEngine
from app.services.identity.validator import IdentityValidator
from app.models.identity_registry import SmritiIdentityAllocationLog
from app.schemas.tenant import CompanyResponse, BranchResponse
from app.schemas.item_master import ItemResponse
from app.schemas.crm import CustomerResponse
from app.schemas.purchase import SupplierResponse


@pytest.fixture
def session_factory():
    engine = create_async_engine(settings.DATABASE_URL, pool_size=5, max_overflow=5)
    return async_sessionmaker(bind=engine, expire_on_commit=False)


@pytest.mark.asyncio
async def test_governed_identity_codes_format_and_sequence(session_factory):
    """
    Verify governed codes for all five entity types are valid and registry-backed:
    - ORG-CMP-... for companies
    - ORG-BRN-... for branches
    - MST-ITM-... for items
    - CRM-CUS-... for customers
    - PUR-SUP-... for suppliers
    """
    async with session_factory() as session:
        entity_types = {
            "COMPANY": "ORG-CMP-",
            "BRANCH": "ORG-BRN-",
            "ITEM": "MST-ITM-",
            "CUSTOMER": "CRM-CUS-",
            "SUPPLIER": "PUR-SUP-",
        }
        for entity_type, expected_prefix in entity_types.items():
            _, id_code = await IdentityEngine.generate_identity(
                session=session,
                entity_type=entity_type,
                purpose="PHASE_1_1_FORMAT_TEST",
                correlation_id=uuid.uuid4().hex,
            )
            assert id_code.startswith(expected_prefix), f"Unexpected {entity_type} code {id_code}"
            assert IdentityValidator.validate_syntax(id_code) is True
            assert await IdentityValidator.validate_identity_code(session, id_code) is True
        await session.commit()


@pytest.mark.asyncio
async def test_tier_1_governed_identity_code_resolution(session_factory):
    """
    Verify governed identity allocations resolve deterministically through Tier 1.
    """
    async with session_factory() as session:
        item_id, item_code = await IdentityEngine.generate_identity(
            session=session,
            entity_type="ITEM",
            purpose="PHASE_1_1_RESOLUTION_TEST",
            correlation_id=uuid.uuid4().hex,
        )

        res = await IdentityEngine.resolve_identifier(
            session=session,
            identifier=item_code,
        )
        assert res.found is True, f"Failed to resolve item by identity code {item_code}"
        assert res.canonical_id == item_id
        assert res.entity_type == "ITEM"
        assert res.resolution_tier in ["TIER_1_ALLOCATION_LOG", "TIER_1_IDENTITY_CODE"]

        company_id, company_code = await IdentityEngine.generate_identity(
            session=session,
            entity_type="COMPANY",
            purpose="PHASE_1_1_RESOLUTION_TEST",
            correlation_id=uuid.uuid4().hex,
        )

        res_cmp = await IdentityEngine.resolve_identifier(
            session=session,
            identifier=company_code,
        )
        assert res_cmp.found is True
        assert res_cmp.canonical_id == company_id
        assert res_cmp.entity_type == "COMPANY"
        await session.commit()


@pytest.mark.asyncio
async def test_tier_2_legacy_smrt_alias_resolution(session_factory):
    """
    Verify that historical SMRT legacy identifiers resolve through smriti_identity_alias to canonical entities.
    """
    async with session_factory() as session:
        alias_code = f"SMRT-SKU-{uuid.uuid4().hex[:12].upper()}"
        canonical_id = IdentityEngine.generate_technical_id()
        await IdentityEngine.register_alias(
            session=session,
            entity_type="ITEM",
            entity_id=canonical_id,
            alias_code=alias_code,
            alias_type="LEGACY_IMPORT",
            source_system="SMRT_LEGACY",
        )

        res = await IdentityEngine.resolve_identifier(
            session=session,
            identifier=alias_code,
        )
        assert res.found is True, f"Failed to resolve legacy alias {alias_code}"
        assert res.canonical_id == canonical_id
        assert res.entity_type == "ITEM"
        assert res.resolution_tier in ["TIER_2_ALIAS", "TIER_2_HISTORICAL_ALIAS"]
        await session.commit()


@pytest.mark.asyncio
async def test_entity_creation_lifecycle_allocates_governed_identity_code(session_factory):
    """
    Verify that allocating a new identity for an entity uses the numbering sequence and generates valid codes.
    """
    async with session_factory() as session:
        try:
            async with session.begin():
                # Allocate next item identity
                tech_id, id_code = await IdentityEngine.generate_identity(
                    session=session,
                    entity_type="ITEM",
                    purpose="PHASE_1_1_UNIT_TEST",
                    correlation_id="test_alloc_item_1",
                )

            assert len(tech_id) == 36
            assert id_code.startswith("MST-ITM-")
            assert IdentityValidator.validate_syntax(id_code) is True

            # Verify allocation logged
            alloc_res = await session.execute(
                select(SmritiIdentityAllocationLog).where(
                    SmritiIdentityAllocationLog.identity_code == id_code
                )
            )
            alloc = alloc_res.scalars().first()
            assert alloc is not None
            assert alloc.purpose == "PHASE_1_1_UNIT_TEST"
            assert alloc.canonical_id == tech_id
        finally:
            async with session_factory() as cleanup_session:
                async with cleanup_session.begin():
                    await cleanup_session.execute(
                        delete(SmritiIdentityAllocationLog).where(
                            SmritiIdentityAllocationLog.purpose == "PHASE_1_1_UNIT_TEST"
                        )
                    )


def test_pydantic_schema_serialization():
    """
    Verify that all 5 Pydantic response schemas serialize identity_code properly.
    """
    now = datetime.now(timezone.utc)

    # 1. CompanyResponse
    cmp_dto = CompanyResponse(
        id="cmp_test_123",
        uuid="0191f6e2-2a74-7221-a203-d34eefb5e43a",
        name="Test Retail Corp",
        identity_code="ORG-CMP-00000001",
        is_deleted=False,
        created_at=now,
        modified_at=now,
    )
    assert cmp_dto.identity_code == "ORG-CMP-00000001"
    assert cmp_dto.model_dump()["identity_code"] == "ORG-CMP-00000001"

    # 2. BranchResponse
    brn_dto = BranchResponse(
        id="brn_test_123",
        uuid="0191f6e2-2a74-7221-a203-d34eefb5e43a",
        company_id="cmp_test_123",
        name="Flagship Store",
        code="FLG01",
        identity_code="ORG-BRN-00000001",
        is_deleted=False,
        created_at=now,
        modified_at=now,
    )
    assert brn_dto.identity_code == "ORG-BRN-00000001"
    assert brn_dto.model_dump()["identity_code"] == "ORG-BRN-00000001"

    # 3. ItemResponse
    itm_dto = ItemResponse(
        id="itm_test_123",
        item_code="SKU-1001",
        item_name="Formal Linen Shirt",
        item_type="STANDARD",
        category="Apparel",
        tax_rate=5.0,
        primary_uom="PCS",
        mrp=1999.0,
        selling_price=1799.0,
        cost_price=900.0,
        is_batch_tracked=False,
        is_serial_tracked=False,
        status="ACTIVE",
        identity_code="MST-ITM-00000001",
    )
    assert itm_dto.identity_code == "MST-ITM-00000001"
    assert itm_dto.model_dump()["identity_code"] == "MST-ITM-00000001"

    # 4. CustomerResponse
    cus_dto = CustomerResponse(
        id="cus_test_123",
        name="Jane Doe",
        code="CUS-001",
        identity_code="CRM-CUS-00000001",
    )
    assert cus_dto.identity_code == "CRM-CUS-00000001"
    assert cus_dto.model_dump()["identity_code"] == "CRM-CUS-00000001"

    # 5. SupplierResponse
    sup_dto = SupplierResponse(
        id="sup_test_123",
        name="Apex Textiles Ltd",
        code="VEND-01",
        outstanding=Decimal("15000.00"),
        identity_code="PUR-SUP-00000001",
    )
    assert sup_dto.identity_code == "PUR-SUP-00000001"
    assert sup_dto.model_dump()["identity_code"] == "PUR-SUP-00000001"
