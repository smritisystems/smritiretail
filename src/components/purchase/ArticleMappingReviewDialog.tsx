import React, { useEffect, useState } from "react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import {
  recommendArticleCategory,
  recommendArticleGstRate,
  type ArticleMappingDraft,
  type ArticleMappingOption,
} from "./articleFiltering.ts";

interface HsnSacReference {
  code: string;
  description: string;
  gst_rate: number | string;
}

type HsnLookupStatus =
  | { kind: "idle" | "loading" }
  | { kind: "found"; description: string }
  | { kind: "not-found" }
  | { kind: "error" };

interface ArticleMappingReviewDialogProps {
  isOpen: boolean;
  initialValue: ArticleMappingDraft;
  options: ArticleMappingOption[];
  onClose: () => void;
  onApply: (value: ArticleMappingDraft, isNewArticle: boolean) => void;
}

const FIELDS: Array<{ key: keyof ArticleMappingDraft; label: string; type?: string }> = [
  { key: "productName", label: "Product name" },
  { key: "articleNo", label: "Article / code" },
  { key: "category", label: "Category" },
  { key: "brand", label: "Brand" },
  { key: "hsnCode", label: "HSN code" },
  { key: "gstRate", label: "GST rate (%)", type: "number" },
  { key: "unit", label: "UOM (recommended)" },
  { key: "rate", label: "Cost / PO rate", type: "number" },
  { key: "mrp", label: "MRP", type: "number" },
  { key: "color", label: "Color" },
  { key: "heelType", label: "Heel type" },
  { key: "upperMaterial", label: "Upper material" },
  { key: "outsoleMaterial", label: "Outsole material" },
  { key: "imageUrl", label: "Image URL" },
];

export const ArticleMappingReviewDialog: React.FC<ArticleMappingReviewDialogProps> = ({
  isOpen,
  initialValue,
  options,
  onClose,
  onApply,
}) => {
  const [value, setValue] = useState(initialValue);
  const [selectedArticle, setSelectedArticle] = useState("");
  const [hsnMasterRate, setHsnMasterRate] = useState<number | undefined>();
  const [hsnLookupStatus, setHsnLookupStatus] = useState<HsnLookupStatus>({ kind: "idle" });

  useEffect(() => {
    if (!isOpen) return;
    const exact = options.find(option =>
      option.values.productName.trim().toLocaleLowerCase() === initialValue.productName.trim().toLocaleLowerCase()
    );
    const automatic = exact || (options.length === 1 ? options[0] : undefined);
    setValue(automatic?.values || initialValue);
    setSelectedArticle(automatic?.article || "");
    setHsnMasterRate(undefined);
    setHsnLookupStatus({ kind: "idle" });
  }, [isOpen, initialValue, options]);

  useEffect(() => {
    const hsnCode = value.hsnCode.trim();
    if (!isOpen || selectedArticle || hsnCode.replace(/\D/g, "").length < 4) {
      setHsnMasterRate(undefined);
      setHsnLookupStatus({ kind: "idle" });
      return;
    }

    let active = true;
    const timer = window.setTimeout(async () => {
      setHsnLookupStatus({ kind: "loading" });
      try {
        const query = encodeURIComponent(hsnCode);
        const references = await apiFetchV1<HsnSacReference[]>(
          `/control/reference/hsn-sac?query=${query}&limit=50`
        );
        if (!active) return;
        const match = references.find(reference =>
          reference.code.trim().toLocaleUpperCase() === hsnCode.toLocaleUpperCase()
        );
        const rate = match ? Number(match.gst_rate) : undefined;
        if (match && Number.isFinite(rate)) {
          setHsnMasterRate(rate);
          setHsnLookupStatus({ kind: "found", description: match.description });
        } else {
          setHsnMasterRate(undefined);
          setHsnLookupStatus({ kind: "not-found" });
        }
      } catch {
        if (!active) return;
        setHsnMasterRate(undefined);
        setHsnLookupStatus({ kind: "error" });
      }
    }, 300);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isOpen, selectedArticle, value.hsnCode]);

  useEffect(() => {
    if (!isOpen || selectedArticle) return;
    const suggestedRate = recommendArticleGstRate(
      value.hsnCode,
      value.category,
      value.productName,
      value.mrp,
      hsnMasterRate
    );
    if (suggestedRate === undefined) return;
    const suggestion = String(suggestedRate);
    setValue(current => current.gstRate === suggestion
      ? current
      : { ...current, gstRate: suggestion });
  }, [
    hsnMasterRate,
    isOpen,
    selectedArticle,
    value.category,
    value.hsnCode,
    value.mrp,
    value.productName,
  ]);

  if (!isOpen) return null;

  const selectedOption = options.find(option => option.article === selectedArticle);
  const updateValue = (field: keyof ArticleMappingDraft, next: string) => {
    setValue(current => {
      const updated = { ...current, [field]: next };
      if (field === "hsnCode") {
        const category = recommendArticleCategory(current.productName, next);
        if (category) updated.category = category;
      }
      if (field === "productName" && !current.category) {
        updated.category = recommendArticleCategory(next, current.hsnCode);
      }
      return updated;
    });
    if (field === "articleNo" && next !== selectedArticle) setSelectedArticle("");
    if (field === "hsnCode") {
      setHsnMasterRate(undefined);
      setHsnLookupStatus({ kind: "idle" });
    }
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-950/50 p-4" role="presentation">
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="article-mapping-title"
        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl bg-white shadow-2xl dark:bg-slate-900"
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <div>
            <h2 id="article-mapping-title" className="text-base font-bold text-slate-900 dark:text-slate-100">
              Review product details
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Verify or edit the mapped values before adding them to this PO.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            Close
          </button>
        </header>

        <div className="space-y-4 p-4">
          {options.length > 0 && (
            <label className="flex flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              Matching Item Master article
              <select
                value={selectedArticle}
                onChange={event => {
                  const option = options.find(candidate => candidate.article === event.target.value);
                  setSelectedArticle(event.target.value);
                  if (option) setValue(option.values);
                }}
                className="h-9 rounded border border-slate-300 bg-white px-2 text-sm dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="">Use entered values as a new article</option>
                {options.map(option => <option key={option.article} value={option.article}>{option.label}</option>)}
              </select>
            </label>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map(({ key, label, type }) => (
              <label key={key} className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                {label}
                <input
                  type={type || "text"}
                  min={type === "number" ? 0 : undefined}
                  step={type === "number" ? "any" : undefined}
                  value={value[key]}
                  onChange={event => updateValue(key, event.target.value)}
                  className="h-9 min-w-0 rounded border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                />
              </label>
            ))}
          </div>
          <p className="rounded-md bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            {selectedOption
              ? "Catalog values are prefilled suggestions. Change only what differs; size quantities stay in the item grid."
              : "Defaults are prefilled where available. Size quantities stay in the item grid; this article remains provisional until PO approval."}
          </p>
          {!selectedOption && (
            <p className="text-xs text-slate-600 dark:text-slate-300" aria-live="polite">
              {hsnLookupStatus.kind === "loading" && "Checking the active HSN/GST reference…"}
              {hsnLookupStatus.kind === "found" &&
                `HSN reference: ${hsnLookupStatus.description}. ${hsnMasterRate}% GST is suggested unless an apparel/footwear MRP tier applies.`}
              {hsnLookupStatus.kind === "not-found" &&
                (recommendArticleGstRate(value.hsnCode, value.category, value.productName, value.mrp) !== undefined
                  ? "GST is suggested from the apparel/footwear MRP tier. No exact active HSN match was found; verify the statutory rate."
                  : "No exact active HSN match was found. GST was not inferred from HSN; enter and verify the applicable rate.")}
              {hsnLookupStatus.kind === "error" &&
                (recommendArticleGstRate(value.hsnCode, value.category, value.productName, value.mrp) !== undefined
                  ? "GST is suggested from the apparel/footwear MRP tier. HSN lookup failed; verify the statutory rate."
                  : "HSN lookup failed. GST was not inferred from HSN; enter and verify the applicable rate.")}
              {hsnLookupStatus.kind === "idle" &&
                (recommendArticleGstRate(value.hsnCode, value.category, value.productName, value.mrp) !== undefined
                  ? "GST is auto-suggested from the apparel/footwear MRP tier; verify before applying."
                  : "Enter an HSN code to check its active GST reference.")}
            </p>
          )}
        </div>

        <footer className="sticky bottom-0 flex flex-wrap justify-end gap-2 border-t border-slate-200 bg-white p-4 dark:border-slate-700 dark:bg-slate-900">
          <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-semibold dark:border-slate-700">
            Cancel
          </button>
          <button
            type="button"
            disabled={!value.productName.trim() || !value.articleNo.trim()}
            onClick={() => onApply(value, !selectedOption)}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {selectedOption ? "Apply existing match" : "Add provisional PO line"}
          </button>
        </footer>
      </section>
    </div>
  );
};
