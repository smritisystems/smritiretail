/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Frontend Service — HO Chain Stores & Multi-Brand / Multi-Principal Visibility
 */

import { apiFetchV1 } from "../lib/apiFetchV1";

export type ChainNodeType =
  | "HEAD_OFFICE"
  | "COCO_RETAIL"
  | "FOFO_FRANCHISE"
  | "WAREHOUSE"
  | "DISTRIBUTION_POINT"
  | "SIS_PARTNER";

export interface ChainNodePolicyDto {
  id: string | null;
  chain_node_type: ChainNodeType | string;
  parent_branch_id: string | null;
  default_warehouse_id: string | null;
  visibility_group_code: string | null;
  allow_goods_inward: boolean;
  allow_goods_outward: boolean;
  allow_inter_branch_indent: boolean;
  is_ho: boolean;
  linked_customer_id: string | null;
  linked_vendor_id: string | null;
  transfer_price_book_id: string | null;
  buying_factor: number;
  selling_factor: number;
  transfer_markup_pct: number;
  credit_limit: number | null;
  franchise_margin_pct: number | null;
  settlement_bank_json: Record<string, any>;
  shoper_comp_code: string | null;
  shoper_environment: string;
  flat_file_format: string;
  flat_file_delimiter: string;
  sync_mode: string;
  sync_endpoint: string | null;
  notes: string | null;
}

export interface ChainNetworkNode {
  id: string;
  node_kind: "INTERNAL_BRANCH" | "WAREHOUSE" | "PARTNER_STORE";
  canonical_id: string;
  store_code: string;
  store_name: string;
  host_id: string;
  host_name: string;
  address: string;
  city: string;
  state: string;
  state_code: string;
  pincode: string;
  gstin: string;
  phone: string;
  email: string;
  is_default: boolean;
  status: string;
  assigned_staff_count: number;
  policy: ChainNodePolicyDto;
}

export interface EffectiveVisibilityScopeDto {
  scope_mode: "ALL_ACCESS" | "SCOPED" | string;
  profile_code: string;
  profile_name: string;
  allowed_visibility_groups: string[];
  allowed_branch_ids: string[];
  allowed_warehouse_ids: string[];
  allowed_customer_store_ids: string[];
  allowed_brands: string[];
  allowed_principal_ids: string[];
  allowed_categories: string[];
  mask_cost_and_margin: boolean;
  allow_cross_chain_stock_view: boolean;
}

export interface ChainNetworkResponse {
  nodes: ChainNetworkNode[];
  visibility_groups: string[];
  my_visibility_scope: EffectiveVisibilityScopeDto;
}

export interface StockAcrossChainRow {
  product_id: string;
  sku: string;
  barcode: string | null;
  name: string;
  brand: string;
  category: string;
  style_code: string | null;
  color: string | null;
  size: string | null;
  vendor_code: string | null;
  mrp: number;
  selling_price: number;
  cost_price: number | null;
  cost_masked: boolean;
  total_chain_qty: number;
  warehouses: Array<{ code: string; name: string; qty: number; visibility_group: string }>;
  partner_stores: Array<{ code: string; name: string; qty: number; visibility_group: string }>;
}

export interface StockAcrossChainResponse {
  scope: EffectiveVisibilityScopeDto;
  nodes: Array<{ node_id: string; code: string; name: string; city: string; visibility_group: string; node_kind: string }>;
  summary: { skus_shown: number; total_chain_qty: number; locations_visible: number };
  rows: StockAcrossChainRow[];
}

export interface VisibilityScopeProfileDto {
  id: string;
  profile_code: string;
  name: string;
  subject_type: string;
  subject_id: string;
  scope_mode: "ALL_ACCESS" | "SCOPED";
  allowed_visibility_groups: string[];
  allowed_branch_ids: string[];
  allowed_warehouse_ids: string[];
  allowed_customer_store_ids: string[];
  allowed_brands: string[];
  allowed_principal_ids: string[];
  allowed_categories: string[];
  mask_cost_and_margin: boolean;
  allow_cross_chain_stock_view: boolean;
  is_active: boolean;
  notes?: string | null;
}

export interface VisibilityMetadataDto {
  brands: string[];
  principals: Array<{ id: string; code: string; name: string; source: string }>;
  users: Array<{ id: string; username: string; full_name?: string | null; role: string }>;
  customers: Array<{ id: string; code: string; name: string }>;
  branches: Array<{ id: string; code: string; name: string }>;
  warehouses: Array<{ id: string; code: string; name: string }>;
}

export const chainStoreService = {
  async getNetwork(): Promise<ChainNetworkResponse> {
    return apiFetchV1("/chain-stores/network");
  },

  async createBranch(payload: Record<string, any>): Promise<any> {
    return apiFetchV1("/chain-stores/branches", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateBranch(branchId: string, payload: Record<string, any>): Promise<any> {
    return apiFetchV1(`/chain-stores/branches/${encodeURIComponent(branchId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async upsertNodePolicy(nodeKind: string, nodeRefId: string, payload: Record<string, any>): Promise<any> {
    return apiFetchV1(`/chain-stores/policies/${encodeURIComponent(nodeKind)}/${encodeURIComponent(nodeRefId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async getStockAcrossChain(params: {
    q?: string;
    brand?: string;
    principal_id?: string;
    visibility_group?: string;
    node_kind?: string;
    in_stock_only?: boolean;
  }): Promise<StockAcrossChainResponse> {
    const qs = new URLSearchParams();
    if (params.q?.trim()) qs.set("q", params.q.trim());
    if (params.brand?.trim()) qs.set("brand", params.brand.trim());
    if (params.principal_id?.trim()) qs.set("principal_id", params.principal_id.trim());
    if (params.visibility_group?.trim()) qs.set("visibility_group", params.visibility_group.trim());
    if (params.node_kind?.trim()) qs.set("node_kind", params.node_kind.trim());
    if (params.in_stock_only) qs.set("in_stock_only", "true");
    const suffix = qs.toString() ? `?${qs.toString()}` : "";
    return apiFetchV1(`/chain-stores/stock-across-chain${suffix}`);
  },

  async listVisibilityProfiles(): Promise<VisibilityScopeProfileDto[]> {
    return apiFetchV1("/chain-stores/visibility-profiles");
  },

  async createVisibilityProfile(payload: Record<string, any>): Promise<any> {
    return apiFetchV1("/chain-stores/visibility-profiles", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  async updateVisibilityProfile(profileId: string, payload: Record<string, any>): Promise<any> {
    return apiFetchV1(`/chain-stores/visibility-profiles/${encodeURIComponent(profileId)}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    });
  },

  async deleteVisibilityProfile(profileId: string): Promise<any> {
    return apiFetchV1(`/chain-stores/visibility-profiles/${encodeURIComponent(profileId)}`, {
      method: "DELETE",
    });
  },

  async getVisibilityMetadata(): Promise<VisibilityMetadataDto> {
    return apiFetchV1("/chain-stores/visibility-metadata");
  },
};
