"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.2.0
Created      : 2026-08-14
Modified     : 2026-12-20
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="stock_movement", capability="inventory.stock_transfer", role="ADAPTER", canonicalOwner="backend/app/services/psv_projection.py")
"""


import hashlib
import json
import uuid
from decimal import Decimal
from datetime import date, datetime, timedelta, timezone
from typing import Dict, Any, Optional, List
from fastapi import HTTPException
from sqlalchemy import select, or_, func, and_
from sqlalchemy.ext.asyncio import AsyncSession
from ..models.psv import (
    PSVParty,
    PSVStockEvent,
    PSVStockBalance,
    PSVReceipt,
    PSVReceiptLine,
)
from ..models.crm import CustomerDeliveryLocation
from ..models.inventory import Product, ProductBatchStock, Warehouse
from ..models.auth import User
from ..models.staff_placement import StaffPlacementAssignment
from ..models.commission import CommissionParticipant, CommissionRule, CommissionLedger
from .partner_resolver import PartnerIdentifierResolver
from .stock_ledger_query import get_authoritative_stock_by_product
from .visibility_scope_svc import VisibilityScopeService
from ..schemas.psv import (
    PSVCommissionStaffSummary,
    PSVCommissionPayoutRecord,
    PSVStockLookupResponse,
    PSVFloorVariant,
    PSVFloorLocation,
    PSVDailySaleReq,
    PSVDailySaleResp,
    PSVDailySaleWarning,
    PSVDailySaleCloseReq,
    PSVDailySaleCloseResp,
    PSVCommissionPayoutReq,
    PSVCommissionSummaryResponse,
    PSVFloorLedgerEvent,
)


class PSVFloorSuiteService:
    SALE_MOVEMENT_TYPES = ["SOLD", "SOLD_THROUGH", "OUTWARD_SALE", "POS_SALE", "PARTNER_SALE"]

    @staticmethod
    async def _active_placement(
        session: AsyncSession,
        company_id: str,
        user_id: str,
        on_date: date,
    ) -> Optional[StaffPlacementAssignment]:
        return (
            await session.execute(
                select(StaffPlacementAssignment)
                .where(
                    StaffPlacementAssignment.company_id == company_id,
                    StaffPlacementAssignment.staff_user_id == user_id,
                    StaffPlacementAssignment.status == "ACTIVE",
                    StaffPlacementAssignment.is_deleted.is_(False),
                    StaffPlacementAssignment.effective_from <= on_date,
                    or_(
                        StaffPlacementAssignment.effective_to.is_(None),
                        StaffPlacementAssignment.effective_to >= on_date,
                    ),
                )
                .order_by(StaffPlacementAssignment.effective_from.desc())
            )
        ).scalars().first()

    @classmethod
    async def _party_for_placement(
        cls,
        session: AsyncSession,
        company_id: str,
        placement: Optional[StaffPlacementAssignment],
    ) -> Optional[PSVParty]:
        if not placement:
            return None
        party_stmt = select(PSVParty).where(PSVParty.company_id == company_id)
        if placement.host_delivery_location_id:
            party_stmt = party_stmt.where(
                PSVParty.delivery_location_id == placement.host_delivery_location_id
            )
        elif placement.internal_branch_id:
            party_stmt = party_stmt.where(PSVParty.branch_id == placement.internal_branch_id)
        else:
            return None
        return (await session.execute(party_stmt)).scalars().first()

    @classmethod
    async def get_stock_lookup(
        cls,
        session: AsyncSession,
        company_id: str,
        user_id: str,
        barcode: Optional[str] = None,
        query: Optional[str] = None,
        color: Optional[str] = None,
        size: Optional[str] = None,
        scope: str = "ALL_INDIA",
    ) -> PSVStockLookupResponse:
        today = date.today()
        placement = await cls._active_placement(session, company_id, user_id, today)
        own_party = await cls._party_for_placement(session, company_id, placement)
        own_store = None
        if own_party:
            own_store = PSVFloorLocation(
                party_id=own_party.id,
                name=own_party.store_name_snapshot or own_party.name,
                code=own_party.store_code,
                city=own_party.location,
                state=None,
                mrp=Decimal("0.00"),
            )

        term = (barcode or query or "").strip()
        if not term:
            return PSVStockLookupResponse(
                own_party_id=own_party.id if own_party else None,
                own_store=own_store,
            )

        product_filters = [
            Product.company_id == company_id,
            Product.is_deleted.is_(False),
        ]
        if barcode:
            product_filters.append(
                or_(
                    Product.barcode == barcode.strip(),
                    Product.sku == barcode.strip(),
                    Product.code == barcode.strip(),
                )
            )
        else:
            pattern = f"%{term}%"
            product_filters.append(
                or_(
                    Product.style_code.ilike(pattern),
                    Product.sku.ilike(pattern),
                    Product.code.ilike(pattern),
                    Product.barcode.ilike(pattern),
                    Product.name.ilike(pattern),
                )
            )
        if color:
            product_filters.append(Product.color.ilike(color.strip()))
        if size:
            product_filters.append(Product.size.ilike(size.strip()))
        matched_products = (
            await session.execute(
                select(Product)
                .where(*product_filters)
                .order_by(Product.style_code, Product.color, Product.size, Product.name)
                .limit(50)
            )
        ).scalars().all()
        user_obj = await session.get(User, user_id) if user_id else None
        vis_scope = await VisibilityScopeService.resolve_for_user(session, company_id, user_obj)
        matched_products = [
            p for p in matched_products
            if VisibilityScopeService.product_allowed(
                vis_scope,
                brand=p.brand,
                category=p.category,
                sku=p.sku or p.code,
                style_code=p.style_code,
                vendor_code=p.vendor_code,
            )
        ]
        if not matched_products:
            return PSVStockLookupResponse(
                own_party_id=own_party.id if own_party else None,
                own_store=own_store,
                query=term,
            )

        selected_product = matched_products[0]
        family_filter = [Product.company_id == company_id, Product.is_deleted.is_(False)]
        if selected_product.style_code:
            family_filter.append(Product.style_code == selected_product.style_code)
        elif selected_product.item_id:
            family_filter.append(Product.item_id == selected_product.item_id)
        else:
            family_filter.append(Product.id == selected_product.id)
        family_products = (
            await session.execute(
                select(Product).where(*family_filter).order_by(Product.color, Product.size, Product.name)
            )
        ).scalars().all()
        if color:
            family_products = [
                product for product in family_products
                if (product.color or "").casefold() == color.strip().casefold()
            ]
        if not family_products:
            family_products = [selected_product]
        if size:
            selected_product = next(
                (
                    product for product in family_products
                    if (product.size or "").casefold() == size.strip().casefold()
                ),
                selected_product,
            )
        elif barcode:
            selected_product = next(
                (
                    product for product in family_products
                    if barcode.strip().casefold() in {
                        (product.barcode or "").casefold(),
                        (product.sku or "").casefold(),
                        (product.code or "").casefold(),
                    }
                ),
                selected_product,
            )
        elif query:
            normalized_query = query.strip().casefold()
            selected_product = next(
                (
                    product for product in family_products
                    if normalized_query in {
                        (product.barcode or "").casefold(),
                        (product.sku or "").casefold(),
                        (product.code or "").casefold(),
                    }
                ),
                family_products[0],
            )
        else:
            selected_product = family_products[0]

        sku_values = [product.sku or product.code for product in family_products]
        balance_rows = (
            await session.execute(
                select(PSVStockBalance.psv_party_id, PSVStockBalance.sku, PSVStockBalance.current_balance)
                .where(
                    PSVStockBalance.company_id == company_id,
                    PSVStockBalance.sku.in_(sku_values),
                )
            )
        ).all()
        balances = {
            (row.psv_party_id, row.sku): Decimal(str(row.current_balance or 0))
            for row in balance_rows
        }
        product_totals = {
            sku: sum(
                (quantity for (party_id, row_sku), quantity in balances.items() if row_sku == sku),
                Decimal("0"),
            )
            for sku in sku_values
        }
        warehouses = (
            await session.execute(
                select(Warehouse).where(
                    Warehouse.company_id == company_id,
                    Warehouse.is_active.is_(True),
                    Warehouse.is_deleted.is_(False),
                    Warehouse.is_transit.is_(False),
                )
            )
        ).scalars().all()
        warehouse_stock: Dict[tuple[str, str], Decimal] = {}
        for warehouse in warehouses:
            warehouse_balances = await get_authoritative_stock_by_product(
                session,
                company_id,
                warehouse=warehouse.id,
            )
            reserved_rows = (
                await session.execute(
                    select(
                        ProductBatchStock.product_id,
                        func.coalesce(func.sum(ProductBatchStock.reserved_quantity), 0),
                    )
                    .where(
                        ProductBatchStock.company_id == company_id,
                        ProductBatchStock.warehouse_id == warehouse.id,
                        ProductBatchStock.is_deleted.is_(False),
                    )
                    .group_by(ProductBatchStock.product_id)
                )
            ).all()
            reserved_by_product = {
                product_id: Decimal(str(quantity or 0))
                for product_id, quantity in reserved_rows
            }
            for product in family_products:
                quantity = max(
                    Decimal("0"),
                    Decimal(str(warehouse_balances.get(product.id, 0)))
                    - reserved_by_product.get(product.id, Decimal("0")),
                )
                sku = product.sku or product.code
                warehouse_stock[(warehouse.id, sku)] = quantity
                product_totals[sku] = product_totals.get(sku, Decimal("0")) + quantity

        own_in_transit = Decimal("0")
        if own_party:
            in_transit = (
                await session.execute(
                    select(
                        func.coalesce(
                            func.sum(PSVReceiptLine.good_qty + PSVReceiptLine.damaged_qty),
                            Decimal("0"),
                        )
                    )
                    .join(PSVReceipt, PSVReceipt.receipt_id == PSVReceiptLine.receipt_id)
                    .where(
                        PSVReceipt.company_id == company_id,
                        PSVReceipt.psv_party_id == own_party.id,
                        PSVReceipt.status == "AWAITING_APPROVAL",
                        PSVReceiptLine.sku == (selected_product.sku or selected_product.code),
                    )
                )
            ).scalar_one()
            own_in_transit = Decimal(str(in_transit or 0))

        location_rows = (
            await session.execute(
                select(PSVParty, CustomerDeliveryLocation.city, CustomerDeliveryLocation.state)
                .outerjoin(
                    CustomerDeliveryLocation,
                    and_(
                        CustomerDeliveryLocation.id == PSVParty.delivery_location_id,
                        CustomerDeliveryLocation.is_deleted.is_(False),
                    ),
                )
                .where(PSVParty.company_id == company_id)
            )
        ).all()
        party_locations = {
            party.id: (party, city or party.location, state)
            for party, city, state in location_rows
        }
        variant_matrix = [
            PSVFloorVariant(
                product_id=product.id,
                sku=product.sku or product.code,
                barcode=product.barcode,
                product_name=product.name,
                style_code=product.style_code,
                color=product.color,
                size=product.size,
                mrp=Decimal(str(product.mrp or 0)),
                on_hand_qty=balances.get(
                    (own_party.id, product.sku or product.code), Decimal("0")
                ) if own_party else Decimal("0"),
                total_pan_india_qty=product_totals.get(
                    product.sku or product.code, Decimal("0")
                ),
            )
            for product in family_products
        ]
        selected_sku = selected_product.sku or selected_product.code
        selected_variant = next(
            (variant for variant in variant_matrix if variant.sku == selected_sku),
            variant_matrix[0],
        )
        selected_qty_by_party = {
            party_id: quantity
            for (party_id, sku), quantity in balances.items()
            if sku == selected_sku
        }
        own_city = (
            party_locations.get(own_party.id, (None, own_party.location, None))[1]
            if own_party else None
        )
        selected_scope = scope.upper()
        location_list = []
        for party_id, (party, city, state) in party_locations.items():
            if not VisibilityScopeService.location_allowed(
                vis_scope,
                branch_id=party.branch_id,
                customer_store_id=party.delivery_location_id,
            ):
                continue
            quantity = selected_qty_by_party.get(party_id, Decimal("0"))
            is_same_city = bool(own_city and city and city.casefold() == own_city.casefold())
            if selected_scope == "SAME_CITY" and not is_same_city:
                continue
            if selected_scope == "IN_STOCK_ONLY" and quantity <= 0:
                continue
            location_list.append(
                (
                    0 if is_same_city else 1 if own_party and state and state.casefold() == (party_locations.get(own_party.id, (None, "", ""))[2] or "").casefold() else 2,
                    PSVFloorLocation(
                        party_id=party.id,
                        name=party.store_name_snapshot or party.name,
                        code=party.store_code,
                        city=city,
                        state=state,
                        available_qty=quantity,
                        mrp=Decimal(str(selected_product.mrp or 0)),
                    ),
                )
            )
        for warehouse in warehouses:
            if not VisibilityScopeService.location_allowed(
                vis_scope,
                branch_id=warehouse.branch_id,
                warehouse_id=warehouse.id,
            ):
                continue
            quantity = warehouse_stock.get((warehouse.id, selected_sku), Decimal("0"))
            is_same_city = bool(
                own_city and warehouse.city and warehouse.city.casefold() == own_city.casefold()
            )
            if selected_scope == "SAME_CITY" and not is_same_city:
                continue
            if selected_scope == "IN_STOCK_ONLY" and quantity <= 0:
                continue
            own_state = (
                party_locations.get(own_party.id, (None, "", None))[2]
                if own_party
                else None
            )
            location_list.append(
                (
                    0 if is_same_city else 1 if own_party and warehouse.state and warehouse.state.casefold() == (own_state or "").casefold() else 2,
                    PSVFloorLocation(
                        location_id=warehouse.id,
                        location_type="WAREHOUSE",
                        name=warehouse.name,
                        code=warehouse.code,
                        city=warehouse.city,
                        state=warehouse.state,
                        available_qty=quantity,
                        mrp=Decimal(str(selected_product.mrp or 0)),
                    ),
                )
            )
        location_list.sort(key=lambda entry: (entry[0], entry[1].name.casefold()))
        locations = [entry[1] for entry in location_list]
        if own_store and own_party:
            own_location = party_locations.get(own_party.id)
            own_store = PSVFloorLocation(
                party_id=own_party.id,
                name=own_party.store_name_snapshot or own_party.name,
                code=own_party.store_code,
                city=own_location[1] if own_location else own_party.location,
                state=own_location[2] if own_location else None,
                available_qty=selected_variant.on_hand_qty,
                in_transit_qty=own_in_transit,
                mrp=selected_variant.mrp,
            )
        return PSVStockLookupResponse(
            own_party_id=own_party.id if own_party else None,
            own_store=own_store,
            query=term,
            product_name=selected_product.name,
            style_code=selected_product.style_code,
            selected_variant=selected_variant,
            variants=variant_matrix,
            variant_matrix=variant_matrix,
            locations=locations,
            total_pan_india_qty=selected_variant.total_pan_india_qty,
            location_count=sum(1 for location in locations if location.available_qty > 0),
            same_city_count=sum(
                1 for location in locations
                if own_city and location.city and location.city.casefold() == own_city.casefold()
            ),
        )

    @classmethod
    async def _daily_sale_product(
        cls,
        session: AsyncSession,
        company_id: str,
        barcode: Optional[str],
        sku: Optional[str],
    ) -> Product:
        identifiers = [value.strip() for value in (barcode, sku) if value and value.strip()]
        product = (
            await session.execute(
                select(Product)
                .where(
                    Product.company_id == company_id,
                    Product.is_deleted.is_(False),
                    or_(
                        Product.barcode.in_(identifiers),
                        Product.sku.in_(identifiers),
                        Product.code.in_(identifiers),
                    ),
                )
                .limit(1)
            )
        ).scalars().first()
        if product:
            return product
        resolver = await PartnerIdentifierResolver.resolve(
            session=session,
            company_id=company_id,
            external_sku=sku or barcode or "",
            external_barcode=barcode,
        )
        if resolver.found and resolver.product_id:
            product = (
                await session.execute(
                    select(Product).where(
                        Product.id == resolver.product_id,
                        Product.company_id == company_id,
                        Product.is_deleted.is_(False),
                    )
                )
            ).scalars().first()
        if not product:
            raise HTTPException(status_code=422, detail=f"Barcode or SKU '{identifiers[0]}' is not registered.")
        return product

    @classmethod
    async def _commission_participant(
        cls,
        session: AsyncSession,
        company_id: str,
        user_id: str,
        user_name: str,
        branch_id: Optional[str],
    ) -> CommissionParticipant:
        participant = (
            await session.execute(
                select(CommissionParticipant).where(
                    CommissionParticipant.company_id == company_id,
                    CommissionParticipant.user_id == user_id,
                    CommissionParticipant.is_deleted.is_(False),
                )
            )
        ).scalars().first()
        if participant:
            return participant
        participant = CommissionParticipant(
            id=f"cp-psv-{uuid.uuid4().hex[:12]}",
            company_id=company_id,
            branch_id=branch_id,
            person_name=user_name,
            user_id=user_id,
            roles=["SALESPERSON"],
            status="Active",
            created_by=user_id,
        )
        session.add(participant)
        await session.flush()
        return participant

    @classmethod
    async def _accrue_floor_commission(
        cls,
        session: AsyncSession,
        company_id: str,
        user: User,
        placement: Optional[StaffPlacementAssignment],
        sale_id: str,
        sales_amount: Decimal,
    ) -> Decimal:
        existing = (
            await session.execute(
                select(CommissionLedger).where(
                    CommissionLedger.company_id == company_id,
                    CommissionLedger.reference_invoice_id == sale_id,
                    CommissionLedger.transaction_type == "EARNED",
                    CommissionLedger.is_deleted.is_(False),
                )
            )
        ).scalars().first()
        if existing:
            return Decimal(str(existing.commission_amount))

        rule_stmt = select(CommissionRule).where(
            CommissionRule.company_id == company_id,
            CommissionRule.participant_role == "SALESPERSON",
            CommissionRule.is_active.is_(True),
            CommissionRule.is_deleted.is_(False),
        )
        if placement and placement.commission_program_id:
            rule_stmt = rule_stmt.where(
                CommissionRule.program_id == placement.commission_program_id
            )
        rule = (
            await session.execute(
                rule_stmt.order_by(CommissionRule.created_at.desc()).limit(1)
            )
        ).scalars().first()
        commission_amount = Decimal("0.00")
        rule_description = "DEFAULT_2%"
        if rule:
            rule_description = f"RULE_{rule.calculation_type}"
            if rule.calculation_type == "PERCENTAGE":
                commission_amount = (
                    sales_amount * Decimal(str(rule.rate_percent or 0)) / Decimal("100")
                )
            elif rule.calculation_type == "FIXED_AMOUNT":
                commission_amount = Decimal(str(rule.fixed_amount or 0))
            else:
                commission_amount = sales_amount * Decimal("0.02")
            if rule.max_commission_amount is not None:
                commission_amount = min(
                    commission_amount, Decimal(str(rule.max_commission_amount))
                )
        else:
            commission_amount = sales_amount * Decimal("0.02")
        commission_amount = commission_amount.quantize(Decimal("0.01"))
        if commission_amount <= 0:
            return Decimal("0.00")
        participant = await cls._commission_participant(
            session,
            company_id,
            str(user.id),
            user.display_name or user.full_name or user.username,
            user.branch_id,
        )
        session.add(
            CommissionLedger(
                id=f"cml-psv-{hashlib.sha256(sale_id.encode()).hexdigest()[:18]}",
                company_id=company_id,
                branch_id=user.branch_id,
                participant_id=participant.id,
                participant_role="SALESPERSON",
                transaction_type="EARNED",
                gross_sales_amount=sales_amount,
                commission_amount=commission_amount,
                reference_invoice_id=sale_id,
                narration=f"PSV_FLOOR_SALE:{sale_id}:{rule_description}",
                timestamp=datetime.now(timezone.utc).replace(tzinfo=None),
                created_by=str(user.id),
            )
        )
        return commission_amount

    @classmethod
    async def record_daily_sale(
        cls,
        session: AsyncSession,
        company_id: str,
        user: User,
        company_code: str,
        req: PSVDailySaleReq,
    ) -> PSVDailySaleResp:
        party = (
            await session.execute(
                select(PSVParty).where(
                    PSVParty.id == req.party_id,
                    PSVParty.company_id == company_id,
                )
            )
        ).scalars().first()
        if not party:
            raise HTTPException(status_code=404, detail="PSV partner store not found.")
        role = getattr(user.role, "value", user.role)
        placement = await cls._active_placement(session, company_id, str(user.id), req.sale_date)
        assigned_party = await cls._party_for_placement(session, company_id, placement)
        if role not in {"MANAGER", "ADMIN", "SYSADMIN"} and (
            not assigned_party or assigned_party.id != party.id
        ):
            raise HTTPException(status_code=403, detail="You can finalize sales only for your assigned store.")

        digest = hashlib.sha256(
            f"{company_id}:{party.id}:{req.client_idempotency_key}".encode()
        ).hexdigest()
        sale_id = f"PSV-FINAL-{digest[:32]}"
        existing_events = (
            await session.execute(
                select(PSVStockEvent)
                .where(
                    PSVStockEvent.company_id == company_id,
                    PSVStockEvent.source_document_type == "FINAL_BILL",
                    PSVStockEvent.source_document_id == sale_id,
                )
                .order_by(PSVStockEvent.source_document_line_id)
            )
        ).scalars().all()
        if existing_events:
            submitted_by_identifier: Dict[str, tuple[Decimal, Decimal]] = {}
            for line in req.lines:
                identifier = str(line.sku or line.barcode or "").strip().casefold()
                previous_qty, previous_amount = submitted_by_identifier.get(
                    identifier,
                    (Decimal("0"), Decimal("0")),
                )
                submitted_by_identifier[identifier] = (
                    previous_qty + Decimal(str(line.sold_qty)),
                    previous_amount + Decimal(str(line.sales_amount)),
                )
            submitted = {
                (identifier, quantity, amount)
                for identifier, (quantity, amount) in submitted_by_identifier.items()
            }
            persisted = set()
            warnings = []
            sales_total = Decimal("0.00")
            sold_units = Decimal("0.0000")
            for event in existing_events:
                metadata = json.loads(event.approval_reason or "{}")
                persisted.add((
                    str(metadata.get("input_identifier", event.sku)).casefold(),
                    Decimal(str(event.quantity)),
                    Decimal(str(metadata.get("sales_amount", "0"))),
                ))
                sales_total += Decimal(str(metadata.get("sales_amount", "0")))
                sold_units += Decimal(str(event.quantity))
                if Decimal(str(metadata.get("oversold_qty", "0"))) > 0:
                    warnings.append(
                        PSVDailySaleWarning(
                            sku=event.sku,
                            sold_qty=event.quantity,
                            on_hand_qty=Decimal(str(metadata.get("on_hand_before", "0"))),
                            oversold_qty=Decimal(str(metadata["oversold_qty"])),
                        )
                    )
            if submitted != persisted:
                raise HTTPException(
                    status_code=409,
                    detail="This idempotency key was already used with a different final bill.",
                )
            return PSVDailySaleResp(
                sale_id=sale_id,
                party_id=party.id,
                pos_bill_number=req.pos_bill_number,
                sold_units=sold_units,
                sales_amount=sales_total,
                event_ids=[event.event_id for event in existing_events],
                over_sell_warnings=warnings,
                idempotent_replay=True,
            )

        resolved_lines = []
        by_sku: Dict[str, Dict[str, Any]] = {}
        for line in req.lines:
            product = await cls._daily_sale_product(
                session, company_id, line.barcode, line.sku
            )
            canonical_sku = product.sku or product.code
            entry = by_sku.get(canonical_sku)
            if not entry:
                entry = {
                    "product": product,
                    "sold_qty": Decimal("0"),
                    "sales_amount": Decimal("0"),
                    "input_identifier": line.sku or line.barcode or canonical_sku,
                }
                by_sku[canonical_sku] = entry
            entry["sold_qty"] += Decimal(str(line.sold_qty))
            entry["sales_amount"] += Decimal(str(line.sales_amount))
        resolved_lines = list(by_sku.values())
        event_time = (
            datetime.now(timezone.utc)
            if req.sale_date == date.today()
            else datetime.combine(req.sale_date, datetime.min.time(), tzinfo=timezone.utc)
        )
        total_amount = sum((line["sales_amount"] for line in resolved_lines), Decimal("0"))
        total_units = sum((line["sold_qty"] for line in resolved_lines), Decimal("0"))
        warnings = []
        event_ids = []
        for index, line in enumerate(resolved_lines):
            product = line["product"]
            sku = product.sku or product.code
            balance = (
                await session.execute(
                    select(PSVStockBalance)
                    .where(
                        PSVStockBalance.company_id == company_id,
                        PSVStockBalance.psv_party_id == party.id,
                        PSVStockBalance.sku == sku,
                    )
                    .with_for_update()
                )
            ).scalars().first()
            on_hand = Decimal(str(balance.current_balance if balance else 0))
            sold_qty = line["sold_qty"]
            oversold = max(Decimal("0"), sold_qty - max(Decimal("0"), on_hand))
            if oversold:
                warnings.append(
                    PSVDailySaleWarning(
                        sku=sku,
                        sold_qty=sold_qty,
                        on_hand_qty=on_hand,
                        oversold_qty=oversold,
                    )
                )
            reason = json.dumps(
                {
                    "final_bill": True,
                    "pos_bill_number": req.pos_bill_number,
                    "sales_amount": str(line["sales_amount"]),
                    "input_identifier": line["input_identifier"],
                    "on_hand_before": str(on_hand),
                    "oversold_qty": str(oversold),
                },
                sort_keys=True,
                separators=(",", ":"),
            )
            from .psv_projection import PSVProjectionService

            projection = await PSVProjectionService.project_psv_stock_event(
                psv_session=session,
                commit=False,
                event_payload={
                    "source_event_id": f"psv-final:{digest[:32]}:{index}",
                    "correlation_id": sale_id,
                    "company_id": company_id,
                    "company_code": company_code.upper(),
                    "source_database": "smriti001",
                    "source_document_type": "FINAL_BILL",
                    "source_document_id": sale_id,
                    "source_document_line_id": str(index),
                    "psv_party_id": party.id,
                    "host_customer_id": party.host_customer_id,
                    "delivery_location_id": party.delivery_location_id,
                    "store_code_snapshot": party.store_code,
                    "staff_placement_id": placement.id if placement else None,
                    "approval_status": "APPROVED",
                    "reported_by": str(user.id),
                    "approval_reason": reason,
                    "destination_type": "RETAIL_STORE",
                    "destination_id": party.delivery_location_id,
                    "product_id": product.id,
                    "sku": sku,
                    "movement_type": "PARTNER_SALE",
                    "quantity": sold_qty,
                    "source_event_created_at": event_time,
                    "event_date": event_time,
                },
            )
            event_ids.append(projection["event_id"])
        await cls._accrue_floor_commission(
            session,
            company_id,
            user,
            placement,
            sale_id,
            total_amount,
        )
        await session.commit()
        return PSVDailySaleResp(
            sale_id=sale_id,
            party_id=party.id,
            pos_bill_number=req.pos_bill_number,
            sold_units=total_units,
            sales_amount=total_amount,
            event_ids=event_ids,
            over_sell_warnings=warnings,
        )

    @classmethod
    async def _floor_staff_summary(
        cls,
        session: AsyncSession,
        company_id: str,
        party_id: str,
        user: User,
    ) -> PSVCommissionStaffSummary:
        participant = (
            await session.execute(
                select(CommissionParticipant).where(
                    CommissionParticipant.company_id == company_id,
                    CommissionParticipant.user_id == str(user.id),
                    CommissionParticipant.is_deleted.is_(False),
                )
            )
        ).scalars().first()
        now = datetime.now(timezone.utc)
        today_start = datetime.combine(now.date(), datetime.min.time(), tzinfo=timezone.utc)
        month_start = datetime.combine(now.date().replace(day=1), datetime.min.time(), tzinfo=timezone.utc)
        event_stmt = select(
            PSVStockEvent.source_document_id,
            PSVStockEvent.event_date,
        ).where(
            PSVStockEvent.company_id == company_id,
            PSVStockEvent.psv_party_id == party_id,
            PSVStockEvent.reported_by == str(user.id),
            PSVStockEvent.source_document_type == "FINAL_BILL",
            PSVStockEvent.approval_status == "APPROVED",
        )
        event_rows = (await session.execute(event_stmt)).all()
        all_sale_ids = {row.source_document_id for row in event_rows}
        today_sale_ids = {
            row.source_document_id for row in event_rows if row.event_date >= today_start
        }
        mtd_sale_ids = {
            row.source_document_id for row in event_rows if row.event_date >= month_start
        }
        earned_rows = []
        if participant and all_sale_ids:
            earned_rows = (
                await session.execute(
                    select(CommissionLedger).where(
                        CommissionLedger.company_id == company_id,
                        CommissionLedger.participant_id == participant.id,
                        CommissionLedger.transaction_type == "EARNED",
                        CommissionLedger.reference_invoice_id.in_(all_sale_ids),
                        CommissionLedger.is_deleted.is_(False),
                    )
                )
            ).scalars().all()
        earned_by_sale = {
            row.reference_invoice_id: Decimal(str(row.commission_amount))
            for row in earned_rows
        }
        today_earned = sum(
            (earned_by_sale.get(sale_id, Decimal("0")) for sale_id in today_sale_ids),
            Decimal("0"),
        )
        mtd_earned = sum(
            (earned_by_sale.get(sale_id, Decimal("0")) for sale_id in mtd_sale_ids),
            Decimal("0"),
        )
        all_earned = sum(earned_by_sale.values(), Decimal("0"))
        payout_rows = []
        if participant:
            payout_rows = (
                await session.execute(
                    select(CommissionLedger)
                    .where(
                        CommissionLedger.company_id == company_id,
                        CommissionLedger.participant_id == participant.id,
                        CommissionLedger.transaction_type == "PAID",
                        CommissionLedger.narration.like(
                            f"PSV_FLOOR_PAYOUT:{party_id}:{user.id}:%"
                        ),
                        CommissionLedger.is_deleted.is_(False),
                    )
                    .order_by(CommissionLedger.timestamp.desc())
                )
            ).scalars().all()
        already_paid = sum(
            (abs(Decimal(str(row.commission_amount))) for row in payout_rows),
            Decimal("0"),
        )
        history = []
        for row in payout_rows:
            metadata = {}
            try:
                metadata = json.loads((row.narration or "").split(":", 3)[-1])
            except json.JSONDecodeError:
                metadata = {}
            history.append(
                PSVCommissionPayoutRecord(
                    payout_id=row.id,
                    amount=abs(Decimal(str(row.commission_amount))),
                    payment_mode=metadata.get("payment_mode", "—"),
                    paid_at=row.timestamp,
                    notes=metadata.get("notes"),
                )
            )
        return PSVCommissionStaffSummary(
            staff_user_id=str(user.id),
            staff_name=user.display_name or user.full_name or user.username,
            today_earned=today_earned.quantize(Decimal("0.01")),
            mtd_cycle_earned=mtd_earned.quantize(Decimal("0.01")),
            already_paid_out=already_paid.quantize(Decimal("0.01")),
            balance_payable=max(Decimal("0"), all_earned - already_paid).quantize(Decimal("0.01")),
            payout_history=history,
        )

    @classmethod
    async def get_commission_summary(
        cls,
        session: AsyncSession,
        company_id: str,
        current_user: User,
        party_id: Optional[str] = None,
        staff_user_id: Optional[str] = None,
    ) -> PSVCommissionSummaryResponse:
        role = getattr(current_user.role, "value", current_user.role)
        manager = role in {"MANAGER", "ADMIN", "SYSADMIN"}
        if manager and party_id:
            party = (
                await session.execute(
                    select(PSVParty).where(
                        PSVParty.company_id == company_id,
                        PSVParty.id == party_id,
                    )
                )
            ).scalars().first()
            if not party:
                raise HTTPException(status_code=404, detail="PSV partner store not found.")
            assignment_stmt = select(StaffPlacementAssignment).where(
                StaffPlacementAssignment.company_id == company_id,
                StaffPlacementAssignment.status == "ACTIVE",
                StaffPlacementAssignment.is_deleted.is_(False),
                StaffPlacementAssignment.effective_from <= date.today(),
                or_(
                    StaffPlacementAssignment.effective_to.is_(None),
                    StaffPlacementAssignment.effective_to >= date.today(),
                ),
            )
            if party.delivery_location_id:
                assignment_stmt = assignment_stmt.where(
                    StaffPlacementAssignment.host_delivery_location_id
                    == party.delivery_location_id
                )
            else:
                assignment_stmt = assignment_stmt.where(
                    StaffPlacementAssignment.internal_branch_id == party.branch_id
                )
            assignments = (await session.execute(assignment_stmt)).scalars().all()
            user_ids = list(dict.fromkeys(item.staff_user_id for item in assignments))
            if staff_user_id:
                if staff_user_id not in user_ids:
                    raise HTTPException(status_code=404, detail="Staff member is not actively assigned to this store.")
                user_ids = [staff_user_id]
            users = (
                await session.execute(
                    select(User).where(
                        User.id.in_(user_ids),
                        User.company_id == company_id,
                        User.is_active.is_(True),
                        User.is_deleted.is_(False),
                    )
                )
            ).scalars().all() if user_ids else []
            summaries = [
                await cls._floor_staff_summary(session, company_id, party.id, staff)
                for staff in users
            ]
            return PSVCommissionSummaryResponse(party_id=party.id, staff=summaries)

        placement = await cls._active_placement(
            session, company_id, str(current_user.id), date.today()
        )
        own_party = await cls._party_for_placement(session, company_id, placement)
        target_party_id = own_party.id if own_party else party_id
        if not target_party_id:
            return PSVCommissionSummaryResponse()
        if not manager and staff_user_id and staff_user_id != str(current_user.id):
            raise HTTPException(status_code=403, detail="You can view only your own commission summary.")
        return PSVCommissionSummaryResponse(
            party_id=target_party_id,
            staff=[
                await cls._floor_staff_summary(
                    session, company_id, target_party_id, current_user
                )
            ],
        )

    @classmethod
    async def record_commission_payout(
        cls,
        session: AsyncSession,
        company_id: str,
        current_user: User,
        req: PSVCommissionPayoutReq,
    ) -> Dict[str, Any]:
        target_user = (
            await session.execute(
                select(User).where(
                    User.id == req.staff_user_id,
                    User.company_id == company_id,
                    User.is_active.is_(True),
                    User.is_deleted.is_(False),
                )
            )
        ).scalars().first()
        if not target_user:
            raise HTTPException(status_code=404, detail="Active staff user not found.")
        summary = await cls.get_commission_summary(
            session,
            company_id,
            current_user,
            party_id=req.party_id,
            staff_user_id=req.staff_user_id,
        )
        if not summary.staff:
            raise HTTPException(status_code=404, detail="No commission participant is assigned to this store.")
        staff_summary = summary.staff[0]
        digest = hashlib.sha256(
            f"{company_id}:{req.party_id}:{req.staff_user_id}:{req.client_idempotency_key}".encode()
        ).hexdigest()
        payout_id = f"cml-psv-pay-{digest[:18]}"
        existing = await session.get(CommissionLedger, payout_id)
        if existing:
            return {
                "payout_id": payout_id,
                "amount": abs(Decimal(str(existing.commission_amount))),
                "payment_mode": req.payment_mode,
                "remaining_balance": staff_summary.balance_payable,
                "idempotent_replay": True,
            }
        amount = req.amount or staff_summary.balance_payable
        if amount <= 0:
            raise HTTPException(status_code=422, detail="No earned commission balance is available to pay.")
        if amount > staff_summary.balance_payable:
            raise HTTPException(
                status_code=422,
                detail=f"Payout cannot exceed the payable balance of {staff_summary.balance_payable}.",
            )
        participant = (
            await session.execute(
                select(CommissionParticipant).where(
                    CommissionParticipant.company_id == company_id,
                    CommissionParticipant.user_id == req.staff_user_id,
                    CommissionParticipant.is_deleted.is_(False),
                )
            )
        ).scalars().first()
        if not participant:
            raise HTTPException(status_code=404, detail="Commission participant not found.")
        metadata = json.dumps(
            {"payment_mode": req.payment_mode, "notes": req.notes},
            sort_keys=True,
            separators=(",", ":"),
        )
        payout_row = CommissionLedger(
            id=payout_id,
            company_id=company_id,
            branch_id=target_user.branch_id,
            participant_id=participant.id,
            participant_role="SALESPERSON",
            transaction_type="PAID",
            gross_sales_amount=Decimal("0.00"),
            commission_amount=-amount,
            reference_invoice_id=f"PSV-PAYOUT-{digest[:24]}",
            narration=f"PSV_FLOOR_PAYOUT:{req.party_id}:{req.staff_user_id}:{metadata}",
            timestamp=datetime.now(timezone.utc).replace(tzinfo=None),
            created_by=str(current_user.id),
        )
        session.add(payout_row)
        await session.commit()
        return {
            "payout_id": payout_id,
            "amount": amount,
            "payment_mode": req.payment_mode,
            "remaining_balance": (staff_summary.balance_payable - amount).quantize(Decimal("0.01")),
            "idempotent_replay": False,
        }

    @classmethod
    async def close_floor_day(
        cls,
        session: AsyncSession,
        company_id: str,
        user: User,
        company_code: str,
        req: PSVDailySaleCloseReq,
    ) -> PSVDailySaleCloseResp:
        if req.open_draft_count > 0:
            raise HTTPException(status_code=409, detail="Finish or discard open customer drafts before closing the day.")
        if req.close_date > date.today():
            raise HTTPException(status_code=422, detail="A future business date cannot be closed.")
        party = (
            await session.execute(
                select(PSVParty).where(
                    PSVParty.id == req.party_id,
                    PSVParty.company_id == company_id,
                )
            )
        ).scalars().first()
        if not party:
            raise HTTPException(status_code=404, detail="PSV partner store not found.")
        role = getattr(user.role, "value", user.role)
        placement = await cls._active_placement(
            session, company_id, str(user.id), req.close_date
        )
        assigned_party = await cls._party_for_placement(session, company_id, placement)
        if role not in {"MANAGER", "ADMIN", "SYSADMIN"} and (
            not assigned_party or assigned_party.id != party.id
        ):
            raise HTTPException(status_code=403, detail="You can close only your assigned store.")

        digest = hashlib.sha256(
            f"{company_id}:{party.id}:{req.close_date}:{req.client_idempotency_key}".encode()
        ).hexdigest()
        close_id = f"PSV-CLOSE-{digest[:28]}"
        source_event_id = f"psv-close:{digest[:32]}"
        prior = (
            await session.execute(
                select(PSVStockEvent).where(
                    PSVStockEvent.company_id == company_id,
                    PSVStockEvent.source_event_id == source_event_id,
                )
            )
        ).scalars().first()
        if prior:
            summary_data = json.loads(prior.approval_reason or "{}")
            return PSVDailySaleCloseResp(
                close_id=close_id,
                party_id=party.id,
                close_date=req.close_date,
                **summary_data,
                idempotent_replay=True,
            )

        day_start = datetime.combine(req.close_date, datetime.min.time(), tzinfo=timezone.utc)
        day_end = day_start + timedelta(days=1)
        sales_events = (
            await session.execute(
                select(PSVStockEvent).where(
                    PSVStockEvent.company_id == company_id,
                    PSVStockEvent.psv_party_id == party.id,
                    PSVStockEvent.source_document_type == "FINAL_BILL",
                    PSVStockEvent.approval_status == "APPROVED",
                    PSVStockEvent.event_date >= day_start,
                    PSVStockEvent.event_date < day_end,
                )
            )
        ).scalars().all()
        sale_ids = {event.source_document_id for event in sales_events}
        if not sale_ids and not req.close_as_nil_sales_day:
            raise HTTPException(status_code=422, detail="No finalized bills found. Use Close as Nil Sales Day to close an empty day.")
        if sale_ids and req.close_as_nil_sales_day:
            raise HTTPException(status_code=422, detail="A day with finalized bills cannot be closed as nil sales.")
        sales_amount = Decimal("0")
        sold_units = Decimal("0")
        for event in sales_events:
            sold_units += Decimal(str(event.quantity))
            metadata = json.loads(event.approval_reason or "{}")
            sales_amount += Decimal(str(metadata.get("sales_amount", "0")))
        commission = Decimal("0")
        if sale_ids:
            commission = Decimal(
                str(
                    (
                        await session.execute(
                            select(func.coalesce(func.sum(CommissionLedger.commission_amount), 0)).where(
                                CommissionLedger.company_id == company_id,
                                CommissionLedger.transaction_type == "EARNED",
                                CommissionLedger.reference_invoice_id.in_(sale_ids),
                                CommissionLedger.is_deleted.is_(False),
                            )
                        )
                    ).scalar_one()
                    or 0
                )
            )
        closing_stock = Decimal(
            str(
                (
                    await session.execute(
                        select(func.coalesce(func.sum(PSVStockBalance.current_balance), 0)).where(
                            PSVStockBalance.company_id == company_id,
                            PSVStockBalance.psv_party_id == party.id,
                        )
                    )
                ).scalar_one()
                or 0
            )
        )
        day_events = (
            await session.execute(
                select(PSVStockEvent.movement_type, PSVStockEvent.quantity).where(
                    PSVStockEvent.company_id == company_id,
                    PSVStockEvent.psv_party_id == party.id,
                    PSVStockEvent.approval_status == "APPROVED",
                    PSVStockEvent.event_date >= day_start,
                    PSVStockEvent.event_date < day_end,
                )
            )
        ).all()
        positive_types = {"GST_BILLED", "INVOICE", "INWARD", "BILLED_TO_PARTNER", "RETURNED", "SALES_RETURN"}
        negative_types = set(cls.SALE_MOVEMENT_TYPES) | {"TRANSFERRED"}
        day_delta = sum(
            (
                Decimal(str(quantity))
                * (1 if movement.upper() in positive_types else -1 if movement.upper() in negative_types else 0)
                for movement, quantity in day_events
            ),
            Decimal("0"),
        )
        opening_stock = closing_stock - day_delta
        details = {
            "finalized_bills": len(sale_ids),
            "sold_units": str(sold_units),
            "net_billed_sales": str(sales_amount),
            "commission_earned": str(commission),
            "opening_stock": str(opening_stock),
            "closing_stock": str(closing_stock),
            "close_as_nil_sales_day": req.close_as_nil_sales_day,
            "remarks": req.remarks,
        }
        session.add(
            PSVStockEvent(
                event_id=f"psve-close-{digest[:16]}",
                source_event_id=source_event_id,
                correlation_id=close_id,
                event_schema_version="1.0",
                company_id=company_id,
                company_code=company_code.upper(),
                source_database="smriti001",
                source_document_type="PSV_EOD_CLOSE",
                source_document_id=close_id,
                psv_party_id=party.id,
                host_customer_id=party.host_customer_id,
                delivery_location_id=party.delivery_location_id,
                store_code_snapshot=party.store_code,
                staff_placement_id=placement.id if placement else None,
                approval_status="APPROVED",
                reported_by=str(user.id),
                approval_reason=json.dumps(details, sort_keys=True, separators=(",", ":")),
                destination_type="RETAIL_STORE",
                destination_id=party.delivery_location_id,
                sku="__DAY_CLOSED__",
                movement_type="DAY_CLOSED",
                quantity=Decimal("0"),
                source_event_created_at=datetime.now(timezone.utc),
                event_date=day_start,
                sync_status="PROJECTED",
            )
        )
        await session.commit()
        return PSVDailySaleCloseResp(
            close_id=close_id,
            party_id=party.id,
            close_date=req.close_date,
            finalized_bills=len(sale_ids),
            sold_units=sold_units,
            net_billed_sales=sales_amount,
            commission_earned=commission,
            opening_stock=opening_stock,
            closing_stock=closing_stock,
            close_as_nil_sales_day=req.close_as_nil_sales_day,
            remarks=req.remarks,
        )

    @staticmethod
    async def list_floor_ledger_events(
        session: AsyncSession,
        company_id: str,
        party_id: str,
        limit: int = 100,
    ) -> List[PSVFloorLedgerEvent]:
        rows = (
            await session.execute(
                select(PSVStockEvent)
                .where(
                    PSVStockEvent.company_id == company_id,
                    PSVStockEvent.psv_party_id == party_id,
                    PSVStockEvent.source_document_type.in_(["FINAL_BILL", "PSV_EOD_CLOSE"]),
                )
                .order_by(PSVStockEvent.event_date.desc(), PSVStockEvent.event_id.desc())
                .limit(limit)
            )
        ).scalars().all()
        return [
            PSVFloorLedgerEvent(
                event_id=row.event_id,
                movement_type=row.movement_type,
                source_document_type=row.source_document_type,
                source_document_id=row.source_document_id,
                event_date=row.event_date,
                sku=row.sku,
                quantity=row.quantity,
                approval_reason=row.approval_reason,
            )
            for row in rows
        ]
