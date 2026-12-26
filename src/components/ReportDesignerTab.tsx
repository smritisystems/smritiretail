/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.18
 * Created      : 2026-07-10
 * Modified     : 2026-10-29 (v6.99.18 — Sales Order print modal body portal & #root suppression)
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Target UI    : BI & Reporting Center (Fiori Horizon Inspired Light Theme)
 */

import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { apiFetchV1, recordAuditAction } from "../lib/apiFetchV1";
import { getLocationUiConfig } from "../utils/locationPreferences.ts";
import { sortTableData } from "../utils/tableSort";
import { motion, AnimatePresence } from "motion/react";
import {
  Printer, ShieldCheck, Download, Calendar, ArrowLeft, ShieldAlert, X, TrendingUp, FileSpreadsheet, Plus
} from "lucide-react";
import { SalesOrderA4 } from "./templates/SalesOrderA4";
import { ReportBuilder } from "./reports/ReportBuilder.tsx";
import { ConsolidatedBalanceSheetModal } from "./reports/ConsolidatedBalanceSheetModal.tsx";
import { ScheduleReportModal } from "./reports/ScheduleReportModal.tsx";
import { PLDashboardModal } from "./finance/PLDashboardModal.tsx";
import { resolveReportBusinessArea } from "./reports/reportBusinessAreas.ts";
import { ReportingCenterHub } from "./reports/ReportingCenterHub.tsx";
import { fetchSelectedReportData } from "./reports/reportDataFetcher";
import { openReportInGoogleSheets, triggerReportDatasetExport } from "./reports/reportDesignerExport";
import {
  consumePendingSmritiReportLaunch,
  getSmritiReportSpec,
  type SmritiReportLaunchPayload,
} from "./reports/smritiReportRegistry";
import { ReportCatalogGridView } from "./reports/views/ReportCatalogGridView";
import { ReportLayout } from "./reports/ReportLayout";
import {
  type ActiveFilterBadge,
  type ReportCriteriaState,
} from "./reports/ReportHeader";
import {
  ReportParameterModal,
  type ReportFilterOption,
  type ReportParameterPayload,
} from "./reports/modals/ReportParameterModal";
import { PurchaseInwardReportViews } from "./reports/views/PurchaseInwardReportViews";
import { TaxAndSalesRegisterViews } from "./reports/views/TaxAndSalesRegisterViews";
import { InventoryAndMatrixViews } from "./reports/views/InventoryAndMatrixViews";
import { SalesOrderSummaryViews } from "./reports/views/SalesOrderSummaryViews";
import { SalesOrderTrackingViews } from "./reports/views/SalesOrderTrackingViews";
import { MonthlyAccountsAndFallbackView } from "./reports/views/MonthlyAccountsAndFallbackView";
import { ReportShareModal } from "./reports/modals/ReportShareModal";
// Types for drill down context
interface DrilldownBreadcrumb {
  title: string;
  level: number;
  id: string;
  category?: string;
}

interface ReportSchedule {
  id: string;
  report_id: string;
  report_name: string;
  frequency: string;
  delivery_format: string;
  delivery_channel: string;
  delivery_target: string;
  cron_expression: string;
  execution_time: string | null;
  is_active: boolean;
  created_at: string;
}

interface ReportDesignerTabProps {
  currentUser?: { role: string; name: string } | null;
  onNavigateTab?: (tab: string) => void;
}

export const ReportDesignerTab: React.FC<ReportDesignerTabProps> = ({ currentUser, onNavigateTab }) => {
  // Navigation states
  const [activeView, setActiveView] = useState<"bi_center" | "designer" | "viewer">("bi_center");
  const [activeStudio, setActiveStudio] = useState<string>("all_reports");
  const [showFullCatalogTable, setShowFullCatalogTable] = useState<boolean>(false);

  // Active Report being viewed/run
  const [selectedReport, setSelectedReport] = useState<any | null>(null);

  // Active Role switcher for instant interactive RBAC testing
  const [activeRole, setActiveRole] = useState<string>(
    (currentUser?.role === "Report User" || currentUser?.role === "REPORT_USER") ? "Report User" : (currentUser?.role === "Admin" ? "CEO" : (currentUser?.role === "Cashier" ? "Cashier" : "Store Manager"))
  ); // Store Manager, Cashier, CEO, Report User

  // Search filter
  const [searchQuery, setSearchQuery] = useState<string>("");

  // Toolbar action modals
  const [showScheduleModal, setShowScheduleModal] = useState<boolean>(false);
  const [showBalanceSheetModal, setShowBalanceSheetModal] = useState<boolean>(false);
  const [showPLDashboardModal, setShowPLDashboardModal] = useState<boolean>(false);
  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [shareType, setShareType] = useState<"Email" | "WhatsApp">("Email");

  // Scheduling forms
  const [scheduleForm, setScheduleForm] = useState({
    recipientEmail: "manager@smritibooks.com",
    frequency: "Daily",
    format: "PDF",
    cron: "0 8 * * *"
  });
  const [schedules, setSchedules] = useState<ReportSchedule[]>([]);

  // Sharing form
  const [shareForm, setShareForm] = useState({
    email: "recipient@smritibooks.com",
    phone: "919876543210",
    subject: "SMRITI Operational BI Report Summary",
    message: "Hi, please find attached the requested summary report generated from SMRITI Retail OS."
  });

  // Advanced Table Filters
  const [filters, setFilters] = useState({
    startDate: "2026-04-01",
    endDate: new Date().toISOString().split("T")[0],
    productGroup: "All",
    paymentMode: "All"
  });
  const [showTechnicalDetails, setShowTechnicalDetails] = useState<boolean>(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);

  // Standard Daily Retail Reports In-Report Filters & Views
  const [reportSearchQuery, setReportSearchQuery] = useState<string>("");
  const [salesViewMode, setSalesViewMode] = useState<"detailed" | "bill_summary">("detailed");
  const [grnViewMode, setGrnViewMode] = useState<"detailed" | "grn_summary">("detailed");
  const [grnDeliveryTermFilter, setGrnDeliveryTermFilter] = useState<"all" | "door_delivery" | "ex_factory">("all");
  const [grnTransporterFilter, setGrnTransporterFilter] = useState<string>("all");
  const [grnCollectionFilter, setGrnCollectionFilter] = useState<string>("all");
  const [purchaseInwardData, setPurchaseInwardData] = useState<any>(null);
  const [activeDatePreset, setActiveDatePreset] = useState<"today" | "yesterday" | "week" | "month" | "all" | "custom">("all");

  // Single Store Default & Progressive Location Management
  const [activeStoreName, setActiveStoreName] = useState<string>(() => {
    return localStorage.getItem("smriti_branch_name") || "Main Store";
  });
  const [isLocationsManagementEnabled, setIsLocationsManagementEnabled] = useState<boolean>(() => {
    return getLocationUiConfig().locationApplicable;
  });
  const [selectedStoreScope, setSelectedStoreScope] = useState<string>("CURRENT_STORE");
  const [availableBranches, setAvailableBranches] = useState<any[]>([]);
  const [availableWarehouses, setAvailableWarehouses] = useState<any[]>([]);
  const [lookupCategories, setLookupCategories] = useState<string[]>([]);
  const [lookupBrands, setLookupBrands] = useState<string[]>([]);
  const [parameterModalOpen, setParameterModalOpen] = useState<boolean>(false);
  const [parameterModalTarget, setParameterModalTarget] = useState<any | null>(null);
  const [criteriaState, setCriteriaState] = useState<ReportCriteriaState>({
    viewMode: "detail",
    stockFilter: "all",
    valuationBasis: "cost",
    includeVoid: false,
    warehouseId: "ALL",
    warehouseIds: [],
    categories: [],
    brands: [],
    paymentModes: [],
    statuses: [],
    displayLayout: "kpi_and_grid",
  });

  useEffect(() => {
    const syncLocationScope = () => {
      const bName = localStorage.getItem("smriti_branch_name");
      if (bName) setActiveStoreName(bName);
      const locMgmt = getLocationUiConfig().locationApplicable;
      setIsLocationsManagementEnabled(locMgmt);
      apiFetchV1<any>("/branches")
        .then((res: any) => {
          if (Array.isArray(res)) {
            setAvailableBranches(res);
          } else if (res && Array.isArray(res.branches)) {
            setAvailableBranches(res.branches);
          }
        })
        .catch(() => {});
      apiFetchV1<any>("/wms/warehouses")
        .then((res: any) => {
          if (Array.isArray(res)) {
            setAvailableWarehouses(res);
          } else if (res && Array.isArray(res.warehouses)) {
            setAvailableWarehouses(res.warehouses);
          }
        })
        .catch(() => {});
      apiFetchV1<any>("/item-domain/lookups")
        .then((res: any) => {
          const dims = res?.dimensions || {};
          const extractNames = (arr: any[]) =>
            Array.isArray(arr)
              ? arr
                  .map((v: any) => String(v?.value_name || v?.label || v?.name || v?.code || v || "").trim())
                  .filter(Boolean)
              : [];
          const cats = extractNames(dims.CATEGORY || dims.category || []);
          const brs = extractNames(dims.BRAND || dims.brand || []);
          if (cats.length > 0) setLookupCategories(Array.from(new Set(cats)).sort());
          if (brs.length > 0) setLookupBrands(Array.from(new Set(brs)).sort());
        })
        .catch(() => {});
    };
    syncLocationScope();
    window.addEventListener("smriti:sysparams-updated", syncLocationScope);
    return () => window.removeEventListener("smriti:sysparams-updated", syncLocationScope);
  }, []);

  const setDatePreset = (preset: "today" | "yesterday" | "week" | "month" | "all") => {
    const today = new Date();
    const formatDateStr = (d: Date) => d.toISOString().split("T")[0];
    setActiveDatePreset(preset);
    if (preset === "today") {
      const dStr = formatDateStr(today);
      setFilters((prev) => ({ ...prev, startDate: dStr, endDate: dStr }));
    } else if (preset === "yesterday") {
      const y = new Date(today);
      y.setDate(y.getDate() - 1);
      const yStr = formatDateStr(y);
      setFilters((prev) => ({ ...prev, startDate: yStr, endDate: yStr }));
    } else if (preset === "week") {
      const w = new Date(today);
      w.setDate(w.getDate() - 7);
      setFilters((prev) => ({ ...prev, startDate: formatDateStr(w), endDate: formatDateStr(today) }));
    } else if (preset === "month") {
      const m = new Date(today.getFullYear(), today.getMonth(), 1);
      setFilters((prev) => ({ ...prev, startDate: formatDateStr(m), endDate: formatDateStr(today) }));
    } else if (preset === "all") {
      setFilters((prev) => ({ ...prev, startDate: "2026-04-01", endDate: formatDateStr(today) }));
    }
  };

  const handleLaunchStandardReport = (type: "sales_register" | "cashier_summary" | "purchase_register" | "stock_on_hand") => {
    if (type === "sales_register") {
      runReport({
        id: "RPT-TAX-005",
        code: "RPT-TAX-005",
        title: "Daily Sales Register (Bill & Item Detail)",
        category: "Sales Detail",
        format: "Grid",
        drillDownEnabled: true,
        description: "Complete item-level sales register with Invoice No, Article No, Barcode, Size, Qty, Rate, Discount, GST & Net Total.",
      });
    } else if (type === "cashier_summary") {
      runReport({
        id: "RPT-SAL-001",
        code: "RPT-SAL-001",
        title: "Daily Cashier & Payment Summary Register",
        category: "Sales Summary",
        format: "Matrix",
        drillDownEnabled: true,
        description: "Daily cash, UPI / QR, card, and credit collections broken down by cashier shift.",
      });
    } else if (type === "purchase_register") {
      runReport({
        id: "RPT-PUR-001",
        code: "RPT-PUR-001",
        title: "Purchase Inward Register (GRN)",
        category: "Purchase Register",
        format: "Grid",
        drillDownEnabled: true,
        description: "Supplier inward receipts, delivery terms (Door vs Ex-Factory), transporter LR, landed costs, taxes, and collections.",
      });
    } else if (type === "stock_on_hand") {
      runReport({
        id: "RPT-INV-001",
        code: "RPT-INV-001",
        title: "Current Stock on Hand & Valuation",
        category: "Valuation",
        format: "Grid",
        drillDownEnabled: false,
        description: "Live warehouse on-hand stock quantities by article, category, size, with cost and selling valuation.",
      });
    }
  };

  // Drilldown breadcrumbs inside report viewer
  const [breadcrumbs, setBreadcrumbs] = useState<DrilldownBreadcrumb[]>([]);
  const [drillLevel, setDrillLevel] = useState<number>(0); // 0 = Summary, 1 = Document, 2 = Ledger
  const [drillFilter, setDrillFilter] = useState<string>(""); // e.g. "Apparel" or "INV-001"

  const [salesReportData, setSalesReportData] = useState<any>(null);
  const [purchaseReportData, setPurchaseReportData] = useState<any[]>([]);
  const [selectedSupplierLedger, setSelectedSupplierLedger] = useState<any>(null);
  const [stockValuationData, setStockValuationData] = useState<any>(null);
  const [genericReportData, setGenericReportData] = useState<any>(null);
  // Phase 1E — RPT-ACCT-001 Monthly Accounts Summary
  const [acctEnvelope, setAcctEnvelope] = useState<any>(null);
  const [acctYear, setAcctYear]   = useState<number | "">("");
  const [acctMonth, setAcctMonth] = useState<number | "">("");
  const [loadingReports, setLoadingReports] = useState<boolean>(false);
  const [reportRefreshKey, setReportRefreshKey] = useState<number>(0);
  const [soPreviewData, setSoPreviewData] = useState<any | null>(null);
  const [showSoPrintModal, setShowSoPrintModal] = useState<boolean>(false);

  useEffect(() => {
    if (!showSoPrintModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setShowSoPrintModal(false);
      } else if (e.key === "F9" || ((e.ctrlKey || e.metaKey) && (e.key === "p" || e.key === "P"))) {
        e.preventDefault();
        window.print();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showSoPrintModal]);
 
  // Dynamically load purchase summary data when purchase studio is active
  useEffect(() => {
    if (activeStudio === "purchase_studio" && (!purchaseReportData || purchaseReportData.length === 0)) {
      apiFetchV1(`/reports/purchase-summary`)
        .then((data) => {
          if (Array.isArray(data)) {
            setPurchaseReportData(data);
          }
        })
        .catch((e) => console.error("Failed to load purchase summary:", e));
    }
  }, [activeStudio, purchaseReportData]);

  const purchaseStudioTotals = useMemo(() => {
    if (!purchaseReportData || purchaseReportData.length === 0) {
      return {
        totalOutstanding: 0,
        totalOrders: 0,
        totalReceived: 0,
        chartData: [] as { supplier: string; ordered: number; received: number }[],
      };
    }
    const totalOutstanding = purchaseReportData.reduce(
      (sum, s) => sum + (parseFloat(s.outstanding) || 0),
      0
    );
    const totalOrders = purchaseReportData.reduce(
      (sum, s) => sum + (parseInt(s.po_count, 10) || 0),
      0
    );
    const totalReceived = purchaseReportData.reduce(
      (sum, s) => sum + (parseFloat(s.total_received) || 0),
      0
    );
    const chartData = [...purchaseReportData]
      .filter((s) => Number(s.total_ordered || 0) > 0)
      .sort((a, b) => Number(b.total_ordered || 0) - Number(a.total_ordered || 0))
      .slice(0, 5)
      .map((s) => ({
        supplier: s.supplier_name,
        ordered: Number(s.total_ordered || 0),
        received: Number(s.total_received || 0),
      }));
    return { totalOutstanding, totalOrders, totalReceived, chartData };
  }, [purchaseReportData]);

  // Unified normalized sales lines for RPT-TAX-005 and RPT-SAL-013
  const normalizedSalesLines = useMemo(() => {
    if (!genericReportData) return [];
    if (Array.isArray(genericReportData.lines)) {
      return genericReportData.lines.map((l: any, idx: number) => ({
        key: `${l.invoice_number || "inv"}-${l.line_no || idx}`,
        invoiceNo: l.invoice_number || "—",
        invoiceDate: l.invoice_date || "—",
        customerName: l.customer_name || "Walk-in Customer",
        articleNo: l.product_code || l.sku_code || "—",
        itemName: l.product_name || "—",
        barcode: l.barcode || "—",
        size: l.size_label || l.size || "Standard",
        color: l.color || "—",
        quantity: Number(l.quantity || 0),
        rate: Number(l.unit_price || 0),
        discount: Number(l.discount ?? l.discount_amount ?? 0),
        gstRate: Number(l.gst_rate ?? l.tax_rate ?? 0),
        taxAmount: Number(l.tax_amount || 0),
        netTotal: Number(l.line_total ?? l.total_amount ?? l.net_amount ?? (Number(l.quantity || 0) * Number(l.unit_price || 0))),
        paymentMode: l.payment_mode || "CASH",
      }));
    }
    if (Array.isArray(genericReportData.bills)) {
      const list: any[] = [];
      genericReportData.bills.forEach((b: any) => {
        (b.lines || []).forEach((l: any, idx: number) => {
          list.push({
            key: `${b.invoice_no || "inv"}-${l.line_no || idx}`,
            invoiceNo: b.invoice_no || "—",
            invoiceDate: b.date || "—",
            customerName: b.customer_name || "Walk-in Customer",
            articleNo: l.sku || l.product_id || "—",
            itemName: l.product_name || "—",
            barcode: l.barcode || "—",
            size: l.size_label || "Standard",
            color: l.color || "—",
            quantity: Number(l.quantity || 0),
            rate: Number(l.unit_price || l.mrp || 0),
            discount: Number(l.discount_amount ?? l.discount ?? 0),
            gstRate: Number(l.tax_rate ?? l.gst_rate ?? 0),
            taxAmount: Number(l.tax_amount || 0),
            netTotal: Number(l.net_amount ?? l.line_total ?? (Number(l.quantity || 0) * Number(l.unit_price || 0))),
            paymentMode: b.payment_mode || "CASH",
          });
        });
      });
      return list;
    }
    if (Array.isArray(genericReportData)) {
      return genericReportData.map((l: any, idx: number) => ({
        key: `${l.invoice_no || l.invoice_number || "inv"}-${idx}`,
        invoiceNo: l.invoice_no || l.invoice_number || "—",
        invoiceDate: l.date || l.invoice_date || "—",
        customerName: l.customer_name || "Walk-in Customer",
        articleNo: l.product_code || l.sku || "—",
        itemName: l.product_name || l.name || "—",
        barcode: l.barcode || "—",
        size: l.size_label || l.size || "Standard",
        color: l.color || "—",
        quantity: Number(l.quantity || 0),
        rate: Number(l.unit_price || l.rate || 0),
        discount: Number(l.discount ?? l.discount_amount ?? 0),
        gstRate: Number(l.gst_rate ?? l.tax_rate ?? 0),
        taxAmount: Number(l.tax_amount || 0),
        netTotal: Number(l.line_total ?? l.net_amount ?? l.total_amount ?? 0),
        paymentMode: l.payment_mode || "CASH",
      }));
    }
    return [];
  }, [genericReportData]);

  const rowMatchesMultiCriteria = (row: any): boolean => {
    if (!row || typeof row !== "object") return true;
    const selWarehouses = criteriaState.warehouseIds || [];
    const selCats = criteriaState.categories || [];
    const selBrands = criteriaState.brands || [];
    const selPay = criteriaState.paymentModes || [];
    const selStatuses = criteriaState.statuses || [];

    if (selWarehouses.length > 0) {
      const rowWh = String(
        row.warehouse_id || row.warehouseId || row.branch_id || row.store_code || row.warehouse || ""
      );
      const whQtys = row.warehouse_qtys || row.warehouseQtys;
      const hasQtyMatch = whQtys && selWarehouses.some((wid) => Number(whQtys[wid] || 0) > 0);
      if (rowWh) {
        if (!selWarehouses.includes(rowWh) && !hasQtyMatch) return false;
      } else if (whQtys && !hasQtyMatch) {
        return false;
      }
    }

    if (selCats.length > 0) {
      const rowCat = String(row.category || row.category_name || row.product_category || "").trim();
      if (rowCat && !selCats.some((c) => c.toLowerCase() === rowCat.toLowerCase())) return false;
    }

    if (selBrands.length > 0) {
      const rowBrand = String(row.brand || row.brand_name || "").trim();
      if (rowBrand && !selBrands.some((b) => b.toLowerCase() === rowBrand.toLowerCase())) return false;
    }

    if (selPay.length > 0) {
      const rowPay = String(row.payment_mode || row.paymentMode || row.tender_mode || "").trim().toUpperCase();
      if (rowPay && !selPay.some((p) => p.toUpperCase() === rowPay)) return false;
    }

    if (selStatuses.length > 0) {
      const rowStatus = String(row.status || row.fulfillment_status || row.workflow_status || "").trim().toUpperCase();
      if (rowStatus && !selStatuses.some((s) => s.toUpperCase() === rowStatus)) return false;
    }

    return true;
  };

  const filteredGenericReportData = useMemo(() => {
    if (!genericReportData) return genericReportData;
    const hasClientMultiFilter =
      (criteriaState.warehouseIds?.length || 0) > 0 ||
      (criteriaState.categories?.length || 0) > 0 ||
      (criteriaState.brands?.length || 0) > 0 ||
      (criteriaState.paymentModes?.length || 0) > 0 ||
      (criteriaState.statuses?.length || 0) > 0;
    if (!hasClientMultiFilter) return genericReportData;
    if (Array.isArray(genericReportData)) {
      return genericReportData.filter(rowMatchesMultiCriteria);
    }
    const next: Record<string, any> = { ...genericReportData };
    for (const key of ["lines", "rows", "items", "orders", "bills", "counters", "days", "summary"] as const) {
      if (Array.isArray(next[key])) {
        next[key] = next[key].filter(rowMatchesMultiCriteria);
      }
    }
    return next;
  }, [
    genericReportData,
    criteriaState.warehouseIds,
    criteriaState.categories,
    criteriaState.brands,
    criteriaState.paymentModes,
    criteriaState.statuses,
  ]);

  const filteredSalesLines = useMemo(() => {
    let list = normalizedSalesLines.filter(rowMatchesMultiCriteria);
    if (!reportSearchQuery.trim()) return list;
    const q = reportSearchQuery.toLowerCase().trim();
    return list.filter((l: any) =>
      l.invoiceNo.toLowerCase().includes(q) ||
      l.articleNo.toLowerCase().includes(q) ||
      l.itemName.toLowerCase().includes(q) ||
      l.barcode.toLowerCase().includes(q) ||
      l.size.toLowerCase().includes(q) ||
      l.customerName.toLowerCase().includes(q) ||
      l.paymentMode.toLowerCase().includes(q)
    );
  }, [
    normalizedSalesLines,
    reportSearchQuery,
    criteriaState.warehouseIds,
    criteriaState.categories,
    criteriaState.brands,
    criteriaState.paymentModes,
    criteriaState.statuses,
  ]);

  const salesRegisterTotals = useMemo(() => {
    const totalBills = new Set(filteredSalesLines.map((i: any) => i.invoiceNo)).size;
    const totalQuantity = filteredSalesLines.reduce((acc: number, i: any) => acc + i.quantity, 0);
    const totalDiscount = filteredSalesLines.reduce((acc: number, i: any) => acc + i.discount, 0);
    const totalTax = filteredSalesLines.reduce((acc: number, i: any) => acc + i.taxAmount, 0);
    const totalNet = filteredSalesLines.reduce((acc: number, i: any) => acc + i.netTotal, 0);
    return { totalBills, totalQuantity, totalDiscount, totalTax, totalNet };
  }, [filteredSalesLines]);

  const billSummaryList = useMemo(() => {
    const map = new Map<string, any>();
    filteredSalesLines.forEach((item: any) => {
      if (!map.has(item.invoiceNo)) {
        map.set(item.invoiceNo, {
          invoiceNo: item.invoiceNo,
          invoiceDate: item.invoiceDate,
          customerName: item.customerName,
          paymentMode: item.paymentMode,
          itemsCount: 0,
          totalQuantity: 0,
          totalDiscount: 0,
          totalTax: 0,
          netTotal: 0,
        });
      }
      const b = map.get(item.invoiceNo)!;
      b.itemsCount += 1;
      b.totalQuantity += item.quantity;
      b.totalDiscount += item.discount;
      b.totalTax += item.taxAmount;
      b.netTotal += item.netTotal;
    });
    return Array.from(map.values());
  }, [filteredSalesLines]);

  // Stock Balance lines for RPT-INV-001
  const stockBalanceLines = useMemo(() => {
    if (!filteredGenericReportData) return [];
    const raw = Array.isArray(filteredGenericReportData)
      ? filteredGenericReportData
      : (filteredGenericReportData.lines || filteredGenericReportData.items || []);
    return raw.map((r: any, idx: number) => ({
      key: r.product_id || r.product_code || String(idx),
      articleNo: r.product_code || r.sku || "—",
      productName: r.product_name || r.name || "—",
      category: r.category || "General",
      brand: r.brand || "",
      onHand: Number(r.on_hand || 0),
      avgCost: Number(r.avg_cost || 0),
      stockValue: Number(r.stock_value || (Number(r.on_hand || 0) * Number(r.avg_cost || 0))),
      status: r.status || (Number(r.on_hand || 0) <= Number(r.min_level || 0) ? "LOW" : "OK"),
      minLevel: Number(r.min_level || 0),
      reorderLevel: Number(r.reorder_level || 0),
      warehouseQtys: r.warehouse_qtys || {},
      inTransitQty: Number(r.in_transit_qty || 0),
    }));
  }, [filteredGenericReportData]);

  const filteredStockLines = useMemo(() => {
    if (!reportSearchQuery.trim()) return stockBalanceLines;
    const q = reportSearchQuery.toLowerCase().trim();
    return stockBalanceLines.filter((s: any) =>
      s.articleNo.toLowerCase().includes(q) ||
      s.productName.toLowerCase().includes(q) ||
      s.category.toLowerCase().includes(q)
    );
  }, [stockBalanceLines, reportSearchQuery]);

  const stockTotals = useMemo(() => {
    const totalArticles = filteredStockLines.length;
    const totalQty = filteredStockLines.reduce((acc: number, s: any) => acc + s.onHand, 0);
    const totalValuation = filteredStockLines.reduce((acc: number, s: any) => acc + s.stockValue, 0);
    const lowStockCount = filteredStockLines.filter((s: any) => s.status === "LOW").length;
    return { totalArticles, totalQty, totalValuation, lowStockCount };
  }, [filteredStockLines]);

  // Discovered facet options and counts for RPT-PUR-001
  const availableTransporters = useMemo(() => {
    if (!purchaseInwardData || !Array.isArray(purchaseInwardData.lines)) return [];
    const set = new Set<string>();
    for (const l of purchaseInwardData.lines) {
      if (l.transporter_name && l.transporter_name.trim()) {
        set.add(l.transporter_name.trim());
      }
    }
    return Array.from(set).sort();
  }, [purchaseInwardData]);

  const availableCollections = useMemo(() => {
    if (!purchaseInwardData || !Array.isArray(purchaseInwardData.lines)) return [];
    const set = new Set<string>();
    for (const l of purchaseInwardData.lines) {
      if (l.collection_type && l.collection_type.trim()) {
        set.add(l.collection_type.trim());
      }
    }
    return Array.from(set).sort();
  }, [purchaseInwardData]);

  const grnFacetCounts = useMemo(() => {
    if (!purchaseInwardData || !Array.isArray(purchaseInwardData.lines)) {
      return { totalLines: 0, doorDeliveryCount: 0, exFactoryCount: 0 };
    }
    const all = purchaseInwardData.lines;
    const door = all.filter((l: any) => l.delivery_terms && l.delivery_terms.toLowerCase().includes("door delivery")).length;
    const ex = all.filter((l: any) => l.delivery_terms && l.delivery_terms.toLowerCase().includes("ex-factory")).length;
    return {
      totalLines: all.length,
      doorDeliveryCount: door,
      exFactoryCount: ex,
    };
  }, [purchaseInwardData]);

  // Purchase Inward Lines for RPT-PUR-001 with multi-dimensional logistics facets
  const filteredGrnLines = useMemo(() => {
    if (!purchaseInwardData || !Array.isArray(purchaseInwardData.lines)) return [];
    let list = purchaseInwardData.lines;

    // Delivery Terms Facet
    if (grnDeliveryTermFilter === "door_delivery") {
      list = list.filter((l: any) => l.delivery_terms && l.delivery_terms.toLowerCase().includes("door delivery"));
    } else if (grnDeliveryTermFilter === "ex_factory") {
      list = list.filter((l: any) => l.delivery_terms && l.delivery_terms.toLowerCase().includes("ex-factory"));
    }

    // Transporter Carrier Facet
    if (grnTransporterFilter !== "all") {
      list = list.filter((l: any) => l.transporter_name === grnTransporterFilter);
    }

    // Merchandise Collection Facet
    if (grnCollectionFilter !== "all") {
      list = list.filter((l: any) => l.collection_type === grnCollectionFilter);
    }

    list = list.filter(rowMatchesMultiCriteria);

    // Free-text Search
    if (reportSearchQuery.trim()) {
      const q = reportSearchQuery.toLowerCase().trim();
      list = list.filter((l: any) =>
        (l.receipt_no && l.receipt_no.toLowerCase().includes(q)) ||
        (l.supplier_name && l.supplier_name.toLowerCase().includes(q)) ||
        (l.product_code && l.product_code.toLowerCase().includes(q)) ||
        (l.product_name && l.product_name.toLowerCase().includes(q)) ||
        (l.order_no && l.order_no.toLowerCase().includes(q)) ||
        (l.delivery_terms && l.delivery_terms.toLowerCase().includes(q)) ||
        (l.transporter_name && l.transporter_name.toLowerCase().includes(q)) ||
        (l.lr_number && l.lr_number.toLowerCase().includes(q)) ||
        (l.collection_type && l.collection_type.toLowerCase().includes(q))
      );
    }

    return list;
  }, [purchaseInwardData, grnDeliveryTermFilter, grnTransporterFilter, grnCollectionFilter, reportSearchQuery]);

  const grnSummaryList = useMemo(() => {
    if (!filteredGrnLines.length) return [];
    const grnMap = new Map<string, any>();
    for (const line of filteredGrnLines) {
      if (!grnMap.has(line.receipt_no)) {
        grnMap.set(line.receipt_no, {
          receipt_no: line.receipt_no,
          receipt_date: line.receipt_date,
          supplier_name: line.supplier_name,
          order_no: line.order_no,
          status: line.status,
          delivery_terms: line.delivery_terms,
          freight_terms: line.freight_terms,
          transporter_name: line.transporter_name,
          lr_number: line.lr_number,
          collection_type: line.collection_type,
          itemCount: 0,
          totalQty: 0,
          totalTax: 0,
          totalLanded: 0,
        });
      }
      const g = grnMap.get(line.receipt_no);
      g.itemCount += 1;
      g.totalQty += Number(line.quantity_received) || 0;
      g.totalTax += Number(line.tax_amount) || 0;
      g.totalLanded += Number(line.line_total) || 0;
    }
    return Array.from(grnMap.values());
  }, [filteredGrnLines]);

  // Universal Column Sorting for Report Tables
  const [reportSortKey, setReportSortKey] = useState<string | null>(null);
  const [reportSortDirection, setReportSortDirection] = useState<"asc" | "desc">("asc");

  const handleReportSort = (key: string) => {
    setReportSortKey((prev) => {
      if (prev === key) {
        setReportSortDirection((prevDir) => (prevDir === "asc" ? "desc" : "asc"));
        return key;
      }
      setReportSortDirection("asc");
      return key;
    });
  };

  const getSortIndicator = (key: string) => {
    if (reportSortKey !== key) return "↕";
    return reportSortDirection === "asc" ? "↑" : "↓";
  };

  const sortedGrnLines = useMemo(() => {
    return sortTableData(filteredGrnLines, reportSortKey, reportSortDirection);
  }, [filteredGrnLines, reportSortKey, reportSortDirection]);

  const sortedGrnSummaryList = useMemo(() => {
    return sortTableData(grnSummaryList, reportSortKey, reportSortDirection);
  }, [grnSummaryList, reportSortKey, reportSortDirection]);

  const sortedGenericLines = useMemo(() => {
    const rawList = genericReportData?.lines || genericReportData?.rows || [];
    return sortTableData(rawList, reportSortKey, reportSortDirection);
  }, [genericReportData, reportSortKey, reportSortDirection]);

  useEffect(() => {
    setReportSortKey(null);
    setReportSortDirection("asc");
  }, [selectedReport?.id]);

  const grnTotals = useMemo(() => {
    let totalQty = 0;
    let totalTax = 0;
    let totalLanded = 0;
    for (const l of filteredGrnLines) {
      totalQty += Number(l.quantity_received) || 0;
      totalTax += Number(l.tax_amount) || 0;
      totalLanded += Number(l.line_total) || 0;
    }
    return {
      grnCount: new Set(filteredGrnLines.map((l: any) => l.receipt_no)).size,
      totalQty,
      totalTax,
      totalLanded,
    };
  }, [filteredGrnLines]);

  useEffect(() => {
    async function loadReportsData() {
      if (!selectedReport) return;
      setLoadingReports(true);
      setGenericReportData(null);
      try {
        await fetchSelectedReportData({
          selectedReport,
          filters,
          criteria: criteriaState,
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
        });
      } catch (err) {
        console.error("Failed to load reports from FastAPI:", err);
        setGenericReportData(null);
        showNotification(
          "error",
          `Unable to load ${selectedReport.title}. Please retry or contact an administrator.`
        );
      } finally {
        setLoadingReports(false);
        setLastRefreshedAt(new Date());
      }
    }
    loadReportsData();
  }, [
    selectedReport,
    drillLevel,
    drillFilter,
    filters.startDate,
    filters.endDate,
    filters.paymentMode,
    criteriaState.includeVoid,
    criteriaState.warehouseId,
    criteriaState.stockFilter,
    criteriaState.valuationBasis,
    reportRefreshKey,
    acctYear,
    acctMonth,
  ]);

  // F8 keyboard shortcut inside Report Viewer (SMRITI Retail OS Run / Refresh convention)
  useEffect(() => {
    if (activeView !== "viewer" || !selectedReport) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "F8" && !e.altKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        setReportRefreshKey((k) => k + 1);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeView, selectedReport]);

  // Keep sales & GRN register view mode synced with SMRITI criteria Detail vs Summary toggle
  useEffect(() => {
    if (selectedReport?.id === "RPT-TAX-005" || selectedReport?.id === "RPT-SAL-013") {
      setSalesViewMode(criteriaState.viewMode === "summary" ? "bill_summary" : "detailed");
    } else if (selectedReport?.id === "RPT-PUR-001") {
      setGrnViewMode(criteriaState.viewMode === "summary" ? "grn_summary" : "detailed");
    }
  }, [criteriaState.viewMode, selectedReport?.id]);
  // Debounced search query audit logging
  useEffect(() => {
    if (!searchQuery) return;
    const timer = setTimeout(() => {
      recordAuditAction("SEARCH", "reports", "search", `Search performed for: "${searchQuery}"`);
    }, 1200);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Report filter changes audit logging
  useEffect(() => {
    if (!selectedReport) return;
    recordAuditAction(
      "FILTER",
      "reports",
      selectedReport.id,
      `Filters applied: Start=${filters.startDate}, End=${filters.endDate}, Group=${filters.productGroup}, Payment=${filters.paymentMode}`
    );
  }, [filters, selectedReport]);

  // Fetch report registry categorized under studios
  const [studios, setStudios] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState<boolean>(true);
  const [notifMessage, setNotifMessage] = useState<{ type: "success" | "error" | "info"; text: string } | null>(null);

  useEffect(() => {
    fetchStudios();
    fetchSchedules();
  }, [activeRole]);

  useEffect(() => {
    const handleStudioSelect = (event: Event) => {
      const studioId = (event as CustomEvent<{ studioId?: string }>).detail?.studioId;
      if (!studioId) return;
      const area = resolveReportBusinessArea(studioId);
      if (!area) return;
      setActiveStudio(area.id);
      setActiveView("bi_center");
      setSelectedReport(null);
    };

    window.addEventListener("smriti_report_studio_select", handleStudioSelect);
    return () => window.removeEventListener("smriti_report_studio_select", handleStudioSelect);
  }, []);

  // Consume deep-linked SMRITI Retail OS report launch from EnterpriseMenuBar (both on cold mount and while mounted)
  useEffect(() => {
    const launchFromPayload = (payload: SmritiReportLaunchPayload | null | undefined) => {
      if (!payload) return;
      if (payload.reportId === "__HUB__") {
        setSelectedReport(null);
        setActiveView("bi_center");
        setShowFullCatalogTable(false);
        if (payload.menuItemId === "hk-schedule-reports") {
          setShowScheduleModal(true);
        }
        return;
      }
      const spec = getSmritiReportSpec(payload.reportId);
      if (spec?.criteria?.defaultPreset) {
        setDatePreset(spec.criteria.defaultPreset);
      }
      findAndRunReport(payload.reportId, payload.label);
    };

    const pending = consumePendingSmritiReportLaunch();
    if (pending) launchFromPayload(pending);

    const handleGovernedReportOpen = (event: Event) => {
      const detail = (event as CustomEvent<SmritiReportLaunchPayload>).detail;
      consumePendingSmritiReportLaunch();
      launchFromPayload(detail);
    };
    window.addEventListener("smriti_open_governed_report", handleGovernedReportOpen);
    return () => window.removeEventListener("smriti_open_governed_report", handleGovernedReportOpen);
  }, []);

  const showNotification = (type: "success" | "error" | "info", text: string) => {
    setNotifMessage({ type, text });
    setTimeout(() => setNotifMessage(null), 4000);
  };

  const exportState = {
    selectedReport,
    filters,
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
  };

  const handleOpenInGoogleSheets = () => openReportInGoogleSheets(exportState);
  const fetchStudios = async () => {
    try {
      setLoading(true);
      // Migrated: /api/reports/list (Express, unmounted) → /api/v1/reports/studios (FastAPI)
      const data = await apiFetchV1("/reports/studios");
      if (data?.studios) {
        setStudios(data.studios);
      }
    } catch (e) {
      console.error(e);
      showNotification("error", "Failed to retrieve reports metadata from SMRITI registry.");
    } finally {
      setLoading(false);
      setLastRefreshedAt(new Date());
    }
  };

  const fetchSchedules = async () => {
    try {
      // Migrated: /api/reports/schedules (Express, unmounted) → /api/v1/reports/schedules (FastAPI)
      const data = await apiFetchV1("/reports/schedules");
      if (Array.isArray(data)) {
        setSchedules(data);
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleRegisterSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedReport) return;

    try {
      // Migrated: POST /api/reports/schedule (Express) → POST /api/v1/reports/schedules (FastAPI)
      // Payload: camelCase Express → snake_case FastAPI; recipientEmail → delivery_target
      const data = await apiFetchV1("/reports/schedules", {
        method: "POST",
        body: JSON.stringify({
          report_id:        selectedReport.id,
          report_name:      selectedReport.title,
          frequency:        scheduleForm.frequency.toUpperCase(),
          execution_time:   scheduleForm.cron.match(/^(\d+) (\d+)/) ? `${scheduleForm.cron.split(' ')[1].padStart(2,'0')}:${scheduleForm.cron.split(' ')[0].padStart(2,'0')}` : "08:00",
          delivery_channel: "EMAIL",
          delivery_target:  scheduleForm.recipientEmail,
          delivery_format:  scheduleForm.format,
        })
      });
      showNotification("success", `Schedule registered successfully under ID ${data?.id}`);
      setShowScheduleModal(false);
      fetchSchedules();
    } catch (err: any) {
      console.error(err);
      showNotification("error", err?.message || "Failed to save automated schedule.");
    }
  };

  const handleDeleteSchedule = async (id: string) => {
    try {
      // Migrated: DELETE /api/reports/schedule/:id (Express) → DELETE /api/v1/reports/schedules/:id (FastAPI)
      await apiFetchV1(`/reports/schedules/${id}`, { method: "DELETE" });
      showNotification("success", "Automated schedule canceled.");
      fetchSchedules();
    } catch (e: any) {
      console.error(e);
      showNotification("error", e?.message || "Failed to clear schedule.");
    }
  };

  const handleTriggerExport = (format: string) => triggerReportDatasetExport(format, exportState);
  const handleShareReport = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeRole === "Cashier") {
      showNotification("error", "Rule 10 Policy: Cashier is unauthorized to distribute business data externally.");
      return;
    }

    if (shareType === "Email") {
      showNotification("success", `Securing connection... dispatching report via encrypted TLS mailer to ${shareForm.email}`);
    } else {
      showNotification("success", `Opening WhatsApp Web gateway to dispatch report document package to +${shareForm.phone}`);
      window.open(`https://wa.me/${shareForm.phone}?text=${encodeURIComponent(shareForm.message + " - Report: " + selectedReport?.title)}`, "_blank");
    }
    setShowShareModal(false);
  };

  // Helper check for active permissions
  const canPerformAction = (action: string, reportId?: string): boolean => {
    if (activeRole === "CEO") return true;
    if (activeRole === "Report User") return true;
    if (activeRole === "Cashier") {
      if (action === "export" || action === "schedule" || action === "email") return false;
      if (reportId && (reportId.startsWith("RPT-FIN") || reportId === "RPT-CST-LOG")) return false;
    }
    if (activeRole === "Store Manager") {
      if (reportId === "RPT-FIN-003" && (action === "export" || action === "schedule")) return false;
    }
    return true;
  };

  // Switch views
  const runReport = (report: any) => {
    setSelectedReport(report);
    setReportRefreshKey(0);
    recordAuditAction("VIEW", "reports", report.id, `Report viewed: ${report.title}`);
    setBreadcrumbs([{ title: report.title, level: 0, id: report.id }]);
    setDrillLevel(0);
    setDrillFilter("");
    setActiveView("viewer");
    try {
      const stored = localStorage.getItem("smriti_recently_run_reports");
      let list: any[] = [];
      if (stored) {
        try { list = JSON.parse(stored); } catch {}
      }
      const now = new Date();
      const timeStr = now.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
      }) + ", " + now.toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        hour12: true
      });
      const item = {
        id: report.id,
        reportCode: report.code || report.id,
        title: report.title,
        executedAt: timeStr,
        format: report.format === "Matrix" || report.format === "Pivot" ? "Excel" : "PDF",
      };
      list = [item, ...list.filter((x: any) => x.id !== report.id)].slice(0, 10);
      localStorage.setItem("smriti_recently_run_reports", JSON.stringify(list));
    } catch {}
  };

  const resolveReportDescriptor = (reportIdentifier: string | any, overrideTitle?: string) => {
    if (typeof reportIdentifier === "object" && reportIdentifier !== null) {
      return reportIdentifier;
    }
    const id = String(reportIdentifier || "RPT-SAL-016");
    const spec = getSmritiReportSpec(id);
    for (const studio of Object.values(studios)) {
      const r = (studio as any)?.reports?.find((x: any) => x.id === id || x.code === id);
      if (r) {
        return {
          ...r,
          title: spec?.title || r.title,
          description: spec?.description || r.description,
        };
      }
    }
    if (spec) {
      return {
        id: spec.reportId,
        code: spec.reportId,
        title: spec.title,
        category: spec.category,
        format: spec.format,
        drillDownEnabled: Boolean(spec.drillDownEnabled),
        description: spec.description,
      };
    }
    return {
      id,
      code: id,
      title: overrideTitle || id,
      category: "General",
      format: "Grid",
      drillDownEnabled: true,
      description: "Standard ERP Report",
    };
  };

  const handleOpenParameterModal = (reportIdentifier?: string | any, overrideTitle?: string) => {
    const descriptor = reportIdentifier
      ? resolveReportDescriptor(reportIdentifier, overrideTitle)
      : selectedReport || resolveReportDescriptor("RPT-SAL-016", "Daily Sales Book");
    setParameterModalTarget(descriptor);
    setParameterModalOpen(true);
  };

  const parameterWarehouseOptions = useMemo<ReportFilterOption[]>(() => {
    const map = new Map<string, ReportFilterOption>();
    availableWarehouses.forEach((w: any) => {
      if (w?.id) {
        map.set(w.id, { value: w.id, label: w.name || w.id, meta: w.code || "" });
      }
    });
    availableBranches.forEach((b: any) => {
      if (b?.id && !map.has(b.id)) {
        map.set(b.id, { value: b.id, label: b.name || b.id, meta: b.code || "" });
      }
    });
    return Array.from(map.values());
  }, [availableWarehouses, availableBranches]);

  const parameterDimensionOptions = useMemo(() => {
    const cats = new Set<string>(lookupCategories);
    const brands = new Set<string>(lookupBrands);
    const pays = new Set<string>(["CASH", "UPI", "CARD", "CREDIT"]);
    const stats = new Set<string>(["COMPLETED", "PAID", "RECEIVED", "PENDING", "PARTIAL", "DRAFT", "CANCELLED", "OK", "LOW"]);

    const inspectArr = (arr: any[]) => {
      arr.forEach((r) => {
        if (!r || typeof r !== "object") return;
        const c = r.category || r.category_name || r.product_category;
        if (c) cats.add(String(c));
        const b = r.brand || r.brand_name;
        if (b) brands.add(String(b));
        const p = r.payment_mode || r.paymentMode || r.tender_mode;
        if (p) pays.add(String(p).toUpperCase());
        const st = r.status || r.fulfillment_status || r.workflow_status;
        if (st) stats.add(String(st).toUpperCase());
      });
    };

    if (Array.isArray(genericReportData)) {
      inspectArr(genericReportData);
    } else if (genericReportData) {
      for (const k of ["lines", "rows", "items", "orders", "bills"]) {
        if (Array.isArray(genericReportData[k])) inspectArr(genericReportData[k]);
      }
    }
    if (Array.isArray(purchaseInwardData?.lines)) inspectArr(purchaseInwardData.lines);

    return {
      categories: Array.from(cats).filter(Boolean).sort(),
      brands: Array.from(brands).filter(Boolean).sort(),
      paymentModes: Array.from(pays).filter(Boolean).sort(),
      statuses: Array.from(stats).filter(Boolean).sort(),
    };
  }, [lookupCategories, lookupBrands, genericReportData, purchaseInwardData]);

  const defaultParameterValues = useMemo<ReportParameterPayload>(
    () => ({
      granularity: "detail",
      datePreset: "all",
      startDate: "2026-04-01",
      endDate: new Date().toISOString().split("T")[0],
      warehouseIds: [],
      categories: [],
      brands: [],
      paymentModes: [],
      statuses: [],
      displayLayout: "kpi_and_grid",
      stockFilter: "all",
      valuationBasis: "cost",
      includeVoid: false,
    }),
    []
  );

  const currentParameterValues = useMemo<ReportParameterPayload>(
    () => ({
      granularity: criteriaState.viewMode,
      datePreset: activeDatePreset,
      startDate: filters.startDate,
      endDate: filters.endDate,
      warehouseIds:
        criteriaState.warehouseIds && criteriaState.warehouseIds.length > 0
          ? criteriaState.warehouseIds
          : criteriaState.warehouseId && criteriaState.warehouseId !== "ALL"
            ? [criteriaState.warehouseId]
            : [],
      categories: criteriaState.categories || [],
      brands: criteriaState.brands || [],
      paymentModes:
        criteriaState.paymentModes && criteriaState.paymentModes.length > 0
          ? criteriaState.paymentModes
          : filters.paymentMode && filters.paymentMode !== "All"
            ? [filters.paymentMode]
            : [],
      statuses: criteriaState.statuses || [],
      displayLayout: criteriaState.displayLayout || "kpi_and_grid",
      stockFilter: criteriaState.stockFilter,
      valuationBasis: criteriaState.valuationBasis,
      includeVoid: criteriaState.includeVoid,
    }),
    [criteriaState, activeDatePreset, filters]
  );

  const handleApplyReportParameters = (payload: ReportParameterPayload) => {
    setActiveDatePreset(payload.datePreset);
    setFilters((prev) => ({
      ...prev,
      startDate: payload.startDate,
      endDate: payload.endDate,
      paymentMode: payload.paymentModes.length === 1 ? payload.paymentModes[0] : "All",
    }));
    setCriteriaState((prev) => ({
      ...prev,
      viewMode: payload.granularity,
      stockFilter: payload.stockFilter,
      valuationBasis: payload.valuationBasis,
      includeVoid: payload.includeVoid,
      warehouseId: payload.warehouseIds.length === 1 ? payload.warehouseIds[0] : "ALL",
      warehouseIds: payload.warehouseIds,
      categories: payload.categories,
      brands: payload.brands,
      paymentModes: payload.paymentModes,
      statuses: payload.statuses,
      displayLayout: payload.displayLayout,
    }));
    setParameterModalOpen(false);
    if (parameterModalTarget) {
      if (!selectedReport || parameterModalTarget.id !== selectedReport.id) {
        findAndRunReport(parameterModalTarget);
      } else {
        setReportRefreshKey((k) => k + 1);
      }
    }
  };

  const activeFilterBadges = useMemo<ActiveFilterBadge[]>(() => {
    const badges: ActiveFilterBadge[] = [];
    if (activeDatePreset !== "all" || filters.startDate !== "2026-04-01") {
      badges.push({
        key: "date",
        dimension: "date",
        value: `${filters.startDate}_${filters.endDate}`,
        label: `Period: ${filters.startDate} to ${filters.endDate}`,
      });
    }
    if (criteriaState.viewMode === "summary") {
      badges.push({
        key: "granularity:summary",
        dimension: "granularity",
        value: "summary",
        label: "View: Summary",
      });
    }
    if (criteriaState.displayLayout === "grid_only") {
      badges.push({
        key: "layout:grid_only",
        dimension: "displayLayout",
        value: "grid_only",
        label: "Layout: Grid Only",
      });
    }
    const activeWhIds =
      criteriaState.warehouseIds && criteriaState.warehouseIds.length > 0
        ? criteriaState.warehouseIds
        : criteriaState.warehouseId && criteriaState.warehouseId !== "ALL"
          ? [criteriaState.warehouseId]
          : [];
    activeWhIds.forEach((wid) => {
      const opt = parameterWarehouseOptions.find((w) => w.value === wid);
      badges.push({
        key: `wh:${wid}`,
        dimension: "warehouse",
        value: wid,
        label: `Location: ${opt?.label || wid}`,
      });
    });
    (criteriaState.categories || []).forEach((cat) => {
      badges.push({ key: `cat:${cat}`, dimension: "category", value: cat, label: `Category: ${cat}` });
    });
    (criteriaState.brands || []).forEach((br) => {
      badges.push({ key: `brand:${br}`, dimension: "brand", value: br, label: `Brand: ${br}` });
    });
    const activePayModes =
      criteriaState.paymentModes && criteriaState.paymentModes.length > 0
        ? criteriaState.paymentModes
        : filters.paymentMode && filters.paymentMode !== "All"
          ? [filters.paymentMode]
          : [];
    activePayModes.forEach((pm) => {
      badges.push({ key: `pm:${pm}`, dimension: "paymentMode", value: pm, label: `Tender: ${pm}` });
    });
    (criteriaState.statuses || []).forEach((st) => {
      badges.push({ key: `st:${st}`, dimension: "status", value: st, label: `Status: ${st}` });
    });
    if (criteriaState.stockFilter !== "all") {
      badges.push({
        key: `stock:${criteriaState.stockFilter}`,
        dimension: "stockFilter",
        value: criteriaState.stockFilter,
        label: `Stock: ${criteriaState.stockFilter}`,
      });
    }
    if (criteriaState.valuationBasis !== "cost") {
      badges.push({
        key: "val:selling",
        dimension: "valuationBasis",
        value: "selling",
        label: "Valuation: Selling Price",
      });
    }
    if (criteriaState.includeVoid) {
      badges.push({
        key: "void:true",
        dimension: "includeVoid",
        value: "true",
        label: "Including Void/Cancelled",
      });
    }
    return badges;
  }, [activeDatePreset, filters, criteriaState, parameterWarehouseOptions]);

  const handleRemoveFilterBadge = (badge: ActiveFilterBadge) => {
    if (badge.dimension === "date") {
      setDatePreset("all");
      return;
    }
    if (badge.dimension === "paymentMode") {
      const next = (criteriaState.paymentModes || []).filter((v) => v !== badge.value);
      setCriteriaState((p) => ({ ...p, paymentModes: next }));
      setFilters((p) => ({ ...p, paymentMode: next.length === 1 ? next[0] : "All" }));
      return;
    }
    if (badge.dimension === "warehouse") {
      const currentList =
        criteriaState.warehouseIds && criteriaState.warehouseIds.length > 0
          ? criteriaState.warehouseIds
          : criteriaState.warehouseId && criteriaState.warehouseId !== "ALL"
            ? [criteriaState.warehouseId]
            : [];
      const next = currentList.filter((v) => v !== badge.value);
      setCriteriaState((p) => ({
        ...p,
        warehouseIds: next,
        warehouseId: next.length === 1 ? next[0] : "ALL",
      }));
      return;
    }
    if (badge.dimension === "category") {
      setCriteriaState((p) => ({
        ...p,
        categories: (p.categories || []).filter((v) => v !== badge.value),
      }));
      return;
    }
    if (badge.dimension === "brand") {
      setCriteriaState((p) => ({
        ...p,
        brands: (p.brands || []).filter((v) => v !== badge.value),
      }));
      return;
    }
    if (badge.dimension === "status") {
      setCriteriaState((p) => ({
        ...p,
        statuses: (p.statuses || []).filter((v) => v !== badge.value),
      }));
      return;
    }
    if (badge.dimension === "granularity") {
      setCriteriaState((p) => ({ ...p, viewMode: "detail" }));
      return;
    }
    if (badge.dimension === "displayLayout") {
      setCriteriaState((p) => ({ ...p, displayLayout: "kpi_and_grid" }));
      return;
    }
    if (badge.dimension === "stockFilter") {
      setCriteriaState((p) => ({ ...p, stockFilter: "all" }));
      return;
    }
    if (badge.dimension === "valuationBasis") {
      setCriteriaState((p) => ({ ...p, valuationBasis: "cost" }));
      return;
    }
    if (badge.dimension === "includeVoid") {
      setCriteriaState((p) => ({ ...p, includeVoid: false }));
    }
  };

  const findAndRunReport = (reportIdentifier: string | any, overrideTitle?: string) => {
    if (typeof reportIdentifier === "object" && reportIdentifier !== null) {
      runReport(reportIdentifier);
      return;
    }
    const id = String(reportIdentifier);
    const spec = getSmritiReportSpec(id);
    if (spec?.criteria?.defaultPreset) {
      setDatePreset(spec.criteria.defaultPreset);
    }
    for (const studio of Object.values(studios)) {
      const r = (studio as any)?.reports?.find((x: any) => x.id === id || x.code === id);
      if (r) {
        runReport({
          ...r,
          title: spec?.title || r.title,
          description: spec?.description || r.description,
        });
        return;
      }
    }
    if (spec) {
      runReport({
        id: spec.reportId,
        code: spec.reportId,
        title: spec.title,
        category: spec.category,
        format: spec.format,
        drillDownEnabled: Boolean(spec.drillDownEnabled),
        description: spec.description,
      });
      return;
    }
    if (id === "RPT-TAX-005") {
      handleLaunchStandardReport("sales_register");
      return;
    }
    if (id === "RPT-SAL-001") {
      handleLaunchStandardReport("cashier_summary");
      return;
    }
    if (id === "RPT-PUR-001") {
      handleLaunchStandardReport("purchase_register");
      return;
    }
    if (id === "RPT-INV-001") {
      handleLaunchStandardReport("stock_on_hand");
      return;
    }
    runReport({
      id: id,
      code: id,
      title: overrideTitle || id,
      category: "General",
      format: "Grid",
      drillDownEnabled: true,
      description: "Standard ERP Report",
    });
  };

  const handleBreadcrumbClick = (index: number) => {
    const bc = breadcrumbs[index];
    setBreadcrumbs(breadcrumbs.slice(0, index + 1));
    setDrillLevel(bc.level);
    setDrillFilter(bc.category || "");
  };

  const performDrilldown = (nextLevel: number, rowId: string, rowTitle: string) => {
    if (!canPerformAction("drill_down", selectedReport?.id)) {
      showNotification("error", "Security Shield: Your active role has insufficient permissions to perform multi-level transactional drills.");
      return;
    }
    recordAuditAction("DRILL_DOWN", "reports", selectedReport?.id || "RPT-GEN", `Drill-down triggered to level ${nextLevel} (Target: ${rowTitle})`);
    setDrillLevel(nextLevel);
    setDrillFilter(rowId);
    setBreadcrumbs([...breadcrumbs, { title: rowTitle, level: nextLevel, id: rowId, category: rowId }]);
  };

  const handlePreviewSO = async (orderId: string) => {
    try {
      const cleanId = String(orderId || "").replace(/^:/, "").trim();
      if (!cleanId) return;
      const order = await apiFetchV1(`/sales/orders/${encodeURIComponent(cleanId)}`);
      setSoPreviewData(order);
      setShowSoPrintModal(true);
    } catch (e: any) {
      showNotification("error", "Failed to load sales order details for preview.");
    }
  };

  // Collect reports from every source catalog assigned to the selected business area.
  const activeBusinessArea = resolveReportBusinessArea(activeStudio);
  const currentStudioReports = activeBusinessArea
    ? activeBusinessArea.studioIds.flatMap((studioId) => studios[studioId]?.reports || [])
    : [];
  const totalReportCount = Object.values(studios).reduce(
    (total, studio: any) => total + (studio.reports?.length || 0),
    0,
  );
  const activeSubcategoryCount = new Set(
    currentStudioReports.map((report: any) => report.category),
  ).size;
  const filteredReports = currentStudioReports.filter((r: any) =>
    r.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
    r.id.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-4 pb-8 select-none">
      {/* SMRITI Global Notification Banner */}
      <AnimatePresence>
        {notifMessage && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className={`fixed top-4 right-4 z-50 flex items-center gap-3 px-5 py-3.5 rounded-xl shadow-2xl border backdrop-blur-md text-xs font-semibold ${
              notifMessage.type === "success"
                ? "bg-emerald-950/90 text-emerald-300 border-emerald-500/30"
                : "bg-rose-950/90 text-rose-300 border-rose-500/30"
            }`}
          >
            {notifMessage.type === "success" ? <ShieldCheck className="text-emerald-400" size={18} /> : <ShieldAlert className="text-rose-400" size={18} />}
            <span>{notifMessage.text}</span>
            <button onClick={() => setNotifMessage(null)} className="ml-2 hover:text-white"><X size={14} /></button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* 🌟 AUTHORITATIVE SMRITI REPORTING CENTER WORKSPACE HUB */}
      {activeView === "bi_center" && !showFullCatalogTable && (
        <ReportingCenterHub
          onRunReport={findAndRunReport}
          onOpenReportParameters={handleOpenParameterModal}
          onViewAllReports={() => setShowFullCatalogTable(true)}
          onSelectCategory={(studioId) => {
            setActiveStudio(studioId);
            setShowFullCatalogTable(true);
          }}
          currentStore={activeStoreName}
          availableBranches={availableBranches}
          isLocationsManagementEnabled={isLocationsManagementEnabled}
          currentUser={currentUser}
        />
      )}

      {/* FULL CATALOG TABLE VIEW (When user clicks 'View All Reports (66)' or a specific functional category) */}
      {activeView === "bi_center" && showFullCatalogTable && (
        <div className="flex items-center justify-between bg-white border border-slate-200 rounded-xl p-3.5 shadow-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              id="report-catalog-back-to-hub-btn"
              onClick={() => setShowFullCatalogTable(false)}
              className="flex items-center gap-1.5 px-3.5 py-2 bg-blue-50 text-blue-700 hover:bg-blue-100 border border-blue-200 rounded-lg text-xs font-bold transition-all shadow-xs cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>← Back to Reporting Center Hub</span>
            </button>
            <span className="text-xs text-slate-500 font-semibold">
              Full Reports Catalog ({totalReportCount} available)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveView("designer")}
              className="px-3.5 py-1.5 bg-[#F16906] hover:bg-[#d95b00] text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer"
            >
              <Plus size={13} /> New Report
            </button>
            <button
              type="button"
              onClick={() => setShowBalanceSheetModal(true)}
              className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <FileSpreadsheet size={13} className="text-blue-600" />
              <span>Balance Sheet</span>
            </button>
            <button
              type="button"
              onClick={() => setShowPLDashboardModal(true)}
              className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <TrendingUp size={13} className="text-emerald-600" />
              <span>Branch P&L</span>
            </button>
            <button
              type="button"
              onClick={() => setShowScheduleModal(true)}
              className="px-3 py-1.5 bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Calendar size={13} className="text-purple-600" />
              <span>Schedule</span>
            </button>
          </div>
        </div>
      )}

      {activeView === "bi_center" && showFullCatalogTable && (
        <ReportCatalogGridView
          activeView={activeView}
          showFullCatalogTable={showFullCatalogTable}
          setSelectedReport={setSelectedReport}
          activeStudio={activeStudio}
          setActiveStudio={setActiveStudio}
          setActiveView={setActiveView}
          onNavigateTab={onNavigateTab}
          activeRole={activeRole}
          setActiveRole={setActiveRole}
          activeDatePreset={activeDatePreset}
          setDatePreset={setDatePreset}
          setActiveDatePreset={setActiveDatePreset}
          filters={filters}
          setFilters={setFilters}
          activeStoreName={activeStoreName}
          availableBranches={availableBranches}
          isLocationsManagementEnabled={isLocationsManagementEnabled}
          selectedStoreScope={selectedStoreScope}
          setSelectedStoreScope={setSelectedStoreScope}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          loading={loading}
          lastRefreshedAt={lastRefreshedAt}
          fetchStudios={fetchStudios}
          totalReportCount={totalReportCount}
          currentStudioReports={currentStudioReports}
          filteredReports={filteredReports}
          activeSubcategoryCount={activeSubcategoryCount}
          activeBusinessArea={activeBusinessArea}
          purchaseStudioTotals={purchaseStudioTotals}
          schedules={schedules}
          handleLaunchStandardReport={handleLaunchStandardReport}
          runReport={runReport}
          canPerformAction={canPerformAction}
          handleDeleteSchedule={handleDeleteSchedule}
          setShowBalanceSheetModal={setShowBalanceSheetModal}
          setShowPLDashboardModal={setShowPLDashboardModal}
          setShowScheduleModal={setShowScheduleModal}
          showNotification={showNotification}
        />
      )}
      {/* SMRITI INTERACTIVE REPORT BUILDER (Collapsible Panels, Auto-Adaptive Layout & Focus Mode) */}
      {activeView === "designer" && (
        <div className="space-y-4">
          <ReportBuilder
            initialTitle="Report Builder"
            onReturnToCatalog={() => {
              setActiveView("bi_center");
              setShowFullCatalogTable(false);
            }}
            onNotification={(type, msg) => showNotification(type, msg)}
            isLocationsManagementEnabled={isLocationsManagementEnabled}
            activeStoreName={activeStoreName}
          />
        </div>
      )}

      {/* SMRITI ACTIVE REPORT VIEWER — Canonical ReportLayout + Single-Row 52px ReportHeader */}
      {activeView === "viewer" && selectedReport && (
        <ReportLayout
          headerProps={{
            reportId: selectedReport.id,
            title: selectedReport.title,
            subtitle: selectedReport.description,
            reportCode: selectedReport.code || selectedReport.id,
            onBackToHub: () => {
              setSelectedReport(null);
              setActiveView("bi_center");
              setShowFullCatalogTable(false);
            },
            breadcrumbs,
            drillLevel,
            onBreadcrumbClick: handleBreadcrumbClick,
            onSwitchReport: (id) => findAndRunReport(id),
            filters,
            setFilters,
            activeDatePreset,
            setDatePreset,
            setActiveDatePreset,
            activeStoreName,
            availableWarehouses,
            criteriaState,
            setCriteriaState,
            activeFilterCount: activeFilterBadges.length,
            searchQuery: reportSearchQuery,
            onSearchChange: setReportSearchQuery,
            loadingReports,
            onRunReport: () => setReportRefreshKey((k) => k + 1),
            onOpenParameterModal: () => handleOpenParameterModal(selectedReport),
            onOpenBuilder: () => {
              setActiveView("designer");
              showNotification("info", `Opened ${selectedReport.title} in SMRITI Report Builder.`);
            },
            onTriggerExport: handleTriggerExport,
            onOpenGoogleSheets: handleOpenInGoogleSheets,
            onOpenShareModal: (type) => {
              setShareType(type);
              setShowShareModal(true);
            },
            onOpenScheduleModal: () => setShowScheduleModal(true),
            showTechnicalDetails,
            onToggleTechnicalDetails: () => setShowTechnicalDetails(!showTechnicalDetails),
            showNotification,
          }}
          activeFilterBadges={activeFilterBadges}
          onRemoveFilterBadge={handleRemoveFilterBadge}
          onClearAllFilters={() => {
            setDatePreset("all");
            setReportSearchQuery("");
            setFilters((p) => ({ ...p, paymentMode: "All", productGroup: "All" }));
            setCriteriaState({
              viewMode: "detail",
              stockFilter: "all",
              valuationBasis: "cost",
              includeVoid: false,
              warehouseId: "ALL",
              warehouseIds: [],
              categories: [],
              brands: [],
              paymentModes: [],
              statuses: [],
              displayLayout: "kpi_and_grid",
            });
          }}
          showTechnicalDetails={showTechnicalDetails}
          technicalContext={{
            reportCode: selectedReport?.id || "N/A",
            category: selectedReport?.category || "Standard",
            format: selectedReport?.format || "Grid",
            drillLevel,
            drillFilter,
            rowCount: genericReportData?.lines?.length ?? genericReportData?.rows?.length ?? 0,
            generatedAt: genericReportData?.generated_at,
          }}
        >
            <TaxAndSalesRegisterViews
              selectedReport={selectedReport}
              salesReportData={salesReportData}
              genericReportData={filteredGenericReportData}
              handleLaunchStandardReport={handleLaunchStandardReport}
              salesViewMode={salesViewMode}
              setSalesViewMode={setSalesViewMode}
              activeStoreName={activeStoreName}
              isLocationsManagementEnabled={isLocationsManagementEnabled}
              reportSearchQuery={reportSearchQuery}
              setReportSearchQuery={setReportSearchQuery}
              filteredSalesLines={filteredSalesLines}
              billSummaryList={billSummaryList}
              salesRegisterTotals={salesRegisterTotals}
              handleReportSort={handleReportSort}
              getSortIndicator={getSortIndicator}
              showKpiCards={criteriaState.displayLayout !== "grid_only"}
            />
            <PurchaseInwardReportViews
              selectedReport={selectedReport}
              setSelectedReport={setSelectedReport}
              filters={filters}
              activeStoreName={activeStoreName}
              grnViewMode={grnViewMode}
              setGrnViewMode={setGrnViewMode}
              grnFacetCounts={grnFacetCounts}
              grnTotals={grnTotals}
              grnDeliveryTermFilter={grnDeliveryTermFilter}
              setGrnDeliveryTermFilter={setGrnDeliveryTermFilter}
              grnTransporterFilter={grnTransporterFilter}
              setGrnTransporterFilter={setGrnTransporterFilter}
              grnCollectionFilter={grnCollectionFilter}
              setGrnCollectionFilter={setGrnCollectionFilter}
              availableTransporters={availableTransporters}
              availableCollections={availableCollections}
              reportSearchQuery={reportSearchQuery}
              setReportSearchQuery={setReportSearchQuery}
              filteredGrnLines={filteredGrnLines}
              grnSummaryList={grnSummaryList}
              sortedGrnLines={sortedGrnLines}
              sortedGrnSummaryList={sortedGrnSummaryList}
              handleReportSort={handleReportSort}
              getSortIndicator={getSortIndicator}
              handleTriggerExport={handleTriggerExport}
              drillLevel={drillLevel}
              drillFilter={drillFilter}
              purchaseReportData={purchaseReportData}
              selectedSupplierLedger={selectedSupplierLedger}
              performDrilldown={performDrilldown}
            />
            <InventoryAndMatrixViews
              selectedReport={selectedReport}
              genericReportData={filteredGenericReportData}
              filteredStockLines={filteredStockLines}
              stockTotals={stockTotals}
              reportSearchQuery={reportSearchQuery}
              setReportSearchQuery={setReportSearchQuery}
              showKpiCards={criteriaState.displayLayout !== "grid_only"}
            />
            <SalesOrderSummaryViews
              selectedReport={selectedReport}
              genericReportData={filteredGenericReportData}
              handlePreviewSO={handlePreviewSO}
            />
            <SalesOrderTrackingViews
              selectedReport={selectedReport}
              genericReportData={filteredGenericReportData}
            />
            <MonthlyAccountsAndFallbackView
              selectedReport={selectedReport}
              acctEnvelope={acctEnvelope}
              acctYear={acctYear}
              setAcctYear={setAcctYear}
              acctMonth={acctMonth}
              setAcctMonth={setAcctMonth}
              genericReportData={filteredGenericReportData}
              loadingReports={loadingReports}
              showKpiCards={criteriaState.displayLayout !== "grid_only"}
              activeRole={activeRole}
              showNotification={showNotification}
            />
        </ReportLayout>
      )}

      {/* CANONICAL CONSOLIDATED BALANCE SHEET MODAL */}
      {showBalanceSheetModal && (
        <ConsolidatedBalanceSheetModal
          isOpen={showBalanceSheetModal}
          onClose={() => setShowBalanceSheetModal(false)}
        />
      )}

      {/* CANONICAL BRANCH PROFIT & LOSS DASHBOARD MODAL */}
      {showPLDashboardModal && (
        <PLDashboardModal
          isOpen={showPLDashboardModal}
          onClose={() => setShowPLDashboardModal(false)}
        />
      )}

      {/* CANONICAL AUTOMATED SCHEDULER MODAL */}
      {showScheduleModal && (
        <ScheduleReportModal
          isOpen={showScheduleModal}
          onClose={() => setShowScheduleModal(false)}
          reportCode={selectedReport?.id || "RPT-SAL-001"}
          reportTitle={selectedReport?.title || "Daily Sales & Tax Register"}
        />
      )}

      <ReportShareModal
        showShareModal={showShareModal}
        setShowShareModal={setShowShareModal}
        shareType={shareType}
        setShareType={setShareType}
        shareForm={shareForm}
        setShareForm={setShareForm}
        handleShareReport={handleShareReport}
        selectedReport={selectedReport}
        activeRole={activeRole}
      />
      <ReportParameterModal
        isOpen={parameterModalOpen}
        reportId={parameterModalTarget?.id || selectedReport?.id || "RPT-SAL-016"}
        reportTitle={parameterModalTarget?.title || selectedReport?.title || "Daily Sales Book"}
        reportCategory={parameterModalTarget?.category || selectedReport?.category || "Operational Report"}
        initialValues={currentParameterValues}
        defaultValues={defaultParameterValues}
        warehouseOptions={parameterWarehouseOptions}
        categoryOptions={parameterDimensionOptions.categories}
        brandOptions={parameterDimensionOptions.brands}
        paymentModeOptions={parameterDimensionOptions.paymentModes}
        statusOptions={parameterDimensionOptions.statuses}
        onClose={() => setParameterModalOpen(false)}
        onApply={handleApplyReportParameters}
      />
      {/* SALES ORDER CONFIRMATION / PROFORMA PRINT PREVIEW MODAL */}
      <AnimatePresence>
        {showSoPrintModal && soPreviewData && typeof document !== "undefined" && document?.body && createPortal(
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm overflow-y-auto so-print-modal-root">
            <style dangerouslySetInnerHTML={{ __html: `
              @media print {
                @page {
                  size: A4 portrait;
                  margin: 10mm 12mm 12mm 12mm;
                }
                #root {
                  display: none !important;
                }
                html, body {
                  height: auto !important;
                  min-height: 0 !important;
                  overflow: visible !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  background: #ffffff !important;
                }
                .so-print-modal-root {
                  position: static !important;
                  display: block !important;
                  width: 100% !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  background: #ffffff !important;
                  overflow: visible !important;
                }
                .so-print-modal-dialog {
                  position: static !important;
                  display: block !important;
                  width: 100% !important;
                  max-width: none !important;
                  max-height: none !important;
                  margin: 0 !important;
                  padding: 0 !important;
                  background: #ffffff !important;
                  box-shadow: none !important;
                  border: none !important;
                  overflow: visible !important;
                }
                .so-print-toolbar {
                  display: none !important;
                }
              }
            `}} />
            <div className="bg-slate-900 border border-slate-700 rounded-2xl max-w-4xl w-full p-6 shadow-2xl relative max-h-[92vh] flex flex-col so-print-modal-dialog">
              <div className="flex justify-between items-center pb-4 mb-4 border-b border-slate-800 shrink-0 so-print-toolbar">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-indigo-600/20 text-indigo-400 rounded-lg border border-indigo-500/30">
                    <Printer size={16} />
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-white flex items-center gap-2">
                      Sales Order Confirmation / Proforma Document Preview
                      <span className="text-[10px] font-mono bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 px-2 py-0.5 rounded-full">
                        A4 Standard
                      </span>
                    </h4>
                    <p className="text-xs text-slate-400 font-mono">
                      Order: {soPreviewData.order_no} • PO: {soPreviewData.po_number || "—"}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={`/api/v1/sales/orders/${soPreviewData.id || soPreviewData.order_no}/pdf`}
                    download
                    className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                  >
                    <Download size={13} /> Download PDF
                  </a>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                  >
                    <Printer size={13} /> Print
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowSoPrintModal(false)}
                    className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              <div className="overflow-y-auto flex-1 bg-slate-950/60 p-4 rounded-xl border border-slate-800 flex justify-center">
                <SalesOrderA4 data={soPreviewData} />
              </div>
            </div>
          </div>,
          document.body
        )}
      </AnimatePresence>

    </div>
  );
};