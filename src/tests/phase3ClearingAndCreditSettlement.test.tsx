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
 * Classification: Phase 3 Vitest Suite — Card Clearing & Credit Note Clearance Workspaces
 */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { CardClearingWorkspace } from "../components/finance/CardClearingWorkspace";
import { CreditSaleSettlementWorkspace } from "../components/finance/CreditSaleSettlementWorkspace";
import * as apiFetchModule from "../lib/apiFetchV1";

describe("Phase 3: Card Acquirer Clearing & Credit Sale Settlement UI", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    container.remove();
  });

  it("submits selected pending card slips to acquirer clearing batch", async () => {
    const fetchSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockImplementation(async (url: string, opts?: any) => {
      if (url === "/clearing/cards/pending") {
        return {
          items: [
            {
              payment_tx_id: "ptx-1",
              transaction_no: "TX-1001",
              invoice_id: "inv-1",
              invoice_no: "INV-2026-100",
              invoice_date: "2026-12-26",
              customer_name: "Walk-in",
              tender_type: "CARD",
              amount: 2000,
              mdr_pct: 1.5,
              estimated_mdr: 30,
              estimated_net: 1970,
              acquirer_name: "HDFC Bank EDC",
              gateway_reference: "AUTH-123",
            },
          ],
          total_gross: 2000,
          total_estimated_mdr: 30,
          total_estimated_net: 1970,
          acquirers: ["HDFC Bank EDC"],
        };
      }
      if (url === "/clearing/cards/batches" && !opts?.method) {
        return [];
      }
      if (url === "/clearing/cards/batches/submit" && opts?.method === "POST") {
        return {
          id: "ccb-1",
          batch_no: "CCSUB-20261226-001",
          acquirer_name: "HDFC Bank EDC",
          submission_date: "2026-12-26",
          total_gross_amount: 2000,
          expected_mdr_amount: 30,
          expected_net_amount: 1970,
          mdr_variance_amount: 0,
          status: "SUBMITTED",
          item_count: 1,
        };
      }
      return [];
    });

    const onNotif = vi.fn();
    const root = createRoot(container);
    await act(async () => {
      root.render(<CardClearingWorkspace initialTab="SUBMISSION" onNotification={onNotif} />);
    });

    expect(container.textContent).toContain("TX-1001");
    const chk = container.querySelector('tbody input[type="checkbox"]') as HTMLInputElement;
    expect(chk).toBeTruthy();
    await act(async () => {
      chk.click();
    });

    const submitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Submit Batch")
    ) as HTMLButtonElement;
    expect(submitBtn.disabled).toBe(false);
    await act(async () => {
      submitBtn.click();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      "/clearing/cards/batches/submit",
      expect.objectContaining({ method: "POST" })
    );
    expect(onNotif).toHaveBeenCalledWith(
      "Card Batch Submitted",
      expect.stringContaining("CCSUB-20261226-001"),
      "success"
    );
  });

  it("auto-allocates FIFO and clears an open Credit Note against customer credit invoices", async () => {
    const fetchSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockImplementation(async (url: string, opts?: any) => {
      if (url.startsWith("/credit-settlements/customers?")) {
        return [
          {
            customer_id: "cust-1",
            code: "K001",
            name: "Kiran Traders",
            mobile: "9820000001",
            outstanding: 1500,
            credit_limit: 50000,
          },
        ];
      }
      if (url === "/credit-settlements/customers") {
        return [
          {
            customer_id: "cust-1",
            code: "K001",
            name: "Kiran Traders",
            mobile: "9820000001",
            outstanding: 1500,
            credit_limit: 50000,
          },
        ];
      }
      if (url === "/credit-settlements/customers/cust-1/workspace") {
        return {
          customer: {
            customer_id: "cust-1",
            code: "K001",
            name: "Kiran Traders",
            mobile: "9820000001",
            outstanding: 1500,
            credit_limit: 50000,
          },
          open_invoices: [
            {
              invoice_id: "inv-cr-1",
              invoice_no: "INV-CR-101",
              date: "2026-12-20",
              grand_total: 900,
              paid_amount: 0,
              balance_amount: 900,
              payment_mode: "CREDIT",
              status: "Completed",
            },
          ],
          open_credit_notes: [
            {
              id: "cn-1",
              credit_note_no: "CN-RET-555",
              sales_return_id: "sr-555",
              issued_amount: 1200,
              redeemed_amount: 0,
              remaining_balance: 1200,
              status: "OPEN",
              reuse_allowed: true,
            },
          ],
          recent_ledger: [],
        };
      }
      if (url === "/credit-settlements/clear-credit-note" && opts?.method === "POST") {
        return {
          credit_note_no: "CN-RET-555",
          credit_note_status: "PARTIALLY_USED",
          remaining_credit_note_balance: 300,
          total_applied: 900,
          customer_outstanding_after: 600,
          updated_invoices: [],
        };
      }
      return {};
    });

    const onNotif = vi.fn();
    const root = createRoot(container);
    await act(async () => {
      root.render(<CreditSaleSettlementWorkspace initialTab="CLEAR_CN" onNotification={onNotif} />);
    });

    const custBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Kiran Traders")
    );
    expect(custBtn).toBeTruthy();
    await act(async () => {
      custBtn!.click();
    });

    expect(container.textContent).toContain("INV-CR-101");
    expect(container.textContent).toContain("CN-RET-555");

    const fifoBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Auto-Allocate FIFO")
    ) as HTMLButtonElement;
    await act(async () => {
      fifoBtn.click();
    });

    const clearBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Clear Credit Note Against Selected Bills")
    ) as HTMLButtonElement;
    expect(clearBtn.disabled).toBe(false);
    await act(async () => {
      clearBtn.click();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      "/credit-settlements/clear-credit-note",
      expect.objectContaining({ method: "POST" })
    );
    expect(onNotif).toHaveBeenCalledWith(
      "Credit Note Cleared",
      expect.stringContaining("CN-RET-555"),
      "success"
    );
  });
});
