/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.38
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Capability    : @SmritiCapability(entity="product", capability="product.sku_barcode_modal", role="CANONICAL")
 */

import React, { useEffect, useMemo, useState } from "react";
import { Plus, Trash2, X, ShieldCheck, Tag, AlertCircle, Lock } from "lucide-react";
import { Product } from "../../../types.ts";
import { apiFetchV1 } from "../../../lib/apiFetchV1.ts";

export interface BarcodeClassificationOption {
  code: string;
  name: string;
  data?: {
    is_gs1_verified?: boolean;
    allow_multiple_per_variant?: boolean;
  };
}

export const DEFAULT_BARCODE_CLASSIFICATIONS: BarcodeClassificationOption[] = [
  { code: "GS1", name: "GS1 (Verified)", data: { is_gs1_verified: true, allow_multiple_per_variant: false } },
  { code: "UNREGISTERED", name: "Unregistered", data: { is_gs1_verified: false, allow_multiple_per_variant: true } },
  { code: "EAN", name: "EAN", data: { is_gs1_verified: false, allow_multiple_per_variant: true } },
];

export function formatClassificationLabel(code?: string | null): string {
  const norm = String(code || "").trim().toUpperCase();
  if (norm === "GS1") return "GS1";
  if (norm === "EAN") return "EAN";
  if (norm === "UNREGISTERED") return "Unregistered";
  return norm || "Unregistered";
}

export function classificationBadgeClass(code?: string | null): string {
  const norm = String(code || "").trim().toUpperCase();
  if (norm === "GS1") {
    return "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800";
  }
  if (norm === "EAN") {
    return "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800";
  }
  return "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800";
}

export interface SkuBarcodeRow {
  id?: string;
  barcode: string;
  classificationCode: string;
  barcodeType?: string;
  isPrimary?: boolean;
  isActive?: boolean;
  canDelete?: boolean;
  deleteBlockedReason?: string | null;
}

const BARCODE_ADD_ROLES = new Set([
  "SYSADMIN",
  "ADMIN",
  "MANAGER",
  "STORE_MANAGER",
  "BRANCH_ADMIN",
  "INVENTORY_MANAGER",
]);

const BARCODE_DELETE_ROLES = new Set([
  "SYSADMIN",
  "ADMIN",
  "MANAGER",
  "STORE_MANAGER",
  "BRANCH_ADMIN",
]);

export interface SkuBarcodesModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: Product | null;
  currentUserRole?: string | null;
  onChanged?: () => void;
  onNotification?: (title: string, message: string, type?: "success" | "error" | "info" | "warning") => void;
}

export const SkuBarcodesModal: React.FC<SkuBarcodesModalProps> = ({
  isOpen,
  onClose,
  product,
  currentUserRole,
  onChanged,
  onNotification,
}) => {
  const [rows, setRows] = useState<SkuBarcodeRow[]>([]);
  const [classifications, setClassifications] = useState<BarcodeClassificationOption[]>(
    DEFAULT_BARCODE_CLASSIFICATIONS
  );
  const [newBarcode, setNewBarcode] = useState("");
  const [selectedClass, setSelectedClass] = useState("GS1");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const variantId = (product as any)?.item_variant_id || product?.id || "";

  useEffect(() => {
    if (!isOpen || !product) return;
    setErrorMsg(null);
    setNewBarcode("");

    const initialFromProduct: SkuBarcodeRow[] = Array.isArray(product.barcodes) && product.barcodes.length > 0
      ? product.barcodes.map((b) => ({
          id: b.id,
          barcode: b.barcode || b.value,
          classificationCode: (b.classificationCode || b.classification_code || "UNREGISTERED").toUpperCase(),
          barcodeType: b.barcode_type || b.type || "EAN13",
          isPrimary: Boolean(b.isPrimary ?? b.is_primary),
          isActive: b.isActive !== false && b.is_active !== false,
        }))
      : product.barcode
        ? [
            {
              barcode: product.barcode,
              classificationCode: product.gs1Barcode === product.barcode ? "GS1" : "UNREGISTERED",
              barcodeType: "EAN13",
              isPrimary: true,
              isActive: true,
            },
          ]
        : [];
    setRows(initialFromProduct);

    const loadLookupsAndBarcodes = async () => {
      try {
        const lookupRes: any = await apiFetchV1("/item-domain/lookups");
        const lookupList = lookupRes?.dimensions?.barcode_classification;
        if (Array.isArray(lookupList) && lookupList.length > 0) {
          setClassifications(lookupList);
        }
      } catch {
        // fallback cleanly to DEFAULT_BARCODE_CLASSIFICATIONS
      }

      if (variantId) {
        try {
          const listRes: any = await apiFetchV1(`/item-domain/item-barcodes?variant_id=${encodeURIComponent(variantId)}`);
          if (Array.isArray(listRes) && listRes.length > 0) {
            setRows(
              listRes.map((r: any) => ({
                id: r.id,
                barcode: r.barcode,
                classificationCode: String(r.classification_code || "UNREGISTERED").toUpperCase(),
                barcodeType: r.barcode_type || "EAN13",
                isPrimary: Boolean(r.is_primary),
                isActive: r.is_active !== false,
                canDelete: r.can_delete !== false,
                deleteBlockedReason: r.delete_blocked_reason || null,
              }))
            );
          }
        } catch {
          // keep local product barcodes when variant_id is legacy product-only
        }
      }
    };
    void loadLookupsAndBarcodes();
  }, [isOpen, product, variantId]);

  const activeGs1Row = useMemo(
    () => rows.find((r) => r.classificationCode === "GS1" && r.isActive !== false),
    [rows]
  );

  if (!isOpen || !product) return null;

  const handleAddBarcode = async (e: React.FormEvent) => {
    e.preventDefault();
    const val = newBarcode.trim();
    if (!val) return;
    setErrorMsg(null);

    if (selectedClass === "GS1" && activeGs1Row) {
      setErrorMsg(`Only one active GS1 barcode is allowed per SKU (already set: ${activeGs1Row.barcode}).`);
      return;
    }

    setBusy(true);
    try {
      const created: any = await apiFetchV1("/item-domain/item-barcodes", {
        method: "POST",
        body: JSON.stringify({
          variant_id: variantId,
          barcode: val,
          classification_code: selectedClass,
          barcode_type: /^\d{13}$/.test(val) ? "EAN13" : "CODE128",
          barcode_purpose: "RETAIL",
          is_primary: rows.length === 0 || selectedClass === "GS1",
        }),
      });
      setRows((prev) => [
        ...prev,
        {
          id: created?.id,
          barcode: created?.barcode || val,
          classificationCode: String(created?.classification_code || selectedClass).toUpperCase(),
          barcodeType: created?.barcode_type || "CODE128",
          isPrimary: Boolean(created?.is_primary),
          isActive: created?.is_active !== false,
          canDelete: created?.can_delete !== false,
          deleteBlockedReason: created?.delete_blocked_reason || null,
        },
      ]);
      setNewBarcode("");
      onNotification?.("Barcode Added", `Added ${formatClassificationLabel(selectedClass)} barcode ${val}.`, "success");
      onChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not add barcode.");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveBarcode = async (row: SkuBarcodeRow, idx: number) => {
    setErrorMsg(null);
    if (!row.id) {
      setRows((prev) => prev.filter((_, i) => i !== idx));
      return;
    }
    setBusy(true);
    try {
      await apiFetchV1(`/item-domain/item-barcodes/${encodeURIComponent(row.id)}`, { method: "DELETE" });
      setRows((prev) => prev.filter((r) => r.id !== row.id));
      onNotification?.("Barcode Removed", `Removed barcode ${row.barcode}.`, "info");
      onChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not remove barcode.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Manage barcodes for ${product.code}`}
    >
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Tag size={15} className="text-indigo-600" />
              SKU Barcodes — <span className="font-mono">{product.code}</span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {product.name} • Max 1 active GS1 barcode; multiple EAN / Unregistered allowed
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close barcode modal"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {errorMsg && (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
              <AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div className="space-y-2 max-h-60 overflow-y-auto">
            {rows.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400 dark:border-slate-700">
                No barcodes linked to this SKU yet.
              </div>
            ) : (
              rows.map((row, idx) => {
                const normalizedRole = (currentUserRole || "").trim().toUpperCase();
                const hasRoleDeletePerm = !normalizedRole || BARCODE_DELETE_ROLES.has(normalizedRole);
                const isRowDeletable = hasRoleDeletePerm && row.canDelete !== false;
                const lockTitle = !hasRoleDeletePerm
                  ? "Only Manager or Admin roles can delete barcodes."
                  : row.deleteBlockedReason || "Locked — barcode is protected by live transactions or printed labels.";

                return (
                <div
                  key={row.id || `${row.barcode}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 dark:border-slate-700"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${classificationBadgeClass(row.classificationCode)}`}
                    >
                      {row.classificationCode === "GS1" && <ShieldCheck size={11} />}
                      {formatClassificationLabel(row.classificationCode)}
                    </span>
                    <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                      {row.barcode}
                    </span>
                    {row.isPrimary && (
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        Primary
                      </span>
                    )}
                    {row.canDelete === false && (
                      <span
                        title={lockTitle}
                        className="inline-flex items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                      >
                        <Lock size={10} />
                        Locked
                      </span>
                    )}
                  </div>
                  {isRowDeletable ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRemoveBarcode(row, idx)}
                      title={`Remove ${row.barcode}`}
                      aria-label={`Remove barcode ${row.barcode}`}
                      className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 dark:hover:bg-rose-950/40 cursor-pointer"
                    >
                      <Trash2 size={14} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      title={lockTitle}
                      aria-label={`Barcode ${row.barcode} locked`}
                      className="rounded p-1 text-slate-300 cursor-not-allowed dark:text-slate-600"
                    >
                      <Lock size={14} />
                    </button>
                  )}
                </div>
                );
              })
            )}
          </div>

          {(() => {
            const normalizedRole = (currentUserRole || "").trim().toUpperCase();
            const canAdd = !normalizedRole || BARCODE_ADD_ROLES.has(normalizedRole);
            if (!canAdd) {
              return (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                  <Lock size={13} className="shrink-0 text-slate-400" />
                  <span>Only Inventory Manager, Manager, or Admin roles can add or remove barcodes.</span>
                </div>
              );
            }
            return (
          <form onSubmit={handleAddBarcode} className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
            <select
              aria-label="Barcode classification"
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {classifications.map((cls) => (
                <option key={cls.code} value={cls.code}>
                  {formatClassificationLabel(cls.code)}
                </option>
              ))}
            </select>
            <input
              type="text"
              data-field-key="barcode"
              aria-label="New barcode value"
              value={newBarcode}
              onChange={(e) => setNewBarcode(e.target.value)}
              placeholder="Enter barcode value..."
              className="flex-1 h-9 rounded-lg border border-slate-300 bg-white px-3 font-mono text-xs text-slate-800 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
            <button
              type="submit"
              disabled={busy || !newBarcode.trim()}
              className="inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-indigo-600 px-3.5 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-40"
            >
              <Plus size={14} />
              Add
            </button>
          </form>
            );
          })()}
        </div>
      </div>
    </div>
  );
};
