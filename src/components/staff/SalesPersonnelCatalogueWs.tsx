/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.0.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Source Module: Catalogue -> Personnel Catalogue (Floor Salespeople & Billing Roster)
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  BadgeCheck,
  Pencil,
  Plus,
  RefreshCw,
  Shield,
  Store,
  UserCheck,
  Users,
  WalletCards,
  X,
} from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";
import { PageHeader } from "../ui/PageHeader.tsx";
import { SubNavTabs } from "../ui/SubNavTabs.tsx";
import { FilterBar } from "../ui/FilterBar.tsx";
import { DataTableWrapper } from "../ui/DataTableWrapper.tsx";

export interface PersonnelCatalogueRecord {
  id: string;
  code?: string | null;
  person_name: string;
  user_id?: string | null;
  mobile?: string | null;
  roles: string[];
  participant_role?: string;
  allow_in_billing: boolean;
  status: string;
  is_active: boolean;
  deactivation_reason?: string | null;
  deactivated_at?: string | null;
  created_at?: string;
}

interface BillingRosterRecord {
  id: string;
  participantId?: string;
  code: string;
  name: string;
  role: string;
  counter?: string;
  mobile?: string;
  status?: string;
  allowInBilling?: boolean;
  isSystemUser?: boolean;
}

export interface SalesPersonnelCatalogueWsProps {
  currentUser?: { id?: string; role?: string; name?: string } | null;
  onNotification?: (
    title: string,
    message: string,
    type: "success" | "error" | "info" | "warning"
  ) => void;
  onNavigate?: (moduleId: string) => void;
}

type CatalogueTab = "floor" | "billing_roster";
type StatusFilter = "all" | "enabled" | "hidden" | "inactive";

const ROLE_OPTIONS = [
  { value: "SALESPERSON", label: "Floor Salesperson" },
  { value: "PROMOTER", label: "Brand Promoter" },
  { value: "REFERRER", label: "Referrer / Stylist" },
  { value: "DRIVER", label: "Delivery Staff" },
];

export const SalesPersonnelCatalogueWs: React.FC<SalesPersonnelCatalogueWsProps> = ({
  onNotification,
  onNavigate,
}) => {
  const [activeTab, setActiveTab] = useState<CatalogueTab>("floor");
  const [personnel, setPersonnel] = useState<PersonnelCatalogueRecord[]>([]);
  const [billingRoster, setBillingRoster] = useState<BillingRosterRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  // Create / Edit Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<PersonnelCatalogueRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formState, setFormState] = useState({
    code: "",
    person_name: "",
    mobile: "",
    role: "SALESPERSON",
    allow_in_billing: true,
    is_active: true,
    deactivation_reason: "",
  });

  const loadPersonnel = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await apiFetchV1<PersonnelCatalogueRecord[]>(
        "/staff/personnel?active_only=false"
      );
      setPersonnel(Array.isArray(data) ? data : []);
    } catch (err) {
      setErrorMsg(
        toFriendlyError(err, "We couldn't load the sales personnel list right now. Try refreshing.")
      );
    } finally {
      setLoading(false);
    }
  }, []);

  const loadBillingRoster = useCallback(async () => {
    setRosterLoading(true);
    setErrorMsg(null);
    try {
      const res = await apiFetchV1<{ items?: BillingRosterRecord[] }>(
        "/staff?limit=200"
      );
      const items = Array.isArray(res) ? res : res?.items;
      setBillingRoster(
        Array.isArray(items)
          ? items.filter((item) => String(item.status || "Active").toUpperCase() === "ACTIVE")
          : []
      );
    } catch (err) {
      setErrorMsg(
        toFriendlyError(err, "We couldn't load the active billing staff roster right now.")
      );
    } finally {
      setRosterLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPersonnel();
    void loadBillingRoster();
  }, [loadPersonnel, loadBillingRoster]);

  const openCreateModal = () => {
    setEditingRecord(null);
    setFormState({
      code: "",
      person_name: "",
      mobile: "",
      role: "SALESPERSON",
      allow_in_billing: true,
      is_active: true,
      deactivation_reason: "",
    });
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (record: PersonnelCatalogueRecord) => {
    setEditingRecord(record);
    setFormState({
      code: record.code || "",
      person_name: record.person_name || "",
      mobile: record.mobile || "",
      role: (record.roles && record.roles[0]) || record.participant_role || "SALESPERSON",
      allow_in_billing: Boolean(record.allow_in_billing),
      is_active: Boolean(record.is_active),
      deactivation_reason: record.deactivation_reason || "",
    });
    setFormError(null);
    setModalOpen(true);
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = formState.person_name.trim();
    if (!cleanName) {
      setFormError("Please enter the salesperson's name.");
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      if (editingRecord) {
        await apiFetchV1(`/staff/personnel/${editingRecord.id}`, {
          method: "PATCH",
          body: {
            code: formState.code.trim().toUpperCase() || null,
            person_name: cleanName,
            mobile: formState.mobile.trim() || null,
            roles: [formState.role],
            allow_in_billing: formState.allow_in_billing,
            is_active: formState.is_active,
            deactivation_reason: !formState.is_active ? formState.deactivation_reason.trim() || null : null,
          },
        });
        onNotification?.("Salesperson Updated", `${cleanName} details saved.`, "success");
      } else {
        await apiFetchV1("/staff/personnel", {
          method: "POST",
          body: {
            code: formState.code.trim().toUpperCase() || undefined,
            person_name: cleanName,
            mobile: formState.mobile.trim() || undefined,
            roles: [formState.role],
            allow_in_billing: formState.allow_in_billing,
          },
        });
        onNotification?.(
          "Salesperson Added",
          `${cleanName} is ready to be tagged on POS bills.`,
          "success"
        );
      }
      setModalOpen(false);
      await Promise.all([loadPersonnel(), loadBillingRoster()]);
    } catch (err) {
      setFormError(
        toFriendlyError(err, "We couldn't save this salesperson right now. Check the code and try again.")
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickToggle = async (
    record: PersonnelCatalogueRecord,
    field: "allow_in_billing" | "is_active",
    nextVal: boolean
  ) => {
    try {
      await apiFetchV1(`/staff/personnel/${record.id}`, {
        method: "PATCH",
        body: { [field]: nextVal },
      });
      setPersonnel((prev) =>
        prev.map((item) =>
          item.id === record.id
            ? {
                ...item,
                [field]: nextVal,
                ...(field === "is_active" ? { status: nextVal ? "Active" : "Inactive" } : {}),
              }
            : item
        )
      );
      onNotification?.("Updated", `${record.person_name} settings saved.`, "success");
      void loadBillingRoster();
    } catch (err) {
      const msg = toFriendlyError(err, "We couldn't update that salesperson right now.");
      setErrorMsg(msg);
      onNotification?.("Update Failed", msg, "error");
    }
  };

  const handleRosterAllowToggle = async (row: BillingRosterRecord, nextVal: boolean) => {
    try {
      if (row.isSystemUser === false || row.participantId) {
        const targetId = row.participantId || row.id;
        await apiFetchV1(`/staff/personnel/${targetId}`, {
          method: "PATCH",
          body: { allow_in_billing: nextVal },
        });
      } else {
        await apiFetchV1(`/staff/directory/${row.id}/profile`, {
          method: "PATCH",
          body: { allowInBilling: nextVal },
        });
      }
      setBillingRoster((prev) =>
        prev.map((item) => (item.id === row.id ? { ...item, allowInBilling: nextVal } : item))
      );
      onNotification?.(
        "Billing Visibility Updated",
        `${row.name} will ${nextVal ? "now appear" : "no longer appear"} in POS Billing.`,
        "success"
      );
      void loadPersonnel();
    } catch (err) {
      const msg = toFriendlyError(err, "We couldn't update billing visibility right now.");
      setErrorMsg(msg);
      onNotification?.("Update Failed", msg, "error");
    }
  };

  const filteredPersonnel = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return personnel.filter((row) => {
      if (statusFilter === "enabled" && (!row.is_active || !row.allow_in_billing)) return false;
      if (statusFilter === "hidden" && (!row.is_active || row.allow_in_billing)) return false;
      if (statusFilter === "inactive" && row.is_active) return false;
      if (!q) return true;
      const haystack = `${row.code || ""} ${row.person_name} ${row.mobile || ""} ${(row.roles || []).join(" ")}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [personnel, searchQuery, statusFilter]);

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return billingRoster;
    return billingRoster.filter((row) =>
      `${row.code} ${row.name} ${row.role} ${row.counter || ""}`.toLowerCase().includes(q)
    );
  }, [billingRoster, searchQuery]);

  const enabledPosCount = useMemo(
    () => personnel.filter((p) => p.is_active && p.allow_in_billing).length,
    [personnel]
  );

  const activeBillingRosterCount = useMemo(
    () => billingRoster.filter((r) => r.allowInBilling !== false && !["AUDITOR", "ACCOUNTANT", "VIEWER", "REPORT_USER"].includes(String(r.role || "").toUpperCase())).length,
    [billingRoster]
  );

  return (
    <div className="w-full max-w-none min-h-full flex flex-col bg-[#F5F7FA] dark:bg-slate-950">
      <PageHeader
        icon={<BadgeCheck size={18} />}
        title="Sales Personnel Catalogue"
        subtitle="Manage floor salespeople and promoters for billing attribution & incentives — no software login required."
        kpis={[
          { label: "Floor Staff", value: personnel.length, tone: "neutral" },
          { label: "Enabled in POS", value: enabledPosCount, tone: "success" },
          { label: "Total at Billing", value: activeBillingRosterCount, tone: "neutral" },
        ]}
        primaryAction={{
          id: "personnel-add-btn",
          label: "Add Salesperson",
          icon: <Plus size={15} />,
          onClick: openCreateModal,
        }}
        secondaryActions={[
          {
            id: "personnel-refresh-btn",
            label: "Refresh",
            icon: <RefreshCw size={14} className={loading || rosterLoading ? "animate-spin" : ""} />,
            onClick: () => {
              void loadPersonnel();
              void loadBillingRoster();
            },
          },
          ...(onNavigate
            ? [
                {
                  id: "personnel-incentives-btn",
                  label: "Incentive Rules",
                  icon: <WalletCards size={14} />,
                  onClick: () => onNavigate("commission-workspace"),
                },
                {
                  id: "personnel-security-btn",
                  label: "User Logins & Expiry",
                  icon: <Shield size={14} />,
                  onClick: () => onNavigate("security-management"),
                },
                {
                  id: "personnel-staff360-btn",
                  label: "Staff 360 (HR)",
                  icon: <Users size={14} />,
                  onClick: () => onNavigate("staff-management"),
                },
              ]
            : []),
        ]}
      />

      <SubNavTabs
        activeTabId={activeTab}
        onChange={(id) => setActiveTab(id as CatalogueTab)}
        tabs={[
          {
            id: "floor",
            label: "Floor Salespeople (No Login)",
            icon: <UserCheck size={14} />,
          },
          {
            id: "billing_roster",
            label: "POS Billing Staff Roster",
            icon: <Store size={14} />,
          },
        ]}
      />

      <div className="w-full max-w-none px-4 lg:px-6 py-4 space-y-3 flex-1">
        {errorMsg && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-700">
            {errorMsg}
          </div>
        )}

        <FilterBar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchPlaceholder={
            activeTab === "floor"
              ? "Search salesperson by code, name, or mobile... (/)"
              : "Search active billing staff by code, name, or role... (/)"
          }
          filterOptions={
            activeTab === "floor"
              ? [
                  { id: "all", label: `All (${personnel.length})` },
                  { id: "enabled", label: `Enabled in POS (${enabledPosCount})` },
                  {
                    id: "hidden",
                    label: `Hidden (${personnel.filter((p) => p.is_active && !p.allow_in_billing).length})`,
                  },
                  {
                    id: "inactive",
                    label: `Inactive (${personnel.filter((p) => !p.is_active).length})`,
                  },
                ]
              : []
          }
          activeFilterId={statusFilter}
          onFilterChange={(id) => setStatusFilter(id as StatusFilter)}
        />

        {activeTab === "floor" ? (
          <DataTableWrapper
            footer={
              <>
                <span>
                  Showing {filteredPersonnel.length} of {personnel.length} floor salespeople
                </span>
                <span>Press / to search · Floor salespeople do not require login passwords</span>
              </>
            }
          >
            <table className="w-full table-auto border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3 whitespace-nowrap">Code</th>
                  <th className="px-4 py-3">Salesperson Name</th>
                  <th className="px-4 py-3 whitespace-nowrap">Category / Role</th>
                  <th className="px-4 py-3 whitespace-nowrap">Mobile</th>
                  <th className="px-4 py-3 whitespace-nowrap">Show in Billing</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                      Loading floor salespeople...
                    </td>
                  </tr>
                ) : filteredPersonnel.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                      {personnel.length === 0
                        ? "No floor salespeople added yet. Click 'Add Salesperson' to create one in seconds."
                        : "No salespeople match your search or filter."}
                    </td>
                  </tr>
                ) : (
                  filteredPersonnel.map((row) => (
                    <tr
                      key={row.id}
                      className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-2.5 font-mono font-bold text-[#0B2D6B] dark:text-sky-300 whitespace-nowrap">
                        {row.code || "—"}
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                        {row.person_name}
                        {row.user_id && (
                          <span className="ml-2 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                            Has Login
                          </span>
                        )}
                        {!row.is_active && row.deactivation_reason && (
                          <div className="text-[10px] font-normal text-slate-500 mt-0.5">
                            Inactive{row.deactivated_at ? ` (${row.deactivated_at})` : ""}: {row.deactivation_reason}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                          {(row.roles && row.roles[0]) || row.participant_role || "SALESPERSON"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {row.mobile || "—"}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={row.allow_in_billing}
                            onChange={(e) =>
                              void handleQuickToggle(row, "allow_in_billing", e.target.checked)
                            }
                            className="h-3.5 w-3.5 accent-[#0B2D6B]"
                          />
                          <span
                            className={
                              row.allow_in_billing
                                ? "text-emerald-700 dark:text-emerald-400 font-semibold"
                                : "text-slate-400"
                            }
                          >
                            {row.allow_in_billing ? "Enabled" : "Hidden"}
                          </span>
                        </label>
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleQuickToggle(row, "is_active", !row.is_active)}
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition ${
                            row.is_active
                              ? "bg-emerald-100 text-emerald-700 hover:bg-emerald-200"
                              : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                          }`}
                        >
                          {row.is_active ? "Active" : "Inactive"}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                        >
                          <Pencil size={12} />
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </DataTableWrapper>
        ) : (
          <DataTableWrapper
            footer={
              <>
                <span>
                  {filteredRoster.length} billing-eligible staff &amp; floor salespeople active at POS
                </span>
                <span>
                  Excludes Auditor, Accountant, Viewer, Report User &amp; expired login accounts
                </span>
              </>
            }
          >
            <table className="w-full table-auto border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-left text-[11px] font-bold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3 whitespace-nowrap">Code</th>
                  <th className="px-4 py-3">Display Name at POS</th>
                  <th className="px-4 py-3 whitespace-nowrap">Account Type</th>
                  <th className="px-4 py-3 whitespace-nowrap">Role</th>
                  <th className="px-4 py-3 whitespace-nowrap">Counter / Area</th>
                  <th className="px-4 py-3 whitespace-nowrap">Mobile</th>
                  <th className="px-4 py-3 whitespace-nowrap">Show in POS Billing</th>
                </tr>
              </thead>
              <tbody>
                {rosterLoading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                      Loading active billing roster...
                    </td>
                  </tr>
                ) : filteredRoster.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-12 text-center text-slate-500">
                      No billing-eligible staff found matching your search.
                    </td>
                  </tr>
                ) : (
                  filteredRoster.map((row) => {
                    const isBackoffice = ["AUDITOR", "ACCOUNTANT", "VIEWER", "REPORT_USER"].includes(String(row.role || "").toUpperCase());
                    const showInPos = !isBackoffice && row.allowInBilling !== false;
                    return (
                      <tr
                        key={row.id}
                        className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50/80 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-4 py-2.5 font-mono font-bold text-[#0B2D6B] dark:text-sky-300 whitespace-nowrap">
                          {row.code}
                        </td>
                        <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-slate-100">
                          {row.name}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              row.isSystemUser === false
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-blue-50 text-[#0B2D6B] border border-blue-200"
                            }`}
                          >
                            {row.isSystemUser === false ? "Floor Salesperson" : "System Login"}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-600 dark:text-slate-300">
                          {row.role}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">
                          {row.counter || "—"}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {row.mobile || "—"}
                        </td>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {isBackoffice ? (
                            <span className="text-[11px] text-slate-400">Excluded (Back-office role)</span>
                          ) : (
                            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={showInPos}
                                onChange={(e) => void handleRosterAllowToggle(row, e.target.checked)}
                                className="h-3.5 w-3.5 accent-[#0B2D6B]"
                              />
                              <span className={showInPos ? "text-emerald-700 font-semibold" : "text-slate-400"}>
                                {showInPos ? "Enabled" : "Hidden"}
                              </span>
                            </label>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </DataTableWrapper>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between bg-[#0B2D6B] px-5 py-3.5 text-white">
              <h2 className="text-sm font-bold">
                {editingRecord ? "Edit Floor Salesperson" : "Add Floor Salesperson"}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
                className="rounded-lg p-1 text-slate-200 hover:bg-white/10 hover:text-white transition"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSaveModal} className="p-5 space-y-4">
              {formError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Short Code
                  </label>
                  <input
                    type="text"
                    maxLength={16}
                    placeholder="e.g. S01"
                    value={formState.code}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, code: e.target.value.toUpperCase() }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-mono uppercase focus:outline-none focus:border-[#0B2D6B]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Salesperson Name *
                  </label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Arjun Verma"
                    value={formState.person_name}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, person_name: e.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:border-[#0B2D6B]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Category / Role
                  </label>
                  <select
                    value={formState.role}
                    onChange={(e) => setFormState((s) => ({ ...s, role: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs bg-white focus:outline-none focus:border-[#0B2D6B]"
                  >
                    {ROLE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Mobile (Optional)
                  </label>
                  <input
                    type="tel"
                    maxLength={20}
                    placeholder="e.g. 9876543210"
                    value={formState.mobile}
                    onChange={(e) => setFormState((s) => ({ ...s, mobile: e.target.value }))}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:border-[#0B2D6B]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formState.allow_in_billing}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, allow_in_billing: e.target.checked }))
                    }
                    className="h-4 w-4 accent-[#0B2D6B]"
                  />
                  Show in POS Billing Dropdown
                </label>

                {editingRecord && (
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={formState.is_active}
                      onChange={(e) =>
                        setFormState((s) => ({ ...s, is_active: e.target.checked }))
                      }
                      className="h-4 w-4 accent-[#0B2D6B]"
                    />
                    Active Status
                  </label>
                )}
              </div>

              {editingRecord && !formState.is_active && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Reason for Deactivation (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={255}
                    placeholder="e.g. Seasonal promoter contract ended"
                    value={formState.deactivation_reason}
                    onChange={(e) =>
                      setFormState((s) => ({ ...s, deactivation_reason: e.target.value }))
                    }
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:border-[#0B2D6B]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-xl bg-[#F16906] hover:bg-[#d95b04] px-4 py-2 text-xs font-bold text-white transition disabled:opacity-50"
                >
                  {saving ? "Saving..." : editingRecord ? "Save Changes" : "Add Salesperson"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default SalesPersonnelCatalogueWs;
