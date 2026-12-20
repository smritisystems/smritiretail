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
 * Classification: Frontend Test Suite — Barcode GS1 Reclassification UI
 */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  BarcodeManagementTab,
  extractBarcodesForBulkPromote,
} from "../components/BarcodeManagementTab";
import { SkuBarcodesModal } from "../components/itemMaster/modals/SkuBarcodesModal";

const mockApiFetchV1 = vi.hoisted(() => vi.fn());

vi.mock("../lib/apiFetchV1.ts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/apiFetchV1")>();
  return {
    ...actual,
    apiFetchV1: mockApiFetchV1,
  };
});

async function flushMicrotasks() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });
}

function setReactInputValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto =
    el instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

describe("Part 1 — GS1 Barcode Reclassification UI", () => {
  beforeEach(() => {
    mockApiFetchV1.mockReset();
  });

  it("extractBarcodesForBulkPromote parses Excel columns, CSV headers, and deduplicates", () => {
    expect(extractBarcodesForBulkPromote("")).toEqual([]);
    expect(
      extractBarcodesForBulkPromote(
        "Barcode\tSKU\n8904551008800\tSKU-1\n8904551008794\tSKU-2\n8904551008800\tSKU-1"
      )
    ).toEqual(["8904551008800", "8904551008794"]);
    expect(
      extractBarcodesForBulkPromote("8904551008787\n8904551008770\n")
    ).toEqual(["8904551008787", "8904551008770"]);
  });

  it("SkuBarcodesModal allows Promote to GS1 on delete-locked UNREGISTERED rows and blocks for Cashier", async () => {
    let promoted = false;
    mockApiFetchV1.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path.includes("/item-domain/lookups")) {
        return {
          dimensions: {
            barcode_classification: [
              { code: "GS1", name: "GS1 (Verified)" },
              { code: "UNREGISTERED", name: "Unregistered" },
              { code: "EAN", name: "EAN" },
            ],
          },
        };
      }
      if (path.endsWith("/classification") && opts?.method === "PATCH") {
        promoted = true;
        return {
          id: "bc-unreg-locked",
          barcode: "8904551008800",
          classification_code: "GS1",
          barcode_type: "EAN13",
          is_primary: true,
          allow_barcode_print: null,
          allow_non_gs1_print: false,
          allow_print: true,
          resolved_print_source: "GS1_DEFAULT",
          is_active: true,
          can_delete: false,
          delete_blocked_reason: "Locked by stock movements",
        };
      }
      if (path.includes("/item-domain/item-barcodes")) {
        return [
          {
            id: "bc-unreg-locked",
            barcode: "8904551008800",
            classification_code: promoted ? "GS1" : "UNREGISTERED",
            barcode_type: "EAN13",
            is_primary: promoted,
            allow_barcode_print: null,
            allow_non_gs1_print: false,
            allow_print: promoted,
            resolved_print_source: promoted ? "GS1_DEFAULT" : "SYSTEM_DEFAULT",
            is_active: true,
            can_delete: false,
            delete_blocked_reason: "Locked by stock movements",
          },
        ];
      }
      return [];
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const product = {
      id: "prod-1",
      code: "SKU-PROMO-40",
      name: "Promo Runner 40",
      barcode: "8904551008800",
      item_variant_id: "var-promo-1",
      barcodes: [],
    } as any;

    const root = createRoot(container);
    await act(async () => {
      root.render(
        <SkuBarcodesModal
          isOpen={true}
          onClose={() => {}}
          product={product}
          currentUserRole="MANAGER"
        />
      );
    });
    await flushMicrotasks();

    // Locked UNREGISTERED row renders two-line card + enabled Promote to GS1 button
    expect(container.querySelector('[data-testid="sku-barcode-row-0"]')).toBeTruthy();
    const promoBtn = container.querySelector(
      '[data-testid="promote-gs1-btn-8904551008800"]'
    ) as HTMLButtonElement;
    expect(promoBtn).toBeTruthy();
    expect(promoBtn.disabled).toBe(false);

    await act(async () => {
      promoBtn.click();
    });
    await flushMicrotasks();

    expect(mockApiFetchV1).toHaveBeenCalledWith(
      "/item-domain/item-barcodes/bc-unreg-locked/classification",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({
          classification_code: "GS1",
          reason: "Promoted to GS1 from SKU Barcodes modal",
          promote_to_primary: true,
        }),
      })
    );
    expect(
      container.querySelector('[data-testid="promote-gs1-btn-8904551008800"]')
    ).toBeNull();
    expect(
      container.querySelector('[data-testid="print-source-badge-0"]')?.textContent
    ).toBe("GS1_DEFAULT");
    expect(container.textContent).toContain("Primary");

    await act(async () => {
      root.unmount();
    });

    // Cashier role must never see Promote to GS1
    promoted = false;
    const root2 = createRoot(container);
    await act(async () => {
      root2.render(
        <SkuBarcodesModal
          isOpen={true}
          onClose={() => {}}
          product={product}
          currentUserRole="CASHIER"
        />
      );
    });
    await flushMicrotasks();
    expect(
      container.querySelector('[data-testid="promote-gs1-btn-8904551008800"]')
    ).toBeNull();
    await act(async () => {
      root2.unmount();
    });
    container.remove();
  });

  it("SkuBarcodesModal displays conflict error inline when API returns 409 CONFLICT_VARIANT_HAS_GS1", async () => {
    mockApiFetchV1.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path.includes("/item-domain/lookups")) return { dimensions: {} };
      if (path.endsWith("/classification") && opts?.method === "PATCH") {
        throw new Error(
          "CONFLICT_VARIANT_HAS_GS1: SKU already has active GS1 barcode 8904551008794."
        );
      }
      if (path.includes("/item-domain/item-barcodes")) {
        return [
          {
            id: "bc-ean-2",
            barcode: "8904551008787",
            classification_code: "EAN",
            is_primary: false,
            is_active: true,
            can_delete: true,
          },
        ];
      }
      return [];
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SkuBarcodesModal
          isOpen={true}
          onClose={() => {}}
          product={{ id: "p2", code: "SKU-C", name: "C", item_variant_id: "v2", barcodes: [] } as any}
          currentUserRole="ADMIN"
        />
      );
    });
    await flushMicrotasks();

    const promoBtn = container.querySelector(
      '[data-testid="promote-gs1-btn-8904551008787"]'
    ) as HTMLButtonElement;
    await act(async () => {
      promoBtn.click();
    });
    await flushMicrotasks();

    expect(container.textContent).toContain("CONFLICT_VARIANT_HAS_GS1");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it("BarcodeManagementTab runs Bulk Promote to GS1 preview and commits only READY rows", async () => {
    mockApiFetchV1.mockImplementation(async (path: string, opts?: RequestInit) => {
      if (path.startsWith("/barcode-registry/metrics")) {
        return { total: 2, assigned: 1, waiting: 1, needs_review: 0, blocked: 0, retired: 0 };
      }
      if (path.startsWith("/barcode-registry?")) {
        return [];
      }
      if (path.includes("/masters/lookup/barcode_classification/values")) {
        return [
          { code: "GS1", name: "GS1" },
          { code: "UNREGISTERED", name: "Unregistered" },
          { code: "EAN", name: "EAN" },
        ];
      }
      if (path === "/item-domain/item-barcodes/bulk-reclassify/preview" && opts?.method === "POST") {
        return {
          total_submitted: 3,
          unique_count: 3,
          duplicate_count: 0,
          ready_count: 1,
          already_gs1_count: 1,
          blocked_count: 1,
          rows: [
            {
              barcode: "8904551008800",
              variant_sku: "SKU-LOCK-40",
              assignment_status: "ASSIGNED",
              can_delete: false,
              stock_qty: 8,
              print_effect: "NO_TO_YES",
              state: "READY",
              message: "Ready to promote UNREGISTERED -> GS1 (Print: No -> Yes)",
            },
            {
              barcode: "8904551008794",
              variant_sku: "SKU-OK-41",
              assignment_status: "ASSIGNED",
              can_delete: false,
              stock_qty: 2,
              state: "ALREADY_GS1",
              message: "Already classified as GS1.",
            },
            {
              barcode: "8904551008809",
              state: "INVALID_GS1_FORMAT",
              message: "Invalid GS1 Mod-10 check digit.",
            },
          ],
        };
      }
      if (path === "/item-domain/item-barcodes/bulk-reclassify/commit" && opts?.method === "POST") {
        return {
          promoted_count: 1,
          skipped_already_gs1_count: 0,
          blocked_count: 0,
          promoted_barcodes: ["8904551008800"],
          rows: [],
        };
      }
      return [];
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    await act(async () => {
      root.render(<BarcodeManagementTab />);
    });
    await flushMicrotasks();

    const textarea = container.querySelector(
      'textarea[data-field-key="bulk_promote_barcodes"]'
    ) as HTMLTextAreaElement;
    expect(textarea).toBeTruthy();

    await act(async () => {
      setReactInputValue(textarea, "8904551008800\n8904551008794\n8904551008809");
    });
    await flushMicrotasks();

    const previewBtn = container.querySelector(
      '[data-testid="bulk-promote-preview-btn"]'
    ) as HTMLButtonElement;
    await act(async () => {
      previewBtn.click();
    });
    await flushMicrotasks();

    const previewBox = container.querySelector(
      '[data-testid="bulk-promote-preview-results"]'
    );
    expect(previewBox?.textContent).toContain("Ready: 1");
    expect(previewBox?.textContent).toContain("Blocked: 1");
    expect(previewBox?.textContent).toContain("Delete-Locked");
    expect(previewBox?.textContent).toContain("Print: No -> Yes");

    const commitBtn = container.querySelector(
      '[data-testid="bulk-promote-commit-btn"]'
    ) as HTMLButtonElement;
    expect(commitBtn.disabled).toBe(false);

    await act(async () => {
      commitBtn.click();
    });
    await flushMicrotasks();

    expect(mockApiFetchV1).toHaveBeenCalledWith(
      "/item-domain/item-barcodes/bulk-reclassify/commit",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          barcodes: ["8904551008800"],
          classification_code: "GS1",
          reason: "Verified vendor GS1 GTIN batch",
          promote_to_primary: true,
        }),
      })
    );
    expect(previewBox?.textContent).toContain("PROMOTED");

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });
});
