/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-14
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Billing Window Mode Policy & Launcher Governance
 */

export type BillingWindowMode = "STANDALONE_POPUP" | "FOCUS_IN_TAB";

export const DEFAULT_BILLING_WINDOW_MODE: BillingWindowMode = "STANDALONE_POPUP";

const POLICY_CACHE_KEY = "smriti_billing_window_mode";
const USER_OVERRIDE_KEY = "smriti_billing_window_mode_user_override";

export const BILLING_WINDOW_TABS = new Set<string>([
  "billing-workspace",
  "billing",
  "pos",
  "credit-billing",
  "credit-sale",
  "credit-tax-invoice",
  "credit-note",
  "tax-invoice",
  "dist-invoice",
  "create-tax-invoice",
]);

export function normalizeBillingWindowMode(value: unknown): BillingWindowMode {
  const normalized = String(value ?? "").trim().toUpperCase();
  if (normalized === "FOCUS_IN_TAB") return "FOCUS_IN_TAB";
  return DEFAULT_BILLING_WINDOW_MODE;
}

export function isBillingWindowTab(tabId: string | null | undefined): boolean {
  if (!tabId) return false;
  return BILLING_WINDOW_TABS.has(tabId.trim().toLowerCase());
}

export function persistCachedBillingWindowMode(mode: unknown): BillingWindowMode {
  const normalized = normalizeBillingWindowMode(mode);
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(POLICY_CACHE_KEY, normalized);
    } catch {
      // Ignore storage quota errors
    }
  }
  return normalized;
}

export function getUserBillingWindowModeOverride(): BillingWindowMode | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(USER_OVERRIDE_KEY);
    if (!raw) return null;
    const upper = raw.trim().toUpperCase();
    if (upper === "STANDALONE_POPUP" || upper === "FOCUS_IN_TAB") {
      return upper;
    }
  } catch {
    return null;
  }
  return null;
}

export function setUserBillingWindowModeOverride(mode: BillingWindowMode | null): void {
  if (typeof window === "undefined") return;
  try {
    if (!mode) {
      localStorage.removeItem(USER_OVERRIDE_KEY);
    } else {
      localStorage.setItem(USER_OVERRIDE_KEY, normalizeBillingWindowMode(mode));
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function getResolvedBillingWindowMode(): BillingWindowMode {
  const userOverride = getUserBillingWindowModeOverride();
  if (userOverride) return userOverride;
  if (typeof window !== "undefined") {
    try {
      const cached = localStorage.getItem(POLICY_CACHE_KEY);
      if (cached) return normalizeBillingWindowMode(cached);
    } catch {
      // Fallback to default
    }
  }
  return DEFAULT_BILLING_WINDOW_MODE;
}

export function getBillingSingletonWindowName(companyId?: string | null): string {
  const safeCompany = (companyId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
  return `smriti_billing_singleton_${safeCompany}`;
}

export interface StandaloneExternalWindowOptions {
  fullScreen?: boolean;
  zeroChrome?: boolean;
  singletonKey?: string;
}

export function buildStandaloneTabUrl(
  tabId: string,
  options?: Pick<StandaloneExternalWindowOptions, "fullScreen" | "zeroChrome">
): string {
  const query = new URLSearchParams();
  query.set("standalone_tab", tabId);
  if (options?.zeroChrome) query.set("chrome", "none");
  if (options?.fullScreen) query.set("fullscreen", "1");
  return `${window.location.origin}${window.location.pathname}?${query.toString()}`;
}

export function openStandaloneExternalWindow(
  tabId: string,
  options?: StandaloneExternalWindowOptions
): boolean {
  if (typeof window === "undefined" || typeof window.open !== "function") {
    return false;
  }
  const fullScreen = options?.fullScreen === true;
  const url = buildStandaloneTabUrl(tabId, options);
  const windowName = options?.singletonKey || `smriti_popout_${tabId}_${Date.now()}`;
  const windowFeatures =
    "popup=yes,toolbar=no,location=no,status=no,menubar=no,scrollbars=yes,resizable=yes,width=1366,height=840,left=60,top=40";
  try {
    const popupWindow = window.open(url, windowName, windowFeatures);
    if (!popupWindow) return false;
    popupWindow.focus?.();
    if (fullScreen) {
      setTimeout(() => {
        try {
          popupWindow.document?.documentElement?.requestFullscreen?.().catch(() => {});
        } catch {
          // Ignore if browser blocks programmatic fullscreen.
        }
      }, 350);
    }
    return true;
  } catch {
    return false;
  }
}
