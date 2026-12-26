/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.33
 * Created      : 2026-07-10
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: MOD-11 Report Data Fetcher
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import { apiFetchV1 } from "../../lib/apiFetchV1";

export interface ReportDataFetchContext {
  selectedReport: any;
  filters: { startDate: string; endDate: string; paymentMode?: string };
  criteria?: {
    viewMode?: "detail" | "summary";
    stockFilter?: "all" | "positive" | "zero" | "negative";
    valuationBasis?: "cost" | "selling";
    includeVoid?: boolean;
    warehouseId?: string;
  };
  drillLevel: number;
  drillFilter: string;
  acctYear: number | "";
  acctMonth: number | "";
  setSalesReportData: (d: any) => void;
  setStockValuationData: (d: any) => void;
  setPurchaseInwardData: (d: any) => void;
  setPurchaseReportData: (d: any) => void;
  setSelectedSupplierLedger: (d: any) => void;
  setGenericReportData: (d: any) => void;
  setAcctEnvelope: (d: any) => void;
}

export async function fetchSelectedReportData(ctx: ReportDataFetchContext): Promise<void> {
  const {
    selectedReport,
    filters,
    criteria,
    drillLevel,
    drillFilter,
    acctYear,
    acctMonth,
    setSalesReportData,
    setStockValuationData,
    setPurchaseInwardData,
    setPurchaseReportData,
    setSelectedSupplierLedger,
    setGenericReportData,
    setAcctEnvelope,
  } = ctx;
  const params = `?from_date=${filters.startDate}&to_date=${filters.endDate}`;
  const whParam =
    criteria?.warehouseId && criteria.warehouseId !== "ALL"
      ? `&warehouse=${encodeURIComponent(criteria.warehouseId)}`
      : "";
  const whIdParam =
    criteria?.warehouseId && criteria.warehouseId !== "ALL"
      ? `&warehouse_id=${encodeURIComponent(criteria.warehouseId)}`
      : "";
  const payParam =
    filters.paymentMode && filters.paymentMode !== "All"
      ? `&payment_mode=${encodeURIComponent(filters.paymentMode)}`
      : "";

  if (selectedReport.id === "RPT-SAL-001") {
    const reportDateParam = filters.startDate === filters.endDate ? `?report_date=${filters.startDate}` : "";
    const data = await apiFetchV1(`/reports/daily-sales${reportDateParam}`);
    setSalesReportData(data);
  
    const valData = await apiFetchV1("/reports/stock-valuation?limit=500");
    setStockValuationData(valData);
  } else if (selectedReport.id === "RPT-SAL-016") {
    const viewMode = criteria?.viewMode || "detail";
    const data = await apiFetchV1(`/sales-reports/daily-sales-book${params}&view_mode=${viewMode}${payParam}${whIdParam}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-PUR-001") {
    const data = await apiFetchV1(`/reports/purchase-inward-register${params}`);
    setPurchaseInwardData(data);
  } else if (selectedReport.id === "RPT-PUR-002") {
    const data = await apiFetchV1(`/reports/purchase-summary${params}`);
    setPurchaseReportData(data);
  
    if (drillLevel === 1 && drillFilter) {
      const ledger = await apiFetchV1(`/reports/supplier-ledger/${drillFilter}`);
      setSelectedSupplierLedger(ledger);
    }
  } else if (selectedReport.id === "RPT-PUR-003") {
    const data = await apiFetchV1("/reports/pending-delivery");
    setGenericReportData(Array.isArray(data) ? data : []);
  } else if (selectedReport.id === "RPT-PUR-004") {
    const data = await apiFetchV1("/reports/supplier-outstanding");
    setGenericReportData(Array.isArray(data) ? data : []);
  } else if (selectedReport.id === "RPT-PUR-005") {
    const data = await apiFetchV1("/reports/pending-requisitions");
    setGenericReportData(Array.isArray(data) ? data : []);
  } else if (selectedReport.id === "RPT-PUR-006") {
    const data = await apiFetchV1("/reports/requisition-conversion-tracking");
    setGenericReportData(Array.isArray(data) ? data : []);
  } else if (selectedReport.id === "RPT-PUR-007") {
    const data = await apiFetchV1("/reports/rfq-quotation-register");
    setGenericReportData(Array.isArray(data) ? data : []);
  } else if (selectedReport.id === "RPT-INV-001") {
    const sf = criteria?.stockFilter || "all";
    const vb = criteria?.valuationBasis || "cost";
    const data = await apiFetchV1(
      `/inventory-reports/balance?zero_stock=true&include_locations=true&stock_filter=${sf}&valuation_basis=${vb}${whParam}`
    );
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-INV-002") {
    const data = await apiFetchV1(`/inventory-reports/movement${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-INV-003") {
    const data = await apiFetchV1("/inventory-reports/availability");
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-INV-004") {
    const data = await apiFetchV1(`/inventory-reports/aging?as_on_date=${filters.endDate}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-INV-005") {
    const data = await apiFetchV1(`/inventory-reports/goods-register${params}`);
    setGenericReportData({ ...data, lines: data.documents ?? [] });
  } else if (selectedReport.id === "RPT-INV-006") {
    const data = await apiFetchV1(`/inventory-reports/goods-register-item${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-INV-007") {
    const data = await apiFetchV1(`/inventory-reports/returns${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-INV-008") {
    const data = await apiFetchV1(`/inventory-reports/adjustments${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-TAX-001") {
    const data = await apiFetchV1(`/reports/tax-register${params}&limit=500`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-TAX-002") {
    const data = await apiFetchV1(`/reports/bill-wise-sales${params}&limit=500`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-TAX-003") {
    const data = await apiFetchV1(`/reports/item-wise-sales${params}&limit=500`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-TAX-004") {
    const data = await apiFetchV1(`/reports/cancelled-bills${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-TAX-005" || selectedReport.id === "RPT-SAL-013") {
    try {
      const data = await apiFetchV1(`/reports/bill-wise-items${params}&limit=500`);
      if (data?.lines && data.lines.length > 0) {
        setGenericReportData(data);
      } else {
        const liveData = await apiFetchV1(`/sales-reports/bill-items-live${params}`);
        setGenericReportData(liveData);
      }
    } catch {
      const liveData = await apiFetchV1(`/sales-reports/bill-items-live${params}`);
      setGenericReportData(liveData);
    }
  } else if (selectedReport.id === "RPT-MIS-005") {
    const data = await apiFetchV1(`/reports/salesperson-discount${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-OPS-001") {
    const data = await apiFetchV1(`/reports/discount-summary${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MRC-003") {
    const data = await apiFetchV1(`/reports/item-wise-returns${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MRC-001") {
    const data = await apiFetchV1(`/reports/attribute-size-sales${params}&limit=500`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-TAX-006") {
    const data = await apiFetchV1(`/reports/tax-invoices-master-register${params}&include_archived=true&limit=500`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-TAX-007") {
    const data = await apiFetchV1("/reports/invoice-reconciliation?bill_from=18&bill_to=137&include_archived=true");
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MRC-005") {
    const data = await apiFetchV1(`/reports/article-color-size-matrix${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-OPS-006") {
    const data = await apiFetchV1(`/reports/store-wise-summary${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SO-001") {
    const data = await apiFetchV1(`/reports/sales-orders/summary${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SO-008") {
    const data = await apiFetchV1(`/reports/sales-orders/detailed${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SO-009") {
    const data = await apiFetchV1(`/reports/sales-orders/fulfillment-variance${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SO-002") {
    const data = await apiFetchV1(`/reports/sales-orders/pending${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SO-003") {
    const data = await apiFetchV1(`/reports/sales-orders/billed-vs-pending${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SO-004") {
    const data = await apiFetchV1(`/reports/sales-orders/customer-wise${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SO-005") {
    const data = await apiFetchV1(`/reports/sales-orders/product-wise${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SO-006") {
    const data = await apiFetchV1(`/reports/sales-orders/fulfillment-status${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SO-007") {
    const data = await apiFetchV1(`/reports/sales-orders/invoice-allocations${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SAL-006") {
    const data = await apiFetchV1(`/sales-reports/top-selling${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SAL-007") {
    const data = await apiFetchV1(`/sales-reports/day-wise${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SAL-008") {
    const data = await apiFetchV1(`/sales-reports/salesperson-sales${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SAL-009") {
    const data = await apiFetchV1(`/sales-reports/salesperson-summary${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SAL-010") {
    const data = await apiFetchV1(`/sales-reports/returned-bills${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SAL-011") {
    const data = await apiFetchV1(`/sales-reports/node-wise${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SAL-013") {
    const data = await apiFetchV1(`/sales-reports/bill-items-live${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SAL-014") {
    const data = await apiFetchV1(`/sales-reports/size-wise${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-SAL-015") {
    const data = await apiFetchV1(`/sales-reports/item-returns-live${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-CSH-001") {
    const data = await apiFetchV1(`/finance/cash-transactions${params}${payParam}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-CSH-002") {
    const data = await apiFetchV1(`/finance/till-status?as_on_date=${filters.endDate}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-CSH-003") {
    const data = await apiFetchV1(`/finance/counter-summary${params}`);
    setGenericReportData({ ...data, lines: data?.lines ?? data?.summary ?? [] });
  } else if (selectedReport.id === "RPT-CSH-004") {
    const data = await apiFetchV1(`/finance/reconciliation${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-CSH-005") {
    const data = await apiFetchV1(`/finance/credit-note-status${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-CSH-006") {
    const data = await apiFetchV1(`/finance/credit-sale${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MIS-001") {
    const data = await apiFetchV1(`/sales-reports/monthly-comparison${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MIS-002") {
    const data = await apiFetchV1(`/sales-reports/sales-analysis${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MIS-003") {
    const data = await apiFetchV1(`/sales-reports/pending-transactions${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MIS-004") {
    const data = await apiFetchV1(`/sales-reports/category-sales-stock${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MIS-006") {
    const data = await apiFetchV1(`/sales-reports/gross-margin${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MIS-007") {
    const data = await apiFetchV1(`/inventory-reports/non-moving${params}${whParam}&limit=500`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-MRC-002") {
    const data = await apiFetchV1(`/sales-reports/rate-variation${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-CRM-001") {
    const data = await apiFetchV1("/crm-reports/outstanding");
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-CRM-002") {
    const data = await apiFetchV1(`/crm-reports/bill-items${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-CRM-003") {
    const data = await apiFetchV1("/crm-reports/loyalty");
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-CRM-004") {
    const data = await apiFetchV1(`/crm-reports/walk-in${params}`);
    setGenericReportData(data);
  } else if (selectedReport.id === "RPT-ACCT-001") {
    // Phase 1E — Universal envelope endpoint; pass year/month only when both are set
    const periodSuffix =
      acctYear !== "" && acctMonth !== ""
        ? `&year=${acctYear}&month=${acctMonth}`
        : "";
    const data = await apiFetchV1(`/reports/universal/RPT-ACCT-001?${periodSuffix}`);
    setAcctEnvelope(data);
  } else {
    setGenericReportData(null);
  }
}
