/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 8.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Canonical SMRITI Retail OS Report Catalog, Menu Deep-Link & Criteria Spec
 */

export type SmritiReportGroup =
  | "Sales"
  | "Stock"
  | "Stock Registers"
  | "Cash"
  | "Purchase"
  | "Tax & Compliance"
  | "Customer Offtake"
  | "MIS & Margin"
  | "Wholesale Orders";

export interface SmritiReportCriteriaCapabilities {
  supportsDateRange: boolean;
  defaultPreset?: "today" | "yesterday" | "week" | "month" | "all";
  supportsViewMode?: boolean;
  viewModeLabels?: { detail: string; summary: string };
  supportsStockFilter?: boolean;
  supportsValuationBasis?: boolean;
  supportsIncludeVoid?: boolean;
  supportsPaymentMode?: boolean;
  supportsLocationScope?: boolean;
  supportsSortBy?: boolean;
}

export interface SmritiReportSpec {
  reportId: string;
  title: string;
  reportGroup: SmritiReportGroup;
  menuPath: string;
  description: string;
  category: string;
  format: "Grid" | "Matrix" | "Pivot";
  studioId: string;
  drillDownEnabled?: boolean;
  criteria: SmritiReportCriteriaCapabilities;
}

const DEFAULT_SALES_CRITERIA: SmritiReportCriteriaCapabilities = {
  supportsDateRange: true,
  defaultPreset: "month",
  supportsViewMode: true,
  viewModeLabels: { detail: "Detailed", summary: "Summary" },
  supportsIncludeVoid: true,
  supportsPaymentMode: true,
  supportsLocationScope: true,
  supportsSortBy: true,
};

const DEFAULT_STOCK_CRITERIA: SmritiReportCriteriaCapabilities = {
  supportsDateRange: false,
  defaultPreset: "today",
  supportsViewMode: true,
  viewModeLabels: { detail: "Godown Matrix", summary: "Summary Only" },
  supportsStockFilter: true,
  supportsValuationBasis: true,
  supportsLocationScope: true,
  supportsSortBy: true,
};

const DEFAULT_LEDGER_CRITERIA: SmritiReportCriteriaCapabilities = {
  supportsDateRange: true,
  defaultPreset: "month",
  supportsLocationScope: true,
  supportsSortBy: true,
};

export const SMRITI_REPORT_SPECS: Record<string, SmritiReportSpec> = {
  // ── SALES REPORTS (Reports > Sales) ─────────────────────────────────────────
  "RPT-SAL-016": {
    reportId: "RPT-SAL-016",
    title: "Daily Sales Book",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Daily Sales Book",
    description: "Sales grouped by Category & Brand (and optional Date-wise breakup) with Gross, Discount, Tax & Net Sales.",
    category: "Sales Summary",
    format: "Grid",
    studioId: "sales_studio",
    drillDownEnabled: true,
    criteria: {
      supportsDateRange: true,
      defaultPreset: "today",
      supportsViewMode: true,
      viewModeLabels: { detail: "Date + Category Breakup", summary: "Category / Brand Summary" },
      supportsIncludeVoid: false,
      supportsPaymentMode: true,
      supportsLocationScope: true,
      supportsSortBy: true,
    },
  },
  "RPT-TAX-002": {
    reportId: "RPT-TAX-002",
    title: "Bill-wise Sales",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Bill-wise Sales",
    description: "Every invoice with customer, bill value, GST tax, deductions, discounts, and tender modes.",
    category: "Sales Detail",
    format: "Grid",
    studioId: "sales_studio",
    drillDownEnabled: true,
    criteria: DEFAULT_SALES_CRITERIA,
  },
  "RPT-TAX-003": {
    reportId: "RPT-TAX-003",
    title: "Item-wise Sales",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Item-wise Sales",
    description: "Consolidated sales quantity, discount, tax, and net value per item across all bills in the period.",
    category: "Product",
    format: "Pivot",
    studioId: "sales_studio",
    drillDownEnabled: true,
    criteria: { ...DEFAULT_SALES_CRITERIA, supportsPaymentMode: false },
  },
  "RPT-TAX-001": {
    reportId: "RPT-TAX-001",
    title: "Tax Register (Sales / GST)",
    reportGroup: "Tax & Compliance",
    menuPath: "Reports > Sales > Tax Register",
    description: "Bill-wise and tax-slab GST (CGST, SGST, IGST) summary and audit register.",
    category: "Tax",
    format: "Grid",
    studioId: "tax_studio",
    criteria: {
      supportsDateRange: true,
      defaultPreset: "month",
      supportsViewMode: true,
      viewModeLabels: { detail: "Bill-wise Detail", summary: "Tax Slab Summary" },
      supportsLocationScope: true,
    },
  },
  "RPT-TAX-005": {
    reportId: "RPT-TAX-005",
    title: "Bill-wise Items Detail",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Bill-wise Items",
    description: "Line-item sales register with Invoice No, Article, Barcode, Size, Qty, Rate, Discount, GST & Net.",
    category: "Sales Detail",
    format: "Grid",
    studioId: "sales_studio",
    drillDownEnabled: true,
    criteria: {
      ...DEFAULT_SALES_CRITERIA,
      viewModeLabels: { detail: "Detailed Line Items", summary: "Bill-wise Summary" },
    },
  },
  "RPT-OPS-001": {
    reportId: "RPT-OPS-001",
    title: "Discount Given",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Discount Given",
    description: "Line and bill-level discounts authorized across cashiers, items, and dates.",
    category: "Operations",
    format: "Grid",
    studioId: "sales_studio",
    drillDownEnabled: true,
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-SAL-006": {
    reportId: "RPT-SAL-006",
    title: "Top Selling Items",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Top Selling Items",
    description: "Best-performing items ranked by sold quantity, net revenue, and invoice frequency.",
    category: "Product Analysis",
    format: "Pivot",
    studioId: "sales_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-SAL-008": {
    reportId: "RPT-SAL-008",
    title: "Salesperson Sales",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Salesperson Sales",
    description: "Bill-by-bill invoice register attributed to each salesperson with discounts and net value.",
    category: "Staff Analysis",
    format: "Grid",
    studioId: "sales_studio",
    drillDownEnabled: true,
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-TAX-004": {
    reportId: "RPT-TAX-004",
    title: "Cancelled Bills",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Cancelled Bills",
    description: "All voided / cancelled invoices with timestamp, reason, and authorizing user.",
    category: "Audit",
    format: "Grid",
    studioId: "tax_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-SAL-010": {
    reportId: "RPT-SAL-010",
    title: "Returned Bills",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Returned Bills",
    description: "Credit notes and sales return bills linked to original invoices and refund modes.",
    category: "Returns",
    format: "Grid",
    studioId: "sales_studio",
    drillDownEnabled: true,
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-SAL-014": {
    reportId: "RPT-SAL-014",
    title: "Attribute + Size wise Sales",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Attribute + Size wise",
    description: "Sales matrix across product attributes, colors, and sizes.",
    category: "Product Analysis",
    format: "Matrix",
    studioId: "sales_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-SAL-007": {
    reportId: "RPT-SAL-007",
    title: "Day-wise Sales Summary",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Day-wise Sales Summary",
    description: "Day-by-day totals of bill count, units sold, gross value, discounts, tax, and net collections.",
    category: "Sales Summary",
    format: "Grid",
    studioId: "sales_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-SAL-015": {
    reportId: "RPT-SAL-015",
    title: "Item-wise Sales Returns",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Item-wise Sales Returns",
    description: "Returned quantity, refund value, and return reasons summarized per SKU.",
    category: "Returns",
    format: "Grid",
    studioId: "sales_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-SAL-009": {
    reportId: "RPT-SAL-009",
    title: "Salesperson Summary",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Salesperson Summary",
    description: "Consolidated totals per salesperson: invoice count, qty, gross sales, discount, and net sales.",
    category: "Staff Analysis",
    format: "Grid",
    studioId: "sales_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-SAL-011": {
    reportId: "RPT-SAL-011",
    title: "Node-wise Details",
    reportGroup: "Sales",
    menuPath: "Reports > Sales > Node-wise Details",
    description: "POS terminal / store-node breakdown of bill counts, tender collections, and net sales.",
    category: "Store Analysis",
    format: "Grid",
    studioId: "sales_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-SAL-001": {
    reportId: "RPT-SAL-001",
    title: "Daily Cashier & Tender Summary",
    reportGroup: "Cash",
    menuPath: "Reports > Cash > Counter-wise Details",
    description: "Cash, UPI / QR, Card, and Credit tender totals for the selected business period.",
    category: "Sales Summary",
    format: "Matrix",
    studioId: "cash_studio",
    drillDownEnabled: true,
    criteria: {
      supportsDateRange: true,
      defaultPreset: "today",
      supportsLocationScope: true,
    },
  },

  // ── STOCK REPORTS (Reports > Stock & Stock Registers) ───────────────────────
  "RPT-INV-001": {
    reportId: "RPT-INV-001",
    title: "Stock Balance & Valuation",
    reportGroup: "Stock",
    menuPath: "Reports > Stock > Balance",
    description: "Authoritative current / as-on stock balance with Godown-wise matrix, cost & selling valuation.",
    category: "Valuation",
    format: "Grid",
    studioId: "inventory_studio",
    criteria: DEFAULT_STOCK_CRITERIA,
  },
  "RPT-INV-002": {
    reportId: "RPT-INV-002",
    title: "Stock Movement Register",
    reportGroup: "Stock",
    menuPath: "Reports > Stock > Movement",
    description: "Chronological inward, outward, shift, and adjustment stock ledger movements.",
    category: "Stock Movement",
    format: "Grid",
    studioId: "inventory_studio",
    drillDownEnabled: true,
    criteria: {
      supportsDateRange: true,
      defaultPreset: "month",
      supportsLocationScope: true,
      supportsSortBy: true,
    },
  },
  "RPT-INV-003": {
    reportId: "RPT-INV-003",
    title: "Stock Availability & Analysis",
    reportGroup: "Stock",
    menuPath: "Reports > Stock > Analysis",
    description: "On-hand stock vs reorder levels, reserved stock, and low-stock replenishment alerts.",
    category: "Availability",
    format: "Grid",
    studioId: "inventory_studio",
    criteria: {
      supportsDateRange: false,
      supportsStockFilter: true,
      supportsLocationScope: true,
    },
  },
  "RPT-INV-004": {
    reportId: "RPT-INV-004",
    title: "Stock Aging Report",
    reportGroup: "Stock",
    menuPath: "Reports > Stock > Aging",
    description: "Unsold inventory aged into day buckets from latest inward receipt date.",
    category: "Stock Aging",
    format: "Grid",
    studioId: "inventory_studio",
    criteria: {
      supportsDateRange: true,
      defaultPreset: "today",
      supportsLocationScope: true,
    },
  },
  "RPT-INV-005": {
    reportId: "RPT-INV-005",
    title: "Transaction-wise Goods Register",
    reportGroup: "Stock Registers",
    menuPath: "Reports > Stock Registers > Transaction-wise Goods Register",
    description: "All inward and outward goods movements grouped by voucher / reference document.",
    category: "Goods Register",
    format: "Grid",
    studioId: "inventory_studio",
    drillDownEnabled: true,
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-INV-006": {
    reportId: "RPT-INV-006",
    title: "Item-wise Goods Register",
    reportGroup: "Stock Registers",
    menuPath: "Reports > Stock Registers > Item-wise Goods Register",
    description: "Opening, inward, outward, and net closing movement summarized per item.",
    category: "Goods Register",
    format: "Grid",
    studioId: "inventory_studio",
    drillDownEnabled: true,
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-INV-007": {
    reportId: "RPT-INV-007",
    title: "Void & Sales Returns Stock Register",
    reportGroup: "Stock",
    menuPath: "Reports > Stock > Void Transactions",
    description: "Returns and cancelled/void transactions affecting inventory balances.",
    category: "Returns",
    format: "Grid",
    studioId: "inventory_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-INV-008": {
    reportId: "RPT-INV-008",
    title: "Stock Discrepancy & Physical Verification",
    reportGroup: "Stock",
    menuPath: "Reports > Stock > Discrepancy",
    description: "Stock adjustments, cycle count variances, and physical vs computed reconciliation.",
    category: "Adjustments",
    format: "Grid",
    studioId: "inventory_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-MRC-005": {
    reportId: "RPT-MRC-005",
    title: "Style / Model & Size Matrix",
    reportGroup: "Stock",
    menuPath: "Reports > Stock > Balance - Style / Model wise",
    description: "Cross-tabulated size breakdown by Article and Color across sizes.",
    category: "Merchandise",
    format: "Matrix",
    studioId: "inventory_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-MRC-001": {
    reportId: "RPT-MRC-001",
    title: "Attribute + Size wise Sales & Stock",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Attribute-wise Sales and Stock",
    description: "Variant sales volume and revenue broken down by color, attribute, and size.",
    category: "Merchandise",
    format: "Pivot",
    studioId: "inventory_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },

  // ── CASH & TILL REPORTS (Reports > Cash) ───────────────────────────────────
  "RPT-CSH-001": {
    reportId: "RPT-CSH-001",
    title: "Cash Transaction Report",
    reportGroup: "Cash",
    menuPath: "Reports > Cash > Cash Transaction",
    description: "All cash, tender, payout, receipt, return, and void transactions grouped by Date, Tender, or Cashier.",
    category: "Cash & Till",
    format: "Grid",
    studioId: "cash_studio",
    criteria: {
      supportsDateRange: true,
      defaultPreset: "today",
      supportsViewMode: true,
      viewModeLabels: { detail: "Transaction Detail", summary: "Tender Summary" },
      supportsPaymentMode: true,
      supportsLocationScope: true,
    },
  },
  "RPT-CSH-002": {
    reportId: "RPT-CSH-002",
    title: "Till Status Report",
    reportGroup: "Cash",
    menuPath: "Reports > Cash > Till Status Report",
    description: "Open and closed POS drawer/shift balances, opening float, cash sales, payouts, and expected drawer cash.",
    category: "Cash & Till",
    format: "Grid",
    studioId: "cash_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-CSH-003": {
    reportId: "RPT-CSH-003",
    title: "Counter Summary across Cashiers",
    reportGroup: "Cash",
    menuPath: "Reports > Cash > Counter Summary across Cashiers",
    description: "Per-cashier / counter collections across Cash, Card, UPI, Credit, and Returns.",
    category: "Cash & Till",
    format: "Matrix",
    studioId: "cash_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-CSH-004": {
    reportId: "RPT-CSH-004",
    title: "Shift Reconciliation Report",
    reportGroup: "Cash",
    menuPath: "Reports > Cash > Reconciliation Report",
    description: "Expected vs physically counted drawer denominations and cashier variance audit.",
    category: "Cash & Till",
    format: "Grid",
    studioId: "cash_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-CSH-005": {
    reportId: "RPT-CSH-005",
    title: "Credit Note Status",
    reportGroup: "Cash",
    menuPath: "Reports > Cash > Credit Note Status",
    description: "Issued credit notes, refund settlements, and remaining open credit balances.",
    category: "Cash & Till",
    format: "Grid",
    studioId: "cash_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-CSH-006": {
    reportId: "RPT-CSH-006",
    title: "Credit Sale & Customer Outstanding",
    reportGroup: "Cash",
    menuPath: "Reports > Cash > Credit Sale",
    description: "Unpaid credit bills, customer ledger balances, and overdue receivables.",
    category: "Cash & Till",
    format: "Grid",
    studioId: "cash_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },

  // ── MIS & MARGIN REPORTS (Reports > MIS) ───────────────────────────────────
  "RPT-MIS-001": {
    reportId: "RPT-MIS-001",
    title: "Monthly Sales Comparison",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Monthly Sales Comparison",
    description: "Month-over-month invoice count, units sold, net sales, and average ticket size.",
    category: "Trend",
    format: "Matrix",
    studioId: "mis_studio",
    criteria: { supportsDateRange: true, defaultPreset: "all", supportsLocationScope: true },
  },
  "RPT-MIS-002": {
    reportId: "RPT-MIS-002",
    title: "Sales Analysis",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Sales Analysis",
    description: "Category, brand, and tender cross-sectional sales contribution.",
    category: "Analytics",
    format: "Pivot",
    studioId: "mis_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-MIS-003": {
    reportId: "RPT-MIS-003",
    title: "Pending Transactions",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Pending Transactions",
    description: "Draft invoices, parked POS bills on hold, and open unbilled orders.",
    category: "Operations",
    format: "Grid",
    studioId: "mis_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-MIS-004": {
    reportId: "RPT-MIS-004",
    title: "Superclass / Category Sales & Stock",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Superclass-wise Sales / Stock",
    description: "Side-by-side category sales revenue versus current stock on hand and valuation.",
    category: "Merchandise",
    format: "Grid",
    studioId: "mis_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-MIS-005": {
    reportId: "RPT-MIS-005",
    title: "Salesperson-wise Discount",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Salesperson-wise Discount",
    description: "Discounts authorized per salesperson for margin-leakage monitoring.",
    category: "Staff Analysis",
    format: "Grid",
    studioId: "mis_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-MIS-006": {
    reportId: "RPT-MIS-006",
    title: "Gross Margin Report",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Gross Margin",
    description: "Item/Category COGS vs Net Sales, Gross Profit ₹, and Margin % on Cost & Selling Price.",
    category: "Profitability",
    format: "Matrix",
    studioId: "mis_studio",
    criteria: {
      supportsDateRange: true,
      defaultPreset: "month",
      supportsValuationBasis: true,
      supportsLocationScope: true,
    },
  },
  "RPT-MIS-007": {
    reportId: "RPT-MIS-007",
    title: "Non-Moving & Slow-Moving Items",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Non-Moving Items",
    description: "Items holding positive stock with zero sales during the selected period.",
    category: "Stock Aging",
    format: "Grid",
    studioId: "mis_studio",
    criteria: { supportsDateRange: true, defaultPreset: "month", supportsLocationScope: true },
  },
  "RPT-MRC-002": {
    reportId: "RPT-MRC-002",
    title: "Rate Variation Report",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Rate Variation",
    description: "Items billed below MRP or deviating from standard selling rate / cost floor.",
    category: "Audit",
    format: "Grid",
    studioId: "mis_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },

  // ── CUSTOMER OFFTAKE & CRM (Reports > MIS > Customer Offtake) ──────────────
  "RPT-CRM-001": {
    reportId: "RPT-CRM-001",
    title: "Customer Offtake — Period-wise",
    reportGroup: "Customer Offtake",
    menuPath: "Reports > MIS > Customer Offtake > Period-wise",
    description: "Customer purchase frequency, total spend, and receivables across the selected period.",
    category: "CRM",
    format: "Grid",
    studioId: "crm_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-CRM-002": {
    reportId: "RPT-CRM-002",
    title: "Customer Offtake — Bill-wise",
    reportGroup: "Customer Offtake",
    menuPath: "Reports > MIS > Customer Offtake > Bill-wise",
    description: "Bill-by-bill customer transaction ledger and payment status.",
    category: "CRM",
    format: "Grid",
    studioId: "crm_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-CRM-003": {
    reportId: "RPT-CRM-003",
    title: "Customer Offtake — Product-wise",
    reportGroup: "Customer Offtake",
    menuPath: "Reports > MIS > Customer Offtake > Product-wise",
    description: "Products purchased per customer for basket & cross-sell analysis.",
    category: "CRM",
    format: "Pivot",
    studioId: "crm_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-CRM-004": {
    reportId: "RPT-CRM-004",
    title: "Walk-in Details",
    reportGroup: "Customer Offtake",
    menuPath: "Reports > MIS > Walk-in Details",
    description: "Walk-in footfall log, conversion outcomes, and customer enquiries.",
    category: "CRM",
    format: "Grid",
    studioId: "crm_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },

  // ── PURCHASE & STATUTORY MASTER REPORTS ────────────────────────────────────
  "RPT-PUR-001": {
    reportId: "RPT-PUR-001",
    title: "Purchase Inward Register (GRN)",
    reportGroup: "Purchase",
    menuPath: "Reports > Stock > Inward Discrepancy / GRN Register",
    description: "Supplier inward receipts, delivery terms, transporter LR, landed costs, and input GST.",
    category: "Purchase Register",
    format: "Grid",
    studioId: "purchase_studio",
    drillDownEnabled: true,
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-PUR-002": {
    reportId: "RPT-PUR-002",
    title: "Supplier Ledger",
    reportGroup: "Purchase",
    menuPath: "Transactions > Accounts > Supplier Ledger",
    description: "Supplier purchase summary and drill-down chronological debit/credit ledger.",
    category: "Supplier",
    format: "Grid",
    studioId: "purchase_studio",
    drillDownEnabled: true,
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-TAX-006": {
    reportId: "RPT-TAX-006",
    title: "Statutory GST Tax Invoices Master Register",
    reportGroup: "Tax & Compliance",
    menuPath: "Reports > MIS > GST Report",
    description: "Statutory GSTR-1 invoice register with GSTINs, Place of Supply, HSN, E-Way Bill & round-off.",
    category: "Tax & Compliance",
    format: "Grid",
    studioId: "tax_studio",
    criteria: DEFAULT_LEDGER_CRITERIA,
  },
  "RPT-ACCT-001": {
    reportId: "RPT-ACCT-001",
    title: "Monthly Accounts Summary",
    reportGroup: "MIS & Margin",
    menuPath: "Reports > MIS > Monthly Accounts Summary",
    description: "Consolidated monthly sales, returns, purchases, and net financial position.",
    category: "Accounts Summary",
    format: "Matrix",
    studioId: "finance_studio",
    criteria: { supportsDateRange: false, supportsLocationScope: true },
  },
};

/**
 * Exact mapping from top menu bar leaf IDs (`EnterpriseMenuBar.tsx`)
 * to canonical SMRITI Retail OS Report IDs (`RPT-*`).
 */
export const SMRITI_MENU_TO_REPORT_MAP: Record<string, string> = {
  // Reports > Sales
  "rep-sales-daily-book": "RPT-SAL-016",
  "rep-sales-bill-wise": "RPT-TAX-002",
  "rep-sales-item-wise": "RPT-TAX-003",
  "rep-sales-tax-register": "RPT-TAX-001",
  "rep-sales-bill-items": "RPT-TAX-005",
  "rep-sales-discount": "RPT-OPS-001",
  "rep-sales-top-selling": "RPT-SAL-006",
  "rep-sales-salesperson": "RPT-SAL-008",
  "rep-sales-cancelled": "RPT-TAX-004",
  "rep-sales-returned": "RPT-SAL-010",
  "rep-sales-attr-size": "RPT-SAL-014",
  "rep-sales-day-summary": "RPT-SAL-007",
  "rep-sales-item-returns": "RPT-SAL-015",
  "rep-sales-sp-summary": "RPT-SAL-009",
  "rep-sales-node-wise": "RPT-SAL-011",

  // Reports > Stock
  "rep-stock-balance": "RPT-INV-001",
  "rep-stock-movement": "RPT-INV-002",
  "rep-stock-analysis": "RPT-INV-003",
  "rep-stock-statement": "RPT-INV-002",
  "rep-stock-style-model": "RPT-MRC-005",
  "rep-stock-discrepancy": "RPT-INV-008",
  "rep-stock-trn-ledger": "RPT-INV-002",
  "rep-stock-attr-size": "RPT-MRC-001",
  "rep-stock-as-on-date": "RPT-INV-001",
  "rep-stock-aging": "RPT-INV-004",
  "rep-stock-inward-disc": "RPT-PUR-001",
  "rep-stock-tax-register": "RPT-TAX-006",
  "rep-stock-void-trn": "RPT-INV-007",
  "rep-stock-reserved": "RPT-INV-003",
  "rep-stock-pv-status": "RPT-INV-008",

  // Reports > Stock Registers
  "rep-reg-trn-goods": "RPT-INV-005",
  "rep-reg-item-goods": "RPT-INV-006",
  "rep-reg-audit-size": "RPT-INV-002",

  // Reports > Cash
  "rep-cash-trn": "RPT-CSH-001",
  "rep-cash-sub-real": "RPT-CSH-004",
  "rep-cash-pending-sub": "RPT-CSH-004",
  "rep-cash-counter": "RPT-SAL-001",
  "rep-cash-cn-status": "RPT-CSH-005",
  "rep-cash-counter-summary": "RPT-CSH-003",
  "rep-cash-advance-status": "RPT-CSH-006",
  "rep-cash-recon": "RPT-CSH-004",
  "rep-cash-till-status": "RPT-CSH-002",
  "rep-cash-till-activity": "RPT-CSH-001",
  "rep-cash-credit-sale": "RPT-CSH-006",
  "rep-cash-trip-collection": "RPT-SAL-001",

  // Reports > MIS
  "rep-mis-monthly-comp": "RPT-MIS-001",
  "rep-mis-rate-var": "RPT-MRC-002",
  "rep-mis-sales-analysis": "RPT-MIS-002",
  "rep-mis-attr-sales-stock": "RPT-MRC-001",
  "rep-mis-pending-trn": "RPT-MIS-003",
  "rep-mis-walkin": "RPT-CRM-004",
  "rep-mis-superclass": "RPT-MIS-004",
  "rep-mis-chain-stock": "RPT-INV-001",
  "rep-mis-trn-image": "RPT-TAX-005",
  "rep-mis-gross-margin": "RPT-MIS-006",
  "rep-mis-bill-reprint": "RPT-TAX-002",
  "rep-mis-promos": "RPT-OPS-004",
  "rep-mis-sp-discount": "RPT-MIS-005",
  "rep-mis-co-period": "RPT-CRM-001",
  "rep-mis-co-bill": "RPT-CRM-002",
  "rep-mis-co-product": "RPT-CRM-003",
  "rep-mis-excise": "RPT-TAX-001",
  "rep-mis-incentive": "RPT-SAL-009",
  "rep-mis-pending-order": "RPT-SO-002",
  "rep-mis-non-moving": "RPT-MIS-007",
  "rep-mis-consumer-fin": "RPT-SAL-001",
  "rep-mis-scheme-perf": "RPT-OPS-004",
  "rep-mis-gst-report": "RPT-TAX-006",

  // Reports > Analysis Reports
  "an-sales-bill": "RPT-TAX-002",
  "an-sales-product": "RPT-TAX-003",
  "an-sales-prod-brand": "RPT-SAL-016",
  "an-sales-item": "RPT-TAX-003",
  "an-sales-monthly": "RPT-MIS-001",
  "an-stock-item": "RPT-INV-001",
  "an-stock-size": "RPT-MRC-005",
  "an-stock-movement": "RPT-INV-002",
  "an-stock-analysis": "RPT-INV-003",
  "an-co-summary": "RPT-CRM-001",
  "an-co-detailed": "RPT-CRM-002",
  "an-co-brand": "RPT-CRM-003",
  "an-rd-sales": "RPT-TAX-005",
  "an-rd-stock-mov": "RPT-INV-002",
  "an-rd-sales-stock": "RPT-MIS-004",
  "an-rd-stock-date": "RPT-INV-001",
  "an-rd-tender": "RPT-SAL-001",
  "an-rd-slips": "RPT-INV-005",

  // Housekeeping > Schedule for Reports
  "hk-schedule-reports": "__HUB__",
  "report-designer": "__HUB__",
};

export interface SmritiReportLaunchPayload {
  menuItemId: string;
  reportId: string;
  label?: string;
}

let pendingReportLaunch: SmritiReportLaunchPayload | null = null;

export function resolveReportIdFromMenu(menuItemId: string): string | null {
  return SMRITI_MENU_TO_REPORT_MAP[menuItemId] || null;
}

export function getSmritiReportSpec(reportId?: string | null): SmritiReportSpec | null {
  if (!reportId) return null;
  return SMRITI_REPORT_SPECS[reportId] || null;
}

export function dispatchSmritiReportLaunch(menuItemId: string, label?: string): string | null {
  const reportId = resolveReportIdFromMenu(menuItemId);
  if (!reportId) return null;
  const payload: SmritiReportLaunchPayload = { menuItemId, reportId, label };
  pendingReportLaunch = payload;
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("smriti_open_governed_report", { detail: payload }));
  }
  return reportId;
}

export function consumePendingSmritiReportLaunch(): SmritiReportLaunchPayload | null {
  const current = pendingReportLaunch;
  pendingReportLaunch = null;
  return current;
}
