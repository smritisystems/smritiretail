// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-15
 * Modified     : 2026-12-15
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — MOD-10 Print Preview Helpers & Modal Totals Tests
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import {
  PAPER_DIMENSIONS,
  SIGNATURE_AUTHORITIES,
  SEAL_THEMES,
  WATERMARK_PRESETS,
  getInitialTemplateId,
  getDefaultPaperSizeForTemplate,
  generateDocHash,
  recalculatePrintTotals,
  getPrintMarginStyle,
  getBaseDocWidthPx,
  computeFitToWidthScale,
  encodeShareDocData,
  decodeShareDocData,
  buildShareablePrintUrl,
  hasConfiguredBankAccount,
  buildCertifiedPdfFilename,
} from "../print_engine/printPreviewHelpers";
import { PrintProvider } from "../print_engine/print_store";
import { PrintPreviewModal } from "../components/PrintPreviewModal";

describe("MOD-10 Print Preview Helpers & Totals", () => {
  it("resolves default template IDs, paper sizes, and paper dimensions accurately", () => {
    expect(getInitialTemplateId("pos")).toBe("thermal-80");
    expect(getInitialTemplateId("purchase")).toBe("grn-a4");
    expect(getInitialTemplateId("barcode")).toBe("label-50x25");
    expect(getInitialTemplateId("sales")).toBe("standard-a4");

    expect(getDefaultPaperSizeForTemplate("thermal-80")).toBe("Thermal80");
    expect(getDefaultPaperSizeForTemplate("label-50x25")).toBe("Label");
    expect(getDefaultPaperSizeForTemplate("standard-a4")).toBe("A4");
    expect(getDefaultPaperSizeForTemplate("purchase-order-print-a4")).toBe("A4");

    expect(PAPER_DIMENSIONS.A4("portrait").width).toBe("210mm");
    expect(PAPER_DIMENSIONS.A4("landscape").width).toBe("297mm");
    expect(PAPER_DIMENSIONS.Thermal80("portrait").width).toBe("80mm");
    expect(PAPER_DIMENSIONS.Label("portrait").height).toBe("25mm");
    expect(WATERMARK_PRESETS.length).toBeGreaterThanOrEqual(5);
    expect(SIGNATURE_AUTHORITIES.smriti.stamp).toBe("SMRITI CERTIFIED");
    expect(SEAL_THEMES.emerald.text).toContain("emerald");
  });

  it("recalculates subtotal, GST, and total deterministically while ignoring invalid rows", () => {
    const totals = recalculatePrintTotals([
      { name: "Widget A", qty: 2, rate: 12.5 },
      { name: "Widget B", qty: 3, rate: 4.5 },
      { name: "Corrupt", qty: Number.NaN, rate: 99 },
    ]);
    expect(totals.subtotal).toBe(38.5);
    expect(totals.tax).toBe(6.93);
    expect(totals.total).toBe(45.43);
    expect(totals.paid).toBe(45.43);
    expect(totals.change).toBe(0);

    const customTax = recalculatePrintTotals([{ qty: 1, rate: 100.33 }], 0.05);
    expect(customTax.subtotal).toBe(100.33);
    expect(customTax.tax).toBe(5.02);
    expect(customTax.total).toBe(105.35);
  });

  it("computes margin styles and fit-to-width zoom levels safely", () => {
    expect(getPrintMarginStyle("Thermal80", "wide", { top: 0, bottom: 0, left: 0, right: 0 })).toEqual({
      paddingTop: "12px",
      paddingBottom: "12px",
      paddingLeft: "8px",
      paddingRight: "8px",
    });

    expect(getPrintMarginStyle("A4", "none", { top: 1, bottom: 2, left: 3, right: 4 })).toEqual({
      paddingTop: "0px",
      paddingBottom: "0px",
      paddingLeft: "0px",
      paddingRight: "0px",
    });

    expect(getPrintMarginStyle("A4", "custom", { top: 10, bottom: 15, left: 20, right: 25 })).toEqual({
      paddingTop: "10px",
      paddingBottom: "15px",
      paddingLeft: "20px",
      paddingRight: "25px",
    });

    expect(getBaseDocWidthPx("Thermal80", "portrait")).toBe(302);
    expect(getBaseDocWidthPx("Thermal58", "portrait")).toBe(220);
    expect(getBaseDocWidthPx("Label", "portrait")).toBe(200);
    expect(getBaseDocWidthPx("A5", "portrait")).toBe(559);
    expect(getBaseDocWidthPx("A4", "landscape")).toBe(1123);

    expect(computeFitToWidthScale(100, "A4", "landscape")).toBe(35);
    expect(computeFitToWidthScale(2000, "Label", "portrait")).toBe(180);
  });

  it("produces deterministic document verification hashes and roundtrips Unicode share URLs", () => {
    const sampleDoc = {
      invoiceNo: "INV-2026-009",
      customerName: "₹ Retail Partner",
      items: [{ name: "Runner Sneakers", qty: 2, rate: 1999.5 }],
      total: 4718.82,
    };

    const h1 = generateDocHash(sampleDoc, "standard-a4");
    const h2 = generateDocHash(sampleDoc, "standard-a4");
    const h3 = generateDocHash({ ...sampleDoc, total: 4719 }, "standard-a4");
    expect(h1).toMatch(/^SHA256: \[[0-9A-F:]+\]$/);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);

    const encoded = encodeShareDocData(sampleDoc);
    expect(decodeShareDocData(encoded)).toEqual(sampleDoc);
    expect(decodeShareDocData("not-valid-base64!!!")).toBeNull();

    const shareUrl = buildShareablePrintUrl({
      baseUrl: "https://pos.smritibooks.com/",
      activeTabId: "sales",
      selectedTemplateId: "standard-a4",
      paperSize: "A4",
      orientation: "portrait",
      grayscaleMode: false,
      documentData: sampleDoc,
      isWatermarkEnabled: true,
      watermarkPresetId: "draft",
      watermarkOpacity: 20,
      watermarkSize: 75,
      watermarkRotation: -25,
      watermarkLayout: "center",
      watermarkUrl: WATERMARK_PRESETS[0].url,
    });
    const parsed = new URL(shareUrl);
    expect(parsed.searchParams.get("print")).toBe("true");
    expect(parsed.searchParams.get("template")).toBe("standard-a4");
    expect(decodeShareDocData(parsed.searchParams.get("docData") || "")).toEqual(sampleDoc);

    expect(hasConfiguredBankAccount(null)).toBe(false);
    expect(hasConfiguredBankAccount({ bankName: "   ", ifsc: "" })).toBe(false);
    expect(hasConfiguredBankAccount({ upiId: "merchant@sbi" })).toBe(true);
    expect(buildCertifiedPdfFilename("thermal-80", new Date("2026-12-15T10:20:30.000Z"))).toBe(
      "Certified-thermal-80-2026-12-15T10-20-30.pdf",
    );
  });

  describe("PrintPreviewModal rendering integration", () => {
    let container: HTMLDivElement;
    const origResizeObserver = (globalThis as any).ResizeObserver;

    beforeEach(() => {
      (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
      if (!(globalThis as any).ResizeObserver) {
        (globalThis as any).ResizeObserver = class {
          observe() {}
          unobserve() {}
          disconnect() {}
        };
      }
      container = document.createElement("div");
      document.body.appendChild(container);
    });

    afterEach(() => {
      container.remove();
      (globalThis as any).ResizeObserver = origResizeObserver;
    });

    it("mounts PrintPreviewModal inside PrintProvider and preserves verification hash + totals display", async () => {
      const root = createRoot(container);
      const doc = {
        companyName: "SMRITI Test Enterprise",
        companyGst: "27AABCA1234F1Z5",
        companyAddress: "Mumbai, Maharashtra 400001",
        invoiceNo: "INV-MOD10-1",
        customerName: "Apex Distributors",
        items: [{ name: "Cotton Polo", qty: 2, rate: 100 }],
        subtotal: 200,
        tax: 36,
        total: 236,
      };

      try {
        await act(async () => {
          root.render(
            React.createElement(
              PrintProvider,
              null,
              React.createElement(PrintPreviewModal, {
                isOpen: true,
                onClose: () => {},
                activeTabId: "sales",
                data: doc,
              }),
            ),
          );
        });

        expect(container.textContent).toContain("INV-MOD10-1");
        expect(container.textContent).toContain(generateDocHash(doc, "standard-a4"));
        expect(container.textContent).toContain("SMRITI CERTIFIED");
      } finally {
        await act(async () => {
          root.unmount();
        });
      }
    });
  });
});
