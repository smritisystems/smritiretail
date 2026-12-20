"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.23.0
Created      : 2026-07-11
Modified     : 2026-12-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
@SmritiCapability(entity="report", capability="report.prepared_service", role="ADAPTER", canonicalOwner="backend/app/services/reports.py")
"""

from decimal import Decimal, ROUND_HALF_UP
from datetime import date, datetime, timezone, timedelta
from typing import List, Dict, Any, Optional, Union
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import func, or_, case, literal, distinct, cast, Date
from fastapi import HTTPException
from .report_field_registry import ReportFieldRegistry, FieldSemanticType, AggregationFunction

from ..models.inventory import Product, ProductBatchStock, StockMovement
from .stock_ledger_query import get_authoritative_stock_by_product, get_signed_movement_quantity_expr
from ..models.item_master import Item, ItemInventoryPolicy, ItemVariant
from ..models.sales import (
    SalesInvoice, SalesInvoiceItem, SalesReturn, SalesReturnItem,
    SalesOrder, SalesOrderItem, SalesOrderInvoiceAllocation
)
from ..models.purchase import Supplier, PurchaseOrder, PurchaseOrderItem, PurchaseReceipt, PurchaseReceiptItem, PurchaseBill
from ..models.supplier_payment import SupplierPayment
from ..models.report_schedule import ReportSchedule
from ..models.crm import Customer, CustomerGSTRegistration, CustomerDeliveryLocation, CustomerBillingLocation
from ..models.tenant import Company
from ..models.loyalty import LoyaltyMember, LoyaltyPointsLedger
from ..models.promotions import PromotionCampaign, PromotionRedemption
from ..models.commission import CommissionParticipant, CommissionLedger
from ..models.fulfillment import PackingSlip, Dispatch
from ..models.profitability import InvoiceProfitabilityLedger, ProductCostValuation
from ..api.deps import TenantContext
from ..schemas.reports import (
    StockValuationLine, StockValuationReport,
    DailySalesSummary,
    SupplierLedgerEntry, SupplierLedger,
    PurchaseSummaryLine,
    SalesOrderSummaryLine, SalesOrderSummaryReport,
    PendingOrderLine, PendingOrdersReport,
    BilledVsPendingOrderLine, BilledVsPendingOrdersReport,
    CustomerWiseOrderLine, CustomerWiseOrdersReport,
    ProductWiseOrderedQuantityLine, ProductWiseOrderedQuantityReport,
    OrderFulfillmentStatusGroup, OrderFulfillmentStatusReport,
    InvoiceAllocationReportLine, InvoiceAllocationReportModel,
    SalesOrderDetailLine, SalesOrderDetailReport,
    UniversalReportEnvelope, ReportColumnSchema, ReportSummaryCardSchema, ReportChartConfigSchema,
)
from ..db.seed_reports_registry import CANONICAL_REPORT_REGISTRY
from ..core.invoice_reconciliation import classify_invoice_reconciliation
from .reports_builder_domains import (
    query_builder_items, query_builder_inventory, query_builder_suppliers, query_builder_customers
)


class ReportsBuilderQueryMixin:
    @staticmethod
    def _parse_sku_tokens(sku_str: Optional[str]):
        """
        Deterministic parser for fashion & footwear SKUs formatted as <STYLE>-<COLOR>-<SIZE>.
        Extracts (style_code, color, size).
        """
        if not sku_str or sku_str in ("-", "Consolidated SKUs", "Multiple SKUs"):
            return None, None, None
        parts = [p.strip() for p in str(sku_str).split("-") if p.strip()]
        if len(parts) >= 3:
            size = parts[-1]
            color = parts[-2]
            style = "-".join(parts[:-2])
            return style, color, size
        elif len(parts) == 2:
            return parts[0], None, parts[1]
        return sku_str, None, None

    async def query_report_builder(
        self,
        category: str = "Purchase",
        consolidation_mode: str = "auto",
        selected_columns: Optional[Union[List[str], str]] = None,
        group_by_columns: Optional[Union[List[str], str]] = None,
        start_date: Optional[date] = None,
        end_date: Optional[date] = None,
        branch_id: Optional[str] = None,
        search: Optional[str] = None,
        sort_field: Optional[str] = "supplier",
        sort_direction: Optional[str] = "asc",
        limit: int = 100,
        offset: int = 0,
    ) -> Dict[str, Any]:
        """
        Execute live parameterized query for SMRITI Report Builder across domains
        with intelligent auto-consolidation and dynamic metadata-driven grouping.
        """
        category_normalized = (category or "Purchase").capitalize()
        company_id = getattr(self.tenant, "company_id", None) or (str(self.tenant) if self.tenant else None)
        mode = (consolidation_mode or "auto").lower().strip()

        # Parse column selections
        if isinstance(selected_columns, str):
            selected_cols = [c.strip() for c in selected_columns.split(",") if c.strip()]
        elif isinstance(selected_columns, (list, tuple)):
            selected_cols = [str(c).strip() for c in selected_columns if str(c).strip()]
        else:
            selected_cols = []

        if isinstance(group_by_columns, str):
            custom_group_cols = [c.strip() for c in group_by_columns.split(",") if c.strip()]
        elif isinstance(group_by_columns, (list, tuple)):
            custom_group_cols = [str(c).strip() for c in group_by_columns if str(c).strip()]
        else:
            custom_group_cols = []

        if category_normalized == "Purchase":
            return await query_builder_purchase(self, 
                category_normalized, company_id, mode, selected_cols, custom_group_cols,
                start_date, end_date, branch_id, search, sort_field, sort_direction, limit, offset,
            )
        if category_normalized == "Sales":
            return await query_builder_sales(self, 
                category_normalized, company_id, mode, selected_cols, custom_group_cols,
                start_date, end_date, branch_id, search, sort_field, sort_direction, limit, offset,
            )
        if category_normalized == "Items":
            return await query_builder_items(self, category_normalized, company_id, mode, search, limit, offset)
        if category_normalized == "Inventory":
            return await query_builder_inventory(self, 
                category_normalized, company_id, mode, selected_cols, custom_group_cols,
                end_date, branch_id, search, sort_field, sort_direction, limit, offset,
            )
        if category_normalized == "Suppliers":
            return await query_builder_suppliers(self, category_normalized, company_id, mode, search, limit, offset)
        if category_normalized == "Customers":
            return await query_builder_customers(self, category_normalized, company_id, mode, search, limit, offset)

        return {
            "category": category_normalized,
            "total_count": 0,
            "rows": [],
            "totals": {},
            "consolidation_mode": mode,
            "group_by_dimensions": [],
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }


async def query_builder_purchase(
    self, category_normalized: str, company_id: Optional[str], mode: str,
    selected_cols: List[str], custom_group_cols: List[str],
    start_date: Optional[date], end_date: Optional[date],
    branch_id: Optional[str], search: Optional[str],
    sort_field: Optional[str], sort_direction: Optional[str],
    limit: int, offset: int,
) -> Dict[str, Any]:
    # Subquery to retrieve first non-cancelled bill number without 1:N Cartesian multiplication
    bill_subquery = (
        select(PurchaseBill.bill_no)
        .where(
            PurchaseBill.order_id == PurchaseOrder.id,
            PurchaseBill.is_deleted == False
        )
        .limit(1)
        .scalar_subquery()
    )

    # Base expressions map
    dim_expr_map = {
        "supplier": Supplier.name,
        "supplier_code": Supplier.code,
        "supplier_city": Supplier.city,
        "city": Supplier.city,
        "po_no": PurchaseOrder.order_no,
        "po_date": func.to_char(PurchaseOrder.created_at, "YYYY-MM-DD"),
        "invoice_no": bill_subquery,
        "article_sku": PurchaseOrderItem.code,
        "item_code": func.coalesce(Item.item_code, Product.code, PurchaseOrderItem.code, "-"),
        "style_code": func.coalesce(Item.style_code, Product.style_code, "-"),
        "article_no": func.coalesce(Item.item_code, Product.code, PurchaseOrderItem.code, "-"),
        "item_name": func.coalesce(Item.item_name, Product.name, PurchaseOrderItem.name, "-"),
        "item_category": func.coalesce(Item.category, Product.category, "Footwear"),
        "color": func.coalesce(ItemVariant.color, Product.color, "-"),
        "size": func.coalesce(ItemVariant.size, Product.size, "-"),
    }

    # Filter conditions
    base_filters = [
        PurchaseOrder.is_deleted == False,
        PurchaseOrderItem.is_deleted == False,
    ]
    if company_id:
        base_filters.append(PurchaseOrder.company_id == company_id)
    if branch_id and branch_id.upper() not in ["ALL", ""]:
        base_filters.append(PurchaseOrder.branch_id == branch_id)
    if start_date:
        base_filters.append(func.date(PurchaseOrder.created_at) >= start_date)
    if end_date:
        base_filters.append(func.date(PurchaseOrder.created_at) <= end_date)
    if search and search.strip():
        patt = f"%{search.strip()}%"
        base_filters.append(
            or_(
                Supplier.name.ilike(patt),
                Supplier.code.ilike(patt),
                PurchaseOrder.order_no.ilike(patt),
                PurchaseOrderItem.code.ilike(patt),
                Product.color.ilike(patt),
                bill_subquery.ilike(patt),
            )
        )

    # Determine active grouping dimensions
    if mode == "detailed":
        active_dims: List[str] = []
    elif mode == "groupby" and custom_group_cols:
        active_dims = [c for c in custom_group_cols if c in dim_expr_map]
    else:
        # Auto consolidation: active dimensions are the selected dimensions
        if selected_cols:
            active_dims = [c for c in selected_cols if ReportFieldRegistry.is_dimension("Purchase", c) and c in dim_expr_map]
        else:
            active_dims = ["supplier", "po_date", "article_sku", "color", "size"]

    # Grand totals (Always clean sums on distinct item lines without join inflation)
    totals_stmt = (
        select(
            func.coalesce(func.sum(PurchaseOrderItem.quantity), 0).label("tot_qty"),
            func.coalesce(func.sum(PurchaseOrderItem.line_total), 0).label("tot_amt"),
        )
        .select_from(PurchaseOrderItem)
        .join(PurchaseOrder, PurchaseOrderItem.order_id == PurchaseOrder.id)
        .join(Supplier, PurchaseOrder.supplier_id == Supplier.id)
        .outerjoin(Product, PurchaseOrderItem.product_id == Product.id)
        .where(*base_filters)
    )
    tot_row = (await self.db.execute(totals_stmt)).one_or_none()
    total_qty = float(tot_row[0]) if tot_row else 0.0
    total_amt = float(tot_row[1]) if tot_row else 0.0

    # Build Main Statement
    if mode == "detailed":
        stmt = (
            select(
                PurchaseOrderItem.id.label("raw_id"),
                Supplier.name.label("supplier"),
                Supplier.code.label("supplier_code"),
                Supplier.city.label("supplier_city"),
                Supplier.city.label("city"),
                PurchaseOrder.order_no.label("po_no"),
                func.to_char(PurchaseOrder.created_at, "YYYY-MM-DD").label("po_date"),
                bill_subquery.label("invoice_no"),
                PurchaseOrderItem.code.label("article_sku"),
                func.coalesce(Item.item_code, Product.code, PurchaseOrderItem.code, "-").label("item_code"),
                func.coalesce(Item.style_code, Product.style_code, "-").label("style_code"),
                func.coalesce(Item.item_code, Product.code, PurchaseOrderItem.code, "-").label("article_no"),
                func.coalesce(Item.item_name, Product.name, PurchaseOrderItem.name, "-").label("item_name"),
                func.coalesce(Item.category, Product.category, "Footwear").label("item_category"),
                func.coalesce(ItemVariant.color, Product.color, "-").label("color"),
                func.coalesce(ItemVariant.size, Product.size, "-").label("size"),
                PurchaseOrderItem.quantity.label("quantity"),
                PurchaseOrderItem.line_total.label("net_amount"),
                literal(1).label("_record_count"),
                literal(False).label("_is_consolidated"),
            )
            .select_from(PurchaseOrderItem)
            .join(PurchaseOrder, PurchaseOrderItem.order_id == PurchaseOrder.id)
            .join(Supplier, PurchaseOrder.supplier_id == Supplier.id)
            .outerjoin(Product, PurchaseOrderItem.product_id == Product.id)
            .outerjoin(ItemVariant, PurchaseOrderItem.code == ItemVariant.sku)
            .outerjoin(Item, Item.id == func.coalesce(Product.item_id, None))
            .where(*base_filters)
        )

        # Sorting
        sort_col = Supplier.name
        if sort_field == "po_no":
            sort_col = PurchaseOrder.order_no
        elif sort_field == "po_date":
            sort_col = PurchaseOrder.created_at
        elif sort_field == "quantity":
            sort_col = PurchaseOrderItem.quantity
        elif sort_field == "net_amount":
            sort_col = PurchaseOrderItem.line_total
        elif sort_field == "article_sku":
            sort_col = PurchaseOrderItem.code
        elif sort_field == "color":
            sort_col = Product.color
        elif sort_field == "size":
            sort_col = Product.size

        if sort_direction == "desc":
            stmt = stmt.order_by(sort_col.desc(), PurchaseOrderItem.id.desc())
        else:
            stmt = stmt.order_by(sort_col.asc(), PurchaseOrderItem.id.asc())

    else:
        # CONSOLIDATED MODE (Auto or GroupBy)
        select_items = [
            func.min(PurchaseOrderItem.id).label("raw_id"),
            func.coalesce(func.sum(PurchaseOrderItem.quantity), 0).label("quantity"),
            func.coalesce(func.sum(PurchaseOrderItem.line_total), 0).label("net_amount"),
            func.count(distinct(PurchaseOrderItem.id)).label("_record_count"),
            case(
                (func.count(distinct(PurchaseOrderItem.id)) > 1, True),
                else_=False
            ).label("_is_consolidated"),
        ]

        # Group by expressions
        group_by_exprs = []
        seen_exprs = set()
        for d in active_dims:
            expr = dim_expr_map[d]
            select_items.append(func.max(expr).label(d))
            expr_key = str(expr)
            if expr_key not in seen_exprs:
                group_by_exprs.append(expr)
                seen_exprs.add(expr_key)

        stmt = (
            select(*select_items)
            .select_from(PurchaseOrderItem)
            .join(PurchaseOrder, PurchaseOrderItem.order_id == PurchaseOrder.id)
            .join(Supplier, PurchaseOrder.supplier_id == Supplier.id)
            .outerjoin(Product, PurchaseOrderItem.product_id == Product.id)
            .outerjoin(ItemVariant, PurchaseOrderItem.code == ItemVariant.sku)
            .outerjoin(Item, Item.id == func.coalesce(Product.item_id, None))
            .where(*base_filters)
        )

        if group_by_exprs:
            stmt = stmt.group_by(*group_by_exprs)

        # Sorting on grouped query
        sort_expr = None
        if sort_field == "quantity":
            sort_expr = func.sum(PurchaseOrderItem.quantity)
        elif sort_field == "net_amount":
            sort_expr = func.sum(PurchaseOrderItem.line_total)
        elif sort_field in active_dims:
            sort_expr = dim_expr_map[sort_field]
        elif active_dims:
            sort_expr = dim_expr_map[active_dims[0]]
        else:
            sort_expr = func.min(PurchaseOrderItem.id)

        if sort_direction == "desc":
            stmt = stmt.order_by(sort_expr.desc())
        else:
            stmt = stmt.order_by(sort_expr.asc())

    # Count total matching records (rows in the result set)
    count_stmt = select(func.count()).select_from(stmt.subquery())
    total_count = (await self.db.execute(count_stmt)).scalar_one_or_none() or 0

    # Execute paginated query
    paged_stmt = stmt.offset(offset).limit(limit)
    result = await self.db.execute(paged_stmt)
    mappings = result.mappings().all()

    rows = []
    for r in mappings:
        po_dt_raw = r.get("po_date")
        po_date_str = str(po_dt_raw) if po_dt_raw else "-"
        if po_date_str != "-" and len(po_date_str) >= 10:
            try:
                dt_obj = datetime.strptime(po_date_str[:10], "%Y-%m-%d")
                po_date_str = dt_obj.strftime("%d %b")
            except Exception:
                pass

        art_sku = r.get("article_sku") or "-"
        p_style, p_color, p_size = self._parse_sku_tokens(art_sku)
        col_val = r.get("color")
        sz_val = r.get("size")
        st_val = r.get("style_code")
        it_code = r.get("item_code")
        art_no = r.get("article_no")

        if it_code and str(it_code).startswith("TOMBSTONE"):
            it_code = None
        if art_no and str(art_no).startswith("TOMBSTONE"):
            art_no = None
        if st_val and str(st_val).startswith("TOMBSTONE"):
            st_val = None

        final_color = col_val if col_val and col_val != "-" else (p_color or ("All Colors" if "color" not in active_dims and mode != "detailed" else "-"))
        final_size = str(sz_val) if sz_val is not None and str(sz_val) != "-" else (p_size or ("All Sizes" if "size" not in active_dims and mode != "detailed" else "-"))
        final_style = st_val if st_val and st_val != "-" else (p_style or "-")
        final_item_code = it_code if it_code and it_code != "-" else (final_style if final_style != "-" else art_sku)
        final_art_no = art_no if art_no and art_no != "-" else (final_style if final_style != "-" else art_sku)

        cat_val = r.get("item_category")
        final_cat = "Footwear" if (not cat_val or str(cat_val).upper().startswith("TOMBSTONE")) else cat_val

        row_dict = {
            "id": f"row-{r.get('raw_id') or abs(hash(str(r.items())))}",
            "supplier": r.get("supplier") or ("All Suppliers" if "supplier" not in active_dims and mode != "detailed" else "-"),
            "supplier_code": r.get("supplier_code") or "-",
            "supplier_city": r.get("supplier_city") or r.get("city") or "-",
            "city": r.get("city") or r.get("supplier_city") or "-",
            "po_no": r.get("po_no") or ("Multiple POs" if "po_no" not in active_dims and mode != "detailed" else "-"),
            "po_date": po_date_str,
            "invoice_no": r.get("invoice_no") or "-",
            "article_sku": art_sku if "article_sku" in active_dims or mode == "detailed" else "Consolidated SKUs",
            "item_code": final_item_code,
            "style_code": final_style,
            "article_no": final_art_no,
            "item_name": r.get("item_name") or art_sku,
            "color": final_color,
            "size": final_size,
            "item_category": final_cat,
            "quantity": float(r.get("quantity") or 0),
            "net_amount": float(r.get("net_amount") or 0),
            "_record_count": int(r.get("_record_count") or 1),
            "_is_consolidated": bool(r.get("_is_consolidated", False)),
        }
        rows.append(row_dict)

    return {
        "category": category_normalized,
        "total_count": total_count,
        "rows": rows,
        "totals": {
            "quantity": total_qty,
            "net_amount": total_amt,
        },
        "consolidation_mode": mode,
        "group_by_dimensions": active_dims,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }

async def query_builder_sales(
    self, category_normalized: str, company_id: Optional[str], mode: str,
    selected_cols: List[str], custom_group_cols: List[str],
    start_date: Optional[date], end_date: Optional[date],
    branch_id: Optional[str], search: Optional[str],
    sort_field: Optional[str], sort_direction: Optional[str],
    limit: int, offset: int,
) -> Dict[str, Any]:
    sales_dim_map = {
        "sale_invoice_no": SalesInvoice.invoice_no,
        "sale_date": func.to_char(SalesInvoice.created_at, "YYYY-MM-DD"),
        "customer_name": Customer.name,
        "staff_name": func.coalesce(SalesInvoiceItem.salesperson_name, "Store Staff"),
        "article_sku": SalesInvoiceItem.code,
        "item_code": func.coalesce(Item.item_code, Product.code, SalesInvoiceItem.code, "-"),
        "style_code": func.coalesce(Item.style_code, Product.style_code, "-"),
        "article_no": func.coalesce(Item.item_code, Product.code, SalesInvoiceItem.code, "-"),
        "item_name": func.coalesce(Item.item_name, Product.name, SalesInvoiceItem.name, "-"),
        "color": func.coalesce(ItemVariant.color, Product.color, "-"),
        "size": func.coalesce(ItemVariant.size, Product.size, "-"),
        "brand": func.coalesce(Item.brand, Product.brand, Customer.name),
        "item_category": func.coalesce(Item.category, Product.category, "Footwear"),
        "payment_mode": SalesInvoice.payment_mode,
    }

    sales_filters = [
        SalesInvoice.is_deleted == False,
        SalesInvoiceItem.is_deleted == False,
    ]
    if company_id:
        sales_filters.append(SalesInvoice.company_id == company_id)
    if branch_id and branch_id.upper() not in ["ALL", ""]:
        sales_filters.append(SalesInvoice.branch_id == branch_id)
    if start_date:
        sales_filters.append(func.date(SalesInvoice.created_at) >= start_date)
    if end_date:
        sales_filters.append(func.date(SalesInvoice.created_at) <= end_date)
    if search and search.strip():
        patt = f"%{search.strip()}%"
        sales_filters.append(
            or_(
                Customer.name.ilike(patt),
                SalesInvoice.invoice_no.ilike(patt),
                SalesInvoiceItem.code.ilike(patt),
                Product.color.ilike(patt),
            )
        )

    # Active dims
    if mode == "detailed":
        active_dims = []
    elif mode == "groupby" and custom_group_cols:
        active_dims = [c for c in custom_group_cols if c in sales_dim_map]
    else:
        if selected_cols:
            active_dims = [c for c in selected_cols if ReportFieldRegistry.is_dimension("Sales", c) and c in sales_dim_map]
        else:
            active_dims = ["customer_name", "sale_invoice_no", "article_sku", "color", "size", "brand", "item_category"]

    # Grand totals
    tot_stmt = (
        select(
            func.coalesce(func.sum(SalesInvoiceItem.quantity), 0).label("tot_qty"),
            func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0).label("tot_amt"),
            func.coalesce(func.sum(SalesInvoiceItem.tax_amount), 0).label("tot_tax"),
        )
        .select_from(SalesInvoiceItem)
        .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
        .join(Customer, SalesInvoice.customer_id == Customer.id)
        .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
        .outerjoin(ItemVariant, SalesInvoiceItem.variant_id == ItemVariant.id)
        .outerjoin(Item, Item.id == func.coalesce(SalesInvoiceItem.item_id, Product.item_id))
        .where(*sales_filters)
    )
    tot_res = (await self.db.execute(tot_stmt)).one_or_none()
    tot_qty = float(tot_res[0]) if tot_res else 0.0
    tot_amt = float(tot_res[1]) if tot_res else 0.0
    tot_tax = float(tot_res[2]) if tot_res else 0.0

    if mode == "detailed":
        stmt = (
            select(
                SalesInvoiceItem.id.label("raw_id"),
                SalesInvoice.invoice_no.label("sale_invoice_no"),
                func.to_char(SalesInvoice.created_at, "YYYY-MM-DD").label("sale_date"),
                Customer.name.label("customer_name"),
                func.coalesce(SalesInvoiceItem.salesperson_name, "Store Staff").label("staff_name"),
                SalesInvoiceItem.code.label("article_sku"),
                func.coalesce(Item.item_code, Product.code, SalesInvoiceItem.code, "-").label("item_code"),
                func.coalesce(Item.style_code, Product.style_code, "-").label("style_code"),
                func.coalesce(Item.item_code, Product.code, SalesInvoiceItem.code, "-").label("article_no"),
                func.coalesce(Item.item_name, Product.name, SalesInvoiceItem.name, "-").label("item_name"),
                func.coalesce(ItemVariant.color, Product.color, "-").label("color"),
                func.coalesce(ItemVariant.size, Product.size, "-").label("size"),
                func.coalesce(Item.brand, Product.brand, Customer.name).label("brand"),
                func.coalesce(Item.category, Product.category, "Footwear").label("item_category"),
                SalesInvoice.payment_mode.label("payment_mode"),
                SalesInvoiceItem.quantity.label("quantity"),
                func.coalesce(SalesInvoiceItem.taxable_value, SalesInvoiceItem.price * SalesInvoiceItem.quantity, 0).label("gross_total"),
                func.coalesce(SalesInvoiceItem.tax_amount, 0).label("tax_amount"),
                func.coalesce(SalesInvoiceItem.total_amount, 0).label("net_total"),
                literal(1).label("_record_count"),
                literal(False).label("_is_consolidated"),
            )
            .select_from(SalesInvoiceItem)
            .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .join(Customer, SalesInvoice.customer_id == Customer.id)
            .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
            .outerjoin(ItemVariant, SalesInvoiceItem.variant_id == ItemVariant.id)
            .outerjoin(Item, Item.id == func.coalesce(SalesInvoiceItem.item_id, Product.item_id))
            .where(*sales_filters)
            .order_by(SalesInvoice.created_at.desc(), SalesInvoiceItem.id.desc())
        )
    else:
        select_items = [
            func.min(SalesInvoiceItem.id).label("raw_id"),
            func.coalesce(func.sum(SalesInvoiceItem.quantity), 0).label("quantity"),
            func.coalesce(func.sum(func.coalesce(SalesInvoiceItem.taxable_value, SalesInvoiceItem.price * SalesInvoiceItem.quantity, 0)), 0).label("gross_total"),
            func.coalesce(func.sum(SalesInvoiceItem.tax_amount), 0).label("tax_amount"),
            func.coalesce(func.sum(SalesInvoiceItem.total_amount), 0).label("net_total"),
            func.count(distinct(SalesInvoiceItem.id)).label("_record_count"),
            case((func.count(distinct(SalesInvoiceItem.id)) > 1, True), else_=False).label("_is_consolidated"),
        ]
        group_by_exprs = []
        seen_exprs = set()
        for d in active_dims:
            expr = sales_dim_map[d]
            select_items.append(func.max(expr).label(d))
            expr_key = str(expr)
            if expr_key not in seen_exprs:
                group_by_exprs.append(expr)
                seen_exprs.add(expr_key)

        stmt = (
            select(*select_items)
            .select_from(SalesInvoiceItem)
            .join(SalesInvoice, SalesInvoiceItem.invoice_id == SalesInvoice.id)
            .join(Customer, SalesInvoice.customer_id == Customer.id)
            .outerjoin(Product, SalesInvoiceItem.product_id == Product.id)
            .outerjoin(ItemVariant, SalesInvoiceItem.variant_id == ItemVariant.id)
            .outerjoin(Item, Item.id == func.coalesce(SalesInvoiceItem.item_id, Product.item_id))
            .where(*sales_filters)
        )
        if group_by_exprs:
            stmt = stmt.group_by(*group_by_exprs)
        stmt = stmt.order_by(func.sum(SalesInvoiceItem.total_amount).desc())

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total_count = (await self.db.execute(count_stmt)).scalar_one_or_none() or 0

    mappings = (await self.db.execute(stmt.offset(offset).limit(limit))).mappings().all()

    # Fast batch resolution for SAP Article No & Vendor Style from SalesOrderItem
    distinct_skus = list({r.get("article_sku") for r in mappings if r.get("article_sku") and r.get("article_sku") != "-"})
    so_lookup: Dict[str, Any] = {}
    if distinct_skus:
        so_q = select(
            SalesOrderItem.code,
            SalesOrderItem.article_no,
            SalesOrderItem.vendor_style
        ).where(
            SalesOrderItem.code.in_(distinct_skus),
            SalesOrderItem.is_deleted == False
        )
        so_res = (await self.db.execute(so_q)).mappings().all()
        for s in so_res:
            c = s.get("code")
            if c and c not in so_lookup:
                so_lookup[c] = s

    rows = []
    for r in mappings:
        s_dt = r.get("sale_date")
        art_sku = r.get("article_sku") or "-"
        so_info = so_lookup.get(art_sku, {})
        so_art_no = so_info.get("article_no")
        so_style = so_info.get("vendor_style")

        p_style, p_color, p_size = self._parse_sku_tokens(art_sku)
        col_val = r.get("color")
        sz_val = r.get("size")
        st_val = r.get("style_code")
        it_code = r.get("item_code")
        art_no = r.get("article_no")

        if it_code and str(it_code).startswith("TOMBSTONE"):
            it_code = None
        if art_no and str(art_no).startswith("TOMBSTONE"):
            art_no = None
        if st_val and str(st_val).startswith("TOMBSTONE"):
            st_val = None

        final_color = col_val if col_val and col_val != "-" else (p_color or ("All Colors" if "color" not in active_dims and mode != "detailed" else "-"))
        final_size = str(sz_val) if sz_val is not None and str(sz_val) != "-" else (p_size or ("All Sizes" if "size" not in active_dims and mode != "detailed" else "-"))
        final_style = st_val if st_val and st_val != "-" else (so_style or p_style or "-")
        final_art_no = so_art_no or (art_no if art_no and art_no != "-" else (final_style if final_style != "-" else art_sku))
        final_item_code = it_code if it_code and it_code != "-" else (final_style if final_style != "-" else art_sku)

        cat_val = r.get("item_category")
        final_cat = "Footwear" if (not cat_val or str(cat_val).upper().startswith("TOMBSTONE")) else cat_val

        rows.append({
            "id": f"sale-{r.get('raw_id') or abs(hash(str(r.items())))}",
            "sale_invoice_no": r.get("sale_invoice_no") or ("Multiple Invoices" if "sale_invoice_no" not in active_dims and mode != "detailed" else "-"),
            "sale_date": str(s_dt) if s_dt else "-",
            "customer_name": r.get("customer_name") or ("All Customers" if "customer_name" not in active_dims and mode != "detailed" else "-"),
            "staff_name": r.get("staff_name") or "-",
            "article_sku": art_sku if "article_sku" in active_dims or mode == "detailed" else "Consolidated SKUs",
            "item_code": final_item_code,
            "style_code": final_style,
            "article_no": final_art_no,
            "item_name": r.get("item_name") or art_sku,
            "color": final_color,
            "size": final_size,
            "brand": r.get("brand") or "-",
            "item_category": final_cat,
            "payment_mode": r.get("payment_mode") or "Cash",
            "quantity": float(r.get("quantity") or 0),
            "gross_total": float(r.get("gross_total") or 0),
            "tax_amount": float(r.get("tax_amount") or 0),
            "net_total": float(r.get("net_total") or 0),
            "_record_count": int(r.get("_record_count") or 1),
            "_is_consolidated": bool(r.get("_is_consolidated", False)),
        })

    return {
        "category": category_normalized,
        "total_count": total_count,
        "rows": rows,
        "totals": {
            "quantity": tot_qty,
            "net_total": tot_amt,
            "gross_total": tot_amt - tot_tax,
            "tax_amount": tot_tax,
        },
        "consolidation_mode": mode,
        "group_by_dimensions": active_dims,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
