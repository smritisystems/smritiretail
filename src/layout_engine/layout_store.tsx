/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.10
 * Created      : 2026-07-10
 * Modified     : 2026-10-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Layout Engine Store Layer (Dynamic Mode Initialization)
 */

import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from "react";
import { apiFetchV1 } from "../lib/apiFetch.ts";
import { hasAuthSession } from "../lib/apiFetchV1.ts";
import {
  buildDocumentContextualSubmenu,
  ContextualMenuItem,
  TransactionState,
} from "../components/shell/navigationResolver.ts";
import {
  applyFocusModeTransition,
  buildShellLayoutStorageKey,
  clampShellLayoutToManifest,
  getModuleLayoutManifest,
  getNextRegion3State,
  getOrCreateDeviceId,
  isRegionAllowed,
  isShellFocusModeActive,
  loadPersistedShellLayout,
  type ModuleLayoutManifest,
  type Region3State,
  savePersistedShellLayout,
  type ShellLayoutState,
  type ShellRegionName,
  type StatusStripState,
} from "./shellLayout.ts";

export type {
  KioskLockConfig,
  ModuleLayoutManifest,
  Region3State,
  ShellLayoutState,
  ShellRegionName,
  StatusStripState,
} from "./shellLayout.ts";

export type DockPosition = "left" | "right" | "top" | "bottom";
export type UXMode = "regular" | "classic";

export interface WorkspaceConfig {
  id: string;
  label: string;
  icon: string;
  category: string;
}

export interface ActiveDocumentContext {
  documentId: string;
  documentType: string;
  transactionState: TransactionState;
  activeActionId?: string;
  parentWorkspaceId?: string;
  metadata?: Record<string, any>;
}

export interface LayoutPreferences {
  position: DockPosition;
  collapsed: boolean;
  iconOnly: boolean;
  sidebarWidth: number;
  lastWorkspace: string;
  collapsedGroups: string[];
  favorites: string[];
  uxMode: UXMode;
  isExpressMode?: boolean;
}

interface LayoutStoreContextType {
  preferences: LayoutPreferences;
  recentlyUsed: string[];
  registeredWorkspaces: WorkspaceConfig[];
  resolvedNavigationIds: string[] | null;
  uxMode: UXMode;
  isExpressMode: boolean;
  activeDocument: ActiveDocumentContext | null;
  activeSubmenuId: string | null;
  shellLayout: ShellLayoutState;
  shellUserId: string;
  shellDeviceId: string;
  activeLayoutModuleId: string;
  isFocusMode: boolean;

  setLayout: (position: DockPosition) => void;
  getLayout: () => LayoutPreferences;
  toggleSidebar: () => void;
  setCollapsed: (state: boolean) => void;
  setIconOnly: (state: boolean) => void;
  setSidebarWidth: (width: number) => void;
  setUxMode: (mode: UXMode) => void;
  toggleUxMode: () => void;
  setExpressMode: (enabled: boolean) => void;
  toggleExpressMode: () => void;
  savePreferences: (customPrefs?: Partial<LayoutPreferences>) => Promise<void>;
  restorePreferences: () => Promise<void>;
  registerWorkspace: (
    id: string,
    label: string,
    icon: string,
    category: string,
  ) => void;
  refreshLayout: () => void;
  reloadResolvedMenus: () => Promise<void>;
  toggleFavorite: (workspaceId: string) => void;
  toggleGroupCollapse: (groupId: string) => void;
  addToRecentlyUsed: (workspaceId: string) => void;
  setActiveDocument: (doc: ActiveDocumentContext | null) => void;
  setActiveSubmenuId: (id: string | null) => void;
  getContextualSubmenu: (workspaceId?: string) => ContextualMenuItem[];
  setShellUserId: (userId: string | null) => void;
  setActiveLayoutModuleId: (moduleId: string) => void;
  setModuleManifest: (moduleId: string, override: Partial<ModuleLayoutManifest>) => void;
  getModuleManifest: (moduleId?: string) => ModuleLayoutManifest;
  getShellLayoutForModule: (moduleId?: string) => ShellLayoutState;
  setRegionState: (region: ShellRegionName, state: Region3State, moduleId?: string) => void;
  cycleRegionState: (region: ShellRegionName, moduleId?: string) => void;
  setStatusStripState: (state: StatusStripState, moduleId?: string) => void;
  toggleStatusStripState: (moduleId?: string) => void;
  toggleFocusMode: (moduleId?: string) => void;
  setFocusMode: (enabled: boolean, moduleId?: string) => void;
}

const getInitialUxMode = (): UXMode => {
  if (typeof window !== "undefined") {
    const saved = localStorage.getItem("smriti_ux_mode");
    if (saved === "classic" || saved === "regular") return saved;
  }
  return "regular";
};

const getInitialExpressMode = (): boolean => {
  if (typeof window !== "undefined") {
    return localStorage.getItem("smriti_express_mode") === "true";
  }
  return false;
};

const DEFAULT_PREFERENCES: LayoutPreferences = {
  position: "left",
  collapsed: false,
  iconOnly: false,
  sidebarWidth: 260,
  lastWorkspace: "dashboard",
  collapsedGroups: [],
  favorites: ["pos", "sales"],
  uxMode: getInitialUxMode(),
  isExpressMode: getInitialExpressMode(),
};

const getInitialRecentlyUsed = (): string[] => {
  const storage = typeof window !== "undefined"
    ? window.localStorage
    : typeof localStorage !== "undefined"
      ? localStorage
      : null;
  if (!storage) return [];
  const saved = storage.getItem("smriti_recently_used_workspaces");
  if (!saved) return [];

  try {
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((id): id is string => typeof id === "string"))].slice(0, 5);
  } catch {
    return [];
  }
};

const LayoutStoreContext = createContext<LayoutStoreContextType | undefined>(
  undefined,
);

export const useLayoutEngine = () => {
  const context = useContext(LayoutStoreContext);
  if (!context) {
    throw new Error(
      "useLayoutEngine must be used within a LayoutEngineProvider",
    );
  }
  return context;
};

export const useOptionalLayoutEngine = () => {
  return useContext(LayoutStoreContext);
};

interface ProviderProps {
  children: React.ReactNode;
  initialActiveTab?: string;
  onTabChange?: (tab: string) => void;
  initialUxMode?: UXMode;
  initialUserId?: string | null;
  moduleManifestOverrides?: Record<string, Partial<ModuleLayoutManifest>>;
}

export const LayoutEngineProvider: React.FC<ProviderProps> = ({
  children,
  initialActiveTab = "dashboard",
  onTabChange,
  initialUxMode,
  initialUserId,
  moduleManifestOverrides,
}) => {
  const [preferences, setPreferences] = useState<LayoutPreferences>(() => {
    const mode = initialUxMode || getInitialUxMode();
    return { ...DEFAULT_PREFERENCES, uxMode: mode };
  });
  const [recentlyUsed, setRecentlyUsed] = useState<string[]>(getInitialRecentlyUsed);
  const [activeDocument, setActiveDocumentState] = useState<ActiveDocumentContext | null>(null);
  const [activeSubmenuId, setActiveSubmenuId] = useState<string | null>(null);
  const [shellUserId, setShellUserIdState] = useState<string>(() => initialUserId?.trim() || "anonymous");
  const [shellDeviceId] = useState<string>(() => getOrCreateDeviceId());
  const [activeLayoutModuleId, setActiveLayoutModuleIdState] = useState<string>(() => initialActiveTab || "dashboard");
  const [manifestOverrides, setManifestOverrides] = useState<Record<string, Partial<ModuleLayoutManifest>>>(
    () => moduleManifestOverrides ?? {},
  );
  const [shellLayoutsByKey, setShellLayoutsByKey] = useState<Record<string, ShellLayoutState>>({});
  const focusSnapshotsRef = useRef<Record<string, ShellLayoutState>>({});
  const [registeredWorkspaces, setRegisteredWorkspaces] = useState<
    WorkspaceConfig[]
  >([
    {
      id: "dashboard",
      label: "Executive Hub",
      icon: "dashboard",
      category: "Operations",
    },
    {
      id: "wiki",
      label: "SMRITI Gyan Kendra",
      icon: "menu_book",
      category: "Operations",
    },
    {
      id: "billing-workspace",
      label: "Billing Workspace",
      icon: "receipt_long",
      category: "Sales & POS",
    },
    {
      id: "sales",
      label: "Sales Studio",
      icon: "receipt_long",
      category: "Sales & POS",
    },
    {
      id: "customer-master",
      label: "Customer Master",
      icon: "contacts",
      category: "Sales & POS",
    },
    {
      id: "customer-price-group",
      label: "Customer Price Groups",
      icon: "price_change",
      category: "Sales & POS",
    },
    {
      id: "customer-profile",
      label: "Customer Profile",
      icon: "account_circle",
      category: "Sales & POS",
    },
    {
      id: "crm",
      label: "CRM Studio",
      icon: "groups",
      category: "Sales & POS",
    },
    {
      id: "loyalty",
      label: "Loyalty Studio",
      icon: "stars",
      category: "Sales & POS",
    },
    {
      id: "sales-promotions",
      label: "Promotions Studio",
      icon: "percent",
      category: "Sales & POS",
    },
    {
      id: "dispatch-studio",
      label: "B2B Dispatch Studio",
      icon: "local_shipping",
      category: "Sales & POS",
    },

    {
      id: "profiles",
      label: "POS Terminals",
      icon: "manage_accounts",
      category: "Sales & POS",
    },
    {
      id: "purchase",
      label: "Purchase Studio",
      icon: "shopping_cart",
      category: "Inventory & Sourcing",
    },
    {
      id: "grn-studio",
      label: "Goods Receipt (GRN)",
      icon: "fact_check",
      category: "Inventory & Sourcing",
    },
    {
      id: "vendor-360",
      label: "Vendor 360 Workspace",
      icon: "local_shipping",
      category: "Inventory & Sourcing",
    },
    {
      id: "business-ledger",
      label: "Business Ledger",
      icon: "account_balance_wallet",
      category: "Accounts Sync",
    },
    {
      id: "accounting-sync",
      label: "Accounting Sync",
      icon: "sync_alt",
      category: "Accounts Sync",
    },
    {
      id: "report-designer",
      label: "Report Designer",
      icon: "draw",
      category: "Data & Config",
    },
    {
      id: "item-master",
      label: "Article / Design Master",
      icon: "inventory_2",
      category: "Inventory & Sourcing",
    },
    {
      id: "price-revision",
      label: "Price Revision Studio",
      icon: "trending_up",
      category: "Inventory & Sourcing",
    },
    {
      id: "barcode",
      label: "Barcode Studio",
      icon: "qr_code_scanner",
      category: "Inventory & Sourcing",
    },
    {
      id: "wms-dashboard",
      label: "Warehouse & Batch Hub",
      icon: "warehouse",
      category: "Inventory & Sourcing",
    },
    {
      id: "stock-transfers",
      label: "Inter-Godown Transfers",
      icon: "move_up",
      category: "Inventory & Sourcing",
    },
    {
      id: "stock-ledger",
      label: "Stock Ledger",
      icon: "inventory",
      category: "Inventory & Sourcing",
    },
    {
      id: "masters",
      label: "Master Framework",
      icon: "database",
      category: "Data & Config",
    },
    {
      id: "ufe",
      label: "Field Explorer (UFE)",
      icon: "search",
      category: "Data & Config",
    },
    {
      id: "formulas",
      label: "KPI Registry",
      icon: "calculate",
      category: "Data & Config",
    },
    {
      id: "psv",
      label: "Distributor Stock",
      icon: "hub",
      category: "Data & Config",
    },
    {
      id: "document-series",
      label: "Numbering Engine",
      icon: "tag",
      category: "Data & Config",
    },
    {
      id: "approval-matrix",
      label: "Approval Matrix",
      icon: "fact_check",
      category: "Data & Config",
    },
    {
      id: "staff-management",
      label: "Staff Management",
      icon: "badge",
      category: "Operations",
    },
    {
      id: "store-directory",
      label: "Store & Branch Directory",
      icon: "storefront",
      category: "Operations",
    },
    {
      id: "attendance-workspace",
      label: "Attendance Workspace",
      icon: "calendar_month",
      category: "Operations",
    },
    {
      id: "muster-roll",
      label: "Muster Roll & Wages",
      icon: "view_timeline",
      category: "Operations",
    },
    {
      id: "leave-management",
      label: "Leave Management",
      icon: "beach_access",
      category: "Operations",
    },
    {
      id: "commission-workspace",
      label: "Commission Workspace",
      icon: "payments",
      category: "Operations",
    },
    {
      id: "user-profile",
      label: "My Profile Dashboard",
      icon: "account_circle",
      category: "Operations",
    },
    {
      id: "print-studio",
      label: "Print Studio",
      icon: "print",
      category: "Data & Config",
    },
    {
      id: "print-history",
      label: "Print History Logs",
      icon: "history",
      category: "Data & Config",
    },
    {
      id: "terms-engine",
      label: "Terms & Conditions",
      icon: "gavel",
      category: "Data & Config",
    },
    {
      id: "data-exchange",
      label: "Data Exchange Hub",
      icon: "sync_alt",
      category: "Data & Config",
    },
    {
      id: "company-profile",
      label: "Company Profile & Settings",
      icon: "apartment",
      category: "Data & Config",
    },
    {
      id: "company-setup",
      label: "Company Setup Wizard",
      icon: "magic_button",
      category: "Data & Config",
    },
    {
      id: "about-smriti",
      label: "About SMRITI",
      icon: "info",
      category: "System",
    },
    {
      id: "dev-tracker",
      label: "Dev Intelligence Center",
      icon: "monitoring",
      category: "System",
    },
    {
      id: "audit-logs",
      label: "Audit Logs",
      icon: "policy",
      category: "System",
    },
    {
      id: "system-parameters",
      label: "System Parameters Studio",
      icon: "tune",
      category: "System",
    },
    {
      id: "backup-restore",
      label: "Backup & Restore",
      icon: "cloud_upload",
      category: "System",
    },
    {
      id: "database-manager",
      label: "Database Manager (DB Studio)",
      icon: "storage",
      category: "System",
    },
  ]);

  // Force-render trigger
  const [, setTick] = useState(0);
  const [resolvedNavigationIds, setResolvedNavigationIds] = useState<string[] | null>(null);
  const menuResolutionPromiseRef = useRef<Promise<void> | null>(null);
  const menuResolutionGenerationRef = useRef(0);

  const reloadResolvedMenus = useCallback(async () => {
    if (menuResolutionPromiseRef.current) return menuResolutionPromiseRef.current;

    if (!hasAuthSession()) {
      menuResolutionGenerationRef.current += 1;
      menuResolutionPromiseRef.current = null;
      setResolvedNavigationIds(null);
      return;
    }

    const requestGeneration = ++menuResolutionGenerationRef.current;
    setResolvedNavigationIds(null);
    const loadMenus = (async () => {
      try {
        const response = await apiFetchV1<any>("/menus/resolved");
        const resolvedMenus = Array.isArray(response)
          ? response
          : Array.isArray(response?.data)
            ? response.data
            : Array.isArray(response?.items)
              ? response.items
              : null;

        if (!resolvedMenus) return;
        if (requestGeneration !== menuResolutionGenerationRef.current) return;

        const allowedIds = new Set<string>();
        const dynamicWorkspaces: WorkspaceConfig[] = resolvedMenus.flatMap((menu: any) => {
          const route = String(menu?.route || "").replace(/^\/+/, "").trim();
          const menuId = String(menu?.id || "").replace(/^menu-/i, "").trim();
          const id = route || menuId;
          if (!id) return [];

          allowedIds.add(id);
          if (menuId) allowedIds.add(menuId);
          return [{
            id,
            label: String(menu?.title || menu?.label || id),
            icon: String(menu?.icon || "grid_view"),
            category: String(menu?.module || "Operations"),
          }];
        });

        setRegisteredWorkspaces(dynamicWorkspaces);
        setResolvedNavigationIds(Array.from(allowedIds));
        setTick((tick) => tick + 1);
        if (typeof window !== "undefined") window.dispatchEvent(new Event("resize"));
      } catch (err) {
        if (requestGeneration === menuResolutionGenerationRef.current) {
          console.warn("[MenuResolver] Failed to reload resolved menus", err);
        }
      }
    })();

    menuResolutionPromiseRef.current = loadMenus;
    try {
      await loadMenus;
    } finally {
      if (requestGeneration === menuResolutionGenerationRef.current) {
        menuResolutionPromiseRef.current = null;
      }
    }
  }, []);

  // Load preferences on startup & subscribe to live security / menu events
  useEffect(() => {
    restorePreferences();

    const handlePermissionsUpdated = () => {
      reloadResolvedMenus();
    };

    const handleActiveDocSet = (e: any) => {
      if (e?.detail) {
        setActiveDocument(e.detail);
      }
    };
    const handleActiveDocCleared = () => {
      setActiveDocument(null);
    };

    window.addEventListener("smriti_menu_permissions_updated", handlePermissionsUpdated);
    window.addEventListener("smriti_security_config_updated", handlePermissionsUpdated);
    window.addEventListener("smriti_active_document_set", handleActiveDocSet as EventListener);
    window.addEventListener("smriti_active_document_cleared", handleActiveDocCleared);
    const clearResolvedMenus = () => {
      menuResolutionGenerationRef.current += 1;
      menuResolutionPromiseRef.current = null;
      setResolvedNavigationIds(null);
    };
    window.addEventListener("smriti_auth_session_cleared", clearResolvedMenus);

    return () => {
      window.removeEventListener("smriti_menu_permissions_updated", handlePermissionsUpdated);
      window.removeEventListener("smriti_security_config_updated", handlePermissionsUpdated);
      window.removeEventListener("smriti_active_document_set", handleActiveDocSet as EventListener);
      window.removeEventListener("smriti_active_document_cleared", handleActiveDocCleared);
      window.removeEventListener("smriti_auth_session_cleared", clearResolvedMenus);
    };
  }, []);

  const setActiveDocument = useCallback((doc: ActiveDocumentContext | null) => {
    setActiveDocumentState(doc);
    if (doc) {
      setActiveSubmenuId(doc.activeActionId || "doc-overview");
      // Ensure the category containing the active workspace is expanded
      const targetWorkspace = doc.parentWorkspaceId || "billing-workspace";
      setRegisteredWorkspaces((workspaces) => {
        const wsConfig = workspaces.find((w) => w.id === targetWorkspace);
        if (wsConfig) {
          setPreferences((prev) => {
            if (prev.collapsedGroups.includes(wsConfig.category)) {
              const nextGroups = prev.collapsedGroups.filter((g) => g !== wsConfig.category);
              const updated = { ...prev, collapsedGroups: nextGroups };
              localStorage.setItem("smriti_layout_preferences", JSON.stringify(updated));
              return updated;
            }
            return prev;
          });
        }
        return workspaces;
      });
    } else {
      setActiveSubmenuId(null);
    }
  }, []);

  const getContextualSubmenu = useCallback((workspaceId?: string): ContextualMenuItem[] => {
    if (!activeDocument) return [];
    const parentWs = activeDocument.parentWorkspaceId || "billing-workspace";
    if (workspaceId && workspaceId !== parentWs && workspaceId !== "sales" && workspaceId !== "purchase") {
      return [];
    }
    return buildDocumentContextualSubmenu(
      activeDocument.documentId,
      activeDocument.transactionState,
      undefined,
      activeDocument.documentType,
    );
  }, [activeDocument]);

  const restorePreferences = async () => {
    const local = localStorage.getItem("smriti_layout_preferences");
    const localUxMode = (localStorage.getItem("smriti_ux_mode") as UXMode) || "regular";
    const loadedPrefs = local
      ? { ...DEFAULT_PREFERENCES, ...JSON.parse(local), uxMode: localUxMode }
      : { ...DEFAULT_PREFERENCES, uxMode: localUxMode };

    setPreferences(loadedPrefs);
    if (loadedPrefs.lastWorkspace && onTabChange) {
      onTabChange(loadedPrefs.lastWorkspace);
    }

    // Attempt to hydrate layout preferences from backend (only if authenticated)
    if (hasAuthSession()) {
      try {
        const serverPrefs = await apiFetchV1<any>("/layout/preferences");
        if (serverPrefs && typeof serverPrefs === "object") {
          const serverUxMode = (serverPrefs.uxMode || serverPrefs.ux_mode) as UXMode;
          const merged: LayoutPreferences = {
            ...loadedPrefs,
            ...serverPrefs,
            ...(serverUxMode ? { uxMode: serverUxMode } : {}),
          };
          setPreferences(merged);
          localStorage.setItem("smriti_layout_preferences", JSON.stringify(merged));
          if (merged.uxMode) {
            localStorage.setItem("smriti_ux_mode", merged.uxMode);
          }
        }
      } catch {
        // Offline fallback: retain local preferences
      }
    }

    // Centralized Menu Resolver: Fetch resolved navigation tree from backend (only if authenticated)
    await reloadResolvedMenus();
  };

  const savePreferences = async (customPrefs?: Partial<LayoutPreferences>) => {
    const updated = { ...preferences, ...customPrefs };
    setPreferences(updated);

    // Save to local storage
    localStorage.setItem("smriti_layout_preferences", JSON.stringify(updated));
    if (updated.uxMode) {
      localStorage.setItem("smriti_ux_mode", updated.uxMode);
    }
    if (typeof updated.isExpressMode === "boolean") {
      localStorage.setItem("smriti_express_mode", updated.isExpressMode ? "true" : "false");
    }

    // Map to backend structure (both camelCase and snake_case for maximum compatibility)
    const payload = {
      position: updated.position,
      collapsed: updated.collapsed,
      icon_only: updated.iconOnly,
      iconOnly: updated.iconOnly,
      sidebar_width: updated.sidebarWidth,
      sidebarWidth: updated.sidebarWidth,
      last_workspace: updated.lastWorkspace,
      lastWorkspace: updated.lastWorkspace,
      collapsed_groups: updated.collapsedGroups,
      collapsedGroups: updated.collapsedGroups,
      favorites: updated.favorites,
      uxMode: updated.uxMode,
      ux_mode: updated.uxMode,
    };

    try {
      await apiFetchV1("/layout/preferences", {
        method: "POST",
        body: JSON.stringify(payload),
      });
    } catch (e) {
      console.warn("Failed to sync preferences to server:", e);
    }
  };

  const setUxMode = (mode: UXMode) => {
    localStorage.setItem("smriti_ux_mode", mode);
    savePreferences({ uxMode: mode });
  };

  const toggleUxMode = () => {
    const nextMode: UXMode = preferences.uxMode === "classic" ? "regular" : "classic";
    setUxMode(nextMode);
  };

  const setExpressMode = (enabled: boolean) => {
    localStorage.setItem("smriti_express_mode", enabled ? "true" : "false");
    savePreferences({ isExpressMode: enabled });
  };

  const toggleExpressMode = () => {
    setExpressMode(!Boolean(preferences.isExpressMode));
  };

  const setLayout = (position: DockPosition) => {
    savePreferences({ position });
  };

  const getLayout = () => {
    return preferences;
  };

  useEffect(() => {
    if (initialUserId !== undefined) {
      setShellUserIdState(initialUserId?.trim() || "anonymous");
    }
  }, [initialUserId]);

  useEffect(() => {
    if (moduleManifestOverrides) {
      setManifestOverrides(moduleManifestOverrides);
    }
  }, [moduleManifestOverrides]);

  const setShellUserId = useCallback((userId: string | null) => {
    setShellUserIdState(userId?.trim() || "anonymous");
  }, []);

  const setActiveLayoutModuleId = useCallback((moduleId: string) => {
    if (moduleId) {
      setActiveLayoutModuleIdState(moduleId);
    }
  }, []);

  const setModuleManifest = useCallback(
    (moduleId: string, override: Partial<ModuleLayoutManifest>) => {
      setManifestOverrides((prev) => {
        const existing = prev[moduleId] ?? {};
        return {
          ...prev,
          [moduleId]: {
            ...existing,
            ...override,
            defaults: {
              ...(existing.defaults ?? {}),
              ...(override.defaults ?? {}),
            },
          } as Partial<ModuleLayoutManifest>,
        };
      });
    },
    [],
  );

  const getModuleManifest = useCallback(
    (moduleId: string = activeLayoutModuleId): ModuleLayoutManifest => {
      return getModuleLayoutManifest(moduleId, manifestOverrides);
    },
    [activeLayoutModuleId, manifestOverrides],
  );

  const getShellLayoutForModule = useCallback(
    (moduleId: string = activeLayoutModuleId): ShellLayoutState => {
      const manifest = getModuleManifest(moduleId);
      const key = buildShellLayoutStorageKey(shellUserId, shellDeviceId, moduleId);
      const cached = shellLayoutsByKey[key];
      if (cached) {
        return clampShellLayoutToManifest(cached, manifest);
      }
      return loadPersistedShellLayout(shellUserId, shellDeviceId, moduleId, manifest);
    },
    [activeLayoutModuleId, getModuleManifest, shellUserId, shellDeviceId, shellLayoutsByKey],
  );

  const setRegionState = useCallback(
    (region: ShellRegionName, nextState: Region3State, moduleId: string = activeLayoutModuleId) => {
      const manifest = getModuleManifest(moduleId);
      if (!isRegionAllowed(manifest, region)) {
        return;
      }
      const key = buildShellLayoutStorageKey(shellUserId, shellDeviceId, moduleId);
      setShellLayoutsByKey((prev) => {
        const current = prev[key]
          ? clampShellLayoutToManifest(prev[key], manifest)
          : loadPersistedShellLayout(shellUserId, shellDeviceId, moduleId, manifest);
        if (prev[key] && current[region] === nextState) return prev;
        const updated = savePersistedShellLayout(
          shellUserId,
          shellDeviceId,
          moduleId,
          { ...current, [region]: nextState },
          manifest,
        );
        return { ...prev, [key]: updated };
      });
      if (region === "sidebar") {
        const nextCollapsed = nextState !== "expanded";
        setPreferences((prev) => (prev.collapsed === nextCollapsed ? prev : { ...prev, collapsed: nextCollapsed }));
      }
    },
    [activeLayoutModuleId, getModuleManifest, shellUserId, shellDeviceId],
  );

  const cycleRegionState = useCallback(
    (region: ShellRegionName, moduleId: string = activeLayoutModuleId) => {
      const manifest = getModuleManifest(moduleId);
      if (!isRegionAllowed(manifest, region)) {
        return;
      }
      const key = buildShellLayoutStorageKey(shellUserId, shellDeviceId, moduleId);
      let nextSidebarCollapsed: boolean | null = null;
      setShellLayoutsByKey((prev) => {
        const current = prev[key]
          ? clampShellLayoutToManifest(prev[key], manifest)
          : loadPersistedShellLayout(shellUserId, shellDeviceId, moduleId, manifest);
        const nextState = getNextRegion3State(current[region]);
        if (region === "sidebar") {
          nextSidebarCollapsed = nextState !== "expanded";
        }
        const updated = savePersistedShellLayout(
          shellUserId,
          shellDeviceId,
          moduleId,
          { ...current, [region]: nextState },
          manifest,
        );
        return { ...prev, [key]: updated };
      });
      if (nextSidebarCollapsed !== null) {
        const collapsedVal = nextSidebarCollapsed;
        setPreferences((prev) => (prev.collapsed === collapsedVal ? prev : { ...prev, collapsed: collapsedVal }));
      }
    },
    [activeLayoutModuleId, getModuleManifest, shellUserId, shellDeviceId],
  );

  const setStatusStripState = useCallback(
    (nextState: StatusStripState, moduleId: string = activeLayoutModuleId) => {
      const manifest = getModuleManifest(moduleId);
      const key = buildShellLayoutStorageKey(shellUserId, shellDeviceId, moduleId);
      setShellLayoutsByKey((prev) => {
        const current = prev[key]
          ? clampShellLayoutToManifest(prev[key], manifest)
          : loadPersistedShellLayout(shellUserId, shellDeviceId, moduleId, manifest);
        if (prev[key] && current.statusStrip === nextState) return prev;
        const updated = savePersistedShellLayout(
          shellUserId,
          shellDeviceId,
          moduleId,
          { ...current, statusStrip: nextState },
          manifest,
        );
        return { ...prev, [key]: updated };
      });
    },
    [activeLayoutModuleId, getModuleManifest, shellUserId, shellDeviceId],
  );

  const toggleStatusStripState = useCallback(
    (moduleId: string = activeLayoutModuleId) => {
      const manifest = getModuleManifest(moduleId);
      const key = buildShellLayoutStorageKey(shellUserId, shellDeviceId, moduleId);
      setShellLayoutsByKey((prev) => {
        const current = prev[key]
          ? clampShellLayoutToManifest(prev[key], manifest)
          : loadPersistedShellLayout(shellUserId, shellDeviceId, moduleId, manifest);
        const currentStrip = current.statusStrip ?? manifest.defaults.statusStrip;
        const nextStrip: StatusStripState = currentStrip === "expanded" ? "collapsed" : "expanded";
        const updated = savePersistedShellLayout(
          shellUserId,
          shellDeviceId,
          moduleId,
          { ...current, statusStrip: nextStrip },
          manifest,
        );
        return { ...prev, [key]: updated };
      });
    },
    [activeLayoutModuleId, getModuleManifest, shellUserId, shellDeviceId],
  );

  const setFocusMode = useCallback(
    (enabled: boolean, moduleId: string = activeLayoutModuleId) => {
      const manifest = getModuleManifest(moduleId);
      const key = buildShellLayoutStorageKey(shellUserId, shellDeviceId, moduleId);
      let nextSidebarCollapsed: boolean | null = null;
      setShellLayoutsByKey((prev) => {
        const current = prev[key]
          ? clampShellLayoutToManifest(prev[key], manifest)
          : loadPersistedShellLayout(shellUserId, shellDeviceId, moduleId, manifest);
        if (enabled && !isShellFocusModeActive(current, manifest)) {
          focusSnapshotsRef.current[key] = current;
        }
        const nextLayout = applyFocusModeTransition(
          current,
          enabled,
          focusSnapshotsRef.current[key],
          manifest,
        );
        const updated = savePersistedShellLayout(shellUserId, shellDeviceId, moduleId, nextLayout, manifest);
        nextSidebarCollapsed = updated.sidebar !== "expanded";
        return { ...prev, [key]: updated };
      });
      if (nextSidebarCollapsed !== null) {
        const collapsedVal = nextSidebarCollapsed;
        setPreferences((prev) => (prev.collapsed === collapsedVal ? prev : { ...prev, collapsed: collapsedVal }));
      }
    },
    [activeLayoutModuleId, getModuleManifest, shellUserId, shellDeviceId],
  );

  const toggleFocusMode = useCallback(
    (moduleId: string = activeLayoutModuleId) => {
      const manifest = getModuleManifest(moduleId);
      const key = buildShellLayoutStorageKey(shellUserId, shellDeviceId, moduleId);
      let nextSidebarCollapsed: boolean | null = null;
      setShellLayoutsByKey((prev) => {
        const current = prev[key]
          ? clampShellLayoutToManifest(prev[key], manifest)
          : loadPersistedShellLayout(shellUserId, shellDeviceId, moduleId, manifest);
        const currentlyFocus = isShellFocusModeActive(current, manifest);
        if (!currentlyFocus) {
          focusSnapshotsRef.current[key] = current;
        }
        const nextLayout = applyFocusModeTransition(
          current,
          !currentlyFocus,
          focusSnapshotsRef.current[key],
          manifest,
        );
        const updated = savePersistedShellLayout(shellUserId, shellDeviceId, moduleId, nextLayout, manifest);
        nextSidebarCollapsed = updated.sidebar !== "expanded";
        return { ...prev, [key]: updated };
      });
      if (nextSidebarCollapsed !== null) {
        const collapsedVal = nextSidebarCollapsed;
        setPreferences((prev) => (prev.collapsed === collapsedVal ? prev : { ...prev, collapsed: collapsedVal }));
      }
    },
    [activeLayoutModuleId, getModuleManifest, shellUserId, shellDeviceId],
  );

  const toggleSidebar = () => {
    const manifest = getModuleManifest(activeLayoutModuleId);
    if (!isRegionAllowed(manifest, "sidebar")) {
      return;
    }
    const current = getShellLayoutForModule(activeLayoutModuleId);
    const nextSidebar: Region3State = current.sidebar === "expanded" ? "collapsed" : "expanded";
    setRegionState("sidebar", nextSidebar, activeLayoutModuleId);
    savePreferences({ collapsed: nextSidebar !== "expanded" });
  };

  const setCollapsed = (state: boolean) => {
    const manifest = getModuleManifest(activeLayoutModuleId);
    if (!isRegionAllowed(manifest, "sidebar")) {
      return;
    }
    setRegionState("sidebar", state ? "collapsed" : "expanded", activeLayoutModuleId);
    savePreferences({ collapsed: state });
  };

  const setIconOnly = (state: boolean) => {
    savePreferences({ iconOnly: state });
  };

  const setSidebarWidth = (width: number) => {
    savePreferences({ sidebarWidth: width });
  };

  const registerWorkspace = (
    id: string,
    label: string,
    icon: string,
    category: string,
  ) => {
    setRegisteredWorkspaces((prev) => {
      if (prev.some((w) => w.id === id)) return prev;
      return [...prev, { id, label, icon, category }];
    });
  };

  const refreshLayout = () => {
    setTick((t) => t + 1);
    // Dispatch resize event to trigger layout redraws for canvas / chart components
    window.dispatchEvent(new Event("resize"));
  };

  const toggleFavorite = (workspaceId: string) => {
    const favorites = preferences.favorites.includes(workspaceId)
      ? preferences.favorites.filter((id) => id !== workspaceId)
      : [...preferences.favorites, workspaceId];
    savePreferences({ favorites });
  };

  const toggleGroupCollapse = (groupId: string) => {
    const collapsedGroups = preferences.collapsedGroups.includes(groupId)
      ? preferences.collapsedGroups.filter((g) => g !== groupId)
      : [...preferences.collapsedGroups, groupId];
    savePreferences({ collapsedGroups });
  };

  const addToRecentlyUsed = (workspaceId: string) => {
    setRecentlyUsed((prev) => {
      const filtered = prev.filter((id) => id !== workspaceId);
      const updated = [workspaceId, ...filtered].slice(0, 5);
      if (typeof window !== "undefined") {
        window.localStorage.setItem("smriti_recently_used_workspaces", JSON.stringify(updated));
      }
      return updated;
    });
    // Save lastWorkspace
    if (preferences.lastWorkspace !== workspaceId) {
      savePreferences({ lastWorkspace: workspaceId });
    }
  };

  const currentShellLayout = getShellLayoutForModule(activeLayoutModuleId);
  const currentShellManifest = getModuleManifest(activeLayoutModuleId);
  const isFocusMode = isShellFocusModeActive(currentShellLayout, currentShellManifest);

  return (
    <LayoutStoreContext.Provider
      value={{
        preferences,
        recentlyUsed,
        registeredWorkspaces,
        resolvedNavigationIds,
        uxMode: preferences.uxMode || "regular",
        isExpressMode: Boolean(preferences.isExpressMode),
        shellLayout: currentShellLayout,
        shellUserId,
        shellDeviceId,
        activeLayoutModuleId,
        isFocusMode,
        setLayout,
        getLayout,
        toggleSidebar,
        setCollapsed,
        setIconOnly,
        setSidebarWidth,
        setUxMode,
        toggleUxMode,
        setExpressMode,
        toggleExpressMode,
        savePreferences,
        restorePreferences,
        registerWorkspace,
        refreshLayout,
        reloadResolvedMenus,
        toggleFavorite,
        toggleGroupCollapse,
        addToRecentlyUsed,
        setActiveDocument,
        setActiveSubmenuId,
        activeDocument,
        activeSubmenuId,
        getContextualSubmenu,
        setShellUserId,
        setActiveLayoutModuleId,
        setModuleManifest,
        getModuleManifest,
        getShellLayoutForModule,
        setRegionState,
        cycleRegionState,
        setStatusStripState,
        toggleStatusStripState,
        toggleFocusMode,
        setFocusMode,
      }}
    >
      {children}
    </LayoutStoreContext.Provider>
  );
};
