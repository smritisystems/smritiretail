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

@SmritiCapability(
    entity="item",
    capability="item.catalog",
    role="ADAPTER",
    canonicalOwner="src/components/itemMaster/ItemMasterWs.tsx"
)
"""

import uuid
from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..models.crm import Customer
from ..models.inventory import Product
from ..models.item_master import ItemPrice
from ..models.pricing import (
    CustomerPriceAssignment,
    CustomerPriceTier,
    ItemPriceRevision,
    PriceBook,
    SalesFactor,
)
from ..schemas.pricing import (
    CustomerPriceAssignmentCreateRequest,
    CustomerPriceTierResponse,
    PriceBookResponse,
    PriceRevisionResponse,
    SalesOrderPriceResolutionRequest,
    SalesOrderPriceResolutionResponse,
)
from ..schemas.sales_factor import SalesFactorDTO, SalesFactorUpsertRequest
from .customer_discount_policy import resolve_customer_discount_policy
from .pricing_engine import PricingEngine
from .system_parameter import SystemParameterService


def to_sales_factor_dto(f: SalesFactor) -> SalesFactorDTO:
    """Serialize a SalesFactor ORM row to SalesFactorDTO."""
    return SalesFactorDTO(
        id=f.id,
        code=f.code,
        description=f.description,
        factor_type=f.factor_type,
        factor_category=f.factor_category,
        customer_id=f.customer_id,
        price_group_code=f.price_group_code,
        applicable_categories=f.applicable_categories or [],
        applicable_brands=f.applicable_brands or [],
        computation_timing=f.computation_timing,
        computed_on=f.computed_on,
        rate_or_amount=f.rate_or_amount,
        value=float(f.value or 0.0),
        is_variable=bool(f.is_variable),
        min_bill_value=float(f.min_bill_value) if f.min_bill_value else None,
        max_bill_value=float(f.max_bill_value) if f.max_bill_value else None,
        valid_from=f.valid_from,
        valid_to=f.valid_to,
        applicable_days=f.applicable_days or [],
        is_active=bool(f.is_active),
        created_at=f.created_at.isoformat() if hasattr(f, "created_at") and f.created_at else None,
        updated_at=f.updated_at.isoformat() if hasattr(f, "updated_at") and f.updated_at else None,
    )


def to_revision_response(rev: ItemPriceRevision) -> PriceRevisionResponse:
    """Serialize an ItemPriceRevision ORM row (with preloaded relationships) to PriceRevisionResponse."""
    margin_pct = None
    if rev.revised_cost_price and rev.revised_selling_price > Decimal("0.00"):
        margin_pct = float(
            ((rev.revised_selling_price - rev.revised_cost_price) / rev.revised_selling_price)
            * Decimal("100.00")
        )

    loaded_item = rev.__dict__.get("item")
    loaded_variant = rev.__dict__.get("variant")
    loaded_price_book = rev.__dict__.get("price_book")

    item_code = getattr(loaded_item, "item_code", getattr(loaded_item, "code", None)) if loaded_item else None
    item_name = getattr(loaded_item, "item_name", getattr(loaded_item, "name", None)) if loaded_item else None
    variant_sku = getattr(loaded_variant, "variant_sku", getattr(loaded_variant, "sku", None)) if loaded_variant else None
    price_book_code = getattr(loaded_price_book, "code", None) if loaded_price_book else None

    meta = rev.__dict__.get("metadata_json") or getattr(rev, "metadata_json", {}) or {}
    prev_dp = (
        float(meta["previous_distributor_price"])
        if "previous_distributor_price" in meta and meta["previous_distributor_price"] is not None
        else None
    )
    rev_dp = (
        float(meta["revised_distributor_price"])
        if "revised_distributor_price" in meta and meta["revised_distributor_price"] is not None
        else None
    )

    return PriceRevisionResponse(
        id=rev.id,
        company_id=rev.company_id,
        branch_id=rev.branch_id,
        item_id=rev.item_id,
        variant_id=rev.variant_id,
        item_code=item_code,
        variant_sku=variant_sku,
        item_name=item_name,
        price_book_id=rev.price_book_id,
        price_book_code=price_book_code,
        currency=rev.currency,
        previous_mrp=float(rev.previous_mrp),
        revised_mrp=float(rev.revised_mrp),
        previous_selling_price=float(rev.previous_selling_price),
        revised_selling_price=float(rev.revised_selling_price),
        previous_distributor_price=prev_dp,
        revised_distributor_price=rev_dp,
        previous_cost_price=float(rev.previous_cost_price) if rev.previous_cost_price is not None else None,
        revised_cost_price=float(rev.revised_cost_price) if rev.revised_cost_price is not None else None,
        margin_pct=margin_pct,
        effective_from=rev.effective_from,
        effective_to=rev.effective_to,
        status=rev.status,
        reason_code=rev.reason_code,
        justification=rev.justification,
        approval_required=rev.approval_required,
        approval_request_id=rev.approval_request_id,
        approved_by=rev.approved_by,
        approved_at=rev.approved_at,
        rejection_reason=rev.rejection_reason,
        source=rev.source,
        batch_id=rev.batch_id,
        created_by=rev.created_by,
        created_at=rev.created_at,
    )


class PricingRouterService:
    """ORM persistence & query orchestration extracted from the pricing FastAPI router."""

    @staticmethod
    async def list_price_books(
        db: AsyncSession,
        company_id: str,
        status_filter: Optional[str] = None,
    ) -> List[PriceBookResponse]:
        stmt = select(PriceBook).where(
            PriceBook.company_id == company_id,
            PriceBook.is_deleted.is_(False),
        )
        if status_filter:
            stmt = stmt.where(PriceBook.status == status_filter.upper())
        books = (await db.execute(stmt)).scalars().all()
        return [
            PriceBookResponse(
                id=b.id,
                code=b.code,
                name=b.name,
                currency=b.currency,
                is_default=b.is_default,
                status=b.status,
                valid_from=b.valid_from,
                valid_to=b.valid_to,
                description=b.description,
            )
            for b in books
        ]

    @staticmethod
    async def list_customer_tiers(
        db: AsyncSession,
        company_id: str,
    ) -> List[CustomerPriceTierResponse]:
        stmt = select(CustomerPriceTier).where(
            CustomerPriceTier.company_id == company_id,
            CustomerPriceTier.is_deleted.is_(False),
        )
        tiers = (await db.execute(stmt)).scalars().all()
        return [
            CustomerPriceTierResponse(
                id=t.id,
                code=t.code,
                name=t.name,
                price_book_id=t.price_book_id,
                discount_percentage=float(t.discount_percentage),
                description=t.description,
            )
            for t in tiers
        ]

    @staticmethod
    async def assign_customer_price_tier(
        db: AsyncSession,
        company_id: str,
        user_id: str,
        req: CustomerPriceAssignmentCreateRequest,
    ) -> CustomerPriceAssignment:
        customer = (
            await db.execute(
                select(Customer).where(
                    Customer.id == req.customer_id,
                    Customer.company_id == company_id,
                    Customer.is_deleted.is_(False),
                )
            )
        ).scalar_one_or_none()
        tier = (
            await db.execute(
                select(CustomerPriceTier).where(
                    CustomerPriceTier.id == req.price_tier_id,
                    CustomerPriceTier.company_id == company_id,
                    CustomerPriceTier.is_deleted.is_(False),
                )
            )
        ).scalar_one_or_none()
        if not customer or not tier:
            raise HTTPException(status_code=404, detail="Customer or price tier not found for this company.")

        assignment = (
            await db.execute(
                select(CustomerPriceAssignment).where(
                    CustomerPriceAssignment.customer_id == req.customer_id,
                    CustomerPriceAssignment.is_deleted.is_(False),
                )
            )
        ).scalar_one_or_none()
        if assignment:
            assignment.price_tier_id = req.price_tier_id
            assignment.valid_from = req.valid_from
            assignment.valid_to = req.valid_to
            assignment.notes = req.notes
            assignment.status = "ACTIVE"
            assignment.modified_at = datetime.now(timezone.utc)
        else:
            assignment = CustomerPriceAssignment(
                id=f"cpa-{uuid.uuid4().hex[:10]}",
                customer_id=req.customer_id,
                price_tier_id=req.price_tier_id,
                valid_from=req.valid_from,
                valid_to=req.valid_to,
                notes=req.notes,
                status="ACTIVE",
                company_id=company_id,
                created_by=user_id,
            )
            db.add(assignment)
        await db.commit()
        await db.refresh(assignment)
        return assignment

    @staticmethod
    async def resolve_sales_order_price(
        db: AsyncSession,
        company_id: str,
        req: SalesOrderPriceResolutionRequest,
    ) -> SalesOrderPriceResolutionResponse:
        customer = None
        if req.customer_id:
            customer = (
                await db.execute(
                    select(Customer).where(
                        Customer.id == req.customer_id,
                        Customer.company_id == company_id,
                        Customer.is_deleted.is_(False),
                    )
                )
            ).scalars().first()
            if not customer:
                raise HTTPException(status_code=404, detail="Selected customer was not found in the active company.")

        async def parameter_value(code: str, default: Any) -> Any:
            parameter = await SystemParameterService.resolve_parameter(
                db=db,
                param_code=code,
                company_id=company_id,
            )
            return parameter.effective_value if parameter else default

        fallback_level = str(await parameter_value("SMRITI.SALES_ORDER.ZERO_RATE_FALLBACK", "MRP")).strip().upper()
        if fallback_level not in {"MRP", "SELLING_PRICE", "WHOLESALE_PRICE", "NONE"}:
            fallback_level = "MRP"

        customer_basis = str(getattr(customer, "pricing_basis", "") or "").strip().upper()
        if customer_basis == "MRP":
            pricing_level = "MRP"
        elif customer_basis == "RATE":
            pricing_level = "SELLING_PRICE"
        elif customer_basis in {"MRP", "SELLING_PRICE", "WHOLESALE_PRICE", "PRICE_BOOK"}:
            pricing_level = customer_basis
        else:
            pricing_level = fallback_level

        tier_code = None
        if customer:
            now = datetime.now(timezone.utc)
            assignment_row = (
                await db.execute(
                    select(CustomerPriceAssignment, CustomerPriceTier)
                    .join(CustomerPriceTier, CustomerPriceAssignment.price_tier_id == CustomerPriceTier.id)
                    .where(
                        CustomerPriceAssignment.customer_id == customer.id,
                        CustomerPriceAssignment.company_id == company_id,
                        CustomerPriceAssignment.status == "ACTIVE",
                        CustomerPriceAssignment.is_deleted.is_(False),
                        CustomerPriceTier.company_id == company_id,
                        CustomerPriceTier.is_active.is_(True),
                        CustomerPriceTier.is_deleted.is_(False),
                    )
                )
            ).first()
            if assignment_row:
                assignment, tier = assignment_row
                if (assignment.valid_from is None or assignment.valid_from <= now) and (
                    assignment.valid_to is None or assignment.valid_to >= now
                ):
                    tier_code = tier.code

        resolved = await PricingEngine.calculate_effective_price(
            session=db,
            item_id=req.item_id,
            variant_id=req.variant_id,
            quantity=Decimal(str(req.quantity)),
            customer_tier_code=tier_code,
            company_id=company_id,
        )

        wholesale_price = Decimal("0.00")
        if req.variant_id:
            item_price = (
                await db.execute(
                    select(ItemPrice).where(
                        ItemPrice.item_variant_id == req.variant_id,
                        ItemPrice.company_id == company_id,
                        ItemPrice.is_active.is_(True),
                    )
                )
            ).scalars().first()
            if item_price and item_price.wholesale_price is not None:
                wholesale_price = Decimal(str(item_price.wholesale_price))

        price_by_level = {
            "MRP": Decimal(str(resolved["base_mrp"])),
            "SELLING_PRICE": Decimal(str(resolved["effective_unit_price"])),
            "WHOLESALE_PRICE": wholesale_price,
            "PRICE_BOOK": Decimal(str(resolved["effective_unit_price"])),
        }
        rate = price_by_level.get(pricing_level, Decimal("0.00"))
        fallback_applied = False
        warning = None
        if rate <= 0 and fallback_level != "NONE" and fallback_level != pricing_level:
            fallback_rate = price_by_level.get(fallback_level, Decimal("0.00"))
            if fallback_rate > 0:
                rate = fallback_rate
                fallback_applied = True
                warning = (
                    f"{pricing_level.replace('_', ' ').title()} price is missing; "
                    f"using configured {fallback_level.replace('_', ' ').title()} fallback."
                )
        if rate <= 0:
            warning = f"No usable price is configured for this item at the {pricing_level.replace('_', ' ')} level."

        discount_percent = Decimal(str(await parameter_value("SMRITI.SALES_ORDER.DEFAULT_DISCOUNT_PCT", 0) or 0))
        discount_source = "SYSTEM_PARAMETER" if discount_percent > 0 else "NONE"
        if customer:
            discount_policy = await resolve_customer_discount_policy(
                db,
                customer.id,
                company_id,
                getattr(customer, "branch_id", None),
            )
            if discount_policy.contractual_discount_percent > 0:
                discount_percent = discount_policy.contractual_discount_percent
                discount_source = "CUSTOMER_PROFILE"
            elif discount_percent > 0:
                if discount_policy.can_receive_discount:
                    discount_percent = min(discount_percent, discount_policy.max_discount_percent)
                else:
                    discount_percent = Decimal("0.00")
                    discount_source = "NONE"

        discount_percent = max(Decimal("0.00"), min(discount_percent, Decimal("100.00")))
        allow_discount_override = bool(await parameter_value("SMRITI.SALES_ORDER.ALLOW_DISCOUNT_OVERRIDE", True))
        allow_rate_override = bool(await parameter_value("AllowRateAlterInBill", True))

        stock_query = select(Product).where(
            Product.company_id == company_id,
            Product.is_deleted.is_(False),
        )
        if req.product_id:
            stock_query = stock_query.where(Product.id == req.product_id)
        elif req.variant_id:
            stock_query = stock_query.where(Product.item_variant_id == req.variant_id)
        else:
            stock_query = stock_query.where(or_(Product.id == req.item_id, Product.item_id == req.item_id))

        stock_product = (await db.execute(stock_query)).scalars().first()
        if stock_product and (
            (stock_product.item_id and stock_product.item_id != req.item_id)
            or (req.variant_id and stock_product.item_variant_id and stock_product.item_variant_id != req.variant_id)
        ):
            raise HTTPException(status_code=400, detail="Selected product does not match the requested item or variant.")

        available_stock = (
            max(0.0, float(stock_product.stock or 0) - float(stock_product.reserved_stock or 0))
            if stock_product
            else None
        )

        return SalesOrderPriceResolutionResponse(
            effective_unit_price=float(rate),
            pricing_level=pricing_level,
            pricing_source=fallback_level if fallback_applied else resolved["pricing_source"],
            fallback_applied=fallback_applied,
            warning=warning,
            default_discount_percent=float(discount_percent),
            discount_source=discount_source,
            allow_discount_override=allow_discount_override,
            allow_rate_override=allow_rate_override,
            available_stock=available_stock,
        )

    @staticmethod
    async def list_sales_factors(
        db: AsyncSession,
        is_active: Optional[bool],
        price_group_code: Optional[str],
        factor_type: Optional[str],
    ) -> List[SalesFactorDTO]:
        stmt = select(SalesFactor)
        if is_active is not None:
            stmt = stmt.where(SalesFactor.is_active == is_active)
        if factor_type:
            stmt = stmt.where(SalesFactor.factor_type == factor_type)
        if price_group_code:
            stmt = stmt.where(
                (SalesFactor.price_group_code == price_group_code)
                | (SalesFactor.factor_category == "ALL_CUSTOMERS")
            )
        factors = (await db.execute(stmt)).scalars().all()
        return [to_sales_factor_dto(f) for f in factors]

    @staticmethod
    async def upsert_sales_factor(
        db: AsyncSession,
        company_id: str,
        user_id: str,
        req: SalesFactorUpsertRequest,
    ) -> SalesFactorDTO:
        factor = None
        if req.id:
            factor = (await db.execute(select(SalesFactor).where(SalesFactor.id == req.id))).scalars().first()
        if not factor:
            factor = (await db.execute(select(SalesFactor).where(SalesFactor.code == req.code))).scalars().first()

        val_dec = Decimal(str(req.value or 0.0))
        min_b = Decimal(str(req.min_bill_value)) if req.min_bill_value is not None else None
        max_b = Decimal(str(req.max_bill_value)) if req.max_bill_value is not None else None

        if not factor:
            factor = SalesFactor(
                id=req.id or f"sf_{uuid.uuid4().hex[:12]}",
                company_id=company_id,
                code=req.code,
                description=req.description,
                factor_type=req.factor_type,
                factor_category=req.factor_category,
                customer_id=req.customer_id,
                price_group_code=req.price_group_code,
                applicable_categories=req.applicable_categories,
                applicable_brands=req.applicable_brands,
                computation_timing=req.computation_timing,
                computed_on=req.computed_on,
                rate_or_amount=req.rate_or_amount,
                value=val_dec,
                is_variable=req.is_variable,
                min_bill_value=min_b,
                max_bill_value=max_b,
                valid_from=req.valid_from,
                valid_to=req.valid_to,
                applicable_days=req.applicable_days,
                is_active=req.is_active,
                created_by=user_id,
            )
            db.add(factor)
        else:
            factor.description = req.description
            factor.factor_type = req.factor_type
            factor.factor_category = req.factor_category
            factor.customer_id = req.customer_id
            factor.price_group_code = req.price_group_code
            factor.applicable_categories = req.applicable_categories
            factor.applicable_brands = req.applicable_brands
            factor.computation_timing = req.computation_timing
            factor.computed_on = req.computed_on
            factor.rate_or_amount = req.rate_or_amount
            factor.value = val_dec
            factor.is_variable = req.is_variable
            factor.min_bill_value = min_b
            factor.max_bill_value = max_b
            factor.valid_from = req.valid_from
            factor.valid_to = req.valid_to
            factor.applicable_days = req.applicable_days
            factor.is_active = req.is_active

        await db.commit()
        await db.refresh(factor)
        return to_sales_factor_dto(factor)

    @staticmethod
    async def delete_sales_factor(db: AsyncSession, factor_id: str) -> Dict[str, Any]:
        factor = (await db.execute(select(SalesFactor).where(SalesFactor.id == factor_id))).scalars().first()
        if not factor:
            factor = (await db.execute(select(SalesFactor).where(SalesFactor.code == factor_id))).scalars().first()
        if not factor:
            raise HTTPException(status_code=404, detail="Sales factor not found.")

        factor.is_active = False
        await db.commit()
        return {"status": "SUCCESS", "success": True, "message": f"Sales factor {factor_id} deactivated."}

    @staticmethod
    async def list_price_revisions(
        db: AsyncSession,
        company_id: str,
        variant_id: Optional[str],
        item_id: Optional[str],
        status_filter: Optional[str],
        price_book_id: Optional[str],
        limit: int,
        offset: int,
    ) -> List[PriceRevisionResponse]:
        stmt = (
            select(ItemPriceRevision)
            .where(
                ItemPriceRevision.company_id == company_id,
                ItemPriceRevision.is_deleted.is_(False),
            )
            .options(
                selectinload(ItemPriceRevision.item),
                selectinload(ItemPriceRevision.variant),
                selectinload(ItemPriceRevision.price_book),
            )
        )
        if variant_id:
            stmt = stmt.where(ItemPriceRevision.variant_id == variant_id)
        if item_id:
            stmt = stmt.where(ItemPriceRevision.item_id == item_id)
        if status_filter:
            stmt = stmt.where(ItemPriceRevision.status == status_filter.upper())
        if price_book_id:
            stmt = stmt.where(ItemPriceRevision.price_book_id == price_book_id)

        stmt = stmt.order_by(ItemPriceRevision.created_at.desc()).limit(limit).offset(offset)
        revisions = (await db.execute(stmt)).scalars().all()
        return [to_revision_response(r) for r in revisions]

    @staticmethod
    async def get_price_revision_detail(
        db: AsyncSession,
        company_id: str,
        revision_id: str,
    ) -> PriceRevisionResponse:
        stmt = (
            select(ItemPriceRevision)
            .where(
                ItemPriceRevision.id == revision_id,
                ItemPriceRevision.company_id == company_id,
                ItemPriceRevision.is_deleted.is_(False),
            )
            .options(
                selectinload(ItemPriceRevision.item),
                selectinload(ItemPriceRevision.variant),
                selectinload(ItemPriceRevision.price_book),
            )
        )
        rev = (await db.execute(stmt)).scalars().first()
        if not rev:
            raise HTTPException(status_code=404, detail="Price revision not found.")
        return to_revision_response(rev)
