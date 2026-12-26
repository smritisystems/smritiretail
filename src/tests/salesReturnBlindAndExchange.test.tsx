/**
 * @vitest-environment jsdom
 */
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
 * Classification: Phase 2 Vitest Suite — Blind Return UI, Phone Lookup & Exchange Settlement
 */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SmritiProPosSalesReturnModal } from "../components/billing/propos/ProPosSalesReturnD";
import { SmritiInvoiceSettlementModal } from "../components/billing/InvoiceSettlementD";
import { SalesReturnService } from "../services/salesReturnService";
import * as apiFetchModule from "../lib/apiFetchV1";

describe("Phase 2: Unreferenced Return, Lost Receipt Lookup & Exchange Settlement", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    container.remove();
  });

  it("supports Lost Receipt mobile lookup and loads selected invoice context", async () => {
    const findSpy = vi.spyOn(SalesReturnService, "findInvoicesByPhone").mockResolvedValue([
      {
        invoice_id: "inv-mob-1",
        invoice_no: "INV-2026-771",
        date: "2026-12-25",
        customer_id: "cust-1",
        customer_name: "Priya Sharma",
        customer_phone: "9876501234",
        grand_total: 1499,
        payment_mode: "UPI",
        status: "Completed",
        item_count: 1,
      },
    ]);
    const ctxSpy = vi.spyOn(SalesReturnService, "getReturnContext").mockResolvedValue({
      invoice_id: "inv-mob-1",
      invoice_no: "INV-2026-771",
      invoice_date: "2026-12-25",
      status: "Completed",
      customer: { id: "cust-1", name: "Priya Sharma", phone: "9876501234" },
      lines: [
        {
          invoice_item_id: "11",
          product_id: "prod-1",
          code: "SKU-771",
          name: "Kurti Set Pink M",
          original_quantity: 1,
          returned_quantity: 0,
          remaining_quantity: 1,
          unit_price: 1499,
          gst_rate: 5,
          tax_amount: 71.38,
          total_amount: 1499,
        },
      ],
      effective_policy: {
        policy_id: "pol-1",
        policy_version: 1,
        resolution_scope: "GLOBAL",
        return_window_days: 30,
        allowed_refund_modes: ["CREDIT_NOTE", "CASH"],
        allowed_return_reasons: ["Size Mismatch / Fit Issue"],
        supervisor_threshold: 5000,
      },
    });

    const root = createRoot(container);
    await act(async () => {
      root.render(
        <SmritiProPosSalesReturnModal onProcessReturn={vi.fn()} onClose={vi.fn()} />
      );
    });

    // Open mobile lookup drawer
    const lookupToggle = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Lost Receipt? Find by Mobile")
    );
    expect(lookupToggle).toBeTruthy();
    await act(async () => {
      lookupToggle!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const phoneInput = container.querySelector('input[placeholder*="mobile number"]') as HTMLInputElement;
    expect(phoneInput).toBeTruthy();
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(phoneInput, "9876501234");
      phoneInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const findBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Find Bills")
    );
    await act(async () => {
      findBtn!.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(findSpy).toHaveBeenCalledWith("9876501234");
    const billBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("INV-2026-771")
    );
    expect(billBtn).toBeTruthy();

    await act(async () => {
      billBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(ctxSpy).toHaveBeenCalledWith("inv-mob-1");
    expect(container.textContent).toContain("Kurti Set Pink M");
  });

  it("handles Without Bill Ref SKU scan, blind supervisor PIN, and Exchange Credit Note handoff", async () => {
    vi.spyOn(SalesReturnService, "previewBlindReturn").mockImplementation(async (items) => {
      if (!items || items.length === 0) {
        return {
          lines: [],
          tax_total: 0,
          grand_total: 0,
          supervisor_threshold: 5000,
          threshold_exceeded: false,
          required_actions: ["BLIND_RETURN"],
          allow_rate_alteration_wor: false,
          apply_lsq_for_return_wor: true,
          min_val_for_credit_note: 100,
          below_min_credit_note_value: false,
          reuse_credit_note: true,
        };
      }
      return {
        lines: [
          {
            product_id: "prod-blind-1",
            code: "SKU-DENIM-32",
            name: "Slim Stretch Jeans 32",
            quantity: 1,
            catalog_unit_price: 1200,
            applied_unit_price: 1200,
            gst_rate: 5,
            tax_amount: 57.14,
            total_amount: 1200,
            rate_altered: false,
            lsq_applied: true,
          },
        ],
        tax_total: 57.14,
        grand_total: 1200,
        supervisor_threshold: 5000,
        threshold_exceeded: false,
        required_actions: ["BLIND_RETURN"],
        allow_rate_alteration_wor: false,
        apply_lsq_for_return_wor: true,
        min_val_for_credit_note: 100,
        below_min_credit_note_value: false,
        reuse_credit_note: true,
      };
    });

    vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      verified: true,
      supervisor_id: "usr-mgr-1",
      supervisor_name: "Manager",
      auth_token: "signed-blind-tok",
      authorized_at: new Date().toISOString(),
    });

    const createSpy = vi.spyOn(SalesReturnService, "createSalesReturn").mockResolvedValue({
      id: "RET-999",
      return_no: "RET-999",
      original_invoice_id: null,
      return_reference_type: "WITHOUT_REFERENCE",
      credit_note_number: "CN-RET-999",
      date: "2026-12-26",
      tax_total: 57.14,
      grand_total: 1200,
      status: "Completed",
      items: [],
    });

    const onProcess = vi.fn();
    const onExchange = vi.fn();
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SmritiProPosSalesReturnModal
          initialReturnMode="BLIND_RETURN"
          products={[
            {
              id: "prod-blind-1",
              code: "SKU-DENIM-32",
              name: "Slim Stretch Jeans 32",
              price: 1200,
              mrp: 1399,
              stock: 10,
              category: "Apparel",
              gstPercentage: 5,
            } as any,
          ]}
          onProcessReturn={onProcess}
          onExchangeWithCreditNote={onExchange}
          onClose={vi.fn()}
        />
      );
    });

    // Original Mode must be disabled in Without Bill Ref
    const origBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Original Mode")
    ) as HTMLButtonElement;
    expect(origBtn.disabled).toBe(true);

    // Search & add SKU
    const skuInput = container.querySelector('input[placeholder*="Scan item barcode"]') as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(skuInput, "SKU-DENIM-32");
      skuInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const addHitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Slim Stretch Jeans 32")
    );
    expect(addHitBtn).toBeTruthy();
    await act(async () => {
      addHitBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    // Click Credit Note & Exchange in New Bill [F8]
    const exchBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Credit Note & Exchange in New Bill")
    ) as HTMLButtonElement;
    expect(exchBtn.disabled).toBe(false);
    await act(async () => {
      exchBtn.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    // Enter Supervisor PIN on modal
    for (const digit of ["1", "2", "3", "4"]) {
      const kBtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === digit
      );
      await act(async () => {
        kBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      });
    }
    const approveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Authorize")
    );
    await act(async () => {
      approveBtn!.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(createSpy).toHaveBeenCalledTimes(1);
    const submittedPayload = createSpy.mock.calls[0][0];
    expect(submittedPayload.original_invoice_id).toBeUndefined();
    expect(submittedPayload.return_reference_type).toBe("WITHOUT_REFERENCE");
    expect(submittedPayload.is_blind_return).toBe(true);
    expect(onExchange).toHaveBeenCalledWith(
      expect.objectContaining({
        creditNoteNo: "CN-RET-999",
        amount: 1200,
      })
    );
  });

  it("pre-populates Credit Note + Cash split rows in InvoiceSettlementModal during exchange checkout", async () => {
    const onComplete = vi.fn();
    const root = createRoot(container);

    await act(async () => {
      root.render(
        <SmritiInvoiceSettlementModal
          isOpen={true}
          billNo="INV-EX-01"
          billDate="2026-12-26"
          customer={null}
          netAmount={1500}
          transaction="Cash"
          activeExchangeCreditNote={{
            creditNoteNo: "CN-RET-999",
            amount: 1200,
            reuseAllowed: true,
          }}
          onCompleteSettlement={onComplete}
          onClose={vi.fn()}
        />
      );
    });

    expect(container.textContent).toContain("Credit Note");
    const refInput = container.querySelector('input[value="CN-RET-999"]') as HTMLInputElement;
    expect(refInput).toBeTruthy();

    const finishBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Complete Settlement")
    );
    expect(finishBtn).toBeTruthy();
    await act(async () => {
      finishBtn!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    expect(onComplete).toHaveBeenCalledTimes(1);
    const [rows] = onComplete.mock.calls[0];
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ mode: "Credit Note", refNo: "CN-RET-999", amount: 1200 }),
        expect.objectContaining({ mode: "Cash", amount: 300 }),
      ])
    );
  });

  it("toggles Sales Return modal between Fit-to-Window and Full Screen modes", async () => {
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <SmritiProPosSalesReturnModal onProcessReturn={vi.fn()} onClose={vi.fn()} />
      );
    });

    const shell = container.querySelector('[data-testid="sales-return-modal-shell"]') as HTMLElement;
    expect(shell.className).toContain("w-[96vw]");
    expect(shell.className).toContain("h-[92vh]");

    const toggleBtn = container.querySelector('button[aria-label="Full Screen"]') as HTMLButtonElement;
    expect(toggleBtn).toBeTruthy();
    await act(async () => {
      toggleBtn.click();
    });

    expect(shell.className).toContain("w-screen");
    expect(shell.className).toContain("h-screen");

    const fitBtn = container.querySelector('button[aria-label="Fit to Window"]') as HTMLButtonElement;
    expect(fitBtn).toBeTruthy();
    await act(async () => {
      fitBtn.click();
    });

    expect(shell.className).toContain("w-[96vw]");
  });
});
