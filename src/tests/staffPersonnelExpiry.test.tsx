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
 * Classification: Internal — Staff Floor Salespeople & Account Expiry Tests
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { FloorSalespeopleModal } from "../components/staff/FloorSalespeopleModal";
import { UsersView } from "../components/security/UsersView";
import * as apiFetchV1Module from "../lib/apiFetchV1";
import * as apiFetchModule from "../lib/apiFetch";

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

describe("FloorSalespeopleModal & UsersView Account Expiry", () => {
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

  it("loads floor salespeople, creates a login-less salesperson, and toggles allow_in_billing", async () => {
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
        if (url === "/staff/personnel" && init?.method === "POST") {
          return {
            id: "cp-2",
            code: init.body.code,
            person_name: init.body.person_name,
            user_id: null,
            mobile: init.body.mobile || null,
            roles: ["SALESPERSON"],
            allow_in_billing: true,
            status: "Active",
            is_active: true,
          };
        }
        if (url === "/staff/personnel/cp-1" && init?.method === "PATCH") {
          return {
            id: "cp-1",
            code: "S01",
            person_name: "Arjun Verma",
            allow_in_billing: init.body.allow_in_billing ?? true,
            is_active: init.body.is_active ?? true,
            status: "Active",
            roles: ["SALESPERSON"],
          };
        }
        return [];
      }
    );

    const onNotify = vi.fn();
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <FloorSalespeopleModal isOpen={true} onClose={() => {}} onNotification={onNotify} />
      );
    });
    await flush();

    expect(container.textContent).toContain("Arjun Verma");
    expect(container.textContent).toContain("S01");

    const codeInput = container.querySelector('input[placeholder="e.g. S01"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[placeholder="e.g. Arjun Verma"]') as HTMLInputElement;
    const addBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Add Staff")
    ) as HTMLButtonElement;

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(codeInput, "s02");
      codeInput.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(nameInput, "Meera Nair");
      nameInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      addBtn.click();
    });
    await flush();

    expect(apiSpy).toHaveBeenCalledWith(
      "/staff/personnel",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({
          code: "S02",
          person_name: "Meera Nair",
          allow_in_billing: true,
        }),
      })
    );
    expect(onNotify).toHaveBeenCalledWith(
      "Salesperson Added",
      expect.stringContaining("Meera Nair"),
      "success"
    );

    const billingToggle = Array.from(container.querySelectorAll('tbody input[type="checkbox"]'))[0] as HTMLInputElement;
    await act(async () => {
      billingToggle.click();
    });
    await flush();

    expect(apiSpy).toHaveBeenCalledWith(
      "/staff/personnel/cp-1",
      expect.objectContaining({
        method: "PATCH",
        body: { allow_in_billing: false },
      })
    );

    await act(async () => {
      root.unmount();
    });
  });

  it("displays user expiry badge and sends accountExpiresAt when creating a user", async () => {
    const fetchSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockImplementation(
      async (url: string, init?: any) => {
        if (url.startsWith("/users/?") && (!init || !init.method)) {
          return {
            total: 2,
            users: [
              {
                id: "u1",
                username: "temp.staff",
                fullName: "Temp Cashier",
                role: "CASHIER",
                status: "Active",
                accountExpiresAt: "2020-01-01T23:59:59+00:00",
              },
              {
                id: "u2",
                username: "perm.mgr",
                fullName: "Store Manager",
                role: "MANAGER",
                status: "Active",
                accountExpiresAt: "2099-12-31T23:59:59+00:00",
              },
            ],
          };
        }
        if (url === "/users/" && init?.method === "POST") {
          return { id: "u3", ...init.body };
        }
        return {};
      }
    );

    const root = createRoot(container);
    await act(async () => {
      root.render(<UsersView />);
    });
    await flush();

    expect(container.textContent).toContain("Expired");
    expect(container.textContent).toContain("Until 31 Dec 2099");

    const newUserBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("New User")
    ) as HTMLButtonElement;
    await act(async () => {
      newUserBtn.click();
    });

    const fullName = container.querySelector('input[placeholder="e.g. Ramesh Kumar"]') as HTMLInputElement;
    const username = container.querySelector('input[placeholder="e.g. ramesh.pos"]') as HTMLInputElement;
    const pwd = container.querySelector('input[placeholder="Temporary password"]') as HTMLInputElement;
    const expInput = container.querySelector('input[aria-label="Account Expiry Date"]') as HTMLInputElement;
    const form = container.querySelector("form") as HTMLFormElement;

    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    await act(async () => {
      setter?.call(fullName, "Festive Staff");
      fullName.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(username, "festive.pos");
      username.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(pwd, "Festive@2026");
      pwd.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(expInput, "2027-01-15");
      expInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();

    expect(fetchSpy).toHaveBeenCalledWith(
      "/users/",
      expect.objectContaining({
        method: "POST",
        body: expect.objectContaining({
          username: "festive.pos",
          accountExpiresAt: "2027-01-15",
        }),
      })
    );

    await act(async () => {
      root.unmount();
    });
  });
});
