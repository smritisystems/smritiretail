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

import uuid
from typing import List, Optional, Set
from fastapi import HTTPException
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, selectinload

from ..api.deps import TenantContext
from ..models.crm import Customer, CustomerGroup, CustomerRelationship
from ..schemas.crm import (
    AssignableChildCandidate,
    BulkAssignDependantsRequest,
    BulkAssignDependantsResponse,
    CustomerHierarchyNodeResponse,
    CustomerHierarchyTreeResponse,
    CustomerRelationshipCreate,
    CustomerRelationshipResponse,
    get_loaded_relationship,
)
from .crm import acquire_customer_hierarchy_lock, validate_customer_parent_assignment


def extract_customer_hierarchy_meta(cust: Optional[Customer]) -> dict:
    """Extract contact, location, GSTIN, and credit metadata from a loaded customer ORM model."""
    if not cust:
        return {}
    store_code = None
    city = None
    state = None
    dlocs = get_loaded_relationship(cust, "delivery_locations")
    blocs = get_loaded_relationship(cust, "billing_locations")
    if dlocs:
        loc = dlocs[0]
        store_code = getattr(loc, "store_code", None)
        city = getattr(loc, "city", None)
        state = getattr(loc, "state", None)
    elif blocs:
        loc = blocs[0]
        store_code = getattr(loc, "billing_store_code", None)
        city = getattr(loc, "city", None)
        state = getattr(loc, "state", None)

    if store_code and str(store_code).startswith("DUMMY-"):
        store_code = None

    gstin = getattr(cust, "gst_number", None)
    if not gstin:
        gregs = get_loaded_relationship(cust, "gst_registrations")
        if gregs:
            gstin = getattr(gregs[0], "gstin", None)

    return {
        "mobile": getattr(cust, "mobile", None),
        "email": getattr(cust, "email", None),
        "store_code": store_code,
        "city": city,
        "state": state,
        "gstin": gstin,
        "credit_limit": getattr(cust, "credit_limit", None) if hasattr(cust, "credit_limit") else None,
        "credit_days": getattr(cust, "credit_days", None) if hasattr(cust, "credit_days") else None,
    }


class CrmHierarchyService:
    """Service layer for N-tier customer hierarchy, dependant links, and candidate queries."""

    def __init__(self, db: AsyncSession, tenant_ctx: TenantContext):
        self.db = db
        self.tenant_ctx = tenant_ctx

    async def _resolve_customer_id(self, customer_id_or_code: str) -> str:
        row = (await self.db.execute(
            select(Customer.id).where(
                (Customer.id == customer_id_or_code) | (Customer.code == customer_id_or_code),
                (Customer.company_id == self.tenant_ctx.company_id) | (Customer.company_id.is_(None)),
                Customer.is_deleted.is_(False),
            )
        )).first()
        return row[0] if row else customer_id_or_code

    async def _collect_ancestor_ids(self, seed_ids: Set[str], start_id: str) -> Set[str]:
        queue = [start_id]
        while queue:
            curr = queue.pop(0)
            ancestor_ids = (await self.db.execute(
                select(CustomerRelationship.parent_customer_id).where(
                    CustomerRelationship.dependant_customer_id == curr,
                    CustomerRelationship.company_id == self.tenant_ctx.company_id,
                    CustomerRelationship.is_deleted.is_(False),
                )
            )).scalars().all()
            for aid in ancestor_ids:
                if aid and aid not in seed_ids:
                    seed_ids.add(aid)
                    queue.append(aid)
        return seed_ids

    async def list_dependants(self, customer_id: str) -> List[CustomerRelationshipResponse]:
        """List active child customers linked to the given parent customer."""
        resolved_parent_id = await self._resolve_customer_id(customer_id)
        stmt = (
            select(CustomerRelationship)
            .where(
                CustomerRelationship.parent_customer_id == resolved_parent_id,
                CustomerRelationship.company_id == self.tenant_ctx.company_id,
                CustomerRelationship.is_deleted.is_(False),
            )
            .options(
                selectinload(CustomerRelationship.dependant_customer).selectinload(Customer.delivery_locations),
                selectinload(CustomerRelationship.dependant_customer).selectinload(Customer.billing_locations),
                selectinload(CustomerRelationship.dependant_customer).selectinload(Customer.gst_registrations),
            )
        )
        rows = (await self.db.execute(stmt)).scalars().all()
        results: List[CustomerRelationshipResponse] = []
        for row in rows:
            dep_c = row.dependant_customer
            meta = extract_customer_hierarchy_meta(dep_c)
            results.append(CustomerRelationshipResponse(
                id=row.id,
                parent_customer_id=row.parent_customer_id,
                dependant_customer_id=row.dependant_customer_id,
                dependant_customer_name=dep_c.name if dep_c else None,
                dependant_customer_code=dep_c.code if dep_c else None,
                dependant_customer_status=dep_c.status if dep_c else "Active",
                dependant_customer_is_active=dep_c.is_active if dep_c else True,
                dependant_customer_mobile=meta.get("mobile"),
                dependant_customer_email=meta.get("email"),
                dependant_customer_store_code=meta.get("store_code"),
                dependant_customer_city=meta.get("city"),
                dependant_customer_state=meta.get("state"),
                dependant_customer_gstin=meta.get("gstin"),
                dependant_customer_credit_limit=meta.get("credit_limit"),
                dependant_customer_credit_days=meta.get("credit_days"),
                relation=row.relation,
                apply_same_mailing=row.apply_same_mailing,
                notes=row.notes,
            ))
        return results

    async def create_dependant(
        self,
        customer_id: str,
        relationship_in: CustomerRelationshipCreate,
    ) -> CustomerRelationshipResponse:
        """Create or reconcile a parent-dependant link under a company hierarchy lock."""
        await acquire_customer_hierarchy_lock(self.db, self.tenant_ctx.company_id)
        resolved_parent_id = await self._resolve_customer_id(customer_id)
        resolved_dependant_id = await self._resolve_customer_id(relationship_in.dependant_customer_id)

        customer_stmt = select(Customer).where(
            Customer.id.in_([resolved_parent_id, resolved_dependant_id]),
            or_(Customer.company_id == self.tenant_ctx.company_id, Customer.company_id.is_(None)),
            Customer.is_deleted.is_(False),
        )
        customers = (await self.db.execute(customer_stmt)).scalars().all()
        if len(customers) != 2 or resolved_parent_id == resolved_dependant_id:
            raise HTTPException(status_code=400, detail="Both customers must exist in the same tenant and be distinct")

        await validate_customer_parent_assignment(
            self.db, self.tenant_ctx.company_id, resolved_dependant_id, resolved_parent_id
        )
        existing_links = (await self.db.execute(
            select(CustomerRelationship).where(
                CustomerRelationship.dependant_customer_id == resolved_dependant_id,
                CustomerRelationship.company_id == self.tenant_ctx.company_id,
                CustomerRelationship.is_deleted.is_(False),
            ).with_for_update()
        )).scalars().all()
        if len(existing_links) > 1:
            raise HTTPException(
                status_code=409,
                detail="This account has multiple active parent links. Reconcile the hierarchy before continuing.",
            )
        if existing_links:
            if existing_links[0].parent_customer_id != resolved_parent_id:
                raise HTTPException(
                    status_code=409,
                    detail="This account already has a different active parent. Use the explicit reassignment workflow.",
                )
            row = existing_links[0]
            dependant_customer = next(
                customer for customer in customers if customer.id == resolved_dependant_id
            )
            if not dependant_customer.is_dependant:
                dependant_customer.is_dependant = True
                await self.db.commit()
            await self.db.refresh(row, attribute_names=["dependant_customer"])
            return CustomerRelationshipResponse(
                id=row.id,
                parent_customer_id=row.parent_customer_id,
                dependant_customer_id=row.dependant_customer_id,
                dependant_customer_name=row.dependant_customer.name if row.dependant_customer else None,
                dependant_customer_code=row.dependant_customer.code if row.dependant_customer else None,
                dependant_customer_status=row.dependant_customer.status if row.dependant_customer else "Active",
                dependant_customer_is_active=row.dependant_customer.is_active if row.dependant_customer else True,
                relation=row.relation,
                apply_same_mailing=row.apply_same_mailing,
                notes=row.notes,
            )

        rel_dict = relationship_in.model_dump()
        rel_dict["dependant_customer_id"] = resolved_dependant_id
        row = CustomerRelationship(
            id=f"cr-{uuid.uuid4().hex[:12]}",
            parent_customer_id=resolved_parent_id,
            **rel_dict,
            company_id=self.tenant_ctx.company_id,
            branch_id=self.tenant_ctx.branch_id,
        )
        self.db.add(row)
        next(customer for customer in customers if customer.id == resolved_dependant_id).is_dependant = True
        try:
            await self.db.commit()
        except IntegrityError as exc:
            await self.db.rollback()
            err_msg = str(exc.orig) if hasattr(exc, "orig") else str(exc)
            if "uq_customer_relationship_company_dependant_active" in err_msg:
                raise HTTPException(
                    status_code=409,
                    detail="This account was assigned a parent by another request. Reload and retry.",
                )
            raise
        await self.db.refresh(row, attribute_names=["dependant_customer"])
        return CustomerRelationshipResponse(
            id=row.id,
            parent_customer_id=row.parent_customer_id,
            dependant_customer_id=row.dependant_customer_id,
            dependant_customer_name=row.dependant_customer.name if row.dependant_customer else None,
            dependant_customer_code=row.dependant_customer.code if row.dependant_customer else None,
            dependant_customer_status=row.dependant_customer.status if row.dependant_customer else "Active",
            dependant_customer_is_active=row.dependant_customer.is_active if row.dependant_customer else True,
            relation=row.relation,
            apply_same_mailing=row.apply_same_mailing,
            notes=row.notes,
        )

    async def get_hierarchy_tree(self, customer_id: str) -> CustomerHierarchyTreeResponse:
        """Project full N-tier recursive customer hierarchy tree from the root ancestor down."""
        target_cust = (await self.db.execute(
            select(Customer).where(
                (Customer.id == customer_id) | (Customer.code == customer_id),
                (Customer.company_id == self.tenant_ctx.company_id) | (Customer.company_id.is_(None)),
                Customer.is_deleted.is_(False),
            ).options(
                selectinload(Customer.delivery_locations),
                selectinload(Customer.billing_locations),
                selectinload(Customer.gst_registrations),
            )
        )).scalar_one_or_none()

        if not target_cust:
            raise HTTPException(status_code=404, detail=f"Customer '{customer_id}' not found")

        curr_id = target_cust.id
        visited_uphill = {curr_id}
        while True:
            parent_rel = (await self.db.execute(
                select(CustomerRelationship.parent_customer_id).where(
                    CustomerRelationship.dependant_customer_id == curr_id,
                    CustomerRelationship.company_id == self.tenant_ctx.company_id,
                    CustomerRelationship.is_deleted.is_(False),
                )
            )).first()
            if not parent_rel or not parent_rel[0] or parent_rel[0] in visited_uphill:
                break
            curr_id = parent_rel[0]
            visited_uphill.add(curr_id)

        root_cust = (await self.db.execute(
            select(Customer).where(
                Customer.id == curr_id,
                (Customer.company_id == self.tenant_ctx.company_id) | (Customer.company_id.is_(None)),
                Customer.is_deleted.is_(False),
            ).options(
                selectinload(Customer.delivery_locations),
                selectinload(Customer.billing_locations),
                selectinload(Customer.gst_registrations),
            )
        )).scalar_one_or_none()
        if not root_cust:
            root_cust = target_cust

        all_rels_stmt = (
            select(CustomerRelationship)
            .where(
                CustomerRelationship.company_id == self.tenant_ctx.company_id,
                CustomerRelationship.is_deleted.is_(False),
            )
            .options(
                selectinload(CustomerRelationship.dependant_customer).selectinload(Customer.delivery_locations),
                selectinload(CustomerRelationship.dependant_customer).selectinload(Customer.billing_locations),
                selectinload(CustomerRelationship.dependant_customer).selectinload(Customer.gst_registrations),
                selectinload(CustomerRelationship.parent_customer).selectinload(Customer.delivery_locations),
                selectinload(CustomerRelationship.parent_customer).selectinload(Customer.billing_locations),
                selectinload(CustomerRelationship.parent_customer).selectinload(Customer.gst_registrations),
            )
        )
        all_rels = (await self.db.execute(all_rels_stmt)).scalars().all()

        children_map = {}
        for r in all_rels:
            if r.dependant_customer and not r.dependant_customer.is_deleted:
                children_map.setdefault(r.parent_customer_id, []).append(r)

        total_nodes_counter = [0]
        max_depth_tracker = [0]

        def build_node(cust, depth=0, path=None, parent_node=None) -> CustomerHierarchyNodeResponse:
            total_nodes_counter[0] += 1
            if depth > max_depth_tracker[0]:
                max_depth_tracker[0] = depth

            current_path = (path or []) + [cust.code or cust.id]
            child_rels = children_map.get(cust.id, [])

            child_nodes = []
            if depth < 10:
                for rel in child_rels:
                    dep_c = rel.dependant_customer
                    if dep_c and dep_c.code not in current_path and dep_c.id not in current_path:
                        child_nodes.append(build_node(dep_c, depth=depth + 1, path=current_path, parent_node=cust))

            child_cnt = len(child_nodes)
            if depth == 0:
                rel_type = "root" if child_cnt > 0 else "standalone"
            else:
                rel_type = "parent" if child_cnt > 0 else "child"

            meta = extract_customer_hierarchy_meta(cust)
            return CustomerHierarchyNodeResponse(
                id=cust.id,
                code=cust.code or cust.id,
                name=cust.name or "Unnamed Customer",
                status=cust.status or "Active",
                is_active=cust.is_active is not False and (cust.status or "active").lower() == "active",
                relationship_type=rel_type,
                depth=depth,
                path=current_path,
                child_count=child_cnt,
                parent_customer_id=parent_node.id if parent_node else None,
                parent_customer_code=parent_node.code if parent_node else None,
                parent_customer_name=parent_node.name if parent_node else None,
                mobile=meta.get("mobile"),
                email=meta.get("email"),
                store_code=meta.get("store_code"),
                city=meta.get("city"),
                state=meta.get("state"),
                gstin=meta.get("gstin"),
                credit_limit=meta.get("credit_limit"),
                credit_days=meta.get("credit_days"),
                children=child_nodes,
            )

        root_node = build_node(root_cust, depth=0, path=[], parent_node=None)
        return CustomerHierarchyTreeResponse(
            target_customer_id=target_cust.id,
            root=root_node,
            total_nodes=total_nodes_counter[0],
            max_depth=max_depth_tracker[0],
            is_multi_tier=max_depth_tracker[0] >= 2,
        )

    async def bulk_assign_dependants(
        self,
        customer_id: str,
        payload: BulkAssignDependantsRequest,
    ) -> BulkAssignDependantsResponse:
        """Atomically assign multiple candidate customers under a parent customer."""
        await acquire_customer_hierarchy_lock(self.db, self.tenant_ctx.company_id)
        parent = (await self.db.execute(
            select(Customer).where(
                (Customer.id == customer_id) | (Customer.code == customer_id),
                (Customer.company_id == self.tenant_ctx.company_id) | (Customer.company_id.is_(None)),
                Customer.is_deleted.is_(False),
            )
        )).scalar_one_or_none()

        if not parent:
            raise HTTPException(status_code=404, detail=f"Parent customer '{customer_id}' not found")

        visited_ancestors = await self._collect_ancestor_ids({parent.id}, parent.id)
        assigned_ids: List[str] = []
        errors: List[str] = []
        skipped_count = 0

        unique_candidate_ids = list(dict.fromkeys(payload.dependant_customer_ids))
        for cand_id in unique_candidate_ids:
            cand = (await self.db.execute(
                select(Customer).where(
                    (Customer.id == cand_id) | (Customer.code == cand_id),
                    (Customer.company_id == self.tenant_ctx.company_id) | (Customer.company_id.is_(None)),
                    Customer.is_deleted.is_(False),
                )
            )).scalar_one_or_none()

            if not cand:
                errors.append(f"Customer '{cand_id}' not found in this company")
                skipped_count += 1
                continue
            if cand.id == parent.id:
                errors.append(f"Cannot assign parent '{parent.name}' ({parent.code}) to itself")
                skipped_count += 1
                continue
            if cand.id in visited_ancestors:
                errors.append(f"Cycle rejected: '{cand.name}' ({cand.code}) is already an ancestor of '{parent.name}'")
                skipped_count += 1
                continue

            try:
                await validate_customer_parent_assignment(
                    self.db, self.tenant_ctx.company_id, cand.id, parent.id
                )
            except HTTPException as exc:
                errors.append(f"Customer '{cand.name}' cannot be assigned: {exc.detail}")
                skipped_count += 1
                continue

            existing_rels = (await self.db.execute(
                select(CustomerRelationship).where(
                    CustomerRelationship.dependant_customer_id == cand.id,
                    CustomerRelationship.company_id == self.tenant_ctx.company_id,
                    CustomerRelationship.is_deleted.is_(False),
                ).with_for_update()
            )).scalars().all()

            if len(existing_rels) > 1:
                errors.append(f"Customer '{cand.name}' has multiple active parents and requires reconciliation")
                skipped_count += 1
                continue

            existing_rel = existing_rels[0] if existing_rels else None
            if existing_rel:
                if existing_rel.parent_customer_id == parent.id:
                    skipped_count += 1
                    continue
                if not payload.replace_existing:
                    errors.append(f"Customer '{cand.name}' already has an active parent and replace_existing=False")
                    skipped_count += 1
                    continue
                existing_rel.is_deleted = True
                existing_rel.modified_at = func.now()

            new_rel = CustomerRelationship(
                id=f"cr-{uuid.uuid4().hex[:12]}",
                parent_customer_id=parent.id,
                dependant_customer_id=cand.id,
                relation=payload.relation or "Child",
                apply_same_mailing=payload.apply_same_mailing,
                notes=payload.notes,
                company_id=self.tenant_ctx.company_id,
                branch_id=self.tenant_ctx.branch_id,
            )
            cand.is_dependant = True
            self.db.add(new_rel)
            assigned_ids.append(cand.id)

        try:
            await self.db.commit()
        except IntegrityError as exc:
            await self.db.rollback()
            err_msg = str(exc.orig) if hasattr(exc, "orig") else str(exc)
            if "uq_customer_relationship_company_dependant_active" in err_msg:
                raise HTTPException(
                    status_code=409,
                    detail="A child account was assigned a parent by another request. Reload the hierarchy and retry.",
                )
            raise

        return BulkAssignDependantsResponse(
            parent_id=parent.id,
            parent_code=parent.code or parent.id,
            parent_name=parent.name,
            assigned_count=len(assigned_ids),
            skipped_count=skipped_count,
            assigned_ids=assigned_ids,
            errors=errors,
        )

    async def list_assignable_children(
        self,
        customer_id: str,
        q: Optional[str] = None,
        limit: int = 50,
    ) -> List[AssignableChildCandidate]:
        """List candidates eligible for assignment as children of the given customer."""
        parent = (await self.db.execute(
            select(Customer).where(
                (Customer.id == customer_id) | (Customer.code == customer_id),
                (Customer.company_id == self.tenant_ctx.company_id) | (Customer.company_id.is_(None)),
                Customer.is_deleted.is_(False),
            )
        )).scalar_one_or_none()

        if not parent:
            raise HTTPException(status_code=404, detail=f"Customer '{customer_id}' not found")

        excluded_ids = await self._collect_ancestor_ids({parent.id}, parent.id)
        direct_child_ids = (await self.db.execute(
            select(CustomerRelationship.dependant_customer_id).where(
                CustomerRelationship.parent_customer_id == parent.id,
                CustomerRelationship.company_id == self.tenant_ctx.company_id,
                CustomerRelationship.is_deleted.is_(False),
            )
        )).scalars().all()
        for cid in direct_child_ids:
            if cid:
                excluded_ids.add(cid)

        parent_customer_alias = aliased(Customer)
        filters = [
            (Customer.company_id == self.tenant_ctx.company_id) | (Customer.company_id.is_(None)),
            Customer.is_deleted.is_(False),
            Customer.id.not_in(list(excluded_ids)),
        ]
        if q and q.strip():
            term = f"%{q.strip()}%"
            filters.append(
                or_(
                    Customer.name.ilike(term),
                    Customer.code.ilike(term),
                    Customer.mobile.ilike(term),
                )
            )

        stmt = (
            select(
                Customer.id,
                Customer.code,
                Customer.name,
                Customer.mobile,
                Customer.status,
                Customer.customer_group_id,
                CustomerGroup.name.label("customer_group_name"),
                func.coalesce(Customer.is_dependant, False).label("is_dependant"),
                CustomerRelationship.parent_customer_id.label("current_parent_id"),
                parent_customer_alias.name.label("current_parent_name"),
            )
            .outerjoin(CustomerGroup, CustomerGroup.id == Customer.customer_group_id)
            .outerjoin(
                CustomerRelationship,
                and_(
                    CustomerRelationship.dependant_customer_id == Customer.id,
                    CustomerRelationship.company_id == self.tenant_ctx.company_id,
                    CustomerRelationship.is_deleted.is_(False),
                ),
            )
            .outerjoin(parent_customer_alias, parent_customer_alias.id == CustomerRelationship.parent_customer_id)
            .where(*filters)
            .order_by(Customer.name.asc(), Customer.code.asc())
            .limit(min(limit, 100))
        )
        rows = (await self.db.execute(stmt)).mappings().all()

        return [AssignableChildCandidate(
            id=row["id"],
            code=row["code"] or row["id"],
            name=row["name"],
            mobile=row["mobile"],
            status=row["status"] or "Active",
            customer_group_id=row["customer_group_id"],
            customer_group_name=row["customer_group_name"],
            is_dependant=bool(row["is_dependant"] or row["current_parent_id"]),
            current_parent_id=row["current_parent_id"],
            current_parent_name=row["current_parent_name"],
        ) for row in rows]
