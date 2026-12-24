/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.3.0
 * Created      : 2026-08-16
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Global Shell Header (Progressive Disclosure Top-Bar Architecture)
 */

import React, { useState, useCallback, useEffect, useMemo } from "react";
import {
  Menu,
  PanelLeftOpen,
  PanelLeftClose,
  Moon,
  Sun,
  Maximize2,
  Minimize2,
  Keyboard,
  Bell,
  ChevronDown,
  Check,
  UserCircle,
  Compass,
  Settings,
  SlidersHorizontal,
  Info,
  LogOut,
  ChevronUp,
} from "lucide-react";
import { useDrillDown } from "../drilldown/drilldown_store.tsx";
import { CompanySelector } from "../layout/CompanySelector.tsx";
import {
  EnterpriseMenuBar,
  ENTERPRISE_MENU_ITEMS,
  flattenMenuSearchCatalog,
  type MenuItemDef,
} from "./EnterpriseMenuBar.tsx";
import { TopBarCommandSearch, type CommandSearchEntry } from "./TopBarCommandSearch.tsx";
import { AboutSystemInfoModal } from "./AboutSystemInfoModal.tsx";
import { filterNavigationTree } from "./navigationAccess.ts";
import { useTheme } from "../../contexts/ThemeContext.tsx";
import { useLayoutEngine, type Region3State } from "../../layout_engine/layout_store.tsx";
import { UxSwitcherModal } from "./UxSwitcherModal.tsx";
import { useOptionalNotifications } from "../../notifications/notification_store.tsx";
import { useOptionalShortcuts } from "../../contexts/ShortcutContext.tsx";

export { ENTERPRISE_MENU_ITEMS, type MenuItemDef };

interface GlobalHeaderProps {
  activeModuleTitle: string;
  activeModuleId: string;
  onNavigateHome: () => void;
  onNavigateBack?: () => void;
  canNavigateBack?: boolean;
  onToggleNavRail: () => void;
  isNavRailCollapsed: boolean;
  showNavigationToggle?: boolean;
  isMobileViewport?: boolean;
  isMobileNavOpen?: boolean;
  isFocusMode: boolean;
  onToggleFocusMode: () => void;
  onSelectModule?: (moduleId: string) => void;
  onLogout?: () => void;
  userRole?: string;
  userName?: string;
  topBarState?: Region3State;
  onToggleTopBar?: () => void;
  isTopBarLocked?: boolean;
  isFocusLocked?: boolean;
}

export const GlobalHeader: React.FC<GlobalHeaderProps> = ({
  activeModuleId,
  onNavigateHome,
  onToggleNavRail,
  isNavRailCollapsed,
  showNavigationToggle = false,
  isMobileViewport = false,
  isMobileNavOpen = false,
  isFocusMode,
  onToggleFocusMode,
  onSelectModule,
  onLogout,
  userRole,
  userName,
  topBarState = "expanded",
  onToggleTopBar,
  isTopBarLocked = false,
  isFocusLocked = false,
}) => {
  const { setSearchOpen } = useDrillDown();
  const { theme, toggleTheme, activePreset, setPreset, presets } = useTheme();
  const { uxMode, resolvedNavigationIds } = useLayoutEngine();
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useOptionalNotifications();
  const shortcutCtx = useOptionalShortcuts();
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isUxModalOpen, setIsUxModalOpen] = useState(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState(false);

  const normalizedRole = (userRole || "").trim().toUpperCase();
  const isCashier = normalizedRole === "CASHIER";
  const canManageAdminSettings = [
    "MANAGER",
    "STORE_MANAGER",
    "BRANCH_ADMIN",
    "ADMIN",
    "SYSADMIN",
    "SYSTEM ADMIN",
  ].includes(normalizedRole);
  const displayUserName = userName?.trim() || "Account";
  const displayUserRole = userRole?.trim() || "Signed in";
  const closeUxModal = useCallback(() => setIsUxModalOpen(false), []);
  const isCompactTopBar = topBarState === "collapsed";

  useEffect(() => {
    const onOpenAbout = () => setIsAboutModalOpen(true);
    window.addEventListener("smriti_open_about_modal", onOpenAbout);
    return () => window.removeEventListener("smriti_open_about_modal", onOpenAbout);
  }, []);

  const searchEntries = useMemo<CommandSearchEntry[]>(() => {
    const visibleTree = filterNavigationTree(ENTERPRISE_MENU_ITEMS, resolvedNavigationIds);
    return flattenMenuSearchCatalog(visibleTree);
  }, [resolvedNavigationIds]);

  const handleSelectCommandEntry = useCallback(
    (entry: CommandSearchEntry) => {
      if (entry.actionId === "open-about-modal") {
        setIsAboutModalOpen(true);
        return;
      }
      if (entry.actionId === "open-shortcuts") {
        shortcutCtx?.setPaletteOpen(true);
        return;
      }
      if (entry.actionId === "open-f9-dashboard") {
        if (typeof window !== "undefined") {
          window.dispatchEvent(new CustomEvent("smriti_open_f9_dashboard"));
        }
        return;
      }
      if (entry.moduleId === "dashboard" || entry.moduleId === "launchpad") {
        onNavigateHome();
        return;
      }
      if (entry.moduleId && onSelectModule) {
        onSelectModule(entry.moduleId);
      }
    },
    [onNavigateHome, onSelectModule, shortcutCtx],
  );

  return (
    <header
      data-topbar-state={topBarState}
      aria-hidden={isMobileViewport && isMobileNavOpen ? true : undefined}
      className={`bg-theme-primary-active text-white ${
        isCompactTopBar ? "h-9" : "h-12"
      } px-3 flex items-center justify-between gap-2 border-b border-white/15 select-none shadow-sm z-30 relative shrink-0 transition-[height] duration-150 motion-reduce:transition-none motion-reduce:duration-0 ${
        isMobileViewport && isMobileNavOpen ? "pointer-events-none" : ""
      }`}
    >
      {/* Left Brand Mark */}
      <div className="flex items-center gap-2 shrink-0">
        {showNavigationToggle && (
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onToggleNavRail}
            title={
              isMobileViewport
                ? isMobileNavOpen
                  ? "Close navigation menu"
                  : "Open navigation menu"
                : isNavRailCollapsed
                ? "Expand Navigation Rail"
                : "Collapse Navigation Rail"
            }
            aria-label={
              isMobileViewport
                ? isMobileNavOpen
                  ? "Close navigation menu"
                  : "Open navigation menu"
                : isNavRailCollapsed
                ? "Expand navigation rail"
                : "Collapse navigation rail"
            }
            aria-controls="workspace-navigation"
            aria-expanded={isMobileViewport ? isMobileNavOpen : !isNavRailCollapsed}
            className="p-1.5 hover:bg-white/15 rounded-md transition-colors text-white shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            {isMobileViewport ? (
              <Menu size={18} />
            ) : isNavRailCollapsed ? (
              <PanelLeftOpen size={18} />
            ) : (
              <PanelLeftClose size={18} />
            )}
          </button>
        )}

        <button
          type="button"
          onClick={onNavigateHome}
          aria-label="Go to Home Summary"
          title="Go to Home Summary (Alt+D)"
          className="flex items-center gap-2 px-1.5 py-1 hover:bg-white/12 rounded-md transition-colors text-left shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 cursor-pointer"
        >
          <div className="w-7 h-7 bg-white text-theme-primary-active font-black text-xs flex items-center justify-center rounded-md tracking-tighter shadow-xs">
            S
          </div>
          <div className="hidden sm:block leading-none pr-1 border-r border-white/20">
            <span className="font-bold text-sm tracking-wide block">Smriti</span>
            <span className="text-[9px] text-blue-200 tracking-wider font-medium">Retail OS</span>
          </div>
        </button>
      </div>

      {/* Primary Progressive Disclosure Top Navigation Bar (6–8 Core Modules) */}
      <EnterpriseMenuBar
        activeModuleId={activeModuleId}
        onNavigateHome={onNavigateHome}
        onSelectModule={onSelectModule}
        onOpenAboutModal={() => setIsAboutModalOpen(true)}
        onOpenShortcuts={() => shortcutCtx?.setPaletteOpen(true)}
        resolvedNavigationIds={resolvedNavigationIds}
      />

      {/* Right Side: Global Command Search (Ctrl+K) + Compact User/Status Controls */}
      <div className="flex items-center gap-2 shrink-0">
        <div className="hidden sm:block">
          <TopBarCommandSearch
            entries={searchEntries}
            onSelectEntry={handleSelectCommandEntry}
            onOpenRecordSearch={() => setSearchOpen(true)}
          />
        </div>

        <CompanySelector />

        {/* Notifications Bell */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setIsNotificationsOpen(!isNotificationsOpen);
              setIsUserMenuOpen(false);
            }}
            aria-label={`Session activity${unreadCount > 0 ? `, ${unreadCount} unread` : ""}`}
            aria-expanded={isNotificationsOpen}
            aria-haspopup="dialog"
            title="Notifications"
            className="p-1.5 hover:bg-white/15 rounded-md transition-colors text-white/85 hover:text-white relative cursor-pointer"
          >
            <Bell size={16} />
            {unreadCount > 0 && (
              <span className="absolute top-0.5 right-0.5 bg-rose-500 text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center border border-white/30">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            )}
          </button>

          {isNotificationsOpen && (
            <div
              role="dialog"
              aria-label="Activity in this session"
              className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1rem)] bg-theme-surface-1 text-theme-body rounded-xl shadow-xl border border-theme-border py-2 z-50 overflow-hidden"
            >
              <div className="px-4 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950/60">
                <span className="font-semibold text-xs text-[#0f2b63] dark:text-blue-300">Activity in this session</span>
                {unreadCount > 0 && (
                  <span className="text-[10px] bg-[#0f2b63] text-white px-2 py-0.5 rounded-full font-bold">
                    {unreadCount} unread
                  </span>
                )}
              </div>
              <div className="max-h-64 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-slate-500">No activity in this session.</p>
                ) : (
                  notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => markAsRead(n.id)}
                      aria-label={`${n.read ? "" : "Unread: "}${n.title}. ${n.message}`}
                      className={`w-full text-left px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800 border-b border-slate-100 dark:border-slate-800 transition-colors ${
                        n.read ? "" : "bg-blue-50/60 dark:bg-blue-950/30"
                      }`}
                    >
                      <span className="flex items-center justify-between gap-3 text-xs font-semibold">
                        <span className="truncate">{n.title}</span>
                        <span className="shrink-0 text-[10px] font-normal text-slate-400">
                          {n.timestamp.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}
                        </span>
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                        {n.message}
                      </span>
                    </button>
                  ))
                )}
              </div>
              <div className="px-4 py-1.5 bg-slate-50 dark:bg-slate-950/60 text-center border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    markAllAsRead();
                    setIsNotificationsOpen(false);
                  }}
                  disabled={unreadCount === 0}
                  className="text-xs font-medium text-[#0f2b63] dark:text-blue-400 hover:underline disabled:opacity-50"
                >
                  Mark all as read
                </button>
              </div>
            </div>
          )}
        </div>

        {/* User Account Dropdown (Holds Secondary Utilities: Company Switcher, Theme, Focus, Setup, About, Logout) */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setIsUserMenuOpen(!isUserMenuOpen);
              setIsNotificationsOpen(false);
            }}
            aria-label={`Open account menu for ${displayUserName}`}
            aria-expanded={isUserMenuOpen}
            aria-haspopup="dialog"
            className="flex items-center gap-1.5 px-2 py-1 bg-white/10 hover:bg-white/20 rounded-full border border-white/15 transition-colors text-left cursor-pointer"
          >
            <div className="w-6 h-6 rounded-full bg-emerald-300 text-emerald-950 font-bold text-[10px] flex items-center justify-center shadow-xs">
              {displayUserName.slice(0, 2).toUpperCase()}
            </div>
            <span className="hidden md:inline text-xs font-semibold max-w-[110px] truncate">
              {displayUserName}
            </span>
            <ChevronDown size={13} className="text-white/80" />
          </button>

          {isUserMenuOpen && (
            <div
              role="dialog"
              aria-label="Account options"
              className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-1rem)] bg-theme-surface-1 text-theme-body rounded-xl shadow-2xl border border-theme-border py-2 z-50 overflow-hidden"
            >
              <div className="px-4 py-2.5 bg-theme-surface-2 border-b border-theme-divider flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-sm text-theme-primary truncate">{displayUserName}</div>
                  <div className="text-[11px] text-theme-muted">{displayUserRole}</div>
                </div>
                <button
                  type="button"
                  onClick={toggleTheme}
                  title="Toggle Light/Dark Mode"
                  className="p-1.5 rounded-lg border border-theme-border hover:bg-theme-surface-hover cursor-pointer"
                >
                  {theme === "dark" ? <Moon size={14} /> : <Sun size={14} />}
                </button>
              </div>

              {/* Theme Preset Picker */}
              <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800">
                <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold mb-1">
                  Theme Preset
                </div>
                <div className="space-y-0.5">
                  {presets.map((p) => {
                    const isAct = p.id === activePreset.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setPreset(p.id)}
                        className={`w-full text-left px-2 py-1 rounded-md text-[11px] flex items-center justify-between transition-colors cursor-pointer ${
                          isAct
                            ? "bg-[#0f2b63] text-white font-semibold"
                            : "text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span className="w-2.5 h-2.5 rounded-full border border-white/20 shrink-0" style={{ background: p.swatchAccent }} />
                          <span className="truncate">{p.label}</span>
                        </div>
                        {isAct && <Check size={14} />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="py-1">
                {!isFocusLocked && (
                  <button
                    type="button"
                    data-shell-toggle="focus"
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      onToggleFocusMode();
                    }}
                    className="w-full px-4 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    {isFocusMode ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                    <span>{isFocusMode ? "Exit Full Screen" : "Full Screen Focus Mode"}</span>
                  </button>
                )}

                {shortcutCtx && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      shortcutCtx.setPaletteOpen(true);
                    }}
                    className="w-full px-4 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Keyboard size={14} />
                    <span>Keyboard Shortcuts (?)</span>
                  </button>
                )}

                {!isCashier && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsUserMenuOpen(false);
                      setIsUxModalOpen(true);
                    }}
                    className="w-full px-4 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <Compass size={14} />
                    <span>Workspace Style ({uxMode === "regular" ? "Regular" : "Classic"})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onSelectModule?.("user-profile");
                    setIsUserMenuOpen(false);
                  }}
                  className="w-full px-4 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <UserCircle size={14} />
                  <span>My Profile</span>
                </button>

                {canManageAdminSettings && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectModule?.("profiles");
                        setIsUserMenuOpen(false);
                      }}
                      className="w-full px-4 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                    >
                      <Settings size={14} />
                      <span>Store &amp; Terminal Settings</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectModule?.("system-parameters");
                        setIsUserMenuOpen(false);
                      }}
                      className="w-full px-4 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                    >
                      <SlidersHorizontal size={14} />
                      <span>System Parameters</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setIsUserMenuOpen(false);
                    setIsAboutModalOpen(true);
                  }}
                  className="w-full px-4 py-2 text-left text-xs hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <Info size={14} />
                  <span>About / System Info</span>
                </button>

                {onLogout && (
                  <div className="pt-1 mt-1 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full px-4 py-2 text-left text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut size={14} />
                      <span>Log Out Session</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Subtle Top Bar Compact Toggle (Preserves 3-state header collapse ergonomics) */}
        {onToggleTopBar && !isTopBarLocked && (
          <button
            type="button"
            data-shell-toggle="topBar"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onToggleTopBar}
            aria-controls="workspace-top-bar"
            aria-expanded={topBarState === "expanded"}
            aria-label={
              topBarState === "expanded"
                ? "Collapse header bar"
                : topBarState === "collapsed"
                ? "Hide header bar"
                : "Expand header bar"
            }
            title={
              topBarState === "expanded"
                ? "Collapse header bar"
                : topBarState === "collapsed"
                ? "Hide header bar"
                : "Expand header bar"
            }
            className="hidden md:flex p-1 hover:bg-white/15 rounded-md transition-colors text-white/70 hover:text-white items-center cursor-pointer"
          >
            {isCompactTopBar ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
          </button>
        )}
      </div>

      {/* Modals */}
      <UxSwitcherModal isOpen={isUxModalOpen} onClose={closeUxModal} />
      <AboutSystemInfoModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
        onOpenFullReference={() => onSelectModule?.("about-smriti")}
        userName={displayUserName}
        userRole={displayUserRole}
      />
    </header>
  );
};
