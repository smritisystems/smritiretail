"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 7.3.0
Created      : 2026-12-24
Modified     : 2026-12-24
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Shoper 9 Parity F9 Business Analysis Dashboard Service
Capability    : @smriti_capability(entity="report", capability="report.f9_dashboard", role="SPECIALIZED_UI", canonicalOwner="backend/app/services/visual_reports_service.py")
"""

from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from sqlalchemy import and_, case, desc, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.inventory import Product
from ..models.item_master import Item, ItemVariant
from ..models.payment_ledger import PaymentTransaction
from ..models.reporting import Dashboard
from ..models.sales import SalesInvoice, SalesInvoiceItem

BUSINESS_TZ = ZoneInfo("Asia/Kolkata")
F9_CONFIG_CATEGORY = "SHOPER_F9_DASHBOARD"
F9_ACCESS_CODE_PREFIX = "F9_ACCESS_"
F9_CUSTOM_CODE_PREFIX = "F9_CUSTOM_"

NON_REVENUE_STATUSES = ("CANCELLED", "Cancelled", "VOID", "Void")

SHOPER_F9_CHART_CATALOG: List[Dict[str, Any]] = [
    {"code": "CHART0", "name": "None", "group": "Control", "supports_qty": False, "supports_value": False, "default_chart_type": "Column"},
    {"code": "CHART1", "name": "Last 7 Days Sales", "group": "Period Sales", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART2", "name": "Last 15 Days Sales", "group": "Period Sales", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART3", "name": "Last Month Sales", "group": "Period Sales", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART4", "name": "This Month Sales", "group": "Period Sales", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART5", "name": "Current Financial Year Sales", "group": "Financial Year", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART6", "name": "Last Financial Year Sales", "group": "Financial Year", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART7", "name": "Current Quarter", "group": "Period Sales", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART8", "name": "Last Quarter", "group": "Period Sales", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART9", "name": "Quarter Wise Comparison", "group": "Comparison", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART10", "name": "Hourly Sales (Today & Yesterday)", "group": "Intraday", "supports_qty": True, "supports_value": True, "default_chart_type": "Line"},
    {"code": "CHART11", "name": "Top 10 Categories", "group": "Top Performers", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART12", "name": "Top 10 Brands", "group": "Top Performers", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART13", "name": "Top 10 Styles", "group": "Top Performers", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART14", "name": "10 Least Selling Categories", "group": "Slow Movers", "supports_qty": True, "supports_value": True, "default_chart_type": "Bar"},
    {"code": "CHART15", "name": "10 Least Selling Brands", "group": "Slow Movers", "supports_qty": True, "supports_value": True, "default_chart_type": "Bar"},
    {"code": "CHART16", "name": "10 Least Selling Styles", "group": "Slow Movers", "supports_qty": True, "supports_value": True, "default_chart_type": "Bar"},
    {"code": "CHART17", "name": "Salesperson Wise Comparison", "group": "Operations", "supports_qty": True, "supports_value": True, "default_chart_type": "Bar"},
    {"code": "CHART18", "name": "Payment Mode Wise Comparison", "group": "Operations", "supports_qty": True, "supports_value": True, "default_chart_type": "Pie"},
    {"code": "CHART19", "name": "Transaction Wise Comparison", "group": "Operations", "supports_qty": True, "supports_value": True, "default_chart_type": "Pie"},
    {"code": "CHART20", "name": "Gross Profit Monthly", "group": "Profitability", "supports_qty": False, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART21", "name": "Gross Profit Yearly", "group": "Profitability", "supports_qty": False, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART22", "name": "Discount Details (Top 20)", "group": "Discounts", "supports_qty": True, "supports_value": True, "default_chart_type": "Bar"},
    {"code": "CHART23", "name": "Year Wise Sales", "group": "Comparison", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
    {"code": "CHART24", "name": "Monthly Comparison (Fin. Year)", "group": "Comparison", "supports_qty": True, "supports_value": True, "default_chart_type": "Column"},
]

CATALOG_BY_CODE = {item["code"]: item for item in SHOPER_F9_CHART_CATALOG}

DEFAULT_AREA_SLOTS: List[Dict[str, Any]] = [
    {"area": "A", "report_code": "CHART1", "chart_type": "Column", "value_type": "QTY", "display_type": "2D", "show_values": True},
    {"area": "B", "report_code": "CHART2", "chart_type": "Column", "value_type": "QTY", "display_type": "2D", "show_values": True},
    {"area": "C", "report_code": "CHART13", "chart_type": "Column", "value_type": "QTY", "display_type": "2D", "show_values": True},
    {"area": "D", "report_code": "CHART4", "chart_type": "Column", "value_type": "QTY", "display_type": "2D", "show_values": True},
    {"area": "E", "report_code": "CHART5", "chart_type": "Column", "value_type": "QTY", "display_type": "2D", "show_values": True},
    {"area": "F", "report_code": "CHART7", "chart_type": "Column", "value_type": "QTY", "display_type": "2D", "show_values": True},
]


def _business_today() -> date:
    return datetime.now(timezone.utc).astimezone(BUSINESS_TZ).date()


def get_financial_year_bounds(ref_date: date, mode: str = "CURRENT") -> Tuple[date, date, str]:
    """Indian Apr-Mar Financial Year bounds and label (e.g. '2026-2027')."""
    base_start_year = ref_date.year if ref_date.month >= 4 else ref_date.year - 1
    if mode.upper() == "PREVIOUS":
        start_year = base_start_year - 1
    else:
        start_year = base_start_year
    return date(start_year, 4, 1), date(start_year + 1, 3, 31), f"{start_year}-{start_year + 1}"


def _quarter_bounds(ref_date: date, previous: bool = False) -> Tuple[date, date]:
    q_idx = (ref_date.month - 1) // 3
    q_start_month = q_idx * 3 + 1
    q_start = date(ref_date.year, q_start_month, 1)
    if previous:
        if q_start_month == 1:
            q_start = date(ref_date.year - 1, 10, 1)
        else:
            q_start = date(ref_date.year, q_start_month - 3, 1)
    if q_start.month == 10:
        q_end = date(q_start.year, 12, 31)
    else:
        q_end = date(q_start.year, q_start.month + 3, 1) - timedelta(days=1)
    return q_start, q_end


def _month_bounds(ref_date: date, previous: bool = False) -> Tuple[date, date]:
    if not previous:
        m_start = date(ref_date.year, ref_date.month, 1)
    else:
        if ref_date.month == 1:
            m_start = date(ref_date.year - 1, 12, 1)
        else:
            m_start = date(ref_date.year, ref_date.month - 1, 1)
    if m_start.month == 12:
        m_end = date(m_start.year, 12, 31)
    else:
        m_end = date(m_start.year, m_start.month + 1, 1) - timedelta(days=1)
    return m_start, m_end


def _fy_months(fy_start: date) -> List[Tuple[int, int, str]]:
    out = []
    y, m = fy_start.year, fy_start.month
    for _ in range(12):
        lbl = date(y, m, 1).strftime("%b")
        out.append((y, m, lbl))
        m += 1
        if m > 12:
            m = 1
            y += 1
    return out


class F9DashboardService:
    """Backend query, custom report, and named config service for Shoper 9 F9 Dashboard."""

    @staticmethod
    def _invoice_base_filters(company_id: str, branch_id: Optional[str]):
        filters = [
            SalesInvoice.company_id == company_id,
            SalesInvoice.is_deleted.is_(False),
            SalesInvoice.status.notin_(NON_REVENUE_STATUSES),
        ]
        if branch_id:
            filters.append(or_(SalesInvoice.branch_id == branch_id, SalesInvoice.branch_id.is_(None)))
        return filters

    @classmethod
    async def get_access_policy(
        cls,
        db: AsyncSession,
        company_id: str,
        user_id: Optional[str],
        user_role: Optional[str],
    ) -> Dict[str, Any]:
        norm_role = (user_role or "CASHIER").strip().upper()
        default_policy = {
            "can_view_dashboard": True,
            "can_view_summary": norm_role != "CASHIER",
            "restricted_report_codes": [],
            "role_policies": {
                "CASHIER": {
                    "can_view_dashboard": True,
                    "can_view_summary": False,
                    "restricted_report_codes": ["CHART20", "CHART21"],
                },
            },
        }
        try:
            stmt = select(Dashboard).where(
                Dashboard.code == f"{F9_ACCESS_CODE_PREFIX}{company_id}",
                Dashboard.is_deleted.is_(False),
            )
            row = (await db.execute(stmt)).scalars().first()
            if row and isinstance(row.layout_config, dict):
                saved = row.layout_config
                role_policies = saved.get("role_policies") or {}
                user_policies = saved.get("user_policies") or {}
                matched = user_policies.get(user_id or "") or role_policies.get(norm_role)
                if isinstance(matched, dict):
                    return {
                        "can_view_dashboard": bool(matched.get("can_view_dashboard", True)),
                        "can_view_summary": bool(matched.get("can_view_summary", True)),
                        "restricted_report_codes": list(matched.get("restricted_report_codes") or []),
                        "role_policies": role_policies,
                    }
                return {
                    "can_view_dashboard": True,
                    "can_view_summary": True,
                    "restricted_report_codes": [],
                    "role_policies": role_policies,
                }
        except Exception:
            pass

        role_rule = default_policy["role_policies"].get(norm_role)
        if role_rule and norm_role not in ("ADMIN", "SYSADMIN", "MANAGER", "STORE_MANAGER"):
            return {
                "can_view_dashboard": bool(role_rule.get("can_view_dashboard", True)),
                "can_view_summary": bool(role_rule.get("can_view_summary", True)),
                "restricted_report_codes": list(role_rule.get("restricted_report_codes") or []),
                "role_policies": default_policy["role_policies"],
            }
        return {
            "can_view_dashboard": True,
            "can_view_summary": True,
            "restricted_report_codes": [],
            "role_policies": default_policy["role_policies"],
        }

    @classmethod
    async def save_access_policy(
        cls,
        db: AsyncSession,
        company_id: str,
        user_id: Optional[str],
        role_policies: Dict[str, Any],
    ) -> Dict[str, Any]:
        code = f"{F9_ACCESS_CODE_PREFIX}{company_id}"
        stmt = select(Dashboard).where(Dashboard.code == code, Dashboard.is_deleted.is_(False))
        row = (await db.execute(stmt)).scalars().first()
        payload = {"role_policies": role_policies}
        if not row:
            row = Dashboard(
                id=f"f9acc_{uuid.uuid4().hex[:12]}",
                company_id=company_id,
                code=code,
                name="F9 Dashboard Access Restrictions",
                category="F9_ACCESS_POLICY",
                owner_user_id=user_id or "usr-system",
                is_system_dashboard=True,
                is_shared=True,
                layout_config=payload,
            )
            db.add(row)
        else:
            row.layout_config = payload
        await db.commit()
        return payload

    @classmethod
    async def list_custom_reports(cls, db: AsyncSession, company_id: str) -> List[Dict[str, Any]]:
        try:
            stmt = select(Dashboard).where(
                Dashboard.company_id == company_id,
                Dashboard.category == "F9_CUSTOM_REPORT",
                Dashboard.is_deleted.is_(False),
            )
            rows = (await db.execute(stmt)).scalars().all()
            out: List[Dict[str, Any]] = []
            for r in rows:
                cfg = r.layout_config or {}
                out.append({
                    "code": r.code,
                    "name": r.name,
                    "group": "Custom Reports",
                    "supports_qty": True,
                    "supports_value": True,
                    "default_chart_type": cfg.get("chart_type", "Column"),
                    "dimension": cfg.get("dimension", "category"),
                    "metric": cfg.get("metric", "sales"),
                    "is_custom": True,
                })
            return out
        except Exception:
            return []

    @classmethod
    async def create_custom_report(
        cls,
        db: AsyncSession,
        company_id: str,
        user_id: Optional[str],
        name: str,
        dimension: str,
        metric: str,
        chart_type: str = "Column",
    ) -> Dict[str, Any]:
        code = f"{F9_CUSTOM_CODE_PREFIX}{uuid.uuid4().hex[:8].upper()}"
        cfg = {
            "dimension": dimension,
            "metric": metric,
            "chart_type": chart_type,
        }
        row = Dashboard(
            id=f"f9rpt_{uuid.uuid4().hex[:12]}",
            company_id=company_id,
            code=code,
            name=name.strip(),
            category="F9_CUSTOM_REPORT",
            owner_user_id=user_id or "usr-system",
            is_system_dashboard=False,
            is_shared=True,
            layout_config=cfg,
        )
        db.add(row)
        await db.commit()
        return {
            "code": code,
            "name": name.strip(),
            "group": "Custom Reports",
            "supports_qty": True,
            "supports_value": True,
            "default_chart_type": chart_type,
            "dimension": dimension,
            "metric": metric,
            "is_custom": True,
        }

    @classmethod
    async def get_catalog_and_configs(
        cls,
        db: AsyncSession,
        company_id: str,
        user_id: Optional[str],
        user_role: Optional[str],
    ) -> Dict[str, Any]:
        policy = await cls.get_access_policy(db, company_id, user_id, user_role)
        restricted = set(policy.get("restricted_report_codes") or [])
        custom_reports = await cls.list_custom_reports(db, company_id)

        all_reports = [r for r in SHOPER_F9_CHART_CATALOG if r["code"] not in restricted]
        all_reports.extend([r for r in custom_reports if r["code"] not in restricted])

        configs: List[Dict[str, Any]] = [
            {
                "id": "default",
                "name": "<Default>",
                "is_system": True,
                "apply_to_all_users": True,
                "is_default_for_user": True,
                "financial_year_mode": "CURRENT",
                "slots": DEFAULT_AREA_SLOTS,
            }
        ]
        user_default_id = "default"
        try:
            stmt = select(Dashboard).where(
                Dashboard.company_id == company_id,
                Dashboard.category == F9_CONFIG_CATEGORY,
                Dashboard.is_deleted.is_(False),
                or_(Dashboard.is_shared.is_(True), Dashboard.owner_user_id == (user_id or "")),
            ).order_by(desc(Dashboard.modified_at))
            rows = (await db.execute(stmt)).scalars().all()
            for r in rows:
                layout = r.layout_config or {}
                default_users = set(layout.get("default_for_users") or [])
                is_user_default = bool(
                    (user_id and user_id in default_users) or layout.get("is_default_global")
                )
                if is_user_default:
                    user_default_id = r.id
                configs.append({
                    "id": r.id,
                    "name": r.name,
                    "is_system": False,
                    "owner_user_id": r.owner_user_id,
                    "apply_to_all_users": bool(r.is_shared),
                    "is_default_for_user": is_user_default,
                    "financial_year_mode": layout.get("financial_year_mode", "CURRENT"),
                    "slots": layout.get("slots") or DEFAULT_AREA_SLOTS,
                })
        except Exception:
            pass

        for cfg in configs:
            if cfg["id"] == "default":
                cfg["is_default_for_user"] = user_default_id == "default"

        return {
            "reports": all_reports,
            "configs": configs,
            "active_default_config_id": user_default_id,
            "policy": policy,
        }

    @classmethod
    async def save_named_config(
        cls,
        db: AsyncSession,
        company_id: str,
        user_id: Optional[str],
        name: str,
        slots: List[Dict[str, Any]],
        financial_year_mode: str = "CURRENT",
        apply_to_all_users: bool = False,
        set_as_default: bool = False,
        config_id: Optional[str] = None,
    ) -> Dict[str, Any]:
        uid = user_id or "usr-system"
        clean_name = name.strip() or "My Dashboard"

        # If set_as_default, clear previous default flags for this user on other configs
        if set_as_default:
            existing_stmt = select(Dashboard).where(
                Dashboard.company_id == company_id,
                Dashboard.category == F9_CONFIG_CATEGORY,
                Dashboard.is_deleted.is_(False),
            )
            for row in (await db.execute(existing_stmt)).scalars().all():
                lc = dict(row.layout_config or {})
                users = [u for u in (lc.get("default_for_users") or []) if u != uid]
                lc["default_for_users"] = users
                if apply_to_all_users:
                    lc["is_default_global"] = False
                row.layout_config = lc

        target_row: Optional[Dashboard] = None
        if config_id and config_id != "default":
            target_row = (
                await db.execute(
                    select(Dashboard).where(
                        Dashboard.id == config_id,
                        Dashboard.company_id == company_id,
                        Dashboard.category == F9_CONFIG_CATEGORY,
                        Dashboard.is_deleted.is_(False),
                    )
                )
            ).scalars().first()
        if not target_row:
            target_row = (
                await db.execute(
                    select(Dashboard).where(
                        Dashboard.company_id == company_id,
                        Dashboard.category == F9_CONFIG_CATEGORY,
                        func.lower(Dashboard.name) == clean_name.lower(),
                        Dashboard.is_deleted.is_(False),
                    )
                )
            ).scalars().first()

        default_users = [uid] if set_as_default else []
        layout_payload = {
            "slots": slots,
            "financial_year_mode": financial_year_mode,
            "default_for_users": default_users,
            "is_default_global": bool(set_as_default and apply_to_all_users),
        }

        if not target_row:
            target_row = Dashboard(
                id=f"f9cfg_{uuid.uuid4().hex[:12]}",
                company_id=company_id,
                code=f"F9_CFG_{uuid.uuid4().hex[:10].upper()}",
                name=clean_name,
                category=F9_CONFIG_CATEGORY,
                owner_user_id=uid,
                is_system_dashboard=False,
                is_shared=bool(apply_to_all_users),
                layout_config=layout_payload,
            )
            db.add(target_row)
        else:
            prev_lc = dict(target_row.layout_config or {})
            prev_defaults = set(prev_lc.get("default_for_users") or [])
            if set_as_default:
                prev_defaults.add(uid)
            else:
                prev_defaults.discard(uid)
            layout_payload["default_for_users"] = sorted(prev_defaults)
            target_row.name = clean_name
            target_row.is_shared = bool(apply_to_all_users)
            target_row.layout_config = layout_payload

        await db.commit()
        return {
            "id": target_row.id,
            "name": target_row.name,
            "is_system": False,
            "owner_user_id": target_row.owner_user_id,
            "apply_to_all_users": bool(target_row.is_shared),
            "is_default_for_user": set_as_default,
            "financial_year_mode": financial_year_mode,
            "slots": slots,
        }

    @classmethod
    async def delete_named_config(cls, db: AsyncSession, company_id: str, config_id: str) -> bool:
        if not config_id or config_id == "default":
            return False
        stmt = select(Dashboard).where(
            Dashboard.id == config_id,
            Dashboard.company_id == company_id,
            Dashboard.category == F9_CONFIG_CATEGORY,
            Dashboard.is_deleted.is_(False),
        )
        row = (await db.execute(stmt)).scalars().first()
        if not row:
            return False
        row.is_deleted = True
        row.deleted_at = datetime.now(timezone.utc)
        await db.commit()
        return True

    @classmethod
    async def _query_single_chart(
        cls,
        db: AsyncSession,
        company_id: str,
        branch_id: Optional[str],
        slot: Dict[str, Any],
        ref_date: date,
        fy_mode: str,
        custom_map: Dict[str, Dict[str, Any]],
    ) -> Optional[Dict[str, Any]]:
        code = str(slot.get("report_code") or "CHART0")
        if code == "CHART0":
            return None

        value_type = str(slot.get("value_type") or "QTY").upper()
        use_qty = value_type == "QTY"
        inv_filters = cls._invoice_base_filters(company_id, branch_id)
        curr_fy_start, curr_fy_end, curr_fy_label = get_financial_year_bounds(ref_date, fy_mode)
        prev_fy_start, prev_fy_end, prev_fy_label = get_financial_year_bounds(ref_date, "PREVIOUS")

        meta = CATALOG_BY_CODE.get(code) or custom_map.get(code) or {"name": code}
        title = meta.get("name", code)
        x_label = "Category"
        y_label = "Qty" if use_qty else "Value (₹)"
        points: List[Dict[str, Any]] = []
        has_comparison = False

        # Helper to aggregate daily trend
        async def daily_series(d_from: date, d_to: date) -> List[Dict[str, Any]]:
            stmt = (
                select(
                    SalesInvoice.date,
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0).label("qty"),
                    func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0).label("val"),
                )
                .select_from(SalesInvoice)
                .outerjoin(SalesInvoiceItem, and_(SalesInvoiceItem.invoice_id == SalesInvoice.id, SalesInvoiceItem.is_deleted.is_(False)))
                .where(*inv_filters, SalesInvoice.date >= d_from, SalesInvoice.date <= d_to)
                .group_by(SalesInvoice.date)
                .order_by(SalesInvoice.date)
            )
            rows = (await db.execute(stmt)).all()
            by_date = {r[0]: (float(r[1] or 0), float(r[2] or 0)) for r in rows if r[0]}
            out = []
            cursor = d_from
            while cursor <= d_to:
                q_val, m_val = by_date.get(cursor, (0.0, 0.0))
                out.append({
                    "label": cursor.strftime("%d/%m/%y"),
                    "qty": round(q_val, 2),
                    "amount": round(m_val, 2),
                    "value": round(q_val if use_qty else m_val, 2),
                })
                cursor += timedelta(days=1)
            return out

        async def monthly_series(d_from: date, d_to: date) -> Dict[Tuple[int, int], Tuple[float, float, float]]:
            cost_expr = func.coalesce(ItemVariant.cost_price, Item.cost_price, Product.cost_price, 0.0)
            stmt = (
                select(
                    func.extract("year", SalesInvoice.date).label("yr"),
                    func.extract("month", SalesInvoice.date).label("mo"),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0).label("qty"),
                    func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0).label("val"),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity * cost_expr), 0.0).label("cogs"),
                )
                .select_from(SalesInvoice)
                .outerjoin(SalesInvoiceItem, and_(SalesInvoiceItem.invoice_id == SalesInvoice.id, SalesInvoiceItem.is_deleted.is_(False)))
                .outerjoin(ItemVariant, SalesInvoiceItem.variant_id == ItemVariant.id)
                .outerjoin(Item, SalesInvoiceItem.item_id == Item.id)
                .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
                .where(*inv_filters, SalesInvoice.date >= d_from, SalesInvoice.date <= d_to)
                .group_by("yr", "mo")
            )
            rows = (await db.execute(stmt)).all()
            return {
                (int(r[0]), int(r[1])): (float(r[2] or 0), float(r[3] or 0), float(r[4] or 0))
                for r in rows
                if r[0] is not None and r[1] is not None
            }

        if code == "CHART1":
            x_label = "Date (X-axis)"
            points = await daily_series(ref_date - timedelta(days=6), ref_date)
        elif code == "CHART2":
            x_label = "Date (X-axis)"
            points = await daily_series(ref_date - timedelta(days=14), ref_date)
        elif code == "CHART3":
            x_label = "Date (X-axis)"
            m_start, m_end = _month_bounds(ref_date, previous=True)
            points = await daily_series(m_start, m_end)
        elif code == "CHART4":
            x_label = "Date (X-axis)"
            m_start, m_end = _month_bounds(ref_date, previous=False)
            points = await daily_series(m_start, min(m_end, ref_date))
        elif code in ("CHART5", "CHART6"):
            x_label = "Month (X-axis)"
            fy_s, fy_e, _ = get_financial_year_bounds(ref_date, "PREVIOUS" if code == "CHART6" else fy_mode)
            by_ym = await monthly_series(fy_s, fy_e)
            for yr, mo, lbl in _fy_months(fy_s):
                q_val, m_val, _ = by_ym.get((yr, mo), (0.0, 0.0, 0.0))
                points.append({
                    "label": lbl,
                    "qty": round(q_val, 2),
                    "amount": round(m_val, 2),
                    "value": round(q_val if use_qty else m_val, 2),
                })
        elif code in ("CHART7", "CHART8"):
            x_label = "Month (X-axis)"
            q_s, q_e = _quarter_bounds(ref_date, previous=(code == "CHART8"))
            by_ym = await monthly_series(q_s, q_e)
            for m_offset in range(3):
                mo_date = date(q_s.year, q_s.month + m_offset, 1)
                q_val, m_val, _ = by_ym.get((mo_date.year, mo_date.month), (0.0, 0.0, 0.0))
                points.append({
                    "label": mo_date.strftime("%b"),
                    "qty": round(q_val, 2),
                    "amount": round(m_val, 2),
                    "value": round(q_val if use_qty else m_val, 2),
                })
        elif code == "CHART9":
            x_label = "Quarter (X-axis)"
            has_comparison = True
            cur_map = await monthly_series(curr_fy_start, curr_fy_end)
            prev_map = await monthly_series(prev_fy_start, prev_fy_end)
            cur_months = _fy_months(curr_fy_start)
            prev_months = _fy_months(prev_fy_start)
            for qi in range(4):
                c_slice = cur_months[qi * 3 : (qi + 1) * 3]
                p_slice = prev_months[qi * 3 : (qi + 1) * 3]
                c_q = sum(cur_map.get((y, m), (0.0, 0.0, 0.0))[0] for y, m, _ in c_slice)
                c_v = sum(cur_map.get((y, m), (0.0, 0.0, 0.0))[1] for y, m, _ in c_slice)
                p_q = sum(prev_map.get((y, m), (0.0, 0.0, 0.0))[0] for y, m, _ in p_slice)
                p_v = sum(prev_map.get((y, m), (0.0, 0.0, 0.0))[1] for y, m, _ in p_slice)
                points.append({
                    "label": f"Q{qi + 1}",
                    "qty": round(c_q, 2),
                    "amount": round(c_v, 2),
                    "value": round(c_q if use_qty else c_v, 2),
                    "secondary_value": round(p_q if use_qty else p_v, 2),
                })
        elif code == "CHART10":
            x_label = "Hour (IST)"
            has_comparison = True
            yesterday = ref_date - timedelta(days=1)
            stmt = (
                select(
                    SalesInvoice.date,
                    func.extract("hour", SalesInvoice.created_at).label("hr"),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0).label("qty"),
                    func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0).label("val"),
                )
                .select_from(SalesInvoice)
                .outerjoin(SalesInvoiceItem, and_(SalesInvoiceItem.invoice_id == SalesInvoice.id, SalesInvoiceItem.is_deleted.is_(False)))
                .where(*inv_filters, SalesInvoice.date.in_([yesterday, ref_date]))
                .group_by(SalesInvoice.date, "hr")
            )
            rows = (await db.execute(stmt)).all()
            hourly: Dict[Tuple[date, int], Tuple[float, float]] = {}
            for d_val, hr, q_v, m_v in rows:
                if d_val and hr is not None:
                    hourly[(d_val, int(hr))] = (float(q_v or 0), float(m_v or 0))
            for h in range(9, 23):
                tq, tv = hourly.get((ref_date, h), (0.0, 0.0))
                yq, yv = hourly.get((yesterday, h), (0.0, 0.0))
                points.append({
                    "label": f"{h:02d}:00",
                    "qty": round(tq, 2),
                    "amount": round(tv, 2),
                    "value": round(tq if use_qty else tv, 2),
                    "secondary_value": round(yq if use_qty else yv, 2),
                })
        elif code in ("CHART11", "CHART12", "CHART13", "CHART14", "CHART15", "CHART16"):
            is_least = code in ("CHART14", "CHART15", "CHART16")
            if code in ("CHART11", "CHART14"):
                x_label = "Category (Class 1)"
                dim_col = func.coalesce(Item.category, Product.category, "Uncategorized")
            elif code in ("CHART12", "CHART15"):
                x_label = "Brand (Class 2)"
                dim_col = func.coalesce(Item.brand, Product.brand, "Generic")
            else:
                x_label = "Style (SubClass 1)"
                dim_col = func.coalesce(Item.style_code, Product.style_code, SalesInvoiceItem.code, "Standard")

            metric_col = func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0) if use_qty else func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0)
            stmt = (
                select(
                    dim_col.label("dim"),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0).label("qty"),
                    func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0).label("val"),
                )
                .select_from(SalesInvoiceItem)
                .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
                .outerjoin(Item, SalesInvoiceItem.item_id == Item.id)
                .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
                .where(*inv_filters, SalesInvoiceItem.is_deleted.is_(False), SalesInvoice.date >= curr_fy_start, SalesInvoice.date <= curr_fy_end)
                .group_by(dim_col)
                .order_by(metric_col.asc() if is_least else metric_col.desc())
                .limit(10)
            )
            rows = (await db.execute(stmt)).all()
            for dim, q_v, m_v in rows:
                qf, mf = float(q_v or 0), float(m_v or 0)
                points.append({
                    "label": str(dim)[:18],
                    "qty": round(qf, 2),
                    "amount": round(mf, 2),
                    "value": round(qf if use_qty else mf, 2),
                })
        elif code == "CHART17":
            x_label = "Salesperson"
            sp_col = func.coalesce(SalesInvoiceItem.salesperson_name, SalesInvoice.salesperson_name, "Unassigned")
            stmt = (
                select(
                    sp_col.label("sp"),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0),
                    func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0),
                )
                .select_from(SalesInvoiceItem)
                .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
                .where(*inv_filters, SalesInvoiceItem.is_deleted.is_(False), SalesInvoice.date >= curr_fy_start, SalesInvoice.date <= curr_fy_end)
                .group_by(sp_col)
                .order_by(desc(func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0)))
                .limit(12)
            )
            for sp, q_v, m_v in (await db.execute(stmt)).all():
                qf, mf = float(q_v or 0), float(m_v or 0)
                points.append({
                    "label": str(sp)[:18],
                    "qty": round(qf, 2),
                    "amount": round(mf, 2),
                    "value": round(qf if use_qty else mf, 2),
                })
        elif code == "CHART18":
            x_label = "Payment Mode"
            pm_col = func.coalesce(SalesInvoice.payment_mode, "CASH")
            stmt = (
                select(
                    pm_col.label("pm"),
                    func.count(SalesInvoice.id),
                    func.coalesce(func.sum(SalesInvoice.net_amount), 0.0),
                )
                .where(*inv_filters, SalesInvoice.date >= curr_fy_start, SalesInvoice.date <= curr_fy_end)
                .group_by(pm_col)
                .order_by(desc(func.coalesce(func.sum(SalesInvoice.net_amount), 0.0)))
            )
            for pm, cnt, m_v in (await db.execute(stmt)).all():
                qf, mf = float(cnt or 0), float(m_v or 0)
                points.append({
                    "label": str(pm).upper()[:18],
                    "qty": round(qf, 2),
                    "amount": round(mf, 2),
                    "value": round(qf if use_qty else mf, 2),
                })
        elif code == "CHART19":
            x_label = "Channel"
            ch_col = func.coalesce(SalesInvoice.sales_channel, "POS_RETAIL")
            stmt = (
                select(
                    ch_col.label("ch"),
                    func.count(SalesInvoice.id),
                    func.coalesce(func.sum(SalesInvoice.net_amount), 0.0),
                )
                .where(*inv_filters, SalesInvoice.date >= curr_fy_start, SalesInvoice.date <= curr_fy_end)
                .group_by(ch_col)
                .order_by(desc(func.coalesce(func.sum(SalesInvoice.net_amount), 0.0)))
            )
            for ch, cnt, m_v in (await db.execute(stmt)).all():
                qf, mf = float(cnt or 0), float(m_v or 0)
                points.append({
                    "label": str(ch)[:18],
                    "qty": round(qf, 2),
                    "amount": round(mf, 2),
                    "value": round(qf if use_qty else mf, 2),
                })
        elif code == "CHART20":
            x_label = "Month (Fin. Year)"
            y_label = "Gross Profit (₹)"
            by_ym = await monthly_series(curr_fy_start, curr_fy_end)
            for yr, mo, lbl in _fy_months(curr_fy_start):
                q_val, m_val, cogs = by_ym.get((yr, mo), (0.0, 0.0, 0.0))
                gp = max(0.0, m_val - cogs) if m_val > 0 else 0.0
                points.append({
                    "label": lbl,
                    "qty": round(q_val, 2),
                    "amount": round(gp, 2),
                    "value": round(gp, 2),
                    "secondary_value": round(m_val, 2),
                })
            has_comparison = True
        elif code == "CHART21":
            x_label = "Financial Year"
            y_label = "Gross Profit (₹)"
            cost_expr = func.coalesce(ItemVariant.cost_price, Item.cost_price, Product.cost_price, 0.0)
            fy_expr = case(
                (func.extract("month", SalesInvoice.date) >= 4, func.extract("year", SalesInvoice.date)),
                else_=func.extract("year", SalesInvoice.date) - 1,
            )
            stmt = (
                select(
                    fy_expr.label("fy"),
                    func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity * cost_expr), 0.0),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0),
                )
                .select_from(SalesInvoice)
                .outerjoin(SalesInvoiceItem, and_(SalesInvoiceItem.invoice_id == SalesInvoice.id, SalesInvoiceItem.is_deleted.is_(False)))
                .outerjoin(ItemVariant, SalesInvoiceItem.variant_id == ItemVariant.id)
                .outerjoin(Item, SalesInvoiceItem.item_id == Item.id)
                .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
                .where(*inv_filters)
                .group_by(fy_expr)
                .order_by(fy_expr)
            )
            for fy, rev, cogs, q_v in (await db.execute(stmt)).all():
                if fy is None:
                    continue
                fy_i = int(fy)
                gp = max(0.0, float(rev or 0) - float(cogs or 0))
                points.append({
                    "label": f"{fy_i}-{str(fy_i + 1)[2:]}",
                    "qty": round(float(q_v or 0), 2),
                    "amount": round(gp, 2),
                    "value": round(gp, 2),
                })
        elif code == "CHART22":
            x_label = "Top 20 Items"
            y_label = "Discount (₹)" if not use_qty else "Qty"
            disc_expr = func.greatest(
                0.0,
                (SalesInvoiceItem.price * SalesInvoiceItem.quantity) - SalesInvoiceItem.total_amount,
            )
            stmt = (
                select(
                    SalesInvoiceItem.name,
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0).label("qty"),
                    func.coalesce(func.sum(disc_expr), 0.0).label("disc"),
                )
                .select_from(SalesInvoiceItem)
                .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
                .where(*inv_filters, SalesInvoiceItem.is_deleted.is_(False), SalesInvoice.date >= curr_fy_start, SalesInvoice.date <= curr_fy_end)
                .group_by(SalesInvoiceItem.name)
                .order_by(desc("disc"))
                .limit(20)
            )
            for nm, q_v, d_v in (await db.execute(stmt)).all():
                qf, df = float(q_v or 0), float(d_v or 0)
                points.append({
                    "label": str(nm)[:18],
                    "qty": round(qf, 2),
                    "amount": round(df, 2),
                    "value": round(qf if use_qty else df, 2),
                })
        elif code == "CHART23":
            x_label = "Financial Year"
            fy_expr = case(
                (func.extract("month", SalesInvoice.date) >= 4, func.extract("year", SalesInvoice.date)),
                else_=func.extract("year", SalesInvoice.date) - 1,
            )
            stmt = (
                select(
                    fy_expr.label("fy"),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0),
                    func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0),
                )
                .select_from(SalesInvoice)
                .outerjoin(SalesInvoiceItem, and_(SalesInvoiceItem.invoice_id == SalesInvoice.id, SalesInvoiceItem.is_deleted.is_(False)))
                .where(*inv_filters)
                .group_by(fy_expr)
                .order_by(fy_expr)
            )
            for fy, q_v, m_v in (await db.execute(stmt)).all():
                if fy is None:
                    continue
                fy_i = int(fy)
                qf, mf = float(q_v or 0), float(m_v or 0)
                points.append({
                    "label": f"{fy_i}-{str(fy_i + 1)[2:]}",
                    "qty": round(qf, 2),
                    "amount": round(mf, 2),
                    "value": round(qf if use_qty else mf, 2),
                })
        elif code == "CHART24":
            x_label = f"Month ({curr_fy_label} vs {prev_fy_label})"
            has_comparison = True
            cur_map = await monthly_series(curr_fy_start, curr_fy_end)
            prev_map = await monthly_series(prev_fy_start, prev_fy_end)
            cur_m = _fy_months(curr_fy_start)
            prev_m = _fy_months(prev_fy_start)
            for idx in range(12):
                cy, cm, lbl = cur_m[idx]
                py, pm, _ = prev_m[idx]
                cq, cv, _ = cur_map.get((cy, cm), (0.0, 0.0, 0.0))
                pq, pv, _ = prev_map.get((py, pm), (0.0, 0.0, 0.0))
                points.append({
                    "label": lbl,
                    "qty": round(cq, 2),
                    "amount": round(cv, 2),
                    "value": round(cq if use_qty else cv, 2),
                    "secondary_value": round(pq if use_qty else pv, 2),
                })
        elif code in custom_map:
            custom = custom_map[code]
            dim_name = custom.get("dimension", "category")
            metric_name = custom.get("metric", "sales")
            if dim_name == "brand":
                dim_col = func.coalesce(Item.brand, Product.brand, "Generic")
            elif dim_name == "style":
                dim_col = func.coalesce(Item.style_code, Product.style_code, "Standard")
            elif dim_name == "salesperson":
                dim_col = func.coalesce(SalesInvoiceItem.salesperson_name, SalesInvoice.salesperson_name, "Unassigned")
            elif dim_name == "payment_mode":
                dim_col = func.coalesce(SalesInvoice.payment_mode, "CASH")
            else:
                dim_col = func.coalesce(Item.category, Product.category, "Uncategorized")
            x_label = dim_name.replace("_", " ").title()
            stmt = (
                select(
                    dim_col.label("dim"),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0),
                    func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0),
                )
                .select_from(SalesInvoiceItem)
                .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
                .outerjoin(Item, SalesInvoiceItem.item_id == Item.id)
                .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
                .where(*inv_filters, SalesInvoiceItem.is_deleted.is_(False), SalesInvoice.date >= curr_fy_start, SalesInvoice.date <= curr_fy_end)
                .group_by(dim_col)
                .order_by(desc(func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0.0)))
                .limit(10)
            )
            for dim, q_v, m_v in (await db.execute(stmt)).all():
                qf, mf = float(q_v or 0), float(m_v or 0)
                use_line_qty = use_qty or metric_name == "qty"
                points.append({
                    "label": str(dim)[:18],
                    "qty": round(qf, 2),
                    "amount": round(mf, 2),
                    "value": round(qf if use_line_qty else mf, 2),
                })

        return {
            "area": slot.get("area", "A"),
            "report_code": code,
            "title": title,
            "chart_type": slot.get("chart_type") or meta.get("default_chart_type", "Column"),
            "value_type": value_type,
            "display_type": str(slot.get("display_type") or "2D").upper(),
            "show_values": bool(slot.get("show_values", True)),
            "x_label": x_label,
            "y_label": y_label,
            "has_comparison": has_comparison,
            "points": points,
            "total_qty": round(sum(p["qty"] for p in points), 2),
            "total_value": round(sum(p["amount"] for p in points), 2),
        }

    @classmethod
    async def query_dashboard(
        cls,
        db: AsyncSession,
        company_id: str,
        branch_id: Optional[str],
        user_id: Optional[str],
        user_role: Optional[str],
        slots: Optional[List[Dict[str, Any]]] = None,
        financial_year_mode: str = "CURRENT",
    ) -> Dict[str, Any]:
        policy = await cls.get_access_policy(db, company_id, user_id, user_role)
        if not policy.get("can_view_dashboard", True):
            return {
                "allowed": False,
                "financial_year_mode": financial_year_mode,
                "financial_year_label": "",
                "charts": [],
                "policy": policy,
            }

        ref_date = _business_today()
        _, _, fy_label = get_financial_year_bounds(ref_date, financial_year_mode)
        custom_reports = await cls.list_custom_reports(db, company_id)
        custom_map = {r["code"]: r for r in custom_reports}
        restricted = set(policy.get("restricted_report_codes") or [])
        active_slots = (slots or DEFAULT_AREA_SLOTS)[:6]

        charts = []
        for slot in active_slots:
            if str(slot.get("report_code")) in restricted:
                continue
            rendered = await cls._query_single_chart(
                db=db,
                company_id=company_id,
                branch_id=branch_id,
                slot=slot,
                ref_date=ref_date,
                fy_mode=financial_year_mode,
                custom_map=custom_map,
            )
            if rendered is not None:
                charts.append(rendered)

        return {
            "allowed": True,
            "financial_year_mode": financial_year_mode,
            "financial_year_label": fy_label,
            "charts": charts,
            "policy": policy,
        }

    @classmethod
    async def get_summary_info(
        cls,
        db: AsyncSession,
        company_id: str,
        branch_id: Optional[str],
        user_id: Optional[str],
        user_role: Optional[str],
        financial_year_mode: str = "CURRENT",
    ) -> Dict[str, Any]:
        policy = await cls.get_access_policy(db, company_id, user_id, user_role)
        if not policy.get("can_view_summary", True):
            return {"allowed": False, "financial_year_label": "", "sections": []}

        ref_date = _business_today()
        fy_start, fy_end, fy_label = get_financial_year_bounds(ref_date, financial_year_mode)
        inv_filters = cls._invoice_base_filters(company_id, branch_id)
        cost_expr = func.coalesce(ItemVariant.cost_price, Item.cost_price, Product.cost_price, 0.0)

        head_row = (
            await db.execute(
                select(
                    func.count(SalesInvoice.id),
                    func.coalesce(func.sum(SalesInvoice.net_amount), 0.0),
                    func.coalesce(func.sum(SalesInvoice.discount_amount), 0.0),
                    func.coalesce(func.sum(SalesInvoice.tax_total), 0.0),
                ).where(*inv_filters, SalesInvoice.date >= fy_start, SalesInvoice.date <= fy_end)
            )
        ).one()
        line_row = (
            await db.execute(
                select(
                    func.coalesce(func.sum(SalesInvoiceItem.quantity), 0.0),
                    func.coalesce(func.sum(SalesInvoiceItem.quantity * cost_expr), 0.0),
                )
                .select_from(SalesInvoiceItem)
                .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
                .outerjoin(ItemVariant, SalesInvoiceItem.variant_id == ItemVariant.id)
                .outerjoin(Item, SalesInvoiceItem.item_id == Item.id)
                .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
                .where(*inv_filters, SalesInvoiceItem.is_deleted.is_(False), SalesInvoice.date >= fy_start, SalesInvoice.date <= fy_end)
            )
        ).one()

        pm_rows = (
            await db.execute(
                select(
                    func.coalesce(SalesInvoice.payment_mode, "CASH"),
                    func.count(SalesInvoice.id),
                    func.coalesce(func.sum(SalesInvoice.net_amount), 0.0),
                )
                .where(*inv_filters, SalesInvoice.date >= fy_start, SalesInvoice.date <= fy_end)
                .group_by(func.coalesce(SalesInvoice.payment_mode, "CASH"))
            )
        ).all()

        net_sales = float(head_row[1] or 0)
        cogs = float(line_row[1] or 0)
        gross_profit = max(0.0, net_sales - cogs)
        gp_pct = (gross_profit / net_sales * 100.0) if net_sales > 0 else 0.0

        return {
            "allowed": True,
            "financial_year_label": fy_label,
            "kpis": {
                "bill_count": int(head_row[0] or 0),
                "total_qty": round(float(line_row[0] or 0), 2),
                "net_sales": round(net_sales, 2),
                "discount_total": round(float(head_row[2] or 0), 2),
                "tax_total": round(float(head_row[3] or 0), 2),
                "gross_profit": round(gross_profit, 2),
                "gross_margin_pct": round(gp_pct, 2),
            },
            "payment_modes": [
                {"mode": str(m).upper(), "bills": int(c or 0), "amount": round(float(a or 0), 2)}
                for m, c, a in pm_rows
            ],
        }
