// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-20
 * Modified     : 2026-12-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import fs from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { apiFetchV1, setAuthSessionPresent } from "../lib/apiFetchV1.ts";
import { bootstrapSystemState, normalizePsvParty } from "../hooks/useAppSessionBootstrap.ts";

function collectSourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["tests", "__tests__", "node_modules"].includes(entry.name)) continue;
      collectSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

describe("MOD-15 Transport Invariants & App Bootstrap Helpers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("enforces zero bare fetch('/api/...') calls outside apiFetchV1/apiFetch wrappers", () => {
    const srcRoot = path.resolve(process.cwd(), "src");
    const files = collectSourceFiles(srcRoot);
    const violations: string[] = [];

    for (const file of files) {
      const rel = path.relative(srcRoot, file).replace(/\\/g, "/");
      if (rel === "lib/apiFetchV1.ts" || rel === "lib/apiFetch.ts") continue;
      const content = fs.readFileSync(file, "utf-8");
      if (/\bfetch\s*\(\s*["'`]\/api\//.test(content)) {
        violations.push(rel);
      }
    }

    expect(violations).toEqual([]);
  });

  it("skips silent refresh on 401 from /auth/login even when an auth session flag exists", async () => {
    setAuthSessionPresent(true);
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ detail: "Invalid credentials" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      apiFetchV1("/auth/login", {
        method: "POST",
        body: { username: "admin", password: "wrong" },
        skipAuthRefresh: true,
      }),
    ).rejects.toThrow("Invalid credentials");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("/api/v1/auth/login");
  });

  it("bootstrapSystemState loads profiles, shifts, billing mode, catalog, and PSV parties", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/pos/profiles/")) {
        return new Response(JSON.stringify([{ id: "prof-1", code: "REG-01" }]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/pos/shifts/")) {
        return new Response(JSON.stringify([{ id: "shift-1", status: "OPEN" }]), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes("/billing/profile")) {
        return new Response(
          JSON.stringify({ effective_configuration: { billing_window_mode: "STANDALONE_POPUP" } }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.includes("/psv/parties")) {
        return new Response(
          JSON.stringify([{ id: "psv-1", company_id: "COMP-001", name: "Party A", sku_tracking: [] }]),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    });
    vi.stubGlobal("fetch", fetchMock);

    const fetchProducts = vi.fn().mockResolvedValue(undefined);
    const setProfiles = vi.fn();
    const setShifts = vi.fn();
    const setFields = vi.fn();
    const setFormulas = vi.fn();
    const setPsvParties = vi.fn();

    await bootstrapSystemState({
      shouldFetchProducts: true,
      fetchProducts,
      setProfiles,
      setShifts,
      setFields,
      setFormulas,
      setPsvParties,
    });

    expect(setProfiles).toHaveBeenCalledWith([{ id: "prof-1", code: "REG-01" }]);
    expect(setShifts).toHaveBeenCalledWith([{ id: "shift-1", status: "OPEN" }]);
    expect(fetchProducts).toHaveBeenCalledTimes(1);
    expect(setPsvParties).toHaveBeenCalledWith([
      normalizePsvParty({ id: "psv-1", company_id: "COMP-001", name: "Party A", sku_tracking: [] }),
    ]);
  });
});
