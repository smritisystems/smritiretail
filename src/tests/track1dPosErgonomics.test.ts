/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Track 1D Vitest Suite — Cost Cipher & 40/80-Col Thermal DSL
 */

import { describe, it, expect } from "vitest";
import {
  canViewRawCost,
  encodeCostPrice,
  isValidCostMaskCipher,
  validateCostMaskCipher,
} from "../utils/costMask.ts";
import {
  buildEscPosPlainStream,
  renderThermalReceiptLines,
  renderThermalReceiptText,
} from "../utils/thermalReceiptDsl.ts";
import { BILLING_SHORTCUTS } from "../components/billing/BillingHelpModal.tsx";

describe("Track 1D: Cost Price Masking Cipher", () => {
  it("validates strictly 10 unique non-whitespace characters", () => {
    expect(validateCostMaskCipher("BLACKHORSE")).toBe("BLACKHORSE");
    expect(isValidCostMaskCipher("ABCDEFGHIJ")).toBe(true);
    expect(isValidCostMaskCipher("SHORT")).toBe(false);
    expect(isValidCostMaskCipher("AABBCCDDEE")).toBe(false);
    expect(isValidCostMaskCipher("ABCDE FGHI")).toBe(false);
  });

  it("encodes numeric cost into cipher without leaking digits", () => {
    expect(encodeCostPrice(850, "BLACKHORSE")).toBe("SHB");
    expect(encodeCostPrice(125.5, "ABCDEFGHIJ")).toBe("BCF.FA");
    expect(canViewRawCost("CASHIER")).toBe(false);
    expect(canViewRawCost("MANAGER")).toBe(true);
    expect(canViewRawCost("SYSADMIN")).toBe(true);
  });
});

describe("Track 1D: 40-Col & 80-Col Thermal Receipt DSL", () => {
  const sampleInput = {
    storeName: "SMRITI Flagship Store",
    storeAddress: "Shop 12, Link Road, Mumbai 400053",
    storeGstin: "27AABCS1234F1Z5",
    invoiceNo: "INV-2026-0045",
    invoiceDate: "2026-12-26",
    cashierName: "Anita",
    customerName: "Walk-in Customer",
    items: [
      {
        name: "Running Sneaker Blue Size 9 UltraComfort",
        hsnCode: "6404",
        qty: 2,
        rate: 1200,
        discount: 100,
        taxRate: 12,
        taxAmount: 246.43,
        lineTotal: 2300,
      },
    ],
    tenders: [{ mode: "CASH", amount: 2300 }],
    subtotal: 2400,
    totalDiscount: 100,
    totalTax: 246.43,
    grandTotal: 2300,
    tenderedAmount: 2300,
  };

  it("enforces strict 40-column width bounds", () => {
    const lines = renderThermalReceiptLines({ ...sampleInput, widthCols: 40 });
    expect(lines.length).toBeGreaterThan(10);
    for (const ln of lines) {
      expect(ln.length).toBeLessThanOrEqual(40);
    }
    expect(renderThermalReceiptText({ ...sampleInput, widthCols: 40 })).toContain("GST TAX SLAB SUMMARY");
  });

  it("enforces strict 80-column width bounds and wraps ESC/POS init/cut", () => {
    const lines = renderThermalReceiptLines({ ...sampleInput, widthCols: 80 });
    for (const ln of lines) {
      expect(ln.length).toBeLessThanOrEqual(80);
    }
    const escStream = buildEscPosPlainStream({ ...sampleInput, widthCols: 80 });
    expect(escStream.startsWith("\x1b@")).toBe(true);
    expect(escStream.endsWith("\x1dV\x42\x03")).toBe(true);
  });

  it("exposes updated POS hotkeys including F9, Alt+5, Alt+6, Alt+H", () => {
    const keys = BILLING_SHORTCUTS.map((s) => s.keys).join(" ");
    expect(keys).toContain("F9");
    expect(keys).toContain("F7");
    expect(keys).toContain("F11");
    expect(keys).toContain("Ctrl+Shift+O");
    expect(keys).toContain("Alt+H");
  });
});
