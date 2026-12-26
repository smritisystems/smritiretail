/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-10-18
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Catalogue — HO Chain Stores, Stock across Chain & Multi-Brand/Principal Visibility
 */

import React, { useState, useEffect, useCallback, useMemo } from "react";
import {
  Building2,
  Store,
  Users,
  RefreshCw,
  X,
  ShieldCheck,
  AlertCircle,
  MapPin,
  UserPlus,
  History,
  Layers,
  Plus,
  Edit3,
  Eye,
  Package,
  Trash2,
  Lock,
  ArrowLeftRight,
  Warehouse,
} from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";
import { PageHeader } from "../ui/PageHeader.tsx";
import { SubNavTabs } from "../ui/SubNavTabs.tsx";
import { FilterBar } from "../ui/FilterBar.tsx";
import {
  chainStoreService,
  type ChainNetworkNode,
  type EffectiveVisibilityScopeDto,
  type StockAcrossChainResponse,
  type VisibilityMetadataDto,
  type VisibilityScopeProfileDto,
} from "../../services/chainStoreService.ts";
import { ChainStoreEditorModal, VisibilityProfileModal } from "./ChainStoreModals.tsx";
import { GodownManagementPanel } from "./GodownManagementPanel.tsx";
import { useLocationUiConfig } from "../../utils/locationPreferences.ts";

export type StoreDirectoryTabId = "godowns" | "network" | "chain-stock" | "visibility" | "franchisee";

export interface StoreDirectoryWsProps {
  initialTab?: StoreDirectoryTabId;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
}

export interface RosterEntry {
  placement_id: string;
  staff_user_id: string;
  name: string;
  username: string;
  phone: string;
  role_at_location: string;
  stock_model: string;
  effective_from: string;
  effective_to?: string | null;
  verified_attendance: {
    is_present: boolean;
    check_in_at?: string | null;
    status: string;
  };
}

export interface HistoryEntry {
  id: string;
  staff_user_id: string;
  staff_name: string;
  role_at_location: string;
  effective_from: string;
  effective_to?: string | null;
  status: string;
  approved_at?: string | null;
}

export interface CustomerPortfolioEntry {
  customer_id: string;
  customer_code: string;
  customer_name: string;
  delivery_location_id: string;
  store_code: string;
  location_name: string;
  gstin?: string;
  outstanding: number;
  status: string;
}

const NODE_TYPE_BADGE: Record<string, { label: string; cls: string }> = {
  HEAD_OFFICE: { label: "Head Office", cls: "bg-[#0B2D6B] text-white" },
  COCO_RETAIL: { label: "COCO Branch", cls: "bg-blue-50 text-blue-700 border border-blue-200" },
  FOFO_FRANCHISE: { label: "Franchisee", cls: "bg-orange-50 text-orange-700 border border-orange-200" },
  WAREHOUSE: { label: "Warehouse", cls: "bg-amber-50 text-amber-700 border border-amber-200" },
  DISTRIBUTION_POINT: { label: "Dist. Hub", cls: "bg-indigo-50 text-indigo-700 border border-indigo-200" },
  SIS_PARTNER: { label: "SIS Partner", cls: "bg-purple-50 text-purple-700 border border-purple-200" },
};

export const StoreDirectoryWs: React.FC<StoreDirectoryWsProps> = ({
  initialTab = "network",
  onNotification,
}) => {
  const [activeTab, setActiveTab] = useState<StoreDirectoryTabId>(initialTab);
  const [nodes, setNodes] = useState<ChainNetworkNode[]>([]);
  const [visibilityGroups, setVisibilityGroups] = useState<string[]>(["MAIN_CHAIN"]);
  const [myScope, setMyScope] = useState<EffectiveVisibilityScopeDto | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  const [search, setSearch] = useState<string>("");
  const [nodeTypeFilter, setNodeTypeFilter] = useState<string>("ALL");
  const [visGroupFilter, setVisGroupFilter] = useState<string>("ALL");

  // Stock across Chain state
  const [chainStock, setChainStock] = useState<StockAcrossChainResponse | null>(null);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockQuery, setStockQuery] = useState("");
  const [stockBrand, setStockBrand] = useState("");
  const [stockPrincipal, setStockPrincipal] = useState("");
  const [stockVisGroup, setStockVisGroup] = useState("");
  const [inStockOnly, setInStockOnly] = useState(false);

  // Visibility Profiles & Metadata
  const [profiles, setProfiles] = useState<VisibilityScopeProfileDto[]>([]);
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [metadata, setMetadata] = useState<VisibilityMetadataDto>({
    brands: [],
    principals: [],
    users: [],
    customers: [],
    branches: [],
    warehouses: [],
  });

  // Modals
  const [showStoreModal, setShowStoreModal] = useState(false);
  const [editingNode, setEditingNode] = useState<ChainNetworkNode | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [editingProfile, setEditingProfile] = useState<VisibilityScopeProfileDto | null>(null);
  const [godownCreateTrigger, setGodownCreateTrigger] = useState(0);
  const locationUi = useLocationUiConfig();
  const locationCaption = locationUi.locationCaption || "Godown";

  // Selected Store 360 Drawer
  const [selectedStore, setSelectedStore] = useState<ChainNetworkNode | null>(null);
  const [drawerTab, setDrawerTab] = useState<"ROSTER" | "HISTORY" | "CUSTOMERS">("ROSTER");
  const [drawerLoading, setDrawerLoading] = useState<boolean>(false);
  const [rosterData, setRosterData] = useState<RosterEntry[]>([]);
  const [historyData, setHistoryData] = useState<HistoryEntry[]>([]);
  const [customerData, setCustomerData] = useState<CustomerPortfolioEntry[]>([]);

  // Placement Assignment Modal
  const [showAssignModal, setShowAssignModal] = useState<boolean>(false);
  const [assignUserId, setAssignUserId] = useState<string>("");
  const [assignRole, setAssignRole] = useState<string>("SALES_REPRESENTATIVE");
  const [assignStockModel, setAssignStockModel] = useState<string>("OUTRIGHT_SALE");
  const [assignEffectiveFrom, setAssignEffectiveFrom] = useState<string>(new Date().toISOString().split("T")[0]);
  const [assignSubmitting, setAssignSubmitting] = useState<boolean>(false);
  const [assignError, setAssignError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const loadMetadata = useCallback(async () => {
    try {
      const meta = await chainStoreService.getVisibilityMetadata();
      setMetadata(meta);
    } catch {
      // Optional enrichment
    }
  }, []);

  const fetchNetwork = useCallback(async () => {
    setLoading(true);
    try {
      const res = await chainStoreService.getNetwork();
      setNodes(Array.isArray(res.nodes) ? res.nodes : []);
      setVisibilityGroups(res.visibility_groups?.length ? res.visibility_groups : ["MAIN_CHAIN"]);
      setMyScope(res.my_visibility_scope || null);
    } catch (err) {
      onNotification?.("Unable to Load Chain Network", toFriendlyError(err), "error");
    } finally {
      setLoading(false);
    }
  }, [onNotification]);

  const fetchChainStock = useCallback(async () => {
    setStockLoading(true);
    try {
      const res = await chainStoreService.getStockAcrossChain({
        q: stockQuery,
        brand: stockBrand,
        principal_id: stockPrincipal,
        visibility_group: stockVisGroup,
        in_stock_only: inStockOnly,
      });
      setChainStock(res);
    } catch (err) {
      onNotification?.("Unable to Load Chain Stock", toFriendlyError(err), "error");
    } finally {
      setStockLoading(false);
    }
  }, [stockQuery, stockBrand, stockPrincipal, stockVisGroup, inStockOnly, onNotification]);

  const fetchProfiles = useCallback(async () => {
    setProfilesLoading(true);
    try {
      const res = await chainStoreService.listVisibilityProfiles();
      setProfiles(Array.isArray(res) ? res : []);
    } catch (err) {
      onNotification?.("Unable to Load Visibility Policies", toFriendlyError(err), "error");
    } finally {
      setProfilesLoading(false);
    }
  }, [onNotification]);

  useEffect(() => {
    void fetchNetwork();
    void loadMetadata();
  }, [fetchNetwork, loadMetadata]);

  useEffect(() => {
    if (activeTab === "chain-stock") {
      void fetchChainStock();
    } else if (activeTab === "visibility") {
      void fetchProfiles();
    }
  }, [activeTab, fetchChainStock, fetchProfiles]);

  const filteredNodes = useMemo(() => {
    let list = nodes;
    if (activeTab === "franchisee") {
      list = list.filter(
        (n) =>
          n.policy.chain_node_type === "FOFO_FRANCHISE" ||
          n.policy.chain_node_type === "SIS_PARTNER" ||
          n.policy.credit_limit != null ||
          n.policy.franchise_margin_pct != null ||
          Boolean(n.policy.shoper_comp_code),
      );
    }
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter(
        (n) =>
          n.store_code.toLowerCase().includes(q) ||
          n.store_name.toLowerCase().includes(q) ||
          n.city.toLowerCase().includes(q) ||
          (n.policy.visibility_group_code || "").toLowerCase().includes(q),
      );
    }
    if (nodeTypeFilter !== "ALL") {
      list = list.filter((n) => n.policy.chain_node_type === nodeTypeFilter);
    }
    if (visGroupFilter !== "ALL") {
      list = list.filter((n) => (n.policy.visibility_group_code || "MAIN_CHAIN") === visGroupFilter);
    }
    return list;
  }, [nodes, activeTab, search, nodeTypeFilter, visGroupFilter]);

  const loadStoreDetails = useCallback(async (store: ChainNetworkNode) => {
    setSelectedStore(store);
    setDrawerLoading(true);
    try {
      const [rosterRes, historyRes, customerRes] = await Promise.allSettled([
        apiFetchV1(`/staff/stores/${encodeURIComponent(store.id)}/roster`),
        apiFetchV1(`/staff/stores/${encodeURIComponent(store.id)}/history`),
        apiFetchV1(`/staff/stores/${encodeURIComponent(store.id)}/customers`),
      ]);
      setRosterData(rosterRes.status === "fulfilled" && rosterRes.value?.roster ? rosterRes.value.roster : []);
      setHistoryData(historyRes.status === "fulfilled" && historyRes.value?.history ? historyRes.value.history : []);
      setCustomerData(
        customerRes.status === "fulfilled" && customerRes.value?.customers ? customerRes.value.customers : [],
      );
    } catch {
      setRosterData([]);
      setHistoryData([]);
      setCustomerData([]);
    } finally {
      setDrawerLoading(false);
    }
  }, []);

  const handleCreatePlacement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStore || !assignUserId.trim()) {
      setAssignError("Staff user ID is required.");
      return;
    }
    setAssignSubmitting(true);
    setAssignError(null);
    try {
      const payload: Record<string, any> = {
        placement_type: selectedStore.node_kind === "INTERNAL_BRANCH" ? "INTERNAL_BRANCH" : "CUSTOMER_STORE",
        role_at_location: assignRole,
        stock_model: assignStockModel,
        effective_from: assignEffectiveFrom,
      };
      if (selectedStore.node_kind === "INTERNAL_BRANCH") {
        payload.internal_branch_id = selectedStore.canonical_id;
      } else {
        payload.host_customer_id = selectedStore.host_id;
        payload.host_delivery_location_id = selectedStore.canonical_id;
      }
      await apiFetchV1(`/staff/${encodeURIComponent(assignUserId.trim())}/placements`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      onNotification?.("Staff Assigned", `Placement saved for ${selectedStore.store_code}.`, "success");
      setShowAssignModal(false);
      setAssignUserId("");
      await loadStoreDetails(selectedStore);
      await fetchNetwork();
    } catch (err) {
      setAssignError(toFriendlyError(err));
    } finally {
      setAssignSubmitting(false);
    }
  };

  const handleDeleteProfile = async (prof: VisibilityScopeProfileDto) => {
    try {
      await chainStoreService.deleteVisibilityProfile(prof.id);
      onNotification?.("Policy Removed", `${prof.profile_code} removed.`, "info");
      await fetchProfiles();
    } catch (err) {
      onNotification?.("Unable to Remove Policy", toFriendlyError(err), "error");
    }
  };

  const kpis = useMemo(() => {
    const branches = nodes.filter((n) => n.node_kind === "INTERNAL_BRANCH").length;
    const warehouses = nodes.filter((n) => n.node_kind === "WAREHOUSE").length;
    const partners = nodes.filter((n) => n.node_kind === "PARTNER_STORE").length;
    const inwardReady = nodes.filter((n) => n.policy.allow_goods_inward).length;
    return [
      { label: "Total Nodes", value: nodes.length },
      { label: "Branches", value: branches },
      { label: "Warehouses", value: warehouses },
      { label: "SIS / Partners", value: partners },
      { label: "Visibility Zones", value: visibilityGroups.length },
      { label: "Inward Enabled", value: inwardReady },
    ];
  }, [nodes, visibilityGroups]);

  return (
    <div className="flex h-full w-full max-w-none flex-col overflow-hidden bg-[#F5F7FA]">
      <PageHeader
        title="HO Chain Stores & Multi-Brand Visibility"
        subtitle="Manage head office & retail store network, transfer gates, franchise terms, Stock across Chain, and multi-principal isolation"
        icon={<Building2 className="h-5 w-5" />}
        kpis={kpis}
        primaryAction={{
          label:
            activeTab === "godowns"
              ? `Add ${locationCaption}`
              : activeTab === "visibility"
              ? "New Visibility Policy"
              : "Add Chain Store",
          icon: <Plus className="h-4 w-4" />,
          onClick: () => {
            if (activeTab === "godowns") {
              setGodownCreateTrigger((n) => n + 1);
            } else if (activeTab === "visibility") {
              setEditingProfile(null);
              setShowProfileModal(true);
            } else {
              setEditingNode(null);
              setShowStoreModal(true);
            }
          },
        }}
        secondaryActions={[
          {
            label: "Refresh",
            icon: <RefreshCw className="h-3.5 w-3.5" />,
            onClick: () => {
              void fetchNetwork();
              if (activeTab === "chain-stock") void fetchChainStock();
              if (activeTab === "visibility") void fetchProfiles();
            },
          },
        ]}
      />

      <SubNavTabs
        activeTabId={activeTab}
        onChange={(id) => setActiveTab(id as StoreDirectoryTabId)}
        tabs={[
          { id: "godowns", label: `My Shop ${locationCaption}s`, icon: <Warehouse className="h-3.5 w-3.5" /> },
          { id: "network", label: "HO Chain Stores Network", icon: <Store className="h-3.5 w-3.5" /> },
          { id: "chain-stock", label: "Stock across Chain", icon: <Package className="h-3.5 w-3.5" /> },
          { id: "visibility", label: "Multi-Brand & Principal Visibility", icon: <Eye className="h-3.5 w-3.5" /> },
          { id: "franchisee", label: "Franchisee & HO Sync", icon: <ArrowLeftRight className="h-3.5 w-3.5" /> },
        ]}
        rightSlot={
          myScope && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700 whitespace-nowrap">
              {myScope.mask_cost_and_margin ? (
                <Lock className="h-3 w-3 text-amber-600" />
              ) : (
                <ShieldCheck className="h-3 w-3 text-emerald-600" />
              )}
              <span>
                Active View: <strong>{myScope.profile_name}</strong>
              </span>
            </span>
          )
        }
      />

      {activeTab === "godowns" && (
        <GodownManagementPanel
          externalCreateTrigger={godownCreateTrigger}
          onRefreshNetwork={() => {
            void fetchNetwork();
            void loadMetadata();
          }}
          onNotification={onNotification}
        />
      )}

      {(activeTab === "network" || activeTab === "franchisee") && (
        <div className="flex flex-1 flex-col overflow-hidden px-4 py-3 lg:px-6">
          <FilterBar
            searchQuery={search}
            onSearchChange={setSearch}
            searchPlaceholder="Search store code, name, city, or visibility group... (/)"
            activeFilterId={nodeTypeFilter}
            onFilterChange={setNodeTypeFilter}
            filterOptions={[
              { id: "ALL", label: "All" },
              { id: "HEAD_OFFICE", label: "HO" },
              { id: "COCO_RETAIL", label: "COCO" },
              { id: "FOFO_FRANCHISE", label: "Franchisee" },
              { id: "WAREHOUSE", label: "Warehouse" },
              { id: "SIS_PARTNER", label: "SIS" },
            ]}
            rightSlot={
              <div className="flex items-center gap-2 text-xs">
                <select
                  aria-label="Filter by Visibility Group"
                  value={visGroupFilter}
                  onChange={(e) => setVisGroupFilter(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                >
                  <option value="ALL">All Visibility Zones</option>
                  {visibilityGroups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <span className="font-mono text-slate-500 whitespace-nowrap">
                  {filteredNodes.length} nodes
                </span>
              </div>
            }
          />

          <div className="mt-3 flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full table-auto border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Chain Store / Location</th>
                  <th className="px-4 py-2.5">Type</th>
                  <th className="px-4 py-2.5">Visibility Group</th>
                  <th className="px-4 py-2.5">Movement Gates</th>
                  <th className="px-4 py-2.5">Factors / Margin</th>
                  <th className="px-4 py-2.5 text-center">Staff</th>
                  <th className="px-4 py-2.5 text-center">Status</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-500">
                      <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-[#0B2D6B]" />
                      Loading HO Chain Store network...
                    </td>
                  </tr>
                ) : filteredNodes.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-500">
                      No chain stores match the current filter. Click &ldquo;Add Chain Store&rdquo; to register one.
                    </td>
                  </tr>
                ) : (
                  filteredNodes.map((node) => {
                    const badge = NODE_TYPE_BADGE[node.policy.chain_node_type] || {
                      label: node.policy.chain_node_type,
                      cls: "bg-slate-100 text-slate-700",
                    };
                    return (
                      <tr
                        key={node.id}
                        onClick={() => loadStoreDetails(node)}
                        className="cursor-pointer transition-colors hover:bg-slate-50"
                      >
                        <td className="px-4 py-2.5 font-mono font-bold text-[#0B2D6B] whitespace-nowrap">
                          {node.store_code}
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900">{node.store_name}</div>
                          <div className="text-[11px] text-slate-500">
                            {node.city || node.state ? `${node.city}${node.state ? `, ${node.state}` : ""}` : node.host_name}
                            {node.policy.shoper_comp_code ? ` · Comp: ${node.policy.shoper_comp_code}` : ""}
                          </div>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                          {node.policy.visibility_group_code || "MAIN_CHAIN"}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 text-[10px] font-semibold">
                            <span
                              className={`rounded px-1.5 py-0.5 ${
                                node.policy.allow_goods_inward ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                              }`}
                            >
                              IN {node.policy.allow_goods_inward ? "ON" : "OFF"}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 ${
                                node.policy.allow_goods_outward ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                              }`}
                            >
                              OUT {node.policy.allow_goods_outward ? "ON" : "OFF"}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[11px] text-slate-600 whitespace-nowrap">
                          B:{Number(node.policy.buying_factor).toFixed(2)} / S:{Number(node.policy.selling_factor).toFixed(2)}
                          {node.policy.franchise_margin_pct != null ? ` · M:${node.policy.franchise_margin_pct}%` : ""}
                        </td>
                        <td className="px-4 py-2.5 text-center font-mono font-semibold text-slate-800 whitespace-nowrap">
                          {node.assigned_staff_count}
                        </td>
                        <td className="px-4 py-2.5 text-center whitespace-nowrap">
                          <span
                            className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                              node.status === "ACTIVE" ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {node.status}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setEditingNode(node);
                                setShowStoreModal(true);
                              }}
                              className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              <Edit3 className="h-3 w-3" />
                              Policy
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                void loadStoreDetails(node);
                              }}
                              className="rounded border border-[#0B2D6B]/30 bg-blue-50/70 px-2.5 py-1 text-[11px] font-semibold text-[#0B2D6B] hover:bg-blue-100"
                            >
                              Store 360
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === "chain-stock" && (
        <div className="flex flex-1 flex-col overflow-hidden px-4 py-3 lg:px-6">
          <FilterBar
            searchQuery={stockQuery}
            onSearchChange={setStockQuery}
            searchPlaceholder="Search SKU, Style, Barcode, Item Name, or Brand... (/)"
            rightSlot={
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  aria-label="Filter by Brand"
                  value={stockBrand}
                  onChange={(e) => setStockBrand(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                >
                  <option value="">All Permitted Brands</option>
                  {metadata.brands.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter by Principal"
                  value={stockPrincipal}
                  onChange={(e) => setStockPrincipal(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                >
                  <option value="">All Principals</option>
                  {metadata.principals.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Filter Stock by Visibility Group"
                  value={stockVisGroup}
                  onChange={(e) => setStockVisGroup(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700"
                >
                  <option value="">All Visibility Zones</option>
                  {visibilityGroups.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
                <label className="flex items-center gap-1.5 text-xs font-medium text-slate-700 whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => setInStockOnly(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300"
                  />
                  In Stock Only
                </label>
                {chainStock && (
                  <span className="font-mono text-xs text-slate-600 whitespace-nowrap">
                    {chainStock.summary.skus_shown} SKUs · {chainStock.summary.total_chain_qty} Units
                  </span>
                )}
              </div>
            }
          />

          <div className="mt-3 flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full table-auto border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">SKU / Barcode</th>
                  <th className="px-4 py-2.5">Item & Style</th>
                  <th className="px-4 py-2.5">Brand</th>
                  <th className="px-4 py-2.5 text-right">MRP</th>
                  <th className="px-4 py-2.5 text-right">Cost</th>
                  <th className="px-4 py-2.5 text-right">Chain Qty</th>
                  <th className="px-4 py-2.5">Warehouses / Branches</th>
                  <th className="px-4 py-2.5">Partner Stores (SIS)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {stockLoading ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-500">
                      <RefreshCw className="mx-auto mb-2 h-5 w-5 animate-spin text-[#0B2D6B]" />
                      Calculating live Stock across Chain...
                    </td>
                  </tr>
                ) : !chainStock || chainStock.rows.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-500">
                      No matching inventory found under your active Brand / Principal visibility scope.
                    </td>
                  </tr>
                ) : (
                  chainStock.rows.map((row) => (
                    <tr key={row.product_id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#0B2D6B] whitespace-nowrap">
                        <div>{row.sku}</div>
                        {row.barcode && <div className="text-[10px] text-slate-400">{row.barcode}</div>}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="font-semibold text-slate-900">{row.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {row.style_code || "No Style"}
                          {row.color ? ` · ${row.color}` : ""}
                          {row.size ? ` · Sz ${row.size}` : ""}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-800">
                          {row.brand}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">
                        ₹{row.mrp.toFixed(2)}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono whitespace-nowrap">
                        {row.cost_masked ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                            <Lock className="h-2.5 w-2.5" />
                            Masked
                          </span>
                        ) : (
                          `₹${(row.cost_price ?? 0).toFixed(2)}`
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-sm font-bold text-emerald-700 whitespace-nowrap">
                        {row.total_chain_qty}
                      </td>
                      <td className="px-4 py-2.5">
                        {row.warehouses.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {row.warehouses.map((w) => (
                              <span
                                key={w.code}
                                className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-blue-800 whitespace-nowrap"
                              >
                                {w.code}: {w.qty}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {row.partner_stores.length === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {row.partner_stores.map((p) => (
                              <span
                                key={p.code}
                                className="rounded border border-purple-200 bg-purple-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-purple-800 whitespace-nowrap"
                              >
                                {p.code}: {p.qty}
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === "visibility" && (
        <div className="flex flex-1 flex-col overflow-hidden px-4 py-3 lg:px-6">
          <div className="flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full table-auto border-collapse text-left text-xs">
              <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-[11px] font-bold uppercase tracking-wider text-slate-600">
                <tr>
                  <th className="px-4 py-2.5">Code</th>
                  <th className="px-4 py-2.5">Policy Name</th>
                  <th className="px-4 py-2.5">Subject</th>
                  <th className="px-4 py-2.5">Mode</th>
                  <th className="px-4 py-2.5">Brands & Principals Allowed</th>
                  <th className="px-4 py-2.5">Chain Zones & Branches</th>
                  <th className="px-4 py-2.5 text-center">Cost Masking</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {profilesLoading ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-500">
                      Loading Multi-Brand & Principal Visibility policies...
                    </td>
                  </tr>
                ) : profiles.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-12 text-center text-slate-500">
                      No visibility scope policies defined yet. Click &ldquo;New Visibility Policy&rdquo; to add one.
                    </td>
                  </tr>
                ) : (
                  profiles.map((prof) => (
                    <tr key={prof.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2.5 font-mono font-bold text-[#0B2D6B] whitespace-nowrap">
                        {prof.profile_code}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900">{prof.name}</td>
                      <td className="px-4 py-2.5 font-mono text-[11px] whitespace-nowrap">
                        {prof.subject_type}: {prof.subject_id}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            prof.scope_mode === "ALL_ACCESS"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-blue-50 text-[#0B2D6B]"
                          }`}
                        >
                          {prof.scope_mode === "ALL_ACCESS" ? "All Access" : "Scoped"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        {prof.scope_mode === "ALL_ACCESS" ? (
                          <span className="text-slate-500">All Brands & Principals</span>
                        ) : (
                          <div className="flex flex-wrap gap-1">
                            {(prof.allowed_brands || []).map((b) => (
                              <span key={b} className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">
                                Brand: {b}
                              </span>
                            ))}
                            {(prof.allowed_principal_ids || []).map((pid) => (
                              <span key={pid} className="rounded bg-orange-50 px-1.5 py-0.5 text-[10px] font-semibold text-orange-800">
                                Principal: {pid}
                              </span>
                            ))}
                            {!prof.allowed_brands?.length && !prof.allowed_principal_ids?.length && (
                              <span className="text-slate-400">Any Brand / Principal</span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap gap-1">
                          {(prof.allowed_visibility_groups || []).map((g) => (
                            <span key={g} className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px]">
                              {g}
                            </span>
                          ))}
                          {prof.allowed_branch_ids?.length > 0 && (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                              {prof.allowed_branch_ids.length} Branch(es)
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-center whitespace-nowrap">
                        {prof.mask_cost_and_margin ? (
                          <span className="rounded bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">MASKED</span>
                        ) : (
                          <span className="rounded bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">VISIBLE</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingProfile(prof);
                              setShowProfileModal(true);
                            }}
                            className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteProfile(prof)}
                            aria-label={`Delete ${prof.profile_code}`}
                            className="rounded border border-rose-200 bg-rose-50 p-1 text-rose-600 hover:bg-rose-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Store 360 Slide-Over Drawer (Roster, Placement History & Outlets) */}
      {selectedStore && (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-slate-950/50 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-3xl flex-col overflow-hidden border-l border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-[#0B2D6B] px-6 py-4 text-white">
              <div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-white/15 px-2 py-0.5 font-mono text-xs font-bold">
                    {selectedStore.store_code}
                  </span>
                  <h2 className="text-base font-bold">{selectedStore.store_name}</h2>
                </div>
                <div className="mt-1 flex items-center gap-4 text-xs text-slate-200">
                  <span>{selectedStore.host_name}</span>
                  <span className="flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" />
                    {selectedStore.city || "—"}, {selectedStore.state || "—"}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStore(null)}
                className="rounded-lg p-1.5 text-slate-200 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex items-center gap-3 border-b border-slate-200 bg-slate-50 px-6 pt-3 text-xs">
              <button
                type="button"
                onClick={() => setDrawerTab("ROSTER")}
                className={`flex items-center gap-1.5 border-b-2 px-3 pb-2.5 font-semibold ${
                  drawerTab === "ROSTER" ? "border-[#0B2D6B] text-[#0B2D6B]" : "border-transparent text-slate-500"
                }`}
              >
                <Users className="h-4 w-4" /> Staff Roster ({rosterData.length})
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab("HISTORY")}
                className={`flex items-center gap-1.5 border-b-2 px-3 pb-2.5 font-semibold ${
                  drawerTab === "HISTORY" ? "border-[#0B2D6B] text-[#0B2D6B]" : "border-transparent text-slate-500"
                }`}
              >
                <History className="h-4 w-4" /> Placement History ({historyData.length})
              </button>
              <button
                type="button"
                onClick={() => setDrawerTab("CUSTOMERS")}
                className={`flex items-center gap-1.5 border-b-2 px-3 pb-2.5 font-semibold ${
                  drawerTab === "CUSTOMERS" ? "border-[#0B2D6B] text-[#0B2D6B]" : "border-transparent text-slate-500"
                }`}
              >
                <Layers className="h-4 w-4" /> Serviced Outlets ({customerData.length})
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6 text-xs">
              {drawerLoading ? (
                <div className="py-12 text-center text-slate-500">Loading store roster & history...</div>
              ) : drawerTab === "ROSTER" ? (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold uppercase tracking-wider text-slate-500">Active Staff Placements</h3>
                    <button
                      type="button"
                      onClick={() => setShowAssignModal(true)}
                      className="flex items-center gap-1.5 rounded-lg bg-[#F16906] px-3 py-1.5 font-semibold text-white"
                    >
                      <UserPlus className="h-3.5 w-3.5" /> Assign Staff
                    </button>
                  </div>
                  {rosterData.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 p-6 text-center text-slate-500">
                      No active staff assigned to this location.
                    </div>
                  ) : (
                    rosterData.map((s) => (
                      <div key={s.placement_id} className="flex items-center justify-between rounded-lg border border-slate-200 p-3.5">
                        <div>
                          <div className="font-bold text-slate-900">{s.name}</div>
                          <div className="text-[11px] text-slate-500">
                            {s.role_at_location} · {s.effective_from}
                          </div>
                        </div>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            s.verified_attendance.is_present
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {s.verified_attendance.is_present ? "Present Today" : "Not Logged"}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              ) : drawerTab === "HISTORY" ? (
                historyData.length === 0 ? (
                  <div className="rounded-lg border border-slate-200 p-6 text-center text-slate-500">
                    No historical placement records found.
                  </div>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 text-slate-500">
                      <tr>
                        <th className="py-2">Staff</th>
                        <th className="py-2">Role</th>
                        <th className="py-2">Effective Range</th>
                        <th className="py-2">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {historyData.map((h) => (
                        <tr key={h.id}>
                          <td className="py-2 font-semibold">{h.staff_name}</td>
                          <td className="py-2 font-mono">{h.role_at_location}</td>
                          <td className="py-2 font-mono">{h.effective_from} → {h.effective_to || "Present"}</td>
                          <td className="py-2">{h.status}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )
              ) : customerData.length === 0 ? (
                <div className="rounded-lg border border-slate-200 p-6 text-center text-slate-500">
                  No customer outlets linked to this location.
                </div>
              ) : (
                customerData.map((c) => (
                  <div key={c.delivery_location_id} className="flex items-center justify-between rounded-lg border border-slate-200 p-3.5">
                    <div>
                      <div className="font-bold">{c.customer_name}</div>
                      <div className="text-[11px] text-slate-500">{c.location_name}</div>
                    </div>
                    <div className="font-mono font-bold text-emerald-700">₹{c.outstanding.toFixed(2)}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {showAssignModal && selectedStore && (
        <div className="fixed inset-0 z-60 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Assign Staff to {selectedStore.store_code}</h3>
              <button type="button" onClick={() => setShowAssignModal(false)}>
                <X className="h-4 w-4 text-slate-500" />
              </button>
            </div>
            {assignError && (
              <div className="flex items-center gap-2 rounded-lg border border-rose-200 bg-rose-50 p-2.5 text-xs text-rose-700">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{assignError}</span>
              </div>
            )}
            <form onSubmit={handleCreatePlacement} className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block font-semibold">Staff User ID *</label>
                <input
                  type="text"
                  required
                  value={assignUserId}
                  onChange={(e) => setAssignUserId(e.target.value)}
                  placeholder="Enter staff user ID..."
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Role at Location *</label>
                <select
                  value={assignRole}
                  onChange={(e) => setAssignRole(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="STORE_MANAGER">Store Manager</option>
                  <option value="PRIMARY_REPRESENTATIVE">Primary Representative</option>
                  <option value="SALES_REPRESENTATIVE">Sales Representative / Promoter</option>
                  <option value="CASHIER">Cashier</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">Effective From *</label>
                <input
                  type="date"
                  required
                  value={assignEffectiveFrom}
                  onChange={(e) => setAssignEffectiveFrom(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAssignModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={assignSubmitting}
                  className="rounded-lg bg-[#0B2D6B] px-4 py-2 font-bold text-white"
                >
                  {assignSubmitting ? "Saving..." : "Confirm Placement"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ChainStoreEditorModal
        open={showStoreModal}
        editingNode={editingNode}
        metadata={metadata}
        existingGroups={visibilityGroups}
        onClose={() => setShowStoreModal(false)}
        onSaved={() => {
          void fetchNetwork();
          void loadMetadata();
        }}
        onNotify={onNotification}
      />

      <VisibilityProfileModal
        open={showProfileModal}
        editingProfile={editingProfile}
        metadata={metadata}
        existingGroups={visibilityGroups}
        onClose={() => setShowProfileModal(false)}
        onSaved={() => void fetchProfiles()}
        onNotify={onNotification}
      />
    </div>
  );
};
