/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.1
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { renderToString } from "react-dom/server";
import * as apiModule from "../lib/apiFetchV1.ts";
import {
  buildDispatchFromPayload,
  fetchActiveDispatchWarehouses,
  pickDefaultDispatchWarehouse,
  resolveWarehouseStateCode,
  type DispatchWarehouseOption,
} from "../utils/dispatchWarehouse.ts";
import { TaxInvoiceDoc } from "../components/sales/components/TaxInvoiceDoc.tsx";
import type { TaxInvoiceDocumentState } from "../components/sales/types.ts";

describe("Dispatch Warehouse Wiring Across Billing & POS Screens", () => {
  const warehouses: DispatchWarehouseOption[] = [
    {
      id: "wh-transit-1",
      code: "WH-TR",
      name: "In-Transit",
      branch_id: "BR-MUM",
      is_transit: true,
      is_active: true,
      state: "Maharashtra",
      pincode: "400001",
    },
    {
      id: "wh-del-1",
      code: "WH-DEL",
      name: "Delhi Godown",
      branch_id: "BR-DEL",
      is_default_for_branch: false,
      is_central_godown: false,
      is_active: true,
      address: "Okhla Phase II",
      city: "New Delhi",
      state: "Delhi",
      pincode: "110020",
    },
    {
      id: "wh-mum-default",
      code: "WH-MUM-DEF",
      name: "Mumbai Flagship Depot",
      branch_id: "BR-MUM",
      is_default_for_branch: true,
      is_central_godown: true,
      is_active: true,
      address: "Andheri East",
      city: "Mumbai",
      state: "Maharashtra",
      pincode: "400069",
    },
    {
      id: "wh-inactive",
      code: "WH-OLD",
      name: "Closed Depot",
      branch_id: "BR-MUM",
      is_default_for_branch: true,
      is_active: false,
      state: "Maharashtra",
      pincode: "400001",
    },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("filters out inactive/deleted warehouses when fetching /wms/warehouses", async () => {
    vi.spyOn(apiModule, "apiFetchV1").mockResolvedValueOnce([
      ...warehouses,
      { id: "wh-deleted", code: "WH-X", name: "Deleted", is_active: true, is_deleted: true },
    ]);

    const active = await fetchActiveDispatchWarehouses();
    expect(active.map((w) => w.id)).toEqual(["wh-transit-1", "wh-del-1", "wh-mum-default"]);
  });

  it("returns empty array safely when /wms/warehouses request fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(apiModule, "apiFetchV1").mockRejectedValueOnce(new Error("Network error"));

    const active = await fetchActiveDispatchWarehouses();
    expect(active).toEqual([]);
  });

  it("picks default warehouse honoring branch default before central godown and excluding transit", () => {
    expect(pickDefaultDispatchWarehouse(warehouses, "BR-MUM")?.id).toBe("wh-mum-default");
    expect(pickDefaultDispatchWarehouse(warehouses, "BR-DEL")?.id).toBe("wh-del-1");
    expect(pickDefaultDispatchWarehouse(warehouses, "UNKNOWN")?.id).toBe("wh-mum-default");
    expect(pickDefaultDispatchWarehouse([], "BR-MUM")).toBeNull();
  });

  it("builds canonical dispatch_from_snapshot with state_code resolution", () => {
    expect(resolveWarehouseStateCode("Maharashtra", "")).toBe("27");
    expect(resolveWarehouseStateCode("Delhi", "")).toBe("07");
    expect(resolveWarehouseStateCode("", "29ABCDE1234F1Z5")).toBe("29");

    const built = buildDispatchFromPayload(warehouses[1], {
      companyName: "SMRITI Demo Co",
      companyGstin: "07ABCDE1234F1Z5",
    });
    expect(built.locationId).toBe("wh-del-1");
    expect(built.formattedAddress).toBe("Okhla Phase II, New Delhi, Delhi - 110020");
    expect(built.snapshot).toMatchObject({
      location_id: "wh-del-1",
      code: "WH-DEL",
      location_name: "Delhi Godown",
      state: "Delhi",
      state_code: "07",
      pincode: "110020",
      gstin: "07ABCDE1234F1Z5",
    });
  });

  it("TaxInvoiceDoc renders live dispatchWarehouses without hardcoded demo warehouse IDs or names", () => {
    const docState: TaxInvoiceDocumentState = {
      billType: "Tax Invoice",
      transactionMode: "Tax Invoice",
      docPrefix: "INV",
      docNo: "1",
      docDate: "2026-12-26",
      customerId: "CUST-1",
      customerCode: "C-1",
      customerName: "Retail Buyer",
      salesStaff: "Staff",
      items: [],
      transporterDetails: [],
      paymentDetails: [],
      addonsAndDeductions: [],
      documentRemarks: "",
      dispatchFromLocationId: "wh-mum-default",
      dispatchFromName: "Mumbai Flagship Depot",
      dispatchFromAddress: "Andheri East, Mumbai, Maharashtra - 400069",
      dispatchFromSnapshot: buildDispatchFromPayload(warehouses[2], { companyName: "Co", companyGstin: "" }).snapshot,
    };

    const html = renderToString(
      React.createElement(TaxInvoiceDoc, {
        docState,
        onChange: () => {},
        onCustomerSearchOpen: () => {},
        onAddCustomerOpen: () => {},
        onImportClick: () => {},
        onRecallClick: () => {},
        dispatchWarehouses: [warehouses[1], warehouses[2]],
        initialActivePopover: "dispatch",
      })
    );

    expect(html).toContain("WH-MUM-DEF");
    expect(html).toContain("Mumbai Flagship Depot");
    expect(html).toContain("Delhi Godown");
    expect(html).not.toContain("wh-ngp-001");
    expect(html).not.toContain("Nagpur Depot");
  });

  it("verifies DistTaxInvoice, BillingTerm, and SmritiBillingStudio payloads wire dispatch location fields", () => {
    const distSrc = fs.readFileSync(path.resolve("src/components/sales/DistTaxInvoice.tsx"), "utf8");
    expect(distSrc).toContain("dispatch_from_location_id: docState.dispatchFromLocationId || undefined");
    expect(distSrc).toContain("warehouse_id: docState.dispatchFromLocationId || undefined");
    expect(distSrc).toContain("dispatch_from_snapshot: docState.dispatchFromSnapshot || undefined");

    const termSrc = fs.readFileSync(path.resolve("src/components/billing/BillingTerm.tsx"), "utf8");
    expect(termSrc).toContain("dispatch_from_location_id: headerState.dispatchFromLocationId || null");
    expect(termSrc).toContain("warehouse_id: headerState.dispatchFromLocationId || null");
    expect(termSrc).toContain("dispatch_from_snapshot: headerState.dispatchFromSnapshot || null");

    const studioSrc = fs.readFileSync(path.resolve("src/components/billing/SmritiBillingStudio.tsx"), "utf8");
    expect(studioSrc).toContain("warehouse_id: selectedWarehouseId || undefined");
    expect(studioSrc).toContain("dispatch_from_location_id: selectedWarehouseId || undefined");
  });
});
