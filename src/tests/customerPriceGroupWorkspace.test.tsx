// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.0.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Customer Price Group Master Workspace & Routing Verification Suite
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";

const mockPriceGroupsPayload = [
  {
    code: "CPP",
    description: "Platinum Privilege",
    payment_terms: "PT",
    credit_days: 60,
    dest_tax_type: "Local",
    credit_limit: 500000,
    is_factor_by_class: true,
    allow_credit_invoice: true,
    allow_cash_invoice: true,
    tax_exclusive_invoice: false,
    allow_misc_issue: false,
    status: "Active",
    linked_customer_count: 4,
    linked_factor_count: 2
  },
  {
    code: "CORP",
    description: "Standard Corporate",
    payment_terms: "Net 45",
    credit_days: 45,
    dest_tax_type: "Interstate",
    credit_limit: 1000000,
    is_factor_by_class: true,
    allow_credit_invoice: true,
    allow_cash_invoice: true,
    tax_exclusive_invoice: true,
    allow_misc_issue: true,
    status: "Active",
    linked_customer_count: 2,
    linked_factor_count: 1
  }
];

const apiFetchMock = vi.fn(async (url: string, init?: RequestInit) => {
  if (url === "/crm/customer-price-groups" && (!init?.method || init.method === "GET")) {
    return mockPriceGroupsPayload;
  }
  if (url === "/crm/customer-price-groups" && init?.method === "POST") {
    return JSON.parse(String(init.body || "{}"));
  }
  if (url.startsWith("/crm/customer-price-groups/") && init?.method === "DELETE") {
    return { status: "deleted" };
  }
  return [];
});

vi.mock("../lib/apiFetchV1", () => ({
  apiFetchV1: (...args: any[]) => (apiFetchMock as any)(...args),
  hasAuthSession: vi.fn(() => true),
  getTenantCompanyContext: vi.fn(() => ({ tenantId: "t1", companyCode: "A01" }))
}));

import { ENTERPRISE_MENU_ITEMS } from "../components/shell/EnterpriseMenuBar.tsx";
import { filterNavigationTree } from "../components/shell/navigationAccess.ts";
import { mapModuleId } from "../components/shell/TabRenderer.tsx";
import { SmritiCustomerPriceGroupWorkspace } from "../components/customer/CustPriceGroupDlg.tsx";
import { EnterpriseCustomerMasterView } from "../components/customer/corporateWorkspace/EnterpriseCustomerMasterView.tsx";
import { createEmptyCustomer } from "../components/customer/custMasterHelpers.ts";

describe("Customer Price Group Master & Routing", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    localStorage.clear();
    apiFetchMock.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    localStorage.clear();
  });

  it("1. maps Catalogue -> Customer -> Customer Price Group menu item and TabRenderer route to customer-price-group", () => {
    const catMenu = ENTERPRISE_MENU_ITEMS.find(m => m.id === "catalogue-menu");
    const custSub = catMenu?.children?.find(c => c.id === "cat-customer-group");
    const cpgItem = custSub?.children?.find(c => c.id === "cat-cust-price-group");

    expect(cpgItem).toBeDefined();
    expect(cpgItem?.label).toBe("Customer Price Group");
    expect(cpgItem?.moduleId).toBe("customer-price-group");
    expect(mapModuleId("customer-price-group")).toBe("customer-price-group");
    expect(mapModuleId("cust-price-group")).toBe("customer-price-group");

    // Verify deny-by-default resolvedNavigationIds retains Customer Price Group in Top Bar & Search
    const filteredTree = filterNavigationTree(ENTERPRISE_MENU_ITEMS, ["customer-master", "price-revision"]);
    const filteredCat = filteredTree.find(m => m.id === "catalogue-menu");
    const filteredCust = filteredCat?.children?.find(c => c.id === "cat-customer-group");
    expect(filteredCust?.children?.some(c => c.id === "cat-cust-price-group")).toBe(true);
    const filteredPricing = filteredCat?.children?.find(c => c.id === "cat-pricing-group");
    expect(filteredPricing?.children?.some(c => c.id === "cat-pricing-cust-group")).toBe(true);
  });

  it("2. renders Customer Price Group Studio with zero legacy brand text, supports F2 Browse, and persists via POST API on F10", async () => {
    const onNavigateModule = vi.fn();
    const onNotification = vi.fn();

    await act(async () => {
      root.render(
        <SmritiCustomerPriceGroupWorkspace
          onNavigateModule={onNavigateModule}
          onNotification={onNotification}
        />
      );
    });

    expect(container.textContent).toContain("Customer Price Groups");
    expect(container.textContent).toContain("PostgreSQL Live");
    expect(container.textContent).toContain("Platinum Privilege");
    expect(container.textContent).not.toMatch(/shoper/i);

    // Open F2 Browse lookup via F2 Browse button and select CORP
    const f2Btn = container.querySelector('[data-testid="cpg-f2-browse-btn"]') as HTMLButtonElement | null;
    expect(f2Btn).not.toBeNull();
    await act(async () => {
      f2Btn!.click();
    });
    expect(container.textContent).toContain("Lookup Customer Price Group [F2]");

    const corpPick = Array.from(container.querySelectorAll('[role="dialog"] button')).find(b =>
      b.textContent?.includes("Standard Corporate")
    ) as HTMLButtonElement | undefined;
    expect(corpPick).toBeDefined();
    await act(async () => {
      corpPick!.click();
    });

    // CORP loaded with Configure Sales Factors link -> navigate to sales-factors
    const factorLinkBtn = Array.from(container.querySelectorAll("button")).find(b =>
      b.textContent?.includes("Configure Sales Factors")
    ) as HTMLButtonElement | undefined;
    expect(factorLinkBtn).toBeDefined();
    await act(async () => {
      factorLinkBtn!.click();
    });
    expect(onNavigateModule).toHaveBeenCalledWith("sales-factors");

    // Add a new Price Group and save via F10
    const newBtn = Array.from(container.querySelectorAll("button")).find(b =>
      b.textContent?.includes("New Price Group (Alt+A)")
    ) as HTMLButtonElement | undefined;
    expect(newBtn).toBeDefined();
    await act(async () => {
      newBtn!.click();
    });

    const codeInput = container.querySelector("#cpg-code") as HTMLInputElement;
    const descInput = container.querySelector("#cpg-desc") as HTMLInputElement;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      setter?.call(codeInput, "DIST2");
      codeInput.dispatchEvent(new Event("input", { bubbles: true }));
      setter?.call(descInput, "Regional Distributor Tier");
      descInput.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "F10", bubbles: true, cancelable: true }));
    });

    const postCall = apiFetchMock.mock.calls.find(
      c => c[0] === "/crm/customer-price-groups" && c[1]?.method === "POST"
    );
    expect(postCall).toBeDefined();
    const sentBody = JSON.parse(String(postCall![1]?.body));
    expect(sentBody.code).toBe("DIST2");
    expect(sentBody.description).toBe("Regional Distributor Tier");
  });

  it("3. EnterpriseCustomerMasterView binds live Customer Price Groups and auto-applies policy fields on selection", async () => {
    const cust = createEmptyCustomer(1);
    const changes: Array<[string, any]> = [];

    await act(async () => {
      root.render(
        <EnterpriseCustomerMasterView
          customer={cust}
          lifecycleMode="edit"
          onChange={(field, val) => changes.push([String(field), val])}
          onSave={vi.fn()}
        />
      );
    });

    const selects = Array.from(container.querySelectorAll("#sec-commercial-terms select"));
    const pgSelect = selects[0] as HTMLSelectElement | undefined;
    expect(pgSelect).toBeDefined();
    expect(pgSelect!.textContent).toContain("CPP - Platinum Privilege");
    expect(pgSelect!.textContent).toContain("CORP - Standard Corporate");
    expect(pgSelect!.textContent).not.toContain("Wholesale Tier 1");

    await act(async () => {
      pgSelect!.value = "CORP";
      pgSelect!.dispatchEvent(new Event("change", { bubbles: true }));
    });

    expect(changes).toContainEqual(["priceGroup", "CORP#Standard Corporate"]);
    expect(changes).toContainEqual(["paymentTerm", "Net 45"]);
    expect(changes).toContainEqual(["creditDays", 45]);
    expect(changes).toContainEqual(["creditLimit", 1000000]);
    expect(changes).toContainEqual(["destinationTaxType", "Interstate"]);
    expect(changes).toContainEqual(["allowMiscIssue", true]);
    expect(changes).toContainEqual(["isTaxInclusive", false]);
  });
});
