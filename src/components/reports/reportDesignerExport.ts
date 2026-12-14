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
 * Classification: MOD-11 Report Export Adapter
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import { recordAuditAction } from "../../lib/apiFetchV1";
import { GlobalExportService } from "../../services/globalExportService.ts";

export interface ReportExportState {
  selectedReport: any;
  filters: { startDate: string; endDate: string };
  activeRole: string;
  drillLevel: number;
  drillFilter: string;
  genericReportData: any;
  salesReportData: any;
  purchaseReportData: any[];
  stockValuationData: any;
  purchaseInwardData: any;
  grnViewMode: "detailed" | "grn_summary";
  grnSummaryList: any[];
  filteredGrnLines: any[];
  showNotification: (type: "success" | "error" | "info", text: string) => void;
}

export async function openReportInGoogleSheets(state: ReportExportState): Promise<void> {
  const {
    selectedReport,
    filters,
    genericReportData,
    salesReportData,
    purchaseReportData,
    stockValuationData,
    purchaseInwardData,
    grnViewMode,
    grnSummaryList,
    filteredGrnLines,
    showNotification,
  } = state;
  try {
    const moduleTitle = selectedReport?.title || "SMRITI Report";
    let columns: any[] = [];
    let rows: any[] = [];
  
    if (selectedReport?.id === "RPT-TAX-001" && genericReportData?.lines) {
      columns = [
        { key: "invoice_number", label: "Invoice #", datatype: "text" },
        { key: "invoice_date", label: "Date", datatype: "date" },
        { key: "customer_name", label: "Customer", datatype: "text" },
        { key: "taxable_amount", label: "Taxable Amount (INR)", datatype: "currency", isSummary: true },
        { key: "cgst_rate", label: "CGST %", datatype: "percentage" },
        { key: "cgst_amount", label: "CGST Amount", datatype: "currency", isSummary: true },
        { key: "sgst_rate", label: "SGST %", datatype: "percentage" },
        { key: "sgst_amount", label: "SGST Amount", datatype: "currency", isSummary: true },
        { key: "igst_rate", label: "IGST %", datatype: "percentage" },
        { key: "igst_amount", label: "IGST Amount", datatype: "currency", isSummary: true },
        { key: "total_tax", label: "Total Tax (INR)", datatype: "currency", isSummary: true },
        { key: "net_amount", label: "Net Total (INR)", datatype: "currency", isSummary: true },
      ];
      rows = genericReportData.lines;
    } else if (selectedReport?.id === "RPT-TAX-002" && genericReportData?.lines) {
      columns = [
        { key: "invoice_number", label: "Invoice #", datatype: "text" },
        { key: "invoice_date", label: "Date", datatype: "date" },
        { key: "customer_name", label: "Customer", datatype: "text" },
        { key: "payment_mode", label: "Payment Mode", datatype: "text" },
        { key: "items_count", label: "Items", datatype: "number", isSummary: true },
        { key: "gross_amount", label: "Gross (INR)", datatype: "currency", isSummary: true },
        { key: "discount", label: "Discount (INR)", datatype: "currency", isSummary: true },
        { key: "tax_amount", label: "Tax (INR)", datatype: "currency", isSummary: true },
        { key: "net_amount", label: "Net Amount (INR)", datatype: "currency", isSummary: true },
      ];
      rows = genericReportData.lines;
    } else if (selectedReport?.id === "RPT-TAX-003" && genericReportData?.lines) {
      columns = [
        { key: "item_code", label: "Item Code", datatype: "text" },
        { key: "item_name", label: "Item Description", datatype: "text" },
        { key: "category", label: "Category", datatype: "text" },
        { key: "hsn_code", label: "HSN", datatype: "text" },
        { key: "quantity", label: "Units Sold", datatype: "number", isSummary: true },
        { key: "unit_price", label: "Unit Price", datatype: "currency" },
        { key: "taxable_amount", label: "Taxable Value", datatype: "currency", isSummary: true },
        { key: "gst_rate", label: "GST %", datatype: "percentage" },
        { key: "gst_amount", label: "GST Amount", datatype: "currency", isSummary: true },
        { key: "total_amount", label: "Total Amount (INR)", datatype: "currency", isSummary: true },
      ];
      rows = genericReportData.lines;
    } else if (purchaseReportData && purchaseReportData.length > 0) {
      columns = [
        { key: "supplier_name", label: "Supplier Name", datatype: "text" },
        { key: "supplier_id", label: "Supplier Code", datatype: "text" },
        { key: "po_count", label: "Open POs", datatype: "number", isSummary: true },
        { key: "outstanding", label: "Outstanding Due (INR)", datatype: "currency", isSummary: true },
      ];
      rows = purchaseReportData;
    } else if (stockValuationData?.lines && stockValuationData.lines.length > 0) {
      columns = [
        { key: "name", label: "Product Name", datatype: "text" },
        { key: "code", label: "SKU Code", datatype: "text" },
        { key: "style_code", label: "Style", datatype: "text" },
        { key: "stock", label: "Stock Units", datatype: "number", isSummary: true },
        { key: "cost_price", label: "Unit Cost", datatype: "currency" },
        { key: "stock_value", label: "Stock Valuation", datatype: "currency", isSummary: true },
      ];
      rows = stockValuationData.lines;
    } else if (purchaseInwardData?.lines && purchaseInwardData.lines.length > 0) {
      if (grnViewMode === "grn_summary") {
        columns = [
          { key: "receipt_no", label: "GRN #", datatype: "text" },
          { key: "receipt_date", label: "Date", datatype: "date" },
          { key: "supplier_name", label: "Supplier", datatype: "text" },
          { key: "order_no", label: "PO #", datatype: "text" },
          { key: "delivery_terms", label: "Delivery Terms", datatype: "text" },
          { key: "transporter_name", label: "Transporter", datatype: "text" },
          { key: "lr_number", label: "LR #", datatype: "text" },
          { key: "itemCount", label: "Items Count", datatype: "number", isSummary: true },
          { key: "totalQty", label: "Total Qty (Pcs)", datatype: "number", isSummary: true },
          { key: "totalTax", label: "Tax (INR)", datatype: "currency", isSummary: true },
          { key: "totalLanded", label: "Landed Total (INR)", datatype: "currency", isSummary: true },
          { key: "status", label: "Status", datatype: "text" },
        ];
        rows = grnSummaryList;
      } else {
        columns = [
          { key: "receipt_no", label: "GRN #", datatype: "text" },
          { key: "receipt_date", label: "Date", datatype: "date" },
          { key: "supplier_name", label: "Supplier", datatype: "text" },
          { key: "order_no", label: "PO #", datatype: "text" },
          { key: "delivery_terms", label: "Delivery Terms", datatype: "text" },
          { key: "transporter_name", label: "Transporter", datatype: "text" },
          { key: "lr_number", label: "LR #", datatype: "text" },
          { key: "collection_type", label: "Collection", datatype: "text" },
          { key: "product_code", label: "Article / SKU", datatype: "text" },
          { key: "product_name", label: "Description", datatype: "text" },
          { key: "quantity_received", label: "Qty Received", datatype: "number", isSummary: true },
          { key: "cost_price", label: "Cost Rate", datatype: "currency" },
          { key: "gst_rate", label: "GST %", datatype: "percentage" },
          { key: "tax_amount", label: "Tax (INR)", datatype: "currency", isSummary: true },
          { key: "line_total", label: "Line Total (INR)", datatype: "currency", isSummary: true },
          { key: "status", label: "Status", datatype: "text" },
        ];
        rows = filteredGrnLines;
      }
    } else if (genericReportData?.lines || genericReportData?.rows) {
      const rawList = genericReportData.lines || genericReportData.rows || [];
      if (rawList.length > 0) {
        const sample = rawList[0];
        columns = Object.keys(sample).map((k) => ({
          key: k,
          label: k.replace(/_/g, " ").toUpperCase(),
          datatype: typeof sample[k] === "number" ? "number" : "text",
          isSummary: typeof sample[k] === "number",
        }));
        rows = rawList;
      }
    }
  
    if (rows.length === 0) {
      showNotification("info", "No live data is available for this report and date range. Nothing was exported.");
      return;
    }
  
    await GlobalExportService.openInGoogleSheets({
      moduleName: selectedReport?.title || "Report",
      format: "gsheet",
      scope: "all",
      columns,
      data: rows,
      metadata: {
        moduleTitle: selectedReport?.title || "Report",
        exportTimestamp: new Date().toISOString(),
        dateRange: { start: filters.startDate, end: filters.endDate }
      }
    });
  
    recordAuditAction("EXPORT_GSHEET", "reports", selectedReport?.id || "RPT-GEN", `Opened in Google Sheets: ${selectedReport?.title}`);
    showNotification("success", "Opened in Google Sheets! Dataset copied to clipboard (Ctrl+V / Cmd+V to paste) and CSV backup downloaded.");
  } catch (err: any) {
    console.error("Failed to open in Google Sheets:", err);
    showNotification("error", "Could not open Google Sheets automatically.");
  }
}

export async function triggerReportDatasetExport(format: string, state: ReportExportState): Promise<void> {
  const {
    selectedReport,
    activeRole,
    drillLevel,
    drillFilter,
    genericReportData,
    salesReportData,
    purchaseReportData,
    stockValuationData,
    purchaseInwardData,
    grnViewMode,
    grnSummaryList,
    filteredGrnLines,
    showNotification,
  } = state;
  if (activeRole === "Cashier") {
    showNotification("error", "Rule 10 Restricted: Cashiers are denied document export privileges.");
    return;
  }
  recordAuditAction("EXPORT", "reports", selectedReport?.id || "RPT-GEN", `Report exported: ${selectedReport?.title || "Standard Report"} (Format: ${format.toUpperCase()})`);
  
  const upperFormat = format.toUpperCase();
  
  // 1. Direct High-Fidelity Native Backend Excel/CSV Routes for Master Registers
  if (upperFormat === "XLSX" && selectedReport?.id === "RPT-TAX-006") {
    const link = document.createElement("a");
    link.href = "/api/v1/reports/export/tax-invoices-excel";
    link.download = "SMRITI_Statutory_Tax_Invoices_Master.xlsx";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotification("success", "Initiated download of Statutory Tax Invoices Master Workbook (.xlsx)");
    return;
  }
  
  if (upperFormat === "XLSX" && selectedReport?.id === "RPT-SO-008") {
    const link = document.createElement("a");
    link.href = "/api/v1/reports/sales-orders/export-excel";
    link.download = "SMRITI_Sales_Orders_Master_Register.xlsx";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotification("success", "Initiated download of Master 6-Sheet Sales Orders Workbook (.xlsx)");
    return;
  }
  
  if (upperFormat === "CSV" && selectedReport?.id === "RPT-SO-008") {
    const link = document.createElement("a");
    link.href = "/api/v1/reports/sales-orders/export-csv";
    link.download = "SMRITI_Sales_Orders_Flat.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showNotification("success", "Initiated download of Flat Sales Orders CSV (.csv)");
    return;
  }
  
  // 2. Browser Print / PDF
  if (upperFormat === "PDF") {
    window.print();
    return;
  }
  
  // 3. Dynamic Data Extraction across all SMRITI Report states
  let activeData: any[] = [];
  
  if (genericReportData) {
    if (Array.isArray(genericReportData)) {
      activeData = genericReportData;
    } else if (Array.isArray(genericReportData.orders) && genericReportData.orders.length > 0) {
      activeData = genericReportData.orders;
    } else if (Array.isArray(genericReportData.lines) && genericReportData.lines.length > 0) {
      activeData = genericReportData.lines;
    } else if (Array.isArray(genericReportData.bills) && genericReportData.bills.length > 0) {
      activeData = genericReportData.bills;
    } else if (Array.isArray(genericReportData.invoices) && genericReportData.invoices.length > 0) {
      activeData = genericReportData.invoices;
    } else if (Array.isArray(genericReportData.items) && genericReportData.items.length > 0) {
      activeData = genericReportData.items;
    } else if (Array.isArray(genericReportData.stores) && genericReportData.stores.length > 0) {
      activeData = genericReportData.stores;
    } else if (Array.isArray(genericReportData.styles) && genericReportData.styles.length > 0) {
      activeData = genericReportData.styles;
    } else {
      // Find any non-empty array property
      const arrayProp = Object.values(genericReportData).find((v) => Array.isArray(v) && v.length > 0);
      if (arrayProp && Array.isArray(arrayProp)) {
        activeData = arrayProp;
      } else if (typeof genericReportData === "object" && genericReportData !== null) {
        activeData = [genericReportData];
      }
    }
  } else if (Array.isArray(purchaseReportData) && purchaseReportData.length > 0) {
    activeData = purchaseReportData;
  } else if (salesReportData) {
    if (Array.isArray(salesReportData)) {
      activeData = salesReportData;
    } else if (Array.isArray(salesReportData.daily_sales)) {
      activeData = salesReportData.daily_sales;
    } else if (Array.isArray(salesReportData.lines)) {
      activeData = salesReportData.lines;
    } else {
      activeData = [salesReportData];
    }
  } else if (stockValuationData) {
    if (Array.isArray(stockValuationData)) {
      activeData = stockValuationData;
    } else if (Array.isArray(stockValuationData.items)) {
      activeData = stockValuationData.items;
    } else {
      activeData = [stockValuationData];
    }
  } else if (purchaseInwardData) {
    if (selectedReport?.id === "RPT-PUR-001") {
      activeData = grnViewMode === "grn_summary" ? grnSummaryList : filteredGrnLines;
    } else if (Array.isArray(purchaseInwardData)) {
      activeData = purchaseInwardData;
    } else if (Array.isArray(purchaseInwardData.lines)) {
      activeData = purchaseInwardData.lines;
    } else {
      activeData = [purchaseInwardData];
    }
  }
  
  const exportFormat: any =
    upperFormat === "XLSX" ? "xlsx" :
    upperFormat === "CSV" ? "csv" :
    upperFormat === "JSON" ? "json" :
    upperFormat === "HTML" ? "html" : "txt";
  
  let reportCols: any[] = [];
  let reportRows: any[] = [];
  
  if (activeData.length > 0) {
    // Gather all unique keys across rows
    const keySet = new Set<string>();
    activeData.forEach((row) => {
      if (row && typeof row === "object") {
        Object.keys(row).forEach((k) => keySet.add(k));
      }
    });
  
    reportCols = Array.from(keySet)
      .filter((k) => !["id", "_id", "__v"].includes(k))
      .map((k) => {
        const lk = k.toLowerCase();
        let datatype: "currency" | "number" | "date" | "text" = "text";
        if (lk.includes("amount") || lk.includes("price") || lk.includes("total") || lk.includes("value") || lk.includes("tax") || lk.includes("mrp") || lk.includes("basic") || lk.includes("rate")) {
          datatype = "currency";
        } else if (lk.includes("qty") || lk.includes("quantity") || lk.includes("count") || lk.includes("units") || lk.includes("pieces")) {
          datatype = "number";
        } else if (lk.includes("date") || lk.includes("created_at") || lk.includes("updated_at")) {
          datatype = "date";
        }
        return {
          key: k,
          label: k.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          datatype,
          width: 20,
        };
      });
  
    reportRows = activeData;
  } else {
    reportCols = [
      { key: "code", label: "Report Code", datatype: "text" as const, width: 14 },
      { key: "title", label: "Report Title", datatype: "text" as const, width: 28 },
      { key: "category", label: "Category", datatype: "text" as const, width: 16 },
      { key: "format", label: "Visual Format", datatype: "text" as const, width: 14 },
      { key: "drillLevel", label: "Drill Level", datatype: "number" as const, width: 12 },
      { key: "drillFilter", label: "Active Drill Filter", datatype: "text" as const, width: 22 },
      { key: "exportDate", label: "Export Timestamp", datatype: "datetime" as const, width: 20 },
    ];
  
    reportRows = [
      {
        code: selectedReport?.id || "RPT-GEN",
        title: selectedReport?.title || "Standard Report",
        category: selectedReport?.category || "Financial",
        format: selectedReport?.format || "Grid",
        drillLevel: drillLevel || 0,
        drillFilter: drillFilter || "None",
        exportDate: new Date().toISOString(),
      },
    ];
  }
  
  const result = await GlobalExportService.exportDataset({
    moduleName: (selectedReport?.title || "Report_Export").replace(/[^a-zA-Z0-9_-]/g, "_"),
    format: exportFormat,
    scope: "currentPage",
    columns: reportCols,
    data: reportRows,
    metadata: {
      moduleTitle: selectedReport?.title || "Report Export",
      companyName: "SMRITI Enterprise",
      searchTerm: drillFilter || undefined,
      exportTimestamp: new Date().toLocaleString(),
    },
  });
  
  if (result.success) {
    showNotification("success", `File download completed: ${result.filename}`);
  } else {
    showNotification("error", result.errorMessage || "Failed to generate report export.");
  }
}
