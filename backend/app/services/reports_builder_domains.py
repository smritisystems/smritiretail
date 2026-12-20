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


async def query_builder_items(
    self, category_normalized: str, company_id: Optional[str], mode: str,
    search: Optional[str], limit: int, offset: int,
) -> Dict[str, Any]:
    item_filters = [Item.is_deleted.is_(False), Item.is_active.is_(True)]
    if company_id:
        item_filters.append(Item.company_id == company_id)
    item_branch_id = getattr(self.tenant, "branch_id", None)
    if item_branch_id:
        item_filters.append(or_(Item.branch_id == item_branch_id, Item.branch_id.is_(None)))
    if search and search.strip():
        patt = f"%{search.strip()}%"
        item_filters.append(
            or_(
                Item.item_code.ilike(patt),
                Item.item_name.ilike(patt),
                Item.category.ilike(patt),
                Item.brand.ilike(patt),
            )
        )

    count_stmt = select(func.count(Item.id)).where(*item_filters)
    total_count = int((await self.db.execute(count_stmt)).scalar_one_or_none() or 0)
    stmt = (
        select(Item)
        .where(*item_filters)
        .order_by(Item.item_name.asc(), Item.item_code.asc())
        .offset(offset)
        .limit(limit)
    )
    items = (await self.db.execute(stmt)).scalars().all()
    rows = [
        {
            "id": f"item-{item.id}",
            "item_code": item.item_code or "-",
            "item_name": item.item_name or "-",
            "item_category": item.category or "-",
            "brand": item.brand or "-",
            "mrp": float(item.mrp or 0),
            "standard_cost": float(item.cost_price or 0),
            "selling_price": float(item.selling_price or 0),
            "_record_count": 1,
            "_is_consolidated": False,
        }
        for item in items
    ]

    return {
        "category": category_normalized,
        "total_count": total_count,
        "rows": rows,
        "totals": {},
        "consolidation_mode": mode,
        "group_by_dimensions": [],
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


async def query_builder_inventory(
    self, category_normalized: str, company_id: Optional[str], mode: str,
    selected_cols: List[str], custom_group_cols: List[str], end_date: Optional[date],
    branch_id: Optional[str], search: Optional[str],
    sort_field: Optional[str], sort_direction: Optional[str],
    limit: int, offset: int,
) -> Dict[str, Any]:
    inventory_dimensions = {
        "warehouse",
        "item_code",
        "item_name",
        "item_category",
        "brand",
        "color",
        "size",
    }
    if mode == "detailed":
        active_dims: List[str] = []
    elif mode == "groupby" and custom_group_cols:
        active_dims = [key for key in custom_group_cols if key in inventory_dimensions]
    elif selected_cols:
        active_dims = [
            key
            for key in selected_cols
            if key in inventory_dimensions and ReportFieldRegistry.is_dimension("Inventory", key)
        ]
    else:
        active_dims = ["item_code", "item_name", "item_category", "brand", "color", "size"]

    effective_branch_id = (
        getattr(self.tenant, "branch_id", None) or branch_id
    )
    product_filters = [Product.is_deleted.is_(False), Product.is_active.is_(True)]
    if company_id:
        product_filters.append(Product.company_id == company_id)
    if effective_branch_id:
        product_filters.append(
            or_(Product.branch_id == effective_branch_id, Product.branch_id.is_(None))
        )
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        product_filters.append(
            or_(
                Product.code.ilike(pattern),
                Product.sku.ilike(pattern),
                Product.name.ilike(pattern),
                Product.category.ilike(pattern),
                Product.brand.ilike(pattern),
                Product.color.ilike(pattern),
            )
        )

    products = (
        await self.db.execute(
            select(Product).where(*product_filters).order_by(Product.name.asc(), Product.code.asc())
        )
    ).scalars().all()
    if not products:
        return {
            "category": category_normalized,
            "total_count": 0,
            "rows": [],
            "totals": {"stock_on_hand": 0, "reserved_qty": 0, "available_qty": 0, "valuation_cost": 0},
            "consolidation_mode": mode,
            "group_by_dimensions": active_dims,
            "generated_at": datetime.now(timezone.utc).isoformat(),
        }

    as_of_date = end_date
    stock_by_product = await get_authoritative_stock_by_product(
        self.db,
        company_id,
        branch_id=effective_branch_id,
        as_of_date=as_of_date,
    )
    product_ids = [product.id for product in products]

    # Use batch cost layers when present; otherwise derive weighted inbound
    # cost from classified stock movements, matching the stock balance report.
    batch_values: Dict[str, Decimal] = {}
    if as_of_date is None or as_of_date >= date.today():
        batch_stmt = (
            select(
                ProductBatchStock.product_id,
                func.sum(
                    (ProductBatchStock.quantity - func.coalesce(ProductBatchStock.damaged_quantity, 0))
                    * func.coalesce(ProductBatchStock.purchase_rate, 0)
                ).label("stock_value"),
            )
            .where(
                ProductBatchStock.company_id == company_id,
                ProductBatchStock.is_deleted.is_(False),
                ProductBatchStock.product_id.in_(product_ids),
            )
        )
        if effective_branch_id:
            batch_stmt = batch_stmt.where(
                or_(
                    ProductBatchStock.branch_id == effective_branch_id,
                    ProductBatchStock.branch_id.is_(None),
                )
            )
        batch_values = {
            row.product_id: Decimal(str(row.stock_value or 0))
            for row in (await self.db.execute(batch_stmt.group_by(ProductBatchStock.product_id))).all()
        }

    signed_movement = get_signed_movement_quantity_expr()
    inbound_quantity = case((signed_movement > 0, signed_movement), else_=Decimal(0))
    inbound_value = case(
        (
            signed_movement > 0,
            signed_movement * func.coalesce(StockMovement.unit_cost, 0),
        ),
        else_=Decimal(0),
    )
    movement_stmt = (
        select(
            StockMovement.product_id,
            func.sum(inbound_quantity).label("in_qty"),
            func.sum(inbound_value).label("in_value"),
        )
        .where(
            StockMovement.company_id == company_id,
            StockMovement.is_deleted.is_(False),
            StockMovement.product_id.in_(product_ids),
        )
    )
    if effective_branch_id:
        movement_stmt = movement_stmt.where(
            or_(
                StockMovement.branch_id == effective_branch_id,
                StockMovement.branch_id.is_(None),
            )
        )
    if as_of_date and as_of_date < date.today():
        movement_stmt = movement_stmt.where(
            func.date(func.timezone("Asia/Kolkata", StockMovement.created_at)) <= as_of_date
        )
    movement_costs = {
        row.product_id: (
            Decimal(str(row.in_qty or 0)),
            Decimal(str(row.in_value or 0)),
        )
        for row in (await self.db.execute(movement_stmt.group_by(StockMovement.product_id))).all()
    }

    reorder_levels: Dict[str, Decimal] = {}
    variant_ids = [product.item_variant_id for product in products if product.item_variant_id]
    if variant_ids and company_id:
        policy_stmt = select(ItemInventoryPolicy).where(
            ItemInventoryPolicy.company_id == company_id,
            ItemInventoryPolicy.item_variant_id.in_(variant_ids),
        )
        if effective_branch_id:
            policy_stmt = policy_stmt.where(
                or_(
                    ItemInventoryPolicy.branch_id == effective_branch_id,
                    ItemInventoryPolicy.branch_id.is_(None),
                )
            )
        for policy in (await self.db.execute(policy_stmt)).scalars().all():
            existing = reorder_levels.get(policy.item_variant_id)
            if existing is None or policy.branch_id == effective_branch_id:
                reorder_levels[policy.item_variant_id] = Decimal(str(policy.reorder_level or 0))

    product_rows = []
    for product in products:
        stock_on_hand = stock_by_product.get(product.id, Decimal(0))
        reserved_qty = Decimal(str(product.reserved_stock or 0))
        if product.id in batch_values:
            valuation_cost = batch_values[product.id]
        else:
            inbound_qty, inbound_value = movement_costs.get(
                product.id, (Decimal(0), Decimal(0))
            )
            average_cost = inbound_value / inbound_qty if inbound_qty > 0 else Decimal(0)
            valuation_cost = stock_on_hand * average_cost
        product_rows.append(
            {
                "id": f"prod-{product.id}",
                "item_code": product.code or "-",
                "item_name": product.name or "-",
                "item_category": product.category or "-",
                "brand": product.brand or "-",
                "color": product.color or "-",
                "size": product.size or "-",
                "warehouse": "All Warehouses",
                "stock_on_hand": float(stock_on_hand),
                "reserved_qty": float(reserved_qty),
                "available_qty": float(stock_on_hand - reserved_qty),
                "reorder_level": float(reorder_levels.get(product.item_variant_id, Decimal(0))),
                "valuation_cost": float(valuation_cost),
                "_record_count": 1,
                "_is_consolidated": False,
            }
        )

    totals = {
        key: sum(Decimal(str(row[key])) for row in product_rows)
        for key in ("stock_on_hand", "reserved_qty", "available_qty", "valuation_cost")
    }

    if mode == "detailed":
        report_rows = product_rows
    else:
        grouped: Dict[tuple, Dict[str, Any]] = {}
        for row in product_rows:
            group_key = tuple(row.get(key) for key in active_dims)
            group = grouped.get(group_key)
            if group is None:
                group = {key: row.get(key) for key in active_dims}
                group.update(
                    {
                        "id": row["id"],
                        "stock_on_hand": 0.0,
                        "reserved_qty": 0.0,
                        "available_qty": 0.0,
                        "reorder_level": 0.0,
                        "valuation_cost": 0.0,
                        "_record_count": 0,
                    }
                )
                grouped[group_key] = group
            for key in ("stock_on_hand", "reserved_qty", "available_qty", "valuation_cost"):
                group[key] += row[key]
            group["reorder_level"] = max(group["reorder_level"], row["reorder_level"])
            group["_record_count"] += 1
        report_rows = list(grouped.values())
        for row in report_rows:
            row["_is_consolidated"] = row["_record_count"] > 1

    sort_key = sort_field if sort_field and sort_field in product_rows[0] else "stock_on_hand"
    report_rows.sort(key=lambda row: (row.get(sort_key) is None, row.get(sort_key)), reverse=sort_direction == "desc")
    total_count = len(report_rows)
    rows = report_rows[offset : offset + limit]

    return {
        "category": category_normalized,
        "total_count": total_count,
        "rows": rows,
        "totals": {key: float(value) for key, value in totals.items()},
        "consolidation_mode": mode,
        "group_by_dimensions": active_dims,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }

async def query_builder_suppliers(
    self, category_normalized: str, company_id: Optional[str], mode: str,
    search: Optional[str], limit: int, offset: int,
) -> Dict[str, Any]:
    sup_filters = [Supplier.is_deleted == False]
    if company_id:
        sup_filters.append(Supplier.company_id == company_id)
    if search and search.strip():
        patt = f"%{search.strip()}%"
        sup_filters.append(or_(Supplier.name.ilike(patt), Supplier.code.ilike(patt)))

    count_stmt = select(func.count()).select_from(select(Supplier).where(*sup_filters).subquery())
    total_count = (await self.db.execute(count_stmt)).scalar_one_or_none() or 0

    tot_stmt = select(func.coalesce(func.sum(Supplier.outstanding), 0)).where(*sup_filters)
    tot_bal = float((await self.db.execute(tot_stmt)).scalar_one_or_none() or 0.0)

    stmt = select(Supplier).where(*sup_filters).order_by(Supplier.name.asc())
    sups = (await self.db.execute(stmt.offset(offset).limit(limit))).scalars().all()

    rows = []
    for s in sups:
        bal = float(s.outstanding or 0)
        rows.append({
            "id": f"sup-{s.id}",
            "supplier_code": s.code or "-",
            "sup_full_name": s.name or "-",
            "supplier": s.name or "-",
            "supplier_gstin": s.gst_number or "-",
            "supplier_city": s.city or "-",
            "city": s.city or "-",
            "supplier_balance": bal,
            "_record_count": 1,
            "_is_consolidated": False,
        })

    return {
        "category": category_normalized,
        "total_count": total_count,
        "rows": rows,
        "totals": {"supplier_balance": tot_bal},
        "consolidation_mode": mode,
        "group_by_dimensions": ["supplier_code", "supplier", "city"],
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }

async def query_builder_customers(
    self, category_normalized: str, company_id: Optional[str], mode: str,
    search: Optional[str], limit: int, offset: int,
) -> Dict[str, Any]:
    cust_filters = [Customer.is_deleted == False]
    if company_id:
        cust_filters.append(Customer.company_id == company_id)
    if search and search.strip():
        patt = f"%{search.strip()}%"
        cust_filters.append(or_(Customer.name.ilike(patt), Customer.code.ilike(patt)))

    count_stmt = select(func.count()).select_from(select(Customer).where(*cust_filters).subquery())
    total_count = (await self.db.execute(count_stmt)).scalar_one_or_none() or 0

    tot_stmt = select(func.coalesce(func.sum(Customer.outstanding), 0)).where(*cust_filters)
    tot_bal = float((await self.db.execute(tot_stmt)).scalar_one_or_none() or 0.0)

    stmt = select(Customer).where(*cust_filters).order_by(Customer.name.asc())
    custs = (await self.db.execute(stmt.offset(offset).limit(limit))).scalars().all()

    rows = []
    for c in custs:
        bal = float(c.outstanding or 0)
        rows.append({
            "id": f"cust-{c.id}",
            "customer_code": c.code or "-",
            "crm_name": c.name or "-",
            "customer_name": c.name or "-",
            "phone": c.phone or "-",
            "city": c.city or "-",
            "outstanding_balance": bal,
            "_record_count": 1,
            "_is_consolidated": False,
        })

    return {
        "category": category_normalized,
        "total_count": total_count,
        "rows": rows,
        "totals": {"outstanding_balance": tot_bal},
        "consolidation_mode": mode,
        "group_by_dimensions": ["customer_code", "customer_name", "city"],
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
