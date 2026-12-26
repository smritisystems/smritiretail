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
  clearAuthSession,
  hasAuthSession,
  setAuthSessionPresent,
} from "./lib/apiFetchV1.ts";
import { AppShell } from "./components/shell/AppShell.tsx";
import { TabRenderer, mapModuleId, TabLoadingFallback } from "./components/shell/TabRenderer.tsx";
import { useInactivityTimeout } from "./hooks/useInactivityTimeout.ts";
import {
  bootstrapSystemState,
  checkAndSyncAuthSession,
  normalizePsvParty,
  useSessionSync,
} from "./hooks/useAppSessionBootstrap.ts";
import { InactivityWarningModal } from "./components/auth/InactivityWarningModal.tsx";
import {
  getBillingSingletonWindowName,
  getResolvedBillingWindowMode,
  isBillingWindowTab,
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
const F9BusinessDashboardModal = lazy(() => import("./components/reports/F9BusinessDashboardModal.tsx").then(m => ({ default: m.F9BusinessDashboardModal })));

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

  const checkAuth = () =>
    checkAndSyncAuthSession({
      setCurrentUser,
      setCompanyContextResolved,
      setCheckingAuth,
    });

  useEffect(() => {
    checkAuth();
  }, []);

  const handleLoginSuccess = (user: { id?: string; role: string; name: string; passwordResetRequired?: boolean; companyId?: string; branchId?: string }) => {
    setAuthSessionPresent(true);
    setCurrentUser(user);
    setCompanyContextResolved(Boolean(user.companyId && user.branchId));
  };

  const [sessionTimeoutNotice, setSessionTimeoutNotice] = useState<string | null>(null);

  const {
    broadcastSessionSync,
    handleLogout,
    handleAutoLogout,
  } = useSessionSync({
    standaloneWindowActive,
    setCurrentUser,
    setCompanyContextResolved,
    setSessionTimeoutNotice,
  });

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
  const [isF9DashboardOpen, setIsF9DashboardOpen] = useState(false);

  // Custom global event and keyboard shortcuts listeners for print preview and F9 Dashboard
  useEffect(() => {
    const handleOpenPrintPreview = () => {
      setIsPrintPreviewOpen(true);
    };
    const handleOpenF9Dashboard = () => {
      setIsF9DashboardOpen(true);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // Directs Ctrl+P to custom preview modal (Alt+P is reserved for workspace/POS shortcuts)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        setIsPrintPreviewOpen(true);
      } else if (e.key === "F9" && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        e.preventDefault();
        setIsF9DashboardOpen((prev) => !prev);
      }
    };

    window.addEventListener("smriti_open_print_preview", handleOpenPrintPreview);
    window.addEventListener("smriti_open_f9_dashboard", handleOpenF9Dashboard);
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("smriti_open_print_preview", handleOpenPrintPreview);
      window.removeEventListener("smriti_open_f9_dashboard", handleOpenF9Dashboard);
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
  const fetchSystemState = () =>
    bootstrapSystemState({
      shouldFetchProducts: tabNeedsProductCatalog(resolvedStandaloneTab || activeTab, uxMode),
      fetchProducts,
      setProfiles,
      setShifts,
      setFields,
      setFormulas,
      setPsvParties,
    });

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
      <div className="flex-1 flex flex-col h-full w-full min-w-0 max-w-none overflow-hidden relative">
        {!activeZeroChromeFocus && activeTab !== "dashboard" && <DrillDownBreadcrumbs />}
        <div className={`flex-1 min-h-0 min-w-0 w-full max-w-none relative ${
          activeZeroChromeFocus || activeTab === "grn-studio" || activeTab === "billing-workspace" || activeTab === "pos" || activeTab === "grn" || activeTab === "launchpad" || activeTab === "workspaces" || activeTab === "sales" || activeTab === "purchase" || activeTab === "item-master" || activeTab === "stock-ledger"
            ? "p-0 overflow-hidden"
            : activeTab === "dashboard"
            ? "p-0 overflow-y-auto overflow-x-hidden"
            : activeTab === "report-designer" || activeTab === "reports"
            ? "p-2 md:p-3 overflow-y-auto overflow-x-hidden"
            : "overflow-y-auto overflow-x-hidden p-2"
        }`}>
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.15 }}
              className={`w-full min-w-0 max-w-none ${
                activeTab === "report-designer" || activeTab === "reports" || activeTab === "dashboard"
                  ? "min-h-full"
                  : "h-full"
              }`}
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

      {isF9DashboardOpen && (
        <Suspense fallback={null}>
          <F9BusinessDashboardModal
            isOpen={isF9DashboardOpen}
            onClose={() => setIsF9DashboardOpen(false)}
            userRole={currentUser?.role}
            onNotification={addNotification}
          />
        </Suspense>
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
