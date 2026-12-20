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
import { Plus, Trash2, X, ShieldCheck, Tag, AlertCircle, Lock, ArrowUpCircle } from "lucide-react";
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
  allowBarcodePrint?: boolean | null;
  allowNonGs1Print?: boolean;
  allowPrint?: boolean;
  resolvedPrintSource?: string;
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

  const variantId = (product as any)?.item_variant_id || (product as any)?.itemVariantId || product?.id || "";

  useEffect(() => {
    if (!isOpen || !product) return;
    setErrorMsg(null);
    setNewBarcode("");

    const initialFromProduct: SkuBarcodeRow[] = Array.isArray(product.barcodes) && product.barcodes.length > 0
      ? product.barcodes.map((b: any) => {
          const clsCode = String(b.classificationCode || b.classification_code || "UNREGISTERED").toUpperCase();
          const allowPrintRaw = b.allow_print ?? b.allowPrint;
          const allowBarcodePrint = b.allow_barcode_print ?? b.allowBarcodePrint ?? null;
          return {
            id: b.id,
            barcode: b.barcode || b.value,
            classificationCode: clsCode,
            barcodeType: b.barcode_type || b.type || "EAN13",
            isPrimary: Boolean(b.isPrimary ?? b.is_primary),
            allowBarcodePrint,
            allowNonGs1Print: Boolean(b.allow_non_gs1_print ?? b.allowNonGs1Print),
            allowPrint: allowPrintRaw !== undefined ? Boolean(allowPrintRaw) : clsCode === "GS1",
            resolvedPrintSource:
              b.resolved_print_source ||
              b.resolvedPrintSource ||
              (clsCode === "GS1" ? "GS1_DEFAULT" : "SYSTEM_DEFAULT"),
            isActive: b.isActive !== false && b.is_active !== false,
          };
        })
      : product.barcode
        ? (() => {
            const clsCode = product.gs1Barcode === product.barcode ? "GS1" : "UNREGISTERED";
            return [
              {
                barcode: product.barcode,
                classificationCode: clsCode,
                barcodeType: "EAN13",
                isPrimary: true,
                allowBarcodePrint: null,
                allowPrint: clsCode === "GS1",
                resolvedPrintSource: clsCode === "GS1" ? "GS1_DEFAULT" : "SYSTEM_DEFAULT",
                isActive: true,
              },
            ];
          })()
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
                allowBarcodePrint: r.allow_barcode_print === undefined ? null : r.allow_barcode_print,
                allowNonGs1Print: Boolean(r.allow_non_gs1_print),
                allowPrint: r.allow_print !== undefined ? Boolean(r.allow_print) : String(r.classification_code || "").toUpperCase() === "GS1" || Boolean(r.allow_non_gs1_print),
                resolvedPrintSource: r.resolved_print_source || (String(r.classification_code || "").toUpperCase() === "GS1" ? "GS1_DEFAULT" : "SYSTEM_DEFAULT"),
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
          allowBarcodePrint: created?.allow_barcode_print === undefined ? null : created?.allow_barcode_print,
          allowNonGs1Print: Boolean(created?.allow_non_gs1_print),
          allowPrint: created?.allow_print !== undefined ? Boolean(created?.allow_print) : String(created?.classification_code || selectedClass).toUpperCase() === "GS1" || Boolean(created?.allow_non_gs1_print),
          resolvedPrintSource: created?.resolved_print_source || (String(created?.classification_code || selectedClass).toUpperCase() === "GS1" ? "GS1_DEFAULT" : "SYSTEM_DEFAULT"),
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

  const handleChangeBarcodePrintRule = async (row: SkuBarcodeRow, mode: "INHERIT" | "YES" | "NO") => {
    if (!row.id) return;
    setErrorMsg(null);
    const nextPerm: boolean | null = mode === "INHERIT" ? null : mode === "YES";
    setBusy(true);
    try {
      const updated: any = await apiFetchV1(`/item-domain/item-barcodes/${encodeURIComponent(row.id)}/print-permission`, {
        method: "PATCH",
        body: JSON.stringify({ allow_barcode_print: nextPerm }),
      });
      setRows((prev) =>
        prev.map((r) =>
          r.id === row.id
            ? {
                ...r,
                allowBarcodePrint: updated?.allow_barcode_print === undefined ? nextPerm : updated?.allow_barcode_print,
                allowNonGs1Print: Boolean(updated?.allow_non_gs1_print ?? (nextPerm === true)),
                allowPrint: updated?.allow_print !== undefined ? Boolean(updated.allow_print) : (nextPerm === true || (nextPerm === null && r.classificationCode === "GS1")),
                resolvedPrintSource: updated?.resolved_print_source || (nextPerm === null ? "SYSTEM_DEFAULT" : "BARCODE"),
              }
            : r
        )
      );
      onNotification?.(
        "Print Permission Updated",
        `Barcode ${row.barcode} print rule set to ${mode === "INHERIT" ? "Inherit" : mode === "YES" ? "Yes" : "No"}.`,
        "success"
      );
      onChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.message || "Could not update barcode print permission.");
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

  const handlePromoteToGs1 = async (row: SkuBarcodeRow) => {
    if (!row.id) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const updated: any = await apiFetchV1(
        `/item-domain/item-barcodes/${encodeURIComponent(row.id)}/classification`,
        {
          method: "PATCH",
          body: JSON.stringify({
            classification_code: "GS1",
            reason: "Promoted to GS1 from SKU Barcodes modal",
            promote_to_primary: true,
          }),
        }
      );
      const promotedPrimary = Boolean(updated?.is_primary ?? true);
      setRows((prev) =>
        prev.map((r) => {
          if (r.id === row.id) {
            return {
              ...r,
              classificationCode: String(updated?.classification_code || "GS1").toUpperCase(),
              barcodeType: updated?.barcode_type || r.barcodeType,
              isPrimary: promotedPrimary,
              allowBarcodePrint:
                updated?.allow_barcode_print === undefined ? r.allowBarcodePrint : updated.allow_barcode_print,
              allowNonGs1Print: Boolean(updated?.allow_non_gs1_print),
              allowPrint: updated?.allow_print !== undefined ? Boolean(updated.allow_print) : true,
              resolvedPrintSource: updated?.resolved_print_source || r.resolvedPrintSource || "GS1_DEFAULT",
              canDelete: updated?.can_delete !== undefined ? Boolean(updated.can_delete) : r.canDelete,
              deleteBlockedReason: updated?.delete_blocked_reason ?? r.deleteBlockedReason,
            };
          }
          return promotedPrimary ? { ...r, isPrimary: false } : r;
        })
      );
      onNotification?.(
        "Barcode Promoted to GS1",
        `Barcode ${row.barcode} is now classified as GS1.`,
        "success"
      );
      onChanged?.();
    } catch (err: any) {
      setErrorMsg(err?.message || `Could not promote barcode ${row.barcode} to GS1.`);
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
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900 overflow-hidden">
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
                const canPromoteToGs1 =
                  Boolean(row.id) &&
                  hasRoleDeletePerm &&
                  (row.classificationCode === "UNREGISTERED" || row.classificationCode === "EAN");
                const lockTitle = !hasRoleDeletePerm
                  ? "Only Manager or Admin roles can delete barcodes."
                  : row.deleteBlockedReason || "Locked — barcode is protected by live transactions or printed labels.";

                return (
                <div
                  key={row.id || `${row.barcode}-${idx}`}
                  data-testid={`sku-barcode-row-${idx}`}
                  className="flex flex-col gap-2 rounded-lg border border-slate-200 px-3 py-2.5 dark:border-slate-700"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${classificationBadgeClass(row.classificationCode)}`}
                      >
                        {row.classificationCode === "GS1" && <ShieldCheck size={11} />}
                        {formatClassificationLabel(row.classificationCode)}
                      </span>
                      <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100 break-all">
                        {row.barcode}
                      </span>
                      {row.isPrimary && (
                        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          Primary
                        </span>
                      )}
                      {row.canDelete === false && (
                        <span
                          title={lockTitle}
                          className="inline-flex shrink-0 items-center gap-0.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                        >
                          <Lock size={10} />
                          Locked
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {canPromoteToGs1 && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handlePromoteToGs1(row)}
                          data-testid={`promote-gs1-btn-${row.barcode}`}
                          aria-label={`Promote ${row.barcode} to GS1`}
                          title="Validate GS1 Mod-10 check digit and promote in place to GS1 (works even when delete is locked)"
                          className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-900/60 cursor-pointer"
                        >
                          <ArrowUpCircle size={12} />
                          Promote to GS1
                        </button>
                      )}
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
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pl-0.5">
                    {row.id && hasRoleDeletePerm ? (
                      <select
                        aria-label={`Print permission for ${row.barcode}`}
                        disabled={busy}
                        value={
                          row.allowBarcodePrint === true
                            ? "YES"
                            : row.allowBarcodePrint === false
                            ? "NO"
                            : "INHERIT"
                        }
                        onChange={(e) => void handleChangeBarcodePrintRule(row, e.target.value as "INHERIT" | "YES" | "NO")}
                        title={`Effective print permission: ${row.allowPrint ? "Yes" : "No"} (source: ${row.resolvedPrintSource || "SYSTEM_DEFAULT"})`}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold outline-none cursor-pointer ${
                          row.allowPrint
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                        }`}
                      >
                        <option value="INHERIT">
                          Inherit ({row.allowPrint ? "Print: Yes" : "Print: No"})
                        </option>
                        <option value="YES">Print: Yes</option>
                        <option value="NO">Print: No (Block)</option>
                      </select>
                    ) : (
                      <span
                        title={`Effective print permission: ${row.allowPrint ? "Yes" : "No"} (source: ${row.resolvedPrintSource || "SYSTEM_DEFAULT"})`}
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          row.allowPrint
                            ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                        }`}
                      >
                        Print: {row.allowPrint ? "Yes" : "No"}
                      </span>
                    )}
                    {row.resolvedPrintSource && (
                      <span
                        className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                        data-testid={`print-source-badge-${idx}`}
                      >
                        {row.resolvedPrintSource}
                      </span>
                    )}
                    {row.canDelete === false && row.deleteBlockedReason && (
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">
                        {row.deleteBlockedReason}
                      </span>
                    )}
                  </div>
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
