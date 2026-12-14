/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.1
 * Created      : 2026-08-16
 * Modified     : 2026-10-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Global Shell Header (Classic Enterprise ERP Menu & Regular Search)
 */

import React, { useState, useCallback } from 'react';
import {
  Menu,
  PanelLeftOpen,
  PanelLeftClose,
  Home,
  LayoutGrid,
  ArrowLeft,
  Search,
  Laptop,
  Monitor,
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
} from 'lucide-react';
import { useActiveField } from '../../context/ActiveFieldContext.tsx';
import { useDrillDown } from '../drilldown/drilldown_store.tsx';
import { CompanySelector } from '../layout/CompanySelector.tsx';
import { Breadcrumb } from '../../navigation/breadcrumb/index.ts';
import { EnterpriseMenuBar, ENTERPRISE_MENU_ITEMS, type MenuItemDef } from './EnterpriseMenuBar.tsx';
import { useTheme } from '../../contexts/ThemeContext.tsx';
import { useLayoutEngine, type Region3State } from '../../layout_engine/layout_store.tsx';
import { UxSwitcherModal } from './UxSwitcherModal.tsx';
import { useOptionalNotifications } from '../../notifications/notification_store.tsx';
import { useOptionalShortcuts } from '../../contexts/ShortcutContext.tsx';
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
  activeModuleTitle,
  activeModuleId,
  onNavigateHome,
  onNavigateBack,
  canNavigateBack = false,
  onToggleNavRail,
  isNavRailCollapsed,
  showNavigationToggle = true,
  isMobileViewport = false,
  isMobileNavOpen = false,
  isFocusMode,
  onToggleFocusMode,
  onSelectModule,
  onLogout,
  userRole,
  userName,
  topBarState = 'expanded',
  onToggleTopBar,
  isTopBarLocked = false,
  isFocusLocked = false,
}) => {
  const { category: activeCategory, fieldLabel } = useActiveField();
  const { setSearchOpen } = useDrillDown();
  const { theme, toggleTheme, activePreset, setPreset, presets } = useTheme();
  const { uxMode, resolvedNavigationIds } = useLayoutEngine();
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useOptionalNotifications();
  const shortcutCtx = useOptionalShortcuts();
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isUxModalOpen, setIsUxModalOpen] = useState(false);
  const normalizedRole = (userRole || '').trim().toUpperCase();
  const isCashier = normalizedRole === 'CASHIER';
  const canManageAdminSettings = [
    'MANAGER',
    'STORE_MANAGER',
    'BRANCH_ADMIN',
    'ADMIN',
    'SYSADMIN',
    'SYSTEM ADMIN',
  ].includes(normalizedRole);
  const displayUserName = userName?.trim() || 'Account';
  const displayUserRole = userRole?.trim() || 'Signed in';
  const closeUxModal = useCallback(() => setIsUxModalOpen(false), []);
  const isCompactTopBar = topBarState === 'collapsed';

  return (
    <header
      data-topbar-state={topBarState}
      aria-hidden={isMobileViewport && isMobileNavOpen ? true : undefined}
      className={`bg-theme-primary-active text-white ${isCompactTopBar ? 'h-8' : 'h-12'} px-3 flex items-center justify-between border-b border-white/15 select-none shadow-sm z-30 relative shrink-0 transition-[height] duration-150 motion-reduce:transition-none motion-reduce:duration-0 ${isMobileViewport && isMobileNavOpen ? 'pointer-events-none' : ''}`}
    >
      {/* Brand Title */}
      <button
        type="button"
        onClick={onNavigateHome}
        aria-label="Go to SMRITI home"
        className="flex items-center gap-2 px-2 py-1 hover:bg-white/15 rounded-md transition-colors text-left shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
      >
        <div className="w-7 h-7 bg-white text-theme-primary-active font-black text-xs flex items-center justify-center rounded-md tracking-tighter shadow-xs">
          S
        </div>
        <div className="hidden sm:block leading-none">
          <span className="font-bold text-sm tracking-wide block">SMRITI</span>
          <span className="text-[9px] text-white/75 tracking-wider font-mono">RETAIL OS</span>
        </div>
      </button>

      {showNavigationToggle && (
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onToggleNavRail}
          title={isMobileViewport ? (isMobileNavOpen ? 'Close navigation menu' : 'Open navigation menu') : (isNavRailCollapsed ? 'Expand Navigation Rail' : 'Collapse Navigation Rail')}
          aria-label={isMobileViewport ? (isMobileNavOpen ? 'Close navigation menu' : 'Open navigation menu') : (isNavRailCollapsed ? 'Expand navigation rail' : 'Collapse navigation rail')}
          aria-controls="workspace-navigation"
          aria-expanded={isMobileViewport ? isMobileNavOpen : !isNavRailCollapsed}
          className="p-1.5 hover:bg-white/15 rounded-md transition-colors motion-reduce:transition-none text-white shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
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

      {/* Classic Mode Enterprise Top Menu Bar */}
      {uxMode === 'classic' ? (
        <EnterpriseMenuBar
          activeModuleId={activeModuleId}
          onNavigateHome={onNavigateHome}
          onSelectModule={onSelectModule}
          resolvedNavigationIds={resolvedNavigationIds}
        />
      ) : (
        /* Regular Mode Left Navigation & Center Search */
        <>
          <div className="hidden sm:flex min-w-0 items-center gap-2">
            {/* Separator */}
            <div className="h-4 w-px bg-white/25 mx-1" />

            {/* Internal Shell Stack Navigation */}
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onNavigateHome}
                title="Go to Home Summary"
                aria-label="Go to Home Summary"
                className="p-1.5 hover:bg-white/15 rounded-md transition-colors text-white/85 hover:text-white"
              >
                <Home size={16} />
              </button>
              {onSelectModule && (
                <button
                  type="button"
                  onClick={() => onSelectModule('launchpad')}
                  title="Open Fiori Launchpad (All Apps)"
                  aria-label="Open Fiori Launchpad"
                  className="p-1.5 hover:bg-white/15 rounded-md transition-colors text-white/85 hover:text-white"
                >
                  <LayoutGrid size={16} />
                </button>
              )}
              {canNavigateBack && onNavigateBack && (
                <button
                  type="button"
                  onClick={onNavigateBack}
                  title="Go Back"
                  aria-label="Go back"
                  className="p-1.5 hover:bg-white/15 rounded-md transition-colors text-white/85 hover:text-white"
                >
                  <ArrowLeft size={16} />
                </button>
              )}
            </div>

            {/* Context & Breadcrumb Display */}
            <div className="hidden md:flex min-w-0 overflow-hidden items-center ml-2">
              <Breadcrumb onNavigate={onSelectModule} className="min-w-0 overflow-hidden" />
            </div>
          </div>

          {/* Center Omni-Search Bar with Active Field Context Badge */}
          <div className="flex-1 min-w-[200px] max-w-md mx-2 lg:mx-4 relative hidden sm:block shrink-0 sm:shrink">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="w-full bg-white/12 hover:bg-white/20 text-white text-xs rounded-md pl-8 pr-16 py-1.5 border border-white/20 hover:border-white/50 transition-all flex items-center justify-between text-left group"
            >
              <Search size={15} className="absolute left-2.5 text-white/75 group-hover:text-white" />
              <span className="truncate text-white/85 group-hover:text-white">
                {activeCategory === "product" ? `Search Products / Barcode (${fieldLabel})...` :
                 activeCategory === "customer" ? `Search Customers / Mobile (${fieldLabel})...` :
                 activeCategory === "supplier" ? `Search Suppliers (${fieldLabel})...` :
                 activeCategory === "invoice" ? `Search Invoices (${fieldLabel})...` :
                 "Omni-Search (Item, Barcode, PO, Invoice, Customer)..."}
              </span>
              <span className="text-[10px] font-mono bg-white/15 px-1.5 py-0.5 rounded border border-white/25 text-white/90">
                Ctrl+K
              </span>
            </button>
          </div>
        </>
      )}

      {/* Right Controls (Focus Mode, Notifications, User Menu) */}
      <div className="flex items-center gap-1.5 shrink-0">
        {(uxMode === 'classic' || isMobileViewport) && (
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label="Open global search"
            title="Open global search"
            className="p-1.5 hover:bg-white/15 rounded-md transition-colors text-white/85 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <Search size={17} />
          </button>
        )}

        <CompanySelector />

        {/* Single entry point for changing workspace presentation (hidden for cashiers) */}
        {!isCashier && (
          <button
            type="button"
            onClick={() => setIsUxModalOpen(true)}
            aria-label={`Workspace style: ${uxMode === 'regular' ? 'Regular' : 'Classic'}. Change workspace style`}
            title={`Workspace style: ${uxMode === 'regular' ? 'Regular' : 'Classic'}`}
            className="px-2 py-1 rounded-md text-xs font-semibold flex items-center gap-1.5 transition-colors border border-white/25 hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            {uxMode === 'regular' ? <Laptop size={15} /> : <Monitor size={15} />}
            <span className="hidden sm:inline text-[11px] font-medium tracking-wide">Workspace style</span>
          </button>
        )}

        {/* Global Theme Quick Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          title={`Active Preset: ${activePreset.label} (${theme.toUpperCase()}). Click to switch light/dark mode.`}
          className="hidden md:flex p-1.5 hover:bg-white/15 rounded-md transition-colors text-white/85 hover:text-white items-center gap-1.5 text-xs cursor-pointer"
        >
          {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
          <span className="hidden xl:inline text-[11px] font-mono">
            {activePreset.label}
          </span>
        </button>

        {/* Top Bar Compact/Hidden Cycle Toggle */}
        {onToggleTopBar && !isTopBarLocked && (
          <button
            type="button"
            data-shell-toggle="topBar"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onToggleTopBar}
            aria-controls="workspace-top-bar"
            aria-expanded={topBarState === 'expanded'}
            aria-label={topBarState === 'expanded' ? 'Collapse header bar' : topBarState === 'collapsed' ? 'Hide header bar' : 'Expand header bar'}
            title={topBarState === 'expanded' ? 'Collapse header bar' : topBarState === 'collapsed' ? 'Hide header bar' : 'Expand header bar'}
            className="hidden md:flex p-1.5 hover:bg-white/15 rounded-md transition-colors motion-reduce:transition-none text-white/85 hover:text-white items-center"
          >
            {isCompactTopBar ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
          </button>
        )}

        {/* Focus Mode Toggle */}
        {!isFocusLocked && (
          <button
            type="button"
            data-shell-toggle="focus"
            onMouseDown={(e) => e.preventDefault()}
            onClick={onToggleFocusMode}
            aria-pressed={isFocusMode}
            title={isFocusMode ? 'Exit Full Screen Focus Mode' : 'Enter Focus Mode (Full Screen Data Entry)'}
            className={`hidden md:flex p-1.5 rounded-md transition-colors motion-reduce:transition-none items-center gap-1 text-xs ${
              isFocusMode ? 'bg-emerald-300 text-emerald-950 font-semibold' : 'hover:bg-white/15 text-white/85 hover:text-white'
            }`}
          >
            {isFocusMode ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            <span className="hidden lg:inline text-[11px]">
              {isFocusMode ? 'Focus Active' : 'Focus Mode'}
            </span>
          </button>
        )}

        {/* Keyboard Shortcuts Cheat-Sheet Trigger (? / Alt+Space) */}
        {shortcutCtx && (
          <button
            type="button"
            onClick={() => shortcutCtx.setPaletteOpen(true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (? or Alt+Space)"
            className="flex items-center gap-1 px-2 py-1 hover:bg-white/15 rounded-md transition-colors text-white/85 hover:text-white text-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
          >
            <Keyboard size={16} />
            <span className="hidden lg:inline text-[11px] font-medium">Shortcuts</span>
            <kbd className="text-[10px] font-mono bg-white/15 px-1 rounded border border-white/25 text-white/90">?</kbd>
          </button>
        )}

        {/* Notifications Drawer */}
        <div className="relative">
          <button
            type="button"
            onClick={() => {
              setIsNotificationsOpen(!isNotificationsOpen);
              setIsUserMenuOpen(false);
            }}
            aria-label={`Session activity${unreadCount > 0 ? `, ${unreadCount} unread` : ''}`}
            aria-expanded={isNotificationsOpen}
            aria-haspopup="dialog"
            title="Activity in this session"
            className="p-1.5 hover:bg-white/15 rounded-md transition-colors text-white/85 hover:text-white relative"
          >
            <Bell size={17} />
            {unreadCount > 0 && (
              <span className="absolute top-0.5 right-0.5 bg-theme-error text-white text-[9px] font-bold w-4 h-4 rounded-full flex items-center justify-center border border-white/30">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )}
          </button>

          {/* Notifications Dropdown */}
          {isNotificationsOpen && (
            <div role="dialog" aria-label="Activity in this session" className="absolute right-0 mt-2 w-80 max-w-[calc(100vw-1rem)] bg-theme-surface-1 text-theme-body rounded-xl shadow-xl border border-theme-border py-2 z-50 overflow-hidden">
              <div className="px-4 py-2 border-b border-theme-divider flex items-center justify-between bg-theme-surface-2">
                <span className="font-semibold text-xs text-theme-primary">Activity in this session</span>
                {unreadCount > 0 && <span className="text-[10px] bg-theme-primary text-white px-2 py-0.5 rounded-full font-bold">{unreadCount} unread</span>}
              </div>
              <div className="max-h-64 overflow-y-auto">
                {notifications.length === 0 ? (
                  <p className="px-4 py-6 text-center text-xs text-theme-muted">No activity in this session.</p>
                ) : notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => markAsRead(n.id)}
                    aria-label={`${n.read ? '' : 'Unread: '}${n.title}. ${n.message}`}
                    className={`w-full text-left px-4 py-2.5 hover:bg-theme-surface-hover border-b border-theme-divider transition-colors ${n.read ? '' : 'bg-theme-selection/60'}`}
                  >
                    <span className="flex items-center justify-between gap-3 text-xs font-semibold text-theme-body">
                      <span className="truncate">{n.title}</span>
                      <span className="shrink-0 text-[10px] font-normal text-theme-muted">{n.timestamp.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                    </span>
                    <span className="block text-[11px] text-theme-muted mt-0.5 leading-snug">{n.message}</span>
                  </button>
                ))}
              </div>
              <div className="px-4 py-1.5 bg-theme-surface-2 text-center border-t border-theme-divider">
                <button
                  type="button"
                  onClick={() => {
                    markAllAsRead();
                    setIsNotificationsOpen(false);
                  }}
                  disabled={unreadCount === 0}
                  className="text-xs font-medium text-theme-primary hover:underline disabled:opacity-50"
                >
                  Mark all as read
                </button>
              </div>
            </div>
          )}
        </div>

        {/* User Session Menu */}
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
            className="flex items-center gap-1.5 p-1 hover:bg-white/15 rounded-md transition-colors text-left"
          >
            <div className="w-7 h-7 rounded-full bg-emerald-300 text-emerald-950 font-bold text-xs flex items-center justify-center shadow-xs">
              {displayUserName.slice(0, 2).toUpperCase()}
            </div>
            <div className="hidden md:block leading-none pr-1">
              <span className="text-xs font-semibold block">{displayUserName}</span>
              <span className="text-[9px] text-white/75">{displayUserRole}</span>
            </div>
            <ChevronDown size={14} className="text-white/75" />
          </button>

          {/* User Menu Dropdown */}
          {isUserMenuOpen && (
            <div role="dialog" aria-label="Account options" className="absolute right-0 mt-2 w-72 max-w-[calc(100vw-1rem)] bg-theme-surface-1 text-theme-body rounded-xl shadow-xl border border-theme-border py-2 z-50 overflow-hidden">
              <div className="px-4 py-3 bg-theme-surface-2 border-b border-theme-divider">
                <div className="font-semibold text-sm text-theme-primary">{displayUserName}</div>
                <div className="text-xs text-theme-muted">{displayUserRole}</div>
              </div>

              {/* Theme & Visual Presets Picker */}
              <div className="px-3 py-2 bg-theme-surface-2/60 border-b border-theme-divider">
                <div className="text-[10px] font-mono uppercase tracking-wider text-theme-muted font-bold mb-1.5 flex items-center justify-between">
                  <span>Theme Preset</span>
                  <span className="font-semibold text-[9px] uppercase px-1.5 py-0.2 rounded bg-theme-selection text-theme-selection-text border border-theme-border">{activePreset.mode}</span>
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
                            ? 'bg-theme-primary text-white font-semibold shadow-2xs'
                            : 'text-theme-body hover:bg-theme-surface-hover'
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

              <button
                type="button"
                onClick={() => {
                  setIsUserMenuOpen(false);
                  onToggleFocusMode();
                }}
                className="w-full px-4 py-2 text-left text-xs text-theme-body hover:bg-theme-surface-hover flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Maximize2 size={15} className="text-theme-muted" />
                {isFocusMode ? 'Exit Full Screen' : 'Full Screen Mode'}
              </button>

              <div className="py-1">
                <button
                  type="button"
                  onClick={() => {
                    if (onSelectModule) onSelectModule('user-profile');
                    setIsUserMenuOpen(false);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-theme-body hover:bg-theme-surface-hover flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <UserCircle size={15} className="text-theme-muted" /> My Profile
                </button>
                {canManageAdminSettings && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectModule) onSelectModule('menu-manager');
                        setIsUserMenuOpen(false);
                      }}
                      className="w-full px-4 py-2 text-left text-xs text-theme-body hover:bg-theme-surface-hover flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <Compass size={15} className="text-theme-primary" /> Navigation &amp; Menus
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectModule) onSelectModule('profiles');
                        setIsUserMenuOpen(false);
                      }}
                      className="w-full px-4 py-2 text-left text-xs text-theme-body hover:bg-theme-surface-hover flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <Settings size={15} className="text-theme-muted" /> Store &amp; Terminal Settings
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (onSelectModule) onSelectModule('system-parameters');
                        setIsUserMenuOpen(false);
                      }}
                      className="w-full px-4 py-2 text-left text-xs text-theme-body hover:bg-theme-surface-hover flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <SlidersHorizontal size={15} className="text-theme-primary" /> Advanced Settings
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (onSelectModule) onSelectModule('about-smriti');
                    setIsUserMenuOpen(false);
                  }}
                  className="w-full px-4 py-2 text-left text-xs text-theme-body hover:bg-theme-surface-hover flex items-center gap-2 cursor-pointer transition-colors"
                >
                  <Info size={15} className="text-theme-muted" /> About SMRITI
                </button>

                {onLogout && (
                  <div className="pt-1 mt-1 border-t border-theme-divider">
                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        onLogout();
                      }}
                      className="w-full px-4 py-2 text-left text-xs font-semibold text-theme-error hover:bg-theme-error-bg flex items-center gap-2 cursor-pointer transition-colors"
                    >
                      <LogOut size={15} className="text-theme-error" /> Log Out Session
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Quick Header Logout Button */}
        {onLogout && (
          <button
            type="button"
            onClick={onLogout}
            title="Logout Session"
            className="hidden md:inline-flex p-1.5 hover:bg-theme-error rounded-md transition-colors text-white/85 hover:text-white cursor-pointer ml-0.5"
          >
            <LogOut size={16} />
          </button>
        )}
      </div>

      {/* UX Mode Switcher Dialog Modal */}
      <UxSwitcherModal
        isOpen={isUxModalOpen}
        onClose={closeUxModal}
      />
    </header>
  );
};
