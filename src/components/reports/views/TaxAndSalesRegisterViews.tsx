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
 * Classification: MOD-11 Tax & Sales Register Views
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React from "react";
import { ArrowRight, Receipt, Search, Store, TableProperties } from "lucide-react";
import { formatCurrency, formatNumber } from "../../../utils/formatters";

export interface TaxAndSalesRegisterViewsProps {
  selectedReport: any;
  salesReportData: any;
  genericReportData: any;
  handleLaunchStandardReport: (type: "sales_register" | "cashier_summary" | "purchase_register" | "stock_on_hand") => void;
  salesViewMode: "detailed" | "bill_summary";
  setSalesViewMode: (m: "detailed" | "bill_summary") => void;
  activeStoreName: string;
  isLocationsManagementEnabled: boolean;
  reportSearchQuery: string;
  setReportSearchQuery: (q: string) => void;
  filteredSalesLines: any[];
  billSummaryList: any[];
  salesRegisterTotals: { totalBills: number; totalQuantity: number; totalDiscount: number; totalTax: number; totalNet: number };
  handleReportSort: (key: string) => void;
  getSortIndicator: (key: string) => string;
}

export const TaxAndSalesRegisterViews: React.FC<TaxAndSalesRegisterViewsProps> = ({
  selectedReport,
  salesReportData,
  genericReportData,
  handleLaunchStandardReport,
  salesViewMode,
  setSalesViewMode,
  activeStoreName,
  isLocationsManagementEnabled,
  reportSearchQuery,
  setReportSearchQuery,
  filteredSalesLines,
  billSummaryList,
  salesRegisterTotals,
  handleReportSort,
  getSortIndicator,
}) => {
  return (
    <>
            {/* RPT-SAL-001: Daily Cashier & Payment Summary Register */}
            {selectedReport.id === "RPT-SAL-001" && (
              <div className="p-4 space-y-4">
                {/* 4 Payment Tender KPI Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">💵 CASH IN HAND</span>
                    <p className="text-lg font-black text-emerald-500 mt-0.5">
                      ₹{Number(salesReportData?.cash_sales || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">Physical cash drawer</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">📱 UPI / QR ONLINE</span>
                    <p className="text-lg font-black text-purple-500 mt-0.5">
                      ₹{Number(salesReportData?.upi_sales || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">Instant digital settlement</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">💳 CARD (DEBIT / CREDIT)</span>
                    <p className="text-lg font-black text-blue-500 mt-0.5">
                      ₹{Number(salesReportData?.card_sales || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">EDC machine batches</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">📒 CUSTOMER CREDIT / DUE</span>
                    <p className="text-lg font-black text-amber-500 mt-0.5">
                      ₹{Number(salesReportData?.credit_sales || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">Khata / account receivable</p>
                  </div>
                </div>

                {/* Banner & Total Collections Action Bar */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-gradient-to-r from-theme-surface-2 via-theme-surface-1 to-theme-surface-2 p-4 rounded-xl border border-theme-divider">
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-theme-body flex items-center gap-2">
                      <span className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 font-mono font-bold">
                        VERIFIED TOTAL
                      </span>
                      <span>Total Net Collections: ₹{Number(salesReportData?.total_sales || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                    <p className="text-[11px] text-theme-muted">
                      Across {salesReportData?.total_invoices || 0} completed invoices (Tax Collected GST: ₹{Number(salesReportData?.tax_total || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleLaunchStandardReport("sales_register")}
                    className="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors cursor-pointer self-start sm:self-auto"
                  >
                    <Receipt size={14} />
                    <span>View Bill-Wise Line Items</span>
                    <ArrowRight size={13} />
                  </button>
                </div>

                {/* Tender Breakdown Table */}
                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-mono tracking-wider font-bold">
                      <tr>
                        <th className="p-3">Tender Mode</th>
                        <th className="p-3">Settlement Type</th>
                        <th className="p-3 text-right">Net Collections (₹)</th>
                        <th className="p-3 text-right">Share of Revenue (%)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {[
                        { mode: "Cash", type: "Counter Register Drawer", amt: Number(salesReportData?.cash_sales || 0), color: "text-emerald-500" },
                        { mode: "UPI / QR Code", type: "Direct Bank Settlement", amt: Number(salesReportData?.upi_sales || 0), color: "text-purple-500" },
                        { mode: "Debit / Credit Card", type: "POS Terminal Swipe", amt: Number(salesReportData?.card_sales || 0), color: "text-blue-500" },
                        { mode: "Customer Credit / Due", type: "Store Ledger Receivable", amt: Number(salesReportData?.credit_sales || 0), color: "text-amber-500" },
                      ].map((t) => {
                        const total = Number(salesReportData?.total_sales || 0);
                        const share = total > 0 ? ((t.amt / total) * 100).toFixed(1) : "0.0";
                        return (
                          <tr key={t.mode} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-bold text-theme-body">{t.mode}</td>
                            <td className="p-3 text-theme-muted">{t.type}</td>
                            <td className={`p-3 text-right font-mono font-bold ${t.color}`}>
                              ₹{t.amt.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono text-theme-body font-semibold">{share}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-theme-surface-2 font-bold border-t border-theme-divider">
                      <tr>
                        <td colSpan={2} className="p-3 font-mono text-xs uppercase tracking-wider text-theme-body">
                          Total Revenue
                        </td>
                        <td className="p-3 text-right font-mono text-emerald-500 text-xs">
                          ₹{Number(salesReportData?.total_sales || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="p-3 text-right font-mono text-theme-body text-xs">100.0%</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-TAX-001: Tax Register */}
            {selectedReport.id === "RPT-TAX-001" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Invoices</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_invoices ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Taxable Value</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_taxable ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">CGST</span>
                    <p className="text-sm font-black text-blue-400 mt-1">₹{Number(genericReportData?.total_cgst ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">SGST</span>
                    <p className="text-sm font-black text-blue-400 mt-1">₹{Number(genericReportData?.total_sgst ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">IGST</span>
                    <p className="text-sm font-black text-blue-400 mt-1">₹{Number(genericReportData?.total_igst ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Tax</span>
                    <p className="text-sm font-black text-purple-400 mt-1">₹{Number(genericReportData?.total_tax ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th onClick={() => handleReportSort("invoice_number")} className="p-3 cursor-pointer select-none hover:text-indigo-400">
                          Invoice # <span className="text-[10px]">{getSortIndicator("invoice_number")}</span>
                        </th>
                        <th onClick={() => handleReportSort("invoice_date")} className="p-3 cursor-pointer select-none hover:text-indigo-400">
                          Date <span className="text-[10px]">{getSortIndicator("invoice_date")}</span>
                        </th>
                        <th onClick={() => handleReportSort("customer_name")} className="p-3 cursor-pointer select-none hover:text-indigo-400">
                          Customer <span className="text-[10px]">{getSortIndicator("customer_name")}</span>
                        </th>
                        <th onClick={() => handleReportSort("taxable_amount")} className="p-3 text-right cursor-pointer select-none hover:text-indigo-400">
                          Taxable (₹) <span className="text-[10px]">{getSortIndicator("taxable_amount")}</span>
                        </th>
                        <th onClick={() => handleReportSort("cgst_rate")} className="p-3 text-right cursor-pointer select-none hover:text-indigo-400">
                          CGST % <span className="text-[10px]">{getSortIndicator("cgst_rate")}</span>
                        </th>
                        <th onClick={() => handleReportSort("cgst_amount")} className="p-3 text-right cursor-pointer select-none hover:text-indigo-400">
                          CGST (₹) <span className="text-[10px]">{getSortIndicator("cgst_amount")}</span>
                        </th>
                        <th onClick={() => handleReportSort("sgst_rate")} className="p-3 text-right cursor-pointer select-none hover:text-indigo-400">
                          SGST % <span className="text-[10px]">{getSortIndicator("sgst_rate")}</span>
                        </th>
                        <th onClick={() => handleReportSort("sgst_amount")} className="p-3 text-right cursor-pointer select-none hover:text-indigo-400">
                          SGST (₹) <span className="text-[10px]">{getSortIndicator("sgst_amount")}</span>
                        </th>
                        <th onClick={() => handleReportSort("igst_rate")} className="p-3 text-right cursor-pointer select-none hover:text-indigo-400">
                          IGST % <span className="text-[10px]">{getSortIndicator("igst_rate")}</span>
                        </th>
                        <th onClick={() => handleReportSort("igst_amount")} className="p-3 text-right cursor-pointer select-none hover:text-indigo-400">
                          IGST (₹) <span className="text-[10px]">{getSortIndicator("igst_amount")}</span>
                        </th>
                        <th onClick={() => handleReportSort("total_tax")} className="p-3 text-right cursor-pointer select-none hover:text-indigo-400">
                          Total Tax (₹) <span className="text-[10px]">{getSortIndicator("total_tax")}</span>
                        </th>
                        <th onClick={() => handleReportSort("net_amount")} className="p-3 text-right cursor-pointer select-none hover:text-indigo-400">
                          Net Amount (₹) <span className="text-[10px]">{getSortIndicator("net_amount")}</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={12} className="p-6 text-center text-theme-muted">No tax register records found for the selected period.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.invoice_number}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.invoice_date}</td>
                            <td className="p-3 text-theme-body">{l.customer_name || "Walk-in Customer"}</td>
                            <td className="p-3 text-right font-mono font-medium">{Number(l.taxable_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{formatNumber(l.cgst_rate, 2)}%</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{formatCurrency(l.cgst_amount)}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{formatNumber(l.sgst_rate, 2)}%</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{formatCurrency(l.sgst_amount)}</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{formatNumber(l.igst_rate, 2)}%</td>
                            <td className="p-3 text-right font-mono text-theme-muted">{formatCurrency(l.igst_amount)}</td>
                            <td className="p-3 text-right font-mono font-bold text-purple-400">{Number(l.total_tax).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">{Number(l.net_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-TAX-002: Bill-wise Sales */}
            {selectedReport.id === "RPT-TAX-002" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Bills</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_bills ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Gross Amount</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_gross ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Discount</span>
                    <p className="text-sm font-black text-amber-400 mt-1">₹{Number(genericReportData?.total_discount ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Tax</span>
                    <p className="text-sm font-black text-purple-400 mt-1">₹{Number(genericReportData?.total_tax ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Net Revenue</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_net ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Invoice #</th>
                        <th className="p-3">Date</th>
                        <th className="p-3">Customer</th>
                        <th className="p-3">Payment Mode</th>
                        <th className="p-3 text-center">Items</th>
                        <th className="p-3 text-right">Gross (₹)</th>
                        <th className="p-3 text-right">Discount (₹)</th>
                        <th className="p-3 text-right">Tax (₹)</th>
                        <th className="p-3 text-right">Net Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={9} className="p-6 text-center text-theme-muted">No bill-wise sales records found for the selected period.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.invoice_number}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.invoice_date}</td>
                            <td className="p-3 text-theme-body">{l.customer_name || "Walk-in"}</td>
                            <td className="p-3">
                              <span className="px-2 py-0.5 rounded text-[9px] uppercase font-bold tracking-wider bg-theme-surface-3 text-blue-400 border border-theme-divider">
                                {l.payment_mode || "CASH"}
                              </span>
                            </td>
                            <td className="p-3 text-center font-mono">{l.items_count}</td>
                            <td className="p-3 text-right font-mono">{Number(l.gross_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-amber-400">{Number(l.discount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-purple-400">{Number(l.tax_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">{Number(l.net_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-TAX-003: Item-wise Sales */}
            {selectedReport.id === "RPT-TAX-003" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Distinct Products</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_items ?? 0}</p>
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
                        <th className="p-3">Product Code</th>
                        <th className="p-3">Product Name</th>
                        <th className="p-3">HSN</th>
                        <th className="p-3 text-right">Qty Sold</th>
                        <th className="p-3 text-right">Gross (₹)</th>
                        <th className="p-3 text-right">Discount (₹)</th>
                        <th className="p-3 text-right">Tax (₹)</th>
                        <th className="p-3 text-right">Net (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={8} className="p-6 text-center text-theme-muted">No item-wise sales records found for the selected period.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.product_code || "N/A"}</td>
                            <td className="p-3 text-theme-body font-medium">{l.product_name}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.hsn_code || "—"}</td>
                            <td className="p-3 text-right font-mono font-bold text-blue-300">{Number(l.qty_sold).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono">{Number(l.gross_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-amber-400">{Number(l.discount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-purple-400">{Number(l.tax_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">{Number(l.net_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-TAX-004: Cancelled Bills */}
            {selectedReport.id === "RPT-TAX-004" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Cancelled Bills</span>
                    <p className="text-sm font-black text-rose-400 mt-1">{genericReportData?.total_cancelled ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Voided Value</span>
                    <p className="text-sm font-black text-rose-400 mt-1">₹{Number(genericReportData?.total_value_voided ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Invoice #</th>
                        <th className="p-3">Invoice Date</th>
                        <th className="p-3">Customer</th>
                        <th className="p-3">Cancelled By</th>
                        <th className="p-3">Cancellation Reason</th>
                        <th className="p-3 text-right">Voided Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={6} className="p-6 text-center text-theme-muted">No cancelled bills recorded for the selected period. Clean audit state.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-rose-400">{l.invoice_number}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.invoice_date}</td>
                            <td className="p-3 text-theme-body">{l.customer_name || "Walk-in"}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.cancelled_by || "SYSTEM"}</td>
                            <td className="p-3 text-theme-muted">{l.cancellation_reason || "Voided transaction"}</td>
                            <td className="p-3 text-right font-mono font-bold text-rose-400">{Number(l.voided_amount).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-TAX-005 & RPT-SAL-013: Daily Sales Register (Bill & Item Detail) */}
            {(selectedReport.id === "RPT-TAX-005" || selectedReport.id === "RPT-SAL-013") && (
              <div className="p-4 space-y-4">
                {/* KPI Summary Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">TOTAL BILLS CUT</span>
                    <p className="text-lg font-black text-theme-body mt-0.5">{salesRegisterTotals.totalBills} Invoices</p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">{filteredSalesLines.length} line items</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">TOTAL QUANTITY (PCS)</span>
                    <p className="text-lg font-black text-blue-500 mt-0.5">
                      {salesRegisterTotals.totalQuantity.toLocaleString("en-IN", { minimumFractionDigits: 0 })} Pcs
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">Units sold at POS</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">TOTAL CONCESSIONS (₹)</span>
                    <p className="text-lg font-black text-amber-500 mt-0.5">
                      ₹{salesRegisterTotals.totalDiscount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">Discounts & offers given</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted font-mono">NET REVENUE (₹)</span>
                    <p className="text-lg font-black text-emerald-500 mt-0.5">
                      ₹{salesRegisterTotals.totalNet.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                    <p className="text-[10px] text-theme-muted mt-0.5 font-mono">
                      Incl. GST ₹{salesRegisterTotals.totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </p>
                  </div>
                </div>

                {/* Search Bar & View Mode Toggle */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-theme-surface-2 p-3 rounded-xl border border-theme-divider">
                  {/* View Mode Toggle & Active Store Scope */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex items-center gap-1 bg-theme-surface-1 p-1 rounded-lg border border-theme-border text-xs font-semibold">
                      <button
                        type="button"
                        onClick={() => setSalesViewMode("detailed")}
                        className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors ${
                          salesViewMode === "detailed"
                            ? "bg-theme-primary text-white font-bold shadow-xs"
                            : "text-theme-muted hover:text-theme-body"
                        }`}
                      >
                        <TableProperties size={13} />
                        Detailed Items View
                      </button>
                      <button
                        type="button"
                        onClick={() => setSalesViewMode("bill_summary")}
                        className={`px-3 py-1.5 rounded-md flex items-center gap-1.5 transition-colors ${
                          salesViewMode === "bill_summary"
                            ? "bg-theme-primary text-white font-bold shadow-xs"
                            : "text-theme-muted hover:text-theme-body"
                        }`}
                      >
                        <Receipt size={13} />
                        Bill Summary View
                      </button>
                    </div>

                    {/* Active Store Badge: Single Store by default */}
                    <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-theme-surface-1 border border-theme-border text-xs">
                      <Store size={13} className="text-blue-500 shrink-0" />
                      <span className="font-semibold text-theme-body">{activeStoreName}</span>
                      {!isLocationsManagementEnabled ? (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-600 font-bold border border-emerald-500/20 font-mono">
                          Single Store
                        </span>
                      ) : (
                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-blue-500/10 text-blue-600 font-bold border border-blue-500/20 font-mono">
                          Multi-Store
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Instant Filter Search */}
                  <div className="relative w-full sm:w-80">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-theme-muted" />
                    <input
                      type="text"
                      value={reportSearchQuery}
                      onChange={(e) => setReportSearchQuery(e.target.value)}
                      placeholder="Filter Invoice #, Article, Barcode, Size..."
                      className="w-full bg-theme-surface-1 border border-theme-border rounded-lg pl-9 pr-3 py-1.5 text-xs text-theme-body placeholder-theme-muted focus:outline-none focus:border-theme-primary font-medium"
                    />
                    {reportSearchQuery && (
                      <button
                        type="button"
                        onClick={() => setReportSearchQuery("")}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-theme-muted hover:text-theme-body text-xs"
                      >
                        ×
                      </button>
                    )}
                  </div>
                </div>

                {/* Table View */}
                {salesViewMode === "detailed" ? (
                  <div className="overflow-x-auto border border-theme-divider rounded-xl">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-theme-surface-2 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-mono tracking-wider font-bold">
                        <tr>
                          <th className="p-3">Invoice #</th>
                          <th className="p-3">Date</th>
                          <th className="p-3">Customer</th>
                          <th className="p-3">Article / SKU</th>
                          <th className="p-3">Item Description</th>
                          <th className="p-3">Barcode</th>
                          <th className="p-3">Size</th>
                          <th className="p-3 text-right">Qty</th>
                          <th className="p-3 text-right">Rate (₹)</th>
                          <th className="p-3 text-right">Disc (₹)</th>
                          <th className="p-3 text-right">GST Rate</th>
                          <th className="p-3 text-right">Net Total (₹)</th>
                          <th className="p-3 text-center">Tender</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-theme-divider/40">
                        {filteredSalesLines.length === 0 ? (
                          <tr>
                            <td colSpan={13} className="p-8 text-center text-theme-muted">
                              <div className="flex flex-col items-center justify-center space-y-1">
                                <span className="text-xs font-semibold text-theme-body">No sales line items found</span>
                                <span className="text-[11px] text-theme-muted">
                                  Try adjusting the reporting period or clearing the search filter.
                                </span>
                              </div>
                            </td>
                          </tr>
                        ) : (
                          filteredSalesLines.map((l: any) => (
                            <tr key={l.key} className="hover:bg-theme-surface-hover transition-colors">
                              <td className="p-3 font-mono font-bold text-blue-500 whitespace-nowrap">{l.invoiceNo}</td>
                              <td className="p-3 font-mono text-theme-muted whitespace-nowrap">{l.invoiceDate}</td>
                              <td className="p-3 font-medium text-theme-body whitespace-nowrap">{l.customerName}</td>
                              <td className="p-3 font-mono font-bold text-blue-500 whitespace-nowrap">{l.articleNo}</td>
                              <td className="p-3 text-theme-body font-medium min-w-[160px]">{l.itemName}</td>
                              <td className="p-3 font-mono text-theme-muted whitespace-nowrap">{l.barcode}</td>
                              <td className="p-3 whitespace-nowrap">
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-theme-surface-2 border border-theme-border font-mono">
                                  {l.size}
                                </span>
                              </td>
                              <td className="p-3 text-right font-mono font-bold text-blue-400">
                                {l.quantity.toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                              </td>
                              <td className="p-3 text-right font-mono">
                                {l.rate.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                              <td className="p-3 text-right font-mono text-amber-500">
                                {l.discount > 0 ? l.discount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"}
                              </td>
                              <td className="p-3 text-right font-mono text-theme-muted">{l.gstRate}%</td>
                              <td className="p-3 text-right font-mono font-bold text-emerald-500">
                                ₹{l.netTotal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                              <td className="p-3 text-center whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded text-[9px] uppercase font-bold tracking-wider border font-mono ${
                                  l.paymentMode === "CASH"
                                    ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                                    : l.paymentMode === "UPI"
                                    ? "bg-purple-500/10 text-purple-600 border-purple-500/20"
                                    : "bg-blue-500/10 text-blue-600 border-blue-500/20"
                                }`}>
                                  {l.paymentMode}
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {filteredSalesLines.length > 0 && (
                        <tfoot className="bg-theme-surface-2 font-bold border-t border-theme-divider">
                          <tr>
                            <td colSpan={7} className="p-3 font-mono text-xs uppercase tracking-wider text-theme-body">
                              Total across {filteredSalesLines.length} line items ({salesRegisterTotals.totalBills} bills)
                            </td>
                            <td className="p-3 text-right font-mono text-blue-500 text-xs">
                              {salesRegisterTotals.totalQuantity.toLocaleString("en-IN", { minimumFractionDigits: 0 })} Pcs
                            </td>
                            <td className="p-3"></td>
                            <td className="p-3 text-right font-mono text-amber-500 text-xs">
                              ₹{salesRegisterTotals.totalDiscount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3"></td>
                            <td className="p-3 text-right font-mono text-emerald-500 text-xs">
                              ₹{salesRegisterTotals.totalNet.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3"></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-theme-divider rounded-xl">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-theme-surface-2 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-mono tracking-wider font-bold">
                        <tr>
                          <th className="p-3">Invoice #</th>
                          <th className="p-3">Date</th>
                          <th className="p-3">Customer Name</th>
                          <th className="p-3 text-center">Tender</th>
                          <th className="p-3 text-right">Items Count</th>
                          <th className="p-3 text-right">Total Qty (Pcs)</th>
                          <th className="p-3 text-right">Discount (₹)</th>
                          <th className="p-3 text-right">Tax (GST ₹)</th>
                          <th className="p-3 text-right">Net Bill Value (₹)</th>
                          <th className="p-3 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-theme-divider/40">
                        {billSummaryList.length === 0 ? (
                          <tr>
                            <td colSpan={10} className="p-8 text-center text-theme-muted">
                              No bills found for the selected period.
                            </td>
                          </tr>
                        ) : (
                          billSummaryList.map((b: any) => (
                            <tr key={b.invoiceNo} className="hover:bg-theme-surface-hover transition-colors">
                              <td className="p-3 font-mono font-bold text-blue-500 whitespace-nowrap">{b.invoiceNo}</td>
                              <td className="p-3 font-mono text-theme-muted whitespace-nowrap">{b.invoiceDate}</td>
                              <td className="p-3 font-medium text-theme-body">{b.customerName}</td>
                              <td className="p-3 text-center whitespace-nowrap">
                                <span className={`px-2 py-0.5 rounded text-[9px] uppercase font-bold tracking-wider border font-mono ${
                                  b.paymentMode === "CASH"
                                    ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/20"
                                    : b.paymentMode === "UPI"
                                    ? "bg-purple-500/10 text-purple-600 border-purple-500/20"
                                    : "bg-blue-500/10 text-blue-600 border-blue-500/20"
                                }`}>
                                  {b.paymentMode}
                                </span>
                              </td>
                              <td className="p-3 text-right font-mono text-theme-muted">{b.itemsCount} lines</td>
                              <td className="p-3 text-right font-mono font-bold text-blue-400">
                                {b.totalQuantity.toLocaleString("en-IN", { minimumFractionDigits: 0 })}
                              </td>
                              <td className="p-3 text-right font-mono text-amber-500">
                                {b.totalDiscount > 0 ? b.totalDiscount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"}
                              </td>
                              <td className="p-3 text-right font-mono text-purple-400">
                                ₹{b.totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                              <td className="p-3 text-right font-mono font-bold text-emerald-500">
                                ₹{b.netTotal.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              </td>
                              <td className="p-3 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSalesViewMode("detailed");
                                    setReportSearchQuery(b.invoiceNo);
                                  }}
                                  className="px-2.5 py-1 bg-theme-surface-2 hover:bg-theme-surface-hover text-theme-primary border border-theme-border rounded-md font-bold text-[10px] transition-colors cursor-pointer"
                                >
                                  View Lines
                                </button>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                      {billSummaryList.length > 0 && (
                        <tfoot className="bg-theme-surface-2 font-bold border-t border-theme-divider">
                          <tr>
                            <td colSpan={5} className="p-3 font-mono text-xs uppercase tracking-wider text-theme-body">
                              Total ({billSummaryList.length} Invoices)
                            </td>
                            <td className="p-3 text-right font-mono text-blue-500 text-xs">
                              {salesRegisterTotals.totalQuantity.toLocaleString("en-IN", { minimumFractionDigits: 0 })} Pcs
                            </td>
                            <td className="p-3 text-right font-mono text-amber-500 text-xs">
                              ₹{salesRegisterTotals.totalDiscount.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono text-purple-400 text-xs">
                              ₹{salesRegisterTotals.totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3 text-right font-mono text-emerald-500 text-xs">
                              ₹{salesRegisterTotals.totalNet.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="p-3"></td>
                          </tr>
                        </tfoot>
                      )}
                    </table>
                  </div>
                )}
              </div>
            )}
    </>
  );
};
