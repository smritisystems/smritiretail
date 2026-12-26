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
 * Classification: Internal — Payment Modes Studio, Navigation Routing & POSPayMode 1..10 Adapter Tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { PaymentModesStudio } from "../components/catalogue/PaymentModesStudio";
import { mapModuleId } from "../components/shell/TabRenderer";
import { ENTERPRISE_MENU_ITEMS, flattenMenuSearchCatalog } from "../components/shell/EnterpriseMenuBar";
import { resolveSmritiDefaultPaymentMode } from "../components/billing/billingCalculationAdapter";
import { toCanonicalPaymentMode } from "../components/billing/types";
import * as apiFetchModule from "../lib/apiFetchV1";

describe("PaymentModesStudio & Payment Mode Routing Parity", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.spyOn(apiFetchModule, "apiFetchV1").mockImplementation(async (path: string, opts?: any) => {
      if (path.startsWith("/payment-modes") && (!opts || !opts.method || opts.method === "GET")) {
        return [
          {
            id: "PM-COMP-001-CASH",
            code: "CASH",
            name: "Cash",
            parent_tender_type: "CASH",
            smrt_pay_mode_type: 1,
            is_enabled: true,
            is_default: true,
            allow_in_pos: true,
            allow_in_b2b: true,
            allow_in_refund: true,
            count_as_cash_sale: true,
            serial_no_applicable: false,
            mdr_pct: 0,
            acquirer_name: null,
            requires_submission: false,
            requires_realisation: false,
            mask_digits: 0,
            capture_fields_json: [],
            sort_order: 10,
          },
          {
            id: "PM-COMP-001-CREDIT_CARD",
            code: "CREDIT_CARD",
            name: "Credit Card",
            parent_tender_type: "CARD",
            smrt_pay_mode_type: 2,
            is_enabled: true,
            is_default: false,
            allow_in_pos: true,
            allow_in_b2b: true,
            allow_in_refund: true,
            count_as_cash_sale: false,
            serial_no_applicable: false,
            mdr_pct: 1.8,
            acquirer_name: "HDFC Bank EDC",
            requires_submission: true,
            requires_realisation: true,
            mask_digits: 4,
            capture_fields_json: [{ key: "card_last4", label: "Card Last 4 Digits", field_type: "text", required: true }],
            sort_order: 30,
          },
        ];
      }
      return { success: true };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    container.remove();
  });

  it("maps Catalogue -> Payment Mode cleanly to payment-modes instead of POS terminal profiles", () => {
    expect(mapModuleId("payment-modes")).toBe("payment-modes");
    expect(mapModuleId("menu-payment-modes")).toBe("payment-modes");
    const catalog = flattenMenuSearchCatalog(ENTERPRISE_MENU_ITEMS);
    expect(catalog.some((e) => e.label === "Payment Mode" && e.moduleId === "payment-modes")).toBe(true);
  });

  it("maps all SMRITI DefaultPayModeInBilling codes (1..10) cleanly without lossy collapse", () => {
    expect(resolveSmritiDefaultPaymentMode(1)).toBe("Cash");
    expect(resolveSmritiDefaultPaymentMode(5)).toBe("Gift Voucher");
    expect(resolveSmritiDefaultPaymentMode(7)).toBe("Advance Receipt");
    expect(resolveSmritiDefaultPaymentMode(9)).toBe("Reward Points");
    expect(resolveSmritiDefaultPaymentMode(10)).toBe("On Account");

    expect(toCanonicalPaymentMode("Gift Voucher")).toBe("GIFT_VOUCHER");
    expect(toCanonicalPaymentMode("Reward Points")).toBe("LOYALTY");
    expect(toCanonicalPaymentMode("Advance Receipt")).toBe("STORE_CREDIT");
    expect(toCanonicalPaymentMode("On Account")).toBe("ON_ACCOUNT");
  });

  it("renders PaymentModesStudio tabs for Modes, Capture Rules, and Acquirers & MDR", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(<PaymentModesStudio />);
    });
    await act(async () => {
      await Promise.resolve();
    });

    expect(container.textContent).toContain("Payment Modes & Tender Governance");
    expect(container.textContent).toContain("CASH");
    expect(container.textContent).toContain("CREDIT_CARD");

    const rulesTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes("Capture Fields & Limits"),
    ) as HTMLButtonElement;
    await act(async () => {
      rulesTab.click();
    });
    expect(container.textContent).toContain("Card Last 4 Digits *");

    const acqTab = Array.from(container.querySelectorAll('[role="tab"]')).find((t) =>
      t.textContent?.includes("Acquirers & MDR Charges"),
    ) as HTMLButtonElement;
    await act(async () => {
      acqTab.click();
    });
    expect(container.textContent).toContain("HDFC Bank EDC");
    expect(container.textContent).toContain("1.80%");

    await act(async () => {
      root.unmount();
    });
  });
});
