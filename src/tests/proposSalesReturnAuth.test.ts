/**
 * @vitest-environment jsdom
 */
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Verification Suite — Frontend Return Supervisor Token Flow (T2)
 */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { SmritiProPosSalesReturnModal } from "../components/billing/propos/ProPosSalesReturnD";
import { ProcessSalesReturnModal } from "../components/ProcessSalesReturn";
import * as apiFetchModule from "../lib/apiFetchV1";
import { SalesReturnService } from "../services/salesReturnService";

describe("Frontend Return Flow — Supervisor PIN & Token Enforcement", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    container.remove();
  });

  it("requests a signed token via /auth/verify-supervisor-pin and sends supervisor_auth_token for high-value returns", async () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    vi.spyOn(SalesReturnService, "getReturnContext").mockResolvedValue({
      invoice_id: "inv-ret-hv",
      invoice_no: "INV-HV-1",
      invoice_date: todayStr,
      status: "PAID",
      lines: [
        {
          invoice_item_id: "101",
          product_id: "prod-1",
          code: "SKU-HV",
          name: "Luxury Boot",
          original_quantity: 2,
          returned_quantity: 0,
          remaining_quantity: 2,
          unit_price: 6000,
          gst_rate: 0,
          tax_amount: 0,
          total_amount: 12000,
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

    const createReturnSpy = vi.spyOn(SalesReturnService, "createSalesReturn").mockResolvedValue({
      id: "RET-HV-1",
      return_no: "RET-HV-1",
      original_invoice_id: "inv-ret-hv",
      credit_note_number: "CN-RET-HV-1",
      date: todayStr,
      tax_total: 0,
      grand_total: 6000,
      status: "Completed",
      items: [],
    });

    const verifyPinSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      verified: true,
      supervisor_id: "MGR-01",
      supervisor_name: "Store Manager",
      action_type: "HIGH_VALUE_RETURN",
      auth_token: "signed.return.override.jwt",
      authorized_at: new Date().toISOString(),
    });

    const root = createRoot(container);
    const onProcessReturn = vi.fn();
    await act(async () => {
      root.render(
        React.createElement(SmritiProPosSalesReturnModal, {
          onProcessReturn,
          onClose: vi.fn(),
        })
      );
    });

    // Load invoice context
    const billInput = container.querySelector('input[placeholder*="INV-001"]') as HTMLInputElement;
    expect(billInput).toBeTruthy();
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      nativeSetter?.call(billInput, "INV-HV-1");
      billInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const loadForm = billInput.closest("form")!;
    await act(async () => {
      loadForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    // Set return qty = 1 (₹6000 > supervisor_threshold 5000)
    const qtyInput = container.querySelector('input[type="number"]') as HTMLInputElement;
    expect(qtyInput).toBeTruthy();
    await act(async () => {
      nativeSetter?.call(qtyInput, "1");
      qtyInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // Click Issue Return & Refund -> should open Supervisor PIN modal, NOT call createSalesReturn yet
    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Issue Return")
    );
    expect(submitBtn).toBeTruthy();
    await act(async () => {
      submitBtn!.click();
    });
    expect(createReturnSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Supervisor PIN: High Value Sales Return Approval");

    // Enter 6-digit PIN via modal keypad and authorize
    for (const d of ["8", "4", "7", "2", "9", "1"]) {
      const kbtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === d
      );
      expect(kbtn).toBeTruthy();
      await act(async () => {
        kbtn!.click();
      });
    }
    const authSubmitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Authorize Override")
    );
    expect(authSubmitBtn).toBeTruthy();
    const supForm = authSubmitBtn!.closest("form")!;
    await act(async () => {
      supForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(verifyPinSpy).toHaveBeenCalledWith(
      "/auth/verify-supervisor-pin",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({
          action_type: "HIGH_VALUE_RETURN",
        }),
      })
    );
    expect(createReturnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        original_invoice_id: "inv-ret-hv",
        supervisor_auth_token: "signed.return.override.jwt",
      })
    );
    await act(async () => root.unmount());
  });

  it("ProcessSalesReturnModal prompts supervisor PIN for expired return window and sends supervisor_auth_token", async () => {
    vi.spyOn(SalesReturnService, "getReturnContext").mockResolvedValue({
      invoice_id: "inv-old-1",
      invoice_no: "INV-OLD-1",
      invoice_date: "2020-01-01",
      status: "PAID",
      lines: [
        {
          invoice_item_id: "101",
          product_id: "prod-1",
          code: "SKU-OLD",
          name: "Legacy Boot",
          original_quantity: 1,
          returned_quantity: 0,
          remaining_quantity: 1,
          unit_price: 500,
          gst_rate: 0,
          tax_amount: 0,
          total_amount: 500,
        },
      ],
      effective_policy: {
        policy_id: "pol-1",
        policy_version: 1,
        resolution_scope: "GLOBAL",
        return_window_days: 30,
        allowed_refund_modes: ["CREDIT_NOTE", "CASH"],
        allowed_return_reasons: ["DEFECTIVE"],
        supervisor_threshold: 5000,
      },
    });

    const createReturnSpy = vi.spyOn(SalesReturnService, "createSalesReturn").mockResolvedValue({
      id: "RET-OLD-1",
      return_no: "RET-OLD-1",
      original_invoice_id: "inv-old-1",
      credit_note_number: "CN-RET-OLD-1",
      date: "2026-12-25",
      tax_total: 0,
      grand_total: 500,
      status: "Completed",
      items: [],
    });

    const verifyPinSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      verified: true,
      supervisor_id: "MGR-01",
      supervisor_name: "Store Manager",
      action_type: "EXPIRED_RETURN_WINDOW",
      auth_token: "signed.expired.window.jwt",
      authorized_at: new Date().toISOString(),
    });

    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(ProcessSalesReturnModal, {
          isOpen: true,
          onClose: vi.fn(),
          onReturnProcessed: vi.fn(),
          invoice: { id: "inv-old-1", invoice_number: "INV-OLD-1" },
        })
      );
    });

    const qtyInput = container.querySelector('input[type="number"]') as HTMLInputElement;
    expect(qtyInput).toBeTruthy();
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      nativeSetter?.call(qtyInput, "1");
      qtyInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Process Return")
    );
    expect(submitBtn).toBeTruthy();
    const returnForm = submitBtn!.closest("form")!;
    await act(async () => {
      returnForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(createReturnSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Supervisor PIN: Expired Return Window Override");

    for (const d of ["8", "4", "7", "2", "9", "1"]) {
      const kbtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === d
      );
      expect(kbtn).toBeTruthy();
      await act(async () => {
        kbtn!.click();
      });
    }
    const authSubmitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Authorize Override")
    );
    expect(authSubmitBtn).toBeTruthy();
    const supForm = authSubmitBtn!.closest("form")!;
    await act(async () => {
      supForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(verifyPinSpy).toHaveBeenCalledWith(
      "/auth/verify-supervisor-pin",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({
          action_type: "EXPIRED_RETURN_WINDOW",
        }),
      })
    );
    expect(createReturnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        original_invoice_id: "inv-old-1",
        supervisor_auth_token: "signed.expired.window.jwt",
      }),
      expect.any(String)
    );
    await act(async () => root.unmount());
  });
});
