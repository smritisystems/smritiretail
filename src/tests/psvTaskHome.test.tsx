// @vitest-environment jsdom

import React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PsvTab,
  createPsvReceiptLineDraft,
  groupPsvReceiptItemsBySize,
  getPsvReconciliationEmptyMessage,
  getPsvReconciliationViewState,
  getPsvQuantityDifferenceLabels,
  getPsvReceiptStatus,
  summarizePsvReceiptReview,
} from "../components/PsvTab";
import { getPartnerSalesCsvTemplate } from "../components/PsvPartnerSalesReports";
import { parseCsv } from "../utils/csv";
import type { PSVParty, PSVQuantityReconciliationItem } from "../types";

const party: PSVParty = {
  id: "partner-1",
  name: "Northside Supply",
  location: "Mumbai",
  city: "Mumbai",
  stockModel: "CONSIGNMENT",
  stockCount: 65,
  sellThrough: 34.2,
  weeksOfCover: 4.1,
  capitalLocked: 43200,
  status: "Healthy",
  history: [],
  skuTracking: [{
    productId: "product-1",
    sku: "TEE-NAVY-M",
    productName: "Everyday Tee",
    invoicedQty: 100,
    confirmedSoldQty: 35,
    returnedQty: 0,
  }],
};

const zeroStockParty: PSVParty = {
  ...party,
  id: "partner-zero",
  name: "Inactive Supply",
  storeCode: "ZERO-01",
  city: "Pune",
  stockCount: 0,
  capitalLocked: 0,
  status: "SOLD_OUT",
  skuTracking: [],
};

const receiptItem = (
  invoice_line_id: string,
  overrides: Partial<PSVQuantityReconciliationItem> = {},
): PSVQuantityReconciliationItem => ({
  invoice_id: "invoice-1",
  invoice_no: "INV-1",
  party_id: "partner-1",
  party_name: "Northside Supply",
  invoice_line_id,
  sku: `SKU-${invoice_line_id}`,
  product_name: "Everyday Tee",
  style_code: "TEE-01",
  color: "Navy",
  size: "M",
  document_qty: 2,
  received_qty: 0,
  counted_qty: 0,
  pending_approval_qty: 0,
  approved_qty: 0,
  short_qty: 0,
  excess_qty: 0,
  rejected_qty: 0,
  reconciliation_status: "UNRECEIVED",
  events_count: 0,
  pending_event_ids: [],
  pending_receipt_ids: [],
  ...overrides,
});

describe("partner sales CSV templates", () => {
  it("provides blank and sample CSVs with the importer's canonical headers", () => {
    const blank = getPartnerSalesCsvTemplate("blank");
    const sample = getPartnerSalesCsvTemplate("sample");

    expect(blank.fileName).toBe("partner-sales-report-template.csv");
    expect(parseCsv(blank.csvContent)).toEqual([["barcode", "quantity", "sales_amount"]]);
    expect(sample.fileName).toBe("partner-sales-report-sample.csv");
    expect(parseCsv(sample.csvContent)).toEqual([
      ["barcode", "quantity", "sales_amount"],
      ["SAMPLE-BARCODE-REPLACE-ME", "2", "1999.00"],
    ]);
  });
});

describe("PSV task home", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("groups size variants while retaining duplicate invoice-line identities", () => {
    const grid = groupPsvReceiptItemsBySize([
      receiptItem("medium-a", { size: "M" }),
      receiptItem("small", { size: "S" }),
      receiptItem("medium-b", { size: "M" }),
      receiptItem("same-article-different-name", { size: "M", product_name: "Classic Tee" }),
      receiptItem("no-size", { size: null }),
      receiptItem("red-medium", { size: "M", color: "Red" }),
    ]);

    expect(grid.sizes.map(({ label }) => label)).toEqual(["M", "S", "No size"]);
    expect(grid.groups).toHaveLength(2);
    expect(grid.groups[0].itemsBySize.get("M")?.map(({ invoice_line_id }) => invoice_line_id))
      .toEqual(["medium-a", "medium-b", "same-article-different-name"]);
    expect(grid.groups[1].itemsBySize.get("M")?.map(({ invoice_line_id }) => invoice_line_id))
      .toEqual(["red-medium"]);
  });

  it("starts with the three task-first actions", () => {
    const markup = renderToStaticMarkup(<PsvTab psvParties={[party]} />);

    expect(markup).toContain("What would you like to do?");
    expect(markup).toContain("Receive a delivery");
    expect(markup).toContain("Review a difference");
    expect(markup).toContain("View partner stock");
    expect(markup).not.toContain("Stock with Distributor");
  });

  it("opens the floor suite, persists customer drafts, and blocks EOD while a draft is open", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const requestUrls: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const requestUrl = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      const url = new URL(requestUrl, window.location.origin);
      requestUrls.push(url.href);
      if (url.pathname.endsWith("/psv/stock-lookup")) {
        return new Response(JSON.stringify({
          own_party_id: party.id,
          own_store: {
            party_id: party.id,
            name: party.name,
            code: party.storeCode ?? null,
            city: party.city,
            state: party.state ?? null,
            available_qty: 0,
            in_transit_qty: 0,
            mrp: 0,
          },
          variants: [],
          variant_matrix: [],
          locations: [],
          total_pan_india_qty: 0,
          location_count: 0,
          same_city_count: 0,
        }), { status: 200, headers: { "Content-Type": "application/json" } });
      }
      return new Response(JSON.stringify({ items: [], staff: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }));

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    const clickAndFlush = async (button: Element | null) => {
      expect(button).not.toBeNull();
      await act(async () => {
        (button as HTMLButtonElement).click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };

    try {
      await act(async () => {
        root.render(
          <PsvTab
            psvParties={[party]}
            currentUser={{ id: "staff-1", role: "SALES_EXECUTIVE", name: "Store Staff" }}
          />,
        );
      });
      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("Partner promoter floor suite")) ?? null,
      );

      expect(container.textContent).toContain("Floor Sales");
      expect(container.textContent).toContain("Check Stock & MRP");
      expect(container.textContent).toContain("EOD Close & Payout");
      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("+ New Draft")) ?? null,
      );
      const savedDraftKey = Object.keys(window.localStorage)
        .find((key) => key.startsWith("psv_dsr_drafts:"));
      expect(savedDraftKey).toBeDefined();
      expect(JSON.parse(window.localStorage.getItem(savedDraftKey!) || "[]")[0].name).toBe("Customer #1");
      expect(requestUrls.some((url) => new URL(url).pathname.endsWith("/psv/daily-sales"))).toBe(false);

      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("EOD Close & Payout")) ?? null,
      );
      expect(container.textContent).toContain("1 open customer draft(s) must be finalized or discarded");
      expect(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("Close business day")),
      ).toHaveProperty("disabled", true);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
      window.localStorage.clear();
    }
  });

  it("opens a partner sales report workflow from task home without requiring an invoice", async () => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<PsvTab psvParties={[party]} />);
      });
      const importButton = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Import partner sales"));
      expect(importButton).toBeDefined();
      await act(async () => {
        importButton?.click();
      });

      const dialog = container.querySelector('[role="dialog"]');
      expect(dialog).not.toBeNull();
      expect(dialog?.textContent).toContain("No invoice number is required");
      expect(dialog?.textContent).toContain("sales_amount");
      expect(dialog?.textContent).toContain("Submit for approval");
      expect(dialog?.textContent).toContain("Download blank template");
      expect(dialog?.textContent).toContain("Download sample template");
      expect(dialog?.textContent).toContain("sample barcode is a placeholder");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("keeps receiving unavailable in view-only mode", () => {
    const markup = renderToStaticMarkup(
      <PsvTab
        psvParties={[party]}
        currentUser={{ role: "Report User", name: "Read Only" }}
      />,
    );

    expect(markup).toContain("View-only access");
    expect(markup).toContain('disabled=""');
  });

  it("summarizes scanned quantities from scans and ignores untouched lines", () => {
    const summary = summarizePsvReceiptReview(
      [
        { invoice_line_id: "manual-line" },
        { invoice_line_id: "scanned-line" },
        { invoice_line_id: "untouched-line" },
      ],
      {
        "manual-line": { received_qty: 4, rejected_qty: 1, scans: [] },
        "scanned-line": {
          received_qty: 20,
          rejected_qty: 20,
          scans: [
            { barcode: "A", disposition: "accepted" },
            { barcode: "B", disposition: "accepted" },
            { barcode: "C", disposition: "rejected" },
          ],
        },
      },
    );

    expect(summary).toEqual({ lines: 2, accepted: 6, rejected: 2 });
  });

  it("starts receipt quantities at zero without treating a listed barcode as scanned", () => {
    const draft = createPsvReceiptLineDraft(["BAR-123"]);

    expect(draft).toMatchObject({
      received_qty: 0,
      rejected_qty: 0,
      prefilledBarcode: "BAR-123",
      barcodePrefillConfirmed: false,
      scans: [],
    });
  });

  it("uses expected quantities as an optional default and leaves strict mode scan-driven", () => {
    const optional = createPsvReceiptLineDraft(["BAR-123"], 5, false);
    const strict = createPsvReceiptLineDraft(["BAR-123"], 5, true);
    const unbarcoded = createPsvReceiptLineDraft([], 3, false);

    expect(optional).toMatchObject({
      received_qty: 5,
      rejected_qty: 0,
      prefilledBarcode: "BAR-123",
      barcodePrefillConfirmed: true,
    });
    expect(strict).toMatchObject({
      received_qty: 0,
      barcodePrefillConfirmed: false,
      scans: [],
    });
    expect(unbarcoded).toMatchObject({
      received_qty: 3,
      barcodePrefillConfirmed: false,
    });
  });

  it("recalculates line status from received, expected, and damaged quantities", () => {
    expect(getPsvReceiptStatus(5, 5, 0)).toBe("OK");
    expect(getPsvReceiptStatus(5, 3, 0)).toBe("Short");
    expect(getPsvReceiptStatus(5, 4, 1)).toBe("Damaged");
  });

  it("distinguishes an empty filter result from an empty local search", () => {
    expect(getPsvReconciliationEmptyMessage(" INV-404 ", 12))
      .toBe('No invoice lines match "INV-404".');
    expect(getPsvReconciliationEmptyMessage("", 0))
      .toBe("No invoice lines are available for this selection.");
    expect(getPsvReconciliationEmptyMessage("", 12))
      .toBe("No invoice lines match the selected filters.");
  });

  it("keeps loading and failed requests distinct from a successful empty result", () => {
    expect(getPsvReconciliationViewState({
      isLoading: true,
      hasError: false,
      visibleItemCount: 0,
    })).toBe("loading");
    expect(getPsvReconciliationViewState({
      isLoading: false,
      hasError: true,
      visibleItemCount: 0,
    })).toBe("error");
    expect(getPsvReconciliationViewState({
      isLoading: false,
      hasError: false,
      visibleItemCount: 0,
    })).toBe("empty");
    expect(getPsvReconciliationViewState({
      isLoading: false,
      hasError: false,
      visibleItemCount: 1,
    })).toBe("results");
  });

  it("shows a successful empty invoice page without requiring a search", () => {
    expect(getPsvReconciliationViewState({
      isLoading: false,
      hasError: false,
      visibleItemCount: 0,
    })).toBe("empty");
  });

  it("opens the invoice bulk grid from the task finder", async () => {
    const invoiceItems = [
      receiptItem("line-m", {
        invoice_id: "invoice-1",
        invoice_no: "INV-1",
        barcodes: ["TEE-M"],
        style_code: "TEE-01",
        size: "M",
      }),
      receiptItem("line-l", {
        invoice_id: "invoice-1",
        invoice_no: "INV-1",
        barcodes: ["TEE-L"],
        style_code: "TEE-01",
        size: "L",
      }),
      receiptItem("line-s", {
        invoice_id: "invoice-2",
        invoice_no: "INV-2",
        barcodes: ["TEE-S"],
        style_code: "TEE-02",
        size: "S",
      }),
    ];
    const reconciliation = {
      summary: {
        total_items: invoiceItems.length,
        total_document_qty: 6,
        total_received_qty: 0,
        total_counted_qty: 0,
        total_pending_approval_qty: 0,
        total_approved_qty: 0,
        total_short_qty: 0,
        total_excess_qty: 0,
        total_rejected_qty: 0,
        reconciled_count: 0,
        discrepancy_count: 0,
        pending_approval_count: 0,
      },
      items: invoiceItems,
      pagination: {
        total_invoices: 1,
        invoice_offset: 0,
        invoice_limit: 25,
        invoice_count: 1,
        has_more: false,
      },
      require_barcode_scan: false,
    };

    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const requestUrl = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      if (new URL(requestUrl, window.location.origin).pathname.endsWith("/audit-logs")) {
        return new Response(null, { status: 204 });
      }
      const requestUrlWithParams = new URL(requestUrl, window.location.origin);
      if (requestUrlWithParams.pathname.endsWith("/psv/floor-ledger")) {
        return new Response("[]", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      const requestedInvoiceId = requestUrlWithParams.searchParams.get("invoice_id");
      const response = requestedInvoiceId
        ? {
            ...reconciliation,
            items: invoiceItems.filter((line) => line.invoice_id === requestedInvoiceId),
            summary: {
              ...reconciliation.summary,
              total_items: invoiceItems.filter((line) => line.invoice_id === requestedInvoiceId).length,
            },
          }
        : reconciliation;
      return new Response(JSON.stringify(response), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }));

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      await act(async () => {
        root.render(<PsvTab psvParties={[party]} />);
      });

      const receiveTaskButton = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.includes("Receive a delivery"));
      expect(receiveTaskButton).toBeDefined();
      await act(async () => {
        receiveTaskButton?.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      const reconciliationCards = container.querySelector('[aria-label="Delivery reconciliation cards"]');
      expect(reconciliationCards).not.toBeNull();
      expect(reconciliationCards?.querySelectorAll("[data-psv-invoice-card]")).toHaveLength(2);
      expect(reconciliationCards?.textContent).toContain("Expected");
      expect(reconciliationCards?.textContent).toContain("Good");
      expect(reconciliationCards?.textContent).toContain("Damaged");
      expect(reconciliationCards?.textContent).toContain("Counted");
      expect(reconciliationCards?.textContent).toContain("Short");
      expect(reconciliationCards?.textContent).toContain("Excess");

      const tableViewButton = container.querySelector('[aria-label="Delivery reconciliation view"] button:last-child');
      expect(tableViewButton?.textContent).toBe("table");
      await act(async () => {
        tableViewButton?.click();
      });
      expect(container.querySelector("table")).not.toBeNull();
      const cardsViewButton = container.querySelector('[aria-label="Delivery reconciliation view"] button:first-child');
      await act(async () => {
        cardsViewButton?.click();
      });
      expect(container.querySelector('[aria-label="Delivery reconciliation cards"]')).not.toBeNull();

      const invoiceDetailsButton = container.querySelector('button[aria-label="Show invoice details for INV-1"]');
      expect(invoiceDetailsButton).not.toBeNull();
      await act(async () => {
        invoiceDetailsButton?.click();
      });
      const invoiceDetails = container.querySelector('[aria-label="Line details for INV-1"]');
      expect(invoiceDetails).not.toBeNull();
      expect(invoiceDetails?.querySelectorAll("tbody tr")).toHaveLength(2);
      expect(invoiceDetails?.textContent).toContain("SKU-line-m");
      expect(invoiceDetails?.textContent).toContain("SKU-line-l");

      const invoiceReceiveButton = Array.from(container.querySelectorAll("button"))
        .find((button) => button.textContent?.trim() === "Receive delivery");
      expect(invoiceReceiveButton).toBeDefined();
      await act(async () => {
        invoiceReceiveButton?.click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });

      expect(container.querySelector('button[aria-label="Close delivery receipt"]')).not.toBeNull();
      expect(container.textContent).toContain("Invoice item grid");
      expect(container.textContent).toContain("Expected units");
      expect(container.textContent).toContain("Good");
      expect(container.textContent).toContain("Damaged");
      expect(container.textContent).toContain("Counted");
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("navigates the partner directory, detail sections, and partner-filtered receiving", async () => {
    const requestUrls: string[] = [];
    const reconciliation = {
      summary: {
        total_items: 0,
        total_document_qty: 0,
        total_received_qty: 0,
        total_counted_qty: 0,
        total_pending_approval_qty: 0,
        total_approved_qty: 0,
        total_short_qty: 0,
        total_excess_qty: 0,
        total_rejected_qty: 0,
        reconciled_count: 0,
        discrepancy_count: 0,
        pending_approval_count: 0,
      },
      items: [],
      pagination: {
        total_invoices: 2,
        invoice_offset: 0,
        invoice_limit: 25,
        invoice_count: 0,
        has_more: false,
      },
      require_barcode_scan: false,
    };

    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const requestUrl = typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
      const url = new URL(requestUrl, window.location.origin);
      requestUrls.push(url.href);
      if (url.pathname.endsWith("/audit-logs")) {
        return new Response(null, { status: 204 });
      }
      if (url.pathname.endsWith("/psv/reconciliation")) {
        return new Response(JSON.stringify(reconciliation), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.pathname.endsWith("/psv/receipts")) {
        return new Response(JSON.stringify({
          items: [],
          total: 0,
          limit: 200,
          offset: Number(url.searchParams.get("offset") || 0),
        }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if (url.pathname.endsWith("/psv/floor-ledger")) {
        return new Response("[]", {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 200 });
    }));

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);

    const clickAndFlush = async (button: Element | null) => {
      expect(button).not.toBeNull();
      await act(async () => {
        (button as HTMLButtonElement).click();
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };

    try {
      await act(async () => {
        root.render(<PsvTab psvParties={[party, zeroStockParty]} />);
      });

      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("View partner stock")) ?? null,
      );
      expect(container.textContent).toContain("Partner Directory & Stock Visibility");
      expect(container.textContent).toContain("All Partners");
      expect(container.textContent).toContain("Northside Supply");
      expect(container.textContent).toContain("MRP Value");
      expect(container.textContent).toContain("Reported Sold");
      expect(container.textContent).toContain("central-versus-outlet balances are not available");
      expect(container.textContent).toContain("65 pcs");
      expect(container.textContent).toContain("₹43,200");
      expect(container.textContent).toContain("35");
      expect(container.textContent).not.toContain("Inactive Supply");

      const hideZeroStockToggle = container.querySelector('input[type="checkbox"]');
      await clickAndFlush(hideZeroStockToggle);
      expect(container.textContent).toContain("Inactive Supply");
      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("No Stock / Inactive")) ?? null,
      );
      expect(container.querySelectorAll("article")).toHaveLength(1);
      expect(container.querySelector("article")?.textContent).toContain("Inactive Supply");
      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("All Partners")) ?? null,
      );
      await clickAndFlush(container.querySelector('input[type="checkbox"]'));
      expect(container.textContent).not.toContain("Inactive Supply");

      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("Compact Table")) ?? null,
      );
      expect(container.querySelector("table")).not.toBeNull();
      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.trim() === "Cards") ?? null,
      );

      await clickAndFlush(container.querySelector('button[aria-label="View Northside Supply details"]'));
      expect(container.textContent).toContain("Back to All Partners");
      expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent)
        .toBe("Overview & KPIs");

      await clickAndFlush(
        Array.from(container.querySelectorAll('[role="tab"]'))
          .find((button) => button.textContent === "Stock Breakdown") ?? null,
      );
      expect(container.textContent).toContain("not central-versus-outlet node balances");
      expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent)
        .toBe("Stock Breakdown");
      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent === "Size-wise Stock") ?? null,
      );
      expect(container.textContent).toContain("Size");

      await clickAndFlush(
        Array.from(container.querySelectorAll('[role="tab"]'))
          .find((button) => button.textContent === "Ledger & Audit Log") ?? null,
      );
      expect(container.textContent).toContain("Receipt activity");
      expect(container.textContent).toContain("finalized floor sales are recorded separately");
      expect(container.textContent).toContain("Final bills & EOD closes");

      await clickAndFlush(
        Array.from(container.querySelectorAll('[role="tab"]'))
          .find((button) => button.textContent === "Receiving & Open Invoices") ?? null,
      );
      expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent)
        .toBe("Receiving & Open Invoices");
      expect(requestUrls.some((requestUrl) => {
        const url = new URL(requestUrl);
        return url.pathname.endsWith("/psv/reconciliation") &&
          url.searchParams.get("party_id") === "partner-1" &&
          url.searchParams.get("reconciliation_status") === "UNRECEIVED";
      })).toBe(true);

      await clickAndFlush(
        Array.from(container.querySelectorAll("button"))
          .find((button) => button.textContent?.includes("Back to All Partners")) ?? null,
      );
      expect(container.textContent).toContain("Partner Directory & Stock Visibility");
      const partnerCard = Array.from(container.querySelectorAll("article"))
        .find((article) => article.textContent?.includes("Northside Supply"));
      const openInvoicesButton = Array.from(partnerCard?.querySelectorAll("button") ?? [])
        .find((button) => button.textContent?.includes("Open Invoices")) ?? null;
      await clickAndFlush(openInvoicesButton);
      expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent)
        .toBe("Receiving & Open Invoices");
      expect(requestUrls.some((requestUrl) => {
        const url = new URL(requestUrl);
        return url.pathname.endsWith("/psv/reconciliation") &&
          url.searchParams.get("party_id") === "partner-1";
      })).toBe(true);
    } finally {
      await act(async () => {
        root.unmount();
      });
      container.remove();
    }
  });

  it("summarizes reconciliation differences without hiding approval or quantity exceptions", () => {
    expect(getPsvQuantityDifferenceLabels({
      short_qty: 2,
      excess_qty: 3,
      rejected_qty: 1,
      pending_approval_qty: 4,
      reconciliation_status: "PENDING_APPROVAL",
    })).toEqual([
      "2 missing",
      "3 extra",
      "1 damaged",
      "4 awaiting approval",
    ]);

    expect(getPsvQuantityDifferenceLabels({
      short_qty: 0,
      excess_qty: 0,
      rejected_qty: 0,
      pending_approval_qty: 0,
      reconciliation_status: "RECONCILED",
    })).toEqual(["Matches invoice"]);
  });
});
