/**
 * @vitest-environment jsdom
 */
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 3.79.0
 * Created      : 2026-08-28
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  ProPosSupervisorAuthModal,
  SupervisorAuthResult,
} from "../components/billing/propos/ProPosSupervisorAuthModal";
import * as apiFetchModule from "../lib/apiFetchV1";

describe("ProPOS Real-Time Supervisor PIN Authorization & Lockout Control", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    container.remove();
  });

  it("STEP 1: should export ProPosSupervisorAuthModal component function", () => {
    expect(typeof ProPosSupervisorAuthModal).toBe("function");
  });

  it("STEP 2: should validate SupervisorAuthResult data model properties", () => {
    const sampleResult: SupervisorAuthResult = {
      supervisor_id: "SUP-001",
      supervisor_name: "Anita Sharma (Store Manager)",
      action_type: "NEGATIVE_CASH_DRAWER",
      auth_token: "signed.jwt.token",
      authorized_at: new Date().toISOString(),
      reason: "Approved emergency cash withdrawal for vendor payout",
    };

    expect(sampleResult.supervisor_id).toBe("SUP-001");
    expect(sampleResult.action_type).toBe("NEGATIVE_CASH_DRAWER");
  });

  async function renderAndSubmitPin(onAuthorized: any, onClose: any, actionType: any) {
    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(ProPosSupervisorAuthModal, {
          isOpen: true,
          onClose,
          actionType,
          onAuthorized,
        })
      );
    });

    const buttons = Array.from(container.querySelectorAll("button"));
    for (const digit of ["8", "4", "7", "2", "9", "1"]) {
      const btn = buttons.find((b) => b.textContent?.trim() === digit);
      expect(btn).toBeTruthy();
      await act(async () => {
        btn!.click();
      });
    }

    const form = container.querySelector("form");
    expect(form).toBeTruthy();
    await act(async () => {
      form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    return root;
  }

  it("STEP 3: rejects missing server auth_token without synthesizing a client fallback", async () => {
    const postSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      verified: true,
      supervisor_id: "SUP-001",
      supervisor_name: "Anita Sharma",
      // auth_token intentionally omitted by backend
    });
    const onAuthorized = vi.fn();

    const root = await renderAndSubmitPin(onAuthorized, vi.fn(), "PRICE_OVERRIDE");

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(onAuthorized).not.toHaveBeenCalled();
    expect(container.textContent).toContain("did not return a valid signed authorization token");
    await act(async () => root.unmount());
  });

  it("STEP 4: forwards valid server-signed token when backend returns auth_token", async () => {
    const postSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({
      verified: true,
      supervisor_id: "MGR-001",
      supervisor_name: "Anita Sharma",
      auth_token: "signed.server.jwt.token",
      authorized_at: "2026-12-25T10:00:00Z",
    });
    const onAuthorized = vi.fn();
    const onClose = vi.fn();

    const root = await renderAndSubmitPin(onAuthorized, onClose, "FORCED_SHIFT_RESET");

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(onAuthorized).toHaveBeenCalledTimes(1);
    expect(onAuthorized).toHaveBeenCalledWith(
      expect.objectContaining({
        supervisor_id: "MGR-001",
        supervisor_name: "Anita Sharma",
        action_type: "FORCED_SHIFT_RESET",
        auth_token: "signed.server.jwt.token",
      })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => root.unmount());
  });
});
