/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.3.0
 * Created      : 2026-10-22
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Progressive Disclosure Top Menu Bar (8 Core Modules, Alt+Key, Arrow Keys)
 */

import React, { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { filterNavigationTree } from "./navigationAccess";
import { dispatchSmritiReportLaunch } from "../reports/smritiReportRegistry";
import type { CommandSearchEntry } from "./TopBarCommandSearch";
import type { FeatureFlagKey } from "../../config/featureFlags";

export interface MenuItemDef {
  id: string;
  label: string;
  icon?: string;
  moduleId?: string;
  featureFlag?: FeatureFlagKey;
  actionId?: "open-about-modal" | "open-shortcuts" | "open-f9-dashboard";
  shortcutKey?: string;
  shortcutBadge?: string;
  dividerBefore?: boolean;
  children?: MenuItemDef[];
}

/**
 * Full Shoper 9 vaMenu Parity Tree (8 Core Top-Bar Modules + Home Dashboard,
 * supporting up to 4 recursive cascading levels with SMRITI domain alignment).
 */
export const ENTERPRISE_MENU_ITEMS: MenuItemDef[] = [
  {
    id: "home",
    label: "Dashboard",
    icon: "home",
    moduleId: "dashboard",
    shortcutKey: "d",
    shortcutBadge: "Alt+D",
  },
  {
    id: "sales-menu",
    label: "Sales",
    moduleId: "billing-workspace",
    shortcutKey: "s",
    children: [
      { id: "billing-workspace", label: "Billing & Sales", moduleId: "billing-workspace", icon: "point_of_sale", shortcutBadge: "F11" },
      { id: "credit-billing", label: "Credit Billing", moduleId: "credit-billing", icon: "credit_score" },
      { id: "tax-invoice", label: "Tax & B2B Invoice", moduleId: "tax-invoice", icon: "request_quote" },
      { id: "sales-advice-slips", label: "Sales Advice Slips", moduleId: "sales-advice-slips", featureFlag: "ENABLE_SALES_ADVICE_SLIPS", icon: "description" },
      { id: "service-order", label: "Service Order", moduleId: "service-order", featureFlag: "ENABLE_SERVICE_ORDER", icon: "build_circle" },
      { id: "sales-orders", label: "Sales Order", moduleId: "sales-orders", icon: "receipt_long" },
      { id: "sales-order-conversion", label: "Sales Order Conversion", moduleId: "sales-order-conversion", icon: "published_with_changes" },
      { id: "credit-note", label: "Sales Returns & Credit Notes", moduleId: "credit-note", icon: "assignment_return" },
      { id: "walkin-entry", label: "Walk-in Entry", moduleId: "walkin-entry", featureFlag: "ENABLE_WALKIN_REGISTER", icon: "directions_walk" },
      { id: "change-payment-mode", label: "Change Payment Mode", moduleId: "change-payment-mode", featureFlag: "ENABLE_CHANGE_PAYMENT_MODE", icon: "swap_horiz" },
      { id: "pending-order-closure", label: "Pending Order / Trn Closure", moduleId: "pending-order-closure", icon: "pending_actions" },
      { id: "gst-excise-invoice", label: "GST / Excise Invoice Generation", moduleId: "tax-invoice-print", icon: "receipt" },
      { id: "transport-receipt-entry", label: "Transport Receipt & E-Way Entry", moduleId: "ewaybill-management", icon: "verified_user" },
      { id: "update-customer-info", label: "Update Customer Info.", moduleId: "customer-master", icon: "person_edit" },
      { id: "item-tracker", label: "Item Tracker", moduleId: "item-tracker", featureFlag: "ENABLE_ITEM_TRACKER", icon: "track_changes" },
      { id: "remote-item-search", label: "Remote Item Search", moduleId: "remote-item-search", featureFlag: "ENABLE_REMOTE_ITEM_SEARCH", icon: "manage_search" },
      {
        id: "delivery-management-group",
        label: "Delivery Management",
        icon: "local_shipping",
        dividerBefore: true,
        children: [
          { id: "del-item-identification", label: "Item Identification for Delivery", moduleId: "dispatch-studio", icon: "qr_code_scanner" },
          { id: "del-trip-sheet", label: "Trip-Sheet Creation", moduleId: "dispatch-studio", icon: "route" },
          { id: "del-status-update", label: "Delivery Status Update", moduleId: "dispatch-studio", icon: "local_shipping" },
          { id: "del-resend-request", label: "Resend Delivery Request", moduleId: "dispatch-studio", icon: "forward_to_inbox" },
          { id: "del-status-report", label: "Delivery Status Report", moduleId: "dispatch-studio", icon: "summarize" },
        ],
      },
      {
        id: "crm-loyalty-group",
        label: "CRM & Loyalty",
        icon: "hub",
        children: [
          { id: "crm", label: "CRM Engagement Studio", moduleId: "crm", icon: "groups" },
          { id: "loyalty", label: "Loyalty & Points Studio", moduleId: "loyalty", icon: "card_giftcard" },
          { id: "corporate-customer-360", label: "Corporate Accounts (360°)", moduleId: "corporate-customer-360", icon: "domain" },
        ],
      },
    ],
  },
  {
    id: "cash-menu",
    label: "Cash",
    moduleId: "day-close",
    shortcutKey: "c",
    children: [
      { id: "cash-payouts", label: "Cash Payouts", moduleId: "business-ledger", icon: "outbound" },
      { id: "cash-receipts", label: "Cash Receipts", moduleId: "business-ledger", icon: "payments" },
      {
        id: "credit-card-mgmt-group",
        label: "Credit Card Management",
        icon: "credit_card",
        dividerBefore: true,
        children: [
          { id: "cc-submission", label: "Submission", moduleId: "cc-submission", featureFlag: "ENABLE_CC_BATCH_CLEARING", icon: "upload_file" },
          { id: "cc-realisation", label: "Realisation & Settlement", moduleId: "cc-realisation", featureFlag: "ENABLE_CC_BATCH_CLEARING", icon: "price_check" },
        ],
      },
      {
        id: "franchisee-ac-group",
        label: "Franchisee / Store A/C",
        icon: "store",
        children: [
          { id: "fran-payments-ho", label: "Payments to HO", moduleId: "fran-payments-ho", featureFlag: "ENABLE_FRANCHISEE_REMITTANCE", icon: "account_balance" },
          { id: "fran-details-form", label: "Franchisee Details Form", moduleId: "franchisee-details", icon: "storefront" },
          { id: "fran-outstanding", label: "Franchisee Outstanding", moduleId: "fran-outstanding", featureFlag: "ENABLE_FRANCHISEE_REMITTANCE", icon: "menu_book" },
          { id: "fran-payin-slip", label: "Pay-in Slip Generation", moduleId: "fran-payin-slip", featureFlag: "ENABLE_FRANCHISEE_REMITTANCE", icon: "receipt_long" },
        ],
      },
      {
        id: "till-management-group",
        label: "Till Management",
        icon: "point_of_sale",
        children: [
          { id: "till-status", label: "Till Status", moduleId: "day-close", icon: "monitoring" },
          { id: "till-opening-balance", label: "Set Opening Balance", moduleId: "day-close", icon: "account_balance_wallet" },
          { id: "till-cash-lift", label: "Cash Lift", moduleId: "day-close", icon: "savings" },
          { id: "day-close", label: "Reconciliation & Day Close", moduleId: "day-close", icon: "lock_clock", shortcutBadge: "Alt+2" },
          { id: "till-open-drawer", label: "Open Cash Drawer", moduleId: "till-open-drawer", featureFlag: "ENABLE_TILL_CASH_CONTROLS", shortcutBadge: "Ctrl+Shift+O", icon: "inbox" },
          { id: "till-reprint", label: "Till - Reprint", moduleId: "till-reprint", featureFlag: "ENABLE_TILL_CASH_CONTROLS", icon: "print" },
        ],
      },
      {
        id: "credit-sale-mgmt-group",
        label: "Credit Sale Management",
        icon: "credit_score",
        children: [
          { id: "business-ledger", label: "Collect Payment", moduleId: "business-ledger", icon: "payments", shortcutBadge: "Alt+3" },
          { id: "credit-sale-opening", label: "Set Opening Balance", moduleId: "credit-sale-opening", featureFlag: "ENABLE_CREDIT_SALE_OPENING", icon: "account_balance" },
          { id: "credit-sale-clear-cn", label: "Clear Credit Note", moduleId: "credit-sale-clear-cn", featureFlag: "ENABLE_CREDIT_SALE_CLEAR_CN", icon: "assignment_return" },
        ],
      },
    ],
  },
  {
    id: "stock-menu",
    label: "Stock",
    moduleId: "stock-ledger",
    shortcutKey: "t",
    children: [
      { id: "stock-import-pt", label: "Import DC / Master from PT File", moduleId: "bulk-import-sheet", icon: "upload_file" },
      { id: "physical-verification", label: "Physical Verification", moduleId: "physical-stock", icon: "fact_check" },
      { id: "grn-studio", label: "Goods Inwards (GRN)", moduleId: "grn-studio", icon: "inbox", shortcutBadge: "Alt+5" },
      { id: "goods-inwards-sizewise", label: "Goods Inwards Size-wise", moduleId: "grn-studio", icon: "grid_on" },
      { id: "goods-outwards", label: "Goods Outwards", moduleId: "goods-outwards", icon: "outbox" },
      { id: "goods-outwards-sizewise", label: "Goods Outwards Size-wise", moduleId: "goods-outwards-sizewise", icon: "view_module" },
      { id: "pt-file-info", label: "PT / Transfer File Information", moduleId: "data-exchange", icon: "description" },
      { id: "stock-shifting", label: "Stock Shifting", moduleId: "stock-shifting", icon: "forklift" },
      { id: "stores-and-godowns", label: "Stores & Godowns", moduleId: "store-godowns", icon: "warehouse" },
      { id: "stock-ledger", label: "Stock Ledger & Balance", moduleId: "stock-ledger", icon: "inventory_2", shortcutBadge: "Alt+4" },
      {
        id: "stock-take-group",
        label: "Stock Take",
        icon: "fact_check",
        dividerBefore: true,
        children: [
          { id: "st-physical-mgmt", label: "Physical Stock Management", moduleId: "physical-stock", icon: "fact_check" },
          { id: "st-phys-vs-comp", label: "Physical vs Computed Stock Report", moduleId: "inventory", icon: "compare_arrows" },
          { id: "st-phys-report", label: "Physical Stock Report", moduleId: "inventory", icon: "analytics" },
          { id: "st-phys-batch", label: "Physical Stock Report - Batch-wise", moduleId: "inventory", icon: "layers" },
        ],
      },
      {
        id: "packing-group",
        label: "Packing",
        icon: "package_2",
        children: [
          { id: "pack-carton-spec", label: "Carton Specification", moduleId: "wms", icon: "inventory" },
          { id: "pack-slip", label: "Packing Slip", moduleId: "dispatch-studio", icon: "receipt" },
          { id: "pack-pallet-slip", label: "Pallet Slip", moduleId: "dispatch-studio", icon: "pallet" },
        ],
      },
      {
        id: "barcode-group",
        label: "Barcode",
        icon: "barcode_scanner",
        children: [
          { id: "bc-design-thermal", label: "Design Label for Barcode Printers", moduleId: "barcode", icon: "label" },
          { id: "bc-design-std", label: "Design Label for Standard Printers", moduleId: "barcode", icon: "print" },
          { id: "bc-layout-std", label: "Design Layout for Standard Printers", moduleId: "barcode-management", icon: "qr_code_2" },
          { id: "barcode", label: "Print Labels", moduleId: "barcode", icon: "barcode" },
        ],
      },
      {
        id: "purchase-order-group",
        label: "Purchase Order",
        icon: "shopping_bag",
        children: [
          { id: "purchase", label: "Generation", moduleId: "purchase", icon: "add_shopping_cart" },
          { id: "po-import", label: "Import", moduleId: "bulk-import-sheet", icon: "upload_file" },
          { id: "po-foreclosure", label: "Foreclosure", moduleId: "purchase", icon: "lock" },
          { id: "po-reopen", label: "Reopen", moduleId: "purchase", icon: "lock_open" },
          { id: "po-export", label: "Export", moduleId: "data-exchange", icon: "download" },
          { id: "po-reprint", label: "Reprint", moduleId: "print-history", icon: "print" },
          { id: "po-status-report", label: "Status Report", moduleId: "procurement-visual-reports", icon: "query_stats" },
          { id: "po-indent-conversion", label: "PO / Indent Conversion", moduleId: "purchase", icon: "published_with_changes" },
          { id: "approval-matrix", label: "Purchase Order Configuration", moduleId: "approval-matrix", icon: "tune" },
        ],
      },
    ],
  },
  {
    id: "reports-menu",
    label: "Reports",
    moduleId: "report-designer",
    shortcutKey: "r",
    children: [
      {
        id: "reports-sales-group",
        label: "Sales",
        icon: "point_of_sale",
        children: [
          { id: "rep-sales-daily-book", label: "Daily Sales Book", moduleId: "report-designer", icon: "menu_book" },
          { id: "rep-sales-bill-wise", label: "Bill-wise Sales", moduleId: "report-designer", icon: "receipt_long" },
          { id: "rep-sales-item-wise", label: "Item-wise Sales", moduleId: "report-designer", icon: "inventory_2" },
          { id: "rep-sales-tax-register", label: "Tax Register (Sales / GST)", moduleId: "tax-invoice-print", icon: "receipt" },
          { id: "rep-sales-bill-items", label: "Bill-wise Items", moduleId: "report-designer", icon: "list_alt" },
          { id: "rep-sales-discount", label: "Discount Given", moduleId: "report-designer", icon: "percent" },
          { id: "rep-sales-top-selling", label: "Top Selling Items", moduleId: "visual-reports", icon: "trending_up" },
          { id: "rep-sales-salesperson", label: "Salesperson Sales", moduleId: "commission-workspace", icon: "badge" },
          { id: "rep-sales-cancelled", label: "Cancelled Bills", moduleId: "sales", icon: "cancel" },
          { id: "rep-sales-returned", label: "Returned Bills", moduleId: "credit-note", icon: "assignment_return" },
          { id: "rep-sales-attr-size", label: "Attribute + Size wise", moduleId: "visual-reports", icon: "grid_on" },
          { id: "rep-sales-day-summary", label: "Day-wise Sales Summary", moduleId: "visual-reports", icon: "calendar_today" },
          { id: "rep-sales-item-returns", label: "Item-wise Sales Returns", moduleId: "credit-note", icon: "keyboard_return" },
          { id: "rep-sales-sp-summary", label: "Salesperson Summary", moduleId: "commission-workspace", icon: "summarize" },
          { id: "rep-sales-node-wise", label: "Node-wise Details", moduleId: "store-directory", icon: "hub" },
        ],
      },
      {
        id: "reports-stock-group",
        label: "Stock",
        icon: "inventory_2",
        children: [
          { id: "rep-stock-balance", label: "Balance", moduleId: "stock-ledger", icon: "inventory_2" },
          { id: "rep-stock-movement", label: "Movement", moduleId: "stock-ledger", icon: "sync_alt" },
          { id: "rep-stock-analysis", label: "Analysis", moduleId: "inventory", icon: "analytics" },
          { id: "rep-stock-statement", label: "Statement", moduleId: "stock-ledger", icon: "description" },
          { id: "rep-stock-style-model", label: "Balance - Style / Model wise", moduleId: "inventory", icon: "style" },
          { id: "rep-stock-discrepancy", label: "Discrepancy", moduleId: "inventory", icon: "warning" },
          { id: "rep-stock-trn-ledger", label: "Transaction Ledger", moduleId: "stock-ledger", icon: "menu_book" },
          { id: "rep-stock-attr-size", label: "Attribute + Size wise", moduleId: "inventory", icon: "grid_view" },
          { id: "rep-stock-as-on-date", label: "Balance as on Date", moduleId: "stock-ledger", icon: "event" },
          { id: "rep-stock-aging", label: "Aging", moduleId: "inventory", icon: "hourglass_bottom" },
          { id: "rep-stock-inward-disc", label: "Inward Discrepancy", moduleId: "grn-studio", icon: "report_problem" },
          { id: "rep-stock-tax-register", label: "Tax Register", moduleId: "tax-invoice-print", icon: "receipt" },
          { id: "rep-stock-void-trn", label: "Void Transactions", moduleId: "audit-logs", icon: "block" },
          { id: "rep-stock-reserved", label: "Reserved Stock", moduleId: "wms", icon: "lock" },
          { id: "rep-stock-pv-status", label: "Physical Verification Status", moduleId: "physical-stock", icon: "fact_check" },
        ],
      },
      {
        id: "reports-stock-registers-group",
        label: "Stock Registers",
        icon: "list_alt",
        children: [
          { id: "rep-reg-trn-goods", label: "Transaction-wise Goods Register", moduleId: "stock-ledger", icon: "list_alt" },
          { id: "rep-reg-item-goods", label: "Item-wise Goods Register", moduleId: "stock-ledger", icon: "inventory" },
          { id: "rep-reg-audit-size", label: "Audit Trail - Size-wise", moduleId: "audit-logs", icon: "history" },
        ],
      },
      {
        id: "reports-cash-group",
        label: "Cash",
        icon: "payments",
        children: [
          { id: "rep-cash-trn", label: "Cash Transaction", moduleId: "business-ledger", icon: "payments" },
          { id: "rep-cash-sub-real", label: "Submission / Realisation List", moduleId: "cost-truth", icon: "checklist" },
          { id: "rep-cash-pending-sub", label: "Pending Submissions / Realisations", moduleId: "business-ledger", icon: "pending" },
          { id: "rep-cash-counter", label: "Counter-wise Details", moduleId: "day-close", icon: "point_of_sale" },
          { id: "rep-cash-cn-status", label: "Credit Note Status", moduleId: "credit-note", icon: "assignment_return" },
          { id: "rep-cash-counter-summary", label: "Counter Summary across Cashiers", moduleId: "day-close", icon: "groups" },
          { id: "rep-cash-advance-status", label: "Advance Receipt Status", moduleId: "business-ledger", icon: "savings" },
          { id: "rep-cash-recon", label: "Reconciliation Report", moduleId: "day-close", icon: "balance" },
          { id: "rep-cash-till-status", label: "Till Status Report", moduleId: "day-close", icon: "account_balance_wallet" },
          { id: "rep-cash-till-activity", label: "Till Activity Log", moduleId: "audit-logs", icon: "history" },
          { id: "rep-cash-credit-sale", label: "Credit Sale", moduleId: "business-ledger", icon: "request_quote" },
          { id: "rep-cash-trip-collection", label: "Trip Sheet Collection", moduleId: "dispatch-studio", icon: "local_shipping" },
        ],
      },
      {
        id: "reports-mis-group",
        label: "MIS",
        icon: "bar_chart",
        children: [
          { id: "rep-mis-monthly-comp", label: "Monthly Sales Comparison", moduleId: "visual-reports", icon: "bar_chart" },
          { id: "rep-mis-rate-var", label: "Rate Variation", moduleId: "cost-truth", icon: "difference" },
          { id: "rep-mis-sales-analysis", label: "Sales Analysis", moduleId: "visual-reports", icon: "analytics" },
          { id: "rep-mis-attr-sales-stock", label: "Attribute-wise Sales and Stock", moduleId: "visual-reports", icon: "grid_on" },
          { id: "rep-mis-pending-trn", label: "Pending Transactions", moduleId: "sales", icon: "pending_actions" },
          { id: "rep-mis-walkin", label: "Walk-in Details", moduleId: "customer-master", icon: "directions_walk" },
          { id: "rep-mis-superclass", label: "Superclass-wise Sales / Stock", moduleId: "visual-reports", icon: "category" },
          { id: "rep-mis-chain-stock", label: "Stock across Chain", moduleId: "chain-stock-matrix", icon: "hub" },
          { id: "rep-mis-trn-image", label: "Transaction Details with Image", moduleId: "document-studio", icon: "image" },
          { id: "rep-mis-gross-margin", label: "Gross Margin", moduleId: "cost-truth", icon: "insights" },
          { id: "rep-mis-bill-reprint", label: "Bill Re-Print", moduleId: "print-history", icon: "print" },
          { id: "rep-mis-promos", label: "Sales Promotions", moduleId: "sales-promotions", icon: "loyalty" },
          { id: "rep-mis-sp-discount", label: "Salesperson-wise Discount", moduleId: "commission-workspace", icon: "percent" },
          {
            id: "rep-mis-customer-offtake-group",
            label: "Customer Offtake",
            icon: "person_search",
            children: [
              { id: "rep-mis-co-period", label: "Period-wise", moduleId: "customer-master", icon: "date_range" },
              { id: "rep-mis-co-bill", label: "Bill-wise", moduleId: "customer-master", icon: "receipt_long" },
              { id: "rep-mis-co-product", label: "Product-wise", moduleId: "customer-master", icon: "inventory_2" },
            ],
          },
          { id: "rep-mis-excise", label: "Excise / Duty Report", moduleId: "tax-invoice-print", icon: "gavel" },
          { id: "rep-mis-incentive", label: "Incentive Analysis", moduleId: "commission-workspace", icon: "workspace_premium" },
          { id: "rep-mis-pending-order", label: "Pending Order", moduleId: "pending-order-closure", icon: "shopping_cart_checkout" },
          { id: "rep-mis-non-moving", label: "Non-Moving Items", moduleId: "inventory", icon: "hourglass_empty" },
          { id: "rep-mis-consumer-fin", label: "Consumer Finance Bill Details", moduleId: "business-ledger", icon: "credit_score" },
          { id: "rep-mis-scheme-perf", label: "Scheme Performance", moduleId: "sales-promotions", icon: "emoji_events" },
          { id: "rep-mis-gst-report", label: "GST Report", moduleId: "tax-invoice-print", icon: "description" },
          { id: "procurement-visual-reports", label: "Procurement Visual Analytics", moduleId: "procurement-visual-reports", icon: "pie_chart" },
          { id: "supplier-dashboard", label: "Supplier Performance Reports", moduleId: "supplier-dashboard", icon: "query_stats" },
        ],
      },
      {
        id: "reports-analysis-group",
        label: "Analysis Reports",
        icon: "insights",
        dividerBefore: true,
        children: [
          {
            id: "analysis-sales-group",
            label: "Sales",
            icon: "trending_up",
            children: [
              { id: "an-sales-bill", label: "Bill-wise", moduleId: "visual-reports", icon: "receipt_long" },
              { id: "an-sales-product", label: "Product-wise", moduleId: "visual-reports", icon: "category" },
              { id: "an-sales-prod-brand", label: "Product + Brand-wise", moduleId: "visual-reports", icon: "sell" },
              { id: "an-sales-item", label: "Item-wise", moduleId: "visual-reports", icon: "inventory_2" },
              { id: "an-sales-monthly", label: "Monthly Comparison", moduleId: "visual-reports", icon: "calendar_month" },
            ],
          },
          {
            id: "analysis-stock-group",
            label: "Stock",
            icon: "warehouse",
            children: [
              { id: "an-stock-item", label: "Item-wise Balance", moduleId: "inventory", icon: "inventory" },
              { id: "an-stock-size", label: "Size-wise Balance", moduleId: "inventory", icon: "grid_on" },
              { id: "an-stock-movement", label: "Movement", moduleId: "stock-ledger", icon: "sync_alt" },
              { id: "an-stock-analysis", label: "Analysis", moduleId: "inventory", icon: "analytics" },
            ],
          },
          {
            id: "analysis-co-group",
            label: "Customer Offtake",
            icon: "groups",
            children: [
              { id: "an-co-summary", label: "Summary", moduleId: "crm", icon: "summarize" },
              { id: "an-co-detailed", label: "Detailed", moduleId: "crm", icon: "list_alt" },
              { id: "an-co-brand", label: "Brand-wise", moduleId: "crm", icon: "sell" },
            ],
          },
          {
            id: "analysis-designer-group",
            label: "Report Designer",
            icon: "design_services",
            children: [
              { id: "an-rd-sales", label: "Sales", moduleId: "report-designer", icon: "point_of_sale" },
              { id: "an-rd-stock-mov", label: "Stock Movement", moduleId: "report-designer", icon: "sync_alt" },
              { id: "an-rd-sales-stock", label: "Sales & Stock", moduleId: "report-designer", icon: "analytics" },
              { id: "an-rd-stock-date", label: "Stock as on Date", moduleId: "report-designer", icon: "event" },
              { id: "an-rd-tender", label: "Tender", moduleId: "report-designer", icon: "payments" },
              { id: "an-rd-slips", label: "Slips", moduleId: "report-designer", icon: "receipt" },
            ],
          },
        ],
      },
      { id: "report-designer", label: "BI Report Designer (Custom)", moduleId: "report-designer", icon: "design_services" },
      { id: "f9-business-dashboard", label: "Business Analysis Dashboard (F9)", actionId: "open-f9-dashboard", icon: "bar_chart", shortcutBadge: "F9" },
    ],
  },
  {
    id: "housekeeping-menu",
    label: "Housekeeping",
    moduleId: "backup-restore",
    shortcutKey: "k",
    children: [
      {
        id: "hk-open-close-day",
        label: "Open Day / Close Day",
        icon: "today",
        children: [
          { id: "hk-open-day", label: "OPEN Day", moduleId: "day-close", icon: "wb_sunny" },
          { id: "hk-close-day", label: "CLOSE Day", moduleId: "day-close", icon: "nights_stay" },
        ],
      },
      {
        id: "backup-restore",
        label: "Backup, Restore & Archive",
        icon: "settings_backup_restore",
        children: [
          { id: "hk-backup", label: "Backup", moduleId: "backup-restore", icon: "backup" },
          { id: "hk-restore", label: "Restore", moduleId: "backup-restore", icon: "restore" },
          { id: "hk-compact", label: "Compact & Optimize", moduleId: "database-manager", icon: "compress" },
          { id: "hk-delete-backup", label: "Delete Backup File", moduleId: "backup-restore", icon: "delete_sweep" },
        ],
      },
      { id: "hk-db-tuning", label: "Database Tuning Utility", moduleId: "database-manager", icon: "tune" },
      { id: "hk-purge-data", label: "Purge Data", moduleId: "database-manager", icon: "cleaning_services" },
      { id: "hk-delete-temp", label: "Delete Temporary Tables", moduleId: "database-manager", icon: "delete_outline" },
      { id: "hk-item-tag-attach", label: "Item Tag Attachment Utility", moduleId: "barcode-management", icon: "sell" },
      { id: "hk-item-tag-migrate", label: "Item Tag Migration Utility", moduleId: "legacy-migration", icon: "published_with_changes" },
      {
        id: "hk-sync-group",
        label: "Synchronisation",
        icon: "sync",
        dividerBefore: true,
        children: [
          { id: "sync-send-flat", label: "Send Flat Files to HO", moduleId: "databridge", icon: "upload" },
          { id: "databridge", label: "Synchronise Manually", moduleId: "databridge", icon: "sync" },
          { id: "sync-configure", label: "Configure Synchronisation", moduleId: "databridge", icon: "settings" },
          { id: "sync-map-class", label: "Map Item Classification", moduleId: "item-master", icon: "account_tree" },
          { id: "sync-status-report", label: "Status Report", moduleId: "databridge", icon: "summarize" },
        ],
      },
      {
        id: "hk-data-import-group",
        label: "Data Import",
        icon: "upload_file",
        children: [
          { id: "imp-item-master", label: "Item Master", moduleId: "bulk-import-sheet", icon: "inventory" },
          { id: "imp-price-rev", label: "Price Revision", moduleId: "price-revision", icon: "sell" },
          { id: "imp-customer-info", label: "Customer Information", moduleId: "customer-master", icon: "contacts" },
          { id: "imp-replication-ast", label: "Replication Import (AST)", moduleId: "databridge", icon: "cloud_download" },
          { id: "imp-active-promos", label: "Active Sales Promotions", moduleId: "sales-promotions", icon: "loyalty" },
          { id: "imp-secondary-db", label: "Import into Secondary Db.(s)", moduleId: "bulk-import-sheet", icon: "storage" },
          { id: "imp-sec-to-primary", label: "Import Items from Secondary to Primary Db.", moduleId: "bulk-import-sheet", icon: "merge" },
          { id: "imp-sales-promos", label: "Sales Promotions", moduleId: "sales-promotions", icon: "local_offer" },
        ],
      },
      {
        id: "hk-data-export-group",
        label: "Data Export Masters",
        icon: "download",
        children: [
          { id: "exp-post-tally", label: "Post Transactions to Tally", moduleId: "accounting-sync", icon: "sync_alt" },
          { id: "exp-create-pt", label: "Create PT File", moduleId: "data-exchange", icon: "description" },
          { id: "exp-pricing-details", label: "Pricing Details", moduleId: "price-revision", icon: "sell" },
          { id: "exp-id-im-flat", label: "ID / IM Flat File", moduleId: "data-exchange", icon: "file_download" },
          { id: "exp-customer-info", label: "Customer Information", moduleId: "customer-master", icon: "contacts" },
          { id: "exp-replication-ast", label: "Replication Export (AST)", moduleId: "databridge", icon: "cloud_upload" },
          { id: "exp-gstin-offline", label: "GSTIN Offline Data Export", moduleId: "data-exchange", icon: "receipt_long" },
        ],
      },
      {
        id: "hk-backend-data-group",
        label: "Back-end Data",
        icon: "dns",
        children: [
          { id: "be-configure", label: "Configure", moduleId: "databridge", icon: "tune" },
          { id: "be-import", label: "Import", moduleId: "bulk-import-sheet", icon: "upload_file" },
        ],
      },
      { id: "communicator", label: "Alerts Management", moduleId: "communicator", icon: "notifications_active", dividerBefore: true },
      { id: "hk-comm-config", label: "Communication Configuration", moduleId: "communicator", icon: "settings_phone" },
      { id: "hk-schedule-reports", label: "Schedule for Reports", moduleId: "report-designer", icon: "schedule" },
      { id: "audit-logs", label: "Activity Log", moduleId: "audit-logs", icon: "history" },
    ],
  },
  {
    id: "catalogue-menu",
    label: "Catalogue",
    moduleId: "item-master",
    shortcutKey: "g",
    children: [
      { id: "cat-general-lookup", label: "General Lookup & Size Masters", moduleId: "masters", icon: "manage_search" },
      { id: "merchandise-hierarchy", label: "Merchandise Hierarchy", moduleId: "merchandise-hierarchy", icon: "account_tree" },
      { id: "vendor-360", label: "Vendor", moduleId: "vendor-360", icon: "store" },
      {
        id: "cat-duties-taxes-group",
        label: "Duties & Taxes (GST / HSN)",
        icon: "percent",
        children: [
          { id: "cat-tax-sales", label: "GST Tax Slabs & HSN Mapping", moduleId: "gst-tax-master", icon: "percent" },
          { id: "cat-tax-purchase", label: "Purchase GST / ITC Rules", moduleId: "gst-tax-purchase", icon: "receipt" },
          { id: "cat-tax-excise", label: "Compensation Cess & Statutory Rates", moduleId: "gst-tax-masters", icon: "gavel" },
          { id: "cat-tax-revisions", label: "Tax Rate Revisions & Schedules", moduleId: "gst-tax-revisions", icon: "event_repeat" },
        ],
      },
      { id: "cat-item-classification", label: "Item Classification", moduleId: "merchandise-hierarchy", icon: "category" },
      { id: "cat-size-mgmt", label: "Size Management", moduleId: "size-management", icon: "straighten" },
      { id: "item-master", label: "Item Master", moduleId: "item-master", icon: "inventory" },
      { id: "item-create-grid", label: "Quick Item Entry Grid", moduleId: "item-create-grid", icon: "grid_on" },
      {
        id: "cat-promos-group",
        label: "Sales Promotions",
        icon: "loyalty",
        dividerBefore: true,
        children: [
          { id: "sales-promotions", label: "Define Sales Promotions", moduleId: "sales-promotions", icon: "add_circle" },
          { id: "cat-promos-edit", label: "Edit Sales Promotions", moduleId: "sales-promotions", icon: "edit" },
        ],
      },
      {
        id: "cat-factors-group",
        label: "Factors",
        icon: "gavel",
        children: [
          { id: "sales-factors", label: "Sales Factors", moduleId: "sales-factors", icon: "point_of_sale" },
          { id: "cat-stock-factors", label: "Stock & Commercial Terms", moduleId: "terms-engine", icon: "inventory_2" },
        ],
      },
      { id: "cat-payment-mode", label: "Payment Mode", moduleId: "payment-modes", icon: "payments" },
      { id: "store-directory", label: "HO Chain Stores", moduleId: "store-directory", icon: "storefront" },
      { id: "brand-principal-visibility", label: "Multi-Brand & Principal Visibility", moduleId: "brand-principal-visibility", icon: "visibility" },
      {
        id: "cat-personnel-group",
        label: "Personnel",
        icon: "badge",
        children: [
          { id: "cat-personnel-list", label: "Personnel Catalogue", moduleId: "personnel-catalogue", icon: "badge" },
          { id: "commission-workspace", label: "Incentive Definition", moduleId: "commission-workspace", icon: "workspace_premium" },
        ],
      },
      {
        id: "cat-customer-group",
        label: "Customer",
        icon: "groups",
        children: [
          { id: "cat-cust-price-group", label: "Customer Price Group", moduleId: "customer-price-group", icon: "price_change" },
          { id: "cat-customers", label: "Customer Catalogue", moduleId: "customer-master", icon: "contacts" },
          { id: "cat-cust-mailer", label: "Customer Mailer", moduleId: "communicator", icon: "mail" },
          { id: "cat-cust-labels", label: "Print Address Labels", moduleId: "print-studio", icon: "label" },
        ],
      },
      {
        id: "cat-pricing-group",
        label: "Pricing",
        icon: "sell",
        children: [
          {
            id: "cat-multiple-prices-group",
            label: "Multiple Prices",
            icon: "price_change",
            children: [
              { id: "cat-mp-combo", label: "Product + Brand Combo Settings", moduleId: "price-revision", icon: "tune" },
              { id: "cat-mp-define", label: "Define Multiple Prices", moduleId: "price-revision", icon: "sell" },
            ],
          },
          { id: "cat-price-revision", label: "Price Revisions", moduleId: "price-revision", icon: "trending_up" },
          { id: "cat-mop", label: "Market Operating Price", moduleId: "price-revision", icon: "currency_rupee" },
          { id: "cat-pricing-cust-group", label: "Customer Price Group", moduleId: "customer-price-group", icon: "price_change" },
        ],
      },
      {
        id: "cat-period-group",
        label: "Period",
        icon: "calendar_month",
        children: [
          { id: "cat-period-week", label: "Week Catalogue", moduleId: "store-policies", icon: "view_week" },
          { id: "cat-period-season", label: "Season Catalogue", moduleId: "store-policies", icon: "wb_sunny" },
        ],
      },
      {
        id: "cat-listings-group",
        label: "Listings",
        icon: "print",
        dividerBefore: true,
        children: [
          { id: "cat-list-price", label: "Price", moduleId: "price-revision", icon: "currency_rupee" },
          { id: "cat-list-price-rev", label: "Price Revision", moduleId: "price-revision", icon: "sell" },
          { id: "cat-list-style", label: "Style Catalogue", moduleId: "item-master", icon: "style" },
          { id: "cat-list-promos", label: "Sales Promotions", moduleId: "sales-promotions", icon: "loyalty" },
          { id: "cat-list-factors", label: "Sales Factors", moduleId: "sales-factors", icon: "percent" },
          { id: "cat-list-schedule", label: "Schedule Details", moduleId: "store-policies", icon: "schedule" },
          { id: "cat-list-terminal", label: "Terminal Prefix", moduleId: "document-series", icon: "pin" },
          { id: "cat-list-customers", label: "Customers", moduleId: "customer-master", icon: "contacts" },
          { id: "cat-list-personnel", label: "Personnel Listing", moduleId: "personnel-catalogue", icon: "badge" },
          { id: "cat-list-price-new", label: "Price Listing - New", moduleId: "price-revision", icon: "new_releases" },
          { id: "cat-list-items", label: "Items", moduleId: "item-master", icon: "inventory_2" },
        ],
      },
      { id: "cat-serial-config", label: "Serial No. Configuration", moduleId: "barcode-management", icon: "qr_code_2" },
      { id: "cat-vendor-schemes", label: "Vendor Schemes", moduleId: "vendor-360", icon: "redeem" },
      { id: "cat-barcode-labels", label: "Barcode & Label Printing", moduleId: "barcode", icon: "barcode" },
      { id: "cat-bulk-import-export", label: "Bulk Import / Export (CSV / Excel)", moduleId: "bulk-import-sheet", icon: "upload_file" },
    ],
  },
  {
    id: "setup-menu",
    label: "Setup",
    moduleId: "system-parameters",
    shortcutKey: "u",
    children: [
      { id: "company-setup", label: "Company Creation", moduleId: "company-setup", icon: "add_business" },
      { id: "company-profile", label: "Company Maintenance", moduleId: "company-profile", icon: "business" },
      { id: "setup-system-parameters", label: "System Parameters", moduleId: "system-parameters", icon: "tune" },
      { id: "setup-secondary-db", label: "Create Secondary Database", moduleId: "store-directory", icon: "storage" },
      {
        id: "setup-general-group",
        label: "General",
        icon: "tune",
        dividerBefore: true,
        children: [
          { id: "system-parameters", label: "System Parameters", moduleId: "system-parameters", icon: "build" },
          { id: "document-series", label: "Transaction Prefix", moduleId: "document-series", icon: "pin" },
          { id: "setup-stock-num-method", label: "Stock Number Methodology", moduleId: "barcode-management", icon: "123" },
          { id: "print-studio", label: "Printing Templates", moduleId: "print-studio", icon: "print" },
          { id: "setup-flat-file-values", label: "Flat File Values", moduleId: "data-exchange", icon: "data_object" },
          { id: "profiles", label: "Entry Panel Configuration", moduleId: "profiles", icon: "settings_applications" },
          { id: "setup-po-prefix", label: "Purchase Order Prefix", moduleId: "document-series", icon: "receipt_long" },
          { id: "setup-tally-mapping", label: "Tally Interface - Mapping", moduleId: "accounting-sync", icon: "sync_alt" },
          { id: "setup-tally-hsn", label: "Tally Interface - HSN Mapping", moduleId: "accounting-sync", icon: "tag" },
          {
            id: "setup-tally-utilities-group",
            label: "Tally Interface Utilities",
            icon: "build_circle",
            children: [
              { id: "tally-change-company", label: "Change Company Information", moduleId: "accounting-sync", icon: "business" },
              { id: "tally-delete-mapping", label: "Delete Mapping", moduleId: "accounting-sync", icon: "link_off" },
              { id: "tally-master-changes", label: "Manage Master Changes", moduleId: "accounting-sync", icon: "edit_note" },
              { id: "tally-missing-vouchers", label: "Manage Missing Vouchers", moduleId: "accounting-sync", icon: "find_in_page" },
              { id: "tally-offline-repost", label: "Offline Re-posting", moduleId: "accounting-sync", icon: "cloud_sync" },
              { id: "tally-voucher-compare", label: "Voucher Comparison Utility", moduleId: "accounting-sync", icon: "compare" },
            ],
          },
          { id: "setup-print-engine", label: "Print Engine Configuration", moduleId: "print-studio", icon: "settings" },
          { id: "setup-pdt-restrictions", label: "PDT File Type Restrictions", moduleId: "bulk-import-sheet", icon: "rule" },
        ],
      },
      {
        id: "setup-supervisory-group",
        label: "Supervisory Functions",
        icon: "admin_panel_settings",
        children: [
          { id: "staff-management", label: "Node Management", moduleId: "store-directory", icon: "hub" },
          { id: "legacy-migration", label: "Data Rebuild", moduleId: "sup-data-rebuild", featureFlag: "ENABLE_SUPERVISORY_DATA_REBUILD", icon: "published_with_changes" },
          { id: "sup-cost-variance", label: "Cost Price Variance Fixing", moduleId: "sup-cost-variance", featureFlag: "ENABLE_SUPERVISORY_COST_VARIANCE", icon: "price_check" },
          { id: "sup-year-end", label: "Year End Process", moduleId: "sup-year-end", featureFlag: "ENABLE_SUPERVISORY_YEAR_END", icon: "event_repeat" },
          { id: "sup-reopen-day", label: "Re-Open Day", moduleId: "sup-reopen-day", featureFlag: "ENABLE_SUPERVISORY_REOPEN_DAY", icon: "lock_open" },
          { id: "sup-db-archival", label: "Database Archival", moduleId: "sup-db-archival", featureFlag: "ENABLE_SUPERVISORY_DB_ARCHIVAL", icon: "archive" },
          { id: "store-policies", label: "Manage DayEnd / DayBegin Activity List", moduleId: "store-policies", icon: "checklist" },
          { id: "security-management", label: "Security Management", moduleId: "security-management", icon: "security" },
          { id: "sup-staff-360", label: "Staff 360 & HR Governance", moduleId: "staff-management", icon: "group" },
          { id: "sup-price-rev-auth", label: "Price Revision Authorisation", moduleId: "price-revision", icon: "verified" },
          { id: "sup-item-reclass", label: "Item Reclassification", moduleId: "sup-item-reclass", featureFlag: "ENABLE_SUPERVISORY_RECLASS", icon: "drive_file_move" },
          { id: "sup-tax-recompute", label: "Tax Re-computation", moduleId: "sup-tax-recompute", featureFlag: "ENABLE_SUPERVISORY_TAX_RECOMPUTE", icon: "calculate" },
        ],
      },
      { id: "menu-manager", label: "Navigation & Menus", moduleId: "menu-manager", icon: "menu_open", dividerBefore: true },
      { id: "about-system-info", label: "About / System Info", actionId: "open-about-modal", icon: "info" },
    ],
  },
  {
    id: "help-menu",
    label: "Help",
    moduleId: "wiki",
    shortcutKey: "h",
    children: [
      { id: "wiki", label: "SMRITI Help & Documentation", moduleId: "wiki", icon: "auto_stories" },
      { id: "training-academy", label: "Support Centre & Training Academy", moduleId: "training-academy", icon: "school" },
      { id: "keyboard-shortcuts", label: "Keyboard Shortcuts", actionId: "open-shortcuts", icon: "keyboard", shortcutBadge: "?" },
      { id: "about-system-info-help", label: "About / System Info", actionId: "open-about-modal", icon: "info" },
      { id: "about-smriti", label: "About SMRITI Reference Desk", moduleId: "about-smriti", icon: "menu_book" },
    ],
  },
];

export function flattenMenuSearchCatalog(items: readonly MenuItemDef[]): CommandSearchEntry[] {
  const entries: CommandSearchEntry[] = [];
  const walk = (nodes: readonly MenuItemDef[], trail: string[]) => {
    for (const node of nodes) {
      if (node.children?.length) {
        walk(node.children, [...trail, node.label]);
      } else {
        const category = trail.length > 0 ? trail.join(" › ") : "Workspace";
        entries.push({
          id: `${node.id}-${trail.join("-")}`,
          label: node.label,
          category,
          moduleId: node.moduleId,
          actionId: node.actionId,
          icon: node.icon,
          shortcut: node.shortcutBadge,
          keywords: `${node.id} ${node.moduleId || ""} ${category}`,
        });
      }
    }
  };
  walk(items, []);
  return entries;
}

function renderAcceleratorLabel(label: string, shortcutKey?: string): React.ReactNode {
  if (!shortcutKey) return <span>{label}</span>;
  const idx = label.toLowerCase().indexOf(shortcutKey.toLowerCase());
  if (idx < 0) return <span>{label}</span>;
  return (
    <span>
      {label.slice(0, idx)}
      <span className="underline decoration-amber-300/90 underline-offset-4">{label[idx]}</span>
      {label.slice(idx + 1)}
    </span>
  );
}

export function resolveActiveMenuNodeIds(
  items: readonly MenuItemDef[],
  activeModuleId: string,
  preferredLeafId?: string | null,
): Set<string> {
  const isHomeModule = ["dashboard", "launchpad", "workspaces"].includes(activeModuleId);

  const findPath = (
    nodes: readonly MenuItemDef[],
    predicate: (node: MenuItemDef) => boolean,
  ): string[] | null => {
    for (const node of nodes) {
      if (predicate(node)) {
        return [node.id];
      }
      if (node.children?.length) {
        const sub = findPath(node.children, predicate);
        if (sub) return [node.id, ...sub];
      }
    }
    return null;
  };

  if (preferredLeafId) {
    const preferredPath = findPath(
      items,
      (node) =>
        !node.children?.length &&
        node.id === preferredLeafId &&
        (node.moduleId === activeModuleId || (node.id === "home" && isHomeModule)),
    );
    if (preferredPath) return new Set(preferredPath);
  }

  if (isHomeModule && items.some((node) => node.id === "home")) {
    return new Set(["home"]);
  }

  const rootOwner = items.find((node) => node.moduleId === activeModuleId);
  if (rootOwner) {
    if (rootOwner.children?.length) {
      const leafInOwner =
        findPath(rootOwner.children, (n) => !n.children?.length && n.id === activeModuleId) ||
        findPath(rootOwner.children, (n) => !n.children?.length && n.moduleId === activeModuleId);
      if (leafInOwner) return new Set([rootOwner.id, ...leafInOwner]);
    }
    return new Set([rootOwner.id]);
  }

  const exactIdPath = findPath(items, (node) => !node.children?.length && node.id === activeModuleId);
  if (exactIdPath) return new Set(exactIdPath);

  const firstModulePath = findPath(
    items,
    (node) => !node.children?.length && node.moduleId === activeModuleId,
  );
  return new Set(firstModulePath || []);
}

interface EnterpriseMenuBarProps {
  activeModuleId: string;
  onNavigateHome: () => void;
  onSelectModule?: (moduleId: string) => void;
  onOpenAboutModal?: () => void;
  onOpenShortcuts?: () => void;
  resolvedNavigationIds: string[] | null;
}

interface OpenPanelLevel {
  level: number;
  parentId: string;
  title?: string;
  items: MenuItemDef[];
  anchorKey?: string;
}

export const EnterpriseMenuBar: React.FC<EnterpriseMenuBarProps> = ({
  activeModuleId,
  onNavigateHome,
  onSelectModule,
  onOpenAboutModal,
  onOpenShortcuts,
  resolvedNavigationIds,
}) => {
  // Recursive cascading path stack: [rootMenuId, level1GroupId, level2GroupId, ...]
  const [openPath, setOpenPath] = useState<string[]>([]);
  const [focusPath, setFocusPath] = useState<number[]>([]);
  const [selectedLeafId, setSelectedLeafId] = useState<string | null>(null);
  const [availableWidth, setAvailableWidth] = useState(0);
  const [visibleCount, setVisibleCount] = useState(ENTERPRISE_MENU_ITEMS.length);

  const menuItems = useMemo(
    () => filterNavigationTree(ENTERPRISE_MENU_ITEMS, resolvedNavigationIds),
    [resolvedNavigationIds],
  );

  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const triggerRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const measurementRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const moreMeasurementRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const panelRefs = useRef<(HTMLDivElement | null)[]>([]);
  const hoverCloseTimerRef = useRef<number | null>(null);

  const clearHoverCloseTimer = useCallback(() => {
    if (hoverCloseTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const closeMenus = useCallback(() => {
    clearHoverCloseTimer();
    setOpenPath([]);
    setFocusPath([]);
  }, [clearHoverCloseTimer]);

  const scheduleHoverClose = useCallback(() => {
    clearHoverCloseTimer();
    if (typeof window === "undefined") return;
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setOpenPath([]);
      setFocusPath([]);
    }, 150);
  }, [clearHoverCloseTimer]);

  useEffect(() => () => clearHoverCloseTimer(), [clearHoverCloseTimer]);

  const executeLeaf = useCallback(
    (item: MenuItemDef) => {
      closeMenus();
      setSelectedLeafId(item.id);
      if (item.actionId === "open-about-modal") {
        if (onOpenAboutModal) onOpenAboutModal();
        else if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("smriti_open_about_modal"));
        }
        return;
      }
      if (item.actionId === "open-shortcuts") {
        onOpenShortcuts?.();
        return;
      }
      if (item.actionId === "open-f9-dashboard") {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("smriti_open_f9_dashboard"));
        }
        return;
      }
      if (item.moduleId === "dashboard" || item.moduleId === "launchpad") {
        onNavigateHome();
        return;
      }
      const launchedReportId = dispatchSmritiReportLaunch(item.id, item.label);
      if (launchedReportId) {
        onSelectModule?.("report-designer");
        return;
      }
      if (item.moduleId && onSelectModule) {
        onSelectModule(item.moduleId);
      }
    },
    [closeMenus, onOpenAboutModal, onOpenShortcuts, onNavigateHome, onSelectModule],
  );

  // Measure the space left in the header after brand and search controls.
  useEffect(() => {
    const container = menuContainerRef.current;
    if (!container) return;

    const measureMenu = () => {
      const width = container.clientWidth;
      setAvailableWidth(width);

      if (width <= 0) {
        setVisibleCount(menuItems.length);
        return;
      }

      const moreWidth = moreMeasurementRef.current?.getBoundingClientRect().width ?? 72;
      const itemWidths = menuItems.map(
        (item) => measurementRefs.current[item.id]?.getBoundingClientRect().width ?? 0,
      );
      let nextCount = 0;
      let occupied = 0;

      for (let index = 0; index < itemWidths.length; index += 1) {
        const gap = nextCount > 0 ? 4 : 0;
        const moreReserve = index < itemWidths.length - 1 ? moreWidth + 4 : 0;
        if (occupied + gap + itemWidths[index] + moreReserve > width) break;
        occupied += gap + itemWidths[index];
        nextCount += 1;
      }

      setVisibleCount((current) => (current === nextCount ? current : nextCount));
    };

    measureMenu();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measureMenu);
      return () => window.removeEventListener("resize", measureMenu);
    }

    const observer = new ResizeObserver(measureMenu);
    observer.observe(container);
    void document.fonts?.ready.then(measureMenu);
    return () => observer.disconnect();
  }, [menuItems]);

  const activeTopId = openPath[0] ?? null;

  useEffect(() => {
    if (!activeTopId || activeTopId === "overflow") return;
    if (!menuItems.some((item) => item.id === activeTopId)) {
      closeMenus();
    }
  }, [activeTopId, menuItems, closeMenus]);

  const visibleItems = menuItems.slice(0, visibleCount);
  const overflowItems = menuItems.slice(visibleCount);
  const hasOverflow = overflowItems.length > 0;

  // Resolve active cascading panels up to arbitrary nesting depth
  const openPanels = useMemo<OpenPanelLevel[]>(() => {
    if (openPath.length === 0) return [];
    const rootId = openPath[0];
    const rootNode =
      rootId === "overflow"
        ? ({ id: "overflow", label: "More", children: overflowItems } as MenuItemDef)
        : menuItems.find((item) => item.id === rootId);

    if (!rootNode?.children?.length) return [];

    const panels: OpenPanelLevel[] = [
      {
        level: 0,
        parentId: rootId,
        title: rootId === "overflow" ? "Additional Modules" : undefined,
        items: rootNode.children,
      },
    ];

    for (let lvl = 1; lvl < openPath.length; lvl += 1) {
      const parentItems = panels[lvl - 1].items;
      const targetNode = parentItems.find((node) => node.id === openPath[lvl]);
      if (!targetNode?.children?.length) break;
      panels.push({
        level: lvl,
        parentId: targetNode.id,
        title: targetNode.label,
        items: targetNode.children,
        anchorKey: targetNode.id,
      });
    }
    return panels;
  }, [openPath, menuItems, overflowItems]);

  // Sync DOM focus for the deepest panel's highlighted row
  useEffect(() => {
    if (openPanels.length === 0) return;
    const deepestIdx = openPanels.length - 1;
    const deepestPanel = openPanels[deepestIdx];
    const itemIdx = focusPath[deepestIdx];
    if (itemIdx === undefined || itemIdx < 0 || itemIdx >= deepestPanel.items.length) return;
    const targetItem = deepestPanel.items[itemIdx];
    itemRefs.current[targetItem.id]?.focus();
  }, [openPanels, focusPath]);

  // Global Alt + [Key] accelerators + Escape/outside click handling
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activeTopId) {
        const triggerId = activeTopId;
        e.preventDefault();
        e.stopPropagation();
        closeMenus();
        triggerRefs.current[triggerId]?.focus();
        return;
      }

      if (e.defaultPrevented || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const keyLower = e.key.toLowerCase();
      // Preserve BillingTerm Alt+D Bill Discount shortcut while inside active billing workspace
      if (keyLower === "d" && ["billing-workspace", "pos", "credit-billing"].includes(activeModuleId)) {
        return;
      }

      const matched = menuItems.find((m) => m.shortcutKey?.toLowerCase() === keyLower);
      if (!matched) return;

      e.preventDefault();
      e.stopPropagation();
      clearHoverCloseTimer();
      if (!matched.children?.length) {
        executeLeaf(matched);
        return;
      }

      const triggerIsOverflow = overflowItems.some((ov) => ov.id === matched.id);
      setOpenPath([triggerIsOverflow ? "overflow" : matched.id]);
      setFocusPath([0]);
    };

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const clickedTrigger = Object.values(triggerRefs.current).some(
        (el) => el && el.contains(target),
      );
      if (clickedTrigger) return;
      const clickedInsideAnyPanel = panelRefs.current.some(
        (el) => el && el.contains(target),
      );
      if (clickedInsideAnyPanel) return;
      closeMenus();
    };

    window.addEventListener("keydown", handleGlobalKeyDown, { capture: true });
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown, { capture: true });
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [activeTopId, activeModuleId, menuItems, overflowItems, closeMenus, clearHoverCloseTimer, executeLeaf]);

  const activeNodeIdSet = useMemo(
    () => resolveActiveMenuNodeIds(menuItems, activeModuleId, selectedLeafId),
    [menuItems, activeModuleId, selectedLeafId],
  );

  const openMenuAtTopIndex = useCallback(
    (index: number) => {
      const bounded = ((index % visibleItems.length) + visibleItems.length) % visibleItems.length;
      const next = visibleItems[bounded];
      if (!next) return;
      clearHoverCloseTimer();
      triggerRefs.current[next.id]?.focus();
      if (next.children?.length) {
        setOpenPath([next.id]);
        setFocusPath([0]);
      } else {
        setOpenPath([]);
        setFocusPath([]);
      }
    },
    [visibleItems, clearHoverCloseTimer],
  );

  const handleTriggerClick = (item: MenuItemDef) => {
    clearHoverCloseTimer();
    if (!item.children?.length) {
      executeLeaf(item);
      return;
    }
    if (activeTopId === item.id) {
      closeMenus();
    } else {
      setOpenPath([item.id]);
      setFocusPath([]);
    }
  };

  const handleTriggerHover = (item: MenuItemDef) => {
    clearHoverCloseTimer();
    if (item.children?.length) {
      setOpenPath([item.id]);
      setFocusPath([]);
    } else if (activeTopId) {
      closeMenus();
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, item: MenuItemDef, idx: number) => {
    if (e.key === "ArrowDown" && item.children?.length) {
      e.preventDefault();
      clearHoverCloseTimer();
      setOpenPath([item.id]);
      setFocusPath([0]);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      openMenuAtTopIndex(idx + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      openMenuAtTopIndex(idx - 1);
    }
  };

  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>, panel: OpenPanelLevel) => {
    const { level, items } = panel;
    if (!items.length) return;
    const currentFocused = focusPath[level] ?? -1;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      e.stopPropagation();
      const nextIdx = (currentFocused + 1) % items.length;
      setFocusPath((prev) => {
        const next = prev.slice(0, level + 1);
        next[level] = nextIdx;
        return next;
      });
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      e.stopPropagation();
      const nextIdx = currentFocused <= 0 ? items.length - 1 : currentFocused - 1;
      setFocusPath((prev) => {
        const next = prev.slice(0, level + 1);
        next[level] = nextIdx;
        return next;
      });
    } else if (e.key === "Home") {
      e.preventDefault();
      e.stopPropagation();
      setFocusPath((prev) => {
        const next = prev.slice(0, level + 1);
        next[level] = 0;
        return next;
      });
    } else if (e.key === "End") {
      e.preventDefault();
      e.stopPropagation();
      setFocusPath((prev) => {
        const next = prev.slice(0, level + 1);
        next[level] = items.length - 1;
        return next;
      });
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      e.stopPropagation();
      const curr = items[currentFocused];
      if (curr?.children?.length) {
        setOpenPath((prev) => [...prev.slice(0, level + 1), curr.id]);
        setFocusPath((prev) => [...prev.slice(0, level + 1), 0]);
      } else if (level === 0 && activeTopId && activeTopId !== "overflow") {
        const curTopIdx = visibleItems.findIndex((v) => v.id === activeTopId);
        if (curTopIdx >= 0) openMenuAtTopIndex(curTopIdx + 1);
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      e.stopPropagation();
      if (level > 0) {
        setOpenPath((prev) => prev.slice(0, level));
        setFocusPath((prev) => prev.slice(0, level));
        itemRefs.current[panel.parentId]?.focus();
      } else if (activeTopId && activeTopId !== "overflow") {
        const curTopIdx = visibleItems.findIndex((v) => v.id === activeTopId);
        if (curTopIdx >= 0) openMenuAtTopIndex(curTopIdx - 1);
      }
    } else if (e.key === "Enter" || e.key === " ") {
      const curr = items[currentFocused];
      if (!curr) return;
      e.preventDefault();
      e.stopPropagation();
      if (curr.children?.length) {
        setOpenPath((prev) => [...prev.slice(0, level + 1), curr.id]);
        setFocusPath((prev) => [...prev.slice(0, level + 1), 0]);
      } else {
        executeLeaf(curr);
      }
    }
  };

  const getPanelCoords = (panel: OpenPanelLevel) => {
    const panelWidth = 264;
    if (panel.level === 0) {
      const triggerEl = triggerRefs.current[panel.parentId];
      if (!triggerEl) return null;
      const rect = triggerEl.getBoundingClientRect();
      let left = rect.left;
      if (typeof window !== "undefined" && left + panelWidth > window.innerWidth - 12) {
        left = Math.max(12, window.innerWidth - panelWidth - 12);
      }
      return { top: rect.bottom + 2, left };
    }

    const anchorEl = panel.anchorKey ? itemRefs.current[panel.anchorKey] : null;
    if (!anchorEl) return null;
    const rect = anchorEl.getBoundingClientRect();
    let left = rect.right + 2;
    if (typeof window !== "undefined" && left + panelWidth > window.innerWidth - 12) {
      left = Math.max(12, rect.left - panelWidth - 2);
    }
    const estimatedHeight = Math.min(panel.items.length * 34 + 40, 440);
    let top = rect.top;
    if (typeof window !== "undefined" && top + estimatedHeight > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - estimatedHeight - 12);
    }
    return { top, left };
  };

  return (
    <>
      <div
        ref={menuContainerRef}
        onMouseLeave={scheduleHoverClose}
        className="relative min-w-0 flex-1 mx-2"
      >
        <nav
          aria-label="Enterprise Main Menu"
          className="flex min-w-0 items-center gap-1 overflow-visible py-0.5 select-none"
        >
          {visibleItems.map((item, idx) => {
            const isActive = activeNodeIdSet.has(item.id);
            const isOpen = activeTopId === item.id;
            const hasChildren = Boolean(item.children && item.children.length > 0);

            return (
              <button
                key={item.id}
                ref={(el) => {
                  triggerRefs.current[item.id] = el;
                }}
                type="button"
                data-testid={`topbar-menu-${item.id}`}
                aria-keyshortcuts={item.shortcutKey ? `Alt+${item.shortcutKey.toUpperCase()}` : undefined}
                title={item.shortcutKey ? `${item.label} (Alt+${item.shortcutKey.toUpperCase()})` : item.label}
                onClick={() => handleTriggerClick(item)}
                onMouseEnter={() => handleTriggerHover(item)}
                onKeyDown={(e) => handleTriggerKeyDown(e, item, idx)}
                className={`px-3 py-1.5 rounded-t-md rounded-b-none text-xs flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  isOpen || isActive
                    ? "bg-white/20 text-white font-semibold border-amber-400 shadow-2xs"
                    : "text-slate-100/90 font-medium border-transparent hover:text-white hover:bg-white/10"
                }`}
                aria-expanded={hasChildren ? isOpen : undefined}
                aria-haspopup={hasChildren ? "menu" : undefined}
              >
                {renderAcceleratorLabel(item.label, item.shortcutKey)}
              </button>
            );
          })}

          {hasOverflow && (
            <button
              ref={(el) => {
                triggerRefs.current["overflow"] = el;
              }}
              type="button"
              onClick={() => {
                clearHoverCloseTimer();
                if (activeTopId === "overflow") {
                  closeMenus();
                } else {
                  setOpenPath(["overflow"]);
                  setFocusPath([]);
                }
              }}
              onMouseEnter={() => {
                clearHoverCloseTimer();
                setOpenPath(["overflow"]);
                setFocusPath([]);
              }}
              className={`px-2.5 py-1.5 rounded-t-md rounded-b-none text-xs flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap border-b-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                activeTopId === "overflow" || overflowItems.some((o) => activeNodeIdSet.has(o.id))
                  ? "bg-white/20 text-white font-semibold border-amber-400 shadow-2xs"
                  : "text-slate-100/90 font-medium border-transparent hover:text-white hover:bg-white/10"
              }`}
              aria-expanded={activeTopId === "overflow"}
              aria-haspopup="menu"
              aria-label="More navigation modules"
              title="More Modules"
            >
              <span className="material-symbols-outlined text-[15px]">more_horiz</span>
              <span className={availableWidth < 96 ? "sr-only" : undefined}>More</span>
            </button>
          )}
        </nav>

        {/* Hidden width-measurement row for responsive overflow */}
        <div
          aria-hidden="true"
          className="absolute left-0 top-0 flex h-0 w-max gap-1 overflow-hidden invisible pointer-events-none"
        >
          {menuItems.map((item) => (
            <button
              key={item.id}
              ref={(element) => {
                measurementRefs.current[item.id] = element;
              }}
              type="button"
              tabIndex={-1}
              className="px-3 py-1.5 rounded-md text-xs font-semibold flex items-center gap-1 whitespace-nowrap"
            >
              <span>{item.label}</span>
            </button>
          ))}
          <button
            ref={moreMeasurementRef}
            type="button"
            tabIndex={-1}
            className="px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1 whitespace-nowrap"
          >
            <span className="material-symbols-outlined text-[15px]">more_horiz</span>
            <span>More</span>
          </button>
        </div>
      </div>

      {/* Recursive Multi-Level Portal Cascading Dropdowns (Levels 0, 1, 2, 3...) */}
      {typeof document !== "undefined" &&
        openPanels.map((panel) => {
          const coords = getPanelCoords(panel);
          if (!coords) return null;
          const openChildId = openPath[panel.level + 1] ?? null;
          const focusedItemIdx = focusPath[panel.level] ?? -1;

          return createPortal(
            <div
              key={`menu-panel-${panel.level}-${panel.parentId}`}
              ref={(el) => {
                panelRefs.current[panel.level] = el;
              }}
              role="menu"
              aria-label={`${panel.title || panel.parentId} Submenu`}
              data-testid={
                panel.level === 0
                  ? `topbar-dropdown-${panel.parentId}`
                  : `topbar-submenu-${panel.parentId}`
              }
              onMouseEnter={clearHoverCloseTimer}
              onMouseLeave={scheduleHoverClose}
              onKeyDown={(e) => handlePanelKeyDown(e, panel)}
              style={{
                position: "fixed",
                top: `${coords.top}px`,
                left: `${coords.left}px`,
                zIndex: 9999 + panel.level,
              }}
              className="w-[264px] max-h-[calc(100vh-64px)] overflow-y-auto bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 py-1.5 select-none"
            >
              {panel.title && (
                <div className="px-3 py-1 mb-1 text-[10px] font-mono uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800 truncate">
                  {panel.title}
                </div>
              )}

              {panel.items.map((node, nodeIdx) => {
                const hasChildren = Boolean(node.children && node.children.length > 0);
                const isNodeActive = activeNodeIdSet.has(node.id);
                const isSubOpen = openChildId === node.id;
                const isKeyboardHighlighted = focusedItemIdx === nodeIdx;

                return (
                  <React.Fragment key={node.id}>
                    {node.dividerBefore && nodeIdx > 0 && (
                      <div className="my-1 border-t border-slate-100 dark:border-slate-800" role="separator" />
                    )}
                    <button
                      ref={(el) => {
                        itemRefs.current[node.id] = el;
                      }}
                      type="button"
                      role="menuitem"
                      title={node.label}
                      tabIndex={isKeyboardHighlighted ? 0 : -1}
                      aria-haspopup={hasChildren ? "menu" : undefined}
                      aria-expanded={hasChildren ? isSubOpen : undefined}
                      onClick={() => {
                        if (hasChildren) {
                          setOpenPath((prev) =>
                            isSubOpen
                              ? prev.slice(0, panel.level + 1)
                              : [...prev.slice(0, panel.level + 1), node.id],
                          );
                          setFocusPath((prev) => prev.slice(0, panel.level + 1));
                        } else {
                          executeLeaf(node);
                        }
                      }}
                      onMouseEnter={() => {
                        clearHoverCloseTimer();
                        setFocusPath((prev) => {
                          const next = prev.slice(0, panel.level + 1);
                          next[panel.level] = nodeIdx;
                          return next;
                        });
                        if (hasChildren) {
                          setOpenPath((prev) => [...prev.slice(0, panel.level + 1), node.id]);
                        } else {
                          setOpenPath((prev) => prev.slice(0, panel.level + 1));
                        }
                      }}
                      className={`w-full text-left px-3.5 py-1.5 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer focus:outline-none ${
                        isKeyboardHighlighted || isSubOpen || (hasChildren && isNodeActive)
                          ? "bg-slate-100 dark:bg-slate-800 text-[#0f2b63] dark:text-blue-300 font-semibold"
                          : isNodeActive
                            ? "bg-blue-50/70 dark:bg-slate-800/80 text-[#0f2b63] dark:text-blue-300 font-semibold"
                            : "hover:bg-slate-50 dark:hover:bg-slate-800/70"
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {node.icon && (
                          <span className="material-symbols-outlined text-[16px] text-slate-400 dark:text-slate-500 shrink-0">
                            {node.icon}
                          </span>
                        )}
                        <span className="truncate">{node.label}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        {node.shortcutBadge && (
                          <kbd className="rounded bg-amber-50 dark:bg-amber-950/70 border border-amber-200/80 dark:border-amber-800 px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-800 dark:text-amber-300">
                            {node.shortcutBadge}
                          </kbd>
                        )}
                        {hasChildren && (
                          <span className="material-symbols-outlined text-[15px] text-slate-400 dark:text-slate-500">
                            chevron_right
                          </span>
                        )}
                      </div>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>,
            document.body,
          );
        })}
    </>
  );
};
