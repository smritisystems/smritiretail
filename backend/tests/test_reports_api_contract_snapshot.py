"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-14
Modified     : 2026-12-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: MOD-11 Characterization Snapshot Contract Tests
"""

import inspect

from app.main import app
from app.services.reports import ReportsService

EXPECTED_REPORTS_ROUTE_SNAPSHOT = [
    ("/api/v1/reports/article-color-size-matrix", ("GET",), "ArticleColorSizeMatrixReport"),
    ("/api/v1/reports/attribute-size-sales", ("GET",), "AttributeSizeSalesReport"),
    ("/api/v1/reports/bill-wise-items", ("GET",), "BillWiseItemsReport"),
    ("/api/v1/reports/bill-wise-sales", ("GET",), "BillWiseSalesReport"),
    ("/api/v1/reports/builder/query", ("GET",), "ReportBuilderResponse"),
    ("/api/v1/reports/cancelled-bills", ("GET",), "CancelledBillsReport"),
    ("/api/v1/reports/daily-sales", ("GET",), "DailySalesSummary"),
    ("/api/v1/reports/dashboards", ("GET",), None),
    ("/api/v1/reports/dashboards", ("POST",), None),
    ("/api/v1/reports/dashboards/{dashboard_id}", ("GET",), None),
    ("/api/v1/reports/definitions", ("GET",), None),
    ("/api/v1/reports/definitions", ("POST",), None),
    ("/api/v1/reports/discount-summary", ("GET",), "DiscountSummaryReport"),
    ("/api/v1/reports/export/tax-invoices-excel", ("GET",), None),
    ("/api/v1/reports/invoice-reconciliation", ("GET",), "InvoiceReconciliationReport"),
    ("/api/v1/reports/item-wise-returns", ("GET",), "ItemWiseReturnsReport"),
    ("/api/v1/reports/item-wise-sales", ("GET",), "ItemWiseSalesReport"),
    ("/api/v1/reports/outstanding", ("GET",), None),
    ("/api/v1/reports/pending-delivery", ("GET",), None),
    ("/api/v1/reports/pending-delivery", ("GET",), None),
    ("/api/v1/reports/pending-requisitions", ("GET",), None),
    ("/api/v1/reports/prepared/enqueue", ("POST",), "PreparedReportStatusResponse"),
    ("/api/v1/reports/prepared/{task_id}/download", ("GET",), None),
    ("/api/v1/reports/prepared/{task_id}/status", ("GET",), "PreparedReportStatusResponse"),
    ("/api/v1/reports/procurement-dashboard/config", ("GET",), "ProcurementDashboardConfigPayload"),
    ("/api/v1/reports/procurement-dashboard/config", ("POST",), "ProcurementDashboardConfigPayload"),
    ("/api/v1/reports/procurement-dashboard/summary", ("GET",), "ProcurementReportsSummaryResponse"),
    ("/api/v1/reports/purchase-inward-register", ("GET",), "PurchaseInwardRegisterReport"),
    ("/api/v1/reports/purchase-summary", ("GET",), "List"),
    ("/api/v1/reports/requisition-conversion-tracking", ("GET",), None),
    ("/api/v1/reports/rfq-quotation-register", ("GET",), None),
    ("/api/v1/reports/sales-orders/billed-vs-pending", ("GET",), "BilledVsPendingOrdersReport"),
    ("/api/v1/reports/sales-orders/customer-wise", ("GET",), "CustomerWiseOrdersReport"),
    ("/api/v1/reports/sales-orders/detailed", ("GET",), "SalesOrderDetailReport"),
    ("/api/v1/reports/sales-orders/export-csv", ("GET",), None),
    ("/api/v1/reports/sales-orders/export-excel", ("GET",), None),
    ("/api/v1/reports/sales-orders/fulfillment-status", ("GET",), "OrderFulfillmentStatusReport"),
    ("/api/v1/reports/sales-orders/fulfillment-variance", ("GET",), None),
    ("/api/v1/reports/sales-orders/invoice-allocations", ("GET",), "InvoiceAllocationReportModel"),
    ("/api/v1/reports/sales-orders/pending", ("GET",), "PendingOrdersReport"),
    ("/api/v1/reports/sales-orders/product-wise", ("GET",), "ProductWiseOrderedQuantityReport"),
    ("/api/v1/reports/sales-orders/summary", ("GET",), "SalesOrderSummaryReport"),
    ("/api/v1/reports/salesperson-discount", ("GET",), "SalespersonDiscountReport"),
    ("/api/v1/reports/schedules", ("GET",), "List"),
    ("/api/v1/reports/schedules", ("POST",), "ReportScheduleResponse"),
    ("/api/v1/reports/schedules/{schedule_id}", ("DELETE",), None),
    ("/api/v1/reports/stock-valuation", ("GET",), "StockValuationReport"),
    ("/api/v1/reports/store-wise-summary", ("GET",), "StoreWiseSummaryReport"),
    ("/api/v1/reports/studios", ("GET",), None),
    ("/api/v1/reports/supplier-ledger/{supplier_id}", ("GET",), "SupplierLedger"),
    ("/api/v1/reports/supplier-outstanding", ("GET",), None),
    ("/api/v1/reports/tax-invoices-master-register", ("GET",), "TaxInvoiceMasterRegisterReport"),
    ("/api/v1/reports/tax-register", ("GET",), "TaxRegisterReport"),
    ("/api/v1/reports/universal/{report_id}", ("GET",), "UniversalReportEnvelope"),
    ("/api/v1/reports/visual-dashboard/config", ("GET",), "DashboardConfigPayload"),
    ("/api/v1/reports/visual-dashboard/config", ("POST",), "DashboardConfigPayload"),
    ("/api/v1/reports/visual-dashboard/summary", ("GET",), "VisualReportsSummaryResponse"),
]

EXPECTED_REPORTS_SERVICE_METHODS = [
    "_completed_invoice_filter",
    "_date_filter",
    "_datetime_conditions",
    "_format_pos",
    "_number_to_indian_words",
    "_parse_article_color_size",
    "_parse_sku_tokens",
    "_so_tenant_filter",
    "_tenant_filter",
    "article_color_size_matrix",
    "attribute_size_sales",
    "bill_wise_items",
    "bill_wise_sales",
    "billed_vs_pending_orders",
    "cancelled_bills",
    "create_schedule",
    "customer_wise_orders",
    "daily_sales",
    "delete_schedule",
    "discount_summary",
    "export_sales_orders_csv",
    "export_sales_orders_master_excel",
    "export_tax_invoices_master_excel",
    "get_universal_report_envelope",
    "invoice_allocations",
    "invoice_reconciliation",
    "item_wise_returns",
    "item_wise_sales",
    "list_schedules",
    "monthly_accounts_summary",
    "order_fulfillment_status",
    "pending_orders",
    "product_wise_ordered_qty",
    "profitability_report",
    "purchase_inward_register",
    "purchase_summary",
    "query_report_builder",
    "sales_order_detailed",
    "sales_order_fulfillment_variance",
    "sales_order_summary",
    "salesperson_discount",
    "stock_valuation",
    "store_wise_summary",
    "supplier_ledger",
    "tax_invoices_master_register",
    "tax_register",
]


def _iter_api_routes(routes, prefix=""):
    """Yield `(full_path, route)` across both flattened (FastAPI <0.165) and nested `_IncludedRouter` trees."""
    from fastapi.routing import APIRoute

    for route in routes:
        if isinstance(route, APIRoute):
            yield f"{prefix}{route.path}", route
        elif hasattr(route, "original_router") and hasattr(route, "include_context"):
            sub_prefix = f"{prefix}{getattr(route.include_context, 'prefix', '') or ''}"
            yield from _iter_api_routes(route.original_router.routes, sub_prefix)


def test_reports_router_contract_snapshot():
    actual = sorted(
        (
            path,
            tuple(sorted(m for m in (r.methods or set()) if m not in {"HEAD", "OPTIONS"})),
            getattr(r.response_model, "__name__", None),
        )
        for path, r in _iter_api_routes(app.routes)
        if path.startswith("/api/v1/reports")
    )
    assert actual == EXPECTED_REPORTS_ROUTE_SNAPSHOT


def test_reports_service_method_surface_snapshot():
    actual_methods = sorted(
        name
        for name, _ in inspect.getmembers(ReportsService, predicate=inspect.isfunction)
        if not name.startswith("__")
    )
    assert actual_methods == EXPECTED_REPORTS_SERVICE_METHODS
