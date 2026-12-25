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
 * Classification: WMS Dispatch Override Supervisor Token Verification Suite (T2)
 */

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { WmsStudioTab } from "../components/wms/WmsStudioTab";
import * as apiFetchModule from "../lib/apiFetch";
import * as apiFetchV1Module from "../lib/apiFetchV1";

describe("WmsStudioTab — Dispatch Override Supervisor Token Flow (T2)", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    vi.restoreAllMocks();
  });

  afterEach(() => {
    container.remove();
  });

  it("opens ProPosSupervisorAuthModal with WMS_DISPATCH_OVERRIDE and sends supervisor_override_token on partial dispatch", async () => {
    const manifestSummary = {
      manifest_id: "man-001",
      manifest_no: "MAN-2026-01",
      warehouse_id: "wh-1",
      dock_door_code: "DOCK-01",
      transporter_name: "SafeXpress",
      vehicle_no: "MH-01-XX-1111",
      status: "STAGED",
      total_cartons: 3,
      scanned_cartons: 2,
      total_weight_kg: 30,
      is_fully_scanned: false,
      cartons: [
        { carton_barcode: "BOX-1", items_count: 5, gross_weight_kg: 10, is_gate_scanned: true },
        { carton_barcode: "BOX-2", items_count: 5, gross_weight_kg: 10, is_gate_scanned: true },
        { carton_barcode: "BOX-3", items_count: 5, gross_weight_kg: 10, is_gate_scanned: false },
      ],
    };

    const mockHandler = async (url: string, _opts?: any) => {
      if (url === "/auth/verify-supervisor-pin") {
        return {
          verified: true,
          supervisor_id: "MGR-01",
          supervisor_name: "Warehouse Supervisor",
          action_type: "WMS_DISPATCH_OVERRIDE",
          auth_token: "signed.wms.dispatch.jwt",
          authorized_at: "2026-12-25T10:15:00Z",
        };
      }
      if (url === "/capabilities/feature-flags") {
        return [];
      }
      if (url === "/wms/warehouses") {
        return [{ id: "wh-1", name: "Central Hub", code: "WH-1" }];
      }
      if (url.includes("/docks")) {
        return [];
      }
      if (url.includes("/dispatch-manifests/man-001/dispatch")) {
        return {
          manifest_id: "man-001",
          manifest_no: "MAN-2026-01",
          warehouse_id: "wh-1",
          status: "DISPATCHED",
          gate_pass_no: "GP-001",
          vehicle_no: "MH-01-XX-1111",
          dispatched_cartons_count: 2,
          supervisor_override: true,
        };
      }
      if (url.includes("/dispatch-manifests/man-001")) {
        return manifestSummary;
      }
      if (url.includes("/dispatch-manifests")) {
        return { manifests: [manifestSummary], total_manifests: 1 };
      }
      return [];
    };

    const apiSpy = vi.spyOn(apiFetchV1Module, "apiFetchV1").mockImplementation(mockHandler);
    vi.spyOn(apiFetchModule, "apiFetchV1").mockImplementation(mockHandler);

    const root = createRoot(container);
    await act(async () => {
      root.render(
        React.createElement(WmsStudioTab, {
          currentUser: { id: "usr-wh-1", name: "Loader", role: "WAREHOUSE_CLERK" },
          onNotification: vi.fn(),
        })
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // Switch to Dock & Dispatch tab
    const dispatchTabBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Dock & Dispatch")
    );
    expect(dispatchTabBtn).toBeTruthy();
    await act(async () => {
      dispatchTabBtn!.click();
      await Promise.resolve();
      await Promise.resolve();
    });

    // Click manifest card in left list
    const manifestCard = Array.from(container.querySelectorAll("div, button")).find((el) =>
      el.textContent?.includes("MAN-2026-01") && el.getAttribute("class")?.includes("cursor-pointer")
    );
    expect(manifestCard).toBeTruthy();
    await act(async () => {
      (manifestCard as HTMLElement).click();
    });

    // Click Supervisor Override (Partial Load) button
    const overrideBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Supervisor Override (Partial Load)")
    );
    expect(overrideBtn).toBeTruthy();
    await act(async () => {
      overrideBtn!.click();
    });

    // ProPosSupervisorAuthModal opens with WMS_DISPATCH_OVERRIDE
    expect(container.textContent).toContain("Supervisor PIN: WMS Partial Dispatch Override");
    expect(container.textContent).toContain("WMS_DISPATCH_OVERRIDE");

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
          action_type: "WMS_DISPATCH_OVERRIDE",
          reference_id: "man-001",
        }),
      })
    );

    const dispatchCall = apiSpy.mock.calls.find(([u]) =>
      String(u).includes("/warehouses/wh-1/dispatch-manifests/man-001/dispatch")
    );
    expect(dispatchCall).toBeTruthy();
    const sentBody = JSON.parse(String((dispatchCall![1] as any).body));
    expect(sentBody.supervisor_override).toBe(true);
    expect(sentBody.supervisor_override_token).toBe("signed.wms.dispatch.jwt");

    await act(async () => root.unmount());
  });
});
