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
import { AlertTriangle, Check, HelpCircle, MapPin, Plus, Trash2 } from "lucide-react";
import type { GrnLineRow } from "./GrnReceiptTab.tsx";
import { Badge, Button, Card } from "../ui/index.ts";

export interface GrnMobileReceivingCardsProps {
  rows: GrnLineRow[];
  allLines: GrnLineRow[];
  lineMetrics: Array<{ accepted: number }>;
  lineAllocations: Array<{ landedCost: number }>;
  lastScannedRowId: string | null;
  onAddProduct: () => void;
  onUpdateLine: (rowId: string, field: keyof GrnLineRow, value: any) => void;
  onOverReceivingCheck?: (row: GrnLineRow, newQty: number) => void;
  onOpenWhyThisCost: (originalIdx: number) => void;
  onOpenRma: (row: GrnLineRow) => void;
  onRemoveLine: (rowId: string) => void;
}

/**
 * Responsive mobile/tablet GRN receiving cards rendered below `md` (`768px`)
 * for warehouse floor handhelds and barcode-receiving tablets.
 */
export const GrnMobileReceivingCards: React.FC<GrnMobileReceivingCardsProps> = ({
  rows,
  allLines,
  lineMetrics,
  lineAllocations,
  lastScannedRowId,
  onAddProduct,
  onUpdateLine,
  onOverReceivingCheck,
  onOpenWhyThisCost,
  onOpenRma,
  onRemoveLine,
}) => {
  return (
    <div
      className="block md:hidden space-y-2.5 p-2.5"
      aria-label="Mobile GRN receiving cards"
    >
      {allLines.length === 0 ? (
        <div className="rounded-lg border border-dashed border-theme-border p-5 text-center space-y-2 text-xs text-theme-muted">
          <p className="font-semibold text-theme-text-primary">No inward items added yet.</p>
          <p>Search by SKU, scan barcode below, import CSV, or select an open PO in Step 1.</p>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={onAddProduct}
            icon={<Plus className="w-3.5 h-3.5" />}
          >
            Add Product from Catalog
          </Button>
        </div>
      ) : (
        rows.map((row, idx) => {
          const originalIdx = allLines.findIndex((l) => l.rowId === row.rowId);
          const safeIdx = originalIdx >= 0 ? originalIdx : 0;
          const { accepted } = lineMetrics[safeIdx] || {
            accepted: row.quantity_received - row.quantity_damaged,
          };
          const { landedCost } = lineAllocations[safeIdx] || { landedCost: row.invoice_rate };
          const isPpv = Math.abs(row.invoice_rate - row.cost_price) > 0.001;
          const marginPct = row.mrp && row.mrp > 0 ? ((row.mrp - landedCost) / row.mrp) * 100 : 0;
          const isHighlighted = row.rowId === lastScannedRowId;

          return (
            <Card
              key={row.rowId}
              padding="sm"
              className={
                isHighlighted
                  ? "border-emerald-400 bg-emerald-50/70 dark:border-emerald-700 dark:bg-emerald-950/40"
                  : ""
              }
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono text-theme-muted">
                    <span>#{idx + 1}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-bold text-theme-text-primary break-all">{row.code}</span>
                    {isPpv ? (
                      <Badge tone="warning">
                        <AlertTriangle className="w-3 h-3" />
                        PPV
                      </Badge>
                    ) : (
                      <Badge tone="success">
                        <Check className="w-3 h-3" />
                        OK
                      </Badge>
                    )}
                  </div>
                  <div className="mt-0.5 text-sm font-semibold text-theme-text-primary break-words">
                    {row.name}
                  </div>
                  <div className="mt-0.5 text-[11px] text-theme-muted flex flex-wrap items-center gap-2">
                    <span>Size: {row.size}</span>
                    <span>Color: {row.color}</span>
                    {row.warehouse_location_id && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        <MapPin className="w-3 h-3" />
                        Bin Allocated
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onRemoveLine(row.rowId)}
                  aria-label={`Delete ${row.name || row.code}`}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-theme-muted hover:bg-rose-100 hover:text-rose-600 dark:hover:bg-rose-950"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-theme-divider pt-2.5 text-xs">
                <label className="space-y-1">
                  <span className="block text-[10px] font-semibold uppercase text-theme-muted">
                    Recv Qty (PO: {row.quantity_ordered})
                  </span>
                  <input
                    type="number"
                    data-field-key="quantity_received"
                    aria-label={`Mobile received quantity for ${row.name || row.code}`}
                    min="0"
                    max={row.purchase_order_line_id ? row.remaining_quantity : undefined}
                    value={row.quantity_received}
                    onChange={(e) => {
                      const newQty = parseFloat(e.target.value) || 0;
                      onOverReceivingCheck?.(row, newQty);
                      onUpdateLine(row.rowId, "quantity_received", newQty);
                    }}
                    className="h-9 w-full rounded-md border border-theme-border bg-theme-surface-2 px-2 text-right font-mono font-semibold text-theme-text-primary"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] font-semibold uppercase text-rose-600 dark:text-rose-400">
                    Damaged Qty
                  </span>
                  <input
                    type="number"
                    data-field-key="quantity_damaged"
                    aria-label={`Mobile damaged quantity for ${row.name || row.code}`}
                    min="0"
                    value={row.quantity_damaged}
                    onChange={(e) =>
                      onUpdateLine(row.rowId, "quantity_damaged", parseFloat(e.target.value) || 0)
                    }
                    className="h-9 w-full rounded-md border border-theme-border bg-theme-surface-2 px-2 text-right font-mono text-rose-600 dark:text-rose-400"
                  />
                </label>

                <label className="space-y-1">
                  <span className="block text-[10px] font-semibold uppercase text-theme-muted">
                    Inv. Rate (PO ₹{row.cost_price.toFixed(2)})
                  </span>
                  <input
                    type="number"
                    data-field-key="invoice_rate"
                    aria-label={`Mobile invoice rate for ${row.name || row.code}`}
                    min="0"
                    step="0.01"
                    value={row.invoice_rate}
                    onChange={(e) =>
                      onUpdateLine(row.rowId, "invoice_rate", parseFloat(e.target.value) || 0)
                    }
                    className={`h-9 w-full rounded-md border bg-theme-surface-2 px-2 text-right font-mono ${
                      isPpv
                        ? "border-amber-400 font-bold text-amber-700 dark:text-amber-300"
                        : "border-theme-border text-theme-text-primary"
                    }`}
                  />
                </label>

                <div className="flex flex-col justify-between rounded-md bg-theme-surface-2 px-2.5 py-1.5">
                  <span className="text-[10px] font-semibold uppercase text-theme-muted">
                    Accepted / Margin
                  </span>
                  <div className="flex items-baseline justify-between font-mono font-bold">
                    <span className="text-sm text-theme-text-primary">{accepted}</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {marginPct.toFixed(1)}%
                    </span>
                  </div>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-theme-divider pt-2 text-xs">
                <button
                  type="button"
                  onClick={() => onOpenWhyThisCost(safeIdx)}
                  className="inline-flex items-center gap-1 font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                >
                  <span>Landed: ₹{landedCost.toFixed(2)}</span>
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>

                {row.quantity_damaged > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => onOpenRma(row)}
                  >
                    Create RMA
                  </Button>
                )}
              </div>
            </Card>
          );
        })
      )}
    </div>
  );
};
