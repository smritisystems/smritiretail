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

import json
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.company_policy import CompanyPolicySetting
from ..models.customer_po import CustomerPurchaseOrder, CustomerPurchaseOrderLine
from ..schemas.customer_po import CustomerPOBillingRequest, OverBillingPolicy


async def resolve_overbilling_policy(company_id: str) -> tuple[OverBillingPolicy, dict[str, Any]]:
    """Resolve the active Customer PO overbilling policy for a company."""
    default_policy: dict[str, Any] = {"value": "BLOCK", "version": 1, "source": "CUSTOMER_PO_DEFAULT"}
    try:
        from ..db.session import async_session

        async with async_session() as ctrl_session:
            result = await ctrl_session.execute(
                select(CompanyPolicySetting).where(
                    CompanyPolicySetting.company_id == company_id,
                    CompanyPolicySetting.key == "OVER_BILLING_POLICY",
                )
            )
            setting = result.scalars().first()
            if setting:
                raw = setting.value
                parsed = json.loads(raw) if isinstance(raw, str) else raw
                value = str(parsed.get("value", "BLOCK")).upper()
                if value in {"BLOCK", "WARN", "ALLOW_WITH_AUTHORIZATION", "ALLOW"}:
                    return value, parsed  # type: ignore[return-value]
    except Exception:
        pass
    return "BLOCK", default_policy


async def validate_customer_po_billing(
    db: AsyncSession,
    tenant_ctx: Any,
    po_id: str,
    request: CustomerPOBillingRequest,
    *,
    lock: bool = False,
    enforce_policy: bool = False,
    policy_resolver: Any = None,
) -> tuple[CustomerPurchaseOrder, dict[str, CustomerPurchaseOrderLine]]:
    """Validate and optionally row-lock a Customer PO and its lines prior to billing."""

    def _scope(query, model):
        return query.where(
            model.company_id == tenant_ctx.company_id,
            model.branch_id == tenant_ctx.branch_id,
            model.is_deleted.is_(False),
        )

    query = _scope(
        select(CustomerPurchaseOrder).where(CustomerPurchaseOrder.id == po_id),
        CustomerPurchaseOrder,
    )
    if lock:
        # Serialize PO billing without blocking invoice foreign-key key-share checks.
        query = query.with_for_update(key_share=True)
    po = (await db.execute(query)).scalars().first()
    if not po:
        raise HTTPException(status_code=404, detail="Customer PO not found.")

    if lock:
        lines_query = _scope(
            select(CustomerPurchaseOrderLine)
            .where(CustomerPurchaseOrderLine.customer_po_id == po.id)
            .with_for_update(key_share=True),
            CustomerPurchaseOrderLine,
        )
        locked_lines = (await db.execute(lines_query)).scalars().all()
        po_lines = {line.id: line for line in locked_lines}
    else:
        lines_query = _scope(
            select(CustomerPurchaseOrderLine).where(CustomerPurchaseOrderLine.customer_po_id == po.id),
            CustomerPurchaseOrderLine,
        )
        lines = (await db.execute(lines_query)).scalars().all()
        po_lines = {line.id: line for line in lines}

    if request.invoice.get("customer_id") not in (None, po.customer_id, "CUST-WALKIN"):
        raise HTTPException(status_code=400, detail="Invoice customer does not match the Customer PO customer.")
    if len({line.customer_po_line_id for line in request.lines}) != len(request.lines):
        raise HTTPException(status_code=400, detail="Duplicate Customer PO line in billing request.")

    policy, _ = await (
        policy_resolver()
        if policy_resolver is not None
        else resolve_overbilling_policy(tenant_ctx.company_id)
    )
    for requested in request.lines:
        if requested.quantity <= 0:
            raise HTTPException(status_code=400, detail="Billing quantity must be greater than zero.")
        line = po_lines.get(requested.customer_po_line_id)
        if not line or line.customer_po_id != po.id:
            raise HTTPException(status_code=400, detail="PO line does not belong to the selected Customer PO.")
        if enforce_policy and requested.quantity > line.quantity_remaining:
            if policy == "BLOCK":
                raise HTTPException(
                    status_code=409,
                    detail=f"Over-billing blocked for PO line {line.line_number}; remaining quantity is {line.quantity_remaining}.",
                )
            elif policy == "ALLOW_WITH_AUTHORIZATION" and not request.authorization:
                raise HTTPException(
                    status_code=409,
                    detail=f"Over-billing requires authorization for PO line {line.line_number}; remaining quantity is {line.quantity_remaining}.",
                )
    return po, po_lines
