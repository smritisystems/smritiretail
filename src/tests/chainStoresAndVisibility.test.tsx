// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Frontend Unit Tests — HO Chain Stores, Stock across Chain & Multi-Brand Visibility
 */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StoreDirectoryWs } from "../components/store/StoreDirectoryWs";
import { ENTERPRISE_MENU_ITEMS, flattenMenuSearchCatalog } from "../components/shell/EnterpriseMenuBar";
import { mapModuleId } from "../components/shell/TabRenderer";
import * as apiFetchModule from "../lib/apiFetchV1";

describe("HO Chain Stores & Multi-Brand / Multi-Principal Visibility", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);

    vi.spyOn(apiFetchModule, "apiFetchV1").mockImplementation(async (path: string) => {
      if (path.startsWith("/chain-stores/network")) {
        return {
          nodes: [
            {
              id: "INTERNAL_BRANCH:br-ho",
              node_kind: "INTERNAL_BRANCH",
              canonical_id: "br-ho",
              store_code: "HO-MUM",
              store_name: "Mumbai Head Office",
              host_id: "COMP-001",
              host_name: "Company Owned Branch",
              address: "Andheri East",
              city: "Mumbai",
              state: "Maharashtra",
              state_code: "27",
              pincode: "400069",
              gstin: "27AABCS1429B1ZS",
              phone: "",
              email: "",
              is_default: true,
              status: "ACTIVE",
              assigned_staff_count: 5,
              policy: {
                id: "CNP-1",
                chain_node_type: "HEAD_OFFICE",
                parent_branch_id: null,
                default_warehouse_id: null,
                visibility_group_code: "MUMBAI_WEST",
                allow_goods_inward: true,
                allow_goods_outward: true,
                allow_inter_branch_indent: true,
                is_ho: true,
                linked_customer_id: null,
                linked_vendor_id: null,
                transfer_price_book_id: null,
                buying_factor: 1,
                selling_factor: 1,
                transfer_markup_pct: 0,
                credit_limit: null,
                franchise_margin_pct: null,
                settlement_bank_json: {},
                shoper_comp_code: "A01",
                shoper_environment: "Distributor",
                flat_file_format: "JSON_API",
                flat_file_delimiter: ";",
                sync_mode: "ONLINE",
                sync_endpoint: null,
                notes: null,
              },
            },
          ],
          visibility_groups: ["MAIN_CHAIN", "MUMBAI_WEST"],
          my_visibility_scope: {
            scope_mode: "SCOPED",
            profile_code: "CAMPUS_REP",
            profile_name: "Campus Brand Promoter",
            allowed_visibility_groups: ["MUMBAI_WEST"],
            allowed_branch_ids: ["br-ho"],
            allowed_warehouse_ids: [],
            allowed_customer_store_ids: [],
            allowed_brands: ["CAMPUS"],
            allowed_principal_ids: ["party-campus"],
            allowed_categories: [],
            mask_cost_and_margin: true,
            allow_cross_chain_stock_view: true,
          },
        };
      }
      if (path.startsWith("/chain-stores/stock-across-chain")) {
        return {
          scope: {
            scope_mode: "SCOPED",
            profile_code: "CAMPUS_REP",
            profile_name: "Campus Brand Promoter",
            allowed_visibility_groups: ["MUMBAI_WEST"],
            allowed_branch_ids: ["br-ho"],
            allowed_warehouse_ids: [],
            allowed_customer_store_ids: [],
            allowed_brands: ["CAMPUS"],
            allowed_principal_ids: ["party-campus"],
            allowed_categories: [],
            mask_cost_and_margin: true,
            allow_cross_chain_stock_view: true,
          },
          nodes: [],
          summary: { skus_shown: 1, total_chain_qty: 24, locations_visible: 2 },
          rows: [
            {
              product_id: "prod-1",
              sku: "CMP-RUN-42",
              barcode: "8901234567890",
              name: "Campus Runner Shoe",
              brand: "CAMPUS",
              category: "Footwear",
              style_code: "RUN-100",
              color: "BLK",
              size: "42",
              vendor_code: "V-CMP",
              mrp: 1999,
              selling_price: 1999,
              cost_price: null,
              cost_masked: true,
              total_chain_qty: 24,
              warehouses: [{ code: "WH-MUM", name: "Mumbai Godown", qty: 18, visibility_group: "MUMBAI_WEST" }],
              partner_stores: [{ code: "SIS-1888", name: "Reliance Centro Bandra", qty: 6, visibility_group: "MUMBAI_WEST" }],
            },
          ],
        };
      }
      if (path.startsWith("/chain-stores/visibility-profiles")) {
        return [
          {
            id: "VSP-1",
            profile_code: "CAMPUS_REP",
            name: "Campus Brand Promoter",
            subject_type: "PROMOTER",
            subject_id: "usr-101",
            scope_mode: "SCOPED",
            allowed_visibility_groups: ["MUMBAI_WEST"],
            allowed_branch_ids: ["br-ho"],
            allowed_warehouse_ids: [],
            allowed_customer_store_ids: [],
            allowed_brands: ["CAMPUS"],
            allowed_principal_ids: ["party-campus"],
            allowed_categories: [],
            mask_cost_and_margin: true,
            allow_cross_chain_stock_view: true,
            is_active: true,
          },
        ];
      }
      if (path.startsWith("/chain-stores/visibility-metadata")) {
        return {
          brands: ["CAMPUS", "WOODLAND"],
          principals: [{ id: "party-campus", code: "V-CMP", name: "Campus Activewear Ltd", source: "PARTY" }],
          users: [{ id: "usr-101", username: "promoter1", full_name: "Amit Promoter", role: "CASHIER" }],
          customers: [],
          branches: [{ id: "br-ho", code: "HO-MUM", name: "Mumbai Head Office" }],
          warehouses: [{ id: "wh-mum", code: "WH-MUM", name: "Mumbai Godown" }],
        };
      }
      return { success: true };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container?.remove();
  });

  it("deep-links HO Chain Stores, Stock across Chain, Multi-Brand Visibility, and Franchisee menus", () => {
    expect(mapModuleId("store-directory")).toBe("store-directory");
    expect(mapModuleId("brand-principal-visibility")).toBe("brand-principal-visibility");
    expect(mapModuleId("menu-chain-visibility")).toBe("brand-principal-visibility");
    expect(mapModuleId("chain-stock-matrix")).toBe("chain-stock-matrix");
    expect(mapModuleId("franchisee-details")).toBe("franchisee-details");

    const catalog = flattenMenuSearchCatalog(ENTERPRISE_MENU_ITEMS);
    expect(catalog.some((e) => e.label === "HO Chain Stores" && e.moduleId === "store-directory")).toBe(true);
    expect(catalog.some((e) => e.label === "Multi-Brand & Principal Visibility" && e.moduleId === "brand-principal-visibility")).toBe(true);
    expect(catalog.some((e) => e.label === "Stock across Chain" && e.moduleId === "chain-stock-matrix")).toBe(true);
  });

  it("renders HO Chain Stores network, Stock across Chain cost masking, and Multi-Brand visibility policies", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(<StoreDirectoryWs initialTab="network" />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("HO-MUM");
    expect(container.textContent).toContain("MUMBAI_WEST");
    expect(container.textContent).toContain("Campus Brand Promoter");

    const stockTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes("Stock across Chain"),
    ) as HTMLButtonElement;
    await act(async () => {
      stockTab.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("CMP-RUN-42");
    expect(container.textContent).toContain("WH-MUM: 18");
    expect(container.textContent).toContain("SIS-1888: 6");
    expect(container.textContent).toContain("Masked");

    const visTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes("Multi-Brand & Principal Visibility"),
    ) as HTMLButtonElement;
    await act(async () => {
      visTab.click();
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("CAMPUS_REP");
    expect(container.textContent).toContain("Brand: CAMPUS");
    expect(container.textContent).toContain("Principal: party-campus");

    await act(async () => {
      root.unmount();
    });
  });
});
