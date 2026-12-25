// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.0.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Dedicated Sales Personnel Catalogue Workspace Tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { SalesPersonnelCatalogueWs } from "../components/staff/SalesPersonnelCatalogueWs";
import { ENTERPRISE_MENU_ITEMS, flattenMenuSearchCatalog } from "../components/shell/EnterpriseMenuBar";
import { mapModuleId } from "../components/shell/TabRenderer";
import { isNavigationModuleAllowed } from "../components/shell/navigationAccess";
import * as apiFetchV1Module from "../lib/apiFetchV1";

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

describe("SalesPersonnelCatalogueWs & Option B Menu Routing", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    if (container && container.parentNode) {
      container.parentNode.removeChild(container);
    }
  });

  it("maps Catalogue -> Personnel Catalogue & Personnel Listing to dedicated personnel-catalogue route", () => {
    const entries = flattenMenuSearchCatalog(ENTERPRISE_MENU_ITEMS);
    expect(entries.some((e) => e.label === "Personnel Catalogue" && e.moduleId === "personnel-catalogue")).toBe(true);
    expect(entries.some((e) => e.label === "Personnel Listing" && e.moduleId === "personnel-catalogue")).toBe(true);
    expect(mapModuleId("personnel-catalogue")).toBe("personnel-catalogue");
    expect(isNavigationModuleAllowed("personnel-catalogue", ["staff-management"])).toBe(true);
    expect(isNavigationModuleAllowed("personnel-catalogue", ["billing-workspace"])).toBe(false);
  });

  it("renders full-width Sales Personnel Catalogue, creates/edits salesperson, and inspects POS Billing Roster", async () => {
    const apiSpy = vi.spyOn(apiFetchV1Module, "apiFetchV1").mockImplementation(
      async (url: string, init?: any) => {
        if (url === "/staff/personnel?active_only=false" && (!init || !init.method)) {
          return [
            {
              id: "cp-1",
              code: "S01",
              person_name: "Arjun Verma",
              user_id: null,
              mobile: "9876543210",
              roles: ["SALESPERSON"],
              allow_in_billing: true,
              status: "Active",
              is_active: true,
            },
          ];
        }
        if (url === "/staff?limit=200") {
          return {
            items: [
              { id: "u-cash", code: "C01", name: "Ravi Cashier", role: "CASHIER", counter: "Main Counter", status: "Active", allowInBilling: true, isSystemUser: true },
              { id: "cp-1", participantId: "cp-1", code: "S01", name: "Arjun Verma", role: "SALESPERSON", counter: "Sales Floor", status: "Active", allowInBilling: true, isSystemUser: false },
            ],
          };
        }
        if (url === "/staff/directory/u-cash/profile" && init?.method === "PATCH") {
          return { id: "u-cash", allowInBilling: init.body.allowInBilling };
        }
        if (url === "/staff/personnel" && init?.method === "POST") {
          return { id: "cp-2", ...init.body, status: "Active", is_active: true };
        }
        if (url === "/staff/personnel/cp-1" && init?.method === "PATCH") {
          return { id: "cp-1", code: "S01", person_name: "Arjun Verma", ...init.body };
        }
        return {};
      }
    );

    const onNotify = vi.fn();
    const root = createRoot(container);
    await act(async () => {
      root.render(<SalesPersonnelCatalogueWs onNotification={onNotify} />);
    });
    await flush();

    expect(container.textContent).toContain("Sales Personnel Catalogue");
    expect(container.textContent).toContain("Arjun Verma");
    expect(container.textContent).toContain("S01");

    // Open Add Salesperson modal via PageHeader primary button
    const addBtn = container.querySelector("#personnel-add-btn") as HTMLButtonElement;
    await act(async () => {
      addBtn.click();
    });

    const codeInput = container.querySelector('input[placeholder="e.g. S01"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[placeholder="e.g. Arjun Verma"]') as HTMLInputElement;
    const form = container.querySelector("form") as HTMLFormElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

    await act(async () => {
      setter?.call(codeInput, "s09");
      codeInput.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(nameInput, "Karan Malhotra");
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(apiSpy).toHaveBeenCalledWith(
      "/staff/personnel",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({
          code: "S09",
          person_name: "Karan Malhotra",
          allow_in_billing: true,
        }),
      })
    );

    // Switch to POS Billing Staff Roster tab
    const rosterTab = Array.from(container.querySelectorAll('[role="tab"]')).find((el) =>
      el.textContent?.includes("POS Billing Staff Roster")
    ) as HTMLButtonElement;
    await act(async () => {
      rosterTab.click();
    });
    await flush();

    expect(container.textContent).toContain("Ravi Cashier");
    expect(container.textContent).toContain("System Login");
    expect(container.textContent).toContain("Floor Salesperson");

    // Toggle System Login billing visibility directly inside POS Billing Staff Roster
    const rosterCheckboxes = Array.from(container.querySelectorAll('tbody input[type="checkbox"]')) as HTMLInputElement[];
    expect(rosterCheckboxes.length).toBeGreaterThanOrEqual(2);
    await act(async () => {
      rosterCheckboxes[0].click();
    });
    await flush();
    expect(apiSpy).toHaveBeenCalledWith(
      "/staff/directory/u-cash/profile",
      expect.objectContaining({
        method: "PATCH",
        body: { allowInBilling: false },
      })
    );

    await act(async () => {
      root.unmount();
    });
  });
});
