// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.1.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Security Shell & UsersView Edit Modal Regression Suite
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { SecurityAccessShell } from "../components/security/SecurityAccessShell";
import { UsersView } from "../components/security/UsersView";
import * as apiFetchModule from "../lib/apiFetch";

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

describe("SecurityAccessShell & UsersView Edit Modal (Phase 1)", () => {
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

  it("renders SecurityAccessShell cleanly without nested dark sidebar using PageHeader and SubNavTabs", async () => {
    vi.spyOn(apiFetchModule, "apiFetchV1").mockResolvedValue({ total: 0, users: [] });
    const root = createRoot(container);
    await act(async () => {
      root.render(<SecurityAccessShell />);
    });
    await flush();

    expect(container.querySelector("aside")).toBeNull();
    expect(container.textContent).toContain("Security & Access Management");
    expect(container.textContent).toContain("Roles & Groups");
    expect(container.textContent).toContain("Locked Users");

    await act(async () => {
      root.unmount();
    });
  });

  it("opens Edit User modal from UsersView row selection and saves role/expiry/unlock", async () => {
    const fetchSpy = vi.spyOn(apiFetchModule, "apiFetchV1").mockImplementation(
      async (url: string, init?: any) => {
        if (url.startsWith("/users/?") && (!init || !init.method)) {
          return {
            total: 1,
            users: [
              {
                id: "u-edit-1",
                username: "cashier.ram",
                fullName: "Ram Sharma",
                role: "CASHIER",
                status: "Active",
                accountExpiresAt: "2026-12-31T23:59:59+00:00",
                lockedUntil: "2099-01-01T00:00:00+00:00",
              },
            ],
          };
        }
        if (url === "/users/u-edit-1" && init?.method === "PATCH") {
          return { id: "u-edit-1", ...init.body };
        }
        return {};
      }
    );

    const root = createRoot(container);
    await act(async () => {
      root.render(<UsersView />);
    });
    await flush();

    expect(container.textContent).toContain("Locked");
    expect(container.textContent).toContain("Until 31 Dec 2026");

    const rowCheckbox = container.querySelector('tbody input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      rowCheckbox.click();
    });

    const editBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.trim() === "Edit"
    ) as HTMLButtonElement;
    expect(editBtn.disabled).toBe(false);

    await act(async () => {
      editBtn.click();
    });

    const roleSelect = container.querySelector('select[aria-label="Edit Security Role"]') as HTMLSelectElement;
    const expiryInput = container.querySelector('input[aria-label="Edit User Expiry Date"]') as HTMLInputElement;
    const saveBtn = Array.from(container.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Save Changes")
    ) as HTMLButtonElement;

    const selectSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    const inputSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;

    await act(async () => {
      selectSetter?.call(roleSelect, "STORE_MANAGER");
      roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
      inputSetter?.call(expiryInput, "2027-06-30");
      expiryInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      saveBtn.click();
    });
    await flush();

    expect(fetchSpy).toHaveBeenCalledWith(
      "/users/u-edit-1",
      expect.objectContaining({
        method: "PATCH",
        body: expect.objectContaining({
          fullName: "Ram Sharma",
          role: "STORE_MANAGER",
          accountExpiresAt: "2027-06-30",
          unlockAccount: true,
        }),
      })
    );

    await act(async () => {
      root.unmount();
    });
  });
});
