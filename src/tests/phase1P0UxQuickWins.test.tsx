// @vitest-environment jsdom
/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { toBusinessErrorMessage } from "../lib/businessError";
import { ClassicUxWorkspace } from "../components/dashboard/ClassicUxWorkspace";
import { GlobalHeader } from "../components/shell/GlobalHeader";
import { FioriLaunchpad } from "../components/launchpad/FioriLaunchpad";
import { FlexContextGrid, FlexibleGridFooter } from "../components/common/FlexContextGrid";
import { WorkspaceProvider } from "../contexts/WorkspaceContext";
import { LayoutEngineProvider } from "../layout_engine/layout_store";
import { ShortcutProvider } from "../contexts/ShortcutContext";
import { DrillDownProvider } from "../components/drilldown/drilldown_store";
import { NotificationProvider } from "../notifications/notification_store";
import { ActiveFieldProvider } from "../context/ActiveFieldContext";
import { ThemeProvider } from "../contexts/ThemeContext";

describe("Phase 1 P0 UI & UX Quick Wins Suite", () => {
  it("1. scrubs technical JSON, tracebacks, and file paths in toBusinessErrorMessage", () => {
    expect(toBusinessErrorMessage(new Error('{"detail":"SQL syntax error"}'))).toBe(
      "We could not complete your request right now. Please try again."
    );
    expect(toBusinessErrorMessage(new Error("Traceback (most recent call last): TypeError"))).toBe(
      "We could not complete your request right now. Please try again."
    );
    expect(toBusinessErrorMessage(new Error("/var/app/uploads/invoice.pdf permission denied"))).toBe(
      "We could not complete your request right now. Please try again."
    );
    expect(
      toBusinessErrorMessage({
        body: { error: { explanation: "Supplier invoice number is already recorded." } },
      })
    ).toBe("Supplier invoice number is already recorded.");
    expect(toBusinessErrorMessage("Please enter a valid 6-digit pincode.")).toBe(
      "Please enter a valid 6-digit pincode."
    );
  });

  it("2. exposes Home Summary and Progressive Disclosure Top Menu + Command Search in GlobalHeader", () => {
    const html = renderToStaticMarkup(
      <ThemeProvider>
        <NotificationProvider>
          <DrillDownProvider>
            <ActiveFieldProvider>
              <LayoutEngineProvider>
                <WorkspaceProvider>
                  <ShortcutProvider>
                    <GlobalHeader
                      activeModuleId="dashboard"
                      onNavigateHome={() => {}}
                      onSelectModule={() => {}}
                    />
                  </ShortcutProvider>
                </WorkspaceProvider>
              </LayoutEngineProvider>
            </ActiveFieldProvider>
          </DrillDownProvider>
        </NotificationProvider>
      </ThemeProvider>
    );
    expect(html).toContain("Go to Home Summary");
    expect(html).toContain('aria-label="Enterprise Main Menu"');
    expect(html).toContain("Search Menu Item...");
  });

  it("3. removes developer telemetry text from ClassicUxWorkspace and keeps expected ERP menu", () => {
    const html = renderToStaticMarkup(
      <ClassicUxWorkspace
        currentUser={{ role: "System Admin", name: "Jawahar" }}
        onNavigateTab={() => {}}
      />
    );
    expect(html).not.toContain("PORT: 8000");
    expect(html).not.toContain("FASTAPI POSTGRES");
    expect(html).toContain("SMRITI WORKSPACE");
    expect(html).toContain("Classic ERP Operational Overview");
  });

  it("4. applies distinct color accents to Finance & Ledgers and Documents & Print launchpad groups", () => {
    const html = renderToStaticMarkup(
      <LayoutEngineProvider>
        <WorkspaceProvider>
          <FioriLaunchpad
            onSelectModule={() => {}}
            currentUser={{ role: "SYSADMIN", name: "Admin" }}
          />
        </WorkspaceProvider>
      </LayoutEngineProvider>
    );
    expect(html).toContain("border-l-amber-500");
    expect(html).toContain("border-l-cyan-500");
  });

  it("5. renders FlexContextGrid and FlexibleGridFooter with dark-mode surfaces", () => {
    const html = renderToStaticMarkup(
      <div>
        <FlexContextGrid
          columns={[{ id: "code", label: "Code", accessor: (row: any) => row.code }]}
          results={[]}
          isLoading={false}
          selectedIndex={0}
          onSelectIndex={() => {}}
          onSelectRow={() => {}}
        />
        <FlexibleGridFooter
          totalResults={0}
          isLoading={false}
          selectedIndex={0}
          onConfirm={() => {}}
          onCancel={() => {}}
        />
      </div>
    );
    expect(html).toContain("dark:bg-slate-900");
    expect(html).toContain("dark:bg-slate-800");
    expect(html).toContain("dark:text-slate-100");
  });
});
