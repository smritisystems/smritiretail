"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.16.0
Created      : 2026-08-14
Modified     : 2026-10-16
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import hashlib
import json
import uuid
from decimal import Decimal
from datetime import date, datetime, timedelta, timezone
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
    PSVReceipt,
    PSVReceiptLine,
    PSVVisibilityPolicy,
    PSVPartyScope,
)
from ..models.sales import SalesInvoice, SalesInvoiceItem
from ..models.crm import Customer, CustomerDeliveryLocation
from ..models.tenant import Company
from ..models.inventory import Product, ProductBatchStock, Warehouse
from ..models.item_master import Item, ItemBarcode, ItemVariant
from ..models.auth import User
from ..models.staff_placement import StaffPlacementAssignment
from ..models.commission import CommissionParticipant, CommissionRule, CommissionLedger
from ..models.control.control_models import ControlPSVConfig
from .system_parameter import SystemParameterService
from .partner_resolver import PartnerIdentifierResolver
from .product_code_parser import ProductCodeParser
from .stock_ledger_query import get_authoritative_stock_by_product
from ..schemas.psv import (
    PSVScopedVisibilityResponse,
    PSVScopedBalanceItem,
    PSVVisibilityPolicyCreateReq,
    PSVPartyScopeCreateReq,
    PSVQuantityReconciliationItem,
    PSVQuantityReconciliationSummary,
    PSVQuantityReconciliationResponse,
    PSVReceiveInvoiceReq,
    PSVReceiveInvoiceLineReq,
    PSVReceiveInvoiceResp,
    PSVReceiptRecord,
    PSVReceiptLineRecord,
    PSVReceiptListResponse,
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


class PSVProjectionService:
    """
    PSV Optional Visibility Projection Engine in SMRITI Retail OS.
    Processes stock movements into immutable psv_stock_events ledger and psv_stock_balances projection.
    Operates strictly as a non-authoritative shadow visibility layer.
    """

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
            PSVVisibilityPolicy.is_deleted == False,
        )
        pol = (await session.execute(stmt)).scalars().first()
        if not pol:
            pol = PSVVisibilityPolicy(
                id=f"psv_pol_{uuid.uuid4().hex[:12]}",
                company_id=company_id,
                policy_code=req.policy_code,
                name=req.name,
                allowed_sku_patterns=req.allowed_sku_patterns,
                max_lookback_days=req.max_lookback_days,
                is_active=True,
                is_deleted=False,
            )
            session.add(pol)
        else:
            pol.name = req.name
            pol.allowed_sku_patterns = req.allowed_sku_patterns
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
            PSVPartyScope.is_deleted == False,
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
                is_active=True,
                is_deleted=False,
            )
            session.add(scope)
        else:
            scope.policy_code = req.policy_code
            scope.allowed_branch_ids = req.allowed_branch_ids
            scope.allowed_categories = req.allowed_categories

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
        F-08: Promotes a PENDING PSV stock event to APPROVED and applies its
        deferred balance delta into psv_stock_balances.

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
            await cls.approve_receipt(
                session=session,
                company_id=company_id,
                receipt_id=event.receipt_id,
                reviewed_by=approved_by,
            )
            approved_event = (await session.execute(
                select(PSVStockEvent).where(
                    PSVStockEvent.event_id == event.event_id,
                    PSVStockEvent.company_id == company_id,
                )
            )).scalar_one_or_none()
            return {
                "status": "APPROVED_AND_PROJECTED",
                "event_id": event.event_id,
                "source_event_id": event.source_event_id,
                "receipt_id": event.receipt_id,
                "approval_status": approved_event.approval_status if approved_event else "APPROVED",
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
    async def _approve_receipt_event(
        cls,
        session: AsyncSession,
        event: PSVStockEvent,
        company_id: str,
    ) -> None:
        event.approval_status = "APPROVED"
        event.sync_status = "PROJECTED"

        bal_stmt = select(PSVStockBalance).where(
            PSVStockBalance.psv_party_id == event.psv_party_id,
            PSVStockBalance.sku == event.sku,
        )
        if company_id:
            bal_stmt = bal_stmt.where(PSVStockBalance.company_id == company_id)
        bal = (await session.execute(bal_stmt)).scalar_one_or_none()

        if not bal:
            bal = PSVStockBalance(
                id=f"psvb_{uuid.uuid4().hex[:16]}",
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

        movement_type = event.movement_type.upper()
        quantity = event.quantity
        if movement_type in ["GST_BILLED", "INVOICE", "INWARD", "BILLED_TO_PARTNER"]:
            bal.billed_qty += quantity
            bal.current_balance += quantity
        elif movement_type in ["STORE_RECEIVED", "RECEIVED", "RECEIVED_AT_STORE"]:
            bal.received_qty += quantity
        elif movement_type in ["SOLD", "SOLD_THROUGH", "OUTWARD_SALE", "POS_SALE", "PARTNER_SALE"]:
            bal.sold_qty += quantity
            bal.current_balance -= quantity
        elif movement_type in ["RETURNED", "SALES_RETURN"]:
            bal.returned_qty += quantity
            bal.current_balance += quantity
        elif movement_type == "TRANSFERRED":
            bal.transferred_qty += quantity
            bal.current_balance -= quantity

        bal.last_reported_at = event.event_date
        bal.reconciliation_status = "AUTO_MATCHED" if bal.product_id else "PENDING_CATALOG_MAPPING"

    @classmethod
    async def approve_receipt(
        cls,
        session: AsyncSession,
        company_id: str,
        receipt_id: str,
        reviewed_by: str,
        review_remarks: Optional[str] = None,
    ) -> PSVReceiptRecord:
        receipt = (await session.execute(
            select(PSVReceipt)
            .where(PSVReceipt.receipt_id == receipt_id, PSVReceipt.company_id == company_id)
            .options(selectinload(PSVReceipt.lines), selectinload(PSVReceipt.invoice))
            .with_for_update()
        )).scalar_one_or_none()
        if not receipt:
            raise HTTPException(status_code=404, detail="PSV receipt not found.")
        if receipt.status != "AWAITING_APPROVAL":
            raise HTTPException(status_code=409, detail=f"Receipt is {receipt.status.lower()} and cannot be approved.")

        events = (await session.execute(
            select(PSVStockEvent)
            .where(PSVStockEvent.receipt_id == receipt.receipt_id)
            .order_by(PSVStockEvent.event_id)
            .with_for_update()
        )).scalars().all()
        if any(event.approval_status != "PENDING" for event in events):
            raise HTTPException(status_code=409, detail="Receipt events are not all pending; no stock was changed.")

        for event in events:
            await cls._approve_receipt_event(session, event, company_id)

        receipt.status = "APPROVED"
        receipt.reviewed_by = reviewed_by
        receipt.reviewed_at = datetime.now(timezone.utc)
        receipt.review_remarks = review_remarks
        await cls._recompute_party_metrics(
            session=session,
            party_id=receipt.psv_party_id,
            company_id=company_id,
        )
        await session.commit()
        await session.refresh(receipt)
        return cls._receipt_record(receipt)

    @classmethod
    async def return_receipt(
        cls,
        session: AsyncSession,
        company_id: str,
        receipt_id: str,
        reviewed_by: str,
        review_remarks: str,
    ) -> PSVReceiptRecord:
        receipt = (await session.execute(
            select(PSVReceipt)
            .where(PSVReceipt.receipt_id == receipt_id, PSVReceipt.company_id == company_id)
            .options(selectinload(PSVReceipt.lines), selectinload(PSVReceipt.invoice))
            .with_for_update()
        )).scalar_one_or_none()
        if not receipt:
            raise HTTPException(status_code=404, detail="PSV receipt not found.")
        if receipt.status != "AWAITING_APPROVAL":
            raise HTTPException(status_code=409, detail=f"Receipt is {receipt.status.lower()} and cannot be returned.")
        if not review_remarks.strip():
            raise HTTPException(status_code=422, detail="Manager remarks are required when returning a receipt.")

        events = (await session.execute(
            select(PSVStockEvent)
            .where(PSVStockEvent.receipt_id == receipt.receipt_id)
            .with_for_update()
        )).scalars().all()
        if any(event.approval_status != "PENDING" for event in events):
            raise HTTPException(status_code=409, detail="Receipt events are not all pending; no status was changed.")

        for event in events:
            event.approval_status = "RETURNED"
        receipt.status = "RETURNED"
        receipt.reviewed_by = reviewed_by
        receipt.reviewed_at = datetime.now(timezone.utc)
        receipt.review_remarks = review_remarks.strip()
        await session.commit()
        await session.refresh(receipt)
        return cls._receipt_record(receipt)

    @staticmethod
    def _receipt_record(receipt: PSVReceipt) -> PSVReceiptRecord:
        lines: List[PSVReceiptLineRecord] = []
        expected_total = Decimal("0.0000")
        good_total = Decimal("0.0000")
        damaged_total = Decimal("0.0000")
        short_total = Decimal("0.0000")
        excess_total = Decimal("0.0000")
        for line in sorted(receipt.lines, key=lambda value: (value.sku, value.invoice_line_id)):
            expected = Decimal(str(line.expected_qty or 0))
            good = Decimal(str(line.good_qty or 0))
            damaged = Decimal(str(line.damaged_qty or 0))
            counted = good + damaged
            short = max(Decimal("0.0000"), expected - counted)
            excess = max(Decimal("0.0000"), counted - expected)
            expected_total += expected
            good_total += good
            damaged_total += damaged
            short_total += short
            excess_total += excess
            lines.append(PSVReceiptLineRecord(
                invoice_line_id=line.invoice_line_id,
                sku=line.sku,
                product_name=line.product_name,
                style_code=line.style_code,
                color=line.color,
                size=line.size,
                expected_qty=expected,
                good_qty=good,
                damaged_qty=damaged,
                counted_qty=counted,
                short_qty=short,
                excess_qty=excess,
                damaged_reason=line.damaged_reason,
                scanned_barcode_counts=line.scanned_barcode_counts or {},
                prefilled_barcode_counts=line.prefilled_barcode_counts or {},
            ))

        return PSVReceiptRecord(
            receipt_id=receipt.receipt_id,
            receipt_number=receipt.receipt_number,
            invoice_id=receipt.invoice_id,
            invoice_no=receipt.invoice_no,
            party_id=receipt.psv_party_id,
            party_name=receipt.party_name_snapshot,
            receipt_reference=receipt.receipt_reference,
            status=receipt.status,
            remarks=receipt.remarks,
            submitted_by=receipt.submitted_by,
            submitted_at=receipt.submitted_at,
            reviewed_by=receipt.reviewed_by,
            reviewed_at=receipt.reviewed_at,
            review_remarks=receipt.review_remarks,
            revision_of_receipt_id=receipt.revision_of_receipt_id,
            expected_qty=expected_total,
            good_qty=good_total,
            damaged_qty=damaged_total,
            counted_qty=good_total + damaged_total,
            short_qty=short_total,
            excess_qty=excess_total,
            lines=lines,
        )

    @classmethod
    async def get_receipts(
        cls,
        session: AsyncSession,
        company_id: str,
        status: Optional[str] = None,
        invoice_no: Optional[str] = None,
        party_id: Optional[str] = None,
        limit: int = 50,
        offset: int = 0,
    ) -> PSVReceiptListResponse:
        stmt = select(PSVReceipt).where(PSVReceipt.company_id == company_id)
        if status:
            stmt = stmt.where(PSVReceipt.status == status.strip().upper())
        if invoice_no:
            stmt = stmt.where(PSVReceipt.invoice_no.ilike(f"%{invoice_no.strip()}%"))
        if party_id:
            stmt = stmt.where(PSVReceipt.psv_party_id == party_id)
        total = await session.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        receipts = (await session.execute(
            stmt.options(selectinload(PSVReceipt.lines), selectinload(PSVReceipt.invoice))
            .order_by(PSVReceipt.submitted_at.desc(), PSVReceipt.receipt_id.desc())
            .offset(offset)
            .limit(limit)
        )).scalars().all()
        return PSVReceiptListResponse(
            items=[cls._receipt_record(receipt) for receipt in receipts],
            total=total,
            limit=limit,
            offset=offset,
        )

    @classmethod
    async def get_receipt(
        cls,
        session: AsyncSession,
        company_id: str,
        receipt_id: str,
    ) -> PSVReceiptRecord:
        receipt = (await session.execute(
            select(PSVReceipt)
            .where(PSVReceipt.receipt_id == receipt_id, PSVReceipt.company_id == company_id)
            .options(selectinload(PSVReceipt.lines), selectinload(PSVReceipt.invoice))
        )).scalar_one_or_none()
        if not receipt:
            raise HTTPException(status_code=404, detail="PSV receipt not found.")
        return cls._receipt_record(receipt)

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
            PSVPartyScope.is_active == True,
            PSVPartyScope.is_deleted == False,
        )
        scope = (await session.execute(scope_stmt)).scalars().first()

        # Query PSV balances for this party
        bal_stmt = select(PSVStockBalance).where(
            PSVStockBalance.company_code == clean_code,
            PSVStockBalance.psv_party_id == party_id,
        )
        balances = (await session.execute(bal_stmt)).scalars().all()

        # F-09: Load the visibility policy to get allowed_sku_patterns for this scope
        allowed_patterns: List[str] = []
        if scope and scope.policy_code:
            pol_stmt = select(PSVVisibilityPolicy).where(
                PSVVisibilityPolicy.policy_code == scope.policy_code,
                PSVVisibilityPolicy.is_active == True,
                PSVVisibilityPolicy.is_deleted == False,
            )
            policy = (await session.execute(pol_stmt)).scalars().first()
            if policy and policy.allowed_sku_patterns:
                allowed_patterns = list(policy.allowed_sku_patterns)

        from fnmatch import fnmatch

        def _sku_passes(sku: str) -> bool:
            """Returns True if sku matches any allowed pattern, or if no patterns are defined."""
            if not allowed_patterns:
                return True  # no restriction — all SKUs pass
            return any(fnmatch(sku, pat) for pat in allowed_patterns)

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

    @classmethod
    async def record_invoice_receipt(
        cls,
        session: AsyncSession,
        company_id: str,
        user_id: str,
        user_role: str,
        req: PSVReceiveInvoiceReq,
        commit: bool = True,
    ) -> PSVReceiveInvoiceResp:
        """
        Records physical goods receipt (and optional rejections) against a Sales Tax Invoice.
        
        Guarantees:
        1. Validates invoice exists and belongs to company_id tenant.
        2. Ensures invoice line items are projected into PSV (Document Qty).
        3. Identifies and matches items by invoice_line_id, SKU, or canonical (style, color, size) attributes.
        4. Supports partial receipts, excess receipts, and multiple receiving deliveries.
        5. Managerial approval rule: PENDING by default unless auto_approve requested by MANAGER/ADMIN.
        6. Pending receipts do NOT inflate available stock ledger until approved.
        7. Rejections are tracked with audit reason.
        """
        request_hash = _psv_receipt_request_hash(req)
        existing_receipt = (await session.execute(
            select(PSVReceipt)
            .where(
                PSVReceipt.company_id == company_id,
                PSVReceipt.client_idempotency_key == req.client_idempotency_key,
            )
            .options(selectinload(PSVReceipt.lines), selectinload(PSVReceipt.invoice))
        )).scalar_one_or_none()
        if existing_receipt:
            if existing_receipt.request_hash != request_hash:
                raise HTTPException(
                    status_code=409,
                    detail="This idempotency key was already used for a different receipt payload.",
                )
            return PSVReceiveInvoiceResp(
                status="ALREADY_RECORDED",
                invoice_id=existing_receipt.invoice_id,
                party_id=existing_receipt.psv_party_id,
                receipt_id=existing_receipt.receipt_id,
                receipt_number=existing_receipt.receipt_number,
                events_created=len(existing_receipt.events),
                approved_count=sum(event.approval_status == "APPROVED" for event in existing_receipt.events),
                pending_count=sum(event.approval_status == "PENDING" for event in existing_receipt.events),
                event_ids=[event.event_id for event in existing_receipt.events],
            )

        # 1. Fetch and lock invoice so open quantities cannot race.
        inv_stmt = (
            select(SalesInvoice)
            .where(
                SalesInvoice.id == req.invoice_id,
                SalesInvoice.company_id == company_id,
            )
            .options(selectinload(SalesInvoice.items))
            .with_for_update()
        )
        invoice = (await session.execute(inv_stmt)).scalar_one_or_none()
        if not invoice:
            raise HTTPException(status_code=404, detail="SMRITI-VAL-404: Sales Tax Invoice not found.")
        require_barcode_scan = await _psv_barcode_scan_required(session, company_id)

        # 2. Ensure invoice is projected into PSV
        await cls.project_posted_invoice(
            session=session,
            invoice_id=invoice.id,
            company_id=company_id,
        )

        # 3. Resolve party
        party_id = req.party_id
        if not party_id:
            # Look for party via delivery location or customer
            if invoice.delivery_location_id:
                party_res = await cls.resolve_or_create_store_psv_party(
                    session=session,
                    company_id=company_id,
                    delivery_location_id=invoice.delivery_location_id,
                    customer_id=invoice.customer_id,
                )
                party_id = party_res.get("psv_party_id")
            elif invoice.party_id:
                party_id = invoice.party_id
            elif invoice.customer_id:
                p = (await session.execute(
                    select(PSVParty.id)
                    .where(
                        PSVParty.company_id == company_id,
                        PSVParty.host_customer_id == invoice.customer_id,
                    )
                    .limit(1)
                )).scalar_one_or_none()
                party_id = p

        if not party_id:
            # Fallback to party from existing stock event for this invoice
            party_id = (await session.execute(
                select(PSVStockEvent.psv_party_id)
                .where(
                    PSVStockEvent.company_id == company_id,
                    PSVStockEvent.invoice_id == invoice.id,
                )
                .limit(1)
            )).scalar_one_or_none()

        if not party_id:
            raise HTTPException(
                status_code=400,
                detail="SMRITI-VAL-002: Unable to resolve PSV party for invoice. Please provide party_id.",
            )

        # 4. Determine approval permission
        clean_role = (user_role or "").strip().upper()
        is_manager = clean_role in ("MANAGER", "ADMIN")
        effective_approval_status = "APPROVED" if (req.auto_approve and is_manager) else "PENDING"

        # 5. Build lookup maps for canonical variant matching on invoice items
        invoice_lines_by_id = {str(item.id): item for item in invoice.items}
        invoice_lines_by_sku: Dict[str, List[SalesInvoiceItem]] = {}
        for invoice_item in invoice.items:
            invoice_lines_by_sku.setdefault((invoice_item.code or "").strip().upper(), []).append(invoice_item)

        # Load product attributes for invoice items
        prod_ids = [item.product_id for item in invoice.items if item.product_id]
        products_map = {}
        if prod_ids:
            p_rows = (await session.execute(
                select(Product).where(
                    Product.id.in_(prod_ids),
                    Product.company_id == company_id,
                    Product.is_deleted == False,
                )
            )).scalars().all()
            products_map = {p.id: p for p in p_rows}

        item_ids = {line.item_id for line in invoice.items if line.item_id}
        item_ids.update(product.item_id for product in products_map.values() if product.item_id)
        variant_ids = {line.variant_id for line in invoice.items if line.variant_id}
        variant_ids.update(product.item_variant_id for product in products_map.values() if product.item_variant_id)
        barcode_rows = []
        if item_ids or variant_ids:
            barcode_match = []
            if item_ids:
                barcode_match.append(ItemBarcode.item_id.in_(item_ids))
            if variant_ids:
                barcode_match.append(ItemBarcode.variant_id.in_(variant_ids))
            barcode_rows = (await session.execute(
                select(ItemBarcode).where(
                    ItemBarcode.company_id == company_id,
                    ItemBarcode.is_deleted.is_(False),
                    ItemBarcode.retired_at.is_(None),
                    or_(*barcode_match),
                )
            )).scalars().all()
        barcodes_by_item: Dict[str, List[str]] = {}
        barcodes_by_variant: Dict[str, List[str]] = {}
        for barcode_row in barcode_rows:
            if barcode_row.item_id:
                barcodes_by_item.setdefault(barcode_row.item_id, []).append(barcode_row.barcode)
            if barcode_row.variant_id:
                barcodes_by_variant.setdefault(barcode_row.variant_id, []).append(barcode_row.barcode)

        receipt_dt = req.receipt_date or datetime.now(timezone.utc)
        receipt_ref = req.receipt_reference or f"RECEIPT-{invoice.invoice_no}"
        request_by_line: Dict[str, PSVReceiveInvoiceLineReq] = {}
        for request_line in req.items:
            matched_line = invoice_lines_by_id.get(str(request_line.invoice_line_id)) if request_line.invoice_line_id else None
            if not matched_line and request_line.sku:
                sku_matches = invoice_lines_by_sku.get(request_line.sku.strip().upper(), [])
                if len(sku_matches) == 1:
                    matched_line = sku_matches[0]
            if not matched_line and any((request_line.style_code, request_line.color, request_line.size)):
                style = (request_line.style_code or "").strip().upper()
                color = (request_line.color or "").strip().upper()
                size = (request_line.size or "").strip().upper()
                attribute_matches = []
                for candidate in invoice.items:
                    product = products_map.get(candidate.product_id)
                    candidate_style = ((product.style_code if product else None) or "").strip().upper()
                    candidate_color = ((product.color if product else None) or "").strip().upper()
                    candidate_size = ((product.size if product else None) or "").strip().upper()
                    if (
                        (not style or style == candidate_style)
                        and (not color or color == candidate_color)
                        and (not size or size == candidate_size)
                    ):
                        attribute_matches.append(candidate)
                if len(attribute_matches) == 1:
                    matched_line = attribute_matches[0]
            if not matched_line:
                raise HTTPException(
                    status_code=400,
                    detail="Each receipt line must identify exactly one invoice line by ID, SKU, or variant attributes.",
                )
            line_id = str(matched_line.id)
            if line_id in request_by_line:
                raise HTTPException(status_code=400, detail="A receipt cannot contain the same invoice line twice.")
            request_by_line[line_id] = request_line
            if request_line.rejected_qty > Decimal("0.0000") and not (request_line.rejection_reason or "").strip():
                raise HTTPException(
                    status_code=422,
                    detail=f"Provide a reason for damaged units on invoice line '{line_id}'.",
                )

        revision_of = None
        if req.revision_of_receipt_id:
            revision_of = (await session.execute(
                select(PSVReceipt)
                .where(
                    PSVReceipt.receipt_id == req.revision_of_receipt_id,
                    PSVReceipt.company_id == company_id,
                )
                .with_for_update()
            )).scalar_one_or_none()
            if (
                not revision_of
                or revision_of.invoice_id != invoice.id
                or revision_of.status != "RETURNED"
            ):
                raise HTTPException(
                    status_code=409,
                    detail="Only a returned receipt for this invoice can be revised.",
                )

        active_receipt_id = await session.scalar(
            select(PSVReceipt.receipt_id)
            .where(
                PSVReceipt.company_id == company_id,
                PSVReceipt.invoice_id == invoice.id,
                PSVReceipt.status == "AWAITING_APPROVAL",
            )
            .limit(1)
        )
        if active_receipt_id:
            raise HTTPException(
                status_code=409,
                detail="This invoice already has a receipt awaiting manager review.",
            )

        previous_events = (await session.execute(
            select(PSVStockEvent).where(
                PSVStockEvent.company_id == company_id,
                PSVStockEvent.invoice_id == invoice.id,
            )
        )).scalars().all()
        prior_counted_by_line: Dict[str, Decimal] = {}
        for previous_event in previous_events:
            if previous_event.approval_status == "RETURNED":
                continue
            movement_type = previous_event.movement_type.upper()
            if movement_type not in {"STORE_RECEIVED", "RECEIVED", "RECEIVED_AT_STORE", "REJECTED", "STORE_REJECTED"}:
                continue
            if previous_event.approval_status not in {"PENDING", "APPROVED"}:
                continue
            line_key = str(previous_event.invoice_line_id or previous_event.source_document_line_id or "")
            if line_key:
                prior_counted_by_line[line_key] = (
                    prior_counted_by_line.get(line_key, Decimal("0.0000"))
                    + Decimal(str(previous_event.quantity or 0))
                )

        party_name = await session.scalar(
            select(PSVParty.name).where(
                PSVParty.id == party_id,
                PSVParty.company_id == company_id,
            )
        ) or invoice.customer_name or "Unknown Partner"
        receipt_id = f"psvr_{uuid.uuid4().hex[:24]}"
        receipt_number = f"RCV-{receipt_dt.year}-{uuid.uuid4().hex[:8].upper()}"
        receipt = PSVReceipt(
            receipt_id=receipt_id,
            receipt_number=receipt_number,
            company_id=company_id,
            invoice_id=invoice.id,
            invoice_no=invoice.invoice_no,
            psv_party_id=party_id,
            party_name_snapshot=party_name,
            client_idempotency_key=req.client_idempotency_key,
            request_hash=request_hash,
            status="APPROVED" if effective_approval_status == "APPROVED" else "AWAITING_APPROVAL",
            receipt_reference=req.receipt_reference,
            remarks=req.remarks,
            submitted_by=user_id,
            reviewed_by=user_id if effective_approval_status == "APPROVED" else None,
            reviewed_at=receipt_dt if effective_approval_status == "APPROVED" else None,
            revision_of_receipt_id=revision_of.receipt_id if revision_of else None,
            submitted_at=receipt_dt,
        )
        session.add(receipt)
        try:
            await session.flush()
        except IntegrityError:
            await session.rollback()
            duplicate = (await session.execute(
                select(PSVReceipt)
                .where(
                    PSVReceipt.company_id == company_id,
                    PSVReceipt.client_idempotency_key == req.client_idempotency_key,
                )
                .options(selectinload(PSVReceipt.lines), selectinload(PSVReceipt.events))
            )).scalar_one_or_none()
            if duplicate and duplicate.request_hash == request_hash:
                return PSVReceiveInvoiceResp(
                    status="ALREADY_RECORDED",
                    invoice_id=duplicate.invoice_id,
                    party_id=duplicate.psv_party_id,
                    receipt_id=duplicate.receipt_id,
                    receipt_number=duplicate.receipt_number,
                    events_created=len(duplicate.events),
                    approved_count=sum(event.approval_status == "APPROVED" for event in duplicate.events),
                    pending_count=sum(event.approval_status == "PENDING" for event in duplicate.events),
                    event_ids=[event.event_id for event in duplicate.events],
                )
            raise

        event_ids_created: List[str] = []
        approved_count = 0
        pending_count = 0

        async def reject_receipt_validation(detail: str, status_code: int = 400) -> None:
            await session.rollback()
            raise HTTPException(status_code=status_code, detail=detail)

        for matched_item in invoice.items:
            line_id_str = str(matched_item.id)
            r_line = request_by_line.get(line_id_str) or PSVReceiveInvoiceLineReq(
                invoice_line_id=line_id_str,
                sku=matched_item.code,
            )
            line_sku = matched_item.code
            prod_id = matched_item.product_id
            matched_product = products_map.get(prod_id)
            expected_open_qty = max(
                Decimal("0.0000"),
                Decimal(str(matched_item.quantity or 0))
                - prior_counted_by_line.get(line_id_str, Decimal("0.0000")),
            )
            received_line_total = r_line.received_qty + r_line.rejected_qty

            allowed_barcodes = _registered_barcodes_for_line(
                matched_product,
                matched_item.item_id if matched_item else None,
                matched_item.variant_id if matched_item else None,
                barcodes_by_item,
                barcodes_by_variant,
            )
            supplied_barcodes: Dict[str, int] = {}
            for barcode, count in r_line.scanned_barcode_counts.items():
                normalized = barcode.strip().upper()
                supplied_barcodes[normalized] = supplied_barcodes.get(normalized, 0) + count
            supplied_prefilled_barcodes: Dict[str, int] = {}
            for barcode, count in r_line.prefilled_barcode_counts.items():
                normalized = barcode.strip().upper()
                supplied_prefilled_barcodes[normalized] = supplied_prefilled_barcodes.get(normalized, 0) + count

            if received_line_total == Decimal("0.0000"):
                session.add(PSVReceiptLine(
                    receipt_line_id=f"psvrl_{uuid.uuid4().hex[:24]}",
                    receipt_id=receipt.receipt_id,
                    invoice_line_id=line_id_str,
                    sku=line_sku,
                    product_name=matched_item.name,
                    style_code=r_line.style_code or (matched_product.style_code if matched_product else None),
                    color=r_line.color or (matched_product.color if matched_product else None),
                    size=r_line.size or (matched_product.size if matched_product else None),
                    expected_qty=expected_open_qty,
                    good_qty=Decimal("0.0000"),
                    damaged_qty=Decimal("0.0000"),
                    damaged_reason=None,
                    scanned_barcode_counts={},
                    prefilled_barcode_counts={},
                ))
                continue

            if allowed_barcodes:
                if require_barcode_scan and (
                    not supplied_barcodes or supplied_prefilled_barcodes
                ):
                    await reject_receipt_validation(
                        f"Physically scan every received unit for invoice item '{line_sku}'."
                    )
                if not supplied_barcodes and not supplied_prefilled_barcodes:
                    await reject_receipt_validation(
                        f"Scan or confirm a registered barcode prefill for invoice item '{line_sku}' before recording receipt."
                    )
                unknown_barcodes = sorted(
                    (set(supplied_barcodes) | set(supplied_prefilled_barcodes)) - allowed_barcodes
                )
                if unknown_barcodes:
                    await reject_receipt_validation(f"Barcode does not match invoice item '{line_sku}'.")
                verified_qty = Decimal(
                    sum(supplied_barcodes.values()) + sum(supplied_prefilled_barcodes.values())
                )
                entered_qty = r_line.received_qty + r_line.rejected_qty
                if verified_qty != entered_qty:
                    await reject_receipt_validation(
                        "Barcode scan and confirmed-prefill counts must equal accepted quantity plus rejected quantity."
                    )
            elif supplied_barcodes or supplied_prefilled_barcodes:
                await reject_receipt_validation(
                    f"No registered barcode is available for invoice item '{line_sku}'; verify it by SKU."
                )
            elif not r_line.sku or r_line.sku.strip().upper() != line_sku.strip().upper():
                await reject_receipt_validation(
                    f"Confirm the exact invoice SKU '{line_sku}' when no registered barcode is available."
                )

            scan_summary = ""
            if r_line.scanned_barcode_counts:
                scan_summary = "; physical barcode scans: " + ", ".join(
                    f"{barcode} x {count}"
                    for barcode, count in sorted(supplied_barcodes.items())
                )
            if r_line.prefilled_barcode_counts:
                scan_summary += "; receiver-confirmed barcode prefill (not physically scanned): " + ", ".join(
                    f"{barcode} x {count}"
                    for barcode, count in sorted(supplied_prefilled_barcodes.items())
                )
            receipt_note = f"Receipt {receipt_ref}"
            if req.remarks:
                receipt_note += f"; remarks: {req.remarks.strip()}"
            receipt_note += scan_summary
            session.add(PSVReceiptLine(
                receipt_line_id=f"psvrl_{uuid.uuid4().hex[:24]}",
                receipt_id=receipt.receipt_id,
                invoice_line_id=line_id_str,
                sku=line_sku,
                product_name=matched_item.name,
                style_code=r_line.style_code or (matched_product.style_code if matched_product else None),
                color=r_line.color or (matched_product.color if matched_product else None),
                size=r_line.size or (matched_product.size if matched_product else None),
                expected_qty=expected_open_qty,
                good_qty=r_line.received_qty,
                damaged_qty=r_line.rejected_qty,
                damaged_reason=(r_line.rejection_reason or "").strip() or None,
                scanned_barcode_counts=supplied_barcodes,
                prefilled_barcode_counts=supplied_prefilled_barcodes,
            ))

            # Handle Received Qty
            if r_line.received_qty > Decimal("0"):
                sec_id = f"RCV-{invoice.id}-{line_id_str}-{uuid.uuid4().hex[:8]}"
                res = await cls.project_psv_stock_event(
                    psv_session=session,
                    event_payload={
                        "source_event_id": sec_id,
                        "correlation_id": f"SALES-INVOICE-{invoice.id}",
                        "company_id": company_id,
                        "company_code": company_id,
                        "product_id": prod_id,
                        "source_document_type": "STORE_RECEIPT",
                        "source_document_id": receipt_ref,
                        "source_document_line_id": line_id_str,
                        "psv_party_id": party_id,
                        "host_customer_id": invoice.customer_id,
                        "delivery_location_id": invoice.delivery_location_id,
                        "store_code_snapshot": invoice.delivery_store_code,
                        "invoice_id": invoice.id,
                        "invoice_line_id": line_id_str,
                        "receipt_id": receipt.receipt_id,
                        "sku": line_sku,
                        "movement_type": "STORE_RECEIVED",
                        "quantity": r_line.received_qty,
                        "source_event_created_at": receipt_dt,
                        "event_date": receipt_dt,
                        "approval_status": effective_approval_status,
                        "reported_by": user_id,
                        "approval_reason": receipt_note,
                    },
                    commit=False,
                )
                if "event_id" in res:
                    event_ids_created.append(res["event_id"])
                    if effective_approval_status == "APPROVED":
                        approved_count += 1
                    else:
                        pending_count += 1

            # Handle Rejected Qty
            if r_line.rejected_qty > Decimal("0"):
                rej_sec_id = f"REJ-{invoice.id}-{line_id_str}-{uuid.uuid4().hex[:8]}"
                rejection_note = r_line.rejection_reason or "Rejected during receiving inspection"
                if req.receipt_reference:
                    rejection_note = f"{rejection_note}; receipt: {req.receipt_reference.strip()}"
                if req.remarks:
                    rejection_note = f"{rejection_note}; remarks: {req.remarks.strip()}"
                res_rej = await cls.project_psv_stock_event(
                    psv_session=session,
                    event_payload={
                        "source_event_id": rej_sec_id,
                        "correlation_id": f"SALES-INVOICE-{invoice.id}",
                        "company_id": company_id,
                        "company_code": company_id,
                        "product_id": prod_id,
                        "source_document_type": "STORE_RECEIPT_REJECTION",
                        "source_document_id": receipt_ref,
                        "source_document_line_id": line_id_str,
                        "psv_party_id": party_id,
                        "host_customer_id": invoice.customer_id,
                        "delivery_location_id": invoice.delivery_location_id,
                        "store_code_snapshot": invoice.delivery_store_code,
                        "invoice_id": invoice.id,
                        "invoice_line_id": line_id_str,
                        "receipt_id": receipt.receipt_id,
                        "sku": line_sku,
                        "movement_type": "REJECTED",
                        "quantity": r_line.rejected_qty,
                        "source_event_created_at": receipt_dt,
                        "event_date": receipt_dt,
                        "approval_status": effective_approval_status,
                        "reported_by": user_id,
                        "approval_reason": f"{rejection_note}{scan_summary}",
                    },
                    commit=False,
                )
                if "event_id" in res_rej:
                    event_ids_created.append(res_rej["event_id"])
                    if effective_approval_status == "APPROVED":
                        approved_count += 1
                    else:
                        pending_count += 1

        if commit:
            await session.commit()
        else:
            await session.flush()

        return PSVReceiveInvoiceResp(
            status="RECORDED",
            invoice_id=invoice.id,
            party_id=party_id,
            receipt_id=receipt.receipt_id,
            receipt_number=receipt.receipt_number,
            events_created=len(event_ids_created),
            approved_count=approved_count,
            pending_count=pending_count,
            event_ids=event_ids_created,
        )

    @classmethod
    async def get_quantity_reconciliation(
        cls,
        session: AsyncSession,
        company_id: str,
        party_id: Optional[str] = None,
        customer_id: Optional[str] = None,
        store_code: Optional[str] = None,
        start_date: Optional[Any] = None,
        end_date: Optional[Any] = None,
        invoice_id: Optional[str] = None,
        invoice_no: Optional[str] = None,
        style_code: Optional[str] = None,
        color: Optional[str] = None,
        size: Optional[str] = None,
        approval_status: Optional[str] = None,
        reconciliation_status: Optional[str] = None,
        has_discrepancy: Optional[bool] = None,
        limit: int = 200,
        offset: int = 0,
        invoice_limit: Optional[int] = None,
        invoice_offset: int = 0,
    ) -> PSVQuantityReconciliationResponse:
        """
        Authoritative Quantity Reconciliation between Sales Tax Invoices, physical receiving records,
        pending approvals, and stock ledger.
        
        Calculates for each item:
          - Document Qty: Quantity recorded on the Sales Tax Invoice.
          - Received Qty: Physically received quantity (Approved + Pending).
          - Pending Approval Qty: Received quantity awaiting managerial review.
          - Approved Qty: Accepted and approved quantity.
          - Short Qty: max(0, Document Qty - Received Qty).
          - Excess Qty: max(0, Received Qty - Document Qty).
          - Rejected Qty: Quantity rejected during physical receiving inspection.
        
        Item identification prioritizes canonical Article/Style Code, Color, and Size
        in addition to SKU/barcode matching.
        """
        require_barcode_scan = await _psv_barcode_scan_required(session, company_id)

        # 1. Base query for active sales invoices for this company
        inv_stmt = select(SalesInvoice).where(
            SalesInvoice.company_id == company_id,
            SalesInvoice.status != "Cancelled",
        )

        if customer_id and customer_id.lower() not in {"all", "all customers", "null", ""}:
            clean_cid = customer_id.strip()
            inv_stmt = inv_stmt.where(
                or_(
                    SalesInvoice.customer_id == clean_cid,
                    SalesInvoice.customer_id.in_(
                        select(Customer.id).where(
                            Customer.company_id == company_id,
                            or_(Customer.id == clean_cid, Customer.code == clean_cid)
                        )
                    )
                )
            )

        if store_code and store_code.lower() not in {"all", "all stores", "all locations", "null", ""}:
            clean_store = store_code.strip()
            inv_stmt = inv_stmt.where(
                or_(
                    SalesInvoice.delivery_store_code == clean_store,
                    SalesInvoice.delivery_location_id.in_(
                        select(CustomerDeliveryLocation.id).where(
                            CustomerDeliveryLocation.company_id == company_id,
                            CustomerDeliveryLocation.store_code == clean_store,
                        )
                    )
                )
            )

        if start_date:
            try:
                s_dt = datetime.fromisoformat(str(start_date).split("T")[0]).date() if isinstance(start_date, str) else start_date
                inv_stmt = inv_stmt.where(SalesInvoice.date >= s_dt)
            except Exception:
                pass

        if end_date:
            try:
                e_dt = datetime.fromisoformat(str(end_date).split("T")[0]).date() if isinstance(end_date, str) else end_date
                inv_stmt = inv_stmt.where(SalesInvoice.date <= e_dt)
            except Exception:
                pass

        if invoice_id:
            inv_stmt = inv_stmt.where(SalesInvoice.id == invoice_id)

        if invoice_no:
            inv_stmt = inv_stmt.where(SalesInvoice.invoice_no.ilike(f"%{invoice_no.strip()}%"))

        if party_id:
            party = (await session.execute(
                select(PSVParty).where(PSVParty.id == party_id, PSVParty.company_id == company_id)
            )).scalar_one_or_none()
            if party:
                conds = [SalesInvoice.party_id == party_id]
                if party.delivery_location_id:
                    conds.append(SalesInvoice.delivery_location_id == party.delivery_location_id)
                if party.host_customer_id and party.store_code:
                    conds.append(and_(
                        SalesInvoice.customer_id == party.host_customer_id,
                        SalesInvoice.delivery_store_code == party.store_code,
                    ))
                elif party.host_customer_id:
                    conds.append(SalesInvoice.customer_id == party.host_customer_id)
                # Invoices linked via stock events
                evt_subq = select(PSVStockEvent.invoice_id).where(
                    PSVStockEvent.company_id == company_id,
                    PSVStockEvent.psv_party_id == party_id,
                    PSVStockEvent.invoice_id.isnot(None),
                )
                conds.append(SalesInvoice.id.in_(evt_subq))
                inv_stmt = inv_stmt.where(or_(*conds))
            else:
                inv_stmt = inv_stmt.where(SalesInvoice.party_id == party_id)

        total_invoice_count: Optional[int] = None
        if invoice_limit is not None:
            total_invoice_count = await session.scalar(
                select(func.count()).select_from(inv_stmt.order_by(None).subquery())
            )
            total_invoice_count = total_invoice_count or 0

        inv_stmt = inv_stmt.options(selectinload(SalesInvoice.items)).order_by(
            SalesInvoice.date.desc(),
            SalesInvoice.id.desc(),
        )
        if invoice_limit is not None:
            inv_stmt = inv_stmt.offset(invoice_offset).limit(invoice_limit)
        invoices = (await session.execute(inv_stmt)).scalars().all()
        pagination = None
        if invoice_limit is not None:
            invoice_count = len(invoices)
            pagination = {
                "total_invoices": total_invoice_count or 0,
                "invoice_offset": invoice_offset,
                "invoice_limit": invoice_limit,
                "invoice_count": invoice_count,
                "has_more": invoice_offset + invoice_count < (total_invoice_count or 0),
            }

        if not invoices:
            return PSVQuantityReconciliationResponse(
                summary=PSVQuantityReconciliationSummary(),
                items=[],
                pagination=pagination,
                require_barcode_scan=require_barcode_scan,
            )

        inv_ids = [inv.id for inv in invoices]

        # 2. Load all PSV Parties for party name / store code resolution
        parties = (await session.execute(
            select(PSVParty).where(PSVParty.company_id == company_id)
        )).scalars().all()
        party_by_loc = {p.delivery_location_id: p for p in parties if p.delivery_location_id}
        party_by_cust_store = {(p.host_customer_id, p.store_code): p for p in parties if p.host_customer_id and p.store_code}
        party_by_id = {p.id: p for p in parties}
        party_by_cust = {p.host_customer_id: p for p in parties if p.host_customer_id}

        # 3. Load all PSVStockEvent records linked to these invoices
        events = (await session.execute(
            select(PSVStockEvent).where(
                PSVStockEvent.company_id == company_id,
                PSVStockEvent.invoice_id.in_(inv_ids),
            )
        )).scalars().all()

        from collections import defaultdict
        events_by_inv_line = defaultdict(list)
        events_by_inv_sku = defaultdict(list)
        events_by_inv_prod = defaultdict(list)

        for ev in events:
            if ev.invoice_line_id:
                events_by_inv_line[(ev.invoice_id, str(ev.invoice_line_id))].append(ev)
            if ev.sku:
                events_by_inv_sku[(ev.invoice_id, ev.sku.strip().upper())].append(ev)
            if ev.product_id:
                events_by_inv_prod[(ev.invoice_id, ev.product_id)].append(ev)

        # 4. Batch load Products, Items, and ItemVariants for catalog attribute resolution
        all_items = [line for inv in invoices for line in inv.items]
        prod_ids = list({line.product_id for line in all_items if line.product_id})
        item_ids = list({line.item_id for line in all_items if line.item_id})
        var_ids = list({line.variant_id for line in all_items if line.variant_id})

        products_map: Dict[str, Product] = {}
        if prod_ids:
            p_rows = (await session.execute(
                select(Product).where(
                    Product.id.in_(prod_ids),
                    Product.company_id == company_id,
                    Product.is_deleted == False,
                )
            )).scalars().all()
            products_map = {p.id: p for p in p_rows}

        items_map: Dict[str, Item] = {}
        if item_ids:
            i_rows = (await session.execute(select(Item).where(Item.id.in_(item_ids)))).scalars().all()
            items_map = {i.id: i for i in i_rows}

        variants_map: Dict[str, ItemVariant] = {}
        if var_ids:
            v_rows = (await session.execute(select(ItemVariant).where(ItemVariant.id.in_(var_ids)))).scalars().all()
            variants_map = {v.id: v for v in v_rows}

        catalog_item_ids = {line.item_id for line in all_items if line.item_id}
        catalog_item_ids.update(product.item_id for product in products_map.values() if product.item_id)
        catalog_variant_ids = {line.variant_id for line in all_items if line.variant_id}
        catalog_variant_ids.update(product.item_variant_id for product in products_map.values() if product.item_variant_id)
        barcode_rows = []
        if catalog_item_ids or catalog_variant_ids:
            barcode_match = []
            if catalog_item_ids:
                barcode_match.append(ItemBarcode.item_id.in_(catalog_item_ids))
            if catalog_variant_ids:
                barcode_match.append(ItemBarcode.variant_id.in_(catalog_variant_ids))
            barcode_rows = (await session.execute(
                select(ItemBarcode).where(
                    ItemBarcode.company_id == company_id,
                    ItemBarcode.is_deleted == False,
                    ItemBarcode.retired_at.is_(None),
                    or_(*barcode_match),
                )
            )).scalars().all()
        barcodes_by_item: Dict[str, List[str]] = {}
        barcodes_by_variant: Dict[str, List[str]] = {}
        for barcode_row in barcode_rows:
            if barcode_row.item_id:
                barcodes_by_item.setdefault(barcode_row.item_id, []).append(barcode_row.barcode)
            if barcode_row.variant_id:
                barcodes_by_variant.setdefault(barcode_row.variant_id, []).append(barcode_row.barcode)

        # 5. Process each invoice item and compute quantity reconciliation
        all_reconciled_items: List[PSVQuantityReconciliationItem] = []

        total_doc_qty = Decimal("0.0000")
        total_rec_qty = Decimal("0.0000")
        total_pen_qty = Decimal("0.0000")
        total_app_qty = Decimal("0.0000")
        total_short_qty = Decimal("0.0000")
        total_excess_qty = Decimal("0.0000")
        total_rej_qty = Decimal("0.0000")
        reconciled_cnt = 0
        discrepancy_cnt = 0
        pending_cnt = 0

        clean_filter_style = style_code.strip().upper() if style_code else None
        clean_filter_color = color.strip().upper() if color else None
        clean_filter_size = size.strip().upper() if size else None
        clean_filter_app_status = approval_status.strip().upper() if approval_status else None
        clean_filter_rec_status = reconciliation_status.strip().upper() if reconciliation_status else None
        product_parser = ProductCodeParser()

        for inv in invoices:
            party = (
                party_by_id.get(inv.party_id)
                or party_by_loc.get(inv.delivery_location_id)
                or party_by_cust_store.get((inv.customer_id, inv.delivery_store_code))
                or party_by_cust.get(inv.customer_id)
            )
            p_id = party.id if party else (inv.party_id or f"unassigned-{inv.customer_id or 'unknown'}")
            p_name = party.name if party else (inv.customer_name or "Unknown Party")
            s_code = party.store_code if party else (inv.delivery_store_code or None)
            d_loc_id = party.delivery_location_id if party else inv.delivery_location_id

            for line in inv.items:
                doc_qty = Decimal(str(line.quantity or 0))

                # Resolve catalog attributes
                prod = products_map.get(line.product_id)
                itm = items_map.get(line.item_id) or (items_map.get(prod.item_id) if prod and prod.item_id else None)
                var = variants_map.get(line.variant_id) or (variants_map.get(prod.item_variant_id) if prod and prod.item_variant_id else None)

                # Attribute-Based Product Code Parsing (e.g. SND-06-G-BLUE-41)
                parsed_code = product_parser.parse(line.code) if line.code else None

                i_style = prod.style_code if prod and prod.style_code else (itm.style_code if itm and itm.style_code else (parsed_code.article_code if parsed_code else None))
                i_vendor = getattr(prod, "vendor_code", None) or (parsed_code.vendor_code if parsed_code else None)
                i_color = prod.color if prod and prod.color else (var.color if var and var.color else (parsed_code.color_normalized or parsed_code.color if parsed_code else None))
                i_size = prod.size if prod and prod.size else (var.size if var and var.size else (parsed_code.size_normalized or parsed_code.size if parsed_code else None))
                i_mrp = prod.mrp if prod and prod.mrp is not None else getattr(line, "mrp", None)
                i_price = Decimal(str(line.price or 0)) if line.price is not None else None
                item_id = line.item_id or (prod.item_id if prod else None)
                variant_id = line.variant_id or (prod.item_variant_id if prod else None)
                line_barcodes = _registered_barcodes_for_line(
                    prod,
                    item_id,
                    variant_id,
                    barcodes_by_item,
                    barcodes_by_variant,
                )

                # Match receiving and rejection events
                matched_events: List[PSVStockEvent] = []
                line_str_id = str(line.id)

                # 1. Direct line match
                if (inv.id, line_str_id) in events_by_inv_line:
                    matched_events.extend(events_by_inv_line[(inv.id, line_str_id)])

                # 2. SKU match (fallback if line id not stamped on event)
                line_sku_clean = (line.code or "").strip().upper()
                if (inv.id, line_sku_clean) in events_by_inv_sku:
                    for ev in events_by_inv_sku[(inv.id, line_sku_clean)]:
                        if ev not in matched_events and not ev.invoice_line_id:
                            matched_events.append(ev)

                # 3. Product ID match (fallback)
                if line.product_id and (inv.id, line.product_id) in events_by_inv_prod:
                    for ev in events_by_inv_prod[(inv.id, line.product_id)]:
                        if ev not in matched_events and not ev.invoice_line_id:
                            matched_events.append(ev)

                # 4. Attribute-based match fallback (Article + Vendor + Color + Size)
                if not matched_events:
                    line_dict = {
                        "code": line.code,
                        "style_code": i_style,
                        "color": i_color,
                        "size": i_size,
                    }
                    for ev in events:
                        if ev.invoice_id == inv.id and not ev.invoice_line_id and ev not in matched_events:
                            ev_dict = {"code": ev.sku}
                            if product_parser.match_attributes(line_dict, ev_dict):
                                matched_events.append(ev)

                # Aggregate quantities
                app_qty = Decimal("0.0000")
                good_pen_qty = Decimal("0.0000")
                pen_qty = Decimal("0.0000")
                rej_qty = Decimal("0.0000")
                pen_ids: List[str] = []
                pending_receipt_ids: List[str] = []

                for ev in matched_events:
                    if ev.approval_status == "RETURNED":
                        continue
                    mtype = ev.movement_type.upper()
                    eqty = Decimal(str(ev.quantity or 0))
                    if mtype in ("STORE_RECEIVED", "RECEIVED", "RECEIVED_AT_STORE"):
                        if ev.approval_status == "APPROVED":
                            app_qty += eqty
                        else:
                            good_pen_qty += eqty
                            pen_qty += eqty
                            pen_ids.append(ev.event_id)
                            if ev.receipt_id and ev.receipt_id not in pending_receipt_ids:
                                pending_receipt_ids.append(ev.receipt_id)
                    elif mtype in ("REJECTED", "STORE_REJECTED"):
                        rej_qty += eqty
                        if ev.approval_status != "APPROVED":
                            pen_qty += eqty
                            pen_ids.append(ev.event_id)
                            if ev.receipt_id and ev.receipt_id not in pending_receipt_ids:
                                pending_receipt_ids.append(ev.receipt_id)

                rec_qty = app_qty + good_pen_qty
                counted_qty = rec_qty + rej_qty
                s_qty = max(Decimal("0.0000"), doc_qty - counted_qty)
                e_qty = max(Decimal("0.0000"), counted_qty - doc_qty)

                # Determine reconciliation and workflow status
                if counted_qty == Decimal("0.0000"):
                    r_status = "READY_FOR_RECEIVING"
                    w_status = "Ready for Receiving"
                elif pen_qty > Decimal("0.0000"):
                    r_status = "PENDING_APPROVAL"
                    w_status = "Pending Approval"
                elif s_qty > Decimal("0.0000"):
                    r_status = "SHORTAGE"
                    w_status = "Discrepancy: Shortage"
                elif e_qty > Decimal("0.0000"):
                    r_status = "EXCESS"
                    w_status = "Discrepancy: Excess"
                elif rej_qty > Decimal("0.0000"):
                    r_status = "HAS_REJECTIONS"
                    w_status = "Has Rejections"
                else:
                    r_status = "RECONCILED"
                    w_status = "Reconciled"

                # Filters evaluation
                if clean_filter_style and (i_style or "").strip().upper() != clean_filter_style:
                    continue
                if clean_filter_color and (i_color or "").strip().upper() != clean_filter_color:
                    continue
                if clean_filter_size and (i_size or "").strip().upper() != clean_filter_size:
                    continue
                if clean_filter_rec_status:
                    if clean_filter_rec_status in ("UNRECEIVED", "READY_FOR_RECEIVING"):
                        if r_status not in ("UNRECEIVED", "READY_FOR_RECEIVING"):
                            continue
                    elif r_status.upper() != clean_filter_rec_status:
                        continue
                if clean_filter_app_status == "PENDING" and pen_qty <= Decimal("0.0000"):
                    continue
                if clean_filter_app_status == "APPROVED" and (app_qty <= Decimal("0.0000") or pen_qty > Decimal("0.0000")):
                    continue
                if has_discrepancy is True and not (s_qty > Decimal("0") or e_qty > Decimal("0") or rej_qty > Decimal("0") or pen_qty > Decimal("0")):
                    continue
                if has_discrepancy is False and (s_qty > Decimal("0") or e_qty > Decimal("0") or rej_qty > Decimal("0") or pen_qty > Decimal("0")):
                    continue

                # Accumulate summary stats
                total_doc_qty += doc_qty
                total_rec_qty += rec_qty
                total_pen_qty += pen_qty
                total_app_qty += app_qty
                total_short_qty += s_qty
                total_excess_qty += e_qty
                total_rej_qty += rej_qty

                if r_status == "RECONCILED":
                    reconciled_cnt += 1
                if s_qty > Decimal("0") or e_qty > Decimal("0") or rej_qty > Decimal("0"):
                    discrepancy_cnt += 1
                if pen_qty > Decimal("0"):
                    pending_cnt += 1

                inv_date_str = inv.date.isoformat() if inv.date else None
                recon_item = PSVQuantityReconciliationItem(
                    invoice_id=inv.id,
                    invoice_no=inv.invoice_no,
                    invoice_date=inv_date_str,
                    party_id=p_id,
                    party_name=p_name,
                    store_code=s_code,
                    delivery_location_id=d_loc_id,
                    invoice_line_id=line_str_id,
                    sku=line.code,
                    barcodes=sorted(line_barcodes),
                    product_name=line.name or (prod.name if prod else line.code),
                    style_code=i_style,
                    vendor_code=i_vendor,
                    color=i_color,
                    size=i_size,
                    mrp=Decimal(str(i_mrp)) if i_mrp is not None else None,
                    unit_price=i_price,
                    gst_rate=Decimal(str(line.gst_rate)) if line.gst_rate is not None else None,
                    tax_amount=Decimal(str(line.tax_amount)) if line.tax_amount is not None else None,
                    taxable_value=Decimal(str(line.taxable_value)) if line.taxable_value is not None else None,
                    total_amount=Decimal(str(line.total_amount)) if line.total_amount is not None else None,
                    document_qty=doc_qty,
                    received_qty=rec_qty,
                    counted_qty=counted_qty,
                    pending_approval_qty=pen_qty,
                    approved_qty=app_qty,
                    short_qty=s_qty,
                    excess_qty=e_qty,
                    rejected_qty=rej_qty,
                    reconciliation_status=r_status,
                    workflow_status=w_status,
                    events_count=len([e for e in matched_events if e.movement_type.upper() not in ("BILLED_TO_PARTNER", "INVOICE", "GST_BILLED")]),
                    pending_event_ids=pen_ids,
                    pending_receipt_ids=pending_receipt_ids,
                )
                all_reconciled_items.append(recon_item)

        summary = PSVQuantityReconciliationSummary(
            total_items=len(all_reconciled_items),
            total_document_qty=total_doc_qty,
            total_received_qty=total_rec_qty,
            total_counted_qty=total_rec_qty + total_rej_qty,
            total_pending_approval_qty=total_pen_qty,
            total_approved_qty=total_app_qty,
            total_short_qty=total_short_qty,
            total_excess_qty=total_excess_qty,
            total_rejected_qty=total_rej_qty,
            reconciled_count=reconciled_cnt,
            discrepancy_count=discrepancy_cnt,
            pending_approval_count=pending_cnt,
        )

        paged_items = (
            all_reconciled_items
            if invoice_limit is not None
            else all_reconciled_items[offset : offset + limit]
        )

        return PSVQuantityReconciliationResponse(
            summary=summary,
            items=paged_items,
            pagination=pagination,
            require_barcode_scan=require_barcode_scan,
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
