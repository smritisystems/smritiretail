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
import type { CommandSearchEntry } from "./TopBarCommandSearch";

export interface MenuItemDef {
  id: string;
  label: string;
  icon?: string;
  moduleId?: string;
  actionId?: "open-about-modal" | "open-shortcuts" | "open-f9-dashboard";
  shortcutKey?: string;
  shortcutBadge?: string;
  children?: MenuItemDef[];
}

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
      { id: "sales-orders", label: "Sales Orders & Conversion", moduleId: "sales-orders", icon: "receipt_long" },
      { id: "credit-note", label: "Sales Returns & Credit Notes", moduleId: "credit-note", icon: "assignment_return" },
      { id: "sales-history", label: "Pending Bills & Advice Slips", moduleId: "sales", icon: "pending_actions" },
      { id: "customer-master", label: "Customers & Walk-in Info", moduleId: "customer-master", icon: "person" },
      { id: "corporate-customer-360", label: "Corporate Accounts (360°)", moduleId: "corporate-customer-360", icon: "domain" },
      { id: "price-revision", label: "Price List & Revisions", moduleId: "price-revision", icon: "sell" },
      { id: "sales-promotions", label: "Promotions & Offers", moduleId: "sales-promotions", icon: "loyalty" },
      {
        id: "delivery-management-group",
        label: "Delivery Management",
        icon: "local_shipping",
        children: [
          { id: "dispatch-studio", label: "Dispatch, Trips & Delivery Status", moduleId: "dispatch-studio", icon: "route" },
          { id: "ewaybill-management", label: "Transport Receipt & E-Way Bill", moduleId: "ewaybill-management", icon: "verified_user" },
        ],
      },
      {
        id: "crm-loyalty-group",
        label: "CRM & Loyalty",
        icon: "hub",
        children: [
          { id: "crm", label: "CRM Engagement Studio", moduleId: "crm", icon: "groups" },
          { id: "loyalty", label: "Loyalty & Points Studio", moduleId: "loyalty", icon: "card_giftcard" },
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
      {
        id: "till-management-group",
        label: "Till & Shift Management",
        icon: "point_of_sale",
        children: [
          { id: "day-close", label: "Till Status, Opening & Day Close", moduleId: "day-close", icon: "lock_clock", shortcutBadge: "Alt+2" },
          { id: "cash-payouts-receipts", label: "Cash Payouts & Receipts", moduleId: "business-ledger", icon: "payments" },
        ],
      },
      { id: "business-ledger", label: "Credit Sales & Pending Dues", moduleId: "business-ledger", icon: "menu_book", shortcutBadge: "Alt+3" },
      { id: "cost-truth", label: "Card Settlement & Margins", moduleId: "cost-truth", icon: "insights" },
      { id: "accounting-sync", label: "HO Payments & Tally Sync", moduleId: "accounting-sync", icon: "sync_alt" },
    ],
  },
  {
    id: "stock-menu",
    label: "Stock",
    moduleId: "stock-ledger",
    shortcutKey: "t",
    children: [
      { id: "stock-ledger", label: "Stock Ledger & Movements", moduleId: "stock-ledger", icon: "inventory_2", shortcutBadge: "Alt+4" },
      { id: "grn-studio", label: "Goods Inwards (GRN)", moduleId: "grn-studio", icon: "inbox", shortcutBadge: "Alt+5" },
      { id: "wms", label: "Stock Shifting & Outwards (WMS)", moduleId: "wms", icon: "forklift" },
      { id: "stock-import-pt", label: "Import DC / Stock Files", moduleId: "bulk-import-sheet", icon: "upload_file" },
      {
        id: "stock-take-group",
        label: "Stock Take & Audit",
        icon: "fact_check",
        children: [
          { id: "physical-stock", label: "Physical Stock Verification", moduleId: "physical-stock", icon: "fact_check" },
          { id: "inventory", label: "Physical vs System Stock", moduleId: "inventory", icon: "analytics" },
        ],
      },
      {
        id: "packing-group",
        label: "Packing & Dispatch Ops",
        icon: "package_2",
        children: [
          { id: "packing-slips", label: "Cartons, Packing & Pallets", moduleId: "wms", icon: "inventory" },
          { id: "packing-dispatch", label: "Dispatch Consolidation", moduleId: "dispatch-studio", icon: "local_shipping" },
        ],
      },
      {
        id: "barcode-group",
        label: "Barcode & Labels",
        icon: "barcode_scanner",
        children: [
          { id: "barcode", label: "Design & Print Labels", moduleId: "barcode", icon: "print" },
          { id: "barcode-management", label: "Barcode Standards & Config", moduleId: "barcode-management", icon: "qr_code_2" },
        ],
      },
      {
        id: "purchase-order-group",
        label: "Purchase Order",
        icon: "shopping_bag",
        children: [
          { id: "purchase", label: "PO Generation, Import & Closure", moduleId: "purchase", icon: "shopping_bag" },
          { id: "approval-matrix", label: "PO Approval Matrix", moduleId: "approval-matrix", icon: "verified" },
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
        label: "Sales Reports",
        icon: "point_of_sale",
        children: [
          { id: "rep-daily-sales", label: "Daily Sales, Bill & Item Reports", moduleId: "report-designer", icon: "analytics" },
          { id: "tax-invoice-print", label: "Sales & GST Tax Register", moduleId: "tax-invoice-print", icon: "receipt" },
          { id: "rep-returns-cancelled", label: "Cancelled & Returned Bills", moduleId: "sales", icon: "assignment_return" },
        ],
      },
      {
        id: "reports-stock-group",
        label: "Stock & Register Reports",
        icon: "inventory_2",
        children: [
          { id: "rep-stock-balance", label: "Stock Balance, Aging & Ledger", moduleId: "stock-ledger", icon: "warehouse" },
          { id: "rep-goods-registers", label: "Transaction & Item Goods Registers", moduleId: "report-designer", icon: "list_alt" },
        ],
      },
      {
        id: "reports-cash-group",
        label: "Cash & Till Reports",
        icon: "payments",
        children: [
          { id: "rep-till-summary", label: "Till, Counter & Reconciliation", moduleId: "day-close", icon: "account_balance_wallet" },
          { id: "rep-credit-sale", label: "Credit Sale & Pending Collections", moduleId: "business-ledger", icon: "request_quote" },
        ],
      },
      {
        id: "reports-mis-group",
        label: "MIS & Analysis Reports",
        icon: "bar_chart",
        children: [
          { id: "visual-reports", label: "MIS Sales, Margin & Analysis BI", moduleId: "visual-reports", icon: "bar_chart" },
          { id: "procurement-visual-reports", label: "Procurement Visual Analytics", moduleId: "procurement-visual-reports", icon: "pie_chart" },
          { id: "supplier-dashboard", label: "Supplier Performance Reports", moduleId: "supplier-dashboard", icon: "query_stats" },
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
      { id: "hk-open-close-day", label: "Open Day / Close Day", moduleId: "day-close", icon: "today" },
      { id: "backup-restore", label: "Backup, Restore & Archive", moduleId: "backup-restore", icon: "settings_backup_restore" },
      {
        id: "hk-sync-group",
        label: "Synchronisation & Data Transfer",
        icon: "sync",
        children: [
          { id: "databridge", label: "POS–HO Sync & Scheduled Jobs", moduleId: "databridge", icon: "hub" },
          { id: "bulk-import-sheet", label: "Data Import (Items, Prices, Promos)", moduleId: "bulk-import-sheet", icon: "upload_file" },
          { id: "data-exchange", label: "Data Export (PT/CSV, Tally & GSTIN)", moduleId: "data-exchange", icon: "download" },
        ],
      },
      { id: "communicator", label: "Alerts & Messaging Setup", moduleId: "communicator", icon: "notifications_active" },
      { id: "database-manager", label: "Database Utilities & Cleanup", moduleId: "database-manager", icon: "storage" },
      { id: "audit-logs", label: "Activity & Audit Logs", moduleId: "audit-logs", icon: "history" },
    ],
  },
  {
    id: "catalogue-menu",
    label: "Catalogue",
    moduleId: "item-master",
    shortcutKey: "g",
    children: [
      { id: "item-master", label: "Item Master & Classifications", moduleId: "item-master", icon: "inventory" },
      { id: "item-create-grid", label: "Quick Item Entry Grid", moduleId: "item-create-grid", icon: "grid_on" },
      { id: "vendor-360", label: "Vendors & Vendor Schemes", moduleId: "vendor-360", icon: "store" },
      {
        id: "cat-customer-group",
        label: "Customer & Price Groups",
        icon: "groups",
        children: [
          { id: "cat-customers", label: "Customer Catalogue & Mailer", moduleId: "customer-master", icon: "contacts" },
          { id: "cat-corporate", label: "Customer Price Groups", moduleId: "corporate-customer-360", icon: "domain" },
        ],
      },
      {
        id: "cat-pricing-group",
        label: "Pricing & Promotions",
        icon: "sell",
        children: [
          { id: "cat-price-revision", label: "Multiple Prices, MOP & Revisions", moduleId: "price-revision", icon: "sell" },
          { id: "cat-promos", label: "Define & Edit Sales Promotions", moduleId: "sales-promotions", icon: "loyalty" },
        ],
      },
      {
        id: "cat-factors-tax-group",
        label: "Taxes, Factors & Terms",
        icon: "percent",
        children: [
          { id: "ufe", label: "Taxes, Duties & UOM Formulas", moduleId: "ufe", icon: "percent" },
          { id: "terms-engine", label: "Sales & Stock Factors / Terms", moduleId: "terms-engine", icon: "gavel" },
        ],
      },
      { id: "commission-workspace", label: "Personnel & Incentives", moduleId: "commission-workspace", icon: "badge" },
      { id: "store-directory", label: "HO Chain Stores & Periods", moduleId: "store-directory", icon: "storefront" },
      { id: "cat-listings", label: "Price, Item & Label Listings", moduleId: "print-studio", icon: "print" },
    ],
  },
  {
    id: "setup-menu",
    label: "Setup",
    moduleId: "system-parameters",
    shortcutKey: "u",
    children: [
      { id: "company-profile", label: "Company Setup & Maintenance", moduleId: "company-profile", icon: "business" },
      {
        id: "setup-general-group",
        label: "General & Store Config",
        icon: "tune",
        children: [
          { id: "system-parameters", label: "System Parameters (828 Switches)", moduleId: "system-parameters", icon: "build" },
          { id: "document-series", label: "Transaction & PO Prefixes", moduleId: "document-series", icon: "pin" },
          { id: "profiles", label: "Entry Panel & POS Terminal Setup", moduleId: "profiles", icon: "settings_applications" },
          { id: "print-studio", label: "Print Templates & Engine Config", moduleId: "print-studio", icon: "print" },
          { id: "setup-tally-sync", label: "Tally Interface & Voucher Utilities", moduleId: "accounting-sync", icon: "sync_alt" },
        ],
      },
      {
        id: "setup-supervisory-group",
        label: "Supervisory & Security Functions",
        icon: "admin_panel_settings",
        children: [
          { id: "security-management", label: "Security & User Permissions", moduleId: "security-management", icon: "security" },
          { id: "staff-management", label: "Staff, Nodes & Roles", moduleId: "staff-management", icon: "badge" },
          { id: "store-policies", label: "Price Auth & DayEnd Policies", moduleId: "store-policies", icon: "policy" },
          { id: "legacy-migration", label: "Data Rebuild & Shoper 9 Migration", moduleId: "legacy-migration", icon: "published_with_changes" },
        ],
      },
      { id: "store-directory-setup", label: "Store & Terminal Directory", moduleId: "store-directory", icon: "storefront" },
      { id: "menu-manager", label: "Navigation & Menus", moduleId: "menu-manager", icon: "menu_open" },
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
      { id: "training-academy", label: "Support & Training Academy", moduleId: "training-academy", icon: "school" },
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

interface EnterpriseMenuBarProps {
  activeModuleId: string;
  onNavigateHome: () => void;
  onSelectModule?: (moduleId: string) => void;
  onOpenAboutModal?: () => void;
  onOpenShortcuts?: () => void;
  resolvedNavigationIds: string[] | null;
}

export const EnterpriseMenuBar: React.FC<EnterpriseMenuBarProps> = ({
  activeModuleId,
  onNavigateHome,
  onSelectModule,
  onOpenAboutModal,
  onOpenShortcuts,
  resolvedNavigationIds,
}) => {
  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const [focusedIndex, setFocusedIndex] = useState<number>(-1);
  const [subFocusedIndex, setSubFocusedIndex] = useState<number>(-1);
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
  const childItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const subItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const submenuRef = useRef<HTMLDivElement | null>(null);
  const hoverCloseTimerRef = useRef<number | null>(null);

  const clearHoverCloseTimer = useCallback(() => {
    if (hoverCloseTimerRef.current !== null && typeof window !== "undefined") {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  }, []);

  const scheduleHoverClose = useCallback(() => {
    clearHoverCloseTimer();
    if (typeof window === "undefined") return;
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setActiveDropdown(null);
      setActiveSubmenu(null);
      setFocusedIndex(-1);
      setSubFocusedIndex(-1);
    }, 150);
  }, [clearHoverCloseTimer]);

  useEffect(() => () => clearHoverCloseTimer(), [clearHoverCloseTimer]);

  const closeMenus = useCallback(() => {
    clearHoverCloseTimer();
    setActiveDropdown(null);
    setActiveSubmenu(null);
    setFocusedIndex(-1);
    setSubFocusedIndex(-1);
  }, [clearHoverCloseTimer]);

  const executeLeaf = useCallback(
    (item: MenuItemDef) => {
      closeMenus();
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

  useEffect(() => {
    if (!activeDropdown || activeDropdown === "overflow") return;
    if (!menuItems.some((item) => item.id === activeDropdown)) {
      closeMenus();
    }
  }, [activeDropdown, menuItems, closeMenus]);

  const visibleItems = menuItems.slice(0, visibleCount);
  const overflowItems = menuItems.slice(visibleCount);
  const hasOverflow = overflowItems.length > 0;

  const currentActiveItem =
    activeDropdown === "overflow"
      ? { id: "overflow", label: "More", children: overflowItems }
      : menuItems.find((item) => item.id === activeDropdown);

  const activeSubmenuDef = currentActiveItem?.children?.find((c) => c.id === activeSubmenu);

  // Move focus cleanly to highlighted dropdown/submenu button
  useEffect(() => {
    const children = currentActiveItem?.children;
    if (!activeDropdown || !children || focusedIndex < 0 || focusedIndex >= children.length) return;
    const child = children[focusedIndex];
    childItemRefs.current[child.id]?.focus();
  }, [activeDropdown, currentActiveItem, focusedIndex]);

  useEffect(() => {
    const leaves = activeSubmenuDef?.children;
    if (!activeSubmenu || !leaves || subFocusedIndex < 0 || subFocusedIndex >= leaves.length) return;
    const leaf = leaves[subFocusedIndex];
    subItemRefs.current[leaf.id]?.focus();
  }, [activeSubmenu, activeSubmenuDef, subFocusedIndex]);

  // Global Alt + [Key] accelerators + Escape/outside click handling
  useEffect(() => {
    const handleGlobalKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && activeDropdown) {
        const triggerId = activeDropdown;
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
      if (triggerIsOverflow) {
        setActiveDropdown("overflow");
        setActiveSubmenu(null);
        setFocusedIndex(0);
      } else {
        setActiveDropdown(matched.id);
        setActiveSubmenu(null);
        setFocusedIndex(0);
      }
    };

    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      const clickedTrigger = Object.values(triggerRefs.current).some(
        (el) => el && el.contains(target),
      );
      if (clickedTrigger) return;
      if (dropdownRef.current && dropdownRef.current.contains(target)) return;
      if (submenuRef.current && submenuRef.current.contains(target)) return;
      closeMenus();
    };

    window.addEventListener("keydown", handleGlobalKeyDown, { capture: true });
    document.addEventListener("mousedown", handlePointerDown);
    return () => {
      window.removeEventListener("keydown", handleGlobalKeyDown, { capture: true });
      document.removeEventListener("mousedown", handlePointerDown);
    };
  }, [activeDropdown, activeModuleId, menuItems, overflowItems, closeMenus, clearHoverCloseTimer, executeLeaf]);

  const isCategoryActive = useCallback(
    (item: MenuItemDef): boolean => {
      if (item.moduleId === activeModuleId) return true;
      if (item.id === "home" && (activeModuleId === "dashboard" || activeModuleId === "launchpad" || activeModuleId === "workspaces")) {
        return true;
      }
      const checkChildren = (children?: MenuItemDef[]): boolean =>
        Boolean(children?.some((c) => c.moduleId === activeModuleId || checkChildren(c.children)));
      return checkChildren(item.children);
    },
    [activeModuleId],
  );

  const openMenuAtTopIndex = useCallback(
    (index: number) => {
      const bounded = ((index % visibleItems.length) + visibleItems.length) % visibleItems.length;
      const next = visibleItems[bounded];
      if (!next) return;
      clearHoverCloseTimer();
      triggerRefs.current[next.id]?.focus();
      if (next.children?.length) {
        setActiveDropdown(next.id);
        setActiveSubmenu(null);
        setFocusedIndex(0);
      } else {
        setActiveDropdown(null);
        setActiveSubmenu(null);
        setFocusedIndex(-1);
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
    if (activeDropdown === item.id) {
      closeMenus();
    } else {
      setActiveDropdown(item.id);
      setActiveSubmenu(null);
      setFocusedIndex(-1);
      setSubFocusedIndex(-1);
    }
  };

  const handleTriggerHover = (item: MenuItemDef) => {
    clearHoverCloseTimer();
    if (item.children?.length) {
      setActiveDropdown(item.id);
      setActiveSubmenu(null);
      setFocusedIndex(-1);
      setSubFocusedIndex(-1);
    } else if (activeDropdown) {
      closeMenus();
    }
  };

  const handleTriggerKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, item: MenuItemDef, idx: number) => {
    if (e.key === "ArrowDown" && item.children?.length) {
      e.preventDefault();
      clearHoverCloseTimer();
      setActiveDropdown(item.id);
      setActiveSubmenu(null);
      setFocusedIndex(0);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      openMenuAtTopIndex(idx + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      openMenuAtTopIndex(idx - 1);
    }
  };

  const handleDropdownKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const children = currentActiveItem?.children ?? [];
    if (!children.length) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setFocusedIndex((prev) => (prev + 1) % children.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setFocusedIndex((prev) => (prev <= 0 ? children.length - 1 : prev - 1));
    } else if (e.key === "Home") {
      e.preventDefault();
      setFocusedIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setFocusedIndex(children.length - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      const curr = children[focusedIndex];
      if (curr?.children?.length) {
        setActiveSubmenu(curr.id);
        setSubFocusedIndex(0);
      } else if (activeDropdown && activeDropdown !== "overflow") {
        const curTopIdx = visibleItems.findIndex((v) => v.id === activeDropdown);
        if (curTopIdx >= 0) openMenuAtTopIndex(curTopIdx + 1);
      }
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      if (activeDropdown && activeDropdown !== "overflow") {
        const curTopIdx = visibleItems.findIndex((v) => v.id === activeDropdown);
        if (curTopIdx >= 0) openMenuAtTopIndex(curTopIdx - 1);
      }
    } else if (e.key === "Enter" || e.key === " ") {
      const curr = children[focusedIndex];
      if (!curr) return;
      e.preventDefault();
      if (curr.children?.length) {
        setActiveSubmenu(curr.id);
        setSubFocusedIndex(0);
      } else {
        executeLeaf(curr);
      }
    }
  };

  const handleSubmenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const leaves = activeSubmenuDef?.children ?? [];
    if (!leaves.length) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSubFocusedIndex((prev) => (prev + 1) % leaves.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSubFocusedIndex((prev) => (prev <= 0 ? leaves.length - 1 : prev - 1));
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const parentId = activeSubmenuDef?.id;
      setActiveSubmenu(null);
      setSubFocusedIndex(-1);
      if (parentId) childItemRefs.current[parentId]?.focus();
    } else if (e.key === "Enter" || e.key === " ") {
      const leaf = leaves[subFocusedIndex];
      if (!leaf) return;
      e.preventDefault();
      executeLeaf(leaf);
    }
  };

  const getDropdownCoords = () => {
    if (!activeDropdown) return null;
    const triggerEl = triggerRefs.current[activeDropdown];
    if (!triggerEl) return null;
    const rect = triggerEl.getBoundingClientRect();
    const dropdownWidth = 256;
    let left = rect.left;
    if (typeof window !== "undefined" && left + dropdownWidth > window.innerWidth - 12) {
      left = Math.max(12, window.innerWidth - dropdownWidth - 12);
    }
    return { top: rect.bottom + 2, left };
  };

  const getSubmenuCoords = () => {
    if (!activeSubmenu) return null;
    const childEl = childItemRefs.current[activeSubmenu];
    if (!childEl) return null;
    const rect = childEl.getBoundingClientRect();
    const submenuWidth = 224;
    let left = rect.right + 2;
    if (typeof window !== "undefined" && left + submenuWidth > window.innerWidth - 12) {
      left = Math.max(12, rect.left - submenuWidth - 2);
    }
    let top = rect.top;
    if (typeof window !== "undefined" && top + 240 > window.innerHeight - 12) {
      top = Math.max(12, window.innerHeight - 252);
    }
    return { top, left };
  };

  const dropdownCoords = getDropdownCoords();
  const submenuCoords = getSubmenuCoords();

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
            const isActive = isCategoryActive(item);
            const isOpen = activeDropdown === item.id;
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
                className={`px-3 py-1.5 rounded-md text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                  isOpen || isActive
                    ? "bg-white/20 text-white font-semibold shadow-2xs"
                    : "text-blue-100 hover:text-white hover:bg-white/12"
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
                if (activeDropdown === "overflow") {
                  closeMenus();
                } else {
                  setActiveDropdown("overflow");
                  setActiveSubmenu(null);
                  setFocusedIndex(-1);
                }
              }}
              onMouseEnter={() => {
                clearHoverCloseTimer();
                setActiveDropdown("overflow");
                setActiveSubmenu(null);
              }}
              className={`px-2.5 py-1.5 rounded-md text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 ${
                activeDropdown === "overflow" || overflowItems.some(isCategoryActive)
                  ? "bg-white/20 text-white font-semibold shadow-2xs"
                  : "text-blue-100 hover:text-white hover:bg-white/12"
              }`}
              aria-expanded={activeDropdown === "overflow"}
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

      {/* Portal-Anchored Progressive Disclosure Dropdown */}
      {typeof document !== "undefined" &&
        activeDropdown &&
        dropdownCoords &&
        currentActiveItem &&
        currentActiveItem.children &&
        createPortal(
          <div
            ref={dropdownRef}
            role="menu"
            aria-label={`${currentActiveItem.label} Submenu`}
            data-testid={`topbar-dropdown-${currentActiveItem.id}`}
            onMouseEnter={clearHoverCloseTimer}
            onMouseLeave={scheduleHoverClose}
            onKeyDown={handleDropdownKeyDown}
            style={{
              position: "fixed",
              top: `${dropdownCoords.top}px`,
              left: `${dropdownCoords.left}px`,
              zIndex: 9999,
            }}
            className="w-64 max-h-[calc(100vh-64px)] overflow-y-auto bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 py-1.5 select-none"
          >
            {activeDropdown === "overflow" && (
              <div className="px-3 py-1 mb-1 text-[10px] font-mono uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
                Additional Modules
              </div>
            )}

            {currentActiveItem.children.map((child, childIdx) => {
              const hasSubChildren = Boolean(child.children && child.children.length > 0);
              const isChildActive =
                activeModuleId === child.moduleId ||
                Boolean(child.children?.some((sc) => sc.moduleId === activeModuleId));
              const isSubOpen = activeSubmenu === child.id;
              const isKeyboardHighlighted = focusedIndex === childIdx;

              return (
                <div key={child.id} className="relative">
                  <button
                    ref={(el) => {
                      childItemRefs.current[child.id] = el;
                    }}
                    type="button"
                    role="menuitem"
                    tabIndex={isKeyboardHighlighted ? 0 : -1}
                    aria-haspopup={hasSubChildren ? "menu" : undefined}
                    aria-expanded={hasSubChildren ? isSubOpen : undefined}
                    onClick={() => {
                      if (hasSubChildren) {
                        setActiveSubmenu(isSubOpen ? null : child.id);
                      } else {
                        executeLeaf(child);
                      }
                    }}
                    onMouseEnter={() => {
                      setFocusedIndex(childIdx);
                      if (hasSubChildren) {
                        setActiveSubmenu(child.id);
                      } else {
                        setActiveSubmenu(null);
                      }
                    }}
                    className={`w-full text-left px-3.5 py-2 text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer focus:outline-none ${
                      isKeyboardHighlighted || isChildActive || isSubOpen
                        ? "bg-slate-100 dark:bg-slate-800 text-[#0f2b63] dark:text-blue-300 font-semibold"
                        : "hover:bg-slate-50 dark:hover:bg-slate-800/70"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 truncate">
                      {child.icon && (
                        <span className="material-symbols-outlined text-[16px] text-slate-400 dark:text-slate-500 shrink-0">
                          {child.icon}
                        </span>
                      )}
                      <span className="truncate">{child.label}</span>
                    </div>
                    {child.shortcutBadge && (
                      <kbd className="shrink-0 rounded bg-amber-50 dark:bg-amber-950/70 border border-amber-200/80 dark:border-amber-800 px-1.5 py-0.5 text-[10px] font-mono font-bold text-amber-800 dark:text-amber-300">
                        {child.shortcutBadge}
                      </kbd>
                    )}
                    {hasSubChildren && (
                      <span className="material-symbols-outlined text-[15px] text-slate-400 dark:text-slate-500 shrink-0">
                        chevron_right
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>,
          document.body,
        )}

      {/* Portal-Anchored Nested Secondary Submenu */}
      {typeof document !== "undefined" &&
        activeSubmenu &&
        submenuCoords &&
        activeSubmenuDef &&
        activeSubmenuDef.children &&
        createPortal(
          <div
            ref={submenuRef}
            role="menu"
            aria-label={`${activeSubmenuDef.label} Submenu`}
            onMouseEnter={clearHoverCloseTimer}
            onMouseLeave={scheduleHoverClose}
            onKeyDown={handleSubmenuKeyDown}
            style={{
              position: "fixed",
              top: `${submenuCoords.top}px`,
              left: `${submenuCoords.left}px`,
              zIndex: 10000,
            }}
            className="w-56 max-h-[calc(100vh-64px)] overflow-y-auto bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-800 py-1.5 select-none"
          >
            <div className="px-3 py-1 mb-1 text-[10px] font-mono uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800">
              {activeSubmenuDef.label}
            </div>
            {activeSubmenuDef.children.map((leaf, leafIdx) => {
              const isLeafActive = activeModuleId === leaf.moduleId;
              const isKeyboardHighlighted = subFocusedIndex === leafIdx;

              return (
                <button
                  key={leaf.id}
                  ref={(el) => {
                    subItemRefs.current[leaf.id] = el;
                  }}
                  type="button"
                  role="menuitem"
                  tabIndex={isKeyboardHighlighted ? 0 : -1}
                  onMouseEnter={() => setSubFocusedIndex(leafIdx)}
                  onClick={() => executeLeaf(leaf)}
                  className={`w-full text-left px-3.5 py-2 text-xs flex items-center gap-2.5 transition-colors cursor-pointer focus:outline-none ${
                    isKeyboardHighlighted || isLeafActive
                      ? "bg-slate-100 dark:bg-slate-800 text-[#0f2b63] dark:text-blue-300 font-semibold"
                      : "hover:bg-slate-50 dark:hover:bg-slate-800/70"
                  }`}
                >
                  {leaf.icon && (
                    <span className="material-symbols-outlined text-[16px] text-slate-400 dark:text-slate-500 shrink-0">
                      {leaf.icon}
                    </span>
                  )}
                  <span className="truncate">{leaf.label}</span>
                </button>
              );
            })}
          </div>,
          document.body,
        )}
    </>
  );
};
