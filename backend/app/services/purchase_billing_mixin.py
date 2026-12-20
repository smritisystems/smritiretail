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
@SmritiCapability(entity="purchase_order", capability="purchase.three_way_match", role="ADAPTER", canonicalOwner="src/components/purchase/ThreeWayMatchingModal.tsx")
"""

from datetime import datetime, timezone
from decimal import Decimal
from typing import Optional

from fastapi import HTTPException
from sqlalchemy import or_
from sqlalchemy.future import select
from sqlalchemy.orm import selectinload

from ..models.purchase import (
    PurchaseBill,
    PurchaseBillItem,
    PurchaseOrder,
    PurchaseReceipt,
)
from ..schemas.purchase import DebitNoteCreate, PurchaseBillCreate
from .identity.engine import IdentityEngine


class PurchaseBillingMixin:
    """Debit note and purchase bill GL lifecycle mixin for PurchaseService."""

    async def create_debit_note(self, req: DebitNoteCreate) -> dict:
        supplier = await self._get_supplier(req.supplier_id)
        tech_id, id_code = await IdentityEngine.allocate_internal(
            session=self.db,
            entity_type="DEBIT_NOTE",
            group_code="PUR",
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            purpose="DEBIT_NOTE_CREATION",
        )
        dn_id = tech_id
        dn_no = req.debit_note_no or id_code

        if req.debit_note_no and req.debit_note_no != id_code:
            await IdentityEngine.register_alias(
                session=self.db,
                entity_type="DEBIT_NOTE",
                entity_id=dn_id,
                alias_code=req.debit_note_no,
                alias_type="EXTERNAL_DEBIT_NOTE",
                source_system="SUPPLIER_PORTAL",
                canonical_identity_code=id_code,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id,
                notes="External debit note reference",
            )

        supplier.outstanding = (supplier.outstanding - req.total_debit_amount).quantize(Decimal("0.01"))
        supplier.modified_at = datetime.now(timezone.utc)
        await self.db.flush()

        from .unified_ledger import UnifiedAccountingLedgerService
        voucher = await UnifiedAccountingLedgerService.post_debit_note_to_gl(
            session=self.db,
            company_id=self.tenant.company_id,
            debit_note_id=dn_id,
            supplier_id=supplier.id,
            claim_amount=req.claim_amount,
            tax_amount=req.tax_amount or Decimal("0.00"),
            total_debit_amount=req.total_debit_amount,
            debit_note_no=dn_no,
            branch_id=self.tenant.branch_id,
        )

        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_DEBIT_NOTES",
            event_type="PURCHASE_DEBIT_NOTE_ISSUED",
            aggregate_type="PurchaseDebitNote",
            aggregate_id=dn_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "debit_note_no": dn_no,
                "identity_code": id_code,
                "supplier_id": supplier.id,
                "supplier_name": supplier.name,
                "receipt_id": req.receipt_id,
                "claim_amount": str(req.claim_amount),
                "tax_amount": str(req.tax_amount or Decimal("0.00")),
                "total_debit_amount": str(req.total_debit_amount),
                "voucher_id": voucher.id if voucher else None,
                "reason": req.reason,
            },
        )
        await self.db.commit()
        return {
            "id": dn_id,
            "debit_note_no": dn_no,
            "identity_code": id_code,
            "supplier_id": supplier.id,
            "receipt_id": req.receipt_id,
            "claim_amount": req.claim_amount,
            "tax_amount": req.tax_amount or Decimal("0.00"),
            "total_debit_amount": req.total_debit_amount,
            "status": req.status or "ISSUED",
            "reason": req.reason,
            "created_at": datetime.now(timezone.utc),
            "journal_voucher_id": voucher.id if voucher else None,
        }

    async def cancel_debit_note(
        self,
        debit_note_id: str,
        supplier_id: str,
        claim_amount: Decimal,
        tax_amount: Decimal,
        total_debit_amount: Decimal,
        debit_note_no: Optional[str] = None,
        reason: Optional[str] = None,
        cancelled_by: Optional[str] = None,
    ) -> dict:
        """
        Cancels a debit note, restoring supplier outstanding liability and posting
        a compensating reversal double-entry GL voucher (DEBIT_NOTE_CANCEL).
        """
        supplier = await self._get_supplier(supplier_id)

        from .unified_ledger import UnifiedAccountingLedgerService
        reversal_voucher = await UnifiedAccountingLedgerService.reverse_debit_note_gl(
            session=self.db,
            company_id=self.tenant.company_id,
            debit_note_id=debit_note_id,
            supplier_id=supplier.id,
            claim_amount=claim_amount,
            tax_amount=tax_amount or Decimal("0.00"),
            total_debit_amount=total_debit_amount,
            debit_note_no=debit_note_no,
            branch_id=self.tenant.branch_id,
            reason=reason,
            cancelled_by=cancelled_by,
        )

        supplier.outstanding = (supplier.outstanding + total_debit_amount).quantize(Decimal("0.01"))
        supplier.modified_at = datetime.now(timezone.utc)

        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_DEBIT_NOTES",
            event_type="PURCHASE_DEBIT_NOTE_CANCELLED",
            aggregate_type="PurchaseDebitNote",
            aggregate_id=debit_note_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "debit_note_no": debit_note_no or debit_note_id,
                "supplier_id": supplier.id,
                "total_debit_amount": str(total_debit_amount),
                "reversal_voucher_id": reversal_voucher.id if reversal_voucher else None,
                "reason": reason,
            },
        )
        await self.db.commit()
        return {
            "id": debit_note_id,
            "identity_code": debit_note_no or debit_note_id,
            "debit_note_no": debit_note_no or debit_note_id,
            "supplier_id": supplier.id,
            "receipt_id": None,
            "claim_amount": claim_amount,
            "tax_amount": tax_amount or Decimal("0.00"),
            "total_debit_amount": total_debit_amount,
            "status": "CANCELLED",
            "reason": reason,
            "created_at": datetime.now(timezone.utc),
            "journal_voucher_id": reversal_voucher.id if reversal_voucher else None,
        }

    async def create_purchase_bill(self, req: PurchaseBillCreate) -> dict:
        supplier = await self._get_supplier(req.supplier_id)
        tech_id, id_code = await IdentityEngine.allocate_internal(
            session=self.db,
            entity_type="PURCHASE_BILL",
            group_code="PUR",
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            purpose="PURCHASE_BILL_CREATION",
        )
        bill_id = tech_id
        bill_no = req.bill_no or id_code

        if req.bill_no and req.bill_no != id_code:
            await IdentityEngine.register_alias(
                session=self.db,
                entity_type="PURCHASE_BILL",
                entity_id=bill_id,
                alias_code=req.bill_no,
                alias_type="SUPPLIER_INVOICE",
                source_system="SUPPLIER",
                canonical_identity_code=id_code,
                company_id=self.tenant.company_id,
                branch_id=self.tenant.branch_id,
                notes="External supplier invoice reference",
            )

        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_BILLS",
            event_type="PURCHASE_BILL_POSTED",
            aggregate_type="PurchaseBill",
            aggregate_id=bill_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "bill_no": bill_no,
                "identity_code": id_code,
                "supplier_id": supplier.id,
                "supplier_name": supplier.name,
                "receipt_id": req.receipt_id,
                "order_id": req.order_id,
                "taxable_amount": str(req.taxable_amount),
                "tax_amount": str(req.tax_amount),
                "total_amount": str(req.total_amount),
            },
        )
        bill_entity = PurchaseBill(
            id=bill_id,
            uuid=bill_id,
            bill_no=bill_no,
            identity_code=id_code,
            supplier_id=supplier.id,
            receipt_id=req.receipt_id,
            order_id=req.order_id,
            bill_date=req.bill_date or datetime.now(timezone.utc).date(),
            due_date=req.due_date,
            taxable_amount=req.taxable_amount,
            tax_amount=req.tax_amount,
            total_amount=req.total_amount,
            paid_amount=Decimal("0.00"),
            status="POSTED",
            notes=req.notes,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
        )
        self.db.add(bill_entity)

        grn = None
        if req.receipt_id:
            grn_stmt = select(PurchaseReceipt).where(
                PurchaseReceipt.id == req.receipt_id,
                PurchaseReceipt.company_id == self.tenant.company_id,
            ).options(selectinload(PurchaseReceipt.items))
            grn = (await self.db.execute(grn_stmt)).scalars().first()
            if grn and grn.items:
                for grn_it in grn.items:
                    bill_it_id = IdentityEngine.generate_technical_id()
                    self.db.add(PurchaseBillItem(
                        id=bill_it_id,
                        uuid=bill_it_id,
                        bill_id=bill_id,
                        product_id=grn_it.product_id,
                        item_id=grn_it.item_id,
                        variant_id=grn_it.variant_id,
                        po_item_id=grn_it.purchase_order_line_id,
                        receipt_item_id=grn_it.id,
                        code=grn_it.code,
                        name=grn_it.name,
                        quantity=grn_it.quantity_received,
                        rate=grn_it.cost_price,
                        taxable_amount=(grn_it.cost_price * grn_it.quantity_received).quantize(Decimal("0.01")),
                        tax_amount=grn_it.tax_amount,
                        total_amount=grn_it.line_total,
                        company_id=self.tenant.company_id,
                        branch_id=self.tenant.branch_id,
                    ))

        if req.receipt_id and grn:
            grn_val = Decimal(str(grn.grand_total or 0.00))
            if grn_val > 0:
                supplier.outstanding = max(
                    Decimal("0.00"), Decimal(str(supplier.outstanding or 0.00)) - grn_val
                ).quantize(Decimal("0.01"))

        await self.db.flush()

        from .unified_ledger import UnifiedAccountingLedgerService
        voucher = await UnifiedAccountingLedgerService.post_purchase_bill_to_gl(
            session=self.db,
            company_id=self.tenant.company_id,
            bill_id=bill_id,
            branch_id=self.tenant.branch_id,
            created_by=getattr(self.tenant, "user_id", None),
        )

        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_BILLS",
            event_type="PURCHASE_BILL_POSTED",
            aggregate_type="PurchaseBill",
            aggregate_id=bill_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "bill_no": bill_no,
                "identity_code": id_code,
                "supplier_id": supplier.id,
                "supplier_name": supplier.name,
                "receipt_id": req.receipt_id,
                "order_id": req.order_id,
                "taxable_amount": str(req.taxable_amount),
                "tax_amount": str(req.tax_amount),
                "total_amount": str(req.total_amount),
                "journal_voucher_id": voucher.id if voucher else None,
            },
        )

        target_po_ref = req.order_id or (grn.order_id if grn else None)
        if target_po_ref:
            try:
                po_bill_stmt = select(PurchaseOrder).where(
                    (PurchaseOrder.id == target_po_ref)
                    | (PurchaseOrder.order_no == target_po_ref)
                    | (PurchaseOrder.identity_code == target_po_ref),
                    PurchaseOrder.company_id == self.tenant.company_id,
                    PurchaseOrder.is_deleted.is_(False),
                )
                po_obj = (await self.db.execute(po_bill_stmt)).scalars().first()
                if po_obj and po_obj.status in ("CONFIRMED", "RECEIVED", "PARTIALLY_RECEIVED"):
                    po_obj.status = "COMPLETED"
            except Exception:
                pass

        await self.db.commit()
        return {
            "id": bill_id,
            "bill_no": bill_no,
            "identity_code": id_code,
            "supplier_id": supplier.id,
            "receipt_id": req.receipt_id,
            "order_id": req.order_id,
            "bill_date": req.bill_date or datetime.now(timezone.utc).date(),
            "due_date": req.due_date,
            "taxable_amount": req.taxable_amount,
            "tax_amount": req.tax_amount,
            "total_amount": req.total_amount,
            "paid_amount": Decimal("0.00"),
            "status": "POSTED",
            "notes": req.notes,
            "journal_voucher_id": voucher.id if voucher else None,
        }

    async def cancel_purchase_bill(
        self,
        bill_id: str,
        reason: Optional[str] = None,
        cancelled_by: Optional[str] = None,
    ) -> dict:
        """Cancel a purchase bill, reversing GL entries and restoring supplier liability."""
        bill = await self.get_purchase_bill(bill_id)
        if (bill.status or "").upper() == "CANCELLED":
            raise HTTPException(status_code=400, detail="Purchase bill is already cancelled.")

        from .unified_ledger import UnifiedAccountingLedgerService
        reversal_voucher = await UnifiedAccountingLedgerService.reverse_purchase_bill_gl(
            session=self.db,
            company_id=self.tenant.company_id,
            bill_id=bill_id,
            branch_id=self.tenant.branch_id,
            reason=reason,
            cancelled_by=cancelled_by,
        )

        bill.status = "CANCELLED"
        bill.cancellation_reason = reason
        bill.modified_at = datetime.now(timezone.utc)
        self.db.add(bill)

        from .outbox_service import OutboxService
        await OutboxService.record_event(
            session=self.db,
            target_channel="PURCHASE_BILLS",
            event_type="PURCHASE_BILL_CANCELLED",
            aggregate_type="PurchaseBill",
            aggregate_id=bill_id,
            company_id=self.tenant.company_id,
            branch_id=self.tenant.branch_id,
            payload={
                "bill_no": bill.bill_no,
                "supplier_id": bill.supplier_id,
                "total_amount": str(bill.total_amount),
                "reversal_voucher_id": reversal_voucher.id if reversal_voucher else None,
                "reason": reason,
            },
        )
        await self.db.commit()
        return {
            "id": bill.id,
            "bill_no": bill.bill_no,
            "status": "CANCELLED",
            "cancellation_reason": reason,
            "reversal_voucher_id": reversal_voucher.id if reversal_voucher else None,
        }

    async def list_purchase_bills(
        self,
        supplier_id: Optional[str] = None,
        status: Optional[str] = None,
    ) -> list[PurchaseBill]:
        """List purchase bills for the tenant, optionally filtered by supplier and status."""
        stmt = select(PurchaseBill).where(
            PurchaseBill.company_id == self.tenant.company_id,
            PurchaseBill.is_deleted.is_(False),
        )
        if supplier_id:
            supplier_ids = await self._resolve_supplier_aliases(supplier_id)
            stmt = stmt.where(PurchaseBill.supplier_id.in_(supplier_ids))
        if status:
            statuses = [s.strip().upper() for s in status.split(",") if s.strip()]
            if statuses:
                stmt = stmt.where(PurchaseBill.status.in_(statuses))
        if self.tenant.branch_id:
            stmt = stmt.where(
                or_(
                    PurchaseBill.branch_id == self.tenant.branch_id,
                    PurchaseBill.branch_id.is_(None),
                )
            )
        stmt = stmt.order_by(
            PurchaseBill.bill_date.desc().nullslast(),
            PurchaseBill.created_at.desc(),
        )
        res = await self.db.execute(stmt)
        return list(res.scalars().all())

    async def get_purchase_bill(self, bill_id: str) -> PurchaseBill:
        """Retrieve a specific purchase bill by ID for the tenant."""
        stmt = select(PurchaseBill).where(
            PurchaseBill.id == bill_id,
            PurchaseBill.company_id == self.tenant.company_id,
            PurchaseBill.is_deleted.is_(False),
        )
        res = await self.db.execute(stmt)
        bill = res.scalars().first()
        if not bill:
            raise HTTPException(status_code=404, detail="Purchase bill not found.")
        return bill
