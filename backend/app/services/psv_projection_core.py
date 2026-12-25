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
@SmritiCapability(entity="stock_movement", capability="warehouse.wave_planning", role="ADAPTER", canonicalOwner="backend/app/services/psv_projection.py")
"""


import hashlib
import json
import uuid
from decimal import Decimal
from datetime import datetime, timedelta, timezone
from typing import Dict, Any, Optional, List
from fastapi import HTTPException
from sqlalchemy import select, or_, func, and_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession
from ..models.psv import (
    PSVParty,
    PSVPartnerSalesReport,
    PSVStockEvent,
    PSVStockBalance,
    PSVVisibilityPolicy,
    PSVPartyScope,
)
from ..models.sales import SalesInvoice
from ..models.crm import Customer, CustomerDeliveryLocation
from ..models.tenant import Company
from ..models.inventory import Product
from ..models.control.control_models import ControlPSVConfig
from .system_parameter import SystemParameterService
from .partner_resolver import PartnerIdentifierResolver
from ..schemas.psv import (
    PSVScopedVisibilityResponse,
    PSVScopedBalanceItem,
    PSVVisibilityPolicyCreateReq,
    PSVPartyScopeCreateReq,
    PSVReceiveInvoiceReq,
)

PSV_REQUIRE_BARCODE_SCAN_PARAM = "PSV_REQUIRE_BARCODE_SCAN"


def _registered_barcodes_for_line(
    product: Optional[Product],
    item_id: Optional[str],
    variant_id: Optional[str],
    barcodes_by_item: Dict[str, List[str]],
    barcodes_by_variant: Dict[str, List[str]],
) -> set[str]:
    registered = set()
    if product:
        if product.barcode:
            registered.add(str(product.barcode).strip().upper())
        registered.update(
            str(value).strip().upper()
            for value in (product.secondary_barcodes or [])
            if value
        )

    resolved_variant_id = (product.item_variant_id if product else None) or variant_id
    if resolved_variant_id:
        registered.update(
            value.strip().upper()
            for value in barcodes_by_variant.get(resolved_variant_id, [])
            if value
        )
    else:
        resolved_item_id = (product.item_id if product else None) or item_id
        if resolved_item_id:
            registered.update(
                value.strip().upper()
                for value in barcodes_by_item.get(resolved_item_id, [])
                if value
            )
    registered.discard("")
    return registered


def _psv_receipt_request_hash(req: PSVReceiveInvoiceReq) -> str:
    payload = req.model_dump(mode="json", exclude={"client_idempotency_key"})
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


async def _psv_barcode_scan_required(session: AsyncSession, company_id: str) -> bool:
    parameter = await SystemParameterService.resolve_parameter(
        session,
        PSV_REQUIRE_BARCODE_SCAN_PARAM,
        company_id=company_id,
        terminal_id="COMMON",
    )
    return bool(parameter.effective_value) if parameter else False




class PSVProjectionCoreMixin:
    @classmethod
    async def resolve_or_create_store_psv_party(
        cls,
        session: AsyncSession,
        company_id: str,
        delivery_location_id: str,
        customer_id: Optional[str] = None,
        branch_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Idempotently resolve or create a PSV account from a validated delivery_location_id.
        Guarantees:
        1. Validates canonical store (must exist, belong to company_id, status == 'ACTIVE', not deleted).
        2. Validates customer ownership (if customer_id provided, must match location.customer_id).
        3. Looks up existing PSVParty by (company_id, delivery_location_id).
        4. If not found, looks up by (company_id, host_customer_id, store_code).
           If found by (company_id, host_customer_id, store_code), links delivery_location_id.
        5. If still not found, creates a new PSVParty.
        6. Race-condition protection: handles concurrent attempts gracefully without duplicate records.
        7. BOUNDARY: Absolutely zero stock ledger entries are created.
        """
        if not delivery_location_id:
            raise HTTPException(status_code=400, detail="SMRITI-VAL-001: delivery_location_id is required.")

        location = (await session.execute(
            select(CustomerDeliveryLocation).where(
                CustomerDeliveryLocation.id == delivery_location_id
            )
        )).scalar_one_or_none()

        if not location:
            raise HTTPException(status_code=404, detail="SMRITI-VAL-404: Delivery location not found or has been removed.")

        if location.company_id and location.company_id != company_id:
            raise HTTPException(status_code=403, detail="SMRITI-PERM-001: Access denied for delivery location across company tenant boundary.")

        if location.is_deleted or (location.status and location.status.upper() != "ACTIVE"):
            raise HTTPException(status_code=400, detail="SMRITI-VAL-002: Selected delivery location / store is currently inactive or deleted.")

        if customer_id and location.customer_id != customer_id:
            raise HTTPException(status_code=400, detail="SMRITI-PERM-003: Delivery location does not belong to the selected customer.")

        # 1. Direct match on (company_id, delivery_location_id)
        party = (await session.execute(
            select(PSVParty).where(
                PSVParty.company_id == company_id,
                PSVParty.delivery_location_id == location.id,
            )
        )).scalar_one_or_none()

        if party:
            return {
                "psv_party_id": party.id,
                "store_code": party.store_code or location.store_code,
                "delivery_location_id": location.id,
                "host_customer_id": party.host_customer_id or location.customer_id,
                "company_id": company_id,
                "name": party.name,
                "location": party.location,
                "stock_model": party.stock_model,
                "is_newly_created": False,
                "status": party.status,
            }

        # 2. Check match on (company_id, host_customer_id, store_code)
        party = (await session.execute(
            select(PSVParty).where(
                PSVParty.company_id == company_id,
                PSVParty.host_customer_id == location.customer_id,
                PSVParty.store_code == location.store_code,
            )
        )).scalar_one_or_none()

        if party:
            # Link missing delivery_location_id if unlinked
            if not party.delivery_location_id:
                party.delivery_location_id = location.id
            if not party.store_name_snapshot:
                party.store_name_snapshot = location.location_name
            await session.flush()
            return {
                "psv_party_id": party.id,
                "store_code": party.store_code,
                "delivery_location_id": location.id,
                "host_customer_id": party.host_customer_id,
                "company_id": company_id,
                "name": party.name,
                "location": party.location,
                "stock_model": party.stock_model,
                "is_newly_created": False,
                "status": party.status,
            }

        # 3. Create missing account with race-condition protection
        customer = (await session.execute(
            select(Customer).where(Customer.id == location.customer_id)
        )).scalar_one_or_none()

        party_name = customer.name if customer else location.location_name
        loc_desc = f"{location.location_name} — {location.city or ''}, {location.state or ''}".strip(" —,")
        if not loc_desc:
            loc_desc = location.location_name

        is_newly_created = False
        new_party_id = f"psv-{company_id}-{location.id}"[:50]

        try:
            async with session.begin_nested():
                party = PSVParty(
                    id=new_party_id,
                    company_id=company_id,
                    branch_id=branch_id,
                    host_customer_id=location.customer_id,
                    delivery_location_id=location.id,
                    store_code=location.store_code,
                    store_name_snapshot=location.location_name,
                    stock_model="OUTRIGHT_SALE",
                    name=party_name,
                    location=loc_desc,
                    status="Healthy",
                )
                session.add(party)
                await session.flush()
                is_newly_created = True
        except IntegrityError:
            # Another concurrent transaction inserted the party concurrently; query it cleanly
            party = (await session.execute(
                select(PSVParty).where(
                    PSVParty.company_id == company_id,
                    or_(
                        PSVParty.delivery_location_id == location.id,
                        and_(
                            PSVParty.host_customer_id == location.customer_id,
                            PSVParty.store_code == location.store_code,
                        )
                    )
                )
            )).scalar_one()
            is_newly_created = False

        return {
            "psv_party_id": party.id,
            "store_code": party.store_code or location.store_code,
            "delivery_location_id": location.id,
            "host_customer_id": party.host_customer_id or location.customer_id,
            "company_id": company_id,
            "name": party.name,
            "location": party.location,
            "stock_model": party.stock_model,
            "is_newly_created": is_newly_created,
            "status": party.status,
        }

    @classmethod
    async def project_posted_invoice(
        cls,
        session: AsyncSession,
        invoice_id: str,
        company_id: str,
        branch_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Project partner-delivery invoice lines into PSV idempotently.

        Invoices without a registered customer delivery location are ordinary
        internal sales and are intentionally ignored by PSV.
        """
        invoice = (await session.execute(
            select(SalesInvoice).where(
                SalesInvoice.id == invoice_id,
                SalesInvoice.company_id == company_id,
            ).options(selectinload(SalesInvoice.items))
        )).scalar_one_or_none()
        if not invoice:
            return {"status": "NOT_FOUND", "invoice_id": invoice_id, "projected": 0}

        party = None
        location = None
        if invoice.delivery_location_id:
            try:
                resolved_party = await cls.resolve_or_create_store_psv_party(
                    session=session,
                    company_id=company_id,
                    delivery_location_id=invoice.delivery_location_id,
                    customer_id=invoice.customer_id,
                    branch_id=branch_id,
                )
                party = (await session.execute(
                    select(PSVParty).where(PSVParty.id == resolved_party["psv_party_id"])
                )).scalar_one_or_none()
            except HTTPException:
                party = None

            location = (await session.execute(select(CustomerDeliveryLocation).where(
                CustomerDeliveryLocation.id == invoice.delivery_location_id,
            ))).scalar_one_or_none()

        if not party and invoice.party_id:
            party = (await session.execute(
                select(PSVParty).where(PSVParty.id == invoice.party_id, PSVParty.company_id == company_id)
            )).scalar_one_or_none()

        if not party and invoice.customer_id:
            p_stmt = select(PSVParty).where(
                PSVParty.company_id == company_id,
                PSVParty.host_customer_id == invoice.customer_id,
            )
            if invoice.delivery_store_code:
                p_stmt = p_stmt.where(PSVParty.store_code == invoice.delivery_store_code)
            party = (await session.execute(p_stmt.limit(1))).scalar_one_or_none()

            if not party:
                customer = (await session.execute(
                    select(Customer).where(Customer.id == invoice.customer_id)
                )).scalar_one_or_none()
                if customer:
                    store_cd = invoice.delivery_store_code or getattr(customer, "code", None) or "STORE"
                    new_party_id = f"psv-{company_id}-{customer.id}-{store_cd}"[:50]
                    party = (await session.execute(
                        select(PSVParty).where(PSVParty.id == new_party_id)
                    )).scalar_one_or_none()
                    if not party:
                        party = PSVParty(
                            id=new_party_id,
                            company_id=company_id,
                            branch_id=branch_id,
                            host_customer_id=customer.id,
                            delivery_location_id=invoice.delivery_location_id,
                            store_code=store_cd,
                            store_name_snapshot=invoice.customer_name or customer.name,
                            stock_model="OUTRIGHT_SALE",
                            name=invoice.customer_name or customer.name,
                            location=getattr(customer, "city", None) or (getattr(customer, "address", None) or "Default")[:255],
                            status="Healthy",
                        )
                        session.add(party)
                        await session.flush()

        if not party:
            return {"status": "SKIPPED_NO_PARTNER_LOCATION", "invoice_id": invoice_id, "projected": 0}

        host_cust_id = location.customer_id if location else (party.host_customer_id or invoice.customer_id)
        loc_id = location.id if location else party.delivery_location_id
        store_code = location.store_code if location else (party.store_code or invoice.delivery_store_code)

        projected = 0
        for line in invoice.items:
            result = await cls.project_psv_stock_event(
                psv_session=session,
                event_payload={
                    "source_event_id": f"PSV-INVOICE-{invoice.id}-{line.id}",
                    "correlation_id": f"SALES-INVOICE-{invoice.id}",
                    "company_id": company_id,
                    "company_code": company_id,
                    "product_id": getattr(line, "product_id", None),
                    "source_document_type": "SALES_INVOICE",
                    "source_document_id": invoice.id,
                    "source_document_line_id": str(line.id),
                    "psv_party_id": party.id,
                    "host_customer_id": host_cust_id,
                    "delivery_location_id": loc_id,
                    "store_code_snapshot": store_code,
                    "invoice_id": invoice.id,
                    "invoice_line_id": str(line.id),
                    "sku": line.code,
                    "movement_type": "BILLED_TO_PARTNER",
                    "quantity": line.quantity,
                    "source_event_created_at": invoice.created_at or datetime.now(timezone.utc),
                    "event_date": invoice.created_at or datetime.now(timezone.utc),
                    "approval_status": "APPROVED",
                },
                commit=False,
            )
            if result.get("status") == "PROJECTED_SUCCESSFULLY":
                projected += 1

        await session.flush()
        return {"status": "PROJECTED", "invoice_id": invoice_id, "party_id": party.id, "projected": projected}

    @classmethod
    async def sync_updated_invoice(
        cls,
        session: AsyncSession,
        invoice_id: str,
        company_id: str,
        branch_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Synchronizes PSV projection when a draft or submitted sales invoice is updated.
        Reverses obsolete line items and re-projects current items.
        """
        invoice = (await session.execute(
            select(SalesInvoice).where(
                SalesInvoice.id == invoice_id,
                SalesInvoice.company_id == company_id,
            ).options(selectinload(SalesInvoice.items))
        )).scalar_one_or_none()
        if not invoice:
            return {"status": "NOT_FOUND", "invoice_id": invoice_id}

        existing_evts = (await session.execute(
            select(PSVStockEvent).where(
                PSVStockEvent.company_id == company_id,
                PSVStockEvent.invoice_id == invoice_id,
                PSVStockEvent.movement_type == "BILLED_TO_PARTNER",
            )
        )).scalars().all()

        current_line_ids = {str(item.id) for item in invoice.items}

        for ev in existing_evts:
            if ev.invoice_line_id and str(ev.invoice_line_id) not in current_line_ids:
                bal_stmt = select(PSVStockBalance).where(
                    PSVStockBalance.psv_party_id == ev.psv_party_id,
                    PSVStockBalance.sku == ev.sku,
                    PSVStockBalance.company_id == company_id,
                )
                bal = (await session.execute(bal_stmt)).scalar_one_or_none()
                if bal:
                    bal.billed_qty = max(Decimal("0.0000"), bal.billed_qty - ev.quantity)
                    bal.current_balance = max(Decimal("0.0000"), bal.current_balance - ev.quantity)
                ev.approval_status = "CANCELLED"
                ev.sync_status = "CANCELLED"

        return await cls.project_posted_invoice(
            session=session,
            invoice_id=invoice_id,
            company_id=company_id,
            branch_id=branch_id,
        )

    @classmethod
    async def cancel_posted_invoice(
        cls,
        session: AsyncSession,
        invoice_id: str,
        company_id: str,
    ) -> Dict[str, Any]:
        """
        Reverses PSV projection when a Sales Tax Invoice is cancelled or deleted.
        Deducts billed quantities from PSVStockBalance and marks events as CANCELLED.
        """
        events = (await session.execute(
            select(PSVStockEvent).where(
                PSVStockEvent.company_id == company_id,
                PSVStockEvent.invoice_id == invoice_id,
            )
        )).scalars().all()

        if not events:
            return {"status": "NO_EVENTS_FOUND", "invoice_id": invoice_id}

        affected_parties = set()
        for ev in events:
            if ev.movement_type in ["GST_BILLED", "INVOICE", "INWARD", "BILLED_TO_PARTNER"]:
                bal_stmt = select(PSVStockBalance).where(
                    PSVStockBalance.psv_party_id == ev.psv_party_id,
                    PSVStockBalance.sku == ev.sku,
                    PSVStockBalance.company_id == company_id,
                )
                bal = (await session.execute(bal_stmt)).scalar_one_or_none()
                if bal:
                    bal.billed_qty = max(Decimal("0.0000"), bal.billed_qty - ev.quantity)
                    bal.current_balance = max(Decimal("0.0000"), bal.current_balance - ev.quantity)
                ev.approval_status = "CANCELLED"
                ev.sync_status = "CANCELLED"
                affected_parties.add(ev.psv_party_id)

        for p_id in affected_parties:
            await cls._recompute_party_metrics(session=session, party_id=p_id, company_id=company_id)

        await session.flush()
        return {"status": "CANCELLED_IN_PSV", "invoice_id": invoice_id, "reversed_events": len(events)}

    @classmethod
    async def is_psv_enabled_for_company(
        cls,
        control_session: AsyncSession,
        company_code: str
    ) -> bool:
        """Checks PSV enablement status in SmritiSys Control Database."""
        clean_code = company_code.strip().upper()
        stmt = select(ControlPSVConfig).where(
            ControlPSVConfig.company_code == clean_code
        )
        result = await control_session.execute(stmt)
        config = result.scalar_one_or_none()
        return bool(config and config.psv_enabled)

    @classmethod
    async def create_visibility_policy(
        cls,
        session: AsyncSession,
        company_id: str,
        req: PSVVisibilityPolicyCreateReq,
    ) -> PSVVisibilityPolicy:
        """Creates or updates a PSV visibility policy."""
        stmt = select(PSVVisibilityPolicy).where(
            PSVVisibilityPolicy.company_id == company_id,
            PSVVisibilityPolicy.policy_code == req.policy_code,
            PSVVisibilityPolicy.is_deleted.is_(False),
        )
        pol = (await session.execute(stmt)).scalars().first()
        if not pol:
            pol = PSVVisibilityPolicy(
                id=f"psv_pol_{uuid.uuid4().hex[:12]}",
                company_id=company_id,
                policy_code=req.policy_code,
                name=req.name,
                allowed_sku_patterns=req.allowed_sku_patterns,
                allowed_brands=req.allowed_brands,
                allowed_principal_ids=req.allowed_principal_ids,
                allowed_visibility_groups=req.allowed_visibility_groups,
                mask_cost_and_margin=req.mask_cost_and_margin,
                max_lookback_days=req.max_lookback_days,
                is_active=True,
                is_deleted=False,
            )
            session.add(pol)
        else:
            pol.name = req.name
            pol.allowed_sku_patterns = req.allowed_sku_patterns
            pol.allowed_brands = req.allowed_brands
            pol.allowed_principal_ids = req.allowed_principal_ids
            pol.allowed_visibility_groups = req.allowed_visibility_groups
            pol.mask_cost_and_margin = req.mask_cost_and_margin
            pol.max_lookback_days = req.max_lookback_days

        await session.commit()
        await session.refresh(pol)
        return pol

    @classmethod
    async def assign_party_scope(
        cls,
        session: AsyncSession,
        company_id: str,
        req: PSVPartyScopeCreateReq,
    ) -> PSVPartyScope:
        """Binds a party to a visibility scope."""
        stmt = select(PSVPartyScope).where(
            PSVPartyScope.company_id == company_id,
            PSVPartyScope.party_id == req.party_id,
            PSVPartyScope.is_deleted.is_(False),
        )
        scope = (await session.execute(stmt)).scalars().first()
        if not scope:
            scope = PSVPartyScope(
                id=f"psv_scp_{uuid.uuid4().hex[:12]}",
                company_id=company_id,
                party_id=req.party_id,
                policy_code=req.policy_code,
                allowed_branch_ids=req.allowed_branch_ids,
                allowed_categories=req.allowed_categories,
                allowed_brands=req.allowed_brands,
                allowed_principal_ids=req.allowed_principal_ids,
                allowed_visibility_groups=req.allowed_visibility_groups,
                mask_cost_and_margin=req.mask_cost_and_margin,
                is_active=True,
                is_deleted=False,
            )
            session.add(scope)
        else:
            scope.policy_code = req.policy_code
            scope.allowed_branch_ids = req.allowed_branch_ids
            scope.allowed_categories = req.allowed_categories
            scope.allowed_brands = req.allowed_brands
            scope.allowed_principal_ids = req.allowed_principal_ids
            scope.allowed_visibility_groups = req.allowed_visibility_groups
            scope.mask_cost_and_margin = req.mask_cost_and_margin

        await session.commit()
        await session.refresh(scope)
        return scope

    @classmethod
    async def project_psv_stock_event(
        cls,
        psv_session: AsyncSession,
        event_payload: Dict[str, Any],
        commit: bool = True,
    ) -> Dict[str, Any]:
        """
        Idempotently projects stock event into SmritiPSV.
        Enforces strict uniqueness on source_event_id.
        """
        source_event_id = event_payload["source_event_id"]

        # Check idempotency
        existing_stmt = select(PSVStockEvent).where(PSVStockEvent.source_event_id == source_event_id)
        existing = (await psv_session.execute(existing_stmt)).scalar_one_or_none()

        if existing:
            return {
                "status": "SKIPPED_ALREADY_PROJECTED",
                "source_event_id": source_event_id,
                "message": f"Event '{source_event_id}' was already projected into SmritiPSV."
            }

        # 1. Create PSVStockEvent record
        sec_at = event_payload["source_event_created_at"]
        if isinstance(sec_at, str):
            sec_at = datetime.fromisoformat(sec_at)

        evt_dt = event_payload.get("event_date", sec_at)
        if isinstance(evt_dt, str):
            evt_dt = datetime.fromisoformat(evt_dt)

        # Extract authoritative company_id and resolve product_id
        company_id = event_payload.get("company_id")
        comp_code = event_payload["company_code"].strip().upper()
        if not company_id:
            c_stmt = select(Company.id).where(or_(Company.id == comp_code, Company.name.ilike(f"%{comp_code}%"))).limit(1)
            company_id = (await psv_session.execute(c_stmt)).scalar_one_or_none() or comp_code

        product_id = event_payload.get("product_id")
        if not product_id and company_id:
            res = await PartnerIdentifierResolver.resolve(
                session=psv_session,
                company_id=company_id,
                external_sku=event_payload["sku"],
                party_id=event_payload.get("psv_party_id"),
            )
            if res.found and res.product_id:
                product_id = res.product_id

        psv_event = PSVStockEvent(
            event_id=f"psve_{uuid.uuid4().hex[:16]}",
            source_event_id=source_event_id,
            correlation_id=event_payload.get("correlation_id", f"corr_{uuid.uuid4().hex[:16]}"),
            causation_id=event_payload.get("causation_id"),
            event_schema_version=event_payload.get("event_schema_version", "1.0"),
            company_id=company_id,
            company_code=comp_code,
            product_id=product_id,
            source_database=event_payload.get("source_database", "smriti001"),
            source_document_type=event_payload["source_document_type"],
            source_document_id=event_payload["source_document_id"],
            source_document_line_id=event_payload.get("source_document_line_id"),
            psv_party_id=event_payload["psv_party_id"],
            host_customer_id=event_payload.get("host_customer_id"),
            delivery_location_id=event_payload.get("delivery_location_id"),
            store_code_snapshot=event_payload.get("store_code_snapshot"),
            invoice_id=event_payload.get("invoice_id"),
            invoice_line_id=event_payload.get("invoice_line_id"),
            receipt_id=event_payload.get("receipt_id"),
            staff_placement_id=event_payload.get("staff_placement_id"),
            approval_status=event_payload.get("approval_status", "APPROVED"),
            reported_by=event_payload.get("reported_by"),
            approval_reason=event_payload.get("approval_reason"),
            destination_type=event_payload.get("destination_type", "RETAIL_STORE"),
            destination_id=event_payload.get("destination_id"),
            psv_store_id=event_payload.get("psv_store_id"),
            sku=event_payload["sku"],
            movement_type=event_payload["movement_type"],
            quantity=Decimal(str(event_payload["quantity"])),
            source_event_created_at=sec_at,
            event_date=evt_dt,
            sync_status="PROJECTED"
        )
        psv_session.add(psv_event)

        # 2. Update or Create PSVStockBalance
        bal_stmt = select(PSVStockBalance).where(
            PSVStockBalance.psv_party_id == psv_event.psv_party_id,
            PSVStockBalance.sku == psv_event.sku,
        )
        if company_id:
            bal_stmt = bal_stmt.where(PSVStockBalance.company_id == company_id)
        else:
            bal_stmt = bal_stmt.where(PSVStockBalance.company_code == psv_event.company_code)

        bal = (await psv_session.execute(bal_stmt)).scalar_one_or_none()

        if not bal:
            bal = PSVStockBalance(
                id=f"psvb_{uuid.uuid4().hex[:16]}",
                company_id=company_id,
                company_code=psv_event.company_code,
                product_id=product_id,
                psv_party_id=psv_event.psv_party_id,
                psv_store_id=psv_event.psv_store_id,
                delivery_location_id=psv_event.delivery_location_id,
                store_code_snapshot=psv_event.store_code_snapshot,
                sku=psv_event.sku,
                billed_qty=Decimal("0.0000"),
                received_qty=Decimal("0.0000"),
                sold_qty=Decimal("0.0000"),
                returned_qty=Decimal("0.0000"),
                transferred_qty=Decimal("0.0000"),
                current_balance=Decimal("0.0000"),
                reconciliation_status="AUTO_MATCHED" if product_id else "PENDING_CATALOG_MAPPING",
            )
            psv_session.add(bal)
        else:
            if bal.company_id is None and company_id:
                bal.company_id = company_id
            if bal.product_id is None and product_id:
                bal.product_id = product_id
                bal.reconciliation_status = "AUTO_MATCHED"

        mtype = psv_event.movement_type.upper()
        qty = psv_event.quantity

        # Pending partner reports remain in the immutable event ledger but do
        # not alter the approved projection until reviewed.
        if psv_event.approval_status != "APPROVED":
            if commit:
                await psv_session.commit()
            else:
                await psv_session.flush()
            return {
                "status": "RECORDED_PENDING_APPROVAL",
                "source_event_id": source_event_id,
                "event_id": psv_event.event_id,
                "current_balance": float(bal.current_balance),
            }

        if mtype in ["GST_BILLED", "INVOICE", "INWARD", "BILLED_TO_PARTNER"]:
            bal.billed_qty += qty
            bal.current_balance += qty
        elif mtype in ["STORE_RECEIVED", "RECEIVED", "RECEIVED_AT_STORE"]:
            bal.received_qty += qty
        elif mtype in ["SOLD", "SOLD_THROUGH", "OUTWARD_SALE", "POS_SALE", "PARTNER_SALE"]:
            bal.sold_qty += qty
            bal.current_balance -= qty
        elif mtype in ["RETURNED", "SALES_RETURN"]:
            # F-02 fix: stock returned to the partner RESTORES their on-hand balance
            # (the partner received the goods back, so current_balance increases)
            bal.returned_qty += qty
            bal.current_balance += qty
        elif mtype in ["TRANSFERRED"]:
            bal.transferred_qty += qty
            bal.current_balance -= qty

        bal.last_reported_at = psv_event.event_date
        if bal.product_id:
            bal.reconciliation_status = "AUTO_MATCHED"
        else:
            bal.reconciliation_status = "PENDING_CATALOG_MAPPING"

        # F-04 + F-07: Recompute live party-level aggregate metrics after every approved event
        await cls._recompute_party_metrics(
            session=psv_session,
            party_id=psv_event.psv_party_id,
            company_id=company_id,
        )

        if commit:
            await psv_session.commit()
        else:
            await psv_session.flush()

        return {
            "status": "PROJECTED_SUCCESSFULLY",
            "source_event_id": source_event_id,
            "event_id": psv_event.event_id,
            "current_balance": float(bal.current_balance)
        }

    @classmethod
    async def _recompute_party_metrics(
        cls,
        session: AsyncSession,
        party_id: str,
        company_id: Optional[str],
    ) -> None:
        """
        F-04 + F-07: Recomputes and persists live aggregate metrics on PSVParty:
          - stock_count   : sum of current_balance across all SKU balances
          - sell_through  : totalSold / totalBilled * 100 (clamped 0-100)
          - weeks_of_cover: current_balance / (avg_daily_sold * 7), 0 if no sales
          - capital_locked: sum(current_balance_sku * product.mrp) joined via Product.sku

        Called after every APPROVED stock event projection. Skipped gracefully on
        errors so that a metric recompute failure never blocks the core projection path.
        """
        try:
            # 1. Aggregate balance totals for this party
            bal_agg_stmt = select(
                func.coalesce(func.sum(PSVStockBalance.current_balance), Decimal("0")).label("total_balance"),
                func.coalesce(func.sum(PSVStockBalance.billed_qty), Decimal("0")).label("total_billed"),
                func.coalesce(func.sum(PSVStockBalance.sold_qty), Decimal("0")).label("total_sold"),
            ).where(PSVStockBalance.psv_party_id == party_id)
            if company_id:
                bal_agg_stmt = bal_agg_stmt.where(PSVStockBalance.company_id == company_id)
            agg = (await session.execute(bal_agg_stmt)).one_or_none()
            if not agg:
                return

            total_balance = agg.total_balance or Decimal("0")
            total_billed  = agg.total_billed  or Decimal("0")
            total_sold    = agg.total_sold    or Decimal("0")

            # sell_through % (F-04)
            if total_billed > 0:
                sell_through = min(
                    Decimal("100.00"),
                    (total_sold / total_billed * 100).quantize(Decimal("0.01")),
                )
            else:
                sell_through = Decimal("0.00")

            # Partner aggregates span a reporting period and must not count as one sales day.
            sales_events_stmt = select(
                PSVStockEvent.event_date,
                PSVStockEvent.source_document_type,
                PSVStockEvent.source_document_id,
            ).where(
                PSVStockEvent.psv_party_id == party_id,
                PSVStockEvent.movement_type.in_(
                    ["SOLD", "SOLD_THROUGH", "OUTWARD_SALE", "POS_SALE", "PARTNER_SALE"]
                ),
                PSVStockEvent.approval_status == "APPROVED",
            )
            if company_id:
                sales_events_stmt = sales_events_stmt.where(PSVStockEvent.company_id == company_id)
            sales_events = (await session.execute(sales_events_stmt)).all()
            report_ids = {
                row.source_document_id
                for row in sales_events
                if row.source_document_type == "PARTNER_SALES_REPORT"
            }
            report_periods = []
            if report_ids:
                report_periods = (
                    await session.execute(
                        select(
                            PSVPartnerSalesReport.period_start,
                            PSVPartnerSalesReport.period_end,
                        ).where(
                            PSVPartnerSalesReport.report_id.in_(report_ids),
                            PSVPartnerSalesReport.status == "APPROVED",
                        )
                    )
                ).all()
            intervals = sorted((row.period_start, row.period_end) for row in report_periods)
            merged_intervals = []
            for start, end in intervals:
                if merged_intervals and start <= merged_intervals[-1][1] + timedelta(days=1):
                    merged_intervals[-1] = (
                        merged_intervals[-1][0],
                        max(merged_intervals[-1][1], end),
                    )
                else:
                    merged_intervals.append((start, end))
            report_day_count = sum((end - start).days + 1 for start, end in merged_intervals)
            uncovered_event_days = {
                row.event_date.date()
                for row in sales_events
                if row.source_document_type != "PARTNER_SALES_REPORT"
                and not any(start <= row.event_date.date() <= end for start, end in merged_intervals)
            }
            day_count = max(1, report_day_count + len(uncovered_event_days))
            avg_daily_sold = total_sold / max(1, day_count)
            if avg_daily_sold > 0 and total_balance > 0:
                weeks_of_cover = (total_balance / avg_daily_sold / 7).quantize(Decimal("0.01"))
            else:
                weeks_of_cover = Decimal("0.00")

            # 3. capital_locked via Product.mrp join (F-07)
            sku_bal_stmt = select(
                PSVStockBalance.sku,
                PSVStockBalance.current_balance,
            ).where(
                PSVStockBalance.psv_party_id == party_id,
                PSVStockBalance.current_balance > 0,
            )
            if company_id:
                sku_bal_stmt = sku_bal_stmt.where(PSVStockBalance.company_id == company_id)
            sku_rows = (await session.execute(sku_bal_stmt)).all()

            capital_locked = Decimal("0.00")
            if sku_rows:
                skus = [row.sku for row in sku_rows]
                prod_stmt = select(Product.sku, Product.mrp).where(
                    Product.sku.in_(skus),
                    Product.is_deleted.is_(False),
                )
                prod_rows = (await session.execute(prod_stmt)).all()
                mrp_map: Dict[str, Decimal] = {
                    row.sku: (Decimal(str(row.mrp)) if row.mrp else Decimal("0"))
                    for row in prod_rows
                }
                for row in sku_rows:
                    mrp = mrp_map.get(row.sku, Decimal("0"))
                    capital_locked += Decimal(str(row.current_balance)) * mrp

            # 4. Write all three metrics back to PSVParty
            party_stmt = select(PSVParty).where(PSVParty.id == party_id)
            party = (await session.execute(party_stmt)).scalar_one_or_none()
            if party:
                party.stock_count = int(max(0, float(total_balance)))
                party.sell_through = sell_through
                party.weeks_of_cover = weeks_of_cover
                party.capital_locked = capital_locked.quantize(Decimal("0.01"))

        except Exception as exc:  # noqa: BLE001
            # Metric recompute must never break the core projection path
            import logging
            logging.getLogger(__name__).warning(
                "PSV metric recompute failed for party %s: %s", party_id, exc
            )

    @classmethod
    async def approve_pending_event(
        cls,
        session: AsyncSession,
        event_id: str,
        company_id: str,
        approved_by: str,
    ) -> Dict[str, Any]:
        """
        F-08: Promotes a standalone PENDING PSV stock event to APPROVED and
        applies its deferred balance delta into psv_stock_balances. Receipt-
        linked events must be approved through the receipt-level workflow.

        Accepts either event_id (internal PK) or source_event_id (idempotency key).
        Returns a structured status dict consumed by the PATCH router endpoint.
        """
        # Resolve event by internal id or source_event_id
        evt_stmt = select(PSVStockEvent).where(
            (PSVStockEvent.event_id == event_id) | (PSVStockEvent.source_event_id == event_id)
        )
        event = (await session.execute(evt_stmt)).scalar_one_or_none()

        if not event:
            return {"status": "NOT_FOUND", "event_id": event_id}

        if event.approval_status == "APPROVED":
            return {
                "status": "ALREADY_APPROVED",
                "event_id": event.event_id,
                "source_event_id": event.source_event_id,
            }
        if event.receipt_id:
            return {
                "status": "RECEIPT_LEVEL_APPROVAL_REQUIRED",
                "event_id": event.event_id,
                "source_event_id": event.source_event_id,
                "receipt_id": event.receipt_id,
            }
        if event.approval_status != "PENDING":
            return {
                "status": "NOT_PENDING",
                "event_id": event.event_id,
                "approval_status": event.approval_status,
            }

        # Promote to APPROVED
        event.approval_status = "APPROVED"
        event.reported_by = approved_by
        event.sync_status = "PROJECTED"

        # Apply deferred balance delta (same logic as project_psv_stock_event)
        bal_stmt = select(PSVStockBalance).where(
            PSVStockBalance.psv_party_id == event.psv_party_id,
            PSVStockBalance.sku == event.sku,
        )
        if company_id:
            bal_stmt = bal_stmt.where(PSVStockBalance.company_id == company_id)
        bal = (await session.execute(bal_stmt)).scalar_one_or_none()

        if not bal:
            bal = PSVStockBalance(
                id=f"psvb_{__import__('uuid').uuid4().hex[:16]}",
                company_id=company_id,
                company_code=event.company_code,
                product_id=event.product_id,
                psv_party_id=event.psv_party_id,
                psv_store_id=event.psv_store_id,
                delivery_location_id=event.delivery_location_id,
                store_code_snapshot=event.store_code_snapshot,
                sku=event.sku,
                billed_qty=Decimal("0.0000"),
                received_qty=Decimal("0.0000"),
                sold_qty=Decimal("0.0000"),
                returned_qty=Decimal("0.0000"),
                transferred_qty=Decimal("0.0000"),
                current_balance=Decimal("0.0000"),
                reconciliation_status="PENDING_CATALOG_MAPPING",
            )
            session.add(bal)

        mtype = event.movement_type.upper()
        qty = event.quantity

        if mtype in ["GST_BILLED", "INVOICE", "INWARD", "BILLED_TO_PARTNER"]:
            bal.billed_qty += qty
            bal.current_balance += qty
        elif mtype in ["STORE_RECEIVED", "RECEIVED", "RECEIVED_AT_STORE"]:
            bal.received_qty += qty
        elif mtype in ["SOLD", "SOLD_THROUGH", "OUTWARD_SALE", "POS_SALE", "PARTNER_SALE"]:
            bal.sold_qty += qty
            bal.current_balance -= qty
        elif mtype in ["RETURNED", "SALES_RETURN"]:
            bal.returned_qty += qty
            bal.current_balance += qty  # F-02 fix: returns restore balance
        elif mtype in ["TRANSFERRED"]:
            bal.transferred_qty += qty
            bal.current_balance -= qty

        bal.last_reported_at = event.event_date
        bal.reconciliation_status = "AUTO_MATCHED" if bal.product_id else "PENDING_CATALOG_MAPPING"

        await cls._recompute_party_metrics(
            session=session,
            party_id=event.psv_party_id,
            company_id=company_id,
        )

        await session.commit()
        return {
            "status": "APPROVED_AND_PROJECTED",
            "event_id": event.event_id,
            "source_event_id": event.source_event_id,
            "psv_party_id": event.psv_party_id,
            "sku": event.sku,
            "movement_type": event.movement_type,
            "quantity": float(qty),
            "current_balance": float(bal.current_balance),
        }

    @classmethod
    async def get_scoped_party_visibility(
        cls,
        session: AsyncSession,
        company_code: str,
        party_id: str,
    ) -> PSVScopedVisibilityResponse:
        """
        Retrieves projected stock visibility strictly scoped to the requesting party.
        Prevents Party A from seeing Party B's balances.
        """
        clean_code = company_code.strip().upper()

        # Check party scope definition
        scope_stmt = select(PSVPartyScope).where(
            PSVPartyScope.party_id == party_id,
            PSVPartyScope.is_active.is_(True),
            PSVPartyScope.is_deleted.is_(False),
        )
        scope = (await session.execute(scope_stmt)).scalars().first()

        # Query PSV balances for this party
        bal_stmt = select(PSVStockBalance).where(
            PSVStockBalance.company_code == clean_code,
            PSVStockBalance.psv_party_id == party_id,
        )
        balances = (await session.execute(bal_stmt)).scalars().all()

        # F-09 + Multi-Brand/Principal: Load policy + scope filters
        allowed_patterns: List[str] = []
        allowed_brands: set[str] = set(b.casefold() for b in (scope.allowed_brands or []) if scope and b) if scope else set()
        allowed_cats: set[str] = set(c.casefold() for c in (scope.allowed_categories or []) if scope and c) if scope else set()
        allowed_principals: set[str] = set(p.casefold() for p in (scope.allowed_principal_ids or []) if scope and p) if scope else set()

        if scope and scope.policy_code:
            pol_stmt = select(PSVVisibilityPolicy).where(
                PSVVisibilityPolicy.policy_code == scope.policy_code,
                PSVVisibilityPolicy.is_active.is_(True),
                PSVVisibilityPolicy.is_deleted.is_(False),
            )
            policy = (await session.execute(pol_stmt)).scalars().first()
            if policy:
                if policy.allowed_sku_patterns:
                    allowed_patterns = list(policy.allowed_sku_patterns)
                if getattr(policy, "allowed_brands", None):
                    allowed_brands.update(b.casefold() for b in policy.allowed_brands if b)
                if getattr(policy, "allowed_principal_ids", None):
                    allowed_principals.update(p.casefold() for p in policy.allowed_principal_ids if p)

        # Look up matching Product rows so Brand / Category / Principal filters apply
        sku_product_map: Dict[str, Product] = {}
        bal_skus = [b.sku for b in balances if b.sku]
        if bal_skus and (allowed_brands or allowed_cats or allowed_principals):
            prod_rows = (
                await session.execute(
                    select(Product).where(or_(Product.sku.in_(bal_skus), Product.code.in_(bal_skus)))
                )
            ).scalars().all()
            for pr in prod_rows:
                if pr.sku:
                    sku_product_map[pr.sku] = pr
                if pr.code:
                    sku_product_map[pr.code] = pr

        from fnmatch import fnmatch

        def _sku_passes(sku: str) -> bool:
            """Returns True if sku passes SKU pattern, Brand, Category, and Principal filters."""
            if allowed_patterns and not any(fnmatch(sku, pat) for pat in allowed_patterns):
                return False
            if allowed_brands or allowed_cats or allowed_principals:
                pr = sku_product_map.get(sku)
                if not pr:
                    return False
                if allowed_brands and (pr.brand or "").casefold() not in allowed_brands:
                    return False
                if allowed_cats and (pr.category or "").casefold() not in allowed_cats:
                    return False
                if allowed_principals and (pr.vendor_code or "").casefold() not in allowed_principals:
                    return False
            return True

        items: List[PSVScopedBalanceItem] = []
        tot_units = Decimal("0.0000")

        for b in balances:
            # F-09: apply policy-scoped SKU pattern filter
            if not _sku_passes(b.sku):
                continue
            items.append(
                PSVScopedBalanceItem(
                    sku=b.sku,
                    billed_qty=b.billed_qty,
                    received_qty=b.received_qty,
                    sold_qty=b.sold_qty,
                    returned_qty=b.returned_qty,
                    current_balance=b.current_balance,
                    store_code=b.store_code_snapshot,
                    reconciliation_status=b.reconciliation_status,
                    stock_status=("SOLD_OUT" if b.current_balance <= 0 and b.sold_qty > 0 else "IN_STOCK"),
                )
            )
            tot_units += b.current_balance

        return PSVScopedVisibilityResponse(
            party_id=party_id,
            company_code=clean_code,
            is_scoped=True,
            policy_applied=scope.policy_code if scope else "DEFAULT_PARTY_ISOLATED",
            balances=items,
            total_projected_units=tot_units,
            total_skus_tracked=len(items),
        )
