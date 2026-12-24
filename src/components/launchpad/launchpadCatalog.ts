/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.69.0
 * Created      : 2026-08-20
 * Modified     : 2026-09-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import { APP_VERSION } from "../../config/version.ts";

export interface TileData {
  id: string;
  title: string;
  subtitle: string;
  plainTitle?: string;
  plainSubtitle?: string;
  searchTerms?: string[];
  icon: string;
  tag?: string;
  badgeType?: "info" | "warning" | "success" | "primary";
  group: string;
  roles?: string[];
  isQuickAction?: boolean;
  isTechnicalTool?: boolean;
  shortcut?: string;
  accentColor?: string;
}

export const LAUNCHPAD_CATALOG: TileData[] = [
  // 1. Retail Operations
  {
    id: "billing-workspace",
    title: "Billing Workspace",
    subtitle: "POS checkout, tax invoices, credit notes, returns and sales orders",
    plainTitle: "Billing & sales",
    plainSubtitle: "Create a bill, take payment, and manage invoices, orders or returns.",
    searchTerms: ["sell", "sale", "checkout", "take payment", "customer bill"],
    icon: "receipt_long",
    tag: "Billing",
    badgeType: "success",
    group: "Retail Operations",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
    isQuickAction: true,
    shortcut: "F1",
    accentColor: "blue",
  },
  {
    id: "sales",
    title: "Sales Documents",
    subtitle: "Review and manage quotations, orders, invoices, returns and customer records",
    plainTitle: "Orders, invoices & returns",
    searchTerms: ["quotation", "quote", "sales order", "customer return"],
    icon: "receipt_long",
    tag: "Sales",
    badgeType: "success",
    group: "Retail Operations",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
  },
  {
    id: "ewaybill-management",
    title: "E-Way Bill Management",
    subtitle: "Review invoice sets, prepare NIC v1.03 JSON & generate selected or ranged bills",
    plainTitle: "E-Way Bills",
    plainSubtitle: "Create and review transport E-Way Bills for your invoices.",
    searchTerms: ["eway", "e-way", "transport bill", "gst delivery"],
    icon: "local_shipping",
    tag: "GST Compliance",
    badgeType: "warning",
    group: "Finance & Ledgers",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "purchase",
    title: "Purchase Studio",
    subtitle: "Vendor purchase orders, sizing curve matrix, and procurement pricing control",
    plainTitle: "Create purchase orders",
    plainSubtitle: "Order stock from suppliers and track open purchase orders.",
    searchTerms: ["buy stock", "reorder", "supplier order", "vendor order"],
    icon: "shopping_cart",
    tag: "Procurement",
    badgeType: "info",
    group: "Retail Operations",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "procurement-visual-reports",
    title: "Procurement Visual Reports",
    subtitle: "Real-time visual reports for Purchase Orders, Spend, Approvals, Receipts, Suppliers & Fulfillment stream",
    plainTitle: "Purchase reports",
    plainSubtitle: "See supplier orders, pending deliveries, and purchase totals.",
    searchTerms: ["supplier report", "purchase performance", "spend report"],
    icon: "analytics",
    tag: "Procurement",
    badgeType: "success",
    group: "Retail Operations",
    roles: ["MANAGER", "SYSADMIN"],
    isQuickAction: true,
    accentColor: "blue",
  },
  {
    id: "grn-studio",
    title: "Goods Receipt (GRN) Terminal",
    subtitle: "Inward material verification, direct entry dock, received vs damaged inspection & landed cost entry",
    plainTitle: "Receive supplier delivery",
    plainSubtitle: "Check delivered quantities, record damaged goods, and enter delivery costs.",
    searchTerms: ["receive stock", "delivery", "goods received", "inward"],
    icon: "fact_check",
    tag: "Inward Dock",
    badgeType: "primary",
    group: "Retail Operations",
    roles: ["MANAGER", "SYSADMIN"],
    isQuickAction: true,
    shortcut: "F4",
    accentColor: "indigo",
  },
  {
    id: "profiles",
    title: "POS Terminals & Counters",
    subtitle: "Configure billing counter registers, cashier operator shifts & terminal locks",
    plainTitle: "Billing counters & shifts",
    plainSubtitle: "Set up cash counters and review cashier shift settings.",
    searchTerms: ["counter", "register", "pos terminal", "cashier shift"],
    icon: "manage_accounts",
    tag: "Registers",
    badgeType: "primary",
    group: "Retail Operations",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "day-close",
    title: "Day End / Shift Close (EOD)",
    subtitle: "Cashier shift settlement, cash drawer reconciliation & Z-Report generation",
    plainTitle: "Close cashier shift",
    plainSubtitle: "Count cash, reconcile payments, and finish the cashier's shift.",
    searchTerms: ["cash up", "cash count", "close counter", "shift close", "eod"],
    icon: "lock_clock",
    tag: "Day Close",
    badgeType: "warning",
    group: "Retail Operations",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
    isQuickAction: true,
    shortcut: "F8",
    accentColor: "amber",
  },
  {
    id: "store-directory",
    title: "Store & Branch Directory",
    subtitle: "Internal branches, partner stores, staff assignments, store managers & primary reps",
    plainTitle: "Stores & branches",
    plainSubtitle: "View branches, partner stores, and assigned staff.",
    searchTerms: ["branch", "store", "location", "shop"],
    icon: "storefront",
    tag: "Stores",
    badgeType: "primary",
    group: "Retail Operations",
    roles: ["MANAGER", "SYSADMIN"],
    accentColor: "indigo",
  },

  // 2. Master Data & Stock
  {
    id: "item-master",
    title: "Article / Design Master",
    subtitle: "Canonical Article & Design catalogue, variant matrix, HSN codes & GST tax slabs",
    plainTitle: "Manage products",
    plainSubtitle: "Find products and manage sizes, colours, barcodes, and tax details.",
    searchTerms: ["product", "article", "design", "catalog", "sku", "hsn"],
    icon: "inventory_2",
    tag: "Catalog",
    badgeType: "primary",
    group: "Master Data & Stock",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
    isQuickAction: true,
    shortcut: "F3",
    accentColor: "purple",
  },
  {
    id: "price-revision",
    title: "Price Revision Studio",
    subtitle: "Temporal MRP, Selling Price & Cost Price revisions with statutory ceiling guard",
    plainTitle: "Change product prices",
    plainSubtitle: "Review or schedule selling price, MRP, and cost price changes.",
    searchTerms: ["price", "mrp", "selling price", "cost price", "update price"],
    icon: "trending_up",
    tag: "Pricing",
    badgeType: "primary",
    group: "Master Data & Stock",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
    isQuickAction: true,
    shortcut: "F7",
    accentColor: "blue",
  },
  {
    id: "barcode",
    title: "Barcode Studio & Printing",
    subtitle: "Thermal label designer, EAN/UPC barcode mapping & batch label printer",
    plainTitle: "Print barcode labels",
    plainSubtitle: "Print price tags and barcode stickers for your products.",
    searchTerms: ["barcode", "label", "tag printing", "print labels"],
    icon: "qr_code_scanner",
    tag: "Labels",
    badgeType: "info",
    group: "Master Data & Stock",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
    isQuickAction: true,
    shortcut: "F5",
    accentColor: "amber",
  },
  {
    id: "barcode-management",
    title: "Barcode Management",
    subtitle: "GS1 intake, bulk barcode import, permanent stock assignment & registry audit",
    plainTitle: "Manage product barcodes",
    plainSubtitle: "Assign or check supplier and internal barcodes.",
    searchTerms: ["barcode", "gs1", "assign barcode"],
    icon: "fact_check",
    tag: "Registry",
    badgeType: "warning",
    group: "Master Data & Stock",
    roles: ["MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "stock-ledger",
    title: "Stock Movement Ledger",
    subtitle: "Real-time stock ledger movements, inward/outward logs & batch valuations",
    plainTitle: "Check stock movements",
    plainSubtitle: "Review stock received, sold, returned, transferred, and valued.",
    searchTerms: ["stock level", "stock history", "inventory", "movement"],
    icon: "inventory",
    tag: "Inventory",
    badgeType: "success",
    group: "Master Data & Stock",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
    isQuickAction: true,
    shortcut: "F6",
    accentColor: "blue",
  },
  {
    id: "wms-dashboard",
    title: "Warehouse & Batch Hub",
    subtitle: "Warehouse operations, stock transfers, batch controls & fulfillment workflows",
    plainTitle: "Godown & stock transfers",
    plainSubtitle: "Move stock between warehouse and store counters.",
    searchTerms: ["warehouse", "godown", "transfer", "batch"],
    icon: "warehouse",
    tag: "Warehouse",
    badgeType: "primary",
    group: "Master Data & Stock",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "supplier-mgmt",
    title: "Vendor 360 Workspace",
    subtitle: "Universal Party vendor master, statutory GSTIN/MSME, banking, contacts, procurement & payables",
    plainTitle: "Suppliers",
    plainSubtitle: "Add or update suppliers, contacts, and payment details.",
    searchTerms: ["supplier", "vendor", "party", "payables"],
    icon: "local_shipping",
    tag: "Suppliers",
    badgeType: "info",
    group: "Master Data & Stock",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "customer-master",
    title: "Customer Master Directory",
    subtitle: "Customer registry, GSTIN verification, credit limits & address directory",
    plainTitle: "Customers",
    plainSubtitle: "Add or find customers, phone numbers, and credit balances.",
    searchTerms: ["customer", "client", "phone", "buyer"],
    icon: "contacts",
    tag: "Customers",
    badgeType: "info",
    group: "Master Data & Stock",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
  },
  {
    id: "customer-price-group",
    title: "Customer Price Groups",
    subtitle: "Manage pricing tiers, payment terms, credit limits, destination tax types & billing rules",
    plainTitle: "Customer price tiers",
    plainSubtitle: "Configure credit limits, payment days, and billing permissions by customer tier.",
    searchTerms: ["price group", "customer price group", "credit terms", "cpp", "tier"],
    icon: "price_change",
    tag: "Pricing Tier",
    badgeType: "primary",
    group: "Master Data & Stock",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "crm",
    title: "CRM Studio (360°)",
    subtitle: "Customer 360 profile, interaction history, credit limits & account statements",
    plainTitle: "Customer history & statements",
    plainSubtitle: "View customer purchases, credit limits, and account statements.",
    searchTerms: ["crm", "customer history", "statement", "credit"],
    icon: "groups",
    tag: "CRM",
    badgeType: "primary",
    group: "Master Data & Stock",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "loyalty",
    title: "Loyalty Studio",
    subtitle: "Rewards points ledger, membership tier progression & coupon promotions",
    plainTitle: "Customer points & rewards",
    plainSubtitle: "Check and manage customer reward points and coupons.",
    searchTerms: ["loyalty", "points", "rewards", "coupon"],
    icon: "stars",
    tag: "Rewards",
    badgeType: "success",
    group: "Master Data & Stock",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
  },
  {
    id: "sales-promotions",
    title: "Sales Promotions Studio",
    subtitle: "Define retail schemes, BOGO, combo offers, happy hours & customer group targeting",
    plainTitle: "Manage offers & discounts",
    plainSubtitle: "Create festive discounts, combo deals, and special offers.",
    searchTerms: ["offer", "discount", "bogo", "campaign", "promotion"],
    icon: "percent",
    tag: "Promotions",
    badgeType: "success",
    group: "Master Data & Stock",
    roles: ["MANAGER", "SYSADMIN"],
    isQuickAction: true,
    shortcut: "Alt+P",
    accentColor: "rose",
  },

  // 3. Finance & Ledgers
  {
    id: "business-ledger",
    title: "Business Accounts Ledger",
    subtitle: "Double-entry business ledger, daily sales journal & accounts reconciliation",
    plainTitle: "Accounts & ledger",
    plainSubtitle: "Review daily sales totals, balances, and account entries.",
    searchTerms: ["ledger", "accounts", "khata", "balance"],
    icon: "account_balance_wallet",
    tag: "Ledger",
    badgeType: "primary",
    group: "Finance & Ledgers",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "accounting-sync",
    title: "Accounting Sync",
    subtitle: "Automated general ledger posting & external ERP accounting synchronization",
    plainTitle: "Tally & accounting export",
    plainSubtitle: "Export bills and journals to external accounting software.",
    searchTerms: ["tally", "accounting sync", "export accounts"],
    icon: "sync_alt",
    tag: "Sync Engine",
    badgeType: "info",
    group: "Finance & Ledgers",
    roles: ["MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "report-designer",
    title: "Report Designer & Analytics",
    subtitle: "Financial analytics, GST summary returns, margin reports & schedule triggers",
    plainTitle: "Sales & GST reports",
    plainSubtitle: "View sales summaries, profit margins, and GST reports.",
    searchTerms: ["reports", "gst report", "sales report", "margin"],
    icon: "draw",
    tag: "Analytics",
    badgeType: "primary",
    group: "Finance & Ledgers",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "visual-reports",
    title: "Visual Reports (Orders, Packing & Stock Flow)",
    subtitle: "Real-time visual reports for order-to-invoice progress, packing status, SKU reservations & fulfillment stream",
    plainTitle: "Track orders & stock",
    plainSubtitle: "See order progress, packing status, and stock movement charts.",
    searchTerms: ["order status", "packing", "stock flow", "fulfillment", "reports"],
    icon: "analytics",
    tag: "Visual Reports",
    badgeType: "success",
    group: "Finance & Ledgers",
    roles: ["MANAGER", "SYSADMIN", "CASHIER"],
    isQuickAction: true,
    accentColor: "blue",
  },

  // 4. Documents & Print
  {
    id: "print-studio",
    title: "Print Studio & Designer",
    subtitle: "Thermal receipt & statutory A4 tax invoice template designer and styling",
    plainTitle: "Bill & invoice layout",
    plainSubtitle: "Customize how printed bills and tax invoices look.",
    searchTerms: ["print", "bill format", "invoice template"],
    icon: "print",
    tag: "Templates",
    badgeType: "primary",
    group: "Documents & Print",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "print-history",
    title: "Print History Logs",
    subtitle: "Audit log of all printed tax invoices, thermal slips & reprint authorizations",
    plainTitle: "Printed bills history",
    plainSubtitle: "See a record of printed bills and reprints.",
    searchTerms: ["reprint", "print history"],
    icon: "history",
    tag: "Audit Trail",
    badgeType: "info",
    group: "Documents & Print",
    roles: ["MANAGER", "SYSADMIN", "AUDITOR"],
  },
  {
    id: "document-series",
    title: "Numbering & Series Engine",
    subtitle: "Statutory fiscal year document numbering prefixes, sequences & reset cycles",
    plainTitle: "Bill & receipt numbering",
    plainSubtitle: "Set prefixes and starting numbers for bills and orders.",
    searchTerms: ["bill number", "prefix", "series"],
    icon: "tag",
    tag: "Series",
    badgeType: "primary",
    group: "Documents & Print",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "terms-engine",
    title: "Commercial Terms Engine",
    subtitle: "Legal clauses, return policies, warranty disclaimers & jurisdiction notes",
    plainTitle: "Bill terms & return notes",
    plainSubtitle: "Edit return policies and notes printed on bills.",
    searchTerms: ["terms", "return policy", "warranty"],
    icon: "gavel",
    tag: "Legal",
    badgeType: "info",
    group: "Documents & Print",
    roles: ["MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "approval-matrix",
    title: "Approval Matrix Engine",
    subtitle: "Multi-tier signing authority rules, high-value thresholds & pending approvals",
    plainTitle: "Manager approvals",
    plainSubtitle: "Review high-value orders and approval limits.",
    searchTerms: ["approvals", "discount limit", "sign off"],
    icon: "fact_check",
    tag: "Governance",
    badgeType: "warning",
    group: "Documents & Print",
    roles: ["MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },

  // 5. Data & Config
  {
    id: "masters",
    title: "System Master Management",
    subtitle: "Dynamic lookups for departments, designations, bank accounts & payment modes",
    plainTitle: "Lists & bank accounts",
    plainSubtitle: "Manage payment methods, banks, and shop dropdown lists.",
    searchTerms: ["bank", "payment mode", "lists", "masters"],
    icon: "database",
    tag: "Masters",
    badgeType: "primary",
    group: "Data & Config",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "databridge",
    title: "SMRITI DataBridge",
    subtitle: "Enterprise data bridge: import & export catalog, items, variants, barcodes & price books with WhatsApp simplicity & preview safety",
    plainTitle: "Import & export Excel",
    plainSubtitle: "Upload or download product and price sheets safely.",
    searchTerms: ["excel", "import", "export", "csv", "upload"],
    icon: "dataset",
    tag: "DataBridge",
    badgeType: "primary",
    group: "Data & Config",
    roles: ["MANAGER", "SYSADMIN"],
    isQuickAction: true,
    shortcut: "F11",
    accentColor: "indigo",
  },
  {
    id: "data-exchange",
    title: "Data Exchange & Migration",
    subtitle: "Universal CSV bulk migration, data validation pipeline & export engine",
    plainTitle: "Bulk CSV import & export",
    plainSubtitle: "Import or export data files in bulk.",
    searchTerms: ["csv", "bulk import", "export"],
    icon: "swap_horiz",
    tag: "ETL / CSV",
    badgeType: "info",
    group: "Data & Config",
    roles: ["MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "company-profile",
    title: "Company Profile & Settings",
    subtitle: "Enterprise corporate identity, multi-branch, banking & statutory branding studio",
    plainTitle: "Shop details & GST",
    plainSubtitle: "Update shop name, address, GST number, logo, and bank details.",
    searchTerms: ["company", "shop details", "gst", "logo", "address"],
    icon: "apartment",
    tag: "Profile / Core",
    badgeType: "primary",
    group: "Data & Config",
    roles: ["MANAGER", "SYSADMIN"],
    accentColor: "blue",
  },
  {
    id: "company-setup",
    title: "Company Setup Wizard",
    subtitle: "Interactive onboarding wizard for organization, branches & initial masters",
    plainTitle: "First-time shop setup",
    plainSubtitle: "Step-by-step setup for your shop and branches.",
    searchTerms: ["setup", "wizard", "onboarding"],
    icon: "magic_button",
    tag: "Setup",
    badgeType: "primary",
    group: "Data & Config",
    roles: ["SYSADMIN"],
  },
  {
    id: "ufe",
    title: "Field Explorer (UFE)",
    subtitle: "Universal Field Explorer for dynamic entity schemas, validation & metadata",
    plainTitle: "Field definitions (Technical)",
    plainSubtitle: "Inspect system field rules and schemas.",
    icon: "search",
    tag: "Schema",
    badgeType: "info",
    group: "Data & Config",
    roles: ["SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "formulas",
    title: "KPI & Formula Registry",
    subtitle: "Business formula definitions, gross margin calculators & KPI telemetry",
    plainTitle: "Calculation rules",
    plainSubtitle: "Inspect margin and tax calculation formulas.",
    icon: "calculate",
    tag: "Formulas",
    badgeType: "info",
    group: "Data & Config",
    roles: ["MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "psv",
    title: "Distributor Stock Tracker",
    subtitle: "See how much stock each distributor has, how much has sold, and whether any action is needed",
    plainTitle: "Partner & distributor stock",
    plainSubtitle: "Check stock held by partner stores and distributors.",
    icon: "hub",
    tag: "Distribution",
    badgeType: "primary",
    group: "Data & Config",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "store-policies",
    title: "Store Governance Policies & Cipher",
    subtitle: "Retail POS checkout controls, apparel hang-tag cost cipher, GRN tax & credit limit hold rules",
    plainTitle: "Billing & discount rules",
    plainSubtitle: "Control price overrides, credit limits, and tag cost codes.",
    searchTerms: ["rules", "policy", "credit limit", "cipher"],
    icon: "tune",
    tag: "Governance",
    badgeType: "primary",
    group: "Data & Config",
    roles: ["MANAGER", "SYSADMIN"],
    isQuickAction: true,
  },

  // 6. System & Operations
  {
    id: "staff-management",
    title: "Staff & HR Management",
    subtitle: "Employee directory, designation assignment, salary structures & credentials",
    plainTitle: "Staff & login accounts",
    plainSubtitle: "Add staff, assign roles, and reset passwords.",
    searchTerms: ["staff", "employee", "users", "password"],
    icon: "badge",
    tag: "HR / Staff",
    badgeType: "info",
    group: "System & Operations",
    roles: ["MANAGER", "SYSADMIN"],
  },
  {
    id: "muster-roll",
    title: "Muster Roll & Workforce Wages",
    subtitle: "Statutory Form II monthly attendance matrix, casual daily wages & monthly payroll reconciliation",
    plainTitle: "Staff attendance & wages",
    plainSubtitle: "Track monthly attendance and staff wage payouts.",
    searchTerms: ["attendance", "wages", "salary", "payroll"],
    icon: "view_timeline",
    tag: "Muster Roll",
    badgeType: "primary",
    group: "System & Operations",
    roles: ["MANAGER", "SYSADMIN"],
    accentColor: "indigo",
  },
  {
    id: "user-profile",
    title: "My Profile Dashboard",
    subtitle: "User preferences, security settings, password updates & active session details",
    plainTitle: "My profile & password",
    plainSubtitle: "Change your password and check your login details.",
    searchTerms: ["profile", "password", "account"],
    icon: "account_circle",
    tag: "Account",
    badgeType: "primary",
    group: "System & Operations",
  },
  {
    id: "menu-manager",
    title: "Menu Manager & Dynamic Navigation Studio",
    subtitle: "Control Plane menu registry, 3-column live hierarchy explorer, route configuration & audit journal",
    plainTitle: "Customize menus",
    plainSubtitle: "Configure which screens appear in navigation menus.",
    icon: "compass_calibration",
    tag: "Navigation",
    badgeType: "primary",
    group: "System & Operations",
    roles: ["SYSADMIN", "MANAGER"],
    isQuickAction: true,
    isTechnicalTool: true,
  },
  {
    id: "security-management",
    title: "Security Management (Menu Access)",
    subtitle: "User, Group & Node menu access control, granular operations matrix & security policies",
    plainTitle: "Staff permissions",
    plainSubtitle: "Control what each staff member is allowed to view or do.",
    searchTerms: ["permissions", "access", "security", "roles"],
    icon: "admin_panel_settings",
    tag: "Security",
    badgeType: "warning",
    group: "System & Operations",
    roles: ["SYSADMIN", "MANAGER"],
    isQuickAction: true,
  },
  {
    id: "audit-logs",
    title: "Security & Audit Logs",
    subtitle: "Immutable system activity audit logs, user login events & transaction traces",
    plainTitle: "Activity & change log",
    plainSubtitle: "See who logged in and what changes were made.",
    icon: "policy",
    tag: "Security",
    badgeType: "warning",
    group: "System & Operations",
    roles: ["MANAGER", "SYSADMIN", "AUDITOR"],
    isTechnicalTool: true,
  },
  {
    id: "system-parameters",
    title: "System Parameters Studio",
    subtitle: "828 governed architectural switches, retail & distributor profile blueprint templates",
    plainTitle: "Advanced store switches",
    plainSubtitle: "Detailed configuration switches for advanced administrators.",
    icon: "tune",
    tag: "Parameters",
    badgeType: "primary",
    group: "System & Operations",
    roles: ["SYSADMIN", "MANAGER"],
    shortcut: "Alt+Y",
    accentColor: "indigo",
    isTechnicalTool: true,
  },
  {
    id: "backup-restore",
    title: "Backup & Restore",
    subtitle: "Protect business data with automated backups, verified recovery points & guided restore",
    plainTitle: "Backup & restore data",
    plainSubtitle: "Save a backup copy of your shop data or restore an earlier copy.",
    icon: "cloud_upload",
    tag: "Recovery",
    badgeType: "success",
    group: "System & Operations",
    roles: ["MANAGER", "SYSADMIN"],
    isQuickAction: true,
    accentColor: "blue",
  },
  {
    id: "database-manager",
    title: "Database Manager (DB Studio)",
    subtitle: "Multi-tenant database schema browser, table data explorer, live telemetry & SQL console",
    plainTitle: "Database tools (Technical)",
    plainSubtitle: "Inspect database tables and technical diagnostics.",
    icon: "database",
    tag: "DB Studio",
    badgeType: "primary",
    group: "System & Operations",
    roles: ["SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "dev-tracker",
    title: "Dev Intelligence Center",
    subtitle: "Real-time API performance health, technical debt logs & build diagnostics",
    plainTitle: "System diagnostics (Technical)",
    plainSubtitle: "Check API speed and developer diagnostics.",
    icon: "monitoring",
    tag: "DevOps",
    badgeType: "info",
    group: "System & Operations",
    roles: ["SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "wiki",
    title: "SMRITI Gyan Kendra",
    subtitle: "Built-in documentation hub, operator walkthroughs & statutory GST guides",
    plainTitle: "Guides & help",
    plainSubtitle: "Step-by-step guides and GST help articles.",
    searchTerms: ["help", "guide", "manual", "docs"],
    icon: "menu_book",
    tag: "Wiki Docs",
    badgeType: "primary",
    group: "System & Operations",
  },
  {
    id: "about-smriti",
    title: "About SMRITI Retail OS",
    subtitle: "Architectural constitution, software licensing, versioning & creator credits",
    plainTitle: "About SMRITI",
    plainSubtitle: "App version, edition, and system status.",
    icon: "info",
    tag: `v${APP_VERSION}`,
    badgeType: "primary",
    group: "System & Operations",
    isTechnicalTool: true,
  },
  {
    id: "training-academy",
    title: "Training Academy",
    subtitle: "Interactive training simulations, cashier tutorials & certification modules",
    plainTitle: "Staff training",
    plainSubtitle: "Practice billing and daily tasks with interactive lessons.",
    searchTerms: ["training", "tutorial", "learn"],
    icon: "school",
    tag: "Academy",
    badgeType: "info",
    group: "System & Operations",
  },
  {
    id: "legacy-migration",
    title: "Legacy Retail → SMRITI Migration",
    subtitle: "Legacy menu lineage registry: 265 entries classified, coverage tracking & workspace parity dashboard",
    plainTitle: "Legacy system migration (Technical)",
    plainSubtitle: "Track migration progress from legacy retail POS screens.",
    icon: "alt_route",
    tag: "Migration",
    badgeType: "warning",
    group: "System & Operations",
    roles: ["MANAGER", "SYSADMIN"],
    accentColor: "violet",
    isTechnicalTool: true,
  },
  {
    id: "legacy-telemetry",
    title: "RFC 8594 API Telemetry",
    subtitle: "Option B Dual-Key Observability: real-time monitoring of legacy route access, runtime fallbacks & 2028 Sunset tracking",
    plainTitle: "Legacy API telemetry (Technical)",
    plainSubtitle: "Technical monitor for older API endpoints.",
    icon: "sensors",
    tag: "Telemetry",
    badgeType: "warning",
    group: "System & Operations",
    roles: ["MANAGER", "SYSADMIN"],
    accentColor: "amber",
    isTechnicalTool: true,
  },
  {
    // Sprint 17 -- Shoper9 SR323400 MnuNo 350/351 parity
    id: "physical-stock",
    title: "Physical Stock Count",
    subtitle: "Conduct physical inventory audits: create count sessions, record counted quantities, approve variances",
    plainTitle: "Stock count & audit",
    plainSubtitle: "Count physical items on shelves and fix stock differences.",
    searchTerms: ["stock count", "physical stock", "audit"],
    icon: "fact_check",
    tag: "Inventory",
    badgeType: "info",
    group: "Master Data & Stock",
    roles: ["MANAGER", "SYSADMIN"],
    accentColor: "emerald",
  },
  {
    id: "supplier-dashboard",
    title: "Supplier 360 Dashboard",
    subtitle: "Consolidated vendor overview, party master records, open PO ledger & supplier turnaround metrics",
    plainTitle: "Supplier overview",
    plainSubtitle: "Review supplier balances and open orders.",
    icon: "storefront",
    tag: "Suppliers",
    badgeType: "primary",
    group: "Retail Operations",
    roles: ["MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "propos-workspace",
    title: "Enterprise Billing Suite (ProPOS)",
    subtitle: "Classic modular POS billing, daily reports register, EOD Z-reports & commission builder",
    plainTitle: "Classic POS view",
    plainSubtitle: "Alternative billing view with daily shift reports.",
    icon: "point_of_sale",
    tag: "ProPOS",
    badgeType: "info",
    group: "Retail Operations",
    roles: ["CASHIER", "MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "document-studio",
    title: "Universal Document Studio",
    subtitle: "Interactive document designer, tax invoice, delivery challan & purchase order layout compiler",
    plainTitle: "Document layout designer",
    plainSubtitle: "Customize invoice, challan, and order print templates.",
    icon: "description",
    tag: "Doc Studio",
    badgeType: "primary",
    group: "Master Data & Stock",
    roles: ["MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },
  {
    id: "bulk-import-sheet",
    title: "Attribute Bulk Sheet Importer",
    subtitle: "Attribute-aware spreadsheet intake, bespoke header mapping & validated catalog ingestion",
    plainTitle: "Spreadsheet product import",
    plainSubtitle: "Import products from a spreadsheet with column mapping.",
    icon: "file_spreadsheet",
    tag: "Import",
    badgeType: "warning",
    group: "Master Data & Stock",
    roles: ["MANAGER", "SYSADMIN"],
    isTechnicalTool: true,
  },
];
/**
 * Filter catalog by user role with strict deny-by-default semantics.
 * - Missing/null/empty role -> only tiles with NO role restriction (tile.roles undefined or empty)
 * - SYSADMIN / ADMIN -> sees all tiles
 * - Specific role -> sees tiles explicitly allowing that role
 */
export function getVisibleLaunchpadTiles(
  userRoleRaw?: string | null,
  catalog: TileData[] = LAUNCHPAD_CATALOG
): TileData[] {
  if (!userRoleRaw || typeof userRoleRaw !== "string" || !userRoleRaw.trim()) {
    // Deny-by-default: anonymous / unassigned users only see unrestricted tiles (if any)
    return catalog.filter((tile) => !tile.roles || tile.roles.length === 0);
  }

  const userRole = userRoleRaw.toUpperCase().trim();
  const isSysAdmin = userRole === "SYSADMIN" || userRole === "SYSTEM ADMIN" || userRole === "ADMIN";
  const isManager = userRole === "MANAGER" || userRole === "STORE MANAGER" || isSysAdmin;

  return catalog.filter((tile) => {
    if (!tile.roles || tile.roles.length === 0 || isSysAdmin) return true;
    return tile.roles.some((r) => r.toUpperCase() === userRole || (r === "MANAGER" && isManager));
  });
}

/**
 * Get primary quick action tiles.
 */
export function getQuickActionTiles(
  userRoleRaw?: string | null,
  catalog: TileData[] = LAUNCHPAD_CATALOG
): TileData[] {
  return getVisibleLaunchpadTiles(userRoleRaw, catalog).filter((t) => t.isQuickAction);
}

/**
 * Maps raw backend module strings to canonical Launchpad tile group names.
 */
export function mapModuleToGroup(moduleStr: string): string {
  const mod = (moduleStr || "").toLowerCase();
  if (mod.includes("retail") || mod.includes("sale") || mod.includes("pos") || mod.includes("bill")) {
    return "Retail Operations";
  }
  if (mod.includes("stock") || mod.includes("item") || mod.includes("invent") || mod.includes("master")) {
    return "Master Data & Stock";
  }
  if (mod.includes("financ") || mod.includes("tax") || mod.includes("gst") || mod.includes("audit") || mod.includes("complian")) {
    return "Finance & Compliance";
  }
  if (mod.includes("report") || mod.includes("analy") || mod.includes("bi")) {
    return "Analytics & Reporting";
  }
  return "Administration & Control";
}

/**
 * Synthesizes local launchpad catalog with remote menus resolved from PostgreSQL control plane (smriti_menus).
 * - Matches remote menus by id or route.
 * - Enriches matched tiles with title/icon/tag overrides from remote menu.
 * - Appends novel menu entries into appropriate catalog groups.
 * - Retains offline local catalog tiles if remote menus are empty or unavailable.
 */
export function synthesizeLaunchpadCatalogWithRemoteMenus(
  remoteMenus: Array<{
    id: string;
    title: string;
    route?: string | null;
    icon?: string | null;
    module?: string | null;
    badge?: string | null;
  }>,
  baseCatalog: TileData[] = LAUNCHPAD_CATALOG
): TileData[] {
  if (!remoteMenus || !Array.isArray(remoteMenus) || remoteMenus.length === 0) {
    return baseCatalog;
  }

  const catalogCopy = [...baseCatalog];
  const seenIds = new Set<string>();
  const billingMenuAliases = new Set([
    "billing",
    "billing-workspace",
    "desktop",
    "desktop-billing",
    "pos",
    "tax-invoice",
    "create-tax-invoice",
    "dist-invoice",
    "credit-billing",
    "credit-sale",
    "credit-tax-invoice",
    "credit-note",
    "sales-return",
  ]);

  const normalizeMenuId = (value: string) =>
    value
      .replace(/^\/+|\/+$/g, "")
      .replace(/^menu-/i, "")
      .trim()
      .toLowerCase()
      .replace(/_/g, "-");

  for (const m of remoteMenus) {
    const rawRoute = (m.route || "").trim();
    const cleanId = normalizeMenuId(m.id);
    const routeId = normalizeMenuId(rawRoute);
    const routeLeaf = routeId.split("/").pop() || "";
    const billingAlias = [cleanId, routeId, routeLeaf].some((id) => billingMenuAliases.has(id));
    const canonicalId = billingAlias ? "billing-workspace" : cleanId;

    const matchedIdx = catalogCopy.findIndex(
      (t) => t.id === canonicalId || (routeId && t.id === routeId)
    );

    if (matchedIdx >= 0) {
      const existing = catalogCopy[matchedIdx];
      seenIds.add(existing.id);
      catalogCopy[matchedIdx] = {
        ...existing,
        title: existing.id === "sales"
          ? existing.title
          : billingAlias
            ? (cleanId === "billing-workspace" ? m.title || "Billing Workspace" : "Billing Workspace")
            : m.title || existing.title,
        icon: m.icon || existing.icon,
        tag: m.badge || existing.tag,
        roles: billingAlias ? undefined : existing.roles,
      };
    } else {
      const tileId = billingAlias ? "billing-workspace" : routeId || canonicalId || m.id;
      if (!seenIds.has(tileId)) {
        seenIds.add(tileId);
        catalogCopy.push({
          id: tileId,
          title: billingAlias ? "Billing Workspace" : m.title,
          subtitle: `Open ${m.module || "store"} tasks and tools`,
          icon: m.icon || "widgets",
          tag: m.badge || m.module || undefined,
          badgeType: "info",
          group: mapModuleToGroup(m.module || ""),
          roles: undefined, // Backend resolved endpoint already filtered by role & permissions
        });
      }
    }
  }

  return catalogCopy;
}
