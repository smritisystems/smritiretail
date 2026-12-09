/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.37
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { BarChart3, Sliders, Calculator, Paperclip } from "lucide-react";

export interface PoSizewiseSummaryPanelsProps {
  sizes: string[];
  perSizeTotals: Record<string, number>;
  sizePercents: Record<string, string>;
  totalItems: number;
  grandTotalQty: number;
  grossValue: number;
  totalTax: number;
  netOrderValue: number;
  activeLineCount: number;
  showSizeBreakdown: boolean;
  onToggleSizeBreakdown: () => void;
  ratioDisplay: string;
  onApplyBatchRecommendation: (strategy: "bell" | "core" | "uniform") => void;
  onOpenAttachmentsInfo: () => void;
}

export const PoSizewiseSummaryPanels: React.FC<PoSizewiseSummaryPanelsProps> = ({
  sizes,
  perSizeTotals,
  sizePercents,
  totalItems,
  grandTotalQty,
  grossValue,
  totalTax,
  netOrderValue,
  activeLineCount,
  showSizeBreakdown,
  onToggleSizeBreakdown,
  ratioDisplay,
  onApplyBatchRecommendation,
  onOpenAttachmentsInfo,
}) => {
  return (
    <div className="bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 shrink-0">
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-3 px-4 py-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
          <span>Total Items <strong>{totalItems}</strong></span>
          <span>Total Qty <strong>{grandTotalQty}</strong></span>
          <span>Gross <strong>₹{grossValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
          <span>Tax <strong>₹{totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
          <span className="text-indigo-700 dark:text-indigo-300">Net PO Value <strong>₹{netOrderValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong></span>
        </div>
        <button
          type="button"
          aria-expanded={showSizeBreakdown}
          onClick={onToggleSizeBreakdown}
          className="rounded border border-slate-300 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        >
          Size Breakdown &amp; Summary {showSizeBreakdown ? "▾" : "▴"}
        </button>
      </div>
      {showSizeBreakdown && (
        <div className="bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 px-5 py-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            {/* Panel 1: Size-wise Summary */}
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs p-4">
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-100 dark:border-slate-700">
                <BarChart3 size={16} className="text-indigo-600 dark:text-indigo-400" />
                <h3 className="font-bold text-slate-800 dark:text-slate-100 text-xs uppercase tracking-wider">
                  Size-wise Summary (All Items)
                </h3>
              </div>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 dark:text-slate-400 font-semibold">
                    <td className="py-1">Size</td>
                    {sizes.map(sz => (
                      <td key={sz} className="py-1 text-center font-mono font-bold text-indigo-700 dark:text-indigo-300">{sz}</td>
                    ))}
                    <td className="py-1 text-center font-bold text-slate-700 dark:text-slate-200">Total</td>
                  </tr>
                </thead>
                <tbody>
                  <tr className="border-t border-slate-100 dark:border-slate-700">
                    <td className="py-1.5 text-slate-500 dark:text-slate-400 font-medium">Total Qty</td>
                    {sizes.map(sz => (
                      <td key={sz} className="py-1.5 text-center font-mono font-bold text-slate-800 dark:text-slate-100">
                        {perSizeTotals[sz] || 0}
                      </td>
                    ))}
                    <td className="py-1.5 text-center font-mono font-extrabold text-indigo-700 dark:text-indigo-300 text-sm">
                      {grandTotalQty}
                    </td>
                  </tr>
                  <tr className="border-t border-slate-100 dark:border-slate-700">
                    <td className="py-1.5 text-slate-500 dark:text-slate-400 font-medium align-top">% of Total</td>
                    {sizes.map(sz => {
                      const pctNum = parseFloat(sizePercents[sz]) || 0;
                      return (
                        <td key={sz} className="py-1.5 text-center font-mono text-slate-600 dark:text-slate-300 text-[11px] align-top">
                          <div>{sizePercents[sz]}</div>
                          <div className="w-full bg-slate-100 dark:bg-slate-700 rounded-full h-1.5 mt-1 overflow-hidden" title={`${sz}: ${sizePercents[sz]}`}>
                            <div
                              className="bg-indigo-500 h-full rounded-full transition-all duration-300"
                              style={{ width: `${Math.min(100, pctNum)}%` }}
                            />
                          </div>
                        </td>
                      );
                    })}
                    <td className="py-1.5 text-center font-mono font-bold text-slate-700 dark:text-slate-200 align-top">
                      <div>100%</div>
                      <div className="w-full bg-slate-100 dark:bg-slate-700 rounded-full h-1.5 mt-1 overflow-hidden">
                        <div className="bg-slate-400 dark:bg-slate-500 h-full rounded-full w-full" />
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Visual Ratio Presets & Assortment Curves */}
              <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-700">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[10px] uppercase font-bold text-slate-500 tracking-wider flex items-center gap-1">
                    <Sliders size={12} className="text-indigo-500" />
                    Assortment Ratio Presets
                  </span>
                  <span className="font-mono text-[10px] text-indigo-700 dark:text-indigo-300 font-bold bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-800 px-1.5 py-0.5 rounded">
                    Live Ratio: {grandTotalQty > 0 ? ratioDisplay : "—"}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    id="sw-footer-ratio-bell-btn"
                    onClick={() => onApplyBatchRecommendation("bell")}
                    className="px-2 py-1 bg-slate-50 dark:bg-slate-700/60 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-600 hover:border-indigo-200 dark:hover:border-indigo-700 rounded-md text-[10px] font-semibold transition flex items-center gap-1 cursor-pointer"
                    title="Apply Gaussian Bell curve (peaking in central core sizes) to all active lines"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-500" />
                    <span>Bell Curve (Standard)</span>
                  </button>
                  <button
                    type="button"
                    id="sw-footer-ratio-core-btn"
                    onClick={() => onApplyBatchRecommendation("core")}
                    className="px-2 py-1 bg-slate-50 dark:bg-slate-700/60 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-600 hover:border-indigo-200 dark:hover:border-indigo-700 rounded-md text-[10px] font-semibold transition flex items-center gap-1 cursor-pointer"
                    title="Apply Core Sizes curve (heavier emphasis on 40-60% size range) to all active lines"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    <span>Core Sizes Focus</span>
                  </button>
                  <button
                    type="button"
                    id="sw-footer-ratio-uniform-btn"
                    onClick={() => onApplyBatchRecommendation("uniform")}
                    className="px-2 py-1 bg-slate-50 dark:bg-slate-700/60 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-slate-700 dark:text-slate-200 hover:text-indigo-700 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-600 hover:border-indigo-200 dark:hover:border-indigo-700 rounded-md text-[10px] font-semibold transition flex items-center gap-1 cursor-pointer"
                    title="Apply Uniform Flat curve (equal distribution across all sizes) to all active lines"
                  >
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                    <span>Even Run (Flat)</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Panel 2: Item Summary */}
            <div className="bg-white dark:bg-slate-800 rounded-xl border border-slate-200 dark:border-slate-700 shadow-2xs p-4">
              <div className="flex items-center gap-2 mb-3 pb-2 border-b border-slate-100 dark:border-slate-700">
                <Calculator size={16} className="text-indigo-600 dark:text-indigo-400" />
                <h3 className="font-bold text-slate-800 dark:text-slate-100 text-xs uppercase tracking-wider">Item Summary</h3>
              </div>
              <div className="space-y-2">
                {[
                  { label: "Total Items", value: totalItems.toString() },
                  { label: "Total Order Qty", value: grandTotalQty.toString() },
                  {
                    label: "Gross Value (₹)",
                    value: grossValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                  },
                  {
                    label: "Total Tax (₹)",
                    value: totalTax.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
                  },
                ].map(({ label, value }) => (
                  <div key={label} className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">{label}</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-100">{value}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-700 bg-yellow-50/80 dark:bg-amber-950/40 border border-transparent dark:border-amber-800/60 px-2 py-1.5 rounded-lg">
                  <span className="font-bold text-slate-800 dark:text-slate-100">Net PO Value (₹)</span>
                  <span className="font-extrabold text-indigo-700 dark:text-indigo-300 text-base font-mono">
                    ₹{netOrderValue.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Attach Documents footer row */}
          <div className="mt-3 flex items-center justify-between">
            <button
              type="button"
              className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400 font-medium transition"
              onClick={onOpenAttachmentsInfo}
            >
              <Paperclip size={14} />
              Attach Documents (0)
            </button>
            <span className="text-[10px] text-slate-400 font-mono">
              {activeLineCount} item{activeLineCount !== 1 ? "s" : ""} · {grandTotalQty} units ·
              Item entry: By size
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
