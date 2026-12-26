/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.5.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Simple Shoper-Style Godown & Branch Default Management
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  Star,
  Warehouse,
  X,
} from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";
import { useLocationUiConfig } from "../../utils/locationPreferences.ts";

export interface ManagedGodown {
  id: string;
  code: string;
  name: string;
  branch_id?: string | null;
  is_default_for_branch: boolean;
  is_central_godown: boolean;
  is_transit: boolean;
  is_active: boolean;
  address?: string | null;
  city?: string | null;
  state?: string | null;
  pincode?: string | null;
  phone?: string | null;
}

export interface BranchSummary {
  id: string;
  code?: string;
  name: string;
}

interface GodownFormState {
  code: string;
  name: string;
  branch_id: string;
  is_default_for_branch: boolean;
  is_central_godown: boolean;
  city: string;
  state: string;
  pincode: string;
  address: string;
  phone: string;
  is_active: boolean;
}

export interface GodownManagementPanelProps {
  externalCreateTrigger?: number;
  onRefreshNetwork?: () => void;
  onNotification?: (
    title: string,
    message: string,
    type?: "success" | "error" | "info" | "warning"
  ) => void;
}

export const GodownManagementPanel: React.FC<GodownManagementPanelProps> = ({
  externalCreateTrigger = 0,
  onRefreshNetwork,
  onNotification,
}) => {
  const locationUi = useLocationUiConfig();
  const caption = locationUi.locationCaption || "Godown";

  const [godowns, setGodowns] = useState<ManagedGodown[]>([]);
  const [branches, setBranches] = useState<BranchSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState("");
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [editingGodown, setEditingGodown] = useState<ManagedGodown | null>(null);
  const [showModal, setShowModal] = useState(false);

  const [form, setForm] = useState<GodownFormState>({
    code: "",
    name: "",
    branch_id: "",
    is_default_for_branch: false,
    is_central_godown: false,
    city: "",
    state: "",
    pincode: "",
    address: "",
    phone: "",
    is_active: true,
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [whRes, brRes] = await Promise.all([
        apiFetchV1<ManagedGodown[]>("/wms/warehouses"),
        apiFetchV1<any>("/wms/branches").catch(() => []),
      ]);
      setGodowns(Array.isArray(whRes) ? whRes : []);
      const brList = Array.isArray(brRes)
        ? brRes
        : Array.isArray(brRes?.branches)
        ? brRes.branches
        : [];
      setBranches(brList);
    } catch (err) {
      onNotification?.("Unable to Load Godowns", toFriendlyError(err), "error");
    } finally {
      setLoading(false);
    }
  }, [onNotification]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = useCallback(() => {
    setEditingGodown(null);
    setForm({
      code: "",
      name: "",
      branch_id: branches[0]?.id || "",
      is_default_for_branch: godowns.filter((g) => !g.is_transit).length === 0,
      is_central_godown: false,
      city: "",
      state: "",
      pincode: "",
      address: "",
      phone: "",
      is_active: true,
    });
    setShowModal(true);
  }, [branches, godowns]);

  useEffect(() => {
    if (externalCreateTrigger > 0) {
      openCreateModal();
    }
  }, [externalCreateTrigger, openCreateModal]);

  const openEditModal = (g: ManagedGodown) => {
    setEditingGodown(g);
    setForm({
      code: g.code,
      name: g.name,
      branch_id: g.branch_id || branches[0]?.id || "",
      is_default_for_branch: Boolean(g.is_default_for_branch),
      is_central_godown: Boolean(g.is_central_godown),
      city: g.city || "",
      state: g.state || "",
      pincode: g.pincode || "",
      address: g.address || "",
      phone: g.phone || "",
      is_active: g.is_active !== false,
    });
    setShowModal(true);
  };

  const branchLabel = useCallback(
    (branchId?: string | null) => {
      if (!branchId) return "All / Shared";
      const found = branches.find((b) => b.id === branchId);
      return found ? `${found.name}${found.code ? ` (${found.code})` : ""}` : branchId;
    },
    [branches]
  );

  const handleSetBillingDefault = async (g: ManagedGodown) => {
    setSaving(true);
    try {
      await apiFetchV1(`/wms/warehouses/${g.id}`, {
        method: "PUT",
        body: JSON.stringify({
          is_default_for_branch: true,
          branch_id: g.branch_id || undefined,
        }),
      });
      onNotification?.(
        "Billing Default Updated",
        `[${g.code}] ${g.name} is now the default ${caption.toLowerCase()} for billing.`,
        "success"
      );
      await loadData();
      onRefreshNetwork?.();
    } catch (err) {
      onNotification?.("Update Failed", toFriendlyError(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (g: ManagedGodown) => {
    setSaving(true);
    try {
      await apiFetchV1(`/wms/warehouses/${g.id}`, {
        method: "PUT",
        body: JSON.stringify({ is_active: !g.is_active }),
      });
      onNotification?.(
        "Status Updated",
        `[${g.code}] ${g.name} marked ${!g.is_active ? "Active" : "Inactive"}.`,
        "success"
      );
      await loadData();
      onRefreshNetwork?.();
    } catch (err) {
      onNotification?.("Update Failed", toFriendlyError(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      onNotification?.("Name Required", `Please enter a ${caption.toLowerCase()} name.`, "warning");
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, any> = {
        name: form.name.trim(),
        branch_id: form.branch_id || null,
        is_default_for_branch: form.is_default_for_branch,
        is_central_godown: form.is_central_godown,
        city: form.city.trim() || null,
        state: form.state.trim() || null,
        pincode: form.pincode.trim() || null,
        address: form.address.trim() || null,
        phone: form.phone.trim() || null,
        is_active: form.is_active,
      };
      if (!editingGodown) {
        if (form.code.trim()) payload.code = form.code.trim().toUpperCase();
        await apiFetchV1("/wms/warehouses", {
          method: "POST",
          body: JSON.stringify(payload),
        });
        onNotification?.(
          `${caption} Created`,
          `${form.name.trim()} is ready for GRN, Billing & Stock Shifting.`,
          "success"
        );
      } else {
        await apiFetchV1(`/wms/warehouses/${editingGodown.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        onNotification?.(
          `${caption} Updated`,
          `${form.name.trim()} settings saved.`,
          "success"
        );
      }
      setShowModal(false);
      await loadData();
      onRefreshNetwork?.();
    } catch (err) {
      onNotification?.("Save Failed", toFriendlyError(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return godowns
      .filter((g) => !g.is_transit)
      .filter((g) => {
        if (branchFilter !== "ALL" && (g.branch_id || "") !== branchFilter) {
          return false;
        }
        if (!q) return true;
        return (
          g.code.toLowerCase().includes(q) ||
          g.name.toLowerCase().includes(q) ||
          (g.city || "").toLowerCase().includes(q)
        );
      });
  }, [godowns, branchFilter, search]);

  return (
    <div className="flex flex-1 flex-col overflow-hidden px-4 py-3 lg:px-6 space-y-3" data-testid="godown-management-panel">
      {/* Filter + Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={`Search ${caption.toLowerCase()} code, name, or city...`}
              className="w-full pl-9 pr-3 py-1.5 rounded-lg border border-slate-200 text-xs focus:outline-none focus:border-[#0B2D6B]"
            />
          </div>
          <select
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 focus:outline-none focus:border-[#0B2D6B]"
          >
            <option value="ALL">All Branches ({branches.length})</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          data-testid="add-godown-btn"
          onClick={openCreateModal}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#0B2D6B] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#092354] cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Add {caption}
        </button>
      </div>

      {/* Table */}
      <div className="flex-1 overflow-auto rounded-xl border border-slate-200 bg-white shadow-2xs">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="bg-slate-50 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase">
            <tr>
              <th className="py-2.5 px-4">{caption}</th>
              <th className="py-2.5 px-4">Attached Branch</th>
              <th className="py-2.5 px-4">Location</th>
              <th className="py-2.5 px-4">Billing Default</th>
              <th className="py-2.5 px-4">Status</th>
              <th className="py-2.5 px-4 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {loading && filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  Loading {caption.toLowerCase()}s...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-10 text-center text-slate-400">
                  No {caption.toLowerCase()}s configured yet. Click &ldquo;Add {caption}&rdquo; to create one.
                </td>
              </tr>
            ) : (
              filtered.map((g) => (
                <tr key={g.id} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-4">
                    <div className="flex items-center gap-2">
                      <Warehouse className="w-4 h-4 text-[#0B2D6B] shrink-0" />
                      <div>
                        <div className="font-bold text-slate-900">
                          {g.name}{" "}
                          <span className="font-mono text-[11px] font-semibold text-slate-500">
                            [{g.code}]
                          </span>
                        </div>
                        {g.is_central_godown && (
                          <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 text-[10px] font-semibold">
                            Central Distribution Depot
                          </span>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-4 text-slate-700 font-medium">
                    {branchLabel(g.branch_id)}
                  </td>
                  <td className="py-2.5 px-4 text-slate-500">
                    {[g.city, g.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="py-2.5 px-4">
                    {g.is_default_for_branch ? (
                      <span
                        data-testid={`billing-default-badge-${g.code}`}
                        className="inline-flex items-center gap-1 rounded-full bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700"
                      >
                        <Star className="w-3 h-3 fill-emerald-600 text-emerald-600" />
                        Default for Billing
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={saving || !g.is_active}
                        data-testid={`set-billing-default-${g.code}`}
                        onClick={() => handleSetBillingDefault(g)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:border-[#0B2D6B] hover:text-[#0B2D6B] disabled:opacity-40 cursor-pointer"
                      >
                        Set as Billing Default
                      </button>
                    )}
                  </td>
                  <td className="py-2.5 px-4">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        g.is_active
                          ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          : "bg-slate-100 text-slate-500 border border-slate-200"
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      {g.is_active ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="py-2.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => openEditModal(g)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                    >
                      <Edit3 className="w-3 h-3" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleToggleActive(g)}
                      className="inline-flex items-center rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      {g.is_active ? "Deactivate" : "Activate"}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Add / Edit Godown Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl border border-slate-200 overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3.5 bg-[#0B2D6B] text-white">
              <div className="flex items-center gap-2">
                <Warehouse className="w-4 h-4" />
                <h3 className="text-sm font-bold">
                  {editingGodown ? `Edit ${caption}` : `Add New ${caption}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 rounded hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSave} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {caption} Code (optional)
                  </label>
                  <input
                    type="text"
                    disabled={Boolean(editingGodown)}
                    value={form.code}
                    onChange={(e) => setForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                    placeholder="Auto-generated if blank"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    {caption} Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
                    placeholder={`e.g. Back ${caption} or Floor-1`}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Attached Branch / Store
                </label>
                <select
                  value={form.branch_id}
                  onChange={(e) => setForm((p) => ({ ...p, branch_id: e.target.value }))}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2"
                >
                  <option value="">Shared Across Branches</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex flex-wrap gap-4 py-1">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_default_for_branch}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, is_default_for_branch: e.target.checked }))
                    }
                  />
                  Default {caption} for Billing
                </label>
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={form.is_central_godown}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, is_central_godown: e.target.checked }))
                    }
                  />
                  Central Distribution Depot
                </label>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">City</label>
                  <input
                    type="text"
                    value={form.city}
                    onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">State</label>
                  <input
                    type="text"
                    value={form.state}
                    onChange={(e) => setForm((p) => ({ ...p, state: e.target.value }))}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pincode</label>
                  <input
                    type="text"
                    maxLength={6}
                    value={form.pincode}
                    onChange={(e) => setForm((p) => ({ ...p, pincode: e.target.value }))}
                    placeholder="6 digits"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-[#0B2D6B] px-4 py-2 font-bold text-white hover:bg-[#092354] cursor-pointer disabled:opacity-50"
                >
                  {saving ? "Saving..." : editingGodown ? "Save Changes" : `Create ${caption}`}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
