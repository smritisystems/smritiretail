/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-13
 * Modified     : 2026-12-13
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal / Size-wise Purchase Order Barcode Popout
 */

import React, { useEffect, useState } from "react";
import { Check, Copy, QrCode, X } from "lucide-react";
import type { SizeBarcodeEntry } from "./articleFiltering.ts";

interface SizewiseGs1BarcodesModalProps {
  isOpen: boolean;
  article: string;
  shade: string;
  entries: SizeBarcodeEntry[];
  sizeQuantities: Record<string, number>;
  onClose: () => void;
}

export const SizewiseGs1BarcodesModal: React.FC<SizewiseGs1BarcodesModalProps> = ({
  isOpen,
  article,
  shade,
  entries,
  sizeQuantities,
  onClose,
}) => {
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const uniqueColors = new Set(entries.map((e) => e.color).filter(Boolean));
  const showColorCol = uniqueColors.size > 1 || (!shade && uniqueColors.size > 0);
  const hasAnyOther = entries.some((e) => e.otherBarcodes.length > 0);
  const gs1Count = entries.filter((e) => Boolean(e.gs1Barcode)).length;

  const handleCopy = (val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedCode(val);
    window.setTimeout(() => {
      setCopiedCode((prev) => (prev === val ? null : prev));
    }, 1500);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[1px] p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Size-wise Barcodes for ${article}${shade ? ` ${shade}` : ""}`}
        className="w-full max-w-2xl rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
              <QrCode className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                Size-wise Barcodes — {article}{shade ? ` / ${shade}` : " (All Colors)"}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {gs1Count} of {entries.length} variant{entries.length === 1 ? "" : "s"} have verified GS1 barcodes
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close barcode popout"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 dark:hover:text-slate-200 dark:hover:bg-slate-700 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="max-h-[62vh] overflow-y-auto p-4">
          {entries.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              No configured size variants found in Item Master for {article}{shade ? ` (${shade})` : ""}.
            </div>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-700 text-left text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {showColorCol && <th className="py-2 px-2.5">Color</th>}
                  <th className="py-2 px-2.5">Size</th>
                  <th className="py-2 px-2.5">SKU</th>
                  <th className="py-2 px-2.5 text-center">PO Qty</th>
                  <th className="py-2 px-2.5">Verified GS1 Barcode</th>
                  {hasAnyOther && <th className="py-2 px-2.5">Other Reference</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {entries.map((entry, idx) => {
                  const qty = entry.size ? Number(sizeQuantities[entry.size] || 0) : 0;
                  return (
                    <tr
                      key={`${entry.color}-${entry.size}-${entry.sku}-${idx}`}
                      className={qty > 0 ? "bg-indigo-50/50 dark:bg-indigo-950/20" : "hover:bg-slate-50 dark:hover:bg-slate-800/40"}
                    >
                      {showColorCol && (
                        <td className="py-2 px-2.5 font-semibold text-slate-700 dark:text-slate-200">
                          {entry.color || "—"}
                        </td>
                      )}
                      <td className="py-2 px-2.5 font-mono font-bold text-slate-800 dark:text-slate-100">
                        {entry.size || "—"}
                      </td>
                      <td className="py-2 px-2.5 font-mono text-slate-600 dark:text-slate-300">
                        {entry.sku || "—"}
                      </td>
                      <td className="py-2 px-2.5 text-center font-mono">
                        {qty > 0 ? (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200 font-bold">
                            {qty}
                          </span>
                        ) : (
                          <span className="text-slate-400">0</span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 font-mono">
                        {entry.gs1Barcode ? (
                          <div className="inline-flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 font-semibold">
                              {entry.gs1Barcode}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(entry.gs1Barcode!)}
                              title={`Copy ${entry.gs1Barcode}`}
                              aria-label={`Copy GS1 barcode ${entry.gs1Barcode}`}
                              className="p-1 rounded text-slate-400 hover:text-indigo-600 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              {copiedCode === entry.gs1Barcode ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        ) : (
                          <span className="text-slate-400">— Missing</span>
                        )}
                      </td>
                      {hasAnyOther && (
                        <td className="py-2 px-2.5">
                          {entry.otherBarcodes.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {entry.otherBarcodes.map((ob) => (
                                <span
                                  key={`${ob.classificationCode}-${ob.barcode}`}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[10px] text-slate-600 dark:text-slate-300"
                                >
                                  <span className="font-bold text-slate-500 dark:text-slate-400">{ob.classificationCode}:</span>
                                  {ob.barcode}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
          <span>Each size line sends its own verified GS1 barcode on PO save & print (non-GS1 codes are reference only).</span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
