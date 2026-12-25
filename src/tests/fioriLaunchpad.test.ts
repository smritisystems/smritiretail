/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.98.0
 * Created      : 2026-08-19
 * Modified     : 2026-10-17
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 */

import { describe, it, expect } from "vitest";
import {
  LAUNCHPAD_CATALOG,
  getVisibleLaunchpadTiles,
  getQuickActionTiles,
  synthesizeLaunchpadCatalogWithRemoteMenus,
} from "../components/launchpad/launchpadCatalog.ts";

const REGISTERED_APP_TABS = [
  "dashboard",
  "launchpad",
  "billing-workspace",
  "sales",
  "customer-master",
  "customer-price-group",
  "crm",
  "loyalty",
  "profiles",
  "sales-promotions",
  "purchase",
  "procurement-visual-reports",
  "grn-studio",
  "supplier-mgmt",
  "vendor-360",
  "business-ledger",
  "accounting-sync",
  "report-designer",
  "visual-reports",
  "item-master",
  "item-create-grid",
  "barcode",
  "barcode-management",
  "price-revision",
  "stock-ledger",
  "wms-dashboard",
  "masters",
  "ufe",
  "formulas",
  "psv",
  "document-series",
  "approval-matrix",
  "staff-management",
  "store-directory",
  "muster-roll",
  "user-profile",
  "print-studio",
  "print-history",
  "terms-engine",
  "data-exchange",
  "database-manager",
  "company-profile",
  "company-setup",
  "about-smriti",
  "dev-tracker",
  "security-management",
  "menu-manager",
  "day-close",
  "audit-logs",
  "store-policies",
  "legacy-migration",
  "physical-stock",
  "wiki",
  "training-academy",
  "ewaybill-management",
  "system-parameters",
  "supplier-dashboard",
  "propos-workspace",
  "document-studio",
  "bulk-import-sheet",
  "databridge",
  "legacy-telemetry",
  "backup-restore"
];

describe("Fiori Launchpad Canonical Routing & Catalog Integrity", () => {
  it("should resolve the shell home item to the Launchpad route", async () => {
    const { resolveNavigation } = await import("../components/shell/navigationResolver.ts");
    expect(resolveNavigation({ context: "launchpad" }).items[0]).toMatchObject({
      id: "launchpad",
      title: "SMRITI Launchpad",
    });
    expect(resolveNavigation({ context: "launchpad" }).nextBestAction).toMatchObject({
      id: "launchpad",
    });
  });

  it("should have all launchpad tile IDs in registered App tabs", () => {
    LAUNCHPAD_CATALOG.forEach((tile) => {
      expect(REGISTERED_APP_TABS).toContain(tile.id);
    });
  });

  it("should not contain deprecated legacy underscore tile IDs", () => {
    const invalidIds = ["item_master", "inventory", "suppliers", "reports", "dev_tracker", "system", "grn", "settings", "about"];
    LAUNCHPAD_CATALOG.forEach((tile) => {
      expect(invalidIds).not.toContain(tile.id);
    });
  });

  it("should group all tiles into valid enterprise operational sections", () => {
    const expectedGroups = [
      "Retail Operations",
      "Master Data & Stock",
      "Finance & Ledgers",
      "Documents & Print",
      "Data & Config",
      "System & Operations"
    ];

    const actualGroups = Array.from(new Set(LAUNCHPAD_CATALOG.map((t) => t.group)));
    expect(actualGroups.sort()).toEqual(expectedGroups.sort());
  });

  it("should have unique IDs for every launchpad tile", () => {
    const ids = LAUNCHPAD_CATALOG.map((t) => t.id);
    const uniqueIds = new Set(ids);
    expect(ids.length).toBe(uniqueIds.size);
  });

  it("should merge legacy billing menu routes into one canonical launchpad tile", () => {
    const merged = synthesizeLaunchpadCatalogWithRemoteMenus([
      { id: "menu-pos", title: "POS Billing", route: "/pos", module: "sales" },
      { id: "menu-credit-billing", title: "Credit Billing", route: "/credit-billing", module: "sales" },
      { id: "menu-dist-invoice", title: "Distributor Invoice", route: "/dist-invoice", module: "sales" },
      { id: "menu-sales", title: "Sales", route: "/sales", module: "sales" },
    ]);

    expect(merged.filter((tile) => tile.id === "billing-workspace")).toHaveLength(1);
    expect(merged.some((tile) => tile.id === "credit-billing" || tile.id === "dist-invoice")).toBe(false);
    expect(merged.find((tile) => tile.id === "billing-workspace")?.title).toBe("Billing Workspace");
    expect(merged.find((tile) => tile.id === "sales")?.title).toBe("Sales Documents");
  });

  it("should have primary quick actions defined for mobile/touch fast-switching", () => {
    const quickActions = LAUNCHPAD_CATALOG.filter((t) => t.isQuickAction);
    expect(quickActions.length).toBeGreaterThanOrEqual(4);
    const qaIds = quickActions.map((t) => t.id);
    const shortcutKeys = quickActions.filter(tile => tile.shortcut).map(tile => tile.shortcut!.toLowerCase());
    expect(qaIds).not.toContain("pos");
    expect(qaIds).toContain("item-master");
    expect(qaIds).toContain("stock-ledger");
    expect(qaIds).not.toContain("create-tax-invoice");
    expect(new Set(shortcutKeys).size).toBe(shortcutKeys.length);
    expect(quickActions.find(tile => tile.id === "item-master")?.shortcut).toBe("F3");
  });

  it("should allow cashiers access to core POS, Item Master, and Stock Ledger", () => {
    const cashierTiles = getVisibleLaunchpadTiles("CASHIER");
    const cashierIds = cashierTiles.map((t) => t.id);
    expect(cashierIds).not.toContain("pos");
    expect(cashierIds).toContain("item-master");
    expect(cashierIds).toContain("stock-ledger");
    expect(cashierIds).not.toContain("company-setup");
    expect(cashierIds).not.toContain("ufe");
  });

  it("should return all tiles for SYSADMIN", () => {
    const sysAdminTiles = getVisibleLaunchpadTiles("SYSADMIN");
    expect(sysAdminTiles.length).toBe(LAUNCHPAD_CATALOG.length);
  });

  it("should deny access by default when user role is null, undefined, or empty", () => {
    const nullRoleTiles = getVisibleLaunchpadTiles(null);
    const undefinedRoleTiles = getVisibleLaunchpadTiles(undefined);
    const emptyRoleTiles = getVisibleLaunchpadTiles("");

    [nullRoleTiles, undefinedRoleTiles, emptyRoleTiles].forEach((tiles) => {
      const ids = tiles.map((t) => t.id);
      expect(ids).not.toContain("company-setup");
      expect(ids).not.toContain("ufe");
      expect(ids).not.toContain("dev-tracker");
      expect(ids).not.toContain("staff-management");
      expect(ids).not.toContain("approval-matrix");
      expect(ids).not.toContain("audit-logs");
    });
  });

  it("should return quick actions filtered by role", () => {
    const cashierQA = getQuickActionTiles("CASHIER");
    expect(cashierQA.length).toBeGreaterThanOrEqual(4);
    const qaIds = cashierQA.map((t) => t.id);
    expect(qaIds).not.toContain("pos");
    expect(qaIds).toContain("item-master");
  });

  it("should register system-parameters studio in catalog and resolve in system navigation context", async () => {
    const paramTile = LAUNCHPAD_CATALOG.find((t) => t.id === "system-parameters");
    expect(paramTile).toBeDefined();
    expect(paramTile?.title).toBe("System Parameters Studio");
    expect(paramTile?.group).toBe("System & Operations");
    expect(paramTile?.roles).toContain("SYSADMIN");
    expect(paramTile?.roles).toContain("MANAGER");

    const { resolveNavigation } = await import("../components/shell/navigationResolver.ts");
    const sysNav = resolveNavigation({ context: "system" });
    expect(sysNav.items.some((item) => item.id === "system-parameters")).toBe(true);
  });
});
