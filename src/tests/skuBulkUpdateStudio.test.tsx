// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-20
 * Modified     : 2026-12-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Frontend Test Suite — ItemMasterStudio Multi-Attribute Update Diff Preview
 */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ItemMasterStudio } from "../components/itemMaster/ItemMasterStudio";

const mockApiFetchV1 = vi.hoisted(() => vi.fn());

vi.mock("../lib/apiFetchV1.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/apiFetchV1")>();
  return {
    ...actual,
    apiFetchV1: mockApiFetchV1,
  };
});

async function flushTimers(ms = 420) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms));
  });
}

function setReactControlValue(
  el: HTMLTextAreaElement | HTMLSelectElement,
  value: string
) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLSelectElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Part 2 — ItemMasterStudio Multi-Attribute Update Diff Preview", () => {
  beforeEach(() => {
    mockApiFetchV1.mockReset();
    mockApiFetchV1.mockImplementation(async (path: string, opts?: any) => {
      if (path.includes("/attributes/definitions")) return [];
      if (path.includes("/masters/lookup/barcode_classification/values")) {
        return [
          { code: "GS1", name: "GS1" },
          { code: "UNREGISTERED", name: "Unregistered" },
          { code: "EAN", name: "EAN" },
        ];
      }
      if (path === "/universal-import/preview") {
        const body = typeof opts?.body === "string" ? JSON.parse(opts.body) : opts?.body;
        const mode = body?.existing_match_mode || "SKIP";
        return {
          summary: {
            total_rows: 1,
            valid_rows: 1,
            existing_update_rows: mode === "UPDATE_METADATA_AND_PRICE" ? 1 : 0,
            status: "READY_FOR_IMPORT",
          },
          approved_values_map: {},
          reconciliation_report: [
            {
              row_number: 1,
              barcode: "8904551008800",
              sku: "SKU-UPD-1",
              status: "VALID",
              reconciliation_state: mode === "UPDATE_METADATA_AND_PRICE" ? "EXISTING_UPDATE" : "EXISTING_MATCH",
              action: mode === "UPDATE_METADATA_AND_PRICE" ? "UPDATE" : "SKIP",
              errors: [],
              warnings:
                mode === "UPDATE_METADATA_AND_PRICE"
                  ? ["Stock warning: SKU 'SKU-UPD-1' currently holds 12 unit(s) in stock."]
                  : [],
              update_diff:
                mode === "UPDATE_METADATA_AND_PRICE"
                  ? {
                      variant_id: "var-1",
                      variant_sku: "SKU-UPD-1",
                      barcode: "8904551008800",
                      matched_by: "BARCODE",
                      stock_qty: 12,
                      changes: [
                        { field: "mrp", label: "MRP", old_value: 1999, new_value: 2499 },
                        { field: "selling_price", label: "Sale Price", old_value: 1499, new_value: 1899 },
                      ],
                    }
                  : null,
            },
          ],
        };
      }
      return {};
    });
  });

  it("renders Old -> New Diff column and passes existing_match_mode to preview", async () => {
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <ItemMasterStudio currentUser={{ role: "MANAGER", name: "Mgr" }} />
      );
    });
    await flushTimers(50);

    const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();

    await act(async () => {
      setReactControlValue(
        textarea,
        "Barcode\tMRP\tSale Price\tColor\n8904551008800\t2499\t1899\tTAN"
      );
    });
    await flushTimers(450);

    // Switch mode to UPDATE_METADATA_AND_PRICE from toolbar
    const modeSelect = container.querySelector(
      '[data-testid="studio-existing-match-mode"]'
    ) as HTMLSelectElement;
    expect(modeSelect).toBeTruthy();
    await act(async () => {
      setReactControlValue(modeSelect, "UPDATE_METADATA_AND_PRICE");
    });
    await flushTimers(450);

    const previewCalls = mockApiFetchV1.mock.calls.filter(
      ([url]) => url === "/universal-import/preview"
    );
    expect(previewCalls.length).toBeGreaterThanOrEqual(2);
    const lastPayload = previewCalls[previewCalls.length - 1][1]?.body;
    expect(lastPayload?.existing_match_mode).toBe("UPDATE_METADATA_AND_PRICE");

    const diffCell = container.querySelector('[data-testid="row-diff-cell-1"]');
    expect(diffCell).toBeTruthy();
    expect(diffCell?.textContent).toContain("SKU-UPD-1");
    expect(diffCell?.textContent).toContain("Stock: 12");
    expect(diffCell?.textContent).toContain("MRP:");
    expect(diffCell?.textContent).toContain("1999");
    expect(diffCell?.textContent).toContain("2499");
    expect(diffCell?.textContent).toContain("Sale Price:");
    expect(diffCell?.textContent).toContain("1499");
    expect(diffCell?.textContent).toContain("1899");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
