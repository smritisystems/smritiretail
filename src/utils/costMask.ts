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
 * Classification: Track 1D — Cost Price Masking Cipher Utility
 */

export const DEFAULT_COST_MASK_CIPHER = "ABCDEFGHIJ";

const PRIVILEGED_COST_ROLES = new Set([
  "SYSADMIN",
  "ADMIN",
  "MANAGER",
  "STORE_MANAGER",
  "INVENTORY_MANAGER",
  "PURCHASE_EXECUTIVE",
  "ACCOUNTANT",
  "AUDITOR",
]);

export function canViewRawCost(role?: string | null): boolean {
  if (!role) return false;
  return PRIVILEGED_COST_ROLES.has(role.trim().toUpperCase());
}

export function validateCostMaskCipher(cipher: string | null | undefined): string {
  const cleaned = String(cipher ?? "").trim();
  if (cleaned.length !== 10) {
    throw new Error(`Cost mask cipher must be exactly 10 characters (got ${cleaned.length}).`);
  }
  if (/\s/.test(cleaned)) {
    throw new Error("Cost mask cipher cannot contain whitespace.");
  }
  if (new Set(cleaned.split("")).size !== 10) {
    throw new Error("Cost mask cipher must contain 10 unique characters.");
  }
  return cleaned;
}

export function isValidCostMaskCipher(cipher: string | null | undefined): boolean {
  try {
    validateCostMaskCipher(cipher);
    return true;
  } catch {
    return false;
  }
}

export function encodeCostPrice(
  cost: number | string | null | undefined,
  cipher: string = DEFAULT_COST_MASK_CIPHER,
): string | null {
  if (cost === null || cost === undefined || cost === "") return null;
  const num = Number(cost);
  if (!Number.isFinite(num)) return null;

  let activeCipher = DEFAULT_COST_MASK_CIPHER;
  try {
    activeCipher = validateCostMaskCipher(cipher);
  } catch {
    activeCipher = DEFAULT_COST_MASK_CIPHER;
  }

  const rounded = Math.round(num * 100) / 100;
  const numStr = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  let out = "";
  for (const ch of numStr) {
    if (ch >= "0" && ch <= "9") {
      out += activeCipher[Number(ch)];
    } else {
      out += ch;
    }
  }
  return out;
}
