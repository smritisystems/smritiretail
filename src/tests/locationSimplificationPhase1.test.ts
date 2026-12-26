/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.5.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Phase 1 Location & Simple-WMS Tests
 */

import { describe, it, expect, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { smritiSystemParameterService } from "../services/smritiSystemParameterService.ts";
import {
  getLocationUiConfig,
  shouldAllowDispatchOverride,
} from "../utils/locationPreferences.ts";

describe("Phase 1 — SMRITI Retail OS Location & Simple-WMS UI Preferences", () => {
  beforeEach(() => {
    (smritiSystemParameterService as any).cache.clear();
    (smritiSystemParameterService as any).definitions.clear();
    (smritiSystemParameterService as any).canonicalAlias.clear();
    (smritiSystemParameterService as any).isLoaded = false;
    try {
      localStorage.removeItem("smriti_locations_management_enabled");
    } catch {
      // ignore
    }
  });

  it("defaults to simple single-location retail mode with Godown caption", () => {
    const cfg = getLocationUiConfig();
    expect(cfg).toEqual({
      locationApplicable: false,
      locationCaption: "Godown",
      enableServiceLocation: false,
      allowCurrStockEditInShifting: false,
      wmsAdvancedMode: false,
    });
  });

  it("reads SMRITI PascalCase and canonical SMRITI.* overrides cleanly", () => {
    const cache: Map<string, any> = (smritiSystemParameterService as any).cache;
    cache.set("LocationApplicable", true);
    cache.set("LocationCaption", "Floor / Counter");
    cache.set("EnableServiceLocation", true);
    cache.set("AllowCurrStockEditinShifting", true);
    cache.set("WmsAdvancedMode", false);

    const cfg = getLocationUiConfig();
    expect(cfg.locationApplicable).toBe(true);
    expect(cfg.locationCaption).toBe("Floor / Counter");
    expect(cfg.enableServiceLocation).toBe(true);
    expect(cfg.allowCurrStockEditInShifting).toBe(true);
    expect(cfg.wmsAdvancedMode).toBe(false);

    // Canonical override takes precedence if populated
    cache.set("SMRITI.STOCK.LOCATION.LOCATION_CAPTION", "Rack");
    cache.set("SMRITI.STOCK.WMS.ADVANCED_MODE", true);
    const canonicalCfg = getLocationUiConfig();
    expect(canonicalCfg.locationCaption).toBe("Rack");
    expect(canonicalCfg.wmsAdvancedMode).toBe(true);
  });

  it("hides interactive billing dispatch override when single-location mode is OFF", () => {
    expect(
      shouldAllowDispatchOverride(1, { locationApplicable: false, enableServiceLocation: false })
    ).toBe(false);
    expect(
      shouldAllowDispatchOverride(3, { locationApplicable: false, enableServiceLocation: false })
    ).toBe(false);
    expect(
      shouldAllowDispatchOverride(3, { locationApplicable: true, enableServiceLocation: false })
    ).toBe(true);
    expect(
      shouldAllowDispatchOverride(1, { locationApplicable: false, enableServiceLocation: true })
    ).toBe(true);
    expect(
      shouldAllowDispatchOverride(0, { locationApplicable: true, enableServiceLocation: true })
    ).toBe(false);
  });

  it("verifies SmritiBillingStudio and GrnReceiptTab remove hardcoded branch labels and auto-default warehouse", () => {
    const studioSrc = fs.readFileSync(
      path.resolve("src/components/billing/SmritiBillingStudio.tsx"),
      "utf8"
    );
    expect(studioSrc).not.toContain("<span>Main Branch (MAIN)</span>");
    expect(studioSrc).toContain("useLocationUiConfig");
    expect(studioSrc).toContain("studio-dispatch-warehouse-badge");
    expect(studioSrc).toContain("showOutletSelector");

    const grnSrc = fs.readFileSync(
      path.resolve("src/components/purchase/GrnReceiptTab.tsx"),
      "utf8"
    );
    expect(grnSrc).toContain("pickDefaultDispatchWarehouse");
    expect(grnSrc).toContain("Receiving {locationUi.locationCaption}");
  });
});
