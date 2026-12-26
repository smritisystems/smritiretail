"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.23.0
Created      : 2026-08-23
Modified     : 2026-08-23
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from datetime import date, datetime, timezone, timedelta
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc

from ...api.deps import get_company_db, get_current_user, get_tenant_context, TenantContext
from ...services.analytics_svc import AnalyticalIntelligenceService
from ...services.f9_dashboard_service import F9DashboardService
from ...models.sales import SalesInvoice, SalesInvoiceItem
from ...models.crm import Customer

router = APIRouter()
BUSINESS_TIMEZONE = ZoneInfo("Asia/Kolkata")


def retail_business_date(now: Optional[datetime] = None) -> date:
    instant = now or datetime.now(timezone.utc)
    return instant.astimezone(BUSINESS_TIMEZONE).date()


@router.get("/home-summary")
async def get_home_summary(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """Plain-language daily summary for role-based guided home screens."""
    today = retail_business_date()

    invoice_filters = (
        SalesInvoice.company_id == tenant_ctx.company_id,
        SalesInvoice.is_deleted.is_(False),
        SalesInvoice.status.notin_(["CANCELLED", "Cancelled", "DRAFT", "Draft"]),
        SalesInvoice.date == today,
    )
    if tenant_ctx.branch_id:
        invoice_filters += (
            (SalesInvoice.branch_id == tenant_ctx.branch_id) | (SalesInvoice.branch_id.is_(None)),
        )

    totals = await db.execute(
        select(
            func.count(SalesInvoice.id),
            func.coalesce(func.sum(SalesInvoice.net_amount), 0),
            func.coalesce(func.sum(SalesInvoice.balance_amount), 0),
        ).where(*invoice_filters)
    )
    invoice_count, total_sales, outstanding = totals.one()

    items_sold = await db.execute(
        select(func.coalesce(func.sum(SalesInvoiceItem.quantity), 0))
        .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
        .where(*invoice_filters)
    )

    customer_count = await db.execute(
        select(func.count(Customer.id)).where(
            Customer.company_id == tenant_ctx.company_id,
            Customer.is_deleted.is_(False),
            Customer.created_date == today,
        )
    )

    recent = await db.execute(
        select(SalesInvoice)
        .where(*invoice_filters)
        .order_by(desc(SalesInvoice.created_at), desc(SalesInvoice.id))
        .limit(5)
    )

    recent_rows = []
    for invoice in recent.scalars().all():
        recent_rows.append({
            "id": invoice.id,
            "invoice_no": invoice.invoice_no,
            "customer_name": invoice.customer_name or "Walk-in Customer",
            "net_amount": float(invoice.net_amount or 0),
            "status": invoice.status or "Posted",
            "date": invoice.date.isoformat() if invoice.date else today.isoformat(),
        })

    return {
        "date": today.isoformat(),
        "today_sales": float(total_sales or 0),
        "bill_count": int(invoice_count or 0),
        "items_sold": float(items_sold.scalar() or 0),
        "new_customer_count": int(customer_count.scalar() or 0),
        "today_unpaid_balance": float(outstanding or 0),
        "customer_outstanding": float(outstanding or 0),
        "recent_sales": recent_rows,
    }


class RebuildAggregatesRequest(BaseModel):
    target_date: date


@router.get("/daily-sales-summary")
async def get_daily_sales_summary(
    start_date: Optional[date] = None,
    end_date: Optional[date] = None,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Returns high-speed pre-aggregated daily sales metrics from the Analytics Plane.
    """
    today = datetime.now(timezone.utc).date()
    s_date = start_date or (today - timedelta(days=30))
    e_date = end_date or today

    trends = await AnalyticalIntelligenceService.get_daily_sales_trends(
        session=db,
        company_id=tenant_ctx.company_id,
        start_date=s_date,
        end_date=e_date,
        branch_id=tenant_ctx.branch_id
    )
    return {
        "company_id": tenant_ctx.company_id,
        "start_date": s_date.isoformat(),
        "end_date": e_date.isoformat(),
        "facts_count": len(trends),
        "facts": trends
    }


@router.get("/category-margins")
async def get_category_margins(
    lookback_days: int = Query(30, ge=1, le=365),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Returns category profitability, units sold, estimated COGS, and profit margin percentages.
    """
    margins = await AnalyticalIntelligenceService.get_category_profitability_rollups(
        session=db,
        company_id=tenant_ctx.company_id,
        lookback_days=lookback_days
    )
    return {
        "company_id": tenant_ctx.company_id,
        "lookback_days": lookback_days,
        "category_count": len(margins),
        "categories": margins
    }


@router.post("/rebuild-aggregates")
async def rebuild_daily_aggregates(
    req: RebuildAggregatesRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    On-demand re-aggregation and caching of daily sales facts for a given date.
    """
    fact = await AnalyticalIntelligenceService.compute_and_store_daily_aggregates(
        session=db,
        company_id=tenant_ctx.company_id,
        target_date=req.target_date,
        branch_id=tenant_ctx.branch_id
    )
    await db.commit()
    return {
        "fact_id": fact.id,
        "fact_date": fact.fact_date.isoformat(),
        "total_revenue": float(fact.total_revenue),
        "invoice_count": fact.invoice_count,
        "gross_margin_amount": float(fact.gross_margin_amount),
        "gross_margin_percent": float(fact.gross_margin_percent)
    }


@router.post("/trigger-daemon-cycle")
async def trigger_analytics_daemon_cycle(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
):
    """
    Manually triggers the background analytics aggregation cycle for the current tenant.
    """
    from ...services.analytics_daemon import AnalyticsDaemonService
    from ...db.session import resolve_company_database_name
    db_name = await resolve_company_database_name(tenant_ctx.company_id)
    result = await AnalyticsDaemonService.run_tenant_rollup_cycle(
        db_name=db_name,
        company_id=tenant_ctx.company_id
    )
    return result


# ─────────────────────────────────────────────────────────────────────────────
# SMRITI Retail OS F9 Business Analysis Dashboard Endpoints
# ─────────────────────────────────────────────────────────────────────────────

class F9SlotConfigSchema(BaseModel):
    area: str
    report_code: str
    chart_type: str = "Column"
    value_type: str = "QTY"
    display_type: str = "2D"
    show_values: bool = True


class F9DashboardQueryRequest(BaseModel):
    financial_year_mode: str = "CURRENT"
    slots: List[F9SlotConfigSchema] = Field(default_factory=list)


class F9SaveConfigRequest(BaseModel):
    config_id: Optional[str] = None
    name: str
    financial_year_mode: str = "CURRENT"
    apply_to_all_users: bool = False
    set_as_default: bool = False
    slots: List[F9SlotConfigSchema] = Field(default_factory=list)


class F9CreateCustomReportRequest(BaseModel):
    name: str
    dimension: str = "category"
    metric: str = "sales"
    chart_type: str = "Column"


class F9AccessRestrictionsRequest(BaseModel):
    role_policies: Dict[str, Any] = Field(default_factory=dict)


class F9EmailReportRequest(BaseModel):
    to_email: str
    subject: str = "SMRITI Business Analysis Dashboard"
    financial_year_mode: str = "CURRENT"


def _extract_user_meta(current_user: Any) -> tuple[Optional[str], Optional[str]]:
    if isinstance(current_user, dict):
        return current_user.get("id") or current_user.get("sub"), current_user.get("role")
    return getattr(current_user, "id", None), getattr(current_user, "role", None)


@router.get("/f9/catalog")
async def get_f9_catalog_and_configs(
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    uid, role = _extract_user_meta(current_user)
    return await F9DashboardService.get_catalog_and_configs(
        db=db,
        company_id=tenant_ctx.company_id,
        user_id=uid,
        user_role=role,
    )


@router.post("/f9/query")
async def query_f9_dashboard(
    req: F9DashboardQueryRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    uid, role = _extract_user_meta(current_user)
    return await F9DashboardService.query_dashboard(
        db=db,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id,
        user_id=uid,
        user_role=role,
        slots=[s.model_dump() for s in req.slots],
        financial_year_mode=req.financial_year_mode,
    )


@router.get("/f9/summary")
async def get_f9_summary_info(
    financial_year_mode: str = Query("CURRENT"),
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    uid, role = _extract_user_meta(current_user)
    return await F9DashboardService.get_summary_info(
        db=db,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id,
        user_id=uid,
        user_role=role,
        financial_year_mode=financial_year_mode,
    )


@router.post("/f9/configs")
async def save_f9_dashboard_config(
    req: F9SaveConfigRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    uid, _ = _extract_user_meta(current_user)
    return await F9DashboardService.save_named_config(
        db=db,
        company_id=tenant_ctx.company_id,
        user_id=uid,
        name=req.name,
        slots=[s.model_dump() for s in req.slots],
        financial_year_mode=req.financial_year_mode,
        apply_to_all_users=req.apply_to_all_users,
        set_as_default=req.set_as_default,
        config_id=req.config_id,
    )


@router.delete("/f9/configs/{config_id}")
async def delete_f9_dashboard_config(
    config_id: str,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    deleted = await F9DashboardService.delete_named_config(
        db=db,
        company_id=tenant_ctx.company_id,
        config_id=config_id,
    )
    if not deleted:
        raise HTTPException(status_code=404, detail="Named dashboard configuration not found or protected.")
    return {"status": "deleted", "config_id": config_id}


@router.post("/f9/custom-reports")
async def create_f9_custom_report(
    req: F9CreateCustomReportRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    uid, _ = _extract_user_meta(current_user)
    if not req.name.strip():
        raise HTTPException(status_code=422, detail="Custom report name is required.")
    return await F9DashboardService.create_custom_report(
        db=db,
        company_id=tenant_ctx.company_id,
        user_id=uid,
        name=req.name,
        dimension=req.dimension,
        metric=req.metric,
        chart_type=req.chart_type,
    )


@router.post("/f9/restrictions")
async def save_f9_access_restrictions(
    req: F9AccessRestrictionsRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    uid, role = _extract_user_meta(current_user)
    if (role or "").strip().upper() not in ("ADMIN", "SYSADMIN", "MANAGER", "STORE_MANAGER"):
        raise HTTPException(status_code=403, detail="Only Manager or Admin roles may update dashboard restrictions.")
    return await F9DashboardService.save_access_policy(
        db=db,
        company_id=tenant_ctx.company_id,
        user_id=uid,
        role_policies=req.role_policies,
    )


@router.post("/f9/email")
async def email_f9_dashboard_report(
    req: F9EmailReportRequest,
    db: AsyncSession = Depends(get_company_db),
    tenant_ctx: TenantContext = Depends(get_tenant_context),
    current_user: Any = Depends(get_current_user),
):
    uid, role = _extract_user_meta(current_user)
    summary = await F9DashboardService.get_summary_info(
        db=db,
        company_id=tenant_ctx.company_id,
        branch_id=tenant_ctx.branch_id,
        user_id=uid,
        user_role=role,
        financial_year_mode=req.financial_year_mode,
    )
    return {
        "status": "prepared",
        "to_email": req.to_email,
        "subject": req.subject,
        "financial_year_label": summary.get("financial_year_label", ""),
        "summary_kpis": summary.get("kpis", {}),
        "message": "Dashboard summary snapshot prepared. Opening your default mail client with pre-filled summary.",
    }
