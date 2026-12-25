"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.10.0
Created      : 2026-07-11
Modified     : 2026-10-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from ...api.deps import get_company_db, get_db, get_tenant_context, TenantContext, require_role, get_current_user

from ...models.auth import UserRole, User
from ...schemas.crm import (
    CustomerCreate, CustomerUpdate, CustomerResponse,
    CustomerDirectoryResponse,
    CustomerGroupCreate, CustomerGroupUpdate, CustomerGroupResponse,
    CustomerPriceGroupPayload,
    CustomerGSTRegistrationCreate, CustomerGSTRegistrationUpdate, CustomerGSTRegistrationResponse,
    CustomerDeliveryLocationCreate, CustomerDeliveryLocationUpdate, CustomerDeliveryLocationResponse,
    CustomerBillingLocationCreate, CustomerBillingLocationUpdate, CustomerBillingLocationResponse,
    CustomerExternalIdentityCreate, CustomerExternalIdentityResponse,
    CustomerDuplicateCheckRequest, CustomerDuplicateCheckResponse,
    CustomerDeactivateRequest, CustomerDeleteEligibilityResponse,
    CustomerRelationshipCreate, CustomerRelationshipResponse,
    CorporateCustomer360Response,
    StoreAddressItem, StoreAddressCreate, StoreAddressUpdate, StoreCodeLookupItem,
    CustomerCompanyRelationshipCreate, CustomerCompanyRelationshipUpdate, CustomerCompanyRelationshipResponse,
    CustomerMergeRequest, CustomerMergeResponse,
    CustomerCreditExposureResponse,
    CustomerCodeRecommendationResponse, CustomerCodeValidationRequest,
    CustomerCodeValidationResponse, EligibleCustomerCodeItem,
    CustomerHierarchyTreeResponse,
    BulkAssignDependantsRequest, BulkAssignDependantsResponse,
    AssignableChildCandidate,
    CustomerLinkedRestoreRequest, CustomerLinkedRestoreResponse,
)
from ...repositories.customer import CustomerRepository, CustomerGroupRepository
from ...services.crm import CrmService
from ...services.crm_360_svc import Crm360Service
from ...services.crm_hierarchy_svc import (
    CrmHierarchyService,
    extract_customer_hierarchy_meta as _extract_customer_hierarchy_meta,  # noqa: F401
)
from ...services.crm_query_svc import CrmQueryService
from ...services.crm_segments_export_svc import CrmSegmentsExportService

router = APIRouter()


# --- Customer Identity & Duplicate Protection ---

@router.post(
    "/customers/check-duplicate",
    response_model=CustomerDuplicateCheckResponse,
    status_code=200,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.CASHIER, UserRole.SALES_EXECUTIVE))],
)
async def check_customer_duplicate(
    payload: CustomerDuplicateCheckRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Authoritative duplicate detection check for Customer Master & integrations."""
    service = CrmService(db, tenant_ctx)
    return await service.identity_service.check_duplicate_customer(payload)


# --- Customer Endpoints ---

@router.post(
    "/customers",
    response_model=CustomerResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def create_customer(
    customer_in: CustomerCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Create a new customer. CASHIER, MANAGER, and SYSADMIN may create customers."""
    service = CrmService(db, tenant_ctx)
    customer = await service.create_customer(customer_in, current_user=current_user)
    return CustomerResponse.from_orm_customer(customer, tenant_ctx.company_id)


# --- Customer Code Policy & Recommendation Endpoints ---

@router.get(
    "/customers/code-recommendation",
    response_model=CustomerCodeRecommendationResponse,
    summary="Get Suggested Customer Code and Assignment Policy",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def get_customer_code_recommendation(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Retrieve next sequential Customer Code and role-based assignment permissions."""
    service = CrmService(db, tenant_ctx)
    return await service.get_customer_code_recommendation(current_user=current_user)


@router.post(
    "/customers/validate-code",
    response_model=CustomerCodeValidationResponse,
    summary="Validate Customer Code Uniqueness and Policy Compliance",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def validate_customer_code(
    payload: CustomerCodeValidationRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Validate customer code format, role permissions, and company-scoped uniqueness."""
    service = CrmService(db, tenant_ctx)
    return await service.validate_customer_code(payload.code, current_user=current_user)


@router.get(
    "/customers/eligible-codes",
    response_model=List[EligibleCustomerCodeItem],
    summary="Get Eligible Inactive / Unassigned Customer Codes for Hybrid Selection",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def get_eligible_customer_codes(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """List inactive or unassigned codes eligible for reuse in Hybrid mode."""
    service = CrmService(db, tenant_ctx)
    return await service.get_eligible_customer_code_pool()


class CustomerValidationRequest(BaseModel):
    customer: Dict[str, Any]
    existingCustomers: Optional[List[Dict[str, Any]]] = None


@router.post(
    "/customers/validate-add",
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER, UserRole.CASHIER, UserRole.SALES_EXECUTIVE))],
)
async def validate_customer_add(
    validation_request: CustomerValidationRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Validate a new customer payload before creation."""
    service = CrmQueryService(db, tenant_ctx)
    return await service.validate_customer_add(
        validation_request.customer,
        existing_customers=validation_request.existingCustomers,
    )


@router.get("/customers", response_model=List[CustomerResponse])
async def list_customers(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=100),
    status: Optional[str] = Query(None, description="Filter by status: Active, Inactive, Archived. Omit for all."),
    billing_only: bool = Query(False, description="Filter for Billing/POS: excludes child customers whose parent disabled visibility."),
    invoice_series: Optional[str] = Query(None, max_length=50),
    invoice_from: Optional[int] = Query(None, ge=0),
    invoice_to: Optional[int] = Query(None, ge=0),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    repo = CustomerRepository(db, tenant_ctx)
    customers = await repo.get_all(
        skip=skip, limit=limit,
        invoice_series=invoice_series, invoice_from=invoice_from, invoice_to=invoice_to,
        status=status,
        billing_only=billing_only,
    )
    return [CustomerResponse.from_orm_customer(c, tenant_ctx.company_id) for c in customers]


@router.get("/customers/directory", response_model=CustomerDirectoryResponse)
async def customer_directory(
    q: Optional[str] = Query(None, max_length=120),
    skip: int = Query(0, ge=0),
    limit: int = Query(25, ge=1, le=100),
    status: Optional[str] = Query(None, description="Filter by customer status. Omit or pass all for every status."),
    relationship: Optional[str] = Query(None, description="Filter by hierarchy relationship: all, parent, child, standalone."),
    parent_id: Optional[str] = Query(None, description="Filter child accounts linked to a specific parent customer ID."),
    sort_by: Optional[str] = Query(None, description="Sort field: name, code, status, customer_group, child_count, relationship."),
    sort_dir: Optional[str] = Query("asc", description="Sort direction: asc or desc."),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Return a paginated customer summary with canonical hierarchy relationship metadata."""
    service = CrmQueryService(db, tenant_ctx)
    return await service.get_customer_directory(
        q=q,
        skip=skip,
        limit=limit,
        status=status,
        relationship=relationship,
        parent_id=parent_id,
        sort_by=sort_by,
        sort_dir=sort_dir,
    )


@router.get("/customers/search", response_model=List[CustomerResponse])
async def search_customers(
    q: Optional[str] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    # H7 fix: default to 'Active' to exclude archived customers from search results.
    # Pass status=all to include archived records.
    status: Optional[str] = Query(
        "Active",
        description="Filter by status. Defaults to 'Active' to exclude archived customers. Pass status=all to include all."
    ),
    billing_only: bool = Query(False, description="Filter for Billing/POS: excludes child customers whose parent disabled visibility."),
    invoice_series: Optional[str] = Query(None, max_length=50),
    invoice_from: Optional[int] = Query(None, ge=0),
    invoice_to: Optional[int] = Query(None, ge=0),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    # Normalize 'all' sentinel to None (no filter)
    effective_status = None if (status or "").lower() == "all" else status
    repo = CustomerRepository(db, tenant_ctx)
    customers = await repo.search(
        q=q, skip=skip, limit=limit,
        invoice_series=invoice_series, invoice_from=invoice_from, invoice_to=invoice_to,
        status=effective_status,
        billing_only=billing_only,
    )
    return [CustomerResponse.from_orm_customer(c, tenant_ctx.company_id) for c in customers]


async def require_cross_company_customer_access(
    current_user: User = Depends(get_current_user),
    tenant: TenantContext = Depends(get_tenant_context),
    db: AsyncSession = Depends(get_db),
) -> User:
    if current_user.role in (UserRole.SYSADMIN, UserRole.ADMIN):
        return current_user
    from ...core.security_matrix import evaluate_action_permission
    allowed = await evaluate_action_permission(
        db=db,
        current_user=current_user,
        tenant=tenant,
        resource="CUSTOMER",
        action="CROSS_COMPANY_LOOKUP"
    )
    if not allowed:
        raise HTTPException(
            status_code=403,
            detail="SMRITI-AUTH-001: Access denied. Cross-company customer lookup requires SYSADMIN role or CUSTOMER.CROSS_COMPANY.LOOKUP permission."
        )
    return current_user


@router.get("/enterprise/customers/search", response_model=List[CustomerResponse], summary="Enterprise Cross-Company Customer Search (BD-4)")
async def enterprise_search_customers(
    q: Optional[str] = Query(None, description="Search term across name, mobile, code, GSTIN, PAN, identity code"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    status: Optional[str] = Query("Active", description="Filter by status: Active, Inactive, Archived, or 'all'"),
    current_user: User = Depends(require_cross_company_customer_access),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    BD-4 Enterprise Cross-Company Customer Search:
    Privileged lookup across all company boundaries for customer identity consolidation.
    Atomically writes a tamper-evident audit record to compliance_immutable_audit_logs.
    """
    service = CrmQueryService(db, tenant_ctx)
    return await service.enterprise_search_customers(
        q=q,
        skip=skip,
        limit=limit,
        status=status,
        current_user=current_user,
    )


@router.get("/customers/{customer_id}", response_model=CustomerResponse)
async def get_customer(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    repo = CustomerRepository(db, tenant_ctx)
    customer = await repo.get(customer_id)
    if not customer:
        customer = await repo.get_by_code(customer_id)
    if not customer:
        raise HTTPException(status_code=404, detail="Customer not found")
    return CustomerResponse.from_orm_customer(customer, tenant_ctx.company_id)


@router.get("/customers/{customer_id}/commercial-summary", summary="Tenant-Scoped Customer Commercial Summary")
async def get_customer_commercial_summary(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Aggregate authoritative customer commercial records without loading history into the UI."""
    service = CrmQueryService(db, tenant_ctx)
    return await service.get_commercial_summary(customer_id)


@router.get("/customers/{customer_id}/corporate-360", response_model=CorporateCustomer360Response, summary="Authoritative Corporate Customer 360 Dashboard Profile")
async def get_corporate_customer_360(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Authoritative Corporate Customer 360 Profile:
    Aggregates canonical Customer identity, multi-store delivery network, PSV party ledger,
    recent orders, purchase trends, and category distribution into a single high-performance payload.
    """
    service = Crm360Service(db, tenant_ctx)
    return await service.get_corporate_customer_360(customer_id)


@router.put(
    "/customers/{customer_id}",
    response_model=CustomerResponse,
    dependencies=[Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN))],
)
@router.patch(
    "/customers/{customer_id}",
    response_model=CustomerResponse,
    dependencies=[Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def update_customer(
    customer_id: str,
    customer_in: CustomerUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Update an existing customer with concurrency checking and role authorization."""
    service = CrmService(db, tenant_ctx)
    customer = await service.update_customer(customer_id, customer_in)
    return CustomerResponse.from_orm_customer(customer, tenant_ctx.company_id)


@router.put(
    "/customers",
    response_model=CustomerResponse,
    dependencies=[Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def upsert_customer(
    customer_in: CustomerCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Upsert a customer record."""
    service = CrmService(db, tenant_ctx)
    target_id = customer_in.id or f"cust-{customer_in.name.lower().replace(' ', '-')[:20]}"
    customer = await service.update_customer(target_id, customer_in)
    return CustomerResponse.from_orm_customer(customer, tenant_ctx.company_id)


@router.get(
    "/customers/{customer_id}/delete-eligibility",
    response_model=CustomerDeleteEligibilityResponse,
    dependencies=[Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Check Customer Deletion Safety and Foreign Key Blockers",
)
async def check_customer_delete_eligibility(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Pre-flight check before deletion to evaluate transaction and foreign-key dependencies."""
    service = CrmService(db, tenant_ctx)
    return await service.check_delete_eligibility(customer_id)


@router.post(
    "/customers/{customer_id}/deactivate",
    response_model=CustomerResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Deactivate Customer Account",
)
async def deactivate_customer(
    customer_id: str,
    payload: Optional[CustomerDeactivateRequest] = None,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Deactivate customer account. Blocks new POS transactions while preserving history."""
    service = CrmService(db, tenant_ctx)
    reason = payload.reason if payload else None
    customer = await service.deactivate_customer(customer_id, reason=reason)
    return CustomerResponse.from_orm_customer(customer, tenant_ctx.company_id)


@router.post(
    "/customers/{customer_id}/reactivate",
    response_model=CustomerResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Reactivate Customer Account",
)
async def reactivate_customer(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Reactivate an inactive customer account."""
    service = CrmService(db, tenant_ctx)
    customer = await service.reactivate_customer(customer_id)
    return CustomerResponse.from_orm_customer(customer, tenant_ctx.company_id)


@router.delete(
    "/customers/{customer_id}/permanent",
    dependencies=[Depends(require_role(UserRole.SYSADMIN))],
    summary="Permanently Delete Customer (Conditional)",
)
async def permanent_delete_customer(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Permanently delete customer from PostgreSQL ONLY if zero transaction dependencies exist."""
    service = CrmService(db, tenant_ctx)
    return await service.permanent_delete_customer(customer_id)


@router.delete(
    "/customers/{customer_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_customer(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Soft delete a customer."""
    service = CrmService(db, tenant_ctx)
    await service.delete_customer(customer_id)
    return {"status": "success", "message": f"Customer '{customer_id}' deleted."}


@router.post(
    "/customers/merge",
    response_model=CustomerMergeResponse,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.ADMIN, UserRole.MANAGER))],
    summary="Authoritative Corporate Customer Merge & Consolidation (BD-2)",
)
async def merge_customers(
    payload: CustomerMergeRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """
    Consolidate a duplicate or subsidiary customer into an authoritative master customer.
    Enforces BD-2 PAN parity guard, reconciles store delivery locations, Model C company relationships,
    and re-points all transactional history with cryptographic WORM audit logging.
    """
    service = CrmService(db, tenant_ctx)
    return await service.merge_customer(
        target_id=payload.target_customer_id,
        source_id=payload.source_customer_id,
        reason=payload.reason,
        actor_user_id=current_user.id,
        actor_role=current_user.role.value if hasattr(current_user.role, "value") else str(current_user.role),
    )



# --- Customer Company Relationships (Model C) ---

@router.get(
    "/customers/{customer_id}/company-relationships",
    response_model=List[CustomerCompanyRelationshipResponse],
    summary="List Customer Company Commercial Relationships",
)
async def list_customer_company_relationships(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List all company commercial relationships for a customer."""
    service = CrmService(db, tenant_ctx)
    return await service.list_company_relationships(customer_id)


@router.post(
    "/customers/{customer_id}/company-relationships",
    response_model=CustomerCompanyRelationshipResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Create Customer Company Commercial Relationship",
)
async def create_customer_company_relationship(
    customer_id: str,
    payload: CustomerCompanyRelationshipCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Create a company-specific commercial relationship with cross-company customer group validation."""
    service = CrmService(db, tenant_ctx)
    return await service.create_company_relationship(customer_id, payload)


@router.put(
    "/customers/{customer_id}/company-relationships/{relationship_id}",
    response_model=CustomerCompanyRelationshipResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Update Customer Company Commercial Relationship",
)
async def update_customer_company_relationship(
    customer_id: str,
    relationship_id: str,
    payload: CustomerCompanyRelationshipUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Update commercial parameters on a customer-company relationship."""
    service = CrmService(db, tenant_ctx)
    return await service.update_company_relationship(customer_id, relationship_id, payload)


@router.get(
    "/customers/{customer_id}/credit-exposure",
    response_model=CustomerCreditExposureResponse,
    summary="Consolidated Customer Group Credit Exposure (BD-6)",
)
async def get_customer_credit_exposure(
    customer_id: str,
    include_inactive: bool = Query(False, description="Include inactive/deleted company relationships"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Consolidated Group Credit Exposure & Treasury Monitoring (BD-6).
    Aggregates multi-company commercial credit relationships, queries ledger balances
    across all operating legal entities, computes consolidated exposure metrics,
    and evaluates enterprise treasury credit risk tiers.
    """
    service = CrmService(db, tenant_ctx)
    return await service.get_customer_credit_exposure(customer_id, include_inactive=include_inactive)



@router.get("/customers/{customer_id}/dependants", response_model=List[CustomerRelationshipResponse])
async def list_customer_dependants(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    service = CrmHierarchyService(db, tenant_ctx)
    return await service.list_dependants(customer_id)


@router.post(
    "/customers/{customer_id}/restore-linked-soft-deleted",
    response_model=CustomerLinkedRestoreResponse,
    dependencies=[Depends(require_role(UserRole.SYSADMIN))],
    summary="Preview or Restore Soft-Deleted Active Linked Customers",
)
async def restore_linked_soft_deleted_customers(
    customer_id: str,
    payload: CustomerLinkedRestoreRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: User = Depends(get_current_user),
):
    """Restore only explicitly confirmed active child records after a dry-run preview."""
    service = CrmService(db, tenant_ctx)
    return await service.restore_linked_soft_deleted_children(
        parent_customer_id=customer_id,
        confirmed_customer_ids=payload.confirmed_customer_ids,
        excluded_customer_ids=payload.excluded_customer_ids,
        expected_candidate_count=payload.expected_candidate_count,
        dry_run=payload.dry_run,
        current_user=current_user,
    )


@router.post(
    "/customers/{customer_id}/dependants",
    response_model=CustomerRelationshipResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def create_customer_dependant(
    customer_id: str,
    relationship_in: CustomerRelationshipCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    service = CrmHierarchyService(db, tenant_ctx)
    return await service.create_dependant(customer_id, relationship_in)


@router.get("/customers/{customer_id}/hierarchy", response_model=CustomerHierarchyTreeResponse)
async def get_customer_hierarchy_tree(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Project full N-tier recursive customer hierarchy tree.
    Discovers root holding corporation by traversing uphill, then recursively builds the descendant tree.
    """
    service = CrmHierarchyService(db, tenant_ctx)
    return await service.get_hierarchy_tree(customer_id)


@router.post(
    "/customers/{customer_id}/bulk-assign-dependants",
    response_model=BulkAssignDependantsResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def bulk_assign_customer_dependants(
    customer_id: str,
    payload: BulkAssignDependantsRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Atomically assign multiple candidate customers as subordinate children under parent customer.
    Enforces tenant boundaries, cycle prevention, and optional replacement of existing parents.
    """
    service = CrmHierarchyService(db, tenant_ctx)
    return await service.bulk_assign_dependants(customer_id, payload)


@router.get("/customers/{customer_id}/assignable-children", response_model=List[AssignableChildCandidate])
async def list_assignable_children(
    customer_id: str,
    q: Optional[str] = None,
    limit: int = 50,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Search candidate customers eligible for assignment to the specified parent.
    Excludes the parent itself, all current ancestors (to prevent cycles), and direct children.
    """
    service = CrmHierarchyService(db, tenant_ctx)
    return await service.list_assignable_children(customer_id, q=q, limit=limit)


@router.post(
    "/customers/{target_id}/merge/{source_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def merge_customer(
    target_id: str,
    source_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Merge source customer history and master data into the target customer."""
    service = CrmService(db, tenant_ctx)
    return await service.merge_customer(target_id, source_id)



# ---------------------------------------------------------------------------
# CUSTOMER CATALOGUE — Per-Customer Sub-Resource Endpoints (v3.10.0)
# ---------------------------------------------------------------------------

@router.get(
    "/customers/{customer_id}/loyalty",
    summary="Customer Loyalty Profile",
    tags=["Customer Catalogue"],
)
async def get_customer_loyalty(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Returns the loyalty membership profile, points balance, tier, and recent
    loyalty transactions for a given customer.
    """
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.get_customer_loyalty(customer_id)


@router.get(
    "/customers/{customer_id}/credit",
    summary="Customer Credit & Outstanding Summary",
    tags=["Customer Catalogue"],
)
async def get_customer_credit(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Returns credit limit, credit used (outstanding), credit days, credit hold
    status, and available credit for the given customer.
    Credit policy fields live on CustomerGroup; payment terms on CustomerPolicy.
    """
    service = CrmQueryService(db, tenant_ctx)
    return await service.get_customer_credit(customer_id)


@router.get(
    "/customers/{customer_id}/purchases",
    summary="Customer Purchase History",
    tags=["Customer Catalogue"],
)
async def get_customer_purchases(
    customer_id: str,
    limit: int = Query(20, ge=1, le=100),
    skip: int = Query(0, ge=0),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Returns paginated sales invoices for the given customer, ordered by date
    descending. Includes invoice totals, payment mode, and status.
    """
    service = CrmQueryService(db, tenant_ctx)
    return await service.get_customer_purchases_summary(customer_id, limit=limit, skip=skip)


@router.get(
    "/customers/{customer_id}/summary",
    summary="Customer 360 Summary",
    tags=["Customer Catalogue"],
)
async def get_customer_summary(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Returns a lightweight aggregated 360 summary for a customer:
    total invoices, lifetime spend, last purchase date, outstanding,
    loyalty tier, and credit status. Designed for quick display in
    the Customer Catalogue list and detail header card.
    """
    service = Crm360Service(db, tenant_ctx)
    return await service.get_customer_summary(customer_id)


# --- Customer Group Endpoints ---

@router.post(
    "/customer-groups",
    response_model=CustomerGroupResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def create_customer_group(
    group_in: CustomerGroupCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Create a new customer group. Requires MANAGER or SYSADMIN role."""
    service = CrmService(db, tenant_ctx)
    return await service.create_customer_group(group_in)


@router.get("/customer-groups", response_model=List[CustomerGroupResponse])
async def list_customer_groups(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=100),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    repo = CustomerGroupRepository(db, tenant_ctx)
    return await repo.get_all(skip=skip, limit=limit)


@router.get("/customer-groups/{group_id}", response_model=CustomerGroupResponse)
async def get_customer_group(
    group_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    repo = CustomerGroupRepository(db, tenant_ctx)
    group = await repo.get(group_id)
    if not group:
        raise HTTPException(status_code=404, detail="Customer group not found")
    return group


@router.put(
    "/customer-groups/{group_id}",
    response_model=CustomerGroupResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Full update of a Customer Group (credit policy, limits, permissions)",
    tags=["Customer Catalogue"],
)
async def update_customer_group_put(
    group_id: str,
    group_in: CustomerGroupUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Full replace update for a CustomerGroup record. Accepts all mutable fields.
    Requires MANAGER or SYSADMIN role.
    Used by corporate customer workflow to update credit limits, payment terms,
    and billing permissions without recreating the group.
    """
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.update_customer_group(group_id, group_in)


@router.patch(
    "/customer-groups/{group_id}",
    response_model=CustomerGroupResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
    summary="Partial update of a Customer Group",
    tags=["Customer Catalogue"],
)
async def update_customer_group_patch(
    group_id: str,
    group_in: CustomerGroupUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Partial update for a CustomerGroup — only provided fields are changed.
    Requires MANAGER or SYSADMIN role.
    """
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.update_customer_group(group_id, group_in)


# --- Customer Price Groups Endpoint ---

@router.get(
    "/customer-price-groups",
    summary="List Customer Price Groups",
    tags=["Customer Catalogue"],
)
async def list_customer_price_groups(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=100),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Returns all customer price groups available for the tenant.
    Used by Customer Price Group Master and Customer Catalogue dropdowns.
    """
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.list_customer_price_groups(skip=skip, limit=limit)


@router.post(
    "/customer-price-groups",
    summary="Create or Upsert Customer Price Group",
    tags=["Customer Catalogue"],
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def upsert_customer_price_group(
    payload: CustomerPriceGroupPayload,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Creates or updates a Customer Price Group (credit terms, tax type, and transaction permissions)."""
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.upsert_customer_price_group(payload)


@router.put(
    "/customer-price-groups/{group_code}",
    summary="Update Customer Price Group",
    tags=["Customer Catalogue"],
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def update_customer_price_group(
    group_code: str,
    payload: CustomerPriceGroupPayload,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Updates a Customer Price Group identified by code."""
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.upsert_customer_price_group(payload, target_code=group_code)


@router.delete(
    "/customer-price-groups/{group_code}",
    summary="Delete Customer Price Group",
    tags=["Customer Catalogue"],
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_customer_price_group(
    group_code: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Soft-deletes a Customer Price Group by code."""
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.delete_customer_price_group(group_code)


# ---------------------------------------------------------------------------
# M3: CRM Segment Master CRUD (v3.12.0)
# Tag-based backward-compatible + rule-based CrmSegment table
# ---------------------------------------------------------------------------

@router.get(
    "/segments",
    summary="List CRM Segments",
    tags=["Customer Catalogue"],
)
async def list_crm_segments(
    skip: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=100),
    segment_type: Optional[str] = Query(None, description="TAG_BASED | RULE_BASED | MANUAL. Omit for all."),
    include_tag_derived: bool = Query(True, description="Include tag-derived segments if no DB segments exist."),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Lists CRM segments. Returns DB-backed CrmSegment rows first; if none exist,
    falls back to tag-derived segments from Customer.tags (backward compatible).
    """
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.list_crm_segments(
        skip=skip,
        limit=limit,
        segment_type=segment_type,
        include_tag_derived=include_tag_derived,
    )


@router.post(
    "/segments",
    summary="Create CRM Segment",
    tags=["Customer Catalogue"],
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def create_crm_segment(
    payload: dict,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Creates a named CRM segment. MANAGER/SYSADMIN only."""
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.create_crm_segment(payload)


@router.get(
    "/segments/{segment_id}",
    summary="Get CRM Segment",
    tags=["Customer Catalogue"],
)
async def get_crm_segment(
    segment_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.get_crm_segment(segment_id)


@router.post(
    "/segments/{segment_id}/members",
    summary="Add Customer to Segment",
    tags=["Customer Catalogue"],
    status_code=201,
    dependencies=[Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER))],
)
async def add_segment_member(
    segment_id: str,
    payload: dict,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Manually assigns a customer to a CRM segment."""
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.add_segment_member(segment_id, payload)


@router.get(
    "/customers/{customer_id}/segments",
    summary="Customer Segment Memberships",
    tags=["Customer Catalogue"],
)
async def get_customer_segments(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Returns DB-backed segment memberships + tag-derived segments for the customer."""
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.get_customer_segments(customer_id)


# --- Customer Export Endpoint (M2) ---

@router.get(
    "/export/customers",
    summary="Export Customer Master Data",
    tags=["Customer Catalogue"],
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.REPORT_USER))],
)
async def export_customers(
    fmt: str = Query("csv", description="Export format: csv or json"),
    status: Optional[str] = Query(None, description="Filter by status (Active, Inactive, Archived). Omit for all."),
    q: Optional[str] = Query(None, description="Optional search query"),
    limit: int = Query(1000, ge=1, le=5000),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Exports customer master data for the tenant in CSV or JSON format.
    Includes: code, name, mobile, email, GST number, group, outstanding, status, tags.
    MANAGER / SYSADMIN / REPORT_USER access only.
    """
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.export_customers(fmt=fmt, status=status, q=q, limit=limit)


# ---------------------------------------------------------------------------
# H2: Customer Group Code Management
# ---------------------------------------------------------------------------

@router.patch(
    "/customer-groups/{group_id}/code",
    summary="Set CustomerGroup Short Code",
    tags=["Customer Catalogue"],
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def set_customer_group_code(
    group_id: str,
    payload: dict,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Sets the short code for a CustomerGroup (e.g. CG-CORP, CG-VIP).
    Idempotent — safe to call multiple times.
    MANAGER/SYSADMIN only.
    """
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.set_customer_group_code(group_id, payload)


# ---------------------------------------------------------------------------
# M4: Batch Streaming Export (paginated, no row limit)
# ---------------------------------------------------------------------------

@router.get(
    "/export/customers/batch",
    summary="Batch Streaming Customer Export",
    tags=["Customer Catalogue"],
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.REPORT_USER))],
)
async def export_customers_batch(
    fmt: str = Query("csv", description="Export format: csv"),
    status: Optional[str] = Query(None),
    batch_size: int = Query(500, ge=100, le=2000),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Full tenant customer dump as a streaming CSV — no row limit.
    Uses server-side cursor (yield_per) to avoid memory pressure.
    Suitable for bulk exports of 5000+ records.
    MANAGER / SYSADMIN / REPORT_USER access only.
    """
    service = CrmSegmentsExportService(db, tenant_ctx)
    return await service.export_customers_batch(status=status, batch_size=batch_size)


# --- Customer GST Registration Endpoints ---

@router.get(
    "/customers/{customer_id}/gst-registrations",
    response_model=List[CustomerGSTRegistrationResponse],
)
async def list_customer_gst_registrations(
    customer_id: str,
    include_inactive: bool = Query(False, alias="includeInactive"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List all GST registrations for a customer."""
    service = CrmService(db, tenant_ctx)
    registrations = await service.list_gst_registrations(customer_id, include_inactive=include_inactive)
    return [CustomerGSTRegistrationResponse.model_validate(r) for r in registrations]


@router.post(
    "/customers/{customer_id}/gst-registrations",
    response_model=CustomerGSTRegistrationResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def create_customer_gst_registration(
    customer_id: str,
    reg_in: CustomerGSTRegistrationCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Create a new multi-state GST registration for a customer. Requires MANAGER or SYSADMIN role."""
    service = CrmService(db, tenant_ctx)
    registration = await service.create_gst_registration(customer_id, reg_in)
    return CustomerGSTRegistrationResponse.model_validate(registration)


@router.get(
    "/customers/{customer_id}/gst-registrations/{reg_id}",
    response_model=CustomerGSTRegistrationResponse,
)
async def get_customer_gst_registration(
    customer_id: str,
    reg_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Get a specific GST registration for a customer."""
    service = CrmService(db, tenant_ctx)
    registration = await service.get_gst_registration(customer_id, reg_id)
    return CustomerGSTRegistrationResponse.model_validate(registration)


@router.put(
    "/customers/{customer_id}/gst-registrations/{reg_id}",
    response_model=CustomerGSTRegistrationResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def update_customer_gst_registration(
    customer_id: str,
    reg_id: str,
    reg_in: CustomerGSTRegistrationUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Update a customer's GST registration. Requires MANAGER or SYSADMIN role."""
    service = CrmService(db, tenant_ctx)
    registration = await service.update_gst_registration(customer_id, reg_id, reg_in)
    return CustomerGSTRegistrationResponse.model_validate(registration)


@router.put(
    "/customers/{customer_id}/gst-registrations/{reg_id}/primary",
    response_model=CustomerGSTRegistrationResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
@router.patch(
    "/customers/{customer_id}/gst-registrations/{reg_id}/primary",
    response_model=CustomerGSTRegistrationResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def set_primary_customer_gst_registration(
    customer_id: str,
    reg_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Set a GST registration as the customer's primary registration. Requires MANAGER or SYSADMIN role."""
    service = CrmService(db, tenant_ctx)
    registration = await service.set_primary_gst_registration(customer_id, reg_id)
    return CustomerGSTRegistrationResponse.model_validate(registration)


@router.delete(
    "/customers/{customer_id}/gst-registrations/{reg_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_customer_gst_registration(
    customer_id: str,
    reg_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Soft-delete / deactivate a customer's GST registration. Requires MANAGER or SYSADMIN role."""
    service = CrmService(db, tenant_ctx)
    return await service.delete_gst_registration(customer_id, reg_id)


# --- Customer Delivery Location & Store Code Lookup Endpoints ---

@router.get(
    "/store-codes/lookup",
    response_model=List[StoreCodeLookupItem],
    dependencies=[Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN, UserRole.REPORT_USER, UserRole.VIEWER))],
)
async def lookup_store_codes(
    q: Optional[str] = Query(None, description="Search by store code, store name, city, state, or customer"),
    current_customer_id: Optional[str] = Query(None, alias="currentCustomerId", description="Current customer ID when editing"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Searchable Store Code Lookup across tenant.
    Codes assigned to other customers remain visible but disabled (is_selectable=False).
    Codes belonging to current customer remain selectable.
    """
    service = CrmService(db, tenant_ctx)
    return await service.list_store_code_lookup(
        q=q, current_customer_id=current_customer_id, skip=skip, limit=limit
    )


@router.get(
    "/delivery-locations/search",
    response_model=List[CustomerDeliveryLocationResponse],
    dependencies=[Depends(require_role(UserRole.CASHIER, UserRole.MANAGER, UserRole.SYSADMIN, UserRole.REPORT_USER, UserRole.VIEWER))],
)
async def search_delivery_locations(
    q: Optional[str] = Query(None, description="Search by store code, location name, city, state, or PIN"),
    customer_id: Optional[str] = Query(None, alias="customerId", description="Optional customer filter"),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Search delivery locations across the tenant company. Accessible by Cashiers and Managers."""
    service = CrmService(db, tenant_ctx)
    locations = await service.search_delivery_locations(q=q, customer_id=customer_id, skip=skip, limit=limit)
    return [CustomerDeliveryLocationResponse.model_validate(l) for l in locations]


@router.get(
    "/customers/{customer_id}/delivery-locations",
    response_model=List[CustomerDeliveryLocationResponse],
)
async def list_customer_delivery_locations(
    customer_id: str,
    include_inactive: bool = Query(False, alias="includeInactive"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List all delivery locations for a customer."""
    service = CrmService(db, tenant_ctx)
    locations = await service.list_delivery_locations(customer_id, include_inactive=include_inactive)
    return [CustomerDeliveryLocationResponse.model_validate(l) for l in locations]


@router.post(
    "/customers/{customer_id}/delivery-locations",
    response_model=CustomerDeliveryLocationResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def create_customer_delivery_location(
    customer_id: str,
    loc_in: CustomerDeliveryLocationCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Create a new delivery location / store code for a customer. Requires MANAGER or SYSADMIN role."""
    service = CrmService(db, tenant_ctx)
    location = await service.create_delivery_location(customer_id, loc_in)
    return CustomerDeliveryLocationResponse.model_validate(location)


@router.get(
    "/customers/{customer_id}/delivery-locations/{location_id}",
    response_model=CustomerDeliveryLocationResponse,
)
async def get_customer_delivery_location(
    customer_id: str,
    location_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Get a specific delivery location for a customer."""
    service = CrmService(db, tenant_ctx)
    location = await service.get_delivery_location(customer_id, location_id)
    return CustomerDeliveryLocationResponse.model_validate(location)


@router.put(
    "/customers/{customer_id}/delivery-locations/{location_id}",
    response_model=CustomerDeliveryLocationResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def update_customer_delivery_location(
    customer_id: str,
    location_id: str,
    loc_in: CustomerDeliveryLocationUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Update a customer delivery location. Requires MANAGER or SYSADMIN role."""
    service = CrmService(db, tenant_ctx)
    location = await service.update_delivery_location(customer_id, location_id, loc_in)
    return CustomerDeliveryLocationResponse.model_validate(location)


@router.delete(
    "/customers/{customer_id}/delivery-locations/{location_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_customer_delivery_location(
    customer_id: str,
    location_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Soft-delete / deactivate a customer delivery location. Requires MANAGER or SYSADMIN role."""
    service = CrmService(db, tenant_ctx)
    return await service.delete_delivery_location(customer_id, location_id)


@router.put(
    "/customers/{customer_id}/delivery-locations/{location_id}/default",
    response_model=CustomerDeliveryLocationResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def set_default_customer_delivery_location(
    customer_id: str,
    location_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Set a delivery location as the customer's active default shipping location."""
    service = CrmService(db, tenant_ctx)
    location = await service.set_default_delivery_location(customer_id, location_id)
    return CustomerDeliveryLocationResponse.model_validate(location)


# --- Store Typed Addresses Endpoints ---

@router.get(
    "/customers/{customer_id}/delivery-locations/{location_id}/addresses",
    response_model=List[StoreAddressItem],
)
async def list_store_addresses(
    customer_id: str,
    location_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List all typed addresses for a delivery location / store code."""
    service = CrmService(db, tenant_ctx)
    return await service.list_store_addresses(customer_id, location_id)


@router.post(
    "/customers/{customer_id}/delivery-locations/{location_id}/addresses",
    response_model=StoreAddressItem,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def add_store_address(
    customer_id: str,
    location_id: str,
    addr_in: StoreAddressCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Add a typed address (Delivery, Billing, Warehouse, Registered, Shipping, Other) to a store code."""
    service = CrmService(db, tenant_ctx)
    return await service.add_store_address(customer_id, location_id, addr_in)


@router.put(
    "/customers/{customer_id}/delivery-locations/{location_id}/addresses/{address_id}",
    response_model=StoreAddressItem,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def update_store_address(
    customer_id: str,
    location_id: str,
    address_id: str,
    addr_in: StoreAddressUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Update a typed address for a store code."""
    service = CrmService(db, tenant_ctx)
    return await service.update_store_address(customer_id, location_id, address_id, addr_in)


@router.delete(
    "/customers/{customer_id}/delivery-locations/{location_id}/addresses/{address_id}",
    response_model=StoreAddressItem,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def deactivate_store_address(
    customer_id: str,
    location_id: str,
    address_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Deactivate a typed address for a store code (soft deactivation preserving historical records)."""
    service = CrmService(db, tenant_ctx)
    return await service.deactivate_store_address(customer_id, location_id, address_id)


# --- Customer Billing Locations Endpoints ---

@router.get(
    "/customers/{customer_id}/billing-locations",
    response_model=List[CustomerBillingLocationResponse],
)
async def list_customer_billing_locations(
    customer_id: str,
    include_inactive: bool = Query(False),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List all billing locations for a customer."""
    service = CrmService(db, tenant_ctx)
    locations = await service.list_billing_locations(customer_id, include_inactive=include_inactive)
    return [CustomerBillingLocationResponse.model_validate(loc) for loc in locations]


@router.post(
    "/customers/{customer_id}/billing-locations",
    response_model=CustomerBillingLocationResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def create_customer_billing_location(
    customer_id: str,
    loc_in: CustomerBillingLocationCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Create a new billing location / billing store for a customer."""
    service = CrmService(db, tenant_ctx)
    location = await service.create_billing_location(customer_id, loc_in)
    return CustomerBillingLocationResponse.model_validate(location)


@router.get(
    "/customers/{customer_id}/billing-locations/{location_id}",
    response_model=CustomerBillingLocationResponse,
)
async def get_customer_billing_location(
    customer_id: str,
    location_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Get a single customer billing location."""
    service = CrmService(db, tenant_ctx)
    location = await service.get_billing_location(customer_id, location_id)
    return CustomerBillingLocationResponse.model_validate(location)


@router.put(
    "/customers/{customer_id}/billing-locations/{location_id}",
    response_model=CustomerBillingLocationResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def update_customer_billing_location(
    customer_id: str,
    location_id: str,
    loc_in: CustomerBillingLocationUpdate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Update a customer billing location."""
    service = CrmService(db, tenant_ctx)
    location = await service.update_billing_location(customer_id, location_id, loc_in)
    return CustomerBillingLocationResponse.model_validate(location)


@router.put(
    "/customers/{customer_id}/billing-locations/{location_id}/default",
    response_model=CustomerBillingLocationResponse,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def set_default_customer_billing_location(
    customer_id: str,
    location_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Set a billing location as the customer's active default billing location."""
    service = CrmService(db, tenant_ctx)
    location = await service.set_default_billing_location(customer_id, location_id)
    return CustomerBillingLocationResponse.model_validate(location)


@router.delete(
    "/customers/{customer_id}/billing-locations/{location_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_customer_billing_location(
    customer_id: str,
    location_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Soft-delete a customer billing location."""
    service = CrmService(db, tenant_ctx)
    return await service.delete_billing_location(customer_id, location_id)


# --- Customer External Identities Endpoints ---

@router.get(
    "/customers/{customer_id}/external-identities",
    response_model=List[CustomerExternalIdentityResponse],
)
async def list_customer_external_identities(
    customer_id: str,
    include_inactive: bool = Query(False),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """List all external identities mapped to this customer."""
    service = CrmService(db, tenant_ctx)
    identities = await service.list_external_identities(customer_id, include_inactive=include_inactive)
    return [CustomerExternalIdentityResponse.model_validate(ident) for ident in identities]


@router.post(
    "/customers/{customer_id}/external-identities",
    response_model=CustomerExternalIdentityResponse,
    status_code=201,
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN, UserRole.CASHIER))],
)
async def create_customer_external_identity(
    customer_id: str,
    ext_in: CustomerExternalIdentityCreate,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Register an external ERP identity for a customer."""
    service = CrmService(db, tenant_ctx)
    identity = await service.create_external_identity(customer_id, ext_in)
    return CustomerExternalIdentityResponse.model_validate(identity)


@router.delete(
    "/customers/{customer_id}/external-identities/{identity_id}",
    dependencies=[Depends(require_role(UserRole.MANAGER, UserRole.SYSADMIN))],
)
async def delete_customer_external_identity(
    customer_id: str,
    identity_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Deactivate an external identity mapping."""
    service = CrmService(db, tenant_ctx)
    return await service.delete_external_identity(customer_id, identity_id)



# ---------------------------------------------------------------------------
# LYL-ADJ-001: Grant Bonus Points  (Sprint 19)
# POST /api/v1/crm/loyalty/members/{member_id}/bonus
# ---------------------------------------------------------------------------

from pydantic import BaseModel as _BaseModel

class LoyaltyAdjIn(_BaseModel):
    points: float
    reason: str
    reference_id: str = ""

@router.post("/loyalty/members/{member_id}/bonus", status_code=201)
async def grant_loyalty_bonus(
    member_id: str,
    body:      LoyaltyAdjIn,
    tenant:    TenantContext    = Depends(get_tenant_context),
    db:        AsyncSession     = Depends(get_company_db),
    current_user=Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER)),
):
    """
    LYL-ADJ-001 -- Grant BONUS points to a loyalty member.
    MANAGER role required. Points added to current_points_balance and
    a BONUS row written to loyalty_transactions.
    """
    service = CrmSegmentsExportService(db, tenant)
    return await service.adjust_loyalty_points(
        member_id=member_id,
        points=body.points,
        reason=body.reason,
        reference_id=body.reference_id,
        current_user=current_user,
        mode="bonus",
    )


# ---------------------------------------------------------------------------
# LYL-ADJ-002: Expire Points  (Sprint 19)
# POST /api/v1/crm/loyalty/members/{member_id}/expire
# ---------------------------------------------------------------------------

@router.post("/loyalty/members/{member_id}/expire", status_code=201)
async def expire_loyalty_points(
    member_id: str,
    body:      LoyaltyAdjIn,
    tenant:    TenantContext    = Depends(get_tenant_context),
    db:        AsyncSession     = Depends(get_company_db),
    current_user=Depends(require_role(UserRole.SYSADMIN, UserRole.MANAGER)),
):
    """
    LYL-ADJ-002 -- Expire / deduct points from a loyalty member.
    MANAGER role required. Points deducted from current_points_balance (floor 0)
    and an EXPIRY row written to loyalty_transactions.
    """
    service = CrmSegmentsExportService(db, tenant)
    return await service.adjust_loyalty_points(
        member_id=member_id,
        points=body.points,
        reason=body.reason,
        reference_id=body.reference_id,
        current_user=current_user,
        mode="expire",
    )


# ---------------------------------------------------------------------------
# C3: Customer Purchase History  (v3.13.0)
# GET /api/v1/crm/customers/{customer_id}/purchases
# ---------------------------------------------------------------------------

@router.get(
    "/customers/{customer_id}/purchases",
    summary="Customer Purchase History",
    tags=["Customer Catalogue"],
)
async def get_customer_purchases(
    customer_id: str,
    limit: int = Query(20, ge=1, le=200),
    offset: int = Query(0, ge=0),
    status: Optional[str] = Query(None, description="Filter: PAID | Submitted | Draft | Cancelled"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    C3 — Paginated purchase (invoice) history for a customer.
    Returns: invoice_no, date, grand_total, status, payment_mode, source_type.
    Ordered by date DESC.
    """
    service = CrmQueryService(db, tenant_ctx)
    return await service.get_customer_purchases_detailed(
        customer_id,
        limit=limit,
        offset=offset,
        status=status,
    )


# ---------------------------------------------------------------------------
# H8: Customer 360 Composite Endpoint  (v3.13.0)
# GET /api/v1/crm/customers/{customer_id}/360
# ---------------------------------------------------------------------------

@router.get(
    "/customers/{customer_id}/360",
    summary="Customer 360 Composite View",
    tags=["Customer Catalogue"],
)
async def get_customer_360(
    customer_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    H8 — Composite 360 view for a customer.
    Aggregates in a single call:
    - Identity: name, code, mobile, email, status, type, environment, gst_no
    - Credit: limit, outstanding, credit_hold
    - Purchase: total_invoices, total_spend, last_purchase_date, avg_order_value
    - Loyalty: enrolled, tier_name, points_balance
    - Segments: segment_count, segment_names[]
    - Group: group_id, group_name, group_code
    """
    service = Crm360Service(db, tenant_ctx)
    return await service.get_customer_360(customer_id)
