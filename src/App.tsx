/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.1
 * Created      : 2026-07-10
 * Modified     : 2026-10-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Authoritative Root Application Canvas (Mode-Adaptive Shell)
 */
import React, { useState, useEffect, useRef, useCallback, Suspense, lazy } from "react";
import { apiFetch, apiFetchV1 } from "./lib/apiFetch.ts";
import { motion, AnimatePresence, MotionConfig } from "motion/react";
import {
  Product,
  POSProfile,
  Shift,
  FieldInfo,
  Formula,
  PSVParty,
} from "./types.js";

// Import Layout Engine
import {
  LayoutEngineProvider,
  useLayoutEngine,
} from "./layout_engine/layout_store.tsx";
import { LayoutManager } from "./layout_engine/layout_manager.tsx";

// Core UI Shell & Navigation Components
import { ExplainModal } from "./components/ExplainModal.tsx";
import { DrillDownProvider } from "./components/drilldown/drilldown_store.tsx";
import { DrillDownBreadcrumbs } from "./components/drilldown/DrillDownCrumbs.tsx";
import { DrillDownSidePanel } from "./components/drilldown/DrillDownSidePanel.tsx";
import { GlobalSearch } from "./components/drilldown/GlobalSearch.tsx";
import { QuickActionsMenu } from "./components/QuickActionsMenu.tsx";
import { NotificationProvider, useNotifications } from "./notifications/notification_store.tsx";
import { ActiveFieldProvider } from "./context/ActiveFieldContext.tsx";
import { F2DispatcherProvider } from "./context/F2DispatcherContext.tsx";
import { UniversalBrowseEngine } from "./components/drilldown/UniversalBrowseEngine.tsx";
import { ContextualInspectorHUD } from "./components/drilldown/CtxInspectorHUD.tsx";
import { ContextProvider } from "./context-actions/ContextProvider.tsx";
import { ContextRenderer } from "./context-actions/ContextRenderer.tsx";
import { registerAllDefaultActions } from "./context-actions/providers/SMRITIModuleActions.ts";
import { PrintProvider } from "./print_engine/print_store.tsx";
import { useLayoutModuleRegistration } from "./components/SmritiBaseModule.tsx";
import { WorkspaceProvider, useWorkspace } from "./contexts/WorkspaceContext.tsx";
import { FloatingWindowHost } from "./components/FloatingWindowHost.tsx";
import { ShortcutProvider } from "./contexts/ShortcutContext.tsx";
import { ShortcutPalette } from "./components/ShortcutPalette.tsx";
import { SmritiErrorBoundary } from "./components/ErrorBoundary.tsx";
import {
  clearTenantContext,
  clearAuthSession,
  hasAuthSession,
  normalizeBranchId,
  normalizeCompanyId,
  persistTenantContext,
  setAuthSessionPresent,
} from "./lib/apiFetchV1.ts";
import { AppShell } from "./components/shell/AppShell.tsx";
import { TabRenderer, mapModuleId, TabLoadingFallback } from "./components/shell/TabRenderer.tsx";
import { useInactivityTimeout } from "./hooks/useInactivityTimeout.ts";
import { InactivityWarningModal } from "./components/auth/InactivityWarningModal.tsx";
import { clearCustomerSessionCache } from "./services/customerStore.ts";
import {
  getBillingSingletonWindowName,
  getResolvedBillingWindowMode,
  isBillingWindowTab,
  persistCachedBillingWindowMode,
} from "./lib/billingWindowMode.ts";
import { setShellTelemetrySnapshot } from "./layout_engine/shellTelemetry.ts";

const PrintPreviewModal = lazy(() => import("./components/PrintPreviewModal.tsx").then(m => ({ default: m.PrintPreviewModal })));
const LoginScreen = lazy(() => import("./components/LoginScreen.tsx").then(m => ({ default: m.LoginScreen })));
const PasswordReset = lazy(() => import("./components/PasswordReset.tsx").then(m => ({ default: m.PasswordReset })));
const CompanySelectionScreen = lazy(() => import("./components/CompanySelectScree.tsx").then(m => ({ default: m.CompanySelectionScreen })));
const VendorReturnModal = lazy(() => import("./components/procurement/VendorReturnModal.tsx").then(m => ({ default: m.VendorReturnModal })));
const SupplierAdvanceKnockoffVisualizer = lazy(() => import("./components/procurement/SupplierAdvanceKnockoffVisualizer.tsx").then(m => ({ default: m.SupplierAdvanceKnockoffVisualizer })));
const StandaloneVendorPayablesPreview = lazy(() => import("./components/vendor/StandaloneVendorPayablesPreview.tsx").then(m => ({ default: m.StandaloneVendorPayablesPreview })));
const StandaloneWindowView = lazy(() => import("./components/standalone/StandaloneWindowView.tsx").then(m => ({ default: m.StandaloneWindowView })));

interface AppNotification {
  id: string;
  title: string;
  message: string;
  type: "success" | "error" | "info" | "warning";
}

const PRODUCT_CATALOG_TABS = new Set([
  "barcode",
  "billing-workspace",
  "credit-billing",
  "credit-note",
  "day-close",
  "enterprise-billing-suite",
  "item-create-grid",
  "item-master",
  "purchase",
  "sales",
]);

function tabNeedsProductCatalog(tabId: string, uxMode: string): boolean {
  return PRODUCT_CATALOG_TABS.has(tabId) || (tabId === "dashboard" && uxMode === "classic");
}

function normalizePsvParty(p: any): PSVParty {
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

const AppContent: React.FC = () => {
  const toastIdRef = useRef(0);
  const { preferences, addToRecentlyUsed, registeredWorkspaces, uxMode, setShellUserId } = useLayoutEngine();
  useLayoutModuleRegistration();
  const { globalZoom, popOutTab } = useWorkspace();
  const { addNotification: addSystemNotification } = useNotifications();
  
  const [currentUser, setCurrentUser] = useState<{ id?: string; role: string; name: string; passwordResetRequired?: boolean; companyId?: string; branchId?: string } | null>(null);
  const [companyContextResolved, setCompanyContextResolved] = useState<boolean>(() => {
    return Boolean(localStorage.getItem("smriti_company_id") && hasAuthSession());
  });
  const [checkingAuth, setCheckingAuth] = useState(true);
  const standaloneVendorReturn = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("standalone_vendor_return") === "1";
  const standaloneSupplierAdvance = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("standalone_supplier_advance") === "1";
  const standaloneVendorAdvanceKnockoff = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("standalone_vendor_advance_knockoff") === "1";
  const standaloneTabParam = typeof window !== "undefined"
    ? new URLSearchParams(window.location.search).get("standalone_tab")
    : null;
  const resolvedStandaloneTab = standaloneTabParam ? mapModuleId(standaloneTabParam) : null;
  const standaloneWindowActive = typeof window !== "undefined" && (
    new URLSearchParams(window.location.search).has("standalone_tab") ||
    new URLSearchParams(window.location.search).get("standalone_sales_order") === "1"
  );
  const { popOutExternalWindow } = useWorkspace();

  const checkAuth = async () => {
    try {
      // Migrated: GET /api/auth/me (Express session) → GET /api/v1/auth/me (FastAPI JWT)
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

          // Proactively synchronize authoritative corporate profile into tenant context cache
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
      // apiFetchV1 throws on non-2xx (e.g. expired session) — clear local state and treat as unauthenticated.
      clearAuthSession("auth_check_failed");
      setCurrentUser(null);
      setCompanyContextResolved(false);
    } finally {
      setCheckingAuth(false);
    }
  };

  useEffect(() => {
    checkAuth();
  }, []);

  const handleLoginSuccess = (user: { id?: string; role: string; name: string; passwordResetRequired?: boolean; companyId?: string; branchId?: string }) => {
    setAuthSessionPresent(true);
    setCurrentUser(user);
    setCompanyContextResolved(Boolean(user.companyId && user.branchId));
  };

  const [sessionTimeoutNotice, setSessionTimeoutNotice] = useState<string | null>(null);

  const broadcastSessionSync = useCallback((payload: { type: "LOGOUT" | "COMPANY_SWITCH"; reason?: string; companyId?: string }) => {
    if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
    try {
      const ch = new BroadcastChannel("smriti_session_sync");
      ch.postMessage(payload);
      ch.close();
    } catch {
      // Ignore BroadcastChannel errors
    }
  }, []);

  const handleLogout = useCallback((reason = "manual_logout") => {
    void apiFetchV1("/auth/logout", { method: "POST" }).catch(() => undefined);
    clearAuthSession(reason);
    broadcastSessionSync({ type: "LOGOUT", reason });
    setCurrentUser(null);
    setCompanyContextResolved(false);
  }, [broadcastSessionSync]);

  const handleAutoLogout = useCallback((notice = "Your session expired due to 15 minutes of inactivity. Please log in again.") => {
    void apiFetchV1("/auth/logout", { method: "POST" }).catch(() => undefined);
    clearAuthSession("inactivity_timeout");
    broadcastSessionSync({ type: "LOGOUT", reason: "inactivity_timeout" });
    setCurrentUser(null);
    setCompanyContextResolved(false);
    setSessionTimeoutNotice(notice);
  }, [broadcastSessionSync]);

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
  }, [standaloneWindowActive]);

  const {
    isWarningOpen,
    remainingSeconds,
    resetTimer,
  } = useInactivityTimeout({
    isEnabled: Boolean(currentUser),
    timeoutMs: 15 * 60 * 1000,
    warningDurationMs: 60 * 1000,
    onTimeout: () => {
      handleAutoLogout("Your session expired due to 15 minutes of inactivity. Please log in again.");
    },
  });



  useEffect(() => {
    if (!currentUser) return;
    // Boot-time hydration: populate the short-lived same-tab customer fallback from PostgreSQL.
    import("./services/customerStore.js").then((m) => {
      m.refreshCustomerCache();
    });
    apiFetchV1("/psv/parties").then((data: any) => {
      if (Array.isArray(data)) setPsvParties(data.map(normalizePsvParty));
    }).catch((err) => console.warn("[PSV] Failed to load parties:", err));
  }, [currentUser]);

  useEffect(() => {
    if (currentUser && !currentUser.passwordResetRequired) {
      refreshSetupStatus();
    }
  }, [currentUser]);

  // isSetupCompleted: null = checking, true = done, false = no company yet.
  // IMPORTANT: This flag NEVER auto-routes to the Setup Wizard.
  // The wizard is ONLY accessible via an explicit "Create New Company" action
  // (navigating to the company-setup tab intentionally).
  const [isSetupCompleted, setIsSetupCompleted] = useState<boolean | null>(null);

  const markSetupCompleted = () => {
    setIsSetupCompleted(true);
    if (preferences.lastWorkspace === "company-setup") {
      addToRecentlyUsed("dashboard");
    }
  };

  const refreshSetupStatus = async () => {
    try {
      const data = await apiFetchV1("/setup-status");
      setIsSetupCompleted(Boolean(data?.setupCompleted));
    } catch (error) {
      console.warn("Unable to refresh setup completion status:", error);
      // On error default to true — do NOT show wizard on connectivity failure.
      setIsSetupCompleted(true);
    }
  };

  // Active tab resolution — company-setup is only valid when navigated to explicitly.
  // Never resolve company-setup as the default landing tab from startup.
  const urlTab = typeof window !== "undefined"
    ? (new URLSearchParams(window.location.search).get("tab") || new URLSearchParams(window.location.search).get("workspace"))
    : null;
  const safeLastWorkspace =
    urlTab
      ? mapModuleId(urlTab)
      : preferences.lastWorkspace === "company-setup"
      ? "dashboard"
      : preferences.lastWorkspace;

  const [activeTab, setActiveTabState] = useState(safeLastWorkspace || "dashboard");
  const [zeroChromeFocusTab, setZeroChromeFocusTab] = useState<boolean>(() => (
    !standaloneWindowActive &&
    isBillingWindowTab(mapModuleId(safeLastWorkspace || "")) &&
    getResolvedBillingWindowMode() === "FOCUS_IN_TAB"
  ));

  useEffect(() => {
    setActiveTabState(safeLastWorkspace || "dashboard");
  }, [safeLastWorkspace]);

  useEffect(() => {
    if (preferences.lastWorkspace === "company-setup") {
      addToRecentlyUsed("dashboard");
    }
  }, [preferences.lastWorkspace, addToRecentlyUsed]);

  const [products, setProducts] = useState<Product[]>([]);
  const [profiles, setProfiles] = useState<POSProfile[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [fields, setFields] = useState<FieldInfo[]>([]);
  const [formulas, setFormulas] = useState<Formula[]>([]);
  const [psvParties, setPsvParties] = useState<PSVParty[]>([]);
  const [selectedFormula, setSelectedFormula] = useState<Formula | null>(null);
  const productFetchPromiseRef = useRef<Promise<void> | null>(null);
  const productsLoadedRef = useRef(false);

  const fetchProducts = useCallback((): Promise<void> => {
    if (productFetchPromiseRef.current) return productFetchPromiseRef.current;

    const request = (async () => {
      try {
        const prodData = await apiFetchV1("/inventory/?page=1&page_size=5000&sort=created_at&order=desc");
        const rawList = Array.isArray(prodData) ? prodData : (Array.isArray(prodData?.items) ? prodData.items : []);
        const mappedProducts = rawList.map((p: any) => {
          const secBarcodes = Array.isArray(p.secondary_barcodes) ? p.secondary_barcodes : [];
          const apiBarcodes = Array.isArray(p.barcodes) ? p.barcodes : [];
          const mappedBarcodes = apiBarcodes.length > 0
            ? apiBarcodes.map((b: any) => ({
                id: b.id,
                type: b.barcode_type || b.type || "EAN13",
                barcode_type: b.barcode_type || b.type || "EAN13",
                value: b.barcode || b.value || "",
                barcode: b.barcode || b.value || "",
                classificationCode: (b.classification_code || b.classificationCode || "UNREGISTERED").toUpperCase(),
                source: b.source,
                encodingStandard: b.encoding_standard || b.encodingStandard,
                isPrimary: Boolean(b.is_primary ?? b.isPrimary),
                isActive: b.is_active !== false && b.isActive !== false,
              }))
            : [
                ...(p.barcode
                  ? [{
                      type: /^\d{13}$/.test(String(p.barcode).trim()) ? "EAN13" : "CODE128",
                      value: p.barcode,
                      barcode: p.barcode,
                      classificationCode: "UNREGISTERED",
                      isPrimary: true,
                      isActive: true,
                    }]
                  : []),
                ...secBarcodes.map((val: string) => ({
                  type: /^\d{13}$/.test(String(val).trim()) ? "EAN13" : "CODE128",
                  value: val,
                  barcode: val,
                  classificationCode: "UNREGISTERED",
                  isPrimary: false,
                  isActive: true,
                })),
              ];
          return {
            id: p.id,
            code: p.code,
            name: p.name,
            price: parseFloat(p.price || 0),
            stock: Number(p.stock || 0),
            category: p.category,
            isFavorite: Boolean(p.is_favorite),
            barcode: p.barcode,
            gs1Barcode: p.gs1_barcode ?? undefined,
            gs1_barcode: p.gs1_barcode ?? undefined,
            secondaryBarcodes: secBarcodes,
            barcodes: mappedBarcodes,
            brand: p.brand,
            color: p.color,
            size: p.size,
            mrp: p.mrp != null ? parseFloat(p.mrp) : undefined,
            gstPercentage: p.gst_percentage != null && String(p.gst_percentage).trim() !== "" ? parseFloat(p.gst_percentage) : undefined,
            styleCode: p.style_code,
            costPrice: p.cost_price ? parseFloat(p.cost_price) : 0,
            sku: p.sku,
            hsnCode: p.hsn_code,
            attributes: p.attributes || {},
            pricingMode: p.pricing_mode,
            trackingMode: p.tracking_mode,
            variantTemplateId: p.variant_template_id,
            weightGrams: p.weight_grams ? parseFloat(p.weight_grams) : 0,
            primaryImageUrl: p.primary_image_url || undefined,
            buyingPrice: p.buying_price ? parseFloat(p.buying_price) : undefined,
            isActive: p.is_active !== false,
            createdAt: p.created_at || undefined,
            created_at: p.created_at || undefined,
            modifiedAt: p.modified_at || undefined,
            modified_at: p.modified_at || undefined,
          };
        });

        setProducts(mappedProducts);
        productsLoadedRef.current = true;
      } catch (err) {
        console.error("Failed to load products from FastAPI:", err);
      }
    })();

    productFetchPromiseRef.current = request;
    void request.finally(() => {
      if (productFetchPromiseRef.current === request) {
        productFetchPromiseRef.current = null;
      }
    });
    return request;
  }, []);

  const setActiveTab = (tab: string) => {
    const mappedTab = mapModuleId(tab);
    if (!standaloneWindowActive && isBillingWindowTab(mappedTab)) {
      const mode = getResolvedBillingWindowMode();
      if (mode === "STANDALONE_POPUP") {
        const tabMeta = registeredWorkspaces.find((w) => w.id === mappedTab);
        const opened = popOutExternalWindow(
          mappedTab,
          tabMeta?.label || "Billing Workspace",
          tabMeta?.icon || "point_of_sale",
          {
            zeroChrome: true,
            singletonKey: getBillingSingletonWindowName(currentUser?.companyId),
            fallbackToFloating: false,
          }
        );
        if (opened) {
          return;
        }
        addNotification(
          "Popup Blocked — Focus Mode Active",
          "Browser blocked the new Billing window. Opened in zero-chrome Focus Mode (Alt+Esc to exit).",
          "info"
        );
      }
      setZeroChromeFocusTab(true);
    } else {
      setZeroChromeFocusTab(false);
    }
    setActiveTabState(tab);
    addToRecentlyUsed(tab);
    if (
      currentUser &&
      tabNeedsProductCatalog(mappedTab, uxMode) &&
      !productsLoadedRef.current
    ) {
      void fetchProducts();
    }
  };
  const setActiveTabRef = useRef(setActiveTab);
  setActiveTabRef.current = setActiveTab;

  // Print Preview Dialog State
  const [isPrintPreviewOpen, setIsPrintPreviewOpen] = useState(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get("print") === "true";
    } catch {
      return false;
    }
  });

  // Custom global event and keyboard shortcuts listeners for print preview
  useEffect(() => {
    const handleOpenPrintPreview = () => {
      setIsPrintPreviewOpen(true);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Directs Ctrl+P to custom preview modal (Alt+P is reserved for workspace/POS shortcuts)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setIsPrintPreviewOpen(true);
      }
    };

    window.addEventListener("smriti_open_print_preview", handleOpenPrintPreview);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("smriti_open_print_preview", handleOpenPrintPreview);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Notifications State
  const [notifications, setNotifications] = useState<AppNotification[]>([]);

  const addNotification = useCallback((
    title: string,
    message: string,
    type: "success" | "error" | "info" | "warning" = "success",
  ) => {
    toastIdRef.current += 1;
    const cleanTitle = title.toLowerCase().replace(/[^a-z0-9]/g, "").substring(0, 10);
    const cleanMsg = message.toLowerCase().replace(/[^a-z0-9]/g, "").substring(0, 10);
    const id = `toast-${toastIdRef.current}-${cleanTitle}-${cleanMsg}`;
    setNotifications((prev) => [...prev, { id, title, message, type }]);
    setTimeout(() => {
      setNotifications((prev) => prev.filter((n) => n.id !== id));
    }, 4000);

    // Also add to the global notification system so it appears in real-time feeds
    addSystemNotification({
      title,
      message,
      type: "activity",
      priority: "low",
    });
  }, []);

  useEffect(() => {
    registerAllDefaultActions((n: any) => {
      addNotification(n.title, n.message, n.type === "alert" || n.type === "error" ? "error" : "success");
    });
  }, []);

  // Fetch initial system state
  const fetchSystemState = async () => {
    try {
      // Migrated: /pos/registers/ → /pos/profiles/ (returns camelCase POSProfileResponse)
      // Migrated: /pos/shifts/ (FastAPI list endpoint — v3.22.0, replaces broken Express stub)
      const [profData, shiftsData, billingProfileData] = await Promise.all([
        apiFetchV1("/pos/profiles/"),
        apiFetchV1("/pos/shifts/").catch(() => []),  // graceful fallback if no shifts yet
        apiFetchV1<any>("/billing/profile").catch(() => null),
      ]);

      if (billingProfileData?.effective_configuration?.billing_window_mode) {
        persistCachedBillingWindowMode(billingProfileData.effective_configuration.billing_window_mode);
      }

      if (Array.isArray(profData)) setProfiles(profData);
      if (Array.isArray(shiftsData)) setShifts(shiftsData);

      // Legacy Express placeholder routes are currently not implemented on the backend.
      // Avoid calling them here so the page does not produce auth/501 errors during startup.
      setFields([]);
      setFormulas([]);
      setPsvParties([]);

      if (tabNeedsProductCatalog(resolvedStandaloneTab || activeTab, uxMode)) {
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
  };

  useEffect(() => {
    if (currentUser) {
      fetchSystemState();
    }
  }, [currentUser]);

  useEffect(() => {
    setShellUserId(currentUser?.id ?? null);
  }, [currentUser?.id, setShellUserId]);

  useEffect(() => {
    setShellTelemetrySnapshot({
      shifts,
      profiles,
      sessionWarningOpen: isWarningOpen,
      sessionRemainingSeconds: remainingSeconds,
      sessionExpired: Boolean(sessionTimeoutNotice && !currentUser),
      isAuthenticated: Boolean(currentUser),
    });
  }, [shifts, profiles, isWarningOpen, remainingSeconds, sessionTimeoutNotice, currentUser]);

  useEffect(() => {
    const handlePopoutEvent = () => {
      const tabConfig = registeredWorkspaces.find((w) => w.id === activeTab);
      const title = tabConfig ? tabConfig.label : "Workspace Document";
      const icon = tabConfig ? tabConfig.icon : "description";
      popOutTab(activeTab, title, icon);
    };
    window.addEventListener("smriti_popout_current_tab", handlePopoutEvent);
    return () => {
      window.removeEventListener("smriti_popout_current_tab", handlePopoutEvent);
    };
  }, [activeTab, registeredWorkspaces, popOutTab]);



  useEffect(() => {
    const handleMenuSearchNavigation = (event: Event) => {
      const detail = (event as CustomEvent<{ moduleId?: string; searchQuery?: string }>).detail;
      const moduleId = detail?.moduleId;
      if (moduleId === "stock-ledger" && detail?.searchQuery) {
        sessionStorage.setItem("smriti_stock_ledger_search", detail.searchQuery);
      }
      if (moduleId) setActiveTabRef.current(mapModuleId(moduleId));
    };
    window.addEventListener("smriti_navigate_module", handleMenuSearchNavigation);
    return () => window.removeEventListener("smriti_navigate_module", handleMenuSearchNavigation);
  }, []);

  const renderTabSafe = (tabId: string, isStandalone = false) => (
    <TabRenderer
      tabId={tabId}
      currentUser={currentUser}
      products={products}
      profiles={profiles}
      shifts={shifts}
      fields={fields}
      formulas={formulas}
      psvParties={psvParties}
      fetchSystemState={fetchSystemState}
      addNotification={addNotification}
      setActiveTab={setActiveTab}
      setSelectedFormula={setSelectedFormula}
      markSetupCompleted={markSetupCompleted}
      isStandaloneTab={isStandalone}
    />
  );

    if (standaloneVendorReturn) {
    return (
      <Suspense fallback={<TabLoadingFallback />}>
        <VendorReturnModal
          isOpen={true}
          onClose={() => {
            const params = new URLSearchParams(window.location.search);
            params.delete("standalone_vendor_return");
            const nextUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ""}`;
            window.location.href = nextUrl;
          }}
          onNotification={(title, message, type) => {
            addNotification(title, message, type);
          }}
        />
      </Suspense>
    );
  }

  if (standaloneSupplierAdvance) {
    return <Suspense fallback={<TabLoadingFallback />}><SupplierAdvanceKnockoffVisualizer /></Suspense>;
  }

  if (standaloneVendorAdvanceKnockoff) {
    return <Suspense fallback={<TabLoadingFallback />}><StandaloneVendorPayablesPreview /></Suspense>;
  }

  if (checkingAuth) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-theme-base text-theme-primary">
        <div className="w-10 h-10 rounded-xl bg-[#2563EB] flex items-center justify-center font-bold text-lg text-white border border-theme-divider shadow-lg animate-pulse">
          S
        </div>
        <p className="mt-4 text-[10px] font-mono text-theme-muted tracking-widest uppercase">
          Checking your session...
        </p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <Suspense fallback={<TabLoadingFallback />}>
        <LoginScreen
          onLoginSuccess={(user) => {
            setSessionTimeoutNotice(null);
            handleLoginSuccess(user);
          }}
          sessionNotice={sessionTimeoutNotice}
          onClearSessionNotice={() => setSessionTimeoutNotice(null)}
        />
      </Suspense>
    );
  }

  if (currentUser.passwordResetRequired) {
    return (
      <Suspense fallback={<TabLoadingFallback />}>
        <PasswordReset
          onResetSuccess={() => {
            setCurrentUser((prev) => prev ? { ...prev, passwordResetRequired: false } : prev);
          }}
        />
      </Suspense>
    );
  }

  if (currentUser && !companyContextResolved) {
    return (
      <>
        <Suspense fallback={<TabLoadingFallback />}>
          <CompanySelectionScreen
            currentUser={currentUser}
            onCompanySelected={(ctx) => {
              setCurrentUser((prev) => prev ? { ...prev, companyId: ctx.companyId, branchId: ctx.branchId } : prev);
              setCompanyContextResolved(true);
              broadcastSessionSync({ type: "COMPANY_SWITCH", companyId: ctx.companyId });
              fetchSystemState();
            }}
            onLogout={handleLogout}
          />
        </Suspense>
        {isWarningOpen && (
          <InactivityWarningModal
            remainingSeconds={remainingSeconds}
            onStayLoggedIn={resetTimer}
            onLogoutNow={handleLogout}
          />
        )}
      </>
    );
  }

  if (currentUser && isSetupCompleted === null) {
    return (
      <div className="min-h-screen w-full flex flex-col items-center justify-center bg-theme-base text-theme-primary">
        <div className="w-10 h-10 rounded-xl bg-[#2563EB] flex items-center justify-center font-bold text-lg text-white border border-theme-divider shadow-lg animate-pulse">
          S
        </div>
        <p className="mt-4 text-[10px] font-mono text-theme-muted tracking-widest uppercase">
          Verifying initialization state...
        </p>
      </div>
    );
  }


  // ROUTING BOUNDARY: If isSetupCompleted is false, the workspace has no configured company.
  // Do NOT auto-open the Setup Wizard — show a controlled empty state instead.
  // The wizard is only entered via an explicit "Create New Company" action (setActiveTab("company-setup")).
  // This block is intentionally removed: the full-screen wizard override is PROHIBITED on startup.

  const getTabLabel = (id: string): string => {
    const tabMeta = registeredWorkspaces.find((w) => w.id === id);
    if (tabMeta) return tabMeta.label;
    if (id === "dashboard") return "Executive Hub";
    if (id === "launchpad") return "Fiori Launchpad";
    return id.replace(/-/g, " ").toUpperCase();
  };

  const toastStack = (
    <div className="fixed top-4 right-4 z-[10050] space-y-2 pointer-events-none">
      <AnimatePresence>
        {notifications.map((n) => {
          const toneClass =
            n.type === "success"
              ? "bg-emerald-950 bg-opacity-95 border-emerald-500 text-emerald-200"
              : n.type === "info"
              ? "bg-sky-950 bg-opacity-95 border-sky-500 text-sky-100"
              : n.type === "warning"
              ? "bg-amber-950 bg-opacity-95 border-amber-500 text-amber-100"
              : "bg-rose-950 bg-opacity-95 border-rose-500 text-rose-200";
          const toneIcon =
            n.type === "success"
              ? "check_circle"
              : n.type === "info"
              ? "info"
              : n.type === "warning"
              ? "warning"
              : "error";
          return (
            <motion.div
              key={n.id}
              role={n.type === "error" || n.type === "warning" ? "alert" : "status"}
              initial={{ opacity: 0, y: -20, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={{ duration: 0.2 }}
              className={`pointer-events-auto p-4 rounded-xl shadow-2xl border flex items-start space-x-3 max-w-sm backdrop-blur ${toneClass}`}
            >
              <span className="material-symbols-outlined mt-0.5">{toneIcon}</span>
              <div>
                <h5 className="font-bold text-xs uppercase tracking-wide font-display">
                  {n.title}
                </h5>
                <p className="text-[11px] mt-0.5 leading-relaxed opacity-90">
                  {n.message}
                </p>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );

  // Pure standalone window short-circuit: never mount AppShell, NavRail, GlobalHeader, or WorkspaceStatusBar
  if (standaloneWindowActive) {
    return (
      <>
        {toastStack}
        <UniversalBrowseEngine userRole={currentUser?.role} />
        <Suspense fallback={<TabLoadingFallback />}>
          <StandaloneWindowView
            registeredWorkspaces={registeredWorkspaces}
            renderTabSafe={(id) => renderTabSafe(id, true)}
          />
        </Suspense>
        {isPrintPreviewOpen && (
          <Suspense fallback={null}>
            <PrintPreviewModal
              isOpen={isPrintPreviewOpen}
              onClose={() => setIsPrintPreviewOpen(false)}
              activeTabId={resolvedStandaloneTab || activeTab}
            />
          </Suspense>
        )}
        {isWarningOpen && (
          <InactivityWarningModal
            remainingSeconds={remainingSeconds}
            onStayLoggedIn={resetTimer}
            onLogoutNow={handleLogout}
          />
        )}
      </>
    );
  }

  const activeZeroChromeFocus = zeroChromeFocusTab && isBillingWindowTab(mapModuleId(activeTab));

  return (
    <>
      <AppShell
      activeModuleId={activeTab}
      activeModuleTitle={getTabLabel(activeTab)}
      onSelectModule={(id) => setActiveTab(mapModuleId(id))}
      onNavigateHome={() => {
        setZeroChromeFocusTab(false);
        addToRecentlyUsed("dashboard");
        setActiveTab("dashboard");
      }}
      onLogout={handleLogout}
      userName={currentUser?.name}
      userRole={currentUser?.role}
      zeroChromeFocus={activeZeroChromeFocus}
    >
      <div className="relative w-full h-full">
      {toastStack}

      {/* UniversalBrowseEngine v2 — canonical F2 lookup dialog */}
      <UniversalBrowseEngine userRole={currentUser?.role} />

      {/* Authoritative Single Application Workspace Canvas */}
      <div className="flex-1 flex flex-col h-full w-full min-w-0 max-w-full overflow-hidden relative">
        {!activeZeroChromeFocus && <DrillDownBreadcrumbs />}
        <div className={`flex-1 min-w-0 max-w-full relative ${
          activeZeroChromeFocus || activeTab === "grn-studio" || activeTab === "billing-workspace" || activeTab === "pos" || activeTab === "grn" || (uxMode === "classic" && (activeTab === "dashboard" || activeTab === "billing-workspace" || activeTab === "launchpad" || activeTab === "workspaces" || activeTab === "sales" || activeTab === "purchase" || activeTab === "item-master" || activeTab === "stock-ledger" || activeTab === "report-designer"))
            ? "p-0 overflow-hidden"
            : uxMode === "classic"
            ? "overflow-y-auto overflow-x-hidden p-1.5 text-xs"
            : "overflow-y-auto overflow-x-hidden p-3"
        }`}>
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15 }}
              className="w-full h-full min-w-0 max-w-full"
              style={
                globalZoom !== 1
                  ? ({ zoom: globalZoom } as React.CSSProperties)
                  : undefined
              }
            >
              {renderTabSafe(activeTab, activeZeroChromeFocus)}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Floating Workspace Windows Host */}
      <FloatingWindowHost renderTab={(id) => renderTabSafe(id)} />

      {/* Formula Explanation drawer portal overlay */}
      <ExplainModal
        formula={selectedFormula}
        onClose={() => setSelectedFormula(null)}
      />

      {/* SMRITI Global Interactive Print Preview Engine Modal — conditional mount only when active */}
      {isPrintPreviewOpen && (
        <PrintPreviewModal
          isOpen={isPrintPreviewOpen}
          onClose={() => setIsPrintPreviewOpen(false)}
          activeTabId={activeTab}
        />
      )}
    </div>
    </AppShell>
    {isWarningOpen && (
      <InactivityWarningModal
        remainingSeconds={remainingSeconds}
        onStayLoggedIn={resetTimer}
        onLogoutNow={handleLogout}
      />
    )}
    </>
  );
};

const App: React.FC = () => {
  return (
    <MotionConfig reducedMotion="user">
      <SmritiErrorBoundary>
      <PrintProvider>
        <NotificationProvider>
          <DrillDownProvider>
            {/* ActiveFieldProvider must be inside F2DispatcherProvider so that
                inferFieldCategory (tier-4 heuristic fallback) remains accessible
                to the dispatcher without circular dependency. */}
            <ActiveFieldProvider>
              {/* F2DispatcherProvider — single authoritative F2 keyboard listener.
                  Must wrap all screens so useF2Screen() registrations reach the dispatcher. */}
              <F2DispatcherProvider>
                <LayoutEngineProvider>
                  <WorkspaceProvider>
                    <ShortcutProvider>
                      <ContextProvider>
                        <AppContent />
                        <ContextRenderer />
                        <GlobalSearch />
                        <ContextualInspectorHUD />
                        <DrillDownSidePanel />
                        <ShortcutPalette />
                      </ContextProvider>
                    </ShortcutProvider>
                  </WorkspaceProvider>
                </LayoutEngineProvider>
              </F2DispatcherProvider>
            </ActiveFieldProvider>
          </DrillDownProvider>
        </NotificationProvider>
      </PrintProvider>
    </SmritiErrorBoundary>
    </MotionConfig>
  );
};

export default App;
