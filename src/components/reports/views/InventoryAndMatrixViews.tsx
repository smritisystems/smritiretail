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
 * Classification: MOD-11 Inventory, Matrix & Merchandise Views
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React, { useState } from "react";
import { Download, Search, Boxes, Warehouse } from "lucide-react";
import { useLocationUiConfig } from "../../../utils/locationPreferences.ts";

export interface InventoryAndMatrixViewsProps {
  selectedReport: any;
  genericReportData: any;
  filteredStockLines: any[];
  stockTotals: { totalArticles: number; totalQty: number; totalValuation: number; lowStockCount: number };
  reportSearchQuery: string;
  setReportSearchQuery: (q: string) => void;
}

export const InventoryAndMatrixViews: React.FC<InventoryAndMatrixViewsProps> = ({
  selectedReport,
  genericReportData,
  filteredStockLines,
  stockTotals,
  reportSearchQuery,
  setReportSearchQuery,
}) => {
  const locationUi = useLocationUiConfig();
  const caption = locationUi.locationCaption || "Godown";
  const allReportWarehouses: Array<{ id: string; code: string; name: string; is_default_for_branch?: boolean }> = Array.isArray(
    genericReportData?.warehouses
  )
    ? genericReportData.warehouses
    : [];
  const [showGodownMatrix, setShowGodownMatrix] = useState<boolean>(true);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const PAGE_SIZE = 50;

  // Keep matrix columns focused & fast: prefer godowns holding stock or marked default (max 10 columns)
  const reportWarehouses = React.useMemo(() => {
    if (allReportWarehouses.length <= 10) return allReportWarehouses;
    const activeStockByWh = new Map<string, number>();
    for (const s of filteredStockLines) {
      for (const [whId, qty] of Object.entries(s.warehouseQtys || {})) {
        const n = Number(qty || 0);
        if (n > 0) activeStockByWh.set(whId, (activeStockByWh.get(whId) || 0) + n);
      }
    }
    return [...allReportWarehouses]
      .sort((a, b) => {
        const defDiff = Number(Boolean(b.is_default_for_branch)) - Number(Boolean(a.is_default_for_branch));
        if (defDiff !== 0) return defDiff;
        return (activeStockByWh.get(b.id) || 0) - (activeStockByWh.get(a.id) || 0);
      })
      .slice(0, 10);
  }, [allReportWarehouses, filteredStockLines]);

  const totalPages = Math.max(1, Math.ceil(filteredStockLines.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedStockLines = React.useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredStockLines.slice(start, start + PAGE_SIZE);
  }, [filteredStockLines, safePage]);

  const matrixActive = showGodownMatrix && reportWarehouses.length > 0;

  return (
    <>
            {/* RPT-INV-001: Current Stock on Hand & Valuation */}
            {selectedReport.id === "RPT-INV-001" && (
              <div className="p-4 space-y-4">
                {/* KPI Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">TOTAL ARTICLES / SKUS</span>
                    <p className="text-lg font-black text-theme-body mt-0.5">{stockTotals.totalArticles} Items</p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">In inventory catalog</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">TOTAL ON-HAND STOCK</span>
                    <p className="text-lg font-black text-blue-500 mt-0.5">
                      {stockTotals.totalQty.toLocaleString("en-IN", { minimumFractionDigits: 0 })} Pcs
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">Physical warehouse count</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">TOTAL STOCK VALUATION</span>
                    <p className="text-lg font-black text-emerald-500 mt-0.5">
                      ₹{stockTotals.totalValuation.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">At average landing cost</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">LOW STOCK ALERTS</span>
                    <p className={`text-lg font-black mt-0.5 ${stockTotals.lowStockCount > 0 ? "text-rose-500" : "text-emerald-500"}`}>
                      {stockTotals.lowStockCount} Articles
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">Below reorder threshold</p>
                  </div>
                </div>

                {/* Instant Search Bar & Matrix Toggle */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-theme-surface-2 p-3 rounded-xl border border-theme-divider">
                  <div className="text-xs font-bold text-theme-body flex items-center gap-2 flex-wrap">
                    <Boxes size={14} className="text-purple-500" />
                    <span>
                      {matrixActive
                        ? `Physical Stock Balance — ${caption}-wise Matrix (${reportWarehouses.length} ${caption}s)`
                        : "Physical Stock Balance Summary"}
                    </span>
                    {reportWarehouses.length > 0 && (
                      <button
                        type="button"
                        data-testid="toggle-rpt-godown-matrix"
                        onClick={() => setShowGodownMatrix((v) => !v)}
                        className="ml-2 inline-flex items-center gap-1 rounded-lg border border-theme-border bg-theme-surface-1 px-2.5 py-1 text-[11px] font-semibold text-theme-body hover:border-theme-primary cursor-pointer"
                      >
                        <Warehouse size={12} />
                        {showGodownMatrix ? "Summary Only" : `Show ${caption} Columns`}
                      </button>
                    )}
                  </div>
                  <div className="relative w-full sm:w-80">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted" />
                    <input
                      type="text"
                      value={reportSearchQuery}
                      onChange={(e) => setReportSearchQuery(e.target.value)}
                      placeholder="Search Article No, Description, Category..."
                      className="w-full bg-theme-surface-1 border border-theme-border rounded-lg pl-9 pr-3 py-1.5 text-xs text-theme-body placeholder-theme-muted focus:outline-none focus:border-theme-primary font-medium"
                    />
                    {reportSearchQuery && (
                      <button
                        type="button"
                        onClick={() => {
                          setReportSearchQuery("");
                          setCurrentPage(1);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-theme-muted hover:text-theme-body text-xs"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>

                {/* Stock Table */}
                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-mono tracking-wider font-bold">
                      <tr>
                        <th className="p-3">Article / SKU</th>
                        <th className="p-3">Item Description</th>
                        <th className="p-3">Category</th>
                        <th className="p-3 text-right">On-Hand (Pcs)</th>
                        {matrixActive &&
                          reportWarehouses.map((w) => (
                            <th key={w.id} className="p-3 text-right whitespace-nowrap" title={w.name}>
                              {w.code}
                            </th>
                          ))}
                        {matrixActive && <th className="p-3 text-right">In-Transit</th>}
                        <th className="p-3 text-right">Avg Unit Cost (₹)</th>
                        <th className="p-3 text-right">Stock Valuation (₹)</th>
                        <th className="p-3 text-right">Min Level</th>
                        <th className="p-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {paginatedStockLines.length === 0 ? (
                        <tr>
                          <td colSpan={8 + (matrixActive ? reportWarehouses.length + 1 : 0)} className="p-8 text-center text-theme-muted">
                            No inventory items found matching search criteria.
                          </td>
                        </tr>
                      ) : (
                        paginatedStockLines.map((s: any) => (
                          <tr key={s.key} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-purple-400 whitespace-nowrap">{s.articleNo}</td>
                            <td className="p-3 text-theme-body font-medium">{s.productName}</td>
                            <td className="p-3 text-theme-muted whitespace-nowrap">{s.category}</td>
                            <td className="p-3 text-right font-mono font-bold text-blue-400">
                              {s.onHand.toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                            </td>
                            {matrixActive &&
                              reportWarehouses.map((w) => (
                                <td key={w.id} className="p-3 text-right font-mono text-theme-body">
                                  {Number(s.warehouseQtys?.[w.id] || 0).toLocaleString("en-IN", {
                                    minimumFractionDigits: 0,
                                  })}
                                </td>
                              ))}
                            {matrixActive && (
                              <td className="p-3 text-right font-mono text-amber-500">
                                {Number(s.inTransitQty || 0).toLocaleString("en-IN", {
                                  minimumFractionDigits: 0,
                                })}
                              </td>
                            )}
                            <td className="p-3 text-right font-mono">
                              {s.avgCost.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-500">
                              ₹{s.stockValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono text-theme-muted">{s.minLevel}</td>
                            <td className="p-3 text-center whitespace-nowrap">
                              <span className={`px-2 py-0.5 rounded text-[9px] uppercase font-bold tracking-wider border font-mono ${
                                s.status === "LOW"
                                  ? "bg-rose-500/10 text-rose-600 border-rose-500/20"
                                  : "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                              }`}>
                                {s.status === "LOW" ? "LOW STOCK" : "IN STOCK"}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                    {filteredStockLines.length > 0 && (
                      <tfoot className="bg-theme-surface-2 font-bold border-t border-theme-divider">
                        <tr>
                          <td colSpan={3} className="p-3 font-mono text-xs uppercase tracking-wider text-theme-body">
                            Total Valuation ({filteredStockLines.length} Items)
                          </td>
                          <td className="p-3 text-right font-mono text-blue-500 text-xs">
                            {stockTotals.totalQty.toLocaleString("en-IN", { minimumFractionDigits: 0 })} Pcs
                          </td>
                          {matrixActive &&
                            reportWarehouses.map((w) => (
                              <td key={w.id} className="p-3 text-right font-mono text-xs text-theme-muted">
                                {filteredStockLines
                                  .reduce((acc: number, s: any) => acc + Number(s.warehouseQtys?.[w.id] || 0), 0)
                                  .toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                              </td>
                            ))}
                          {matrixActive && (
                            <td className="p-3 text-right font-mono text-xs text-amber-500">
                              {filteredStockLines
                                .reduce((acc: number, s: any) => acc + Number(s.inTransitQty || 0), 0)
                                .toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                            </td>
                          )}
                          <td className="p-3"></td>
                          <td className="p-3 text-right font-mono text-emerald-500 text-xs">
                            ₹{stockTotals.totalValuation.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>
                          <td colSpan={2} className="p-3"></td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
                {filteredStockLines.length > PAGE_SIZE && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-theme-surface-2 border border-theme-divider rounded-xl text-xs">
                    <span className="text-theme-muted font-mono">
                      Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredStockLines.length)} of {filteredStockLines.length} items
                      {allReportWarehouses.length > reportWarehouses.length && matrixActive
                        ? ` · Top ${reportWarehouses.length} active ${caption.toLowerCase()}s of ${allReportWarehouses.length}`
                        : ""}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={safePage <= 1}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="px-2.5 py-1 rounded-lg border border-theme-divider bg-theme-surface-1 font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        Prev
                      </button>
                      <span className="px-2 font-mono font-bold">
                        Page {safePage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        disabled={safePage >= totalPages}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className="px-2.5 py-1 rounded-lg border border-theme-divider bg-theme-surface-1 font-semibold disabled:opacity-40 cursor-pointer"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* RPT-MIS-005: Salesperson-wise Discount */}
            {selectedReport.id === "RPT-MIS-005" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-2 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Active Salespersons</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_salespersons ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Conceded Discount</span>
                    <p className="text-sm font-black text-amber-400 mt-1">₹{Number(genericReportData?.total_discount ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Salesperson ID</th>
                        <th className="p-3">Salesperson Name</th>
                        <th className="p-3 text-center">Bills Count</th>
                        <th className="p-3 text-right">Total Sales (₹)</th>
                        <th className="p-3 text-right">Total Discount (₹)</th>
                        <th className="p-3 text-right">Discount %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={6} className="p-6 text-center text-theme-muted">No salesperson discount records found.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.salesperson_id || "UNASSIGNED"}</td>
                            <td className="p-3 text-theme-body font-medium">{l.salesperson_name}</td>
                            <td className="p-3 text-center font-mono">{l.bills_count}</td>
                            <td className="p-3 text-right font-mono font-medium">{Number(l.total_sales).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">{Number(l.total_discount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-purple-400 font-bold">{Number(l.discount_pct).toFixed(2)}%</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-OPS-001: Discount Given Summary */}
            {selectedReport.id === "RPT-OPS-001" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Discounted Invoices</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_bills ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Gross Value</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_gross ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Discount</span>
                    <p className="text-sm font-black text-amber-400 mt-1">₹{Number(genericReportData?.total_discount ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Net Revenue</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_net ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Effective Disc %</span>
                    <p className="text-sm font-black text-purple-400 mt-1">{Number(genericReportData?.overall_discount_pct ?? 0).toFixed(2)}%</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Invoice #</th>
                        <th className="p-3">Date</th>
                        <th className="p-3">Customer</th>
                        <th className="p-3">Salesperson</th>
                        <th className="p-3 text-right">Gross (₹)</th>
                        <th className="p-3 text-right">Discount (₹)</th>
                        <th className="p-3 text-right">Disc %</th>
                        <th className="p-3 text-right">Net (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={8} className="p-6 text-center text-theme-muted">No discount records found for the selected period.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.invoice_number}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.invoice_date}</td>
                            <td className="p-3 text-theme-body">{l.customer_name || "Walk-in"}</td>
                            <td className="p-3 font-medium text-theme-body">{l.salesperson_name || "Store Default"}</td>
                            <td className="p-3 text-right font-mono">{Number(l.gross_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">{Number(l.discount_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-purple-400">{Number(l.discount_pct).toFixed(2)}%</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">{Number(l.net_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-MRC-003: Item-wise Sales Returns */}
            {selectedReport.id === "RPT-MRC-003" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Return Lines</span>
                    <p className="text-sm font-black text-rose-400 mt-1">{genericReportData?.total_returns ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Qty Returned</span>
                    <p className="text-sm font-black text-rose-400 mt-1">{Number(genericReportData?.total_qty ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Refund Amount</span>
                    <p className="text-sm font-black text-rose-400 mt-1">₹{Number(genericReportData?.total_amount ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Return #</th>
                        <th className="p-3">Return Date</th>
                        <th className="p-3">Original Invoice #</th>
                        <th className="p-3">Item Code</th>
                        <th className="p-3">Item Description</th>
                        <th className="p-3 text-right">Return Qty</th>
                        <th className="p-3 text-right">Rate (₹)</th>
                        <th className="p-3 text-right">Tax (₹)</th>
                        <th className="p-3 text-right">Refund Total (₹)</th>
                        <th className="p-3">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={10} className="p-6 text-center text-theme-muted">No sales returns recorded for the selected period.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-rose-400">{l.return_number}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.return_date}</td>
                            <td className="p-3 font-mono text-blue-400">{l.original_invoice_no || "—"}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.product_code || "—"}</td>
                            <td className="p-3 text-theme-body font-medium">{l.product_name}</td>
                            <td className="p-3 text-right font-mono font-bold text-rose-400">{Number(l.quantity).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono">{Number(l.price).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-purple-400">{Number(l.tax_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-rose-400">{Number(l.total_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-theme-muted text-[11px]">{l.reason || "Customer return"}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-MRC-001: Attribute+Size wise Sales */}
            {selectedReport.id === "RPT-MRC-001" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Attribute Clusters</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_groups ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Units Sold</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{Number(genericReportData?.total_qty ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Net Revenue</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_net ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Product</th>
                        <th className="p-3">Style</th>
                        <th className="p-3">Category</th>
                        <th className="p-3">Brand</th>
                        <th className="p-3">Color</th>
                        <th className="p-3">Size</th>
                        <th className="p-3 text-right">Qty Sold</th>
                        <th className="p-3 text-right">Gross (₹)</th>
                        <th className="p-3 text-right">Discount (₹)</th>
                        <th className="p-3 text-right">Net Revenue (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={10} className="p-6 text-center text-theme-muted">No merchandise sales matrix data found for the selected period.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3">
                              <div className="font-semibold text-theme-body">{l.product_name || "Uncatalogued Item"}</div>
                              <div className="text-[10px] font-mono text-theme-muted">{l.product_code || "N/A"}</div>
                            </td>
                            <td className="p-3 font-mono text-theme-primary">{l.style_code || "N/A"}</td>
                            <td className="p-3 font-semibold text-theme-body">{l.category}</td>
                            <td className="p-3 text-theme-muted">{l.brand}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.color}</td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded text-[9px] font-mono font-bold bg-theme-surface-3 text-blue-300 border border-theme-divider">
                                {l.size}
                              </span>
                            </td>
                            <td className="p-3 text-right font-mono font-bold text-blue-300">{Number(l.qty_sold).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono">{Number(l.gross_revenue ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-amber-400">{Number(l.discount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">{Number(l.net_revenue ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-TAX-006: Statutory GST Tax Invoices Master Register */}
            {selectedReport.id === "RPT-TAX-006" && (
              <div className="p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-theme-surface-2 p-3.5 rounded-xl border border-theme-divider">
                  <div>
                    <h5 className="font-bold text-theme-body text-xs flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      Statutory GST Tax Invoices Master Register
                    </h5>
                    <p className="text-[10px] text-theme-muted font-mono mt-0.5">
                      Statutory GST Compliance Register • Filter by Tax Rate, Customer &amp; Financial Year
                    </p>
                  </div>
                  <a
                    href="/api/v1/reports/export/tax-invoices-excel"
                    download
                    className="px-3.5 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors cursor-pointer"
                  >
                    <Download size={13} /> Download Full 6-Sheet Excel (.xlsx)
                  </a>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Invoices</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_invoices ?? 0} Bills</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Active / Cancelled</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">
                      {genericReportData?.completed_count ?? 0} <span className="text-rose-400 font-normal text-xs">/ {genericReportData?.cancelled_count ?? 0}</span>
                    </p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Pairs (Units)</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{Number(genericReportData?.total_quantity ?? 0).toLocaleString("en-IN")}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Taxable Value</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_taxable ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total IGST (5%)</span>
                    <p className="text-sm font-black text-purple-400 mt-1">₹{Number(genericReportData?.total_tax ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Gross Grand Total</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_grand_total ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3 text-center">Bill #</th>
                        <th className="p-3">Invoice No</th>
                        <th className="p-3">Date</th>
                        <th className="p-3 text-center">Status</th>
                        <th className="p-3 text-center">Store Code</th>
                        <th className="p-3">Store Location</th>
                        <th className="p-3">Place of Supply</th>
                        <th className="p-3 text-right">Pairs</th>
                        <th className="p-3 text-right">Taxable (₹)</th>
                        <th className="p-3 text-right">IGST 5% (₹)</th>
                        <th className="p-3 text-right">Grand Total (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={11} className="p-6 text-center text-theme-muted">No statutory tax invoices found in the selected range.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => {
                          const isCan = l.status === "CANCELLED";
                          return (
                            <tr key={idx} className={`hover:bg-theme-surface-hover transition-colors ${isCan ? "bg-rose-50/40 text-rose-900" : ""}`}>
                              <td className="p-3 text-center font-mono font-bold">{l.bill_no || idx + 1}</td>
                              <td className="p-3 font-mono font-bold text-blue-400">{l.invoice_number}</td>
                              <td className="p-3 font-mono text-theme-muted">{l.invoice_date}</td>
                              <td className="p-3 text-center">
                                <span className={`px-2 py-0.5 rounded text-[9px] font-mono font-bold uppercase ${isCan ? "bg-rose-100 text-rose-700 border border-rose-200" : "bg-emerald-100 text-emerald-700 border border-emerald-200"}`}>
                                  {l.status}
                                </span>
                              </td>
                              <td className="p-3 text-center font-mono text-theme-muted">{l.sis_code || "—"}</td>
                              <td className="p-3 text-theme-body font-medium truncate max-w-[180px]" title={l.site_name || l.shipping_address}>{l.site_name || l.shipping_address}</td>
                              <td className="p-3 text-theme-muted text-[11px]">{l.place_of_supply}</td>
                              <td className="p-3 text-right font-mono font-bold text-blue-400">{Number(l.total_quantity).toLocaleString("en-IN")}</td>
                              <td className="p-3 text-right font-mono">{Number(l.taxable_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                              <td className="p-3 text-right font-mono text-purple-400">{Number(l.total_tax).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                              <td className="p-3 text-right font-mono font-bold text-emerald-400">₹{Number(l.grand_total).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-MRC-005: Article, Color & Size Variant Matrix */}
            {selectedReport.id === "RPT-MRC-005" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Variants</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_variants ?? 0} Styles</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Pairs Sold</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{Number(genericReportData?.total_units ?? 0).toLocaleString("en-IN")} Pairs</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Taxable Value</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_taxable ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">IGST 5%</span>
                    <p className="text-sm font-black text-purple-400 mt-1">₹{Number(genericReportData?.total_tax ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Gross Total</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_gross ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Article Code</th>
                        <th className="p-3">Color</th>
                        <th className="p-3 text-right">Size 36</th>
                        <th className="p-3 text-right">Size 37</th>
                        <th className="p-3 text-right">Size 38</th>
                        <th className="p-3 text-right">Size 39</th>
                        <th className="p-3 text-right">Size 40</th>
                        <th className="p-3 text-right">Size 41</th>
                        <th className="p-3 text-right">Size 42</th>
                        <th className="p-3 text-right">Total Units</th>
                        <th className="p-3 text-right">Taxable (₹)</th>
                        <th className="p-3 text-right">Tax 5% (₹)</th>
                        <th className="p-3 text-right">Gross Total (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.rows || genericReportData.rows.length === 0) ? (
                        <tr><td colSpan={13} className="p-6 text-center text-theme-muted">No article size curve data found for the selected filter.</td></tr>
                      ) : (
                        genericReportData.rows.map((r: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{r.article}</td>
                            <td className="p-3 font-semibold text-theme-body">{r.color}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{Number(r.size_36).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{Number(r.size_37).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{Number(r.size_38).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{Number(r.size_39).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{Number(r.size_40).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{Number(r.size_41).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{Number(r.size_42).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono font-bold text-blue-400">{Number(r.total_units).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono">{Number(r.taxable_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-purple-400">{Number(r.tax_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">₹{Number(r.gross_total).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-OPS-006: Store-Wise SIS Tax Register */}
            {selectedReport.id === "RPT-OPS-006" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Active Stores</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_stores ?? 0} Stores</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Invoices</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{genericReportData?.total_invoices ?? 0} Bills</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Taxable Value</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_taxable ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Revenue</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_grand ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3 text-center">Store Code</th>
                        <th className="p-3">Store Location Name</th>
                        <th className="p-3 text-right">Invoices</th>
                        <th className="p-3 text-right">Completed</th>
                        <th className="p-3 text-right">Cancelled</th>
                        <th className="p-3 text-right">Taxable (₹)</th>
                        <th className="p-3 text-right">IGST 5% (₹)</th>
                        <th className="p-3 text-right">Grand Total (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={8} className="p-6 text-center text-theme-muted">No store records found.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 text-center font-mono font-bold text-blue-400">{l.sis_code}</td>
                            <td className="p-3 text-theme-body font-medium">{l.site_name}</td>
                            <td className="p-3 text-right font-mono font-bold">{l.total_invoices}</td>
                            <td className="p-3 text-right font-mono text-emerald-400">{l.completed_count}</td>
                            <td className="p-3 text-right font-mono text-rose-400">{l.cancelled_count}</td>
                            <td className="p-3 text-right font-mono">{Number(l.taxable_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-purple-400">{Number(l.tax_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">₹{Number(l.grand_total).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
    </>
  );
};
