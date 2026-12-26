/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.1
 * Created      : 2026-10-24
 * Modified     : 2026-10-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 */

import { isFeatureEnabled, type FeatureFlagKey } from "../../config/featureFlags";

export interface NavigationNode {
  id: string;
  moduleId?: string;
  featureFlag?: FeatureFlagKey;
  children?: NavigationNode[];
}

const MODULE_ALIASES: Record<string, string[]> = {
  grn: ["grn-studio", "goods-receipt"],
  "grn-studio": ["grn", "goods-receipt"],
  "goods-receipt": ["grn", "grn-studio"],
  "supplier-mgmt": ["vendor-360", "vendor-master", "vendors"],
  "vendor-360": ["supplier-mgmt", "vendor-master", "vendors"],
  "vendor-master": ["supplier-mgmt", "vendor-360", "vendors"],
  vendors: ["supplier-mgmt", "vendor-360", "vendor-master"],
  "b2b-dispatch-studio": ["dispatch-studio"],
  "dispatch-studio": ["b2b-dispatch-studio"],
  "billing-workspace": [
    "billing",
    "desktop-billing",
    "pos",
    "sales",
    "credit-billing",
    "credit_billing",
    "credit-sale",
    "credit-tax-invoice",
    "credit_tax_invoice",
    "credit-note",
    "credit_note",
    "tax-invoice",
    "dist-invoice",
    "create-tax-invoice",
    "sales-return",
    "sales_return",
  ],
  "desktop-billing": ["billing", "billing-workspace", "pos", "sales"],
  billing: ["desktop-billing", "billing-workspace", "pos", "sales"],
  pos: ["billing", "billing-workspace", "desktop-billing", "sales"],
  sales: ["billing", "billing-workspace", "desktop-billing", "pos"],
  "company-profile": ["company-setup"],
  "company-setup": ["company-profile"],
  "gst-tax-master": ["duties-taxes", "tax-master", "hsn-master", "item-master", "masters"],
  "gst-tax-purchase": ["gst-tax-master", "duties-taxes", "tax-master", "hsn-master", "item-master", "masters"],
  "gst-tax-masters": ["gst-tax-master", "duties-taxes", "tax-master", "hsn-master", "item-master", "masters"],
  "gst-tax-revisions": ["gst-tax-master", "duties-taxes", "tax-master", "hsn-master", "item-master", "masters"],
  "payment-modes": ["profiles", "masters", "company-setup", "item-master", "billing"],
  "merchandise-hierarchy": ["item-classification", "masters", "item-master"],
  "size-management": ["masters", "item-master"],
  "size-mgmt": ["masters", "item-master"],
  "item-create-grid": ["item-master", "inventory"],
  "store-directory": ["masters", "company-setup", "profiles"],
  "brand-principal-visibility": ["store-directory", "masters", "company-setup", "psv"],
  "chain-stock-matrix": ["store-directory", "reports", "visual-reports", "psv", "masters"],
  "franchisee-details": ["store-directory", "business-ledger", "masters", "company-setup"],
  "system-parameters": ["masters", "company-setup", "profiles"],
  "personnel-catalogue": ["staff-management", "commission-workspace", "masters"],
  "commission-workspace": ["staff-management", "masters"],
  "barcode-management": ["barcode", "item-master", "masters"],
  "bulk-import-sheet": ["item-master", "data-exchange", "masters"],
  "store-policies": ["masters", "profiles", "terms-engine"],
  "communicator": ["crm", "masters"],
  "sales-factors": ["price-revision", "terms-engine", "billing-workspace", "item-master"],
  "customer-price-group": ["customer-master", "corporate-customer-360", "crm", "price-revision", "masters"],
  wms: ["stock-ledger", "inventory", "grn-studio", "physical-stock"],
  "goods-outwards": ["wms", "stock-ledger", "inventory", "grn-studio"],
  "goods-outwards-sizewise": ["wms", "stock-ledger", "inventory", "grn-studio"],
  "stock-shifting": ["wms", "stock-ledger", "inventory", "grn-studio"],
  "stock-transfers": ["wms", "stock-ledger", "inventory", "grn-studio"],
  "store-godowns": ["store-directory", "masters", "inventory", "stock-ledger"],
  "till-open-drawer": ["day-close", "pos", "billing-workspace"],
  "till-reprint": ["print-history", "day-close", "pos", "billing-workspace"],
  "change-payment-mode": ["sales", "billing-workspace", "pos"],
  "sales-orders": ["sales", "billing-workspace", "desktop-billing", "pos"],
  "sales-order": ["sales-orders", "sales", "billing-workspace", "desktop-billing", "pos"],
  "sales_orders": ["sales-orders", "sales", "billing-workspace", "desktop-billing", "pos"],
  "sales-order-conversion": ["sales", "billing-workspace", "desktop-billing", "pos"],
  "pending-order-closure": ["sales", "billing-workspace", "desktop-billing", "pos"],
  "cc-submission": ["day-close", "business-ledger", "billing-workspace"],
  "cc-realisation": ["day-close", "business-ledger", "billing-workspace"],
  "credit-sale-opening": ["business-ledger", "billing-workspace"],
  "credit-sale-clear-cn": ["business-ledger", "billing-workspace"],
};

export function normalizeNavigationId(value: string): string {
  return value.trim().replace(/^\/+/, "").replace(/^menu-/i, "").toLowerCase();
}

export function isNavigationModuleAllowed(
  moduleId: string | undefined,
  resolvedNavigationIds: readonly string[] | null,
): boolean {
  if (!moduleId) return false;

  const normalizedId = normalizeNavigationId(moduleId);
  if (["home", "launchpad"].includes(normalizedId)) return true;
  if (resolvedNavigationIds === null) return true;
  if (!resolvedNavigationIds || resolvedNavigationIds.length === 0) return false;

  const allowedIds = new Set(resolvedNavigationIds.map(normalizeNavigationId));
  const candidates = [normalizedId, ...(MODULE_ALIASES[normalizedId] || [])];
  return candidates.some((candidate) => allowedIds.has(normalizeNavigationId(candidate)));
}

export function filterNavigationTree<T extends NavigationNode>(
  items: readonly T[],
  resolvedNavigationIds: readonly string[] | null,
  featureOverrides?: Partial<Record<FeatureFlagKey, boolean>>,
): T[] {
  return items.flatMap((item) => {
    if (!isFeatureEnabled(item.featureFlag, featureOverrides)) {
      return [];
    }

    const moduleAllowed = isNavigationModuleAllowed(
      item.moduleId || (item.id === "home" ? "launchpad" : item.id),
      resolvedNavigationIds,
    );
    const children = item.children?.length
      ? filterNavigationTree(item.children, resolvedNavigationIds, featureOverrides)
      : undefined;

    if (!moduleAllowed && !children?.length) return [];
    if (children) return [{ ...item, children } as T];
    return [item];
  });
}

export function filterContextualNavigation<T extends { id: string }>(
  items: readonly T[],
  activeModuleId: string,
  resolvedNavigationIds: readonly string[] | null,
): T[] {
  const activeModuleAllowed = isNavigationModuleAllowed(activeModuleId, resolvedNavigationIds);
  return items.filter((item) => {
    if (item.id === "launchpad") return true;
    if (item.id.startsWith("doc-")) return activeModuleAllowed;
    return isNavigationModuleAllowed(item.id, resolvedNavigationIds);
  });
}
