/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.3.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: SMRITI Retail OS F9 Dashboard Chart Areas (A-F) Configuration Dialog
 * Capability    : @SmritiCapability("REPORTS", { entity: "report", capability: "report.f9_configure", role: "SPECIALIZED_UI", canonicalOwner: "src/components/reports/VisualReportsDashboardTab.tsx" })
 */

import React, { useEffect, useState } from "react";
import { Plus, Shield, Trash2, X } from "lucide-react";

export type F9ChartType = "Column" | "Bar" | "Line" | "Pie" | "Stacked Column";
export type F9ValueType = "QTY" | "VALUE";
export type F9DisplayType = "2D" | "3D";

export interface F9SlotConfig {
  area: "A" | "B" | "C" | "D" | "E" | "F";
  report_code: string;
  chart_type: F9ChartType;
  value_type: F9ValueType;
  display_type: F9DisplayType;
  show_values: boolean;
}

export interface F9ReportCatalogItem {
  code: string;
  name: string;
  group: string;
  supports_qty: boolean;
  supports_value: boolean;
  default_chart_type: F9ChartType;
  is_custom?: boolean;
}

export interface F9NamedConfig {
  id: string;
  name: string;
  is_system?: boolean;
  apply_to_all_users: boolean;
  is_default_for_user: boolean;
  financial_year_mode: "CURRENT" | "PREVIOUS";
  slots: F9SlotConfig[];
}

export interface F9AccessPolicy {
  can_view_dashboard: boolean;
  can_view_summary: boolean;
  restricted_report_codes: string[];
  role_policies?: Record<string, {
    can_view_dashboard: boolean;
    can_view_summary: boolean;
    restricted_report_codes: string[];
  }>;
}

interface F9ConfigureModalProps {
  isOpen: boolean;
  slots: F9SlotConfig[];
  reports: F9ReportCatalogItem[];
  configs: F9NamedConfig[];
  activeConfigId: string;
  financialYearMode: "CURRENT" | "PREVIOUS";
  userRole?: string;
  policy?: F9AccessPolicy;
  onApply: (slots: F9SlotConfig[], fyMode: "CURRENT" | "PREVIOUS") => void;
  onSaveConfig: (payload: {
    config_id?: string;
    name: string;
    slots: F9SlotConfig[];
    financial_year_mode: "CURRENT" | "PREVIOUS";
    apply_to_all_users: boolean;
    set_as_default: boolean;
  }) => Promise<void>;
  onDeleteConfig: (configId: string) => Promise<void>;
  onCreateCustomReport: (payload: {
    name: string;
    dimension: string;
    metric: string;
    chart_type: F9ChartType;
  }) => Promise<F9ReportCatalogItem | null>;
  onSaveRestrictions?: (rolePolicies: Record<string, any>) => Promise<void>;
  onClose: () => void;
}

const CHART_TYPES: F9ChartType[] = ["Column", "Bar", "Line", "Pie", "Stacked Column"];

export const F9ConfigureModal: React.FC<F9ConfigureModalProps> = ({
  isOpen,
  slots,
  reports,
  configs,
  activeConfigId,
  financialYearMode,
  userRole,
  policy,
  onApply,
  onSaveConfig,
  onDeleteConfig,
  onCreateCustomReport,
  onSaveRestrictions,
  onClose,
}) => {
  const [draftSlots, setDraftSlots] = useState<F9SlotConfig[]>(slots);
  const [draftFyMode, setDraftFyMode] = useState<"CURRENT" | "PREVIOUS">(financialYearMode);
  const [selectedConfigId, setSelectedConfigId] = useState<string>(activeConfigId);
  const [configName, setConfigName] = useState<string>("");
  const [applyToAllUsers, setApplyToAllUsers] = useState<boolean>(false);
  const [setAsDefault, setSetAsDefault] = useState<boolean>(false);
  const [saving, setSaving] = useState(false);

  const [showCustomBuilder, setShowCustomBuilder] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customDim, setCustomDim] = useState("category");
  const [customMetric, setCustomMetric] = useState("sales");
  const [customChartType, setCustomChartType] = useState<F9ChartType>("Column");

  const [showAccessPanel, setShowAccessPanel] = useState(false);
  const [cashierViewDash, setCashierViewDash] = useState(true);
  const [cashierViewSummary, setCashierViewSummary] = useState(false);
  const [cashierHideMargin, setCashierHideMargin] = useState(true);

  const isManagerOrAdmin = ["ADMIN", "SYSADMIN", "MANAGER", "STORE_MANAGER"].includes(
    (userRole || "").trim().toUpperCase(),
  );

  useEffect(() => {
    if (!isOpen) return;
    setDraftSlots(slots);
    setDraftFyMode(financialYearMode);
    setSelectedConfigId(activeConfigId);
    const current = configs.find((c) => c.id === activeConfigId);
    if (current && !current.is_system) {
      setConfigName(current.name);
      setApplyToAllUsers(current.apply_to_all_users);
      setSetAsDefault(current.is_default_for_user);
    } else {
      setConfigName("");
      setApplyToAllUsers(false);
      setSetAsDefault(false);
    }
    const cashierRule = policy?.role_policies?.CASHIER;
    if (cashierRule) {
      setCashierViewDash(Boolean(cashierRule.can_view_dashboard));
      setCashierViewSummary(Boolean(cashierRule.can_view_summary));
      setCashierHideMargin((cashierRule.restricted_report_codes || []).includes("CHART20"));
    }
  }, [isOpen, slots, financialYearMode, activeConfigId, configs, policy]);

  if (!isOpen) return null;

  const updateSlot = (area: F9SlotConfig["area"], patch: Partial<F9SlotConfig>) => {
    setDraftSlots((prev) =>
      prev.map((s) => (s.area === area ? { ...s, ...patch } : s)),
    );
  };

  const handleLoadConfigInModal = (cfgId: string) => {
    setSelectedConfigId(cfgId);
    const found = configs.find((c) => c.id === cfgId);
    if (found) {
      setDraftSlots(found.slots);
      setDraftFyMode(found.financial_year_mode);
      setConfigName(found.is_system ? "" : found.name);
      setApplyToAllUsers(found.apply_to_all_users);
      setSetAsDefault(found.is_default_for_user);
    }
  };

  const handleSave = async () => {
    if (!configName.trim()) return;
    setSaving(true);
    try {
      await onSaveConfig({
        config_id: selectedConfigId !== "default" ? selectedConfigId : undefined,
        name: configName.trim(),
        slots: draftSlots,
        financial_year_mode: draftFyMode,
        apply_to_all_users: applyToAllUsers,
        set_as_default: setAsDefault,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddCustom = async () => {
    if (!customName.trim()) return;
    const created = await onCreateCustomReport({
      name: customName.trim(),
      dimension: customDim,
      metric: customMetric,
      chart_type: customChartType,
    });
    if (created) {
      setCustomName("");
      setShowCustomBuilder(false);
    }
  };

  const handleSaveAccess = async () => {
    if (!onSaveRestrictions) return;
    await onSaveRestrictions({
      CASHIER: {
        can_view_dashboard: cashierViewDash,
        can_view_summary: cashierViewSummary,
        restricted_report_codes: cashierHideMargin ? ["CHART20", "CHART21"] : [],
      },
    });
    setShowAccessPanel(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="F9 Dashboard Configuration"
      data-testid="f9-configure-modal"
      className="fixed inset-0 z-[130] flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-3 sm:p-4"
    >
      <div className="w-full max-w-5xl max-h-[92vh] flex flex-col rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-2xl overflow-hidden">
        {/* Title Bar */}
        <div className="flex items-center justify-between px-4 py-2.5 bg-[#0f2b63] text-white border-b border-white/15 shrink-0">
          <div className="flex items-center gap-2">
            <span className="font-bold text-sm">Configuration — Dashboard Chart Areas (A–F)</span>
            <span className="text-[11px] bg-white/15 px-2 py-0.5 rounded font-mono">
              Max 6 Simultaneous Charts
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setShowCustomBuilder((v) => !v);
                setShowAccessPanel(false);
              }}
              className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Plus size={13} />
              Custom Report
            </button>
            {isManagerOrAdmin && onSaveRestrictions && (
              <button
                type="button"
                onClick={() => {
                  setShowAccessPanel((v) => !v);
                  setShowCustomBuilder(false);
                }}
                className="px-2.5 py-1 rounded bg-white/15 hover:bg-white/25 text-xs font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Shield size={13} />
                User Restrictions
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Configuration"
              className="p-1 rounded hover:bg-white/15 cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          {/* Custom Report Builder Strip */}
          {showCustomBuilder && (
            <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/30 p-3 flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[160px]">
                <label className="block text-[11px] font-semibold mb-1">Custom Report Name</label>
                <input
                  type="text"
                  data-field-key="f9_custom_report_name"
                  value={customName}
                  onChange={(e) => setCustomName(e.target.value)}
                  placeholder="e.g. Footwear Brand Wise Sales"
                  className="w-full h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Group By</label>
                <select
                  value={customDim}
                  onChange={(e) => setCustomDim(e.target.value)}
                  className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="category">Category</option>
                  <option value="brand">Brand</option>
                  <option value="style">Style</option>
                  <option value="salesperson">Salesperson</option>
                  <option value="payment_mode">Payment Mode</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Metric</label>
                <select
                  value={customMetric}
                  onChange={(e) => setCustomMetric(e.target.value)}
                  className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  <option value="sales">Sales Value</option>
                  <option value="qty">Sales Qty</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold mb-1">Chart Type</label>
                <select
                  value={customChartType}
                  onChange={(e) => setCustomChartType(e.target.value as F9ChartType)}
                  className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                >
                  {CHART_TYPES.map((ct) => (
                    <option key={ct} value={ct}>{ct}</option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                onClick={() => void handleAddCustom()}
                className="h-8 px-3 rounded bg-[#0f2b63] text-white font-semibold cursor-pointer"
              >
                Add Report
              </button>
            </div>
          )}

          {/* User Access Restrictions Strip */}
          {showAccessPanel && (
            <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/70 dark:bg-amber-950/30 p-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4">
                <span className="font-bold text-amber-900 dark:text-amber-200">Cashier Role Restrictions:</span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cashierViewDash}
                    onChange={(e) => setCashierViewDash(e.target.checked)}
                  />
                  <span>Allow Dashboard View</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cashierViewSummary}
                    onChange={(e) => setCashierViewSummary(e.target.checked)}
                  />
                  <span>Allow Summary Info</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cashierHideMargin}
                    onChange={(e) => setCashierHideMargin(e.target.checked)}
                  />
                  <span>Restrict Gross Profit Reports</span>
                </label>
              </div>
              <button
                type="button"
                onClick={() => void handleSaveAccess()}
                className="h-7 px-3 rounded bg-amber-700 text-white font-semibold cursor-pointer"
              >
                Save Restrictions
              </button>
            </div>
          )}

          {/* 6 Chart Areas (A-F) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {draftSlots.map((slot) => (
              <fieldset
                key={slot.area}
                data-testid={`f9-config-area-${slot.area}`}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/70 p-3 space-y-2.5"
              >
                <legend className="px-1.5 font-bold text-[#0f2b63] dark:text-blue-300">
                  Chart Area {slot.area}
                </legend>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-3 font-medium text-slate-600 dark:text-slate-300">Report</label>
                  <select
                    aria-label={`Chart Area ${slot.area} Report`}
                    value={slot.report_code}
                    onChange={(e) => updateSlot(slot.area, { report_code: e.target.value })}
                    className="col-span-9 h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                  >
                    {reports.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.name}{r.is_custom ? " (Custom)" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-12 items-center gap-2">
                  <label className="col-span-3 font-medium text-slate-600 dark:text-slate-300">Chart Type</label>
                  <select
                    aria-label={`Chart Area ${slot.area} Chart Type`}
                    value={slot.chart_type}
                    onChange={(e) => updateSlot(slot.area, { chart_type: e.target.value as F9ChartType })}
                    className="col-span-4 h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-xs"
                  >
                    {CHART_TYPES.map((ct) => (
                      <option key={ct} value={ct}>{ct}</option>
                    ))}
                  </select>

                  <div className="col-span-5 flex items-center gap-2 justify-end">
                    <span className="text-slate-500">Value:</span>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name={`val-${slot.area}`}
                        checked={slot.value_type === "QTY"}
                        onChange={() => updateSlot(slot.area, { value_type: "QTY" })}
                      />
                      <span>Qty</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name={`val-${slot.area}`}
                        checked={slot.value_type === "VALUE"}
                        onChange={() => updateSlot(slot.area, { value_type: "VALUE" })}
                      />
                      <span>Value</span>
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Show Graph Values:</span>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name={`lbl-${slot.area}`}
                        checked={slot.show_values}
                        onChange={() => updateSlot(slot.area, { show_values: true })}
                      />
                      <span>Yes</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name={`lbl-${slot.area}`}
                        checked={!slot.show_values}
                        onChange={() => updateSlot(slot.area, { show_values: false })}
                      />
                      <span>No</span>
                    </label>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="text-slate-500">Display Type:</span>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name={`dim-${slot.area}`}
                        checked={slot.display_type === "3D"}
                        onChange={() => updateSlot(slot.area, { display_type: "3D" })}
                      />
                      <span>3D</span>
                    </label>
                    <label className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="radio"
                        name={`dim-${slot.area}`}
                        checked={slot.display_type === "2D"}
                        onChange={() => updateSlot(slot.area, { display_type: "2D" })}
                      />
                      <span>2D</span>
                    </label>
                  </div>
                </div>
              </fieldset>
            ))}
          </div>

          {/* Configuration Settings Footer Box */}
          <fieldset className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800/70 p-3">
            <legend className="px-1.5 font-bold text-[#0f2b63] dark:text-blue-300">
              Configuration Settings
            </legend>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1">
                <label className="font-medium text-slate-600 dark:text-slate-300">Financial Year:</label>
                <select
                  value={draftFyMode}
                  onChange={(e) => setDraftFyMode(e.target.value as "CURRENT" | "PREVIOUS")}
                  className="h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                >
                  <option value="CURRENT">Current Financial Year</option>
                  <option value="PREVIOUS">Previous Financial Year</option>
                </select>

                <label className="font-medium text-slate-600 dark:text-slate-300 ml-2">Load Saved:</label>
                <select
                  value={selectedConfigId}
                  onChange={(e) => handleLoadConfigInModal(e.target.value)}
                  className="h-7 px-2 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                >
                  {configs.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}{c.is_default_for_user ? " (Default)" : ""}
                    </option>
                  ))}
                </select>

                <label className="font-medium text-slate-600 dark:text-slate-300 ml-2">Configuration Name:</label>
                <input
                  type="text"
                  data-field-key="f9_config_name"
                  data-testid="f9-config-name-input"
                  value={configName}
                  onChange={(e) => setConfigName(e.target.value)}
                  placeholder="Enter configuration name..."
                  className="h-7 px-2.5 w-48 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900"
                />
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!configName.trim() || saving}
                  onClick={() => void handleSave()}
                  className="h-7 px-3.5 rounded border border-slate-300 dark:border-slate-600 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 font-semibold disabled:opacity-45 cursor-pointer"
                >
                  {saving ? "Saving..." : "Save"}
                </button>
                <button
                  type="button"
                  disabled={selectedConfigId === "default" || saving}
                  onClick={() => void onDeleteConfig(selectedConfigId)}
                  className="h-7 px-3 rounded border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1"
                >
                  <Trash2 size={12} />
                  Delete
                </button>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-5">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyToAllUsers}
                    onChange={(e) => setApplyToAllUsers(e.target.checked)}
                  />
                  <span>Apply to all Users</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={setAsDefault}
                    onChange={(e) => setSetAsDefault(e.target.checked)}
                  />
                  <span>Set as Default</span>
                </label>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  data-testid="f9-config-ok-btn"
                  onClick={() => {
                    onApply(draftSlots, draftFyMode);
                    onClose();
                  }}
                  className="h-8 px-6 rounded bg-[#0f2b63] hover:bg-[#193b85] text-white font-semibold cursor-pointer"
                >
                  Ok
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="h-8 px-5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 font-semibold cursor-pointer"
                >
                  Exit
                </button>
              </div>
            </div>
          </fieldset>
        </div>
      </div>
    </div>
  );
};
