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

    vi.spyOn(SalesReturnService, "previewReturn").mockResolvedValue({
      invoice_id: "inv-ret-hv",
      lines: [
        {
          invoice_item_id: "101",
          product_id: "prod-1",
          quantity: 1,
          tax_amount: 0,
          total_amount: 6000,
        },
      ],
      tax_total: 0,
      grand_total: 6000,
      supervisor_threshold: 5000,
      threshold_exceeded: true,
      required_actions: ["HIGH_VALUE_RETURN"],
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

    vi.spyOn(SalesReturnService, "previewReturn").mockResolvedValue({
      invoice_id: "inv-old-1",
      lines: [
        {
          invoice_item_id: "101",
          product_id: "prod-1",
          quantity: 1,
          tax_amount: 0,
          total_amount: 500,
        },
      ],
      tax_total: 0,
      grand_total: 500,
      supervisor_threshold: 5000,
      threshold_exceeded: false,
      required_actions: ["EXPIRED_RETURN_WINDOW"],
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

  it("includes tax in threshold check, modal amount, maxAmount, and refund total (crossing threshold only after tax)", async () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    vi.spyOn(SalesReturnService, "getReturnContext").mockResolvedValue({
      invoice_id: "inv-ret-tax-hv",
      invoice_no: "INV-TAX-HV-1",
      invoice_date: todayStr,
      status: "PAID",
      lines: [
        {
          invoice_item_id: "201",
          product_id: "prod-tax-1",
          code: "SKU-TAX-HV",
          name: "Taxable Jacket",
          original_quantity: 2,
          returned_quantity: 0,
          remaining_quantity: 2,
          unit_price: 4500,
          gst_rate: 18,
          tax_amount: 1620,
          total_amount: 10620,
        },
      ],
      effective_policy: {
        policy_id: "pol-tax-1",
        policy_version: 1,
        resolution_scope: "GLOBAL",
        return_window_days: 30,
        allowed_refund_modes: ["CREDIT_NOTE", "CASH"],
        allowed_return_reasons: ["Size Mismatch / Fit Issue"],
        supervisor_threshold: 5000,
      },
    });

    const previewSpy = vi.spyOn(SalesReturnService, "previewReturn").mockResolvedValue({
      invoice_id: "inv-ret-tax-hv",
      lines: [
        {
          invoice_item_id: "201",
          product_id: "prod-tax-1",
          quantity: 1,
          tax_amount: 810,
          total_amount: 5310,
        },
      ],
      tax_total: 810,
      grand_total: 5310,
      supervisor_threshold: 5000,
      threshold_exceeded: true,
      required_actions: ["HIGH_VALUE_RETURN"],
    });

    const createReturnSpy = vi.spyOn(SalesReturnService, "createSalesReturn").mockResolvedValue({
      id: "RET-TAX-HV-1",
      return_no: "RET-TAX-HV-1",
      original_invoice_id: "inv-ret-tax-hv",
      credit_note_number: "CN-RET-TAX-HV-1",
      date: todayStr,
      tax_total: 810,
      grand_total: 5310,
      status: "Completed",
      items: [],
    });

    const verifyPinSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      verified: true,
      supervisor_id: "MGR-01",
      supervisor_name: "Store Manager",
      action_type: "HIGH_VALUE_RETURN",
      auth_token: "signed.tax.hv.override.jwt",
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

    const billInput = container.querySelector('input[placeholder*="INV-001"]') as HTMLInputElement;
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      nativeSetter?.call(billInput, "INV-TAX-HV-1");
      billInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      billInput.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    // Qty 1: Pre-tax 4500 <= threshold 5000, but Post-tax 4500 + (1620/2 = 810) = 5310 > threshold 5000
    const qtyInput = container.querySelector('input[type="number"]') as HTMLInputElement;
    await act(async () => {
      nativeSetter?.call(qtyInput, "1");
      qtyInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // Both row refund and footer total display server-quoted -₹5310.00
    expect(previewSpy).toHaveBeenCalledWith(
      "inv-ret-tax-hv",
      [{ product_id: "prod-tax-1", sales_invoice_item_id: "201", quantity: 1 }],
      false
    );
    expect(container.textContent).toContain("-₹5310.00");

    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Issue Return")
    );
    await act(async () => {
      submitBtn!.click();
    });

    // Threshold check must have triggered supervisor modal despite pre-tax 4500 <= 5000
    expect(createReturnSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Supervisor PIN: High Value Sales Return Approval");
    expect(container.textContent).toContain("₹5310.00");

    for (const d of ["8", "4", "7", "2", "9", "1"]) {
      const kbtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === d
      );
      await act(async () => {
        kbtn!.click();
      });
    }
    const authBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Authorize Override")
    );
    await act(async () => {
      authBtn!.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(verifyPinSpy).toHaveBeenCalledWith(
      "/auth/verify-supervisor-pin",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({
          action_type: "HIGH_VALUE_RETURN",
          reference_id: "inv-ret-tax-hv",
          max_amount: 5310,
        }),
      })
    );
    expect(createReturnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        original_invoice_id: "inv-ret-tax-hv",
        supervisor_auth_token: "signed.tax.hv.override.jwt",
        tax_total: 810,
        grand_total: 5310,
        items: [
          expect.objectContaining({
            sales_invoice_item_id: "201",
            quantity: 1,
            price: 4500,
            gst_rate: 18,
            tax_amount: 810,
            total_amount: 5310,
          }),
        ],
      })
    );
    await act(async () => root.unmount());
  });

  it("displays and submits the server-computed refund quote without duplicate browser calculation", async () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    vi.spyOn(SalesReturnService, "getReturnContext").mockResolvedValue({
      invoice_id: "inv-ret-round",
      invoice_no: "INV-RND-1",
      invoice_date: todayStr,
      status: "PAID",
      lines: [
        {
          invoice_item_id: "301",
          product_id: "prod-rnd-1",
          code: "SKU-RND",
          name: "Tax-Inclusive Discounted Item",
          original_quantity: 2,
          returned_quantity: 0,
          remaining_quantity: 2,
          unit_price: 1180,
          gst_rate: 18,
          tax_amount: 324,
          total_amount: 2124,
        },
      ],
      effective_policy: {
        policy_id: "pol-rnd-1",
        policy_version: 1,
        resolution_scope: "GLOBAL",
        return_window_days: 30,
        allowed_refund_modes: ["CREDIT_NOTE", "CASH"],
        allowed_return_reasons: ["Size Mismatch / Fit Issue"],
        supervisor_threshold: 5000,
      },
    });

    const previewSpy = vi.spyOn(SalesReturnService, "previewReturn").mockResolvedValue({
      invoice_id: "inv-ret-round",
      lines: [
        {
          invoice_item_id: "301",
          product_id: "prod-rnd-1",
          quantity: 1,
          tax_amount: 162,
          total_amount: 1062,
        },
      ],
      tax_total: 162,
      grand_total: 1062,
      supervisor_threshold: 5000,
      threshold_exceeded: false,
      required_actions: [],
    });

    const createReturnSpy = vi.spyOn(SalesReturnService, "createSalesReturn").mockResolvedValue({
      id: "RET-RND-1",
      return_no: "RET-RND-1",
      original_invoice_id: "inv-ret-round",
      credit_note_number: "CN-RET-RND-1",
      date: todayStr,
      tax_total: 162,
      grand_total: 1062,
      status: "Completed",
      items: [],
    });

    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(SmritiProPosSalesReturnModal, {
          onProcessReturn: vi.fn(),
          onClose: vi.fn(),
        })
      );
    });

    const billInput = container.querySelector('input[placeholder*="INV-001"]') as HTMLInputElement;
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      nativeSetter?.call(billInput, "INV-RND-1");
      billInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      billInput.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    const qtyInput = container.querySelector('input[type="number"]') as HTMLInputElement;
    await act(async () => {
      nativeSetter?.call(qtyInput, "1");
      qtyInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // Server returned discounted tax-inclusive quote ₹1062.00 (never gross 1180 or 1180+162)
    expect(previewSpy).toHaveBeenCalledWith(
      "inv-ret-round",
      [{ product_id: "prod-rnd-1", sales_invoice_item_id: "301", quantity: 1 }],
      false
    );
    expect(container.textContent).toContain("-₹1062.00");

    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Issue Return")
    );
    await act(async () => {
      submitBtn!.click();
    });

    expect(createReturnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        original_invoice_id: "inv-ret-round",
        tax_total: 162,
        grand_total: 1062,
        items: [
          expect.objectContaining({
            quantity: 1,
            price: 1180,
            tax_amount: 162,
            total_amount: 1062,
          }),
        ],
      })
    );
    await act(async () => root.unmount());
  });

  it("ProcessSalesReturnModal displays server preview amount and uses it for threshold, modal display, and max_amount", async () => {
    const todayStr = new Date().toISOString().slice(0, 10);
    vi.spyOn(SalesReturnService, "getReturnContext").mockResolvedValue({
      invoice_id: "inv-proc-hv",
      invoice_no: "INV-PROC-HV-1",
      invoice_date: todayStr,
      status: "PAID",
      lines: [
        {
          invoice_item_id: "401",
          product_id: "prod-proc-1",
          code: "SKU-PROC-HV",
          name: "Taxable Sneaker",
          original_quantity: 2,
          returned_quantity: 0,
          remaining_quantity: 2,
          unit_price: 4500,
          gst_rate: 18,
          tax_amount: 1620,
          total_amount: 10620,
        },
      ],
      effective_policy: {
        policy_id: "pol-proc-1",
        policy_version: 1,
        resolution_scope: "GLOBAL",
        return_window_days: 30,
        allowed_refund_modes: ["CREDIT_NOTE", "CASH"],
        allowed_return_reasons: ["DEFECTIVE"],
        supervisor_threshold: 5000,
      },
    });

    const previewSpy = vi.spyOn(SalesReturnService, "previewReturn").mockResolvedValue({
      invoice_id: "inv-proc-hv",
      lines: [
        {
          invoice_item_id: "401",
          product_id: "prod-proc-1",
          quantity: 1,
          tax_amount: 810,
          total_amount: 5310,
        },
      ],
      tax_total: 810,
      grand_total: 5310,
      supervisor_threshold: 5000,
      threshold_exceeded: true,
      required_actions: ["HIGH_VALUE_RETURN"],
    });

    const createReturnSpy = vi.spyOn(SalesReturnService, "createSalesReturn").mockResolvedValue({
      id: "RET-PROC-HV-1",
      return_no: "RET-PROC-HV-1",
      original_invoice_id: "inv-proc-hv",
      credit_note_number: "CN-RET-PROC-HV-1",
      date: todayStr,
      tax_total: 810,
      grand_total: 5310,
      status: "Completed",
      items: [],
    });

    const verifyPinSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      verified: true,
      supervisor_id: "MGR-01",
      supervisor_name: "Store Manager",
      action_type: "HIGH_VALUE_RETURN",
      auth_token: "signed.proc.hv.jwt",
      authorized_at: new Date().toISOString(),
    });

    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(ProcessSalesReturnModal, {
          isOpen: true,
          onClose: vi.fn(),
          onReturnProcessed: vi.fn(),
          invoice: { id: "inv-proc-hv", invoice_number: "INV-PROC-HV-1" },
        })
      );
    });

    const qtyInput = container.querySelector('input[type="number"]') as HTMLInputElement;
    const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      nativeSetter?.call(qtyInput, "1");
      qtyInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    expect(previewSpy).toHaveBeenCalledWith(
      "inv-proc-hv",
      [{ product_id: "prod-proc-1", sales_invoice_item_id: "401", quantity: 1 }],
      false
    );
    expect(container.textContent).toContain("₹5310.00");

    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Process Return")
    );
    await act(async () => {
      submitBtn!.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(createReturnSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain("Supervisor PIN: High Value Sales Return Approval");
    expect(container.textContent).toContain("₹5310.00");

    for (const d of ["8", "4", "7", "2", "9", "1"]) {
      const kbtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === d
      );
      await act(async () => {
        kbtn!.click();
      });
    }
    const authBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Authorize Override")
    );
    await act(async () => {
      authBtn!.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(verifyPinSpy).toHaveBeenCalledWith(
      "/auth/verify-supervisor-pin",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({
          action_type: "HIGH_VALUE_RETURN",
          reference_id: "inv-proc-hv",
          max_amount: 5310,
        }),
      })
    );
    expect(createReturnSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        original_invoice_id: "inv-proc-hv",
        supervisor_auth_token: "signed.proc.hv.jwt",
        tax_total: 810,
        grand_total: 5310,
      }),
      expect.any(String)
    );
    await act(async () => root.unmount());
  });
});
