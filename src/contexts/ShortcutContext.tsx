/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.42.4
 * Created      : 2026-07-10
 * Modified     : 2026-09-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 */

import React, { createContext, useContext, useState, useEffect, useCallback } from "react";
import { useLayoutEngine } from "../layout_engine/layout_store.tsx";
import { useWorkspace } from "./WorkspaceContext.tsx";
import { useDrillDown } from "../components/drilldown/drilldown_store.tsx";

export interface ShortcutKeyConfig {
  key: string;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
}

/**
 * Minimal allowlist of global shell/palette chords permitted to fire even while focus
 * is inside an input/textarea/select (for example, `#directStockNo` barcode scan field).
 * Bare keys, function keys (F1-F12), and scanner HID digits+Enter are excluded.
 */
export const CHROME_INPUT_ALLOWLIST: readonly ShortcutKeyConfig[] = [
  { key: "b", ctrl: true, alt: false, shift: false, meta: false }, // Ctrl+B (toggle sidebar)
  { key: "h", ctrl: true, alt: false, shift: true, meta: false }, // Ctrl+Shift+H (toggle focus mode)
  { key: "m", ctrl: false, alt: true, shift: false, meta: false }, // Alt+M (sidebar alias)
  { key: "f", ctrl: false, alt: true, shift: false, meta: false }, // Alt+F (focus alias)
  { key: "escape", ctrl: false, alt: true, shift: false, meta: false }, // Alt+Escape (exit focus mode)
  { key: " ", ctrl: false, alt: true, shift: false, meta: false }, // Alt+Space (command palette)
];

function normalizeEventKey(rawKey: string): string {
  const lower = (rawKey || "").toLowerCase();
  if (lower === "spacebar" || lower === "space") return " ";
  return lower;
}

export function isAllowlistedChromeChord(e: KeyboardEvent): boolean {
  const normalizedKey = normalizeEventKey(e.key);
  const ctrlPressed = Boolean(e.ctrlKey || e.metaKey);
  const altPressed = Boolean(e.altKey);
  const shiftPressed = Boolean(e.shiftKey);

  return CHROME_INPUT_ALLOWLIST.some(
    (entry) =>
      normalizeEventKey(entry.key) === normalizedKey &&
      entry.ctrl === ctrlPressed &&
      entry.alt === altPressed &&
      entry.shift === shiftPressed,
  );
}

export interface KeyboardShortcut {
  id: string;
  name: string;
  description: string;
  defaultKey: ShortcutKeyConfig;
  currentKey: ShortcutKeyConfig;
  category: "Global" | "Navigation" | "Quick Access" | "Floating Window";
  roles: string[]; // Allowed roles (e.g. ['Admin', 'Cashier', 'Store Manager'])
  actionType: "tab" | "layout" | "search" | "workspace" | "palette";
  actionValue?: string;
}

interface ShortcutContextType {
  shortcuts: KeyboardShortcut[];
  activeRole: string;
  isAdmin: boolean;
  paletteOpen: boolean;
  setPaletteOpen: (open: boolean) => void;
  setActiveRole: (role: string) => void;
  setIsAdmin: (isAdmin: boolean) => void;
  updateShortcut: (id: string, newKey: ShortcutKeyConfig) => { success: boolean; conflictWith?: string };
  resetToDefaults: () => void;
  resetToOrgDefaults: () => void;
  saveAsOrgDefaults: () => void;
  orgDefaultsExist: boolean;
}

const DEFAULT_SHORTCUTS: KeyboardShortcut[] = [
  {
    id: "switch_company",
    name: "Switch Company / Tenant (Tally Alt+F3)",
    description: "Open company selector to switch active business database tenant",
    defaultKey: { key: "F3", ctrl: false, alt: true, shift: false, meta: false }, // Alt + F3
    currentKey: { key: "F3", ctrl: false, alt: true, shift: false, meta: false },
    category: "Global",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "palette"
  },
  {
    id: "open_palette",
    name: "Open Command Palette / Help",
    description: "Open the searchable command palette and keyboard shortcuts manager (Alt+Space or ?)",
    defaultKey: { key: " ", ctrl: false, alt: true, shift: false, meta: false }, // Alt + Space
    currentKey: { key: " ", ctrl: false, alt: true, shift: false, meta: false },
    category: "Global",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "palette"
  },
  {
    id: "f2_universal_lookup",
    name: "Universal Field Lookup [F2]",
    description: "Open the Universal Master Browse & Lookup Engine for the active field context",
    defaultKey: { key: "F2", ctrl: false, alt: false, shift: false, meta: false },
    currentKey: { key: "F2", ctrl: false, alt: false, shift: false, meta: false },
    category: "Global",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "search"
  },
  {
    id: "global_search",
    name: "Global Search",
    description: "Search across items, customers, invoices, and operations",
    defaultKey: { key: "/", ctrl: false, alt: true, shift: false, meta: false }, // Alt + /
    currentKey: { key: "/", ctrl: false, alt: true, shift: false, meta: false },
    category: "Global",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "search"
  },
  {
    id: "new_document",
    name: "New Sales Document",
    description: "Create a new sales order or document",
    defaultKey: { key: "n", ctrl: false, alt: true, shift: false, meta: false }, // Alt + N
    currentKey: { key: "n", ctrl: false, alt: true, shift: false, meta: false },
    category: "Quick Access",
    roles: ["Shop Owner", "Sales Executive", "Store Manager", "Franchise Owner", "Admin"],
    actionType: "tab",
    actionValue: "sales"
  },
  {
    id: "quick_customer",
    name: "Quick CRM / Customer",
    description: "Open CRM loyalty and customer registry",
    defaultKey: { key: "c", ctrl: false, alt: true, shift: false, meta: false }, // Alt + C
    currentKey: { key: "c", ctrl: false, alt: true, shift: false, meta: false },
    category: "Quick Access",
    roles: ["Shop Owner", "Cashier", "Sales Executive", "Store Manager", "Admin"],
    actionType: "tab",
    actionValue: "crm"
  },
  {
    id: "quick_product",
    name: "Quick Item Master / Product",
    description: "Open product list and variant manager",
    defaultKey: { key: "i", ctrl: false, alt: true, shift: false, meta: false }, // Alt + I
    currentKey: { key: "i", ctrl: false, alt: true, shift: false, meta: false },
    category: "Quick Access",
    roles: ["Shop Owner", "Warehouse Staff", "Purchase Executive", "Store Manager", "Admin"],
    actionType: "tab",
    actionValue: "item-master"
  },
  {
    id: "quick_sales_invoice",
    name: "Quick Sales Invoice",
    description: "Go straight to retail sales invoicing (POS)",
    defaultKey: { key: "s", ctrl: false, alt: true, shift: false, meta: false }, // Alt + S
    currentKey: { key: "s", ctrl: false, alt: true, shift: false, meta: false },
    category: "Quick Access",
    roles: ["Shop Owner", "Cashier", "Sales Executive", "Store Manager", "Franchise Owner", "Admin"],
    actionType: "tab",
    actionValue: "pos"
  },
  {
    id: "open_pos",
    name: "Open POS Terminal",
    description: "Launch the cashier point of sale terminal",
    defaultKey: { key: "p", ctrl: false, alt: true, shift: false, meta: false }, // Alt + P
    currentKey: { key: "p", ctrl: false, alt: true, shift: false, meta: false },
    category: "Navigation",
    roles: ["Shop Owner", "Cashier", "Store Manager", "Franchise Owner", "Admin"],
    actionType: "tab",
    actionValue: "pos"
  },
  {
    id: "open_dashboard",
    name: "Open Executive Dashboard",
    description: "Open SMRITI operational and inventory dashboard",
    defaultKey: { key: "d", ctrl: false, alt: true, shift: false, meta: false }, // Alt + D
    currentKey: { key: "d", ctrl: false, alt: true, shift: false, meta: false },
    category: "Navigation",
    roles: ["Shop Owner", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "tab",
    actionValue: "dashboard"
  },
  {
    id: "open_reports",
    name: "Open Reports",
    description: "Access operational reports and document designers",
    defaultKey: { key: "r", ctrl: false, alt: true, shift: false, meta: false }, // Alt + R
    currentKey: { key: "r", ctrl: false, alt: true, shift: false, meta: false },
    category: "Navigation",
    roles: ["Shop Owner", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "tab",
    actionValue: "report-designer"
  },
  {
    id: "open_settings",
    name: "Open Settings / POS Profiles",
    description: "Open user profile, terminal, and terminal configurations",
    defaultKey: { key: ",", ctrl: false, alt: true, shift: false, meta: false }, // Alt + ,
    currentKey: { key: ",", ctrl: false, alt: true, shift: false, meta: false },
    category: "Navigation",
    roles: ["Shop Owner", "Store Manager", "Admin"],
    actionType: "tab",
    actionValue: "profiles"
  },
  {
    id: "system_parameters",
    name: "System Parameters Studio",
    description: "Configure 828 architectural system switches and blueprint profiles",
    defaultKey: { key: "y", ctrl: false, alt: true, shift: false, meta: false }, // Alt + Y
    currentKey: { key: "y", ctrl: false, alt: true, shift: false, meta: false },
    category: "Navigation",
    roles: ["Shop Owner", "Store Manager", "Admin"],
    actionType: "tab",
    actionValue: "system-parameters"
  },
  {
    id: "open_notifications",
    name: "Open Notification Logs",
    description: "Inspect operational and audit notifications",
    defaultKey: { key: "b", ctrl: false, alt: true, shift: false, meta: false }, // Alt + B
    currentKey: { key: "b", ctrl: false, alt: true, shift: false, meta: false },
    category: "Navigation",
    roles: ["Shop Owner", "Store Manager", "Branch Manager", "Admin"],
    actionType: "tab",
    actionValue: "audit-logs"
  },
  {
    id: "ai_assistant",
    name: "Open SMRITI Gyan Kendra",
    description: "Access smart interactive help and documentation center (Gyan Kendra)",
    defaultKey: { key: "a", ctrl: false, alt: true, shift: false, meta: false }, // Alt + A
    currentKey: { key: "a", ctrl: false, alt: true, shift: false, meta: false },
    category: "Global",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "tab",
    actionValue: "about-smriti"
  },
  {
    id: "toggle_sidebar_ctrl_b",
    name: "Toggle Navigation Sidebar (Ctrl+B)",
    description: "Expand, collapse, or reveal the primary SMRITI navigation rail even during barcode entry",
    defaultKey: { key: "b", ctrl: true, alt: false, shift: false, meta: false }, // Ctrl + B
    currentKey: { key: "b", ctrl: true, alt: false, shift: false, meta: false },
    category: "Navigation",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "layout",
    actionValue: "sidebar"
  },
  {
    id: "toggle_sidebar",
    name: "Toggle Navigation Sidebar",
    description: "Expand or collapse the primary SMRITI operations rail",
    defaultKey: { key: "m", ctrl: false, alt: true, shift: false, meta: false }, // Alt + M
    currentKey: { key: "m", ctrl: false, alt: true, shift: false, meta: false },
    category: "Global",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "layout",
    actionValue: "sidebar"
  },
  {
    id: "toggle_focus_ctrl_shift_h",
    name: "Toggle Focus Mode (Ctrl+Shift+H)",
    description: "Hide or restore surrounding header, sidebar, and bottom bar without interrupting scan focus",
    defaultKey: { key: "h", ctrl: true, alt: false, shift: true, meta: false }, // Ctrl + Shift + H
    currentKey: { key: "h", ctrl: true, alt: false, shift: true, meta: false },
    category: "Global",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "layout",
    actionValue: "focus"
  },
  {
    id: "toggle_focus",
    name: "Toggle Focus Mode",
    description: "Collapse all system framing elements for a full-screen focus workflow",
    defaultKey: { key: "f", ctrl: false, alt: true, shift: false, meta: false }, // Alt + F
    currentKey: { key: "f", ctrl: false, alt: true, shift: false, meta: false },
    category: "Global",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "layout",
    actionValue: "focus"
  },
  {
    id: "exit_focus_alt_escape",
    name: "Exit Focus Mode (Alt+Esc)",
    description: "Restore shell regions when full-screen focus mode is active",
    defaultKey: { key: "Escape", ctrl: false, alt: true, shift: false, meta: false }, // Alt + Escape
    currentKey: { key: "Escape", ctrl: false, alt: true, shift: false, meta: false },
    category: "Global",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "layout",
    actionValue: "exit_focus"
  },
  {
    id: "workspace_manager",
    name: "Open Workspace Manager",
    description: "Centralized workspace and master data manager",
    defaultKey: { key: "w", ctrl: false, alt: true, shift: false, meta: false }, // Alt + W
    currentKey: { key: "w", ctrl: false, alt: true, shift: false, meta: false },
    category: "Navigation",
    roles: ["Shop Owner", "Store Manager", "Admin"],
    actionType: "tab",
    actionValue: "masters"
  },
  {
    id: "win_maximize",
    name: "Maximize/Restore Active Window",
    description: "Toggle maximize or restore state for currently active floating workspace window",
    defaultKey: { key: "x", ctrl: false, alt: true, shift: false, meta: false }, // Alt + X
    currentKey: { key: "x", ctrl: false, alt: true, shift: false, meta: false },
    category: "Floating Window",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "workspace",
    actionValue: "maximize"
  },
  {
    id: "win_close",
    name: "Close Active Window",
    description: "Close the currently active floating workspace window",
    defaultKey: { key: "q", ctrl: false, alt: true, shift: false, meta: false }, // Alt + Q
    currentKey: { key: "q", ctrl: false, alt: true, shift: false, meta: false },
    category: "Floating Window",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "workspace",
    actionValue: "close"
  },
  {
    id: "win_minimize",
    name: "Minimize Active Window",
    description: "Minimize the currently active floating workspace window",
    defaultKey: { key: "h", ctrl: false, alt: true, shift: false, meta: false }, // Alt + H
    currentKey: { key: "h", ctrl: false, alt: true, shift: false, meta: false },
    category: "Floating Window",
    roles: ["Shop Owner", "Cashier", "Warehouse Staff", "Purchase Executive", "Sales Executive", "Store Manager", "Branch Manager", "Distributor", "Franchise Owner", "Accountant (Operational)", "Admin"],
    actionType: "workspace",
    actionValue: "minimize"
  }
];

const ShortcutContext = createContext<ShortcutContextType | undefined>(undefined);

export const ShortcutProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { addToRecentlyUsed, toggleSidebar } = useLayoutEngine();
  const { toggleFocusMode, setFocusMode, activeWindowId, floatingWindows, closeWindow, maximizeWindow, restoreWindow, minimizeWindow } = useWorkspace();
  const { setSearchOpen } = useDrillDown();

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(() => {
    return localStorage.getItem("smriti_shortcuts_is_admin") === "true";
  });

  const [activeRole, setActiveRole] = useState(() => {
    return localStorage.getItem("smriti_shortcuts_active_role") || "Admin";
  });

  const mergeWithDefaults = (savedList: KeyboardShortcut[]): KeyboardShortcut[] => {
    const existingIds = new Set(savedList.map((s) => s.id));
    const missingDefaults = DEFAULT_SHORTCUTS.filter((ds) => !existingIds.has(ds.id)).map((ds) => ({
      ...ds,
      defaultKey: { ...ds.defaultKey },
      currentKey: { ...ds.currentKey },
    }));
    return [...savedList, ...missingDefaults];
  };

  const [shortcuts, setShortcuts] = useState<KeyboardShortcut[]>(() => {
    const saved = localStorage.getItem("smriti_custom_shortcuts");
    if (saved) {
      try {
        return mergeWithDefaults(JSON.parse(saved));
      } catch (e) {
        console.error("Failed to parse custom shortcuts", e);
      }
    }
    // Try Org Defaults if present
    const orgSaved = localStorage.getItem("smriti_org_shortcuts");
    if (orgSaved) {
      try {
        return mergeWithDefaults(JSON.parse(orgSaved));
      } catch (e) {
        console.error("Failed to parse org shortcuts", e);
      }
    }
    return JSON.parse(JSON.stringify(DEFAULT_SHORTCUTS));
  });

  const [orgDefaultsExist, setOrgDefaultsExist] = useState(() => {
    return !!localStorage.getItem("smriti_org_shortcuts");
  });

  useEffect(() => {
    localStorage.setItem("smriti_shortcuts_is_admin", String(isAdmin));
  }, [isAdmin]);

  useEffect(() => {
    localStorage.setItem("smriti_shortcuts_active_role", activeRole);
  }, [activeRole]);

  // Save changes
  const persistShortcuts = (updated: KeyboardShortcut[]) => {
    setShortcuts(updated);
    localStorage.setItem("smriti_custom_shortcuts", JSON.stringify(updated));
  };

  // Helper to format key combo to match
  const matchesKeyConfig = (e: KeyboardEvent, config: ShortcutKeyConfig): boolean => {
    const keyMatch = normalizeEventKey(e.key) === normalizeEventKey(config.key);
    const ctrlMatch = Boolean(e.ctrlKey || e.metaKey) === config.ctrl;
    const altMatch = e.altKey === config.alt;
    const shiftMatch = e.shiftKey === config.shift;
    return keyMatch && ctrlMatch && altMatch && shiftMatch;
  };

  const executeAction = useCallback((shortcut: KeyboardShortcut) => {
    // Check role restriction (case-insensitive)
    const normalizedActiveRole = activeRole.trim().toLowerCase();
    const roleAuthorized = shortcut.roles.some((r) => r.trim().toLowerCase() === normalizedActiveRole);
    if (!roleAuthorized) {
      console.warn(`Action restricted. Current Role: ${activeRole}, Required Roles:`, shortcut.roles);
      return;
    }

    switch (shortcut.actionType) {
      case "palette":
        setPaletteOpen((prev) => !prev);
        break;
      case "search":
        setSearchOpen(true);
        break;
      case "tab":
        if (shortcut.actionValue) {
          addToRecentlyUsed(shortcut.actionValue);
        }
        break;
      case "layout":
        if (shortcut.actionValue === "sidebar") {
          toggleSidebar();
        } else if (shortcut.actionValue === "focus") {
          toggleFocusMode();
        } else if (shortcut.actionValue === "exit_focus") {
          setFocusMode(false);
        }
        break;
      case "workspace":
        if (!activeWindowId) break;
        const targetWindow = floatingWindows.find((w) => w.id === activeWindowId);
        if (!targetWindow) break;
        
        if (shortcut.actionValue === "close") {
          closeWindow(activeWindowId);
        } else if (shortcut.actionValue === "maximize") {
          if (targetWindow.isMaximized) {
            restoreWindow(activeWindowId);
          } else {
            maximizeWindow(activeWindowId);
          }
        } else if (shortcut.actionValue === "minimize") {
          minimizeWindow(activeWindowId);
        }
        break;
      default:
        break;
    }
  }, [activeRole, activeWindowId, floatingWindows, closeWindow, maximizeWindow, restoreWindow, minimizeWindow, toggleSidebar, toggleFocusMode, setFocusMode, addToRecentlyUsed, setSearchOpen]);

  // Central Event Listener (capture phase so allowlisted shell chords beat input propagation without losing focus)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditableTarget =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        Boolean(target?.isContentEditable);

      const allowlistedInInput = isAllowlistedChromeChord(e);

      // Intercept allowlisted shell/chrome chords even when focus sits in a scan/form input,
      // while blocking bare keys, function keys (F1-F12), and barcode scanner HID digits+Enter.
      if (isEditableTarget && !allowlistedInInput) {
        return;
      }

      // Single-key '?' opens/toggles shortcut cheat-sheet palette safely outside text entry
      if (e.key === "?" && !e.ctrlKey && !e.altKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        setPaletteOpen((prev) => !prev);
        return;
      }

      // Find the matched shortcut
      const matched = shortcuts.find((shortcut) => matchesKeyConfig(e, shortcut.currentKey));
      if (matched) {
        e.preventDefault();
        e.stopPropagation();
        executeAction(matched);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [shortcuts, executeAction]);

  // Check for conflicts
  const checkConflict = (config: ShortcutKeyConfig, excludeId: string): string | null => {
    const targetKey = config.key.toLowerCase();
    const matched = shortcuts.find(
      (s) =>
        s.id !== excludeId &&
        s.currentKey.key.toLowerCase() === targetKey &&
        s.currentKey.ctrl === config.ctrl &&
        s.currentKey.alt === config.alt &&
        s.currentKey.shift === config.shift &&
        s.currentKey.meta === config.meta
    );
    return matched ? matched.name : null;
  };

  // Update a single shortcut configuration
  const updateShortcut = (id: string, newKey: ShortcutKeyConfig) => {
    const conflict = checkConflict(newKey, id);
    if (conflict) {
      return { success: false, conflictWith: conflict };
    }

    const updated = shortcuts.map((s) => {
      if (s.id === id) {
        return { ...s, currentKey: newKey };
      }
      return s;
    });

    persistShortcuts(updated);
    return { success: true };
  };

  const resetToDefaults = () => {
    const reset = DEFAULT_SHORTCUTS.map((ds) => {
      // Retain custom assignments from DB / Org if needed, but here we reset fully
      return { ...ds };
    });
    persistShortcuts(reset);
  };

  const saveAsOrgDefaults = () => {
    if (!isAdmin) return;
    localStorage.setItem("smriti_org_shortcuts", JSON.stringify(shortcuts));
    setOrgDefaultsExist(true);
  };

  const resetToOrgDefaults = () => {
    const orgSaved = localStorage.getItem("smriti_org_shortcuts");
    if (orgSaved) {
      try {
        const parsed = JSON.parse(orgSaved);
        persistShortcuts(parsed);
      } catch (e) {
        console.error("Org defaults corrupt", e);
      }
    }
  };

  return (
    <ShortcutContext.Provider
      value={{
        shortcuts,
        activeRole,
        isAdmin,
        paletteOpen,
        setPaletteOpen,
        setActiveRole,
        setIsAdmin,
        updateShortcut,
        resetToDefaults,
        resetToOrgDefaults,
        saveAsOrgDefaults,
        orgDefaultsExist
      }}
    >
      {children}
    </ShortcutContext.Provider>
  );
};

export const useShortcuts = () => {
  const context = useContext(ShortcutContext);
  if (!context) {
    throw new Error("useShortcuts must be used within a ShortcutProvider");
  }
  return context;
};

export const useOptionalShortcuts = (): ShortcutContextType | null => {
  return useContext(ShortcutContext) ?? null;
};
