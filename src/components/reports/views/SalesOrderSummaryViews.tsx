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
 * Classification: MOD-11 Sales Order Summary & Variance Views
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React from "react";
import { Printer, Clock, Download, FileSpreadsheet, Sparkles, ShoppingBag } from "lucide-react";

export interface SalesOrderSummaryViewsProps {
  selectedReport: any;
  genericReportData: any;
  handlePreviewSO: (orderId: string) => void;
}

export const SalesOrderSummaryViews: React.FC<SalesOrderSummaryViewsProps> = ({
  selectedReport,
  genericReportData,
  handlePreviewSO,
}) => {
  return (
    <>
            {/* RPT-SO-001: Sales Order Summary */}
            {selectedReport.id === "RPT-SO-001" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Orders</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_orders ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Ordered Quantity</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{Number(genericReportData?.total_ordered_qty ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0 })} Units</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Order Value</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_order_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Billed Value</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_billed_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Pending Value</span>
                    <p className="text-sm font-black text-amber-400 mt-1">₹{Number(genericReportData?.total_pending_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Order #</th>
                        <th className="p-3">PO Number</th>
                        <th className="p-3">Customer Entity</th>
                        <th className="p-3">Date</th>
                        <th className="p-3 text-center">Site</th>
                        <th className="p-3 text-right">Qty</th>
                        <th className="p-3 text-right">Basic (₹)</th>
                        <th className="p-3 text-right">Tax (₹)</th>
                        <th className="p-3 text-right">Order Value (₹)</th>
                        <th className="p-3 text-right">Billed (₹)</th>
                        <th className="p-3 text-right">Pending (₹)</th>
                        <th className="p-3 text-center">Fulfillment</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={12} className="p-6 text-center text-theme-muted">No sales orders found for the selected period.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.order_no}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.po_number || "—"}</td>
                            <td className="p-3 text-theme-body font-medium">{l.customer_name}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.date}</td>
                            <td className="p-3 text-center font-mono text-[10px] text-theme-muted">{l.site_code || "—"}</td>
                            <td className="p-3 text-right font-mono font-bold">{Number(l.total_qty).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{Number(l.basic_total).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-purple-400">{Number(l.tax_total).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-theme-body">₹{Number(l.grand_total).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">₹{Number(l.billed_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">₹{Number(l.pending_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-center">
                              <span className={`px-2 py-0.5 rounded text-[9px] uppercase font-bold tracking-wider border ${
                                l.fulfillment_status === "FULLY_BILLED" ? "bg-emerald-950/40 text-emerald-300 border-emerald-500/30" :
                                l.fulfillment_status === "PARTIALLY_BILLED" ? "bg-blue-950/40 text-blue-300 border-blue-500/30" :
                                "bg-amber-950/40 text-amber-300 border-amber-500/30"
                              }`}>
                                {l.fulfillment_status || "UNFULFILLED"}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-SO-008: Detailed Sales Orders Register */}
            {selectedReport.id === "RPT-SO-008" && (
              <div className="p-4 space-y-4">
                {/* Header Action Bar */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 bg-gradient-to-r from-blue-950/40 via-indigo-950/30 to-purple-950/20 border border-blue-500/20 rounded-2xl">
                  <div>
                    <h5 className="font-bold text-sm text-theme-body flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse"></span>
                      Detailed Line-Item Sales Orders Register
                    </h5>
                    <p className="text-[11px] text-theme-muted font-mono mt-0.5">
                      Detailed Order Fulfillment Register • Filter by Delivery State, Customer &amp; Timeline
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <a
                      href="/api/v1/reports/sales-orders/export-excel"
                      download
                      className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                    >
                      <Download size={13} /> Download Master 6-Sheet Excel (.xlsx)
                    </a>
                    <a
                      href="/api/v1/reports/sales-orders/export-csv"
                      download
                      className="px-3 py-1.5 bg-theme-surface-2 hover:bg-theme-surface-3 border border-theme-divider text-theme-body rounded-lg text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <FileSpreadsheet size={13} /> Export Flat CSV (.csv)
                    </a>
                  </div>
                </div>

                {/* KPI Metrics */}
                <div className="grid grid-cols-2 md:grid-cols-7 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Orders</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_orders ?? 0} Orders</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Line Items</span>
                    <p className="text-sm font-black text-purple-400 mt-1">{Number(genericReportData?.total_lines ?? 0).toLocaleString("en-IN")} Items</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Ordered Quantity</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{Number(genericReportData?.total_ordered_qty ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0 })} Pairs</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Order Value</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_grand_amount ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Billed Value</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_billed_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Pending Value</span>
                    <p className="text-sm font-black text-amber-400 mt-1">₹{Number(genericReportData?.total_pending_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Fulfillment Rate</span>
                    <p className="text-sm font-black text-emerald-300 mt-1">{Number(genericReportData?.fulfillment_rate_pct ?? 0).toFixed(1)}%</p>
                  </div>
                </div>

                {/* Line Items Table */}
                <div className="overflow-x-auto border border-theme-divider rounded-xl max-h-[600px] overflow-y-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/95 backdrop-blur text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold sticky top-0 z-10">
                      <tr>
                        <th className="p-3">Order #</th>
                        <th className="p-3">PO Number</th>
                        <th className="p-3">Date</th>
                        <th className="p-3 text-center">Site</th>
                        <th className="p-3">Article / SKU</th>
                        <th className="p-3 text-center">HSN</th>
                        <th className="p-3 text-right">Qty</th>
                        <th className="p-3 text-right">Rate (₹)</th>
                        <th className="p-3 text-right">MRP (₹)</th>
                        <th className="p-3 text-right">Taxable (₹)</th>
                        <th className="p-3 text-right">Tax (₹)</th>
                        <th className="p-3 text-right">Total (₹)</th>
                        <th className="p-3 text-right">Billed Qty</th>
                        <th className="p-3 text-right">Pending Qty</th>
                        <th className="p-3 text-right">Billed (₹)</th>
                        <th className="p-3 text-right">Pending (₹)</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3">Linked Invoices</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40 font-mono text-[11px]">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={18} className="p-8 text-center text-theme-muted font-sans text-xs">No sales orders found for the selected period.</td></tr>
                      ) : (
                        genericReportData.lines.slice(0, 300).map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-2.5 font-bold text-blue-400">{l.order_no}</td>
                            <td className="p-2.5 text-theme-muted">{l.po_number || "—"}</td>
                            <td className="p-2.5 text-theme-muted">{l.order_date}</td>
                            <td className="p-2.5 text-center text-theme-muted">{l.site_code || "—"}</td>
                            <td className="p-2.5 text-theme-body font-sans font-medium">{l.item_code || l.item_description}</td>
                            <td className="p-2.5 text-center text-theme-muted text-[10px]">{l.hsn_code}</td>
                            <td className="p-2.5 text-right font-bold text-theme-body">{Number(l.ordered_qty).toLocaleString("en-IN")}</td>
                            <td className="p-2.5 text-right text-theme-muted">{Number(l.unit_price).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-2.5 text-right text-theme-muted">{Number(l.mrp).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-2.5 text-right text-theme-body">{Number(l.taxable_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-2.5 text-right text-purple-400">{Number(l.total_tax).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-2.5 text-right font-bold text-theme-body">₹{Number(l.total_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-2.5 text-right text-emerald-400">{Number(l.billed_qty).toLocaleString("en-IN")}</td>
                            <td className="p-2.5 text-right text-amber-400">{Number(l.pending_qty).toLocaleString("en-IN")}</td>
                            <td className="p-2.5 text-right font-bold text-emerald-400">₹{Number(l.billed_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-2.5 text-right font-bold text-amber-400">₹{Number(l.pending_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-2.5 text-center">
                              <span className={`px-2 py-0.5 rounded text-[9px] uppercase font-bold tracking-wider border font-sans ${
                                l.fulfillment_status === "FULFILLED" || l.fulfillment_status === "FULLY_BILLED" ? "bg-emerald-950/40 text-emerald-300 border-emerald-500/30" :
                                l.fulfillment_status === "PARTIAL" || l.fulfillment_status === "PARTIALLY_BILLED" ? "bg-blue-950/40 text-blue-300 border-blue-500/30" :
                                "bg-amber-950/40 text-amber-300 border-amber-500/30"
                              }`}>
                                {l.fulfillment_status || "UNFULFILLED"}
                              </span>
                            </td>
                            <td className="p-2.5 text-[10px] text-blue-300">
                              {l.linked_invoice_nos && l.linked_invoice_nos.length > 0 ? l.linked_invoice_nos.join(", ") : "—"}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                {genericReportData?.lines && genericReportData.lines.length > 300 && (
                  <p className="text-[11px] text-theme-muted text-center italic">
                    Showing first 300 of {genericReportData.lines.length.toLocaleString("en-IN")} line items in browser preview. Use the <strong>Download Master Excel</strong> button above for full workbook analysis.
                  </p>
                )}
              </div>
            )}

            {/* RPT-SO-009: Automated Fulfillment Variance & Backorder Tracker */}
            {selectedReport.id === "RPT-SO-009" && (
              <div className="p-4 space-y-5">
                {/* Header Info */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-4 bg-gradient-to-r from-amber-950/40 via-indigo-950/30 to-rose-950/20 border border-amber-500/20 rounded-2xl">
                  <div>
                    <h5 className="font-bold text-sm text-theme-body flex items-center gap-2">
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse"></span>
                      Automated Fulfillment Variance &amp; Backorder Tracker
                    </h5>
                    <p className="text-[11px] text-theme-muted font-mono mt-0.5">
                      Multi-tier SLA aging buckets and store-level allocation shortages. Invoice conversion is disabled until atomic source billing is enabled.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled
                      title="Sales Order billing is disabled until atomic source allocation is enabled."
                      className="px-3.5 py-1.5 bg-slate-500 disabled:opacity-60 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm cursor-not-allowed"
                    >
                      <Sparkles size={13} /> Source Billing Disabled
                    </button>
                  </div>
                </div>

                {/* Overall KPI Summary Cards */}
                <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Orders</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.summary?.total_orders ?? 0} Orders</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Booked Pairs</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{Number(genericReportData?.summary?.total_booked_pairs ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })} PRS</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Dispatched Pairs</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">{Number(genericReportData?.summary?.total_billed_pairs ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })} PRS</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Backorder Shortage</span>
                    <p className="text-sm font-black text-rose-400 mt-1">{Number(genericReportData?.summary?.total_pending_pairs ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })} PRS</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Pending Value</span>
                    <p className="text-sm font-black text-amber-400 mt-1">₹{Number(genericReportData?.summary?.total_pending_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Fulfillment SLA</span>
                    <p className="text-sm font-black text-emerald-300 mt-1">{Number(genericReportData?.summary?.overall_fulfillment_rate ?? 0).toFixed(1)}%</p>
                  </div>
                </div>

                {/* 4-Tier SLA Aging Breakdown Grid */}
                <div className="space-y-2">
                  <h6 className="text-xs font-bold text-theme-body flex items-center gap-2">
                    <Clock size={14} className="text-indigo-400" />
                    Backorder Aging Buckets (SLA Compliance)
                  </h6>
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    {/* 0-7 Days */}
                    <div className="p-3.5 bg-emerald-950/20 border border-emerald-500/30 rounded-xl space-y-1">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-bold text-emerald-300">0 – 7 Days</span>
                        <span className="text-[10px] font-mono bg-emerald-900/50 text-emerald-200 px-1.5 py-0.5 rounded">Fresh SLA</span>
                      </div>
                      <div className="text-lg font-black text-emerald-200 font-mono">
                        {Number(genericReportData?.aging_buckets?.["0_7_days"]?.pending_qty ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })} PRS
                      </div>
                      <div className="text-[10px] text-emerald-400 font-mono">
                        {genericReportData?.aging_buckets?.["0_7_days"]?.count ?? 0} Orders • ₹{Number(genericReportData?.aging_buckets?.["0_7_days"]?.pending_val ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                      </div>
                    </div>

                    {/* 8-14 Days */}
                    <div className="p-3.5 bg-blue-950/20 border border-blue-500/30 rounded-xl space-y-1">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-bold text-blue-300">8 – 14 Days</span>
                        <span className="text-[10px] font-mono bg-blue-900/50 text-blue-200 px-1.5 py-0.5 rounded">Normal SLA</span>
                      </div>
                      <div className="text-lg font-black text-blue-200 font-mono">
                        {Number(genericReportData?.aging_buckets?.["8_14_days"]?.pending_qty ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })} PRS
                      </div>
                      <div className="text-[10px] text-blue-400 font-mono">
                        {genericReportData?.aging_buckets?.["8_14_days"]?.count ?? 0} Orders • ₹{Number(genericReportData?.aging_buckets?.["8_14_days"]?.pending_val ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                      </div>
                    </div>

                    {/* 15-30 Days */}
                    <div className="p-3.5 bg-amber-950/20 border border-amber-500/30 rounded-xl space-y-1">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-bold text-amber-300">15 – 30 Days</span>
                        <span className="text-[10px] font-mono bg-amber-900/50 text-amber-200 px-1.5 py-0.5 rounded">Aging Backorder</span>
                      </div>
                      <div className="text-lg font-black text-amber-200 font-mono">
                        {Number(genericReportData?.aging_buckets?.["15_30_days"]?.pending_qty ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })} PRS
                      </div>
                      <div className="text-[10px] text-amber-400 font-mono">
                        {genericReportData?.aging_buckets?.["15_30_days"]?.count ?? 0} Orders • ₹{Number(genericReportData?.aging_buckets?.["15_30_days"]?.pending_val ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                      </div>
                    </div>

                    {/* Over 30 Days */}
                    <div className="p-3.5 bg-rose-950/20 border border-rose-500/30 rounded-xl space-y-1">
                      <div className="flex justify-between items-center text-xs">
                        <span className="font-bold text-rose-300">&gt; 30 Days</span>
                        <span className="text-[10px] font-mono bg-rose-900/50 text-rose-200 px-1.5 py-0.5 rounded font-bold">Critical Shortage</span>
                      </div>
                      <div className="text-lg font-black text-rose-200 font-mono">
                        {Number(genericReportData?.aging_buckets?.["over_30_days"]?.pending_qty ?? 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })} PRS
                      </div>
                      <div className="text-[10px] text-rose-400 font-mono">
                        {genericReportData?.aging_buckets?.["over_30_days"]?.count ?? 0} Orders • ₹{Number(genericReportData?.aging_buckets?.["over_30_days"]?.pending_val ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                      </div>
                    </div>
                  </div>
                </div>

                {/* 2-Column Section: Store Shortages & Style Shortages */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Store Shortage Table */}
                  <div className="border border-theme-divider rounded-xl overflow-hidden">
                    <div className="p-3 bg-theme-surface-2 font-bold text-xs text-theme-body border-b border-theme-divider flex justify-between items-center">
                      <span>Store-Level Shortage &amp; Allocation</span>
                      <span className="text-[10px] text-theme-muted font-mono">{(genericReportData?.stores || []).length} Stores</span>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-theme-surface-3/50 text-theme-muted uppercase text-[9px] font-bold sticky top-0">
                          <tr>
                            <th className="p-2">Store</th>
                            <th className="p-2">State</th>
                            <th className="p-2 text-right">Ordered</th>
                            <th className="p-2 text-right">Billed</th>
                            <th className="p-2 text-right text-rose-400">Shortage</th>
                            <th className="p-2 text-right">Rate</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-theme-divider/40 font-mono text-[11px]">
                          {(genericReportData?.stores || []).slice(0, 50).map((st: any, idx: number) => (
                            <tr key={idx} className="hover:bg-theme-surface-hover">
                              <td className="p-2 font-bold text-blue-400">{st.site_code}</td>
                              <td className="p-2 text-theme-muted">{st.destination_state}</td>
                              <td className="p-2 text-right">{Number(st.ordered_qty).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                              <td className="p-2 text-right text-emerald-400">{Number(st.billed_qty).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                              <td className="p-2 text-right font-bold text-rose-400">{Number(st.pending_qty).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                              <td className="p-2 text-right font-bold text-slate-200">{st.fulfillment_rate}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Style Shortage Table */}
                  <div className="border border-theme-divider rounded-xl overflow-hidden">
                    <div className="p-3 bg-theme-surface-2 font-bold text-xs text-theme-body border-b border-theme-divider flex justify-between items-center">
                      <span>Style / Article Shortage Breakdown</span>
                      <span className="text-[10px] text-theme-muted font-mono">{(genericReportData?.styles || []).length} Styles</span>
                    </div>
                    <div className="max-h-72 overflow-y-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-theme-surface-3/50 text-theme-muted uppercase text-[9px] font-bold sticky top-0">
                          <tr>
                            <th className="p-2">Style Code</th>
                            <th className="p-2 text-center">HSN</th>
                            <th className="p-2 text-right">Ordered</th>
                            <th className="p-2 text-right">Billed</th>
                            <th className="p-2 text-right text-amber-400">Pending</th>
                            <th className="p-2 text-right">Pending Val</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-theme-divider/40 font-mono text-[11px]">
                          {(genericReportData?.styles || []).slice(0, 50).map((sty: any, idx: number) => (
                            <tr key={idx} className="hover:bg-theme-surface-hover">
                              <td className="p-2 font-bold text-theme-body">{sty.style_name}</td>
                              <td className="p-2 text-center text-theme-muted">{sty.hsn_code}</td>
                              <td className="p-2 text-right">{Number(sty.ordered_qty).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                              <td className="p-2 text-right text-emerald-400">{Number(sty.billed_qty).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                              <td className="p-2 text-right font-bold text-amber-400">{Number(sty.pending_qty).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                              <td className="p-2 text-right font-bold text-amber-300">₹{Number(sty.pending_val).toLocaleString("en-IN", { minimumFractionDigits: 0 })}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>

                {/* Actionable Orders Queue */}
                <div className="border border-theme-divider rounded-xl overflow-hidden">
                  <div className="p-3 bg-theme-surface-2 font-bold text-xs text-theme-body border-b border-theme-divider flex justify-between items-center">
                    <span className="flex items-center gap-2">
                      <ShoppingBag size={14} className="text-emerald-400" />
                      Actionable Orders Queue (Direct Invoice Conversion &amp; Confirmation)
                    </span>
                    <span className="text-[10px] text-theme-muted font-mono">{(genericReportData?.orders || []).length} Pending Orders</span>
                  </div>
                  <div className="max-h-96 overflow-y-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-theme-surface-3/50 text-theme-muted uppercase text-[9px] font-bold sticky top-0">
                        <tr>
                          <th className="p-2.5">Order No</th>
                          <th className="p-2.5">Customer PO</th>
                          <th className="p-2.5">Store / Site</th>
                          <th className="p-2.5 text-center">Age</th>
                          <th className="p-2.5 text-right">Ordered (PRS)</th>
                          <th className="p-2.5 text-right">Billed (PRS)</th>
                          <th className="p-2.5 text-right text-amber-400">Pending (PRS)</th>
                          <th className="p-2.5 text-right">Pending Val (₹)</th>
                          <th className="p-2.5 text-center">Status</th>
                          <th className="p-2.5 text-center">Quick Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-theme-divider/40 font-mono text-[11px]">
                        {(genericReportData?.orders || []).slice(0, 100).map((ord: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-2.5 font-bold text-blue-400">{ord.order_no}</td>
                            <td className="p-2.5 text-theme-muted">{ord.po_number || "—"}</td>
                            <td className="p-2.5 text-theme-body">{ord.site_code} ({ord.destination_state})</td>
                            <td className="p-2.5 text-center">
                              <span className={`px-2 py-0.5 rounded text-[9px] font-bold font-mono ${
                                ord.age_days > 30 ? "bg-rose-950/60 text-rose-300 border border-rose-500/40" :
                                ord.age_days > 14 ? "bg-amber-950/60 text-amber-300 border border-amber-500/40" :
                                "bg-emerald-950/60 text-emerald-300 border border-emerald-500/40"
                              }`}>
                                {ord.age_days}d
                              </span>
                            </td>
                            <td className="p-2.5 text-right font-bold">{Number(ord.ordered_qty).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                            <td className="p-2.5 text-right text-emerald-400">{Number(ord.billed_qty).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                            <td className="p-2.5 text-right font-bold text-amber-400">{Number(ord.pending_qty).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</td>
                            <td className="p-2.5 text-right font-bold text-amber-300">₹{Number(ord.pending_val).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-2.5 text-center">
                              <span className="px-2 py-0.5 rounded text-[9px] uppercase font-bold font-sans bg-slate-800 text-slate-300 border border-slate-700">
                                {ord.fulfillment_status}
                              </span>
                            </td>
                            <td className="p-2.5 text-center flex items-center justify-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handlePreviewSO(ord.order_no)}
                                className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded border border-slate-700 text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                                title="Print SO Confirmation"
                              >
                                <Printer size={11} /> Preview
                              </button>
                              <button
                                type="button"
                                disabled
                                className="px-2 py-1 bg-slate-500 disabled:opacity-60 text-white rounded text-[10px] font-bold flex items-center gap-1 shadow-sm cursor-not-allowed"
                                title="Sales Order billing is disabled until atomic source allocation is enabled."
                              >
                                <Sparkles size={11} /> Disabled
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

    </>
  );
};
