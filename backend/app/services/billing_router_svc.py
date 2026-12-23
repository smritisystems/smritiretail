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

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

from fastapi import HTTPException
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from ..api.deps import TenantContext
from ..core.security_matrix import evaluate_action_permission
from ..models.auth import User
from ..models.crm import Customer, CustomerGroup
from ..models.pos import POSParkedCart, POSShiftDenominationCount
from ..models.sales import InvoiceCustomerChangeLog
from ..models.tenant import Branch
from ..models.transaction_integrity import TransactionIdempotencyRecord
from ..repositories.customer import CustomerRepository
from .billing_profile_service import BillingProfileService


class BillingRouterService:
    """ORM persistence & policy lookup helpers extracted from billing and pos routers."""

    @staticmethod
    async def get_idempotency_status(
        db: AsyncSession,
        company_id: str,
        idempotency_key: str,
    ) -> Dict[str, Any]:
        stmt = select(TransactionIdempotencyRecord).where(
            TransactionIdempotencyRecord.company_id == company_id,
            TransactionIdempotencyRecord.entity_type == "SALES_INVOICE",
            TransactionIdempotencyRecord.idempotency_key == idempotency_key,
        )
        rec = (await db.execute(stmt)).scalars().first()
        if not rec:
            return {
                "status": "NOT_FOUND",
                "is_committed": False,
                "idempotency_key": idempotency_key,
                "reconciliation_advice": (
                    "No transaction record currently exists for this idempotency key. "
                    "An absent record does not guarantee an in-flight network request cannot arrive later. "
                    "Retain this stable key if retrying."
                ),
            }

        is_committed = rec.status == "COMMITTED"
        return {
            "status": rec.status,
            "is_committed": is_committed,
            "idempotency_key": idempotency_key,
            "invoice_no": rec.document_no,
            "invoice_id": rec.document_id,
            "completed_at": rec.completed_at.isoformat() if rec.completed_at else None,
            "error_detail": rec.error_detail,
            "reconciliation_advice": (
                "Transaction committed and posted."
                if is_committed
                else "Transaction actively in progress on server. Do not dispatch duplicate."
                if rec.status == "IN_FLIGHT"
                else "Transaction previously failed. Safe to review and retry with a new or clean key."
            ),
        }

    @staticmethod
    async def get_transaction_policy(
        db: AsyncSession,
        control_db: AsyncSession,
        tenant: TenantContext,
        current_user: User,
        customer_id: Optional[str],
    ) -> Dict[str, Any]:
        configuration = await BillingProfileService.resolve_transaction_configuration(
            db, tenant.company_id, tenant.branch_id
        )
        result: Dict[str, Any] = {
            "configuration": configuration,
            "branch_id": tenant.branch_id,
            "can_override_credit": False,
            "can_change_transaction_mode": False,
            "customer": None,
        }
        if not customer_id:
            payment_options = BillingProfileService.resolve_customer_payment_options(configuration)
            result.update(payment_options)
            return result

        customer_query = (
            select(Customer)
            .where(
                Customer.id == customer_id,
                Customer.company_id == tenant.company_id,
                Customer.is_deleted.is_(False),
            )
            .options(
                selectinload(Customer.group),
                selectinload(Customer.policy),
                selectinload(Customer.company_relationships),
            )
        )
        customer = (await db.execute(customer_query)).scalars().first()
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found in the active company.")

        group = customer.group
        policy = customer.policy
        relation = next(
            (
                row
                for row in customer.company_relationships
                if row.company_id == tenant.company_id and row.status == "Active" and not row.is_deleted
            ),
            None,
        )
        if relation and relation.customer_group_id:
            relation_group_result = await db.execute(
                select(CustomerGroup).where(
                    CustomerGroup.id == relation.customer_group_id,
                    CustomerGroup.is_deleted.is_(False),
                )
            )
            group = relation_group_result.scalars().first() or group

        credit_days = int(
            (relation.credit_days if relation and relation.credit_days > 0 else None)
            or (group.credit_days if group else 0)
            or 0
        )
        if relation and relation.credit_limit == 0 and group:
            credit_days = int(group.credit_days or 0)

        default_channel = (
            getattr(policy, "default_sales_channel", None)
            or ("MODERN_TRADE" if str(customer.customer_type or "").upper() == "MODERN_TRADE" else None)
            or configuration.get("default_sales_channel")
            or "B2B_WHOLESALE"
        )
        channel_conflict = default_channel not in configuration["allowed_sales_channels"]
        required_po = (
            policy.require_po_number
            if getattr(policy, "require_po_number", None) is not None
            else bool(group and group.require_po_number)
        ) or configuration.get("customer_po_reference") == "REQUIRED"
        can_override_credit = bool(
            group
            and group.allow_override
            and await BillingProfileService.credit_limit_override_enabled(control_db)
            and await evaluate_action_permission(
                control_db,
                current_user,
                tenant,
                resource="sales_billing",
                action="OVERRIDE_CREDIT",
            )
        )
        can_change_transaction_mode = await evaluate_action_permission(
            control_db,
            current_user,
            tenant,
            resource="sales_billing",
            action="CHANGE_TRANSACTION_MODE",
        )
        payment_options = BillingProfileService.resolve_customer_payment_options(
            configuration=configuration,
            customer=customer,
            group=group,
            relationship=relation,
            can_override_credit=can_override_credit,
        )
        result["can_override_credit"] = can_override_credit
        result["can_change_transaction_mode"] = can_change_transaction_mode
        default_payment_category = str(getattr(policy, "payment_category", None) or "").strip().upper()
        result["customer"] = {
            "id": customer.id,
            "default_sales_channel": default_channel,
            "channel_conflict": channel_conflict,
            **payment_options,
            "can_change_transaction_mode": can_change_transaction_mode,
            "payment_category": default_payment_category,
            "payment_term": getattr(policy, "payment_term", None),
            "credit_days": credit_days,
            "require_po_number": bool(required_po),
            "allow_credit_override": bool(group and group.allow_override),
        }
        return result

    @staticmethod
    async def park_cart(
        db: AsyncSession,
        tenant: TenantContext,
        current_user: User,
        payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        expiration_hours = int(payload.get("expiration_hours", 4))
        expires_at = now + timedelta(hours=expiration_hours)

        slip_no = payload.get("hold_slip_number")
        if not slip_no:
            date_str = now.strftime("%Y%m%d")
            rand_suffix = uuid.uuid4().hex[:4].upper()
            slip_no = f"HOLD-{date_str}-{rand_suffix}"

        # Resolve valid branches.id FK for this company (payload may pass display code like 'MAIN')
        candidate_branch_id = str(payload.get("branch_id") or tenant.branch_id or "").strip()
        resolved_branch_id: Optional[str] = None
        if candidate_branch_id:
            branch_row = (
                await db.execute(
                    select(Branch.id).where(
                        and_(
                            Branch.company_id == tenant.company_id,
                            Branch.is_deleted.is_(False),
                            Branch.id == candidate_branch_id,
                        )
                    )
                )
            ).scalar_one_or_none()
            if branch_row:
                resolved_branch_id = branch_row
        if not resolved_branch_id and tenant.branch_id:
            tenant_branch_row = (
                await db.execute(
                    select(Branch.id).where(
                        and_(
                            Branch.company_id == tenant.company_id,
                            Branch.is_deleted.is_(False),
                            Branch.id == tenant.branch_id,
                        )
                    )
                )
            ).scalar_one_or_none()
            if tenant_branch_row:
                resolved_branch_id = tenant_branch_row
        if not resolved_branch_id:
            resolved_branch_id = (
                await db.execute(
                    select(Branch.id)
                    .where(and_(Branch.company_id == tenant.company_id, Branch.is_deleted.is_(False)))
                    .order_by(Branch.is_default.desc(), Branch.created_at.asc())
                    .limit(1)
                )
            ).scalar_one_or_none()
        if not resolved_branch_id:
            raise HTTPException(status_code=400, detail="No active branch found for company to park bill.")

        parked_cart = POSParkedCart(
            id=f"park-{uuid.uuid4().hex[:12]}",
            tenant_id=getattr(tenant, "tenant_id", None) or tenant.company_id,
            company_id=tenant.company_id,
            branch_id=resolved_branch_id,
            session_id=payload.get("session_id", "SESSION-DEFAULT"),
            cashier_id=payload.get("cashier_id") or getattr(current_user, "id", "cashier-1"),
            hold_slip_number=slip_no,
            customer_id=payload.get("customer_id"),
            customer_name=payload.get("customer_name"),
            customer_phone=payload.get("customer_phone"),
            items_count=int(payload.get("items_count", 0)),
            total_amount=float(payload.get("total_amount", 0.00)),
            cart_snapshot=payload.get("cart_snapshot", {}),
            status="PARKED",
            parked_at=now,
            expires_at=expires_at,
        )
        db.add(parked_cart)
        await db.commit()
        await db.refresh(parked_cart)
        return {
            "status": "SUCCESS",
            "id": parked_cart.id,
            "hold_slip_number": parked_cart.hold_slip_number,
            "parked_at": parked_cart.parked_at.isoformat(),
            "expires_at": parked_cart.expires_at.isoformat(),
            "items_count": parked_cart.items_count,
            "total_amount": float(parked_cart.total_amount),
        }

    @staticmethod
    async def list_active_parked_carts(
        db: AsyncSession,
        tenant: TenantContext,
        branch_id: Optional[str],
        customer_id: Optional[str],
    ) -> List[Dict[str, Any]]:
        if customer_id and await CustomerRepository(db, tenant).get_billing_visible_id(customer_id) is None:
            raise HTTPException(status_code=404, detail="Customer not found or unavailable for billing.")
        now = datetime.now(timezone.utc)
        query = select(POSParkedCart).where(
            and_(
                POSParkedCart.company_id == tenant.company_id,
                POSParkedCart.status == "PARKED",
                POSParkedCart.expires_at > now,
                POSParkedCart.is_deleted.is_(False),
            )
        )
        effective_branch_id = tenant.branch_id or branch_id
        if effective_branch_id:
            query = query.where(POSParkedCart.branch_id == effective_branch_id)
        if customer_id:
            query = query.where(POSParkedCart.customer_id == customer_id)
        query = query.order_by(POSParkedCart.parked_at.desc())

        carts = (await db.execute(query)).scalars().all()
        return [
            {
                "id": c.id,
                "hold_slip_number": c.hold_slip_number,
                "branch_id": c.branch_id,
                "session_id": c.session_id,
                "cashier_id": c.cashier_id,
                "customer_id": c.customer_id,
                "customer_name": c.customer_name,
                "customer_phone": c.customer_phone,
                "items_count": c.items_count,
                "total_amount": float(c.total_amount),
                "cart_snapshot": c.cart_snapshot,
                "parked_at": c.parked_at.isoformat(),
                "expires_at": c.expires_at.isoformat(),
            }
            for c in carts
        ]

    @staticmethod
    async def recall_parked_cart(
        db: AsyncSession,
        tenant: TenantContext,
        current_user: User,
        hold_slip_number: str,
    ) -> Dict[str, Any]:
        res = await db.execute(
            select(POSParkedCart).where(
                and_(
                    POSParkedCart.company_id == tenant.company_id,
                    POSParkedCart.hold_slip_number == hold_slip_number,
                )
            )
        )
        cart = res.scalars().first()
        if not cart:
            raise HTTPException(status_code=404, detail=f"Hold slip {hold_slip_number} not found")

        if cart.status == "EXPIRED" or (cart.expires_at and cart.expires_at < datetime.now(timezone.utc)):
            cart.status = "EXPIRED"
            await db.commit()
            raise HTTPException(status_code=400, detail=f"Hold slip {hold_slip_number} has expired (> 4 hours)")

        cart.status = "RECALLED"
        cart.recalled_at = datetime.now(timezone.utc)
        cart.recalled_by = getattr(current_user, "id", "cashier-1")
        await db.commit()
        return {
            "status": "SUCCESS",
            "hold_slip_number": cart.hold_slip_number,
            "customer_id": cart.customer_id,
            "customer_name": cart.customer_name,
            "customer_phone": cart.customer_phone,
            "items_count": cart.items_count,
            "total_amount": float(cart.total_amount),
            "cart_snapshot": cart.cart_snapshot,
        }

    @staticmethod
    async def cancel_parked_cart(
        db: AsyncSession,
        company_id: str,
        hold_slip_number: str,
    ) -> Dict[str, Any]:
        res = await db.execute(
            select(POSParkedCart).where(
                and_(
                    POSParkedCart.company_id == company_id,
                    POSParkedCart.hold_slip_number == hold_slip_number,
                )
            )
        )
        cart = res.scalars().first()
        if not cart:
            raise HTTPException(status_code=404, detail="Parked cart not found")
        cart.status = "CANCELLED"
        await db.commit()
        return {"status": "SUCCESS", "message": f"Hold slip {hold_slip_number} cancelled"}

    @staticmethod
    async def log_customer_switch(
        db: AsyncSession,
        tenant: TenantContext,
        current_user: User,
        payload: Dict[str, Any],
    ) -> Dict[str, Any]:
        log_record = InvoiceCustomerChangeLog(
            id=f"cswitch-{uuid.uuid4().hex[:12]}",
            tenant_id=getattr(tenant, "tenant_id", None) or tenant.company_id,
            company_id=tenant.company_id,
            session_id=payload.get("session_id", "SESSION-DEFAULT"),
            draft_invoice_id=payload.get("draft_invoice_id"),
            old_customer_id=payload.get("old_customer_id"),
            old_customer_name=payload.get("old_customer_name"),
            old_customer_group=payload.get("old_customer_group"),
            new_customer_id=payload.get("new_customer_id", "C01"),
            new_customer_name=payload.get("new_customer_name", "Walk-in"),
            new_customer_group=payload.get("new_customer_group"),
            line_items_count=int(payload.get("line_items_count", 0)),
            cart_subtotal=float(payload.get("cart_subtotal", 0.00)),
            promotions_reevaluated=bool(payload.get("promotions_reevaluated", True)),
            promo_diff_summary=payload.get("promo_diff_summary"),
            changed_by=payload.get("changed_by") or getattr(current_user, "id", "cashier-1"),
            changed_at=datetime.now(timezone.utc),
        )
        db.add(log_record)
        await db.commit()
        return {"status": "SUCCESS", "log_id": log_record.id}

    @staticmethod
    async def save_shift_denominations(
        db: AsyncSession,
        tenant: TenantContext,
        current_user: User,
        shift_id: str,
        payload: List[Dict[str, Any]],
    ) -> Dict[str, Any]:
        now = datetime.now(timezone.utc)
        user_id = getattr(current_user, "id", "cashier-1")

        existing = await db.execute(
            select(POSShiftDenominationCount).where(
                and_(
                    POSShiftDenominationCount.company_id == tenant.company_id,
                    POSShiftDenominationCount.shift_id == shift_id,
                )
            )
        )
        for row in existing.scalars().all():
            await db.delete(row)

        records = []
        for item in payload:
            denom_val = float(item.get("denomination_value", 0))
            act_count = int(item.get("actual_count", 0))
            exp_count = int(item.get("expected_count", 0))
            act_amt = denom_val * act_count
            exp_amt = denom_val * exp_count
            variance = act_amt - exp_amt

            rec = POSShiftDenominationCount(
                id=f"denom-{uuid.uuid4().hex[:12]}",
                tenant_id=tenant.tenant_id,
                company_id=tenant.company_id,
                shift_id=shift_id,
                denomination_value=denom_val,
                expected_count=exp_count,
                actual_count=act_count,
                expected_amount=exp_amt,
                actual_amount=act_amt,
                variance_amount=variance,
                reconciled_by=user_id,
                reconciled_at=now,
                notes=item.get("notes"),
            )
            db.add(rec)
            records.append(rec)

        await db.commit()
        return {"status": "SUCCESS", "records_saved": len(records), "shift_id": shift_id}
