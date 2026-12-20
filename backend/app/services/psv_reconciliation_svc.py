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
@SmritiCapability(entity="stock_movement", capability="warehouse.wave_execution", role="ADAPTER", canonicalOwner="backend/app/services/psv_projection.py")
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
from .psv_projection_core import (
    PSV_REQUIRE_BARCODE_SCAN_PARAM,
    _psv_barcode_scan_required,
    _psv_receipt_request_hash,
    _registered_barcodes_for_line,
)


class PSVReconciliationMixin:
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

