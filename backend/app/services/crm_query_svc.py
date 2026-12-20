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
@SmritiCapability(entity="customer", capability="customer.crud", role="ADAPTER", canonicalOwner="backend/app/services/crm.py")
"""

import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from fastapi import HTTPException
from sqlalchemy import and_, desc as sa_desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from ..api.deps import TenantContext
from ..models.audit import ComplianceImmutableAuditLog
from ..models.auth import User
from ..models.crm import Customer, CustomerGroup, CustomerRelationship
from ..models.customer_po import CustomerPurchaseOrder
from ..models.sales import SalesInvoice, SalesOrder, SalesReturn
from ..repositories.customer import CustomerRepository
from ..schemas.crm import (
    CustomerDirectoryItem,
    CustomerDirectoryResponse,
    CustomerResponse,
)


class CrmQueryService:
    """Service layer for customer directory, validation, search, credit, and purchase history."""

    def __init__(self, db: AsyncSession, tenant_ctx: TenantContext):
        self.db = db
        self.tenant_ctx = tenant_ctx

    async def validate_customer_add(
        self,
        payload: Dict[str, Any],
        existing_customers: Optional[List[Dict[str, Any]]] = None,
    ) -> Dict[str, Any]:
        """Validate a new customer payload against in-memory and persisted tenant contacts."""
        seen_mobiles = set()
        seen_emails = set()
        for cust in (existing_customers or []):
            m = str(cust.get("mobile") or "").strip().replace(" ", "").replace("-", "")
            if m:
                seen_mobiles.add(m)
            email = str(cust.get("email") or "").strip().lower()
            if email:
                seen_emails.add(email)

        stmt = select(Customer).filter(
            Customer.is_deleted.is_(False),
            Customer.company_id == self.tenant_ctx.company_id,
            Customer.branch_id == self.tenant_ctx.branch_id,
        )
        res = await self.db.execute(stmt)
        for cust in res.scalars().all():
            mobile = str(cust.mobile or "").strip()
            email = str(cust.email or "").strip().lower()
            if mobile:
                seen_mobiles.add(mobile)
            if email:
                seen_emails.add(email)

        errors: List[str] = []
        warnings: List[str] = []

        name = str(payload.get("name") or "").strip()
        mobile = str(payload.get("mobile") or "").strip()
        email = str(payload.get("email") or "").strip().lower()
        customer_group_id = str(payload.get("customer_group_id") or payload.get("customerGroupId") or "").strip()

        if not name:
            errors.append("Customer name is required.")
        if not mobile:
            errors.append("Mobile number is required.")
        else:
            clean_mobile = mobile.replace(" ", "").replace("-", "")
            if not clean_mobile.isdigit() or len(clean_mobile) != 10:
                errors.append("Mobile number must be exactly 10 digits.")
            elif clean_mobile in seen_mobiles:
                errors.append(f"Mobile number '{mobile}' is already registered.")

        if email:
            if "@" not in email or "." not in email:
                errors.append("Email address format is invalid.")
            elif email in seen_emails:
                errors.append(f"Email address '{email}' is already registered.")
        else:
            warnings.append("No email address provided. This is recommended for customer follow-up.")

        if not customer_group_id:
            errors.append("Customer group selection is required.")

        return {"valid": len(errors) == 0, "errors": errors, "warnings": warnings}

    async def get_customer_directory(
        self,
        *,
        q: Optional[str] = None,
        skip: int = 0,
        limit: int = 25,
        status: Optional[str] = None,
        relationship: Optional[str] = None,
        parent_id: Optional[str] = None,
        sort_by: Optional[str] = None,
        sort_dir: Optional[str] = "asc",
    ) -> CustomerDirectoryResponse:
        """Return a paginated customer summary with canonical hierarchy relationship metadata."""
        repository = CustomerRepository(self.db, self.tenant_ctx)
        parent_relationship = aliased(CustomerRelationship, name="dir_parent_rel")
        parent_customer = aliased(Customer, name="dir_parent_cust")
        child_relationship = aliased(CustomerRelationship, name="dir_child_rel")
        child_customer = aliased(Customer, name="dir_child_cust")

        filters = [Customer.is_deleted.is_(False)]
        clean_status = status.strip() if isinstance(status, str) else None
        if clean_status and clean_status.lower() != "all":
            filters.append(func.lower(Customer.status) == clean_status.lower())

        clean_parent_id = parent_id.strip() if isinstance(parent_id, str) and parent_id.strip() else None
        if clean_parent_id:
            parent_cust_sub = (
                select(Customer.id)
                .where(
                    (Customer.id == clean_parent_id) | (Customer.code == clean_parent_id),
                    (Customer.company_id == self.tenant_ctx.company_id) | (Customer.company_id.is_(None)),
                    Customer.is_deleted.is_(False),
                )
                .scalar_subquery()
            )
            filters.append(
                select(parent_relationship.id)
                .where(
                    parent_relationship.dependant_customer_id == Customer.id,
                    or_(
                        parent_relationship.parent_customer_id == clean_parent_id,
                        parent_relationship.parent_customer_id == parent_cust_sub,
                    ),
                    parent_relationship.company_id == self.tenant_ctx.company_id,
                    parent_relationship.is_deleted.is_(False),
                )
                .exists()
            )

        has_children_condition = (
            select(child_relationship.id)
            .where(
                child_relationship.parent_customer_id == Customer.id,
                child_relationship.company_id == self.tenant_ctx.company_id,
                child_relationship.is_deleted.is_(False),
                select(child_customer.id)
                .where(
                    child_customer.id == child_relationship.dependant_customer_id,
                    child_customer.is_deleted.is_(False),
                )
                .exists(),
            )
            .exists()
        )
        is_child_condition = or_(
            Customer.is_dependant.is_(True),
            select(parent_relationship.id)
            .where(
                parent_relationship.dependant_customer_id == Customer.id,
                parent_relationship.company_id == self.tenant_ctx.company_id,
                parent_relationship.is_deleted.is_(False),
            )
            .exists(),
        )

        clean_rel = relationship.strip().lower() if isinstance(relationship, str) and relationship.strip() else None
        if clean_rel == "parent":
            filters.append(has_children_condition)
        elif clean_rel == "child":
            filters.append(is_child_condition)
        elif clean_rel == "standalone":
            filters.append(and_(~has_children_condition, ~is_child_condition))

        clean_query = q.strip() if isinstance(q, str) and q.strip() else None
        if clean_query:
            needle = f"%{clean_query}%"
            parent_match_condition = (
                select(parent_relationship.id)
                .join(parent_customer, parent_relationship.parent_customer_id == parent_customer.id)
                .where(
                    parent_relationship.dependant_customer_id == Customer.id,
                    parent_relationship.company_id == self.tenant_ctx.company_id,
                    parent_relationship.is_deleted.is_(False),
                    parent_customer.is_deleted.is_(False),
                    or_(
                        parent_customer.name.ilike(needle),
                        parent_customer.code.ilike(needle),
                    ),
                )
                .exists()
            )
            filters.append(or_(
                Customer.name.ilike(needle),
                Customer.code.ilike(needle),
                Customer.mobile.ilike(needle),
                parent_match_condition,
            ))

        count_stmt = repository._apply_tenant_filter(
            select(func.count(Customer.id)).where(*filters)
        )
        total = int((await self.db.execute(count_stmt)).scalar_one() or 0)

        parent_customer_id = (
            select(parent_relationship.parent_customer_id)
            .where(
                parent_relationship.dependant_customer_id == Customer.id,
                parent_relationship.company_id == self.tenant_ctx.company_id,
                parent_relationship.is_deleted.is_(False),
            )
            .order_by(parent_relationship.created_at.asc(), parent_relationship.id.asc())
            .limit(1)
            .correlate(Customer)
            .scalar_subquery()
        )
        child_count = (
            select(func.count(child_relationship.id))
            .where(
                child_relationship.parent_customer_id == Customer.id,
                child_relationship.company_id == self.tenant_ctx.company_id,
                child_relationship.is_deleted.is_(False),
                select(child_customer.id)
                .where(
                    child_customer.id == child_relationship.dependant_customer_id,
                    child_customer.is_deleted.is_(False),
                )
                .exists(),
            )
            .correlate(Customer)
            .scalar_subquery()
        )
        parent_name_expr = (
            select(parent_customer.name)
            .where(parent_customer.id == parent_customer_id, parent_customer.is_deleted.is_(False))
            .scalar_subquery()
        )
        parent_code_expr = (
            select(parent_customer.code)
            .where(parent_customer.id == parent_customer_id, parent_customer.is_deleted.is_(False))
            .scalar_subquery()
        )
        parent_status_expr = (
            select(parent_customer.status)
            .where(parent_customer.id == parent_customer_id, parent_customer.is_deleted.is_(False))
            .scalar_subquery()
        )
        parent_active_expr = (
            select(parent_customer.is_active)
            .where(parent_customer.id == parent_customer_id, parent_customer.is_deleted.is_(False))
            .scalar_subquery()
        )

        sort_column_map = {
            "name": Customer.name,
            "code": Customer.code,
            "status": Customer.status,
            "customer_group": CustomerGroup.name,
            "child_count": child_count,
            "relationship": child_count,
        }
        sort_key = sort_by.strip().lower() if isinstance(sort_by, str) and sort_by.strip() else ""
        sort_target = sort_column_map.get(sort_key, Customer.name)
        is_desc = (sort_dir.strip().lower() == "desc") if isinstance(sort_dir, str) else False
        order_clause = [
            sort_target.desc().nullslast() if is_desc else sort_target.asc().nullsfirst(),
            Customer.id.asc(),
        ]

        rows_stmt = (
            select(
                Customer.id,
                Customer.code,
                Customer.name,
                Customer.mobile,
                Customer.customer_group_id,
                CustomerGroup.name.label("customer_group_name"),
                Customer.status,
                Customer.is_active,
                func.coalesce(Customer.is_dependant, False).label("is_dependant"),
                parent_customer_id.label("parent_customer_id"),
                parent_code_expr.label("primary_account_code"),
                parent_name_expr.label("primary_account_name"),
                parent_status_expr.label("primary_account_status"),
                parent_active_expr.label("primary_account_is_active"),
                func.coalesce(child_count, 0).label("child_count"),
            )
            .outerjoin(CustomerGroup, CustomerGroup.id == Customer.customer_group_id)
            .where(*filters)
            .order_by(*order_clause)
            .offset(skip)
            .limit(limit)
        )
        rows_stmt = repository._apply_tenant_filter(rows_stmt)
        rows = (await self.db.execute(rows_stmt)).mappings().all()

        items = []
        for row in rows:
            row_dict = dict(row)
            cnt = int(row_dict.get("child_count") or 0)
            row_dict["child_count"] = cnt
            row_dict["parent_customer_code"] = row_dict.get("primary_account_code")
            row_dict["parent_customer_name"] = row_dict.get("primary_account_name")
            is_dep = bool(row_dict.get("is_dependant") or row_dict.get("parent_customer_id"))
            if cnt > 0:
                row_dict["relationship_type"] = "parent"
            elif is_dep:
                row_dict["relationship_type"] = "child"
            else:
                row_dict["relationship_type"] = "standalone"
            items.append(CustomerDirectoryItem.model_validate(row_dict))

        return CustomerDirectoryResponse(items=items, total=total, skip=skip, limit=limit)

    async def enterprise_search_customers(
        self,
        *,
        q: Optional[str],
        skip: int,
        limit: int,
        status: Optional[str],
        current_user: User,
    ) -> List[CustomerResponse]:
        """Cross-company customer search with immutable WORM audit log entry."""
        effective_status = None if (status or "").lower() == "all" else status
        repo = CustomerRepository(self.db, self.tenant_ctx)
        customers = await repo.enterprise_search(
            q=q,
            skip=skip,
            limit=limit,
            status=effective_status,
        )

        payload_data = {
            "operation": "ENTERPRISE_CROSS_COMPANY_CUSTOMER_SEARCH",
            "query": q,
            "status_filter": status,
            "results_count": len(customers),
            "actor_user_id": current_user.id,
            "actor_username": getattr(current_user, "username", None),
            "company_id": self.tenant_ctx.company_id,
            "branch_id": self.tenant_ctx.branch_id,
        }
        serialized = json.dumps(payload_data, sort_keys=True, default=str)
        payload_hash = hashlib.sha256(serialized.encode("utf-8")).hexdigest()

        last_stmt = (
            select(ComplianceImmutableAuditLog)
            .order_by(ComplianceImmutableAuditLog.created_at.desc())
            .limit(1)
        )
        if self.tenant_ctx.company_id:
            last_stmt = last_stmt.where(ComplianceImmutableAuditLog.company_id == self.tenant_ctx.company_id)
        last_entry = (await self.db.execute(last_stmt)).scalars().first()
        previous_hash = last_entry.payload_hash if last_entry else None

        audit_entry = ComplianceImmutableAuditLog(
            id=f"audit_{uuid.uuid4().hex[:16]}",
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
            event_type="CROSS_COMPANY_LOOKUP",
            entity_name="CUSTOMER",
            entity_id=q or "*ALL*",
            actor_user_id=current_user.id,
            actor_role=current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role),
            action_summary=f"Enterprise cross-company search executed for query '{q or ''}'. Returned {len(customers)} records.",
            payload_hash=payload_hash,
            previous_hash=previous_hash,
            hash_chain_verified=True,
            request_id=f"req_{uuid.uuid4().hex[:12]}",
            retention_policy="STATUTORY_7_YEARS",
            worm_locked=True,
            timestamp=datetime.now(timezone.utc),
        )
        self.db.add(audit_entry)
        await self.db.commit()

        return [CustomerResponse.from_orm_customer(c) for c in customers]

    async def get_commercial_summary(self, customer_id: str) -> Dict[str, Any]:
        """Aggregate authoritative customer POs, orders, invoices, and returns."""
        repo = CustomerRepository(self.db, self.tenant_ctx)
        customer = await repo.get(customer_id)
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found")

        po_result = await self.db.execute(select(
            func.count(CustomerPurchaseOrder.id),
            func.coalesce(func.sum(CustomerPurchaseOrder.remaining_value), 0),
        ).where(
            CustomerPurchaseOrder.customer_id == customer_id,
            CustomerPurchaseOrder.company_id == self.tenant_ctx.company_id,
            CustomerPurchaseOrder.branch_id == self.tenant_ctx.branch_id,
            CustomerPurchaseOrder.is_deleted.is_(False),
            CustomerPurchaseOrder.status.in_(["OPEN", "PARTIALLY_BILLED"]),
        ))
        po_count, ready_to_bill_value = po_result.one()

        order_result = await self.db.execute(select(
            func.count(SalesOrder.id),
            func.coalesce(func.sum(SalesOrder.pending_value), 0),
        ).where(
            SalesOrder.customer_id == customer_id,
            SalesOrder.company_id == self.tenant_ctx.company_id,
            SalesOrder.branch_id == self.tenant_ctx.branch_id,
            SalesOrder.is_deleted.is_(False),
            SalesOrder.pending_value > 0,
        ))
        order_count, pending_order_value = order_result.one()

        invoice_result = await self.db.execute(select(
            func.count(SalesInvoice.id),
            func.coalesce(func.sum(SalesInvoice.grand_total), 0),
        ).where(
            SalesInvoice.customer_id == customer_id,
            SalesInvoice.company_id == self.tenant_ctx.company_id,
            SalesInvoice.branch_id == self.tenant_ctx.branch_id,
            SalesInvoice.is_deleted.is_(False),
        ))
        invoice_count, invoiced_value = invoice_result.one()

        return_result = await self.db.execute(select(
            func.count(SalesReturn.id),
            func.coalesce(func.sum(SalesReturn.grand_total), 0),
        ).where(
            SalesReturn.customer_id == customer_id,
            SalesReturn.company_id == self.tenant_ctx.company_id,
            SalesReturn.branch_id == self.tenant_ctx.branch_id,
            SalesReturn.is_deleted.is_(False),
        ))
        return_count, returned_value = return_result.one()

        return {
            "customer_id": customer_id,
            "company_id": self.tenant_ctx.company_id,
            "branch_id": self.tenant_ctx.branch_id,
            "customer_outstanding": customer.outstanding or 0,
            "customer_pos": {"open_count": po_count, "ready_to_bill_value": ready_to_bill_value},
            "sales_orders": {"pending_count": order_count, "pending_value": pending_order_value},
            "invoices": {"count": invoice_count, "value": invoiced_value},
            "returns": {"count": return_count, "value": returned_value},
            "quotations": {"available": False, "reason": "Existing quotation model has no authoritative customer_id relationship."},
            "ready_to_bill_value": (ready_to_bill_value or 0) + (pending_order_value or 0),
        }

    async def get_customer_credit(self, customer_id: str) -> Dict[str, Any]:
        """Return credit limits, utilisation, credit hold, and payment terms."""
        customer_stmt = (
            select(Customer)
            .where(
                Customer.id == customer_id,
                Customer.company_id == self.tenant_ctx.company_id,
                Customer.is_deleted.is_(False),
            )
            .options(selectinload(Customer.group), selectinload(Customer.policy))
        )
        customer = (await self.db.execute(customer_stmt)).scalars().first()
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found")

        grp = customer.group
        credit_limit = float((grp.credit_limit if grp else None) or 0)
        unlimited_credit = bool((grp.unlimited_credit if grp else None) or False)
        credit_days = int((grp.credit_days if grp else None) or 0)
        credit_hold = bool((grp.credit_hold if grp else None) or False)

        pol = customer.policy
        payment_term = (pol.payment_term if pol else None) or ""
        payment_category = (pol.payment_category if pol else None) or "CASH"

        outstanding = float(customer.outstanding or 0)
        available_credit = max(0.0, credit_limit - outstanding)
        utilisation_pct = round((outstanding / credit_limit * 100), 1) if credit_limit > 0 else 0.0

        return {
            "customer_id": customer_id,
            "customer_code": customer.code,
            "customer_name": customer.name,
            "group_id": grp.id if grp else None,
            "group_name": grp.name if grp else None,
            "credit_limit": credit_limit,
            "unlimited_credit": unlimited_credit,
            "credit_days": credit_days,
            "credit_hold": credit_hold,
            "outstanding": outstanding,
            "available_credit": available_credit,
            "utilisation_pct": utilisation_pct,
            "payment_term": payment_term,
            "payment_category": payment_category,
        }

    async def get_customer_purchases_summary(
        self,
        customer_id: str,
        limit: int = 20,
        skip: int = 0,
    ) -> Dict[str, Any]:
        """Return paginated customer invoices (legacy skip-paginated projection)."""
        customer = (await self.db.execute(
            select(Customer).where(
                Customer.id == customer_id,
                Customer.company_id == self.tenant_ctx.company_id,
                Customer.is_deleted.is_(False),
            )
        )).scalars().first()
        if not customer:
            raise HTTPException(status_code=404, detail="Customer not found")

        total = (await self.db.execute(
            select(func.count(SalesInvoice.id)).where(
                SalesInvoice.customer_id == customer_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
        )).scalar() or 0

        invoices = (await self.db.execute(
            select(SalesInvoice)
            .where(
                SalesInvoice.customer_id == customer_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
            .order_by(SalesInvoice.date.desc())
            .offset(skip)
            .limit(limit)
        )).scalars().all()

        return {
            "customer_id": customer_id,
            "total": total,
            "skip": skip,
            "limit": limit,
            "data": [
                {
                    "invoice_no": inv.invoice_no,
                    "date": inv.date.isoformat() if inv.date else None,
                    "grand_total": float(inv.grand_total or 0),
                    "tax_total": float(inv.tax_total or 0),
                    "paid_amount": float(inv.paid_amount or 0),
                    "balance_amount": float(inv.balance_amount or 0),
                    "discount_amount": float(inv.discount_amount or 0),
                    "payment_mode": inv.payment_mode,
                    "status": inv.status,
                    "source_document_type": inv.source_document_type,
                    "warehouse_id": inv.warehouse_id,
                }
                for inv in invoices
            ],
        }

    async def get_customer_purchases_detailed(
        self,
        customer_id: str,
        limit: int = 20,
        offset: int = 0,
        status: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Return offset-paginated customer invoice history with optional status filter."""
        cust_check = await self.db.execute(
            select(Customer.id).where(
                Customer.id == customer_id,
                Customer.company_id == self.tenant_ctx.company_id,
                Customer.is_deleted.is_(False),
            )
        )
        if not cust_check.scalar_one_or_none():
            raise HTTPException(status_code=404, detail={
                "code": "SMRITI-DATA-001",
                "message": f"Customer '{customer_id}' not found.",
            })

        stmt = (
            select(
                SalesInvoice.id,
                SalesInvoice.invoice_no,
                SalesInvoice.date,
                SalesInvoice.grand_total,
                SalesInvoice.tax_total,
                SalesInvoice.status,
                SalesInvoice.payment_mode,
                SalesInvoice.source_type,
                SalesInvoice.sales_channel,
                SalesInvoice.salesperson_name,
                SalesInvoice.discount_amount,
                SalesInvoice.net_amount,
            )
            .where(
                SalesInvoice.customer_id == customer_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
            .order_by(sa_desc(SalesInvoice.date))
            .offset(offset)
            .limit(limit)
        )
        count_stmt = (
            select(func.count()).select_from(SalesInvoice).where(
                SalesInvoice.customer_id == customer_id,
                SalesInvoice.company_id == self.tenant_ctx.company_id,
                SalesInvoice.is_deleted.is_(False),
            )
        )
        if status:
            stmt = stmt.where(SalesInvoice.status == status)
            count_stmt = count_stmt.where(SalesInvoice.status == status)

        total = (await self.db.execute(count_stmt)).scalar_one()
        invoices = (await self.db.execute(stmt)).mappings().all()

        return {
            "customer_id": customer_id,
            "total": total,
            "offset": offset,
            "limit": limit,
            "data": [
                {
                    "id": inv["id"],
                    "invoice_no": inv["invoice_no"],
                    "date": str(inv["date"]) if inv["date"] else None,
                    "grand_total": float(inv["grand_total"] or 0),
                    "tax_total": float(inv["tax_total"] or 0),
                    "net_amount": float(inv["net_amount"] or 0),
                    "discount_amount": float(inv["discount_amount"] or 0),
                    "status": inv["status"],
                    "payment_mode": inv["payment_mode"],
                    "source_type": inv["source_type"],
                    "sales_channel": inv["sales_channel"],
                    "salesperson": inv["salesperson_name"],
                }
                for inv in invoices
            ],
        }
