/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Centralized Frontend Feature Flags (Phase 1+ Governance)
 */

/**
 * Centralized feature flag registry controlling unfinished Phase 2/3 modules
 * and active Phase 1 counter/till workflows. Unimplemented modules MUST remain
 * `false` so navigation bars and command search never route to unrelated screens.
 */
export const FEATURE_FLAGS = {
  // Phase 1 (Active)
  ENABLE_TILL_CASH_CONTROLS: true,
  ENABLE_CHANGE_PAYMENT_MODE: true,

  // Phase 2 & 3 (Active Clearing & Credit Settlement Workflows)
  ENABLE_CC_BATCH_CLEARING: true,
  ENABLE_FRANCHISEE_REMITTANCE: true,
  ENABLE_CREDIT_SALE_CLEAR_CN: true,
  ENABLE_CREDIT_SALE_OPENING: true,
  ENABLE_SERVICE_ORDER: true,
  ENABLE_WALKIN_REGISTER: true,
  ENABLE_SALES_ADVICE_SLIPS: true,
  ENABLE_ITEM_TRACKER: true,
  ENABLE_REMOTE_ITEM_SEARCH: true,

  // Phase 3 (Supervisory Admin Utilities)
  ENABLE_SUPERVISORY_RECLASS: true,
  ENABLE_SUPERVISORY_COST_VARIANCE: true,
  ENABLE_SUPERVISORY_TAX_RECOMPUTE: true,
  ENABLE_SUPERVISORY_YEAR_END: true,
  ENABLE_SUPERVISORY_REOPEN_DAY: true,
  ENABLE_SUPERVISORY_DB_ARCHIVAL: true,
  ENABLE_SUPERVISORY_DATA_REBUILD: true,
} as const;

export type FeatureFlagKey = keyof typeof FEATURE_FLAGS;

export function isFeatureEnabled(
  flag?: FeatureFlagKey,
  overrides?: Partial<Record<FeatureFlagKey, boolean>>,
): boolean {
  if (!flag) return true;
  if (overrides && typeof overrides[flag] === "boolean") {
    return Boolean(overrides[flag]);
  }
  return Boolean(FEATURE_FLAGS[flag]);
}
