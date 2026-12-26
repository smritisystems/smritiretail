/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.1
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import { apiFetchV1, getTenantCompanyContext } from "../lib/apiFetchV1.ts";
import { GST_STATE_MAP } from "./gstEngine.ts";

export interface DispatchWarehouseOption {
  id: string;
  code: string;
  name: string;
  branch_id?: string | null;
  is_default_for_branch?: boolean;
  is_central_godown?: boolean;
  is_transit?: boolean;
  is_active?: boolean;
  is_deleted?: boolean;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  contact_person?: string | null;
  phone?: string | null;
}

/**
 * Resolve GST 2-digit state code from a warehouse state name/code or tenant GSTIN.
 */
export function resolveWarehouseStateCode(
  state?: string | null,
  fallbackGstin?: string | null,
): string {
  const normalized = String(state || "").trim().toLowerCase();
  if (normalized) {
    if (/^\d{2}$/.test(normalized) && GST_STATE_MAP[normalized]) {
      return normalized;
    }
    const matchedEntry = Object.entries(GST_STATE_MAP).find(
      ([, label]) => label.toLowerCase() === normalized,
    );
    if (matchedEntry) {
      return matchedEntry[0];
    }
  }
  const gstin = String(fallbackGstin || "").trim();
  if (/^\d{2}/.test(gstin)) {
    return gstin.slice(0, 2);
  }
  return "27";
}

/**
 * Fetch active non-deleted warehouses from GET /wms/warehouses.
 * Returns an empty list safely if the endpoint is unavailable in mocked unit environments.
 */
export async function fetchActiveDispatchWarehouses(): Promise<DispatchWarehouseOption[]> {
  try {
    const res = await apiFetchV1<any>("/wms/warehouses");
    const rawList: any[] = Array.isArray(res) ? res : res?.items || res?.data || [];
    return rawList
      .filter((w) => w && w.id && w.is_active !== false && w.is_deleted !== true)
      .map((w) => ({
        id: String(w.id),
        code: String(w.code || w.id),
        name: String(w.name || w.code || w.id),
        branch_id: w.branch_id ?? null,
        is_default_for_branch: Boolean(w.is_default_for_branch),
        is_central_godown: Boolean(w.is_central_godown),
        is_transit: Boolean(w.is_transit),
        is_active: w.is_active !== false,
        address: w.address ?? null,
        city: w.city ?? null,
        state: w.state ?? null,
        pincode: w.pincode ?? null,
        contact_person: w.contact_person ?? null,
        phone: w.phone ?? null,
      }));
  } catch (error) {
    console.warn("Unable to load dispatch warehouses from /wms/warehouses:", error);
    return [];
  }
}

/**
 * Pick the canonical default dispatch warehouse matching backend InventoryWarehouseResolver precedence.
 */
export function pickDefaultDispatchWarehouse(
  warehouses: DispatchWarehouseOption[],
  preferredBranchId?: string | null,
): DispatchWarehouseOption | null {
  if (!Array.isArray(warehouses) || warehouses.length === 0) {
    return null;
  }
  const activePool = warehouses.filter((w) => w.is_active !== false && !w.is_transit);
  const candidates = activePool.length > 0 ? activePool : warehouses.filter((w) => w.is_active !== false);
  if (candidates.length === 0) {
    return null;
  }

  const branchKey = String(preferredBranchId || "").trim().toUpperCase();
  if (branchKey) {
    const branchDefault = candidates.find(
      (w) => w.is_default_for_branch && String(w.branch_id || "").trim().toUpperCase() === branchKey,
    );
    if (branchDefault) return branchDefault;

    const branchMatch = candidates.find(
      (w) => String(w.branch_id || "").trim().toUpperCase() === branchKey,
    );
    if (branchMatch) return branchMatch;
  }

  const anyBranchDefault = candidates.find((w) => w.is_default_for_branch);
  if (anyBranchDefault) return anyBranchDefault;

  const centralGodown = candidates.find((w) => w.is_central_godown);
  if (centralGodown) return centralGodown;

  const wh001 = candidates.find(
    (w) => w.id.toUpperCase() === "WH-001" || w.code.toUpperCase() === "WH-001",
  );
  return wh001 || candidates[0];
}

/**
 * Build a formatted address string and canonical dispatch_from_snapshot payload for a warehouse.
 */
export function buildDispatchFromPayload(
  warehouse: DispatchWarehouseOption,
  tenantOverride?: { companyName?: string; companyGstin?: string } | null,
) {
  const tenantCtx =
    tenantOverride ||
    (typeof window !== "undefined" ? getTenantCompanyContext() : null);
  const companyName = tenantCtx?.companyName || "";
  const companyGstin = tenantCtx?.companyGstin || "";
  const addressParts = [
    warehouse.address,
    warehouse.city,
    warehouse.state,
  ].filter(Boolean);
  const pinSuffix = warehouse.pincode ? ` - ${warehouse.pincode}` : "";
  const formattedAddress = `${addressParts.join(", ")}${pinSuffix}`.trim();

  return {
    locationId: warehouse.id,
    locationName: warehouse.name,
    formattedAddress,
    snapshot: {
      location_id: warehouse.id,
      code: warehouse.code,
      name: companyName || warehouse.name,
      location_name: warehouse.name,
      address_line1: warehouse.address || "",
      address_line2: "",
      city: warehouse.city || "",
      district: warehouse.city || "",
      state: warehouse.state || "",
      state_code: resolveWarehouseStateCode(warehouse.state, companyGstin),
      pincode: warehouse.pincode || "",
      gstin: companyGstin,
      contact_person: warehouse.contact_person || null,
      phone: warehouse.phone || null,
    },
  };
}
