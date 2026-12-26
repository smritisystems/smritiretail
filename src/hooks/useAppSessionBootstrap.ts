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

import { useCallback, useEffect } from "react";
import {
  apiFetchV1,
  clearAuthSession,
  clearTenantContext,
  normalizeBranchId,
  normalizeCompanyId,
  persistTenantContext,
  setAuthSessionPresent,
} from "../lib/apiFetchV1.ts";
import { persistCachedBillingWindowMode } from "../lib/billingWindowMode.ts";
import { clearCustomerSessionCache } from "../services/customerStore.ts";
import { smritiSystemParameterService } from "../services/smritiSystemParameterService.ts";
import type { FieldInfo, Formula, POSProfile, PSVParty, Shift } from "../types.js";

export interface AuthenticatedAppUser {
  id?: string;
  role: string;
  name: string;
  passwordResetRequired?: boolean;
  companyId?: string;
  branchId?: string;
}

export type SessionSyncPayload = {
  type: "LOGOUT" | "COMPANY_SWITCH";
  reason?: string;
  companyId?: string;
};

/** Normalize a backend PSV party DTO into the frontend PSVParty shape. */
export function normalizePsvParty(p: any): PSVParty {
  return {
    id: p.id,
    companyId: p.company_id || p.companyId,
    hostCustomerId: p.host_customer_id || p.hostCustomerId,
    deliveryLocationId: p.delivery_location_id || p.deliveryLocationId,
    storeCode: p.store_code || p.storeCode,
    storeNameSnapshot: p.store_name_snapshot || p.storeNameSnapshot,
    city: p.city ?? null,
    state: p.state ?? null,
    stockModel: p.stock_model || p.stockModel || "OUTRIGHT_SALE",
    name: p.name,
    location: p.location,
    stockCount: Number(p.stock_count ?? p.stockCount ?? 0),
    sellThrough: Number(p.sell_through ?? p.sellThrough ?? 0),
    weeksOfCover: Number(p.weeks_of_cover ?? p.weeksOfCover ?? 0),
    capitalLocked: Number(p.capital_locked ?? p.capitalLocked ?? 0),
    status: p.status || "Healthy",
    history: Array.isArray(p.history) ? p.history : [],
    skuTracking: (p.sku_tracking || p.skuTracking || []).map((s: any) => ({
      id: s.id,
      productId: s.product_id || s.productId || s.sku || "",
      sku: s.sku,
      productName: s.product_name || s.productName || s.sku,
      invoicedQty: Number(s.invoiced_qty ?? s.invoicedQty ?? 0),
      confirmedSoldQty: Number(s.confirmed_sold_qty ?? s.confirmedSoldQty ?? 0),
      returnedQty: Number(s.returned_qty ?? s.returnedQty ?? 0),
      currentBalance: s.current_balance == null ? undefined : Number(s.current_balance),
      billedQty: s.billed_qty == null ? undefined : Number(s.billed_qty),
      receivedQty: s.received_qty == null ? undefined : Number(s.received_qty),
      soldQty: s.sold_qty == null ? undefined : Number(s.sold_qty),
      returnedStockQty: s.returned_qty == null ? undefined : Number(s.returned_qty),
      transferredQty: s.transferred_qty == null ? undefined : Number(s.transferred_qty),
      styleCode: s.style_code ?? s.styleCode ?? s.product?.style_code ?? null,
      color: s.color ?? s.product?.color ?? null,
      size: s.size ?? s.product?.size ?? null,
      category: s.category ?? s.product?.category ?? null,
    })),
  };
}

/** Broadcast session logout or tenant switch across open tabs/standalone windows. */
export function broadcastSessionSync(payload: SessionSyncPayload): void {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel("smriti_session_sync");
    ch.postMessage(payload);
    ch.close();
  } catch {
    // Ignore BroadcastChannel errors
  }
}

/** Verify active auth cookie via /auth/me and synchronize tenant profile into storage. */
export async function checkAndSyncAuthSession(callbacks: {
  setCurrentUser: (user: AuthenticatedAppUser | null) => void;
  setCompanyContextResolved: (resolved: boolean) => void;
  setCheckingAuth: (checking: boolean) => void;
}): Promise<void> {
  const { setCurrentUser, setCompanyContextResolved, setCheckingAuth } = callbacks;
  try {
    const data = await apiFetchV1("/auth/me");
    if (data) {
      setAuthSessionPresent(true);
      const hasAuthoritativeTenantContext = Boolean(data.company_id && data.branch_id);
      const normalizedCompanyId = data.company_id ? normalizeCompanyId(data.company_id) : undefined;
      const normalizedBranchId = data.branch_id ? normalizeBranchId(data.branch_id) : undefined;

      if (hasAuthoritativeTenantContext) {
        persistTenantContext({
          companyId: data.company_id,
          companyCode: data.company_code ?? null,
          branchId: data.branch_id,
          branchCode: data.branch_code ?? null,
          companyName: data.company_name ?? null,
          branchName: data.branch_name ?? null,
        });

        try {
          const comp = await apiFetchV1<any>("/company/profile");
          if (comp) {
            const fullAddress = [
              comp.address_line1,
              comp.address_line2,
              comp.city,
              comp.state,
              comp.pincode,
            ].filter(Boolean).join(", ");

            persistTenantContext({
              companyId: comp.id || data.company_id,
              companyCode: comp.company_code || data.company_code || null,
              companyName: comp.trade_name || comp.legal_name || comp.name || null,
              companyGstin: comp.gst_number || null,
              companyAddress: fullAddress || null,
              companyPhone: comp.phone || null,
              companyEmail: comp.accounts_email || comp.email || comp.dispatch_email || null,
              companyLogoUrl: comp.logo_url || comp.print_logo_url || null,
            });
          }
        } catch {
          // Non-blocking background sync fallback
        }
      } else {
        clearTenantContext();
      }

      setCurrentUser({
        id: data.id,
        role: data.role ?? "",
        name: data.display_name || data.full_name || data.username || "",
        companyId: normalizedCompanyId,
        branchId: normalizedBranchId,
        passwordResetRequired: data.password_reset_required ?? false,
      });
      setCompanyContextResolved(hasAuthoritativeTenantContext);
    } else {
      setCurrentUser(null);
      setCompanyContextResolved(false);
    }
  } catch {
    clearAuthSession("auth_check_failed");
    setCurrentUser(null);
    setCompanyContextResolved(false);
  } finally {
    setCheckingAuth(false);
  }
}

/** Load POS profiles, shifts, billing window mode, optional catalog, and PSV parties. */
export async function bootstrapSystemState(params: {
  shouldFetchProducts: boolean;
  fetchProducts: () => Promise<void>;
  setProfiles: (profiles: POSProfile[]) => void;
  setShifts: (shifts: Shift[]) => void;
  setFields: (fields: FieldInfo[]) => void;
  setFormulas: (formulas: Formula[]) => void;
  setPsvParties: (parties: PSVParty[]) => void;
}): Promise<void> {
  const {
    shouldFetchProducts,
    fetchProducts,
    setProfiles,
    setShifts,
    setFields,
    setFormulas,
    setPsvParties,
  } = params;
  try {
    const [profData, shiftsData, billingProfileData] = await Promise.all([
      apiFetchV1("/pos/profiles/"),
      apiFetchV1("/pos/shifts/").catch(() => []),
      apiFetchV1<any>("/billing/profile").catch(() => null),
      smritiSystemParameterService.load().catch(() => undefined),
    ]);

    if (billingProfileData?.effective_configuration?.billing_window_mode) {
      persistCachedBillingWindowMode(billingProfileData.effective_configuration.billing_window_mode);
    }

    if (Array.isArray(profData)) setProfiles(profData);
    if (Array.isArray(shiftsData)) setShifts(shiftsData);

    setFields([]);
    setFormulas([]);
    setPsvParties([]);

    if (shouldFetchProducts) {
      await fetchProducts();
    }

    try {
      const psvData = await apiFetchV1("/psv/parties");
      if (Array.isArray(psvData)) {
        setPsvParties(psvData.map(normalizePsvParty));
      }
    } catch (err) {
      console.error("Failed to load PSV parties from FastAPI:", err);
    }
  } catch (error) {
    console.error("Critical error syncing system data:", error);
  }
}

/** Manage cross-tab auth logout/company-switch listeners and session clearing handlers. */
export function useSessionSync(options: {
  standaloneWindowActive: boolean;
  setCurrentUser: (user: AuthenticatedAppUser | null) => void;
  setCompanyContextResolved: (resolved: boolean) => void;
  setSessionTimeoutNotice: (notice: string | null) => void;
}) {
  const {
    standaloneWindowActive,
    setCurrentUser,
    setCompanyContextResolved,
    setSessionTimeoutNotice,
  } = options;

  const emitSessionSync = useCallback((payload: SessionSyncPayload) => {
    broadcastSessionSync(payload);
  }, []);

  const handleLogout = useCallback((reason = "manual_logout") => {
    void apiFetchV1("/auth/logout", { method: "POST" }).catch(() => undefined);
    clearAuthSession(reason);
    emitSessionSync({ type: "LOGOUT", reason });
    setCurrentUser(null);
    setCompanyContextResolved(false);
  }, [emitSessionSync, setCurrentUser, setCompanyContextResolved]);

  const handleAutoLogout = useCallback((notice = "Your session expired due to 15 minutes of inactivity. Please log in again.") => {
    void apiFetchV1("/auth/logout", { method: "POST" }).catch(() => undefined);
    clearAuthSession("inactivity_timeout");
    emitSessionSync({ type: "LOGOUT", reason: "inactivity_timeout" });
    setCurrentUser(null);
    setCompanyContextResolved(false);
    setSessionTimeoutNotice(notice);
  }, [emitSessionSync, setCurrentUser, setCompanyContextResolved, setSessionTimeoutNotice]);

  useEffect(() => {
    const handleSessionCleared = (e: Event) => {
      clearCustomerSessionCache();
      const customEvent = e as CustomEvent<{ reason?: string }>;
      const reason = customEvent.detail?.reason;
      if (reason === "inactivity_timeout") {
        setSessionTimeoutNotice("Your session expired due to 15 minutes of inactivity. Please log in again.");
      } else if (reason === "token_expired") {
        setSessionTimeoutNotice("Your session has expired. Please log in again.");
      }
      setCurrentUser(null);
      setCompanyContextResolved(false);
    };

    const handleStorageSync = (e: StorageEvent) => {
      if (e.key === "smriti_company_id" && e.newValue && standaloneWindowActive) {
        window.location.reload();
      }
      if (e.key === "smriti_auth_session" && !e.newValue) {
        setCurrentUser(null);
        setCompanyContextResolved(false);
      }
    };

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel("smriti_session_sync");
        channel.onmessage = (event) => {
          const msg = event.data as { type?: string; reason?: string };
          if (msg?.type === "LOGOUT") {
            clearCustomerSessionCache();
            setCurrentUser(null);
            setCompanyContextResolved(false);
          } else if (msg?.type === "COMPANY_SWITCH" && standaloneWindowActive) {
            window.location.reload();
          }
        };
      } catch {
        channel = null;
      }
    }

    window.addEventListener("smriti_auth_session_cleared", handleSessionCleared);
    window.addEventListener("storage", handleStorageSync);
    return () => {
      window.removeEventListener("smriti_auth_session_cleared", handleSessionCleared);
      window.removeEventListener("storage", handleStorageSync);
      if (channel) channel.close();
    };
  }, [standaloneWindowActive, setCurrentUser, setCompanyContextResolved, setSessionTimeoutNotice]);

  return {
    broadcastSessionSync: emitSessionSync,
    handleLogout,
    handleAutoLogout,
  };
}
