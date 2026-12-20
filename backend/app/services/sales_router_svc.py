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
    entity="sales_invoice",
    capability="sales_invoice.transaction_browser",
    role="ADAPTER",
    canonicalOwner="src/components/billing/InvoicingTransactionBrowserModal.tsx"
)
"""

from datetime import datetime, timezone
from decimal import Decimal
from typing import Any, Dict, List, Optional

from fastapi import HTTPException
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..api.deps import TenantContext
from ..models.dispatch_batch import DispatchBatch, DispatchBatchInvoice
from ..models.distribution import EWayBill
from ..models.sales import SalesInvoice
from ..schemas.sales import EWayBillCreate, EWayBillResponse
from .identity.engine import IdentityEngine
from .outbox_service import OutboxService
from .transaction_integrity_engine import TransactionIntegrityEngine


class SalesRouterService:
    """ORM persistence helpers extracted from sales and dispatch_invoicing routers."""

    @staticmethod
    async def free_cancelled_invoice_numbers(
        db: AsyncSession,
        company_id: str,
        invoice_nos: List[str],
    ) -> Dict[str, Any]:
        freed, not_found = [], []
        for no in invoice_nos:
            stmt = select(SalesInvoice).where(
                SalesInvoice.invoice_no == no,
                SalesInvoice.company_id == company_id,
                SalesInvoice.is_deleted.is_(True),
                SalesInvoice.status == "Cancelled",
            )
            inv = (await db.execute(stmt)).scalars().first()
            if not inv:
                not_found.append(no)
                continue
            inv.invoice_no = f"{no}_VOID_{inv.id[:8]}"
            inv.modified_at = datetime.now(timezone.utc)
            db.add(inv)
            freed.append(no)
        await db.commit()
        return {
            "freed": freed,
            "not_found": not_found,
            "message": f"Freed {len(freed)} slot(s); {len(not_found)} not found or not cancelled.",
        }

    @staticmethod
    async def create_eway_bill(
        db: AsyncSession,
        tenant_ctx: TenantContext,
        req: EWayBillCreate,
    ) -> EWayBillResponse:
        inv = (
            await db.execute(
                select(SalesInvoice)
                .where(
                    SalesInvoice.id == req.invoice_id,
                    SalesInvoice.company_id == tenant_ctx.company_id,
                )
                .with_for_update()
            )
        ).scalars().first()
        if not inv:
            raise HTTPException(status_code=404, detail=f"Sales invoice '{req.invoice_id}' not found.")

        existing_ewb = (
            await db.execute(
                select(EWayBill).where(
                    EWayBill.invoice_id == req.invoice_id,
                    EWayBill.company_id == tenant_ctx.company_id,
                )
            )
        ).scalars().first()
        if existing_ewb:
            if req.eway_bill_no and req.eway_bill_no != existing_ewb.eway_bill_no:
                raise HTTPException(
                    status_code=409,
                    detail=f"SMRITI-EWB-001: Sales invoice '{inv.invoice_no}' already has an active E-Way Bill ({existing_ewb.eway_bill_no}). Duplicate dispatch generation blocked.",
                )
            return EWayBillResponse(
                id=existing_ewb.id,
                identity_code=existing_ewb.identity_code,
                eway_bill_no=existing_ewb.eway_bill_no,
                invoice_id=existing_ewb.invoice_id,
                consignment_value=existing_ewb.consignment_value or Decimal("0.00"),
                transporter_id=existing_ewb.transporter_id,
                transporter_name=existing_ewb.transporter_name,
                transport_mode=existing_ewb.transport_mode,
                vehicle_no=existing_ewb.vehicle_no,
                distance_km=existing_ewb.distance_km,
                status=existing_ewb.status or "DISPATCHED",
                created_at=existing_ewb.created_at,
            )

        async with TransactionIntegrityEngine.guard(
            session=db,
            company_id=tenant_ctx.company_id,
            entity_type="EWAY_BILL",
            idempotency_key=req.eway_bill_no or f"EWB:{req.invoice_id}",
            business_key=req.eway_bill_no or req.invoice_id,
            request_payload=req,
            commit=True,
        ) as guard:
            tech_id, id_code = await IdentityEngine.allocate_internal(
                session=db,
                entity_type="EWAY_BILL",
                group_code="TAX",
                company_id=tenant_ctx.company_id,
                branch_id=tenant_ctx.branch_id,
                purpose="EWAY_BILL_CREATION",
            )
            ewb_id = tech_id
            ewb_no = req.eway_bill_no or id_code

            if req.eway_bill_no and req.eway_bill_no != id_code:
                try:
                    await IdentityEngine.register_alias(
                        session=db,
                        entity_type="EWAY_BILL",
                        entity_id=ewb_id,
                        alias_code=req.eway_bill_no,
                        alias_type="NIC_EWAY",
                        source_system="NIC_PORTAL",
                        canonical_identity_code=id_code,
                        company_id=tenant_ctx.company_id,
                        branch_id=tenant_ctx.branch_id,
                        notes="Statutory NIC E-Way Bill Number",
                    )
                except ValueError as ve:
                    raise HTTPException(
                        status_code=409,
                        detail=f"SMRITI-EWB-002: Alias collision for E-Way Bill number '{req.eway_bill_no}': {ve}",
                    )

            ewb = EWayBill(
                id=ewb_id,
                uuid=ewb_id,
                identity_code=id_code,
                eway_bill_no=ewb_no,
                invoice_id=req.invoice_id,
                consignment_value=req.consignment_value or Decimal("0.00"),
                transporter_id=req.transporter_id,
                transporter_name=req.transporter_name,
                transport_mode=req.transport_mode or "Road",
                vehicle_no=req.vehicle_no,
                distance_km=req.distance_km or Decimal("0.00"),
                status=req.status or "DISPATCHED",
                company_id=tenant_ctx.company_id,
                branch_id=tenant_ctx.branch_id,
                created_at=datetime.now(timezone.utc),
            )
            db.add(ewb)
            inv.eway_bill_no = ewb_no

            await OutboxService.record_event(
                session=db,
                target_channel="SALES_DISPATCH_QUEUE",
                event_type="EWAY_BILL_DISPATCH_RECORDED",
                aggregate_type="EWayBill",
                aggregate_id=ewb_id,
                company_id=tenant_ctx.company_id,
                branch_id=tenant_ctx.branch_id,
                payload={
                    "eway_bill_no": ewb_no,
                    "identity_code": id_code,
                    "invoice_id": req.invoice_id,
                    "vehicle_no": req.vehicle_no,
                    "transporter_name": req.transporter_name,
                    "consignment_value": str(req.consignment_value or Decimal("0.00")),
                },
            )
            guard.complete(document_id=ewb_id, document_no=ewb_no)

        return EWayBillResponse(
            id=ewb_id,
            identity_code=id_code,
            eway_bill_no=ewb_no,
            invoice_id=req.invoice_id,
            consignment_value=req.consignment_value or Decimal("0.00"),
            transporter_id=req.transporter_id,
            transporter_name=req.transporter_name,
            transport_mode=req.transport_mode,
            vehicle_no=req.vehicle_no,
            distance_km=req.distance_km,
            status=req.status or "DISPATCHED",
            created_at=ewb.created_at,
        )

    @staticmethod
    async def list_eway_bills(
        db: AsyncSession,
        tenant_ctx: TenantContext,
    ) -> List[EWayBillResponse]:
        res = await db.execute(
            select(EWayBill)
            .where(
                EWayBill.company_id == tenant_ctx.company_id,
                EWayBill.branch_id == tenant_ctx.branch_id,
            )
            .order_by(EWayBill.created_at.desc())
        )
        return [EWayBillResponse.model_validate(r) for r in res.scalars().all()]

    @staticmethod
    async def persist_dispatch_batch(
        db: AsyncSession,
        *,
        batch_id: str,
        company_id: str,
        branch_id: str,
        audit_token: str,
        sheet_name: Optional[str],
        zip_path: str,
        username: str,
        db_invoices: List[DispatchBatchInvoice],
    ) -> None:
        db_batch = DispatchBatch(
            id=batch_id,
            batch_ref=batch_id,
            company_id=company_id,
            branch_id=branch_id,
            source_filename=audit_token,
            sheet_name=sheet_name,
            preflight_status="AUDITED",
            total_stores=len(db_invoices),
            ready_stores=len(db_invoices),
            batch_status="GENERATED",
            package_path=zip_path,
            created_by=username,
        )
        db.add(db_batch)
        for dbi in db_invoices:
            db.add(dbi)
        await db.commit()

    @staticmethod
    async def get_dispatch_batch_package_path(db: AsyncSession, batch_id: str) -> Optional[str]:
        res = await db.execute(select(DispatchBatch).where(DispatchBatch.id == batch_id))
        batch_row = res.scalar_one_or_none()
        return batch_row.package_path if batch_row else None

    @staticmethod
    async def list_recent_dispatch_batches(db: AsyncSession) -> List[Dict[str, Any]]:
        res = await db.execute(
            select(DispatchBatch)
            .where(DispatchBatch.batch_status == "GENERATED")
            .order_by(desc(DispatchBatch.created_at))
            .limit(50)
        )
        batches = res.scalars().all()
        return [
            {
                "batch_id": b.id,
                "batch_ref": b.batch_ref,
                "filename": f"Dispatch_Package_{b.id}.zip",
                "invoice_date": str(b.source_filename),
                "total_invoices": b.total_stores,
                "created_at": b.created_at.isoformat() if b.created_at else None,
                "download_url": f"/api/v1/dispatch-invoicing/batches/{b.id}/download-zip",
            }
            for b in batches
        ]
