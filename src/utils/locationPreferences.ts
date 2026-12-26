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
 * Classification: Internal — SMRITI Retail OS Location & Simple-WMS UI Preferences
 */

import { useEffect, useState } from "react";
import { smritiSystemParameterService } from "../services/smritiSystemParameterService.ts";

export interface LocationUiConfig {
  locationApplicable: boolean;
  locationCaption: string;
  enableServiceLocation: boolean;
  allowCurrStockEditInShifting: boolean;
  wmsAdvancedMode: boolean;
}

function readBoolParam(legacyKey: string, canonicalKey: string, fallback: boolean): boolean {
  const canonicalVal = smritiSystemParameterService.getValue<any>(canonicalKey, undefined);
  if (canonicalVal !== undefined) {
    return smritiSystemParameterService.getBoolean(canonicalKey, fallback);
  }
  return smritiSystemParameterService.getBoolean(legacyKey, fallback);
}

function readTextParam(legacyKey: string, canonicalKey: string, fallback: string): string {
  const canonicalVal = smritiSystemParameterService.getString(canonicalKey, "").trim();
  if (canonicalVal) return canonicalVal;
  const legacyVal = smritiSystemParameterService.getString(legacyKey, "").trim();
  return legacyVal || fallback;
}

/**
 * Synchronously resolve SMRITI Retail OS Location & Simple-WMS UI preferences from System Parameters
 * (with backwards-compatible localStorage fallback for `smriti_locations_management_enabled`).
 */
export function getLocationUiConfig(): LocationUiConfig {
  let legacyLocEnabled = false;
  try {
    if (typeof localStorage !== "undefined") {
      legacyLocEnabled = localStorage.getItem("smriti_locations_management_enabled") === "true";
    }
  } catch {
    legacyLocEnabled = false;
  }

  return {
    locationApplicable:
      readBoolParam("LocationApplicable", "SMRITI.STOCK.LOCATION.LOCATION_APPLICABLE", false) ||
      legacyLocEnabled,
    locationCaption: readTextParam(
      "LocationCaption",
      "SMRITI.STOCK.LOCATION.LOCATION_CAPTION",
      "Godown"
    ),
    enableServiceLocation: readBoolParam(
      "EnableServiceLocation",
      "SMRITI.DELIVERY.ENABLE_SERVICE_LOCATION",
      false
    ),
    allowCurrStockEditInShifting: readBoolParam(
      "AllowCurrStockEditinShifting",
      "SMRITI.STOCK.SHIFTING.ALLOW_CURR_STOCK_EDIT",
      false
    ),
    wmsAdvancedMode: readBoolParam(
      "WmsAdvancedMode",
      "SMRITI.STOCK.WMS.ADVANCED_MODE",
      false
    ),
  };
}

/**
 * Determine whether the Billing Counter should display an interactive godown/warehouse selector
 * rather than silently using the active branch's default godown badge.
 */
export function shouldAllowDispatchOverride(
  warehousesCount: number,
  config: Pick<LocationUiConfig, "locationApplicable" | "enableServiceLocation">
): boolean {
  if (warehousesCount <= 0) return false;
  if (config.enableServiceLocation) return warehousesCount > 1 || config.enableServiceLocation;
  if (config.locationApplicable && warehousesCount > 1) return true;
  return false;
}

/**
 * Reactive hook returning SMRITI Retail OS Location & Simple-WMS UI preferences.
 */
export function useLocationUiConfig(): LocationUiConfig {
  const [config, setConfig] = useState<LocationUiConfig>(() => getLocationUiConfig());

  useEffect(() => {
    const refresh = () => setConfig(getLocationUiConfig());
    window.addEventListener("smriti:sysparams-updated", refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener("smriti:sysparams-updated", refresh);
      window.removeEventListener("storage", refresh);
    };
  }, []);

  return config;
}
