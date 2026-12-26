/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.33
 * Created      : 2026-07-10
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: MOD-11 Monthly Accounts & Universal Fallback View
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React from "react";
import { Calendar } from "lucide-react";
import { SmritiReportEngine } from "../SmritiReportEngine";

export interface MonthlyAccountsAndFallbackViewProps {
  selectedReport: any;
  acctEnvelope: any;
  acctYear: number | "";
  setAcctYear: (y: number | "") => void;
  acctMonth: number | "";
  setAcctMonth: (m: number | "") => void;
  genericReportData: any;
  loadingReports: boolean;
  showKpiCards?: boolean;
  activeRole: string;
  showNotification: (type: "success" | "error" | "info", text: string) => void;
}

export const MonthlyAccountsAndFallbackView: React.FC<MonthlyAccountsAndFallbackViewProps> = ({
  selectedReport,
  acctEnvelope,
  acctYear,
  setAcctYear,
  acctMonth,
  setAcctMonth,
  genericReportData,
  loadingReports,
  showKpiCards = true,
  activeRole,
  showNotification,
}) => {
  return (
    <>
            {/* ================================================================
                RPT-ACCT-001 — Monthly Accounts Summary (Phase 1D.1 / 1E)
                Full-envelope render: columns + rows + summary_cards + chart_config
                from /reports/universal/RPT-ACCT-001 via SmritiReportEngine.
                Year/month selectors replace the date-range bar for this report.
                ================================================================ */}
            {selectedReport.id === "RPT-ACCT-001" && (
              <div className="p-4 space-y-4">
                {/* Period selector bar */}
                <div className="flex flex-wrap items-center gap-3 bg-theme-surface-2 border border-theme-border rounded-xl px-4 py-3">
                  <span className="text-xs font-bold text-theme-muted uppercase tracking-wide flex items-center gap-1.5">
                    <Calendar size={13} /> Period
                  </span>
                  <select
                    id="acct-year-select"
                    value={acctYear}
                    onChange={(e) => setAcctYear(e.target.value === "" ? "" : Number(e.target.value))}
                    className="text-xs border border-theme-border rounded-lg px-2.5 py-1.5 bg-theme-surface-1 text-theme-body focus:ring-2 focus:ring-blue-500 focus:outline-none cursor-pointer"
                  >
                    <option value="">Previous Month</option>
                    {Array.from({ length: 6 }, (_, i) => new Date().getFullYear() - i).map((yr) => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                  <select
                    id="acct-month-select"
                    value={acctMonth}
                    onChange={(e) => setAcctMonth(e.target.value === "" ? "" : Number(e.target.value))}
                    disabled={acctYear === ""}
                    className="text-xs border border-theme-border rounded-lg px-2.5 py-1.5 bg-theme-surface-1 text-theme-body focus:ring-2 focus:ring-blue-500 focus:outline-none disabled:opacity-40 cursor-pointer"
                  >
                    <option value="">-- Month --</option>
                    {["January","February","March","April","May","June","July","August","September","October","November","December"].map((m, i) => (
                      <option key={i + 1} value={i + 1}>{m}</option>
                    ))}
                  </select>
                  {acctEnvelope?.parameters && (
                    <span className="text-[10px] font-mono text-theme-muted border border-theme-border rounded px-2 py-0.5 ml-auto">
                      Period: {acctEnvelope.rows?.[0]?.period_label ?? "—"}
                      {" · Branch: "}{acctEnvelope.rows?.[0]?.branch_scope ?? "ALL"}
                    </span>
                  )}
                </div>
                {/* Engine */}
                <SmritiReportEngine
                  reportId={selectedReport.id}
                  reportTitle={selectedReport.title}
                  reportCategory="Accounts Summary"
                  description={selectedReport.description}
                  columns={(acctEnvelope?.columns ?? []).map((c: any) => ({
                    key:        c.key,
                    label:      c.label,
                    datatype:   c.datatype as any,
                    align:      c.align ?? "left",
                    width:      c.width,
                    isSummary:  ["currency", "number"].includes(c.datatype),
                  }))}
                  data={acctEnvelope?.rows ?? []}
                  summaryMetrics={
                    acctEnvelope?.summary_cards
                      ? Object.fromEntries(
                          acctEnvelope.summary_cards.map((sc: any) => [sc.label, sc.value])
                        )
                      : undefined
                  }
                  chartConfig={acctEnvelope?.chart_config ?? undefined}
                  systemMessage={acctEnvelope?.system_message ?? undefined}
                  isLoading={loadingReports}
                  showKpiCards={showKpiCards}
                  embeddedInReportLayout={true}
                  activeRole={activeRole}
                  onNotification={(type, msg) => showNotification(type, msg)}
                />
              </div>
            )}

            {/* Universal Report Engine for unhandled or generic operational datasets */}
            {![
              "RPT-SAL-001",
              "RPT-SAL-013",
              "RPT-INV-001",
              "RPT-PUR-001",
              "RPT-PUR-002",
              "RPT-TAX-001",
              "RPT-TAX-002",
              "RPT-TAX-003",
              "RPT-TAX-004",
              "RPT-TAX-005",
              "RPT-TAX-006",
              "RPT-MIS-005",
              "RPT-OPS-001",
              "RPT-OPS-006",
              "RPT-MRC-003",
              "RPT-MRC-001",
              "RPT-MRC-005",
              "RPT-SO-001",
              "RPT-SO-008",
              "RPT-SO-009",
              "RPT-SO-002",
              "RPT-SO-003",
              "RPT-SO-004",
              "RPT-SO-005",
              "RPT-SO-006",
              "RPT-SO-007",
              "RPT-ACCT-001",  // Phase 1E — handled by dedicated block above
            ].includes(selectedReport.id) && (
              <div className="p-4">
                <SmritiReportEngine
                  reportId={selectedReport.id}
                  reportTitle={selectedReport.title}
                  reportCategory={selectedReport.category || "Operational Intelligence"}
                  description={selectedReport.description}
                  data={
                    Array.isArray(genericReportData)
                      ? genericReportData
                      : genericReportData?.lines ||
                        genericReportData?.items ||
                        genericReportData?.orders ||
                        genericReportData?.summary ||
                        genericReportData?.counters ||
                        genericReportData?.days ||
                        genericReportData?.rows ||
                        []
                  }
                  activeRole={activeRole}
                  isLoading={loadingReports}
                  showKpiCards={showKpiCards}
                  embeddedInReportLayout={true}
                  onNotification={(type, msg) => showNotification(type, msg)}
                />
              </div>
            )}
    </>
  );
};
