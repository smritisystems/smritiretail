/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { Trash2 } from "lucide-react";
import type { BillingLineItem } from "./types.ts";
import { Badge } from "../ui/index.ts";

export interface BillingMobileCartCardsProps {
  items: BillingLineItem[];
  selectedRowIndex: number | null;
  editingLineId: string | null;
  isReadOnlyView: boolean;
  defaultScanMode?: string;
  visibleInvoiceColumns: string[];
  salesStaffOptions: Array<{ value: string; label: string }>;
  onSelectRow: (idx: number) => void;
  onDoubleClickRow: (item: BillingLineItem, idx: number) => void;
  onRemoveItem: (lineId: string) => void;
  onChangeSalesperson: (lineId: string, salesperson: string) => void;
}

/**
 * Responsive mobile/tablet stacked billing cart cards rendered below `md` (`768px`),
 * keeping counter floor operators ergonomic without horizontal table scrolling.
 */
export const BillingMobileCartCards: React.FC<BillingMobileCartCardsProps> = ({
  items,
  selectedRowIndex,
  editingLineId,
  isReadOnlyView,
  defaultScanMode,
  visibleInvoiceColumns,
  salesStaffOptions,
  onSelectRow,
  onDoubleClickRow,
  onRemoveItem,
  onChangeSalesperson,
}) => {
  return (
    <div
      className="block md:hidden min-h-0 flex-1 overflow-y-auto p-2 space-y-2"
      aria-label="Mobile invoice item cards"
    >
      {items.length === 0 ? (
        <div className="flex min-h-24 items-center justify-center rounded-lg border border-dashed border-theme-border px-4 py-6 text-center text-sm text-theme-text-secondary">
          {defaultScanMode === "AUTO_ADD"
            ? "Scan an exact barcode or product code to add it automatically."
            : "Search by item name, barcode, or product code, then choose a match to add it."}
        </div>
      ) : (
        items.map((item, idx) => (
          <article
            key={item.id}
            onClick={() => onSelectRow(idx)}
            onDoubleClick={() => onDoubleClickRow(item, idx)}
            aria-selected={selectedRowIndex === idx}
            className={`rounded-lg border p-3 transition-colors ${
              editingLineId === item.id
                ? "border-blue-400 bg-blue-50 dark:border-blue-700 dark:bg-blue-950/50"
                : selectedRowIndex === idx
                  ? "border-blue-300 bg-blue-50/60 dark:border-blue-800 dark:bg-blue-950/30"
                  : "border-theme-border bg-theme-surface-1"
            }`}
            title="Double-click to edit this line"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="mb-1 text-[11px] font-medium text-theme-muted">
                  Line {item.sNo} <span aria-hidden="true">·</span>{" "}
                  <span className="font-mono break-all">{item.stockNo}</span>
                </div>
                <div className="break-words text-sm font-semibold leading-5 text-theme-text-primary">
                  {item.itemDescription}
                  {item.priceLevel && (
                    <Badge
                      tone="neutral"
                      title={`Price Level: ${item.priceLevel} • Source: ${item.priceLevelSource ?? "COMPANY_POLICY"}`}
                      className="ml-1.5 align-middle"
                    >
                      {item.priceLevel === "SELLING_PRICE"
                        ? "SP"
                        : item.priceLevel === "WHOLESALE_PRICE"
                          ? "WS"
                          : item.priceLevel === "PRICE_BOOK"
                            ? "PB"
                            : "MRP"}
                    </Badge>
                  )}
                </div>
              </div>
              {!isReadOnlyView && (
                <button
                  type="button"
                  onClick={(event) => {
                    event.stopPropagation();
                    onRemoveItem(item.id);
                  }}
                  aria-label={`Remove ${item.itemDescription}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-theme-muted hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40"
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>

            {(["barcode", "article", "color", "size"] as const).some((key) =>
              visibleInvoiceColumns.includes(key)
            ) && (
              <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
                {visibleInvoiceColumns.includes("barcode") && (
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-theme-muted">Barcode</dt>
                    <dd className="break-all font-mono text-xs font-medium text-theme-text-primary">
                      {item.barcode || "—"}
                    </dd>
                  </div>
                )}
                {visibleInvoiceColumns.includes("article") && (
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-theme-muted">Article</dt>
                    <dd className="break-words text-xs font-medium text-theme-text-primary">
                      {item.article || "—"}
                    </dd>
                  </div>
                )}
                {visibleInvoiceColumns.includes("color") && (
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-theme-muted">Color</dt>
                    <dd className="break-words text-xs font-medium text-theme-text-primary">
                      {item.color || "—"}
                    </dd>
                  </div>
                )}
                {visibleInvoiceColumns.includes("size") && (
                  <div className="min-w-0">
                    <dt className="text-[11px] font-medium text-theme-muted">Size</dt>
                    <dd className="break-words text-xs font-medium text-theme-text-primary">
                      {item.size || "—"}
                    </dd>
                  </div>
                )}
              </dl>
            )}

            <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 border-t border-theme-divider pt-2 sm:grid-cols-4">
              <div>
                <dt className="text-[11px] text-theme-muted">Rate</dt>
                <dd className="font-mono text-xs font-medium text-theme-text-primary">
                  ₹{Number(item.rate).toFixed(2)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-theme-muted">Qty</dt>
                <dd className="font-mono text-xs font-semibold text-theme-text-primary">
                  {item.qty}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-theme-muted">Gross</dt>
                <dd className="font-mono text-xs text-theme-text-primary">
                  ₹{Number(item.value).toFixed(2)}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-theme-muted">Discount</dt>
                <dd className="font-mono text-xs text-rose-700 dark:text-rose-300">
                  {item.discPercent
                    ? `${item.discPercent}% · ₹${Number(item.discAmt).toFixed(2)}`
                    : "—"}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] text-theme-muted">GST</dt>
                <dd className="font-mono text-xs text-theme-text-secondary">
                  {Number(item.gstPercentage ?? 0)}%
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-[11px] font-medium text-theme-muted">Line Total</dt>
                <dd className="font-mono text-sm font-bold text-blue-700 dark:text-blue-300">
                  ₹{Number(item.total).toFixed(2)}
                </dd>
              </div>
              <div className="col-span-2 sm:col-span-4">
                <label
                  className="block text-[11px] font-medium text-theme-muted"
                  htmlFor={`mobile-salesperson-${item.id}`}
                >
                  Salesperson
                </label>
                <select
                  id={`mobile-salesperson-${item.id}`}
                  aria-label={`Salesperson for ${item.stockNo}`}
                  value={item.salesStaff || ""}
                  disabled={isReadOnlyView}
                  onClick={(event) => event.stopPropagation()}
                  onChange={(event) => onChangeSalesperson(item.id, event.target.value)}
                  className="mt-1 min-h-9 w-full rounded-md border border-theme-border bg-theme-surface-1 px-2 text-sm text-theme-text-primary disabled:opacity-70"
                >
                  <option value="">Unassigned</option>
                  {salesStaffOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
            </dl>
          </article>
        ))
      )}
    </div>
  );
};
