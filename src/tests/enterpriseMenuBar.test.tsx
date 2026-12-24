/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.3.0
 * Created      : 2026-10-22
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Progressive Disclosure Top Menu Bar & Home Shell Regression Tests
 */

import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  EnterpriseMenuBar,
  ENTERPRISE_MENU_ITEMS,
  flattenMenuSearchCatalog,
  type MenuItemDef,
} from '../components/shell/EnterpriseMenuBar.tsx';
import { TopBarCommandSearch } from '../components/shell/TopBarCommandSearch.tsx';
import { FocusedHomeWorkspace } from '../components/dashboard/FocusedHomeWorkspace.tsx';
import { WorkspaceStatusBar } from '../components/shell/WorkspaceStatusBar.tsx';
import { AboutSystemInfoModal } from '../components/shell/AboutSystemInfoModal.tsx';

function getAllNavigationIds(): string[] {
  const collect = (items: MenuItemDef[]): string[] => items.flatMap((item) => [
    item.id,
    ...(item.moduleId ? [item.moduleId] : []),
    ...collect(item.children || []),
  ]);
  return collect(ENTERPRISE_MENU_ITEMS);
}

describe('SMRITI Retail OS — Progressive Disclosure Top-Bar Architecture', () => {
  it('1. ENTERPRISE_MENU_ITEMS contains Dashboard plus all 8 Shoper 9 topbar modules with unique Alt accelerators', () => {
    const expectedTopLevelIds = [
      'home',
      'sales-menu',
      'cash-menu',
      'stock-menu',
      'reports-menu',
      'housekeeping-menu',
      'catalogue-menu',
      'setup-menu',
      'help-menu',
    ];

    const actualIds = ENTERPRISE_MENU_ITEMS.map((item) => item.id);
    expect(actualIds).toEqual(expectedTopLevelIds);
    expect(ENTERPRISE_MENU_ITEMS.length).toBe(9);

    const shortcutKeys = ENTERPRISE_MENU_ITEMS.map((item) => item.shortcutKey).filter(Boolean);
    expect(new Set(shortcutKeys).size).toBe(shortcutKeys.length);
  });

  it('2. Submenus are hidden by default and Sales exposes canonical Billing & Sales route', () => {
    const sales = ENTERPRISE_MENU_ITEMS.find((i) => i.id === 'sales-menu');
    expect(sales).toBeDefined();
    expect(sales?.children?.some((leaf) => leaf.moduleId === 'billing-workspace' && leaf.label === 'Billing & Sales')).toBe(true);
    expect(ENTERPRISE_MENU_ITEMS.some((item) => item.id === 'sales')).toBe(false);

    const html = renderToStaticMarkup(
      <EnterpriseMenuBar
        activeModuleId="dashboard"
        onNavigateHome={() => {}}
        onSelectModule={() => {}}
        resolvedNavigationIds={getAllNavigationIds()}
      />
    );
    expect(html).not.toContain('topbar-dropdown-sales-menu');
  });

  it('3. EnterpriseMenuBar renders accessible navigation landmark and all 8 module triggers', () => {
    const html = renderToStaticMarkup(
      <EnterpriseMenuBar
        activeModuleId="billing-workspace"
        onNavigateHome={() => {}}
        onSelectModule={() => {}}
        resolvedNavigationIds={getAllNavigationIds()}
      />
    );

    expect(html).toContain('aria-label="Enterprise Main Menu"');
    expect(html).toContain('Dashboard');
    expect(html).toContain('Sales');
    expect(html).toContain('Cash');
    expect(html).toContain('Stock');
    expect(html).toContain('Reports');
    expect(html).toContain('Housekeeping');
    expect(html).toContain('Catalogue');
    expect(html).toContain('Setup');
    expect(html).toContain('Help');
    expect(html).toContain('aria-keyshortcuts="Alt+S"');
    expect(html).toContain('aria-keyshortcuts="Alt+K"');
  });

  it('4. TopBarCommandSearch exposes clean "Search Menu Item..." input with Ctrl+K cue', () => {
    const entries = flattenMenuSearchCatalog(ENTERPRISE_MENU_ITEMS);
    expect(entries.some((e) => e.label === 'Billing & Sales')).toBe(true);
    expect(entries.some((e) => e.label === 'About / System Info')).toBe(true);

    const html = renderToStaticMarkup(
      <TopBarCommandSearch
        entries={entries}
        onSelectEntry={vi.fn()}
      />
    );
    expect(html).toContain('Search Menu Item...');
    expect(html).toContain('Ctrl+K');
  });

  it('5. FocusedHomeWorkspace renders de-cluttered canvas with 4–5 daily quick-action cards and shortcuts', () => {
    const html = renderToStaticMarkup(
      <FocusedHomeWorkspace
        currentUser={{ role: 'ADMIN', name: 'Admin' }}
        onNavigateTab={vi.fn()}
      />
    );
    expect(html).toContain('Welcome back, Admin');
    expect(html).toContain('Quick Access Dashboard');
    expect(html).toContain('New Bill');
    expect(html).toContain('Day Close');
    expect(html).toContain('Pending Dues');
    expect(html).toContain('Quick Stock');
    expect(html).toContain('Alt+1');
  });

  it('6. WorkspaceStatusBar hides version/serial/license metadata and AboutSystemInfoModal shows it under Setup', () => {
    const footerHtml = renderToStaticMarkup(
      <WorkspaceStatusBar
        activeModuleTitle="Dashboard"
        userName="Admin"
        userRole="ADMIN"
      />
    );
    expect(footerHtml).toContain('Terminal:');
    expect(footerHtml).toContain('User:');
    expect(footerHtml).toContain('Financial Date:');
    expect(footerHtml).toContain('Status:');
    expect(footerHtml).not.toContain('v6.99');
    expect(footerHtml).not.toContain('Serial Number');

    const modalHtml = renderToStaticMarkup(
      <AboutSystemInfoModal
        isOpen={true}
        onClose={vi.fn()}
        userName="Admin"
        userRole="ADMIN"
      />
    );
    expect(modalHtml).toContain('About &amp; System Info');
    expect(modalHtml).toContain('Release Version');
    expect(modalHtml).toContain('Serial Number');
    expect(modalHtml).toContain('Edition');
  });
});
