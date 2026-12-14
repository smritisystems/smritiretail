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
 * Classification: MOD-11 Sales Order Tracking Views
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React from "react";

export interface SalesOrderTrackingViewsProps {
  selectedReport: any;
  genericReportData: any;
}

export const SalesOrderTrackingViews: React.FC<SalesOrderTrackingViewsProps> = ({
  selectedReport,
  genericReportData,
}) => {
  return (
    <>
            {/* RPT-SO-002: Pending Orders */}
            {selectedReport.id === "RPT-SO-002" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Pending Orders</span>
                    <p className="text-sm font-black text-amber-400 mt-1">{genericReportData?.total_pending_orders ?? 0} Orders</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Pending Units to Bill</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{Number(genericReportData?.total_pending_qty ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0 })} Units</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Outstanding Value</span>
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
                        <th className="p-3">PO Date</th>
                        <th className="p-3">Delivery Date</th>
                        <th className="p-3 text-right">Ordered Qty</th>
                        <th className="p-3 text-right">Billed Qty</th>
                        <th className="p-3 text-right">Pending Qty</th>
                        <th className="p-3 text-right">Order Value (₹)</th>
                        <th className="p-3 text-right">Billed (₹)</th>
                        <th className="p-3 text-right">Pending Value (₹)</th>
                        <th className="p-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={12} className="p-6 text-center text-theme-muted">No pending sales orders. All orders are fully fulfilled.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.order_no}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.po_number || "—"}</td>
                            <td className="p-3 text-theme-body font-medium">{l.customer_name}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.po_date || "—"}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.delivery_date || "—"}</td>
                            <td className="p-3 text-right font-mono">{Number(l.total_qty).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono text-emerald-400">{Number(l.billed_qty).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">{Number(l.pending_qty).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono">₹{Number(l.grand_total).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono text-emerald-400">₹{Number(l.billed_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">₹{Number(l.pending_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-center">
                              <span className="px-2 py-0.5 rounded text-[9px] uppercase font-bold tracking-wider bg-amber-950/40 text-amber-300 border border-amber-500/30">
                                {l.fulfillment_status || "PENDING"}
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

            {/* RPT-SO-003: Billed vs Pending Orders */}
            {selectedReport.id === "RPT-SO-003" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Orders</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_orders ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Order Value</span>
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
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Billing Ratio</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{Number(genericReportData?.overall_billing_pct ?? 0).toFixed(1)}%</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Order #</th>
                        <th className="p-3">PO Number</th>
                        <th className="p-3">Customer</th>
                        <th className="p-3">Date</th>
                        <th className="p-3 text-right">Booked Value (₹)</th>
                        <th className="p-3 text-right">Billed Value (₹)</th>
                        <th className="p-3 text-right">Pending Value (₹)</th>
                        <th className="p-3 text-right">Billed %</th>
                        <th className="p-3 text-right">Pending %</th>
                        <th className="p-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={10} className="p-6 text-center text-theme-muted">No comparison records found.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.order_no}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.po_number || "—"}</td>
                            <td className="p-3 text-theme-body font-medium">{l.customer_name}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.date}</td>
                            <td className="p-3 text-right font-mono font-bold text-theme-body">₹{Number(l.grand_total).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">₹{Number(l.billed_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">₹{Number(l.pending_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-blue-400">{Number(l.billing_pct).toFixed(1)}%</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">{Number(l.pending_pct ?? (100 - Number(l.billing_pct))).toFixed(1)}%</td>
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

            {/* RPT-SO-004: Customer-wise Orders */}
            {selectedReport.id === "RPT-SO-004" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Customers</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_customers ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Orders</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{genericReportData?.total_orders ?? 0} Orders</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Order Value</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Billed Value</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_billed_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Customer Entity</th>
                        <th className="p-3">GSTIN</th>
                        <th className="p-3 text-right">Orders Count</th>
                        <th className="p-3 text-right">Total Qty</th>
                        <th className="p-3 text-right">Total Order Value (₹)</th>
                        <th className="p-3 text-right">Billed Value (₹)</th>
                        <th className="p-3 text-right">Pending Value (₹)</th>
                        <th className="p-3 text-right">Avg Order Ticket (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={8} className="p-6 text-center text-theme-muted">No customer order aggregates found.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 text-theme-body font-bold">{l.customer_name}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.customer_gstin || "—"}</td>
                            <td className="p-3 text-right font-mono font-bold text-blue-400">{l.order_count}</td>
                            <td className="p-3 text-right font-mono">{Number(l.total_qty).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono font-bold text-theme-body">₹{Number(l.total_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">₹{Number(l.billed_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">₹{Number(l.pending_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-purple-400">₹{Number(l.avg_order_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-SO-005: Product-wise Ordered Quantity */}
            {selectedReport.id === "RPT-SO-005" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Distinct Products / Styles</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_products ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Ordered Quantity</span>
                    <p className="text-sm font-black text-blue-400 mt-1">{Number(genericReportData?.total_ordered_qty ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0 })} Units</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Value</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">₹{Number(genericReportData?.total_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Article / Code</th>
                        <th className="p-3">Vendor Style</th>
                        <th className="p-3">Description</th>
                        <th className="p-3">Color</th>
                        <th className="p-3">Size</th>
                        <th className="p-3 text-center">UOM</th>
                        <th className="p-3 text-right">Ordered Qty</th>
                        <th className="p-3 text-right">Billed Qty</th>
                        <th className="p-3 text-right">Pending Qty</th>
                        <th className="p-3 text-right">Avg Rate (₹)</th>
                        <th className="p-3 text-right">Total Value (₹)</th>
                        <th className="p-3 text-right">Orders Count</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={12} className="p-6 text-center text-theme-muted">No product-wise ordered quantities found.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.article_no || l.product_id || "—"}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.vendor_style || "—"}</td>
                            <td className="p-3 text-theme-body font-medium">{l.name}</td>
                            <td className="p-3 text-theme-muted">{l.color || "—"}</td>
                            <td className="p-3 text-theme-muted">{l.size || "—"}</td>
                            <td className="p-3 text-center font-mono text-[10px] text-theme-muted">{l.uom || "EA"}</td>
                            <td className="p-3 text-right font-mono font-bold text-blue-300">{Number(l.ordered_qty).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">{Number(l.billed_qty || 0).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">{Number(l.pending_qty || 0).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono">₹{Number(l.avg_cost).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">₹{Number(l.total_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-purple-400">{l.order_count}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* RPT-SO-006: Order Fulfillment Status */}
            {selectedReport.id === "RPT-SO-006" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Orders Tracked</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_orders ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Value</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  {(genericReportData?.groups || []).map((g: any, idx: number) => (
                    <div key={idx} className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                      <span className="text-[10px] uppercase font-bold text-theme-muted">{g.status}</span>
                      <p className="text-sm font-black text-blue-400 mt-1">{g.order_count} Orders (₹{Number(g.total_value).toLocaleString("en-IN", { minimumFractionDigits: 0 })})</p>
                    </div>
                  ))}
                </div>

                <div className="overflow-x-auto border border-theme-divider rounded-xl">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-theme-surface-2/80 text-theme-muted border-b border-theme-divider uppercase text-[10px] font-bold">
                      <tr>
                        <th className="p-3">Order #</th>
                        <th className="p-3">PO Number</th>
                        <th className="p-3">Customer Entity</th>
                        <th className="p-3">Date</th>
                        <th className="p-3 text-right">Quantity</th>
                        <th className="p-3 text-right">Order Total (₹)</th>
                        <th className="p-3 text-right">Billed Value (₹)</th>
                        <th className="p-3 text-right">Pending Value (₹)</th>
                        <th className="p-3 text-center">Fulfillment Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={9} className="p-6 text-center text-theme-muted">No fulfillment records found.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.order_no}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.po_number || "—"}</td>
                            <td className="p-3 text-theme-body font-medium">{l.customer_name}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.date}</td>
                            <td className="p-3 text-right font-mono font-bold">{Number(l.total_qty).toLocaleString("en-IN")}</td>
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

            {/* RPT-SO-007: Invoice Allocation Report */}
            {selectedReport.id === "RPT-SO-007" && (
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total Allocations</span>
                    <p className="text-sm font-black text-theme-body mt-1">{genericReportData?.total_allocations ?? 0}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Total PO Value</span>
                    <p className="text-sm font-black text-theme-body mt-1">₹{Number(genericReportData?.total_po_value ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</p>
                  </div>
                  <div className="p-3 bg-theme-surface-2 border border-theme-divider rounded-xl">
                    <span className="text-[10px] uppercase font-bold text-theme-muted">Billed Quantity</span>
                    <p className="text-sm font-black text-emerald-400 mt-1">{Number(genericReportData?.total_billed_qty ?? 0).toLocaleString("en-IN", { minimumFractionDigits: 0 })} Units</p>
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
                        <th className="p-3">Tax Invoice #</th>
                        <th className="p-3">Invoice Date</th>
                        <th className="p-3 text-right">PO Qty</th>
                        <th className="p-3 text-right">PO Value (₹)</th>
                        <th className="p-3 text-right">Billed Qty</th>
                        <th className="p-3 text-right">Billed Value (₹)</th>
                        <th className="p-3 text-right">Pending Qty</th>
                        <th className="p-3 text-right">Pending Value (₹)</th>
                        <th className="p-3 text-center">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-theme-divider/40">
                      {(!genericReportData?.lines || genericReportData.lines.length === 0) ? (
                        <tr><td colSpan={11} className="p-6 text-center text-theme-muted">No invoice allocations recorded.</td></tr>
                      ) : (
                        genericReportData.lines.map((l: any, idx: number) => (
                          <tr key={idx} className="hover:bg-theme-surface-hover transition-colors">
                            <td className="p-3 font-mono font-bold text-blue-400">{l.order_no}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.po_number || "—"}</td>
                            <td className="p-3 font-mono font-bold text-emerald-400">{l.invoice_no}</td>
                            <td className="p-3 font-mono text-theme-muted">{l.invoice_date}</td>
                            <td className="p-3 text-right font-mono">{Number(l.po_quantity).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono">₹{Number(l.po_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">{Number(l.billed_quantity).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono font-bold text-emerald-400">₹{Number(l.billed_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">{Number(l.pending_quantity).toLocaleString("en-IN")}</td>
                            <td className="p-3 text-right font-mono font-bold text-amber-400">₹{Number(l.pending_value).toLocaleString("en-IN", { minimumFractionDigits: 2 })}</td>
                            <td className="p-3 text-center">
                              <span className="px-2 py-0.5 rounded text-[9px] uppercase font-bold tracking-wider bg-blue-950/40 text-blue-300 border border-blue-500/30">
                                {l.status || "ALLOCATED"}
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
    </>
  );
};
