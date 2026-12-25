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
 * Classification: Price Revision Supervisor Token Verification Suite (T2)
 */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import PriceRevisionStudioWorkspace from "../components/pricing/PriceRevisionStudioWorkspace";
import * as apiFetchV1Module from "../lib/apiFetchV1";

describe("PriceRevisionStudioWorkspace — Supervisor Token Flow (T2)", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    container.remove();
  });

  it("obtains a signed PRICE_REVISION_APPROVAL token via ProPosSupervisorAuthModal and never sends raw PIN", async () => {
    const pendingRevision = {
      id: "rev-001",
      revision_number: "PR-001",
      variant_id: "var-1",
      item_name: "Classic Running Shoe",
      variant_sku: "SHOE-42",
      barcode: "8901234567890",
      old_mrp: 1000,
      old_selling_price: 900,
      revised_mrp: 1200,
      revised_selling_price: 1050,
      effective_from: "2026-12-25T10:00:00Z",
      status: "PENDING_APPROVAL",
      reason_code: "SUPPLIER_REVISION",
      created_by: "usr-cashier-1",
      created_at: "2026-12-25T09:00:00Z",
    };

    const apiSpy = vi.spyOn(apiFetchV1Module, "apiFetchV1").mockImplementation(async (url: string, opts?: any) => {
      if (url.startsWith("/pricing/revisions?limit=")) {
        return [pendingRevision];
      }
      if (url === "/auth/verify-supervisor-pin") {
        return {
          verified: true,
          supervisor_id: "MGR-01",
          supervisor_name: "Store Manager",
          action_type: "PRICE_REVISION_APPROVAL",
          auth_token: "signed.price.revision.jwt",
          authorized_at: "2026-12-25T10:01:00Z",
        };
      }
      if (url === "/pricing/revisions/rev-001/approve") {
        return { ...pendingRevision, status: "ACTIVE" };
      }
      return [];
    });

    const root = createRoot(container);
    await act(async () => {
      root.render(React.createElement(PriceRevisionStudioWorkspace, { onNotification: vi.fn() }));
    });

    // Switch to Approval Queue tab
    const approvalsTabBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Approval Queue")
    );
    expect(approvalsTabBtn).toBeTruthy();
    await act(async () => {
      approvalsTabBtn!.click();
    });

    // Open Approve modal on pending revision row
    const approveBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.getAttribute("title") === "Approve" || b.textContent?.includes("Approve")
    );
    expect(approveBtn).toBeTruthy();
    await act(async () => {
      approveBtn!.click();
    });

    // Raw PIN input must NOT exist inside Approve Price Revision modal
    expect(container.textContent).toContain("Approve Price Revision");
    expect(container.querySelector('input[placeholder*="Enter PIN"]')).toBeNull();

    // Open ProPosSupervisorAuthModal via Supervisor Authorize button
    const supAuthBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Supervisor Authorize")
    );
    expect(supAuthBtn).toBeTruthy();
    await act(async () => {
      supAuthBtn!.click();
    });

    expect(container.textContent).toContain("Supervisor PIN: Price Revision Approval");
    expect(container.textContent).toContain("PRICE_REVISION_APPROVAL");

    // Enter PIN 739152 using keypad and submit
    for (const d of ["7", "3", "9", "1", "5", "2"]) {
      const kbtn = Array.from(container.querySelectorAll("button")).find((b) => b.textContent?.trim() === d);
      expect(kbtn).toBeTruthy();
      await act(async () => {
        kbtn!.click();
      });
    }

    const authorizeSubmitBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Authorize Override")
    );
    expect(authorizeSubmitBtn).toBeTruthy();
    await act(async () => {
      authorizeSubmitBtn!.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });

    expect(apiSpy).toHaveBeenCalledWith(
      "/auth/verify-supervisor-pin",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({
          action_type: "PRICE_REVISION_APPROVAL",
          reference_id: "rev-001",
        }),
      })
    );

    const approveCall = apiSpy.mock.calls.find(([u]) => u === "/pricing/revisions/rev-001/approve");
    expect(approveCall).toBeTruthy();
    const sentBody = JSON.parse(String((approveCall![1] as any).body));
    expect(sentBody).toEqual({
      action: "APPROVE",
      supervisor_pin: "signed.price.revision.jwt",
    });
    expect(sentBody.supervisor_pin).not.toBe("739152");

    await act(async () => root.unmount());
  });
});
