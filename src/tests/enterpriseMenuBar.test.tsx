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
  resolveActiveMenuNodeIds,
  type MenuItemDef,
} from '../components/shell/EnterpriseMenuBar.tsx';
import { filterNavigationTree } from '../components/shell/navigationAccess.ts';
import { FEATURE_FLAGS } from '../config/featureFlags.ts';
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
  it('1. ENTERPRISE_MENU_ITEMS contains Dashboard plus all 8 SMRITI topbar modules with unique Alt accelerators', () => {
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

  it('7. Exposes full 4-level SMRITI menu tree parity (Cash, Reports Analysis, Catalogue Multiple Prices & Listings, Setup Utilities)', () => {
    const entries = flattenMenuSearchCatalog(ENTERPRISE_MENU_ITEMS);
    expect(entries.length).toBeGreaterThanOrEqual(250);

    // Level-4 Customer Offtake inside Reports -> MIS -> Customer Offtake
    const coPeriod = entries.find((e) => e.category.includes('Reports › MIS › Customer Offtake') && e.label === 'Period-wise');
    expect(coPeriod?.moduleId).toBe('customer-master');

    // Level-4 Analysis Reports subtree inside Reports -> Analysis Reports -> Sales / Report Designer
    const analysisBillWise = entries.find((e) => e.category === 'Reports › Analysis Reports › Sales' && e.label === 'Bill-wise');
    expect(analysisBillWise?.moduleId).toBe('visual-reports');
    const analysisDesigner = entries.find((e) => e.category === 'Reports › Analysis Reports › Report Designer' && e.label === 'Sales & Stock');
    expect(analysisDesigner?.moduleId).toBe('report-designer');

    // Level-4 Multiple Prices inside Catalogue -> Pricing -> Multiple Prices
    const multiplePriceCombo = entries.find((e) => e.category === 'Catalogue › Pricing › Multiple Prices' && e.label === 'Product + Brand Combo Settings');
    expect(multiplePriceCombo?.moduleId).toBe('price-revision');

    // Level-4 Tally Interface Utilities inside Setup -> General -> Tally Interface Utilities
    const tallyCompare = entries.find((e) => e.category === 'Setup › General › Tally Interface Utilities' && e.label === 'Voucher Comparison Utility');
    expect(tallyCompare?.moduleId).toBe('accounting-sync');

    // Restored Cash & Housekeeping submenus
    expect(entries.some((e) => e.category === 'Cash › Credit Card Management' && e.label === 'Submission')).toBe(true);
    expect(entries.some((e) => e.category === 'Cash › Franchisee / Store A/C' && e.label === 'Payments to HO')).toBe(true);
    expect(entries.some((e) => e.category === 'Cash › Credit Sale Management' && e.label === 'Collect Payment')).toBe(true);
    expect(entries.some((e) => e.category === 'Housekeeping › Data Import' && e.label === 'Replication Import (AST)')).toBe(true);
    expect(entries.some((e) => e.category === 'Housekeeping › Data Export Masters' && e.label === 'GSTIN Offline Data Export')).toBe(true);
    expect(entries.some((e) => e.category === 'Catalogue › Listings' && e.label === 'Price Listing - New')).toBe(true);
  });

  it('8. Highlights at most one top-level bar menu even when a moduleId appears under multiple menus', () => {
    const sharedModules = ['bulk-import-sheet', 'masters', 'day-close', 'item-master', 'price-revision'];
    for (const mod of sharedModules) {
      const html = renderToStaticMarkup(
        <EnterpriseMenuBar
          activeModuleId={mod}
          onNavigateHome={() => {}}
          onSelectModule={() => {}}
          resolvedNavigationIds={getAllNavigationIds()}
        />
      );
      const activeTriggerMatches = html.match(/bg-white\/20 text-white font-semibold/g) || [];
      expect(activeTriggerMatches).toHaveLength(1);
    }

    // Explicit clicked leaf routes highlight only its own branch (e.g., Catalogue vs Stock)
    const cataloguePath = resolveActiveMenuNodeIds(ENTERPRISE_MENU_ITEMS, 'bulk-import-sheet', 'cat-bulk-import-export');
    expect(cataloguePath.has('catalogue-menu')).toBe(true);
    expect(cataloguePath.has('stock-menu')).toBe(false);
    expect(cataloguePath.has('housekeeping-menu')).toBe(false);
    expect(cataloguePath.has('setup-menu')).toBe(false);
  });

  it('9. Feature-flag gating hides unimplemented Phase 2/3 items and wires till-open-drawer, till-reprint, change-payment-mode cleanly', () => {
    const filtered = filterNavigationTree(ENTERPRISE_MENU_ITEMS, getAllNavigationIds());
    const visibleEntries = flattenMenuSearchCatalog(filtered);
    const visibleIds = new Set(visibleEntries.map((e) => e.moduleId));

    // Active Track 1B/1C and Phase 3 items MUST be visible and routed to canonical IDs
    expect(FEATURE_FLAGS.ENABLE_TILL_CASH_CONTROLS).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_CHANGE_PAYMENT_MODE).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_CC_BATCH_CLEARING).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_CREDIT_SALE_CLEAR_CN).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_CREDIT_SALE_OPENING).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_SALES_ADVICE_SLIPS).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_WALKIN_REGISTER).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_SERVICE_ORDER).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_ITEM_TRACKER).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_REMOTE_ITEM_SEARCH).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_FRANCHISEE_REMITTANCE).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_SUPERVISORY_REOPEN_DAY).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_SUPERVISORY_RECLASS).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_SUPERVISORY_TAX_RECOMPUTE).toBe(true);
    expect(FEATURE_FLAGS.ENABLE_SUPERVISORY_COST_VARIANCE).toBe(true);
    expect(visibleIds.has('till-open-drawer')).toBe(true);
    expect(visibleIds.has('till-reprint')).toBe(true);
    expect(visibleIds.has('change-payment-mode')).toBe(true);
    expect(visibleIds.has('cc-submission')).toBe(true);
    expect(visibleIds.has('cc-realisation')).toBe(true);
    expect(visibleIds.has('credit-sale-clear-cn')).toBe(true);
    expect(visibleIds.has('sales-advice-slips')).toBe(true);
    expect(visibleIds.has('walkin-entry')).toBe(true);
    expect(visibleIds.has('service-order')).toBe(true);
    expect(visibleIds.has('item-tracker')).toBe(true);
    expect(visibleIds.has('remote-item-search')).toBe(true);
    expect(visibleIds.has('fran-payments-ho')).toBe(true);
    expect(visibleIds.has('fran-payin-slip')).toBe(true);
    expect(visibleIds.has('fran-outstanding')).toBe(true);
    expect(visibleIds.has('sup-reopen-day')).toBe(true);
    expect(visibleIds.has('sup-item-reclass')).toBe(true);
    expect(visibleIds.has('sup-tax-recompute')).toBe(true);
    expect(visibleIds.has('sup-cost-variance')).toBe(true);
    expect(visibleIds.has('sup-data-rebuild')).toBe(true);

    // Simulate live resolved menu IDs from /api/v1/menus/resolved (without dedicated Phase 3 rows)
    const baselineResolved = filterNavigationTree(ENTERPRISE_MENU_ITEMS, [
      'billing-workspace',
      'day-close',
      'business-ledger',
      'sales',
    ]);
    const baselineVisibleIds = new Set(flattenMenuSearchCatalog(baselineResolved).map((e) => e.moduleId));
    expect(baselineVisibleIds.has('cc-submission')).toBe(true);
    expect(baselineVisibleIds.has('cc-realisation')).toBe(true);
    expect(baselineVisibleIds.has('credit-sale-clear-cn')).toBe(true);
    expect(baselineVisibleIds.has('credit-sale-opening')).toBe(true);

    // Raw catalog items MUST never point placeholder items to unrelated screens
    const rawEntries = flattenMenuSearchCatalog(ENTERPRISE_MENU_ITEMS);
    const findMod = (label: string, catHint: string) =>
      rawEntries.find((e) => e.label === label && e.category.includes(catHint))?.moduleId;
    expect(findMod('Submission', 'Credit Card Management')).toBe('cc-submission');
    expect(findMod('Realisation & Settlement', 'Credit Card Management')).toBe('cc-realisation');
    expect(findMod('Service Order', 'Sales')).toBe('service-order');
    expect(findMod('Walk-in Entry', 'Sales')).toBe('walkin-entry');
    expect(findMod('Year End Process', 'Supervisory')).toBe('sup-year-end');
    expect(findMod('Tax Re-computation', 'Supervisory')).toBe('sup-tax-recompute');
  });
});
