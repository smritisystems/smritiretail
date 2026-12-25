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
 * Classification: Shoper 9 Parity F9 Business Analysis Dashboard (6-Chart Dynamic Suite)
 * Capability    : @SmritiCapability("REPORTS", { entity: "report", capability: "report.f9_business_dashboard", role: "SPECIALIZED_UI", canonicalOwner: "src/components/reports/VisualReportsDashboardTab.tsx" })
 */

import React, { useCallback, useEffect, useState } from "react";
import {
  BarChart,
  Bar,
  LineChart,
  Line,
  PieChart,
  Pie,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LabelList,
} from "recharts";
import { Mail, Printer, RefreshCw, Settings, Table2, X } from "lucide-react";
import { apiFetchV1, hasAuthSession } from "../../lib/apiFetchV1.ts";
import {
  F9ConfigureModal,
  type F9AccessPolicy,
  type F9NamedConfig,
  type F9ReportCatalogItem,
  type F9SlotConfig,
} from "./F9ConfigureModal.tsx";

interface ChartPoint {
  label: string;
  value: number;
  secondary_value?: number;
  qty: number;
  amount: number;
}

interface RenderedChart {
  area: "A" | "B" | "C" | "D" | "E" | "F";
  report_code: string;
  title: string;
  chart_type: string;
  value_type: "QTY" | "VALUE";
  display_type: "2D" | "3D";
  show_values: boolean;
  x_label: string;
  y_label: string;
  has_comparison?: boolean;
  points: ChartPoint[];
  total_qty: number;
  total_value: number;
}

interface F9SummaryResponse {
  allowed: boolean;
  financial_year_label: string;
  kpis?: {
    bill_count: number;
    total_qty: number;
    net_sales: number;
    discount_total: number;
    tax_total: number;
    gross_profit: number;
    gross_margin_pct: number;
  };
  payment_modes?: Array<{ mode: string; bills: number; amount: number }>;
}

interface F9BusinessDashboardModalProps {
  isOpen: boolean;
  onClose: () => void;
  userRole?: string;
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info" | "warning") => void;
}

const DEFAULT_SLOTS: F9SlotConfig[] = [
  { area: "A", report_code: "CHART1", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
  { area: "B", report_code: "CHART2", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
  { area: "C", report_code: "CHART13", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
  { area: "D", report_code: "CHART4", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
  { area: "E", report_code: "CHART5", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
  { area: "F", report_code: "CHART7", chart_type: "Column", value_type: "QTY", display_type: "2D", show_values: true },
];

const AREA_COLORS: Record<string, string> = {
  A: "#3b82f6",
  B: "#f59e0b",
  C: "#d946ef",
  D: "#0369a1",
  E: "#64748b",
  F: "#1e3a8a",
};

const PIE_COLORS = ["#2563eb", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6", "#06b6d4", "#ec4899", "#84cc16"];

function formatCurrency(val: number): string {
  return `₹${Number(val || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

export const F9BusinessDashboardModal: React.FC<F9BusinessDashboardModalProps> = ({
  isOpen,
  onClose,
  userRole,
  onNotification,
}) => {
  const [slots, setSlots] = useState<F9SlotConfig[]>(DEFAULT_SLOTS);
  const [fyMode, setFyMode] = useState<"CURRENT" | "PREVIOUS">("CURRENT");
  const [fyLabel, setFyLabel] = useState<string>("2026-2027");
  const [reports, setReports] = useState<F9ReportCatalogItem[]>([]);
  const [configs, setConfigs] = useState<F9NamedConfig[]>([]);
  const [selectedConfigId, setSelectedConfigId] = useState<string>("default");
  const [policy, setPolicy] = useState<F9AccessPolicy>({
    can_view_dashboard: true,
    can_view_summary: true,
    restricted_report_codes: [],
  });
  const [charts, setCharts] = useState<RenderedChart[]>([]);
  const [loading, setLoading] = useState<boolean>(false);

  const [isConfigureOpen, setIsConfigureOpen] = useState(false);
  const [isSummaryOpen, setIsSummaryOpen] = useState(false);
  const [summaryData, setSummaryData] = useState<F9SummaryResponse | null>(null);
  const [isMailOpen, setIsMailOpen] = useState(false);
  const [mailTo, setMailTo] = useState("");
  const [mailSubject, setMailSubject] = useState("SMRITI Business Analysis Dashboard");

  const runQuery = useCallback(
    async (targetSlots: F9SlotConfig[], targetFy: "CURRENT" | "PREVIOUS") => {
      if (!hasAuthSession()) return;
      setLoading(true);
      try {
        const res = await apiFetchV1<{
          allowed: boolean;
          financial_year_label: string;
          charts: RenderedChart[];
          policy?: F9AccessPolicy;
        }>("/analytics/f9/query", {
          method: "POST",
          body: JSON.stringify({
            financial_year_mode: targetFy,
            slots: targetSlots,
          }),
        });
        if (res.policy) setPolicy(res.policy);
        setFyLabel(res.financial_year_label || "2026-2027");
        setCharts(res.charts || []);
      } catch {
        setCharts([]);
      } finally {
        setLoading(false);
      }
    },
    [],
  );

  const loadInitialCatalog = useCallback(async () => {
    if (!hasAuthSession()) return;
    try {
      const cat = await apiFetchV1<{
        reports: F9ReportCatalogItem[];
        configs: F9NamedConfig[];
        active_default_config_id: string;
        policy: F9AccessPolicy;
      }>("/analytics/f9/catalog");
      setReports(cat.reports || []);
      setConfigs(cat.configs || []);
      if (cat.policy) setPolicy(cat.policy);
      const defId = cat.active_default_config_id || "default";
      setSelectedConfigId(defId);
      const defCfg = (cat.configs || []).find((c) => c.id === defId);
      const initSlots = defCfg?.slots?.length ? defCfg.slots : DEFAULT_SLOTS;
      const initFy = defCfg?.financial_year_mode || "CURRENT";
      setSlots(initSlots);
      setFyMode(initFy);
      void runQuery(initSlots, initFy);
    } catch {
      void runQuery(DEFAULT_SLOTS, "CURRENT");
    }
  }, [runQuery]);

  useEffect(() => {
    if (isOpen) {
      void loadInitialCatalog();
    }
  }, [isOpen, loadInitialCatalog]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isConfigureOpen && !isSummaryOpen && !isMailOpen) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, isConfigureOpen, isSummaryOpen, isMailOpen, onClose]);

  if (!isOpen) return null;

  const handleShowConfig = () => {
    const found = configs.find((c) => c.id === selectedConfigId);
    const targetSlots = found?.slots?.length ? found.slots : slots;
    const targetFy = found?.financial_year_mode || fyMode;
    setSlots(targetSlots);
    setFyMode(targetFy);
    void runQuery(targetSlots, targetFy);
  };

  const handleOpenSummary = async () => {
    if (!policy.can_view_summary) {
      onNotification?.("Summary Restricted", "Summary Info access is restricted for your user role.", "warning");
      return;
    }
    try {
      const res = await apiFetchV1<F9SummaryResponse>(`/analytics/f9/summary?financial_year_mode=${fyMode}`);
      setSummaryData(res);
      setIsSummaryOpen(true);
    } catch {
      onNotification?.("Summary Unavailable", "Could not load financial summary right now.", "error");
    }
  };

  const handleSendMail = async () => {
    if (!mailTo.trim()) return;
    try {
      const res = await apiFetchV1<{
        financial_year_label: string;
        summary_kpis: Record<string, number>;
      }>("/analytics/f9/email", {
        method: "POST",
        body: JSON.stringify({
          to_email: mailTo.trim(),
          subject: mailSubject.trim() || "SMRITI Business Analysis Dashboard",
          financial_year_mode: fyMode,
        }),
      });
      const kpis = res.summary_kpis || {};
      const body = encodeURIComponent(
        `SMRITI Business Analysis Dashboard (FY ${res.financial_year_label || fyLabel})\n` +
        `Bills: ${kpis.bill_count ?? 0}\n` +
        `Total Qty: ${kpis.total_qty ?? 0}\n` +
        `Net Sales: INR ${kpis.net_sales ?? 0}\n` +
        `Gross Profit: INR ${kpis.gross_profit ?? 0} (${kpis.gross_margin_pct ?? 0}%)`,
      );
      if (typeof window !== "undefined") {
        window.open(`mailto:${encodeURIComponent(mailTo.trim())}?subject=${encodeURIComponent(mailSubject)}&body=${body}`, "_blank");
      }
      setIsMailOpen(false);
      onNotification?.("Email Prepared", "Dashboard summary prepared for your mail client.", "success");
    } catch {
      onNotification?.("Email Failed", "Unable to prepare dashboard email summary.", "error");
    }
  };

  const gridColsClass =
    charts.length <= 1
      ? "grid-cols-1"
      : charts.length === 2
      ? "grid-cols-1 lg:grid-cols-2"
      : charts.length <= 4
      ? "grid-cols-1 lg:grid-cols-2"
      : "grid-cols-1 lg:grid-cols-2";

  const renderChartBody = (chart: RenderedChart) => {
    const color = AREA_COLORS[chart.area] || "#2563eb";
    const is3d = chart.display_type === "3D";
    const boxStyle = is3d
      ? { filter: "drop-shadow(3px 4px 3px rgba(15, 23, 42, 0.25))" }
      : undefined;

    if (chart.chart_type === "Pie") {
      const pieData = chart.points.filter((p) => p.value > 0);
      return (
        <ResponsiveContainer width="100%" height={205}>
          <PieChart style={boxStyle}>
            <Tooltip formatter={(v: any) => (chart.value_type === "VALUE" ? formatCurrency(Number(v)) : v)} />
            <Pie
              data={pieData.length ? pieData : [{ label: "No Data", value: 1 }]}
              dataKey="value"
              nameKey="label"
              cx="50%"
              cy="50%"
              outerRadius={is3d ? 72 : 70}
              innerRadius={is3d ? 18 : 0}
              label={chart.show_values ? ({ name, value }) => `${name}: ${value}` : false}
            >
              {(pieData.length ? pieData : [{ label: "No Data", value: 1 }]).map((_, idx) => (
                <Cell key={idx} fill={pieData.length ? PIE_COLORS[idx % PIE_COLORS.length] : "#cbd5e1"} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
      );
    }

    if (chart.chart_type === "Line") {
      return (
        <ResponsiveContainer width="100%" height={205}>
          <LineChart data={chart.points} margin={{ top: 18, right: 16, left: 4, bottom: 4 }} style={boxStyle}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis dataKey="label" tick={{ fontSize: 10 }} />
            <YAxis tick={{ fontSize: 10 }} width={42} />
            <Tooltip formatter={(v: any) => (chart.value_type === "VALUE" ? formatCurrency(Number(v)) : v)} />
            <Line type="monotone" dataKey="value" stroke={color} strokeWidth={is3d ? 3 : 2} dot={{ r: 3 }}>
              {chart.show_values && <LabelList dataKey="value" position="top" fontSize={10} />}
            </Line>
            {chart.has_comparison && (
              <Line type="monotone" dataKey="secondary_value" stroke="#94a3b8" strokeDasharray="4 4" strokeWidth={2} />
            )}
          </LineChart>
        </ResponsiveContainer>
      );
    }

    if (chart.chart_type === "Bar") {
      return (
        <ResponsiveContainer width="100%" height={205}>
          <BarChart data={chart.points} layout="vertical" margin={{ top: 8, right: 28, left: 20, bottom: 4 }} style={boxStyle}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
            <XAxis type="number" tick={{ fontSize: 10 }} />
            <YAxis dataKey="label" type="category" tick={{ fontSize: 10 }} width={76} />
            <Tooltip formatter={(v: any) => (chart.value_type === "VALUE" ? formatCurrency(Number(v)) : v)} />
            <Bar dataKey="value" fill={color} radius={is3d ? [0, 4, 4, 0] : [0, 2, 2, 0]}>
              {chart.show_values && <LabelList dataKey="value" position="right" fontSize={10} />}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      );
    }

    const isStacked = chart.chart_type === "Stacked Column";
    return (
      <ResponsiveContainer width="100%" height={205}>
        <BarChart data={chart.points} margin={{ top: 18, right: 14, left: 4, bottom: 4 }} style={boxStyle}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="label" tick={{ fontSize: 10 }} />
          <YAxis tick={{ fontSize: 10 }} width={42} />
          <Tooltip formatter={(v: any) => (chart.value_type === "VALUE" ? formatCurrency(Number(v)) : v)} />
          <Bar
            dataKey="value"
            stackId={isStacked ? "f9" : undefined}
            fill={color}
            radius={is3d ? [4, 4, 0, 0] : [2, 2, 0, 0]}
          >
            {chart.show_values && <LabelList dataKey="value" position="top" fontSize={10} />}
          </Bar>
          {chart.has_comparison && (
            <Bar
              dataKey="secondary_value"
              stackId={isStacked ? "f9" : undefined}
              fill="#cbd5e1"
              radius={[2, 2, 0, 0]}
            />
          )}
        </BarChart>
      </ResponsiveContainer>
    );
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="F9 Business Analysis Dashboard"
      data-testid="f9-dashboard-modal"
      className="fixed inset-0 z-[120] flex flex-col bg-[#f6f3e4] dark:bg-slate-950 text-slate-900 dark:text-slate-100 select-none"
    >
      {/* Top Window Bar */}
      <header className="flex items-center justify-between px-4 py-2 bg-[#0f2b63] text-white border-b border-white/15 shrink-0 print:bg-white print:text-black">
        <div className="flex items-center gap-3">
          <span className="font-bold text-sm tracking-wide">
            Dashboard for {fyMode === "CURRENT" ? "Current" : "Previous"} Financial Year {fyLabel}
          </span>
          <span className="rounded bg-white/15 px-2 py-0.5 text-[10px] font-mono">F9</span>
        </div>
        <div className="flex items-center gap-2 print:hidden">
          <select
            aria-label="Financial Year Mode"
            value={fyMode}
            onChange={(e) => {
              const nextFy = e.target.value as "CURRENT" | "PREVIOUS";
              setFyMode(nextFy);
              void runQuery(slots, nextFy);
            }}
            className="h-7 px-2 rounded bg-white text-slate-900 text-xs font-semibold"
          >
            <option value="CURRENT">Current Financial Year</option>
            <option value="PREVIOUS">Previous Financial Year</option>
          </select>
          <button
            type="button"
            onClick={() => void runQuery(slots, fyMode)}
            title="Refresh Graphs"
            className="p-1.5 rounded hover:bg-white/15 cursor-pointer"
          >
            <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit F9 Dashboard"
            className="p-1.5 rounded hover:bg-white/15 cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>
      </header>

      {/* Main Dynamic 1-6 Chart Grid */}
      <div className="flex-1 overflow-y-auto p-4">
        {!policy.can_view_dashboard ? (
          <div className="h-full flex items-center justify-center">
            <div className="rounded-xl border border-rose-200 bg-white dark:bg-slate-900 p-6 text-center max-w-md shadow">
              <h3 className="font-bold text-sm text-rose-700">Dashboard Access Restricted</h3>
              <p className="text-xs text-slate-500 mt-1">
                Your user role does not currently have permission to view Business Analysis Dashboard charts.
              </p>
            </div>
          </div>
        ) : charts.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-500">
            No chart areas enabled. Click Configure below to assign reports to Areas A–F.
          </div>
        ) : (
          <div className={`grid ${gridColsClass} gap-4`}>
            {charts.map((chart) => (
              <article
                key={chart.area}
                data-testid={`f9-chart-card-${chart.area}`}
                className="rounded-xl border border-slate-300/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 shadow-xs flex flex-col"
              >
                <div className="flex items-center justify-between gap-2 pb-1">
                  <h3 className="text-xs font-bold text-slate-800 dark:text-slate-100">
                    {chart.area}. {chart.title}
                  </h3>
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono">
                    <span>{chart.value_type === "VALUE" ? formatCurrency(chart.total_value) : `${chart.total_qty} Qty`}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      {chart.chart_type} · {chart.display_type}
                    </span>
                  </div>
                </div>
                <div className="flex-1 min-h-[205px]">{renderChartBody(chart)}</div>
                <div className="text-center text-[10px] italic text-slate-500 mt-1">
                  {chart.x_label} · Y-axis: {chart.y_label}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>

      {/* Shoper 9 Parity Bottom Action Bar */}
      <footer className="flex flex-wrap items-center justify-between gap-3 px-4 py-2 bg-[#efe9d1] dark:bg-slate-900 border-t border-slate-300 dark:border-slate-800 text-xs shrink-0 print:hidden">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-700 dark:text-slate-300">Configuration</span>
          <select
            aria-label="Select Saved Configuration"
            data-testid="f9-config-selector"
            value={selectedConfigId}
            onChange={(e) => setSelectedConfigId(e.target.value)}
            className="h-7 px-2 min-w-[180px] rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"
          >
            {configs.map((cfg) => (
              <option key={cfg.id} value={cfg.id}>
                {cfg.name}{cfg.is_default_for_user ? " (Default)" : ""}
              </option>
            ))}
          </select>
          <button
            type="button"
            data-testid="f9-show-btn"
            onClick={handleShowConfig}
            className="h-7 px-3 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 font-semibold cursor-pointer"
          >
            Show
          </button>
        </div>

        <div className="flex items-center gap-4 font-semibold text-[#0f2b63] dark:text-blue-300">
          <button
            type="button"
            data-testid="f9-summary-btn"
            onClick={() => void handleOpenSummary()}
            className="inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            <Table2 size={14} /> Summary
          </button>
          <button
            type="button"
            data-testid="f9-configure-btn"
            onClick={() => setIsConfigureOpen(true)}
            className="inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            <Settings size={14} /> Configure
          </button>
          <button
            type="button"
            data-testid="f9-mail-btn"
            onClick={() => setIsMailOpen(true)}
            className="inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            <Mail size={14} /> Mail
          </button>
          <button
            type="button"
            data-testid="f9-print-btn"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1 hover:underline cursor-pointer"
          >
            <Printer size={14} /> Print
          </button>
          <button
            type="button"
            data-testid="f9-exit-btn"
            onClick={onClose}
            className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 hover:underline cursor-pointer"
          >
            Exit
          </button>
        </div>
      </footer>

      {/* Configure Modal */}
      <F9ConfigureModal
        isOpen={isConfigureOpen}
        slots={slots}
        reports={reports}
        configs={configs}
        activeConfigId={selectedConfigId}
        financialYearMode={fyMode}
        userRole={userRole}
        policy={policy}
        onApply={(nextSlots, nextFy) => {
          setSlots(nextSlots);
          setFyMode(nextFy);
          void runQuery(nextSlots, nextFy);
        }}
        onSaveConfig={async (payload) => {
          const saved = await apiFetchV1<F9NamedConfig>("/analytics/f9/configs", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          setConfigs((prev) => {
            const exists = prev.some((c) => c.id === saved.id);
            const nextList = exists ? prev.map((c) => (c.id === saved.id ? saved : c)) : [saved, ...prev];
            return payload.set_as_default
              ? nextList.map((c) => ({ ...c, is_default_for_user: c.id === saved.id }))
              : nextList;
          });
          setSelectedConfigId(saved.id);
          onNotification?.("Configuration Saved", `Saved "${saved.name}".`, "success");
        }}
        onDeleteConfig={async (cfgId) => {
          await apiFetchV1(`/analytics/f9/configs/${cfgId}`, { method: "DELETE" });
          setConfigs((prev) => prev.filter((c) => c.id !== cfgId));
          setSelectedConfigId("default");
          onNotification?.("Configuration Deleted", "Saved configuration removed.", "info");
        }}
        onCreateCustomReport={async (payload) => {
          const created = await apiFetchV1<F9ReportCatalogItem>("/analytics/f9/custom-reports", {
            method: "POST",
            body: JSON.stringify(payload),
          });
          setReports((prev) => [...prev, created]);
          onNotification?.("Custom Report Added", `"${created.name}" can now be assigned to any Chart Area.`, "success");
          return created;
        }}
        onSaveRestrictions={async (rolePolicies) => {
          await apiFetchV1("/analytics/f9/restrictions", {
            method: "POST",
            body: JSON.stringify({ role_policies: rolePolicies }),
          });
          onNotification?.("Restrictions Updated", "Role access rules saved.", "success");
        }}
        onClose={() => setIsConfigureOpen(false)}
      />

      {/* Summary Info Modal */}
      {isSummaryOpen && summaryData && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="F9 Summary Info"
          data-testid="f9-summary-modal"
          className="fixed inset-0 z-[135] flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="w-full max-w-xl rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden text-xs">
            <div className="flex items-center justify-between px-4 py-3 bg-[#0f2b63] text-white">
              <span className="font-bold text-sm">Summary Info — FY {summaryData.financial_year_label}</span>
              <button type="button" onClick={() => setIsSummaryOpen(false)} className="cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="p-4 space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <div className="rounded-lg border p-2.5">
                  <div className="text-[10px] text-slate-500">Total Bills</div>
                  <div className="text-base font-bold">{summaryData.kpis?.bill_count ?? 0}</div>
                </div>
                <div className="rounded-lg border p-2.5">
                  <div className="text-[10px] text-slate-500">Units Sold</div>
                  <div className="text-base font-bold">{summaryData.kpis?.total_qty ?? 0}</div>
                </div>
                <div className="rounded-lg border p-2.5">
                  <div className="text-[10px] text-slate-500">Net Sales</div>
                  <div className="text-base font-bold text-[#0f2b63] dark:text-blue-300">
                    {formatCurrency(summaryData.kpis?.net_sales ?? 0)}
                  </div>
                </div>
                <div className="rounded-lg border p-2.5">
                  <div className="text-[10px] text-slate-500">Discounts Granted</div>
                  <div className="text-base font-bold text-amber-700">{formatCurrency(summaryData.kpis?.discount_total ?? 0)}</div>
                </div>
                <div className="rounded-lg border p-2.5">
                  <div className="text-[10px] text-slate-500">Tax Collected</div>
                  <div className="text-base font-bold">{formatCurrency(summaryData.kpis?.tax_total ?? 0)}</div>
                </div>
                <div className="rounded-lg border p-2.5">
                  <div className="text-[10px] text-slate-500">Gross Profit</div>
                  <div className="text-base font-bold text-emerald-700">
                    {formatCurrency(summaryData.kpis?.gross_profit ?? 0)} ({summaryData.kpis?.gross_margin_pct ?? 0}%)
                  </div>
                </div>
              </div>

              <div>
                <h4 className="font-bold mb-1.5">Tender Breakdown</h4>
                <table className="w-full border border-slate-200 dark:border-slate-700">
                  <thead className="bg-slate-100 dark:bg-slate-800">
                    <tr>
                      <th className="p-2 text-left">Payment Mode</th>
                      <th className="p-2 text-right">Bills</th>
                      <th className="p-2 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(summaryData.payment_modes || []).map((pm) => (
                      <tr key={pm.mode} className="border-t border-slate-200 dark:border-slate-700">
                        <td className="p-2 font-medium">{pm.mode}</td>
                        <td className="p-2 text-right">{pm.bills}</td>
                        <td className="p-2 text-right font-semibold">{formatCurrency(pm.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="px-3 py-1.5 rounded border font-semibold cursor-pointer"
              >
                Print Summary
              </button>
              <button
                type="button"
                onClick={() => setIsSummaryOpen(false)}
                className="px-4 py-1.5 rounded bg-[#0f2b63] text-white font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mail Dashboard Modal */}
      {isMailOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Email F9 Dashboard Report"
          data-testid="f9-mail-modal"
          className="fixed inset-0 z-[135] flex items-center justify-center bg-slate-950/60 p-4"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden text-xs">
            <div className="flex items-center justify-between px-4 py-3 bg-[#0f2b63] text-white">
              <span className="font-bold text-sm">Mail Dashboard Report</span>
              <button type="button" onClick={() => setIsMailOpen(false)} className="cursor-pointer">
                <X size={16} />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div>
                <label className="block font-semibold mb-1">Recipient Email</label>
                <input
                  type="email"
                  data-field-key="recipient_email"
                  value={mailTo}
                  onChange={(e) => setMailTo(e.target.value)}
                  placeholder="owner@company.com"
                  className="w-full h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Subject</label>
                <input
                  type="text"
                  data-field-key="email_subject"
                  value={mailSubject}
                  onChange={(e) => setMailSubject(e.target.value)}
                  className="w-full h-8 px-2.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
              </div>
            </div>
            <div className="px-4 py-2.5 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsMailOpen(false)}
                className="px-3 py-1.5 rounded border font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!mailTo.trim()}
                onClick={() => void handleSendMail()}
                className="px-4 py-1.5 rounded bg-[#0f2b63] text-white font-semibold disabled:opacity-45 cursor-pointer"
              >
                Send Summary Email
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
