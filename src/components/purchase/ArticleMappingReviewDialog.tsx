import React, { useEffect, useMemo, useRef, useState } from "react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import {
  normalizeKey,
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
  strictItemMasterOnly?: boolean;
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
  strictItemMasterOnly = false,
  onClose,
  onApply,
}) => {
  const [value, setValue] = useState(initialValue);
  const [selectedArticle, setSelectedArticle] = useState("");
  const [catalogSearch, setCatalogSearch] = useState(initialValue.productName);
  const [hsnMasterRate, setHsnMasterRate] = useState<number | undefined>();
  const [hsnLookupStatus, setHsnLookupStatus] = useState<HsnLookupStatus>({ kind: "idle" });
  const hasInteractedRef = useRef(false);
  const fieldOptions = useMemo(() => {
    const result: Partial<Record<keyof ArticleMappingDraft, string[]>> = {};
    for (const { key } of FIELDS) {
      const unique = new Map<string, string>();
      for (const option of options) {
        const values = [...(option.fieldOptions[key] || []), option.values[key]];
        for (const item of values) {
          const text = item.trim();
          if (text) unique.set(normalizeKey(text), text);
        }
      }
      result[key] = [...unique.values()].sort((a, b) => a.localeCompare(b));
    }
    return result;
  }, [options]);

  useEffect(() => {
    if (!isOpen) return;
    setValue(initialValue);
    setSelectedArticle("");
    setCatalogSearch(initialValue.productName);
    setHsnMasterRate(undefined);
    setHsnLookupStatus({ kind: "idle" });
    hasInteractedRef.current = false;
  }, [isOpen, initialValue]);

  useEffect(() => {
    if (!isOpen || hasInteractedRef.current || selectedArticle) return;
    const query = normalizeKey(initialValue.productName);
    if (!query) return;
    const exactMatches = options.filter(option =>
      normalizeKey(option.values.productName) === query
    );
    if (exactMatches.length !== 1) return;
    setValue(exactMatches[0].values);
    setSelectedArticle(exactMatches[0].article);
  }, [initialValue.productName, isOpen, options, selectedArticle]);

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
  const normalizedCatalogSearch = normalizeKey(catalogSearch);
  const filteredCatalogOptions = options
    .filter(option => !normalizedCatalogSearch || normalizeKey(option.label).includes(normalizedCatalogSearch))
    .slice(0, 30);
  const updateValue = (field: keyof ArticleMappingDraft, next: string) => {
    hasInteractedRef.current = true;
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
    if (field === "productName") {
      setCatalogSearch(next);
      setSelectedArticle("");
    }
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
              {strictItemMasterOnly
                ? "Select an existing Item Master article to verify and apply to this PO."
                : "Verify or edit the mapped values before adding them to this PO."}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded px-2 py-1 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">
            Close
          </button>
        </header>

        <div className="space-y-4 p-4">
          <div className="space-y-2">
            <label htmlFor="item-master-article-search" className="flex flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
              Find existing Item Master article
              <input
                id="item-master-article-search"
                type="search"
                value={catalogSearch}
                onChange={event => {
                  hasInteractedRef.current = true;
                  setCatalogSearch(event.target.value);
                }}
                placeholder="Search product name or article / code"
                className="h-9 rounded border border-slate-300 bg-white px-2 text-sm text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </label>
            <p className="text-[11px] text-slate-500">
              {strictItemMasterOnly
                ? "Select an existing Item Master article below. Creating new items or custom fields inside a PO is disabled."
                : "Select a result to fill the fields below. Each field also suggests saved Item Master values as you type; custom values are allowed."}
            </p>
            {selectedOption && (
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-300" aria-live="polite">
                Existing article selected: {selectedOption.label}
              </p>
            )}
            {filteredCatalogOptions.length > 0 ? (
              <div role="listbox" aria-label="Existing Item Master articles" className="max-h-36 space-y-1 overflow-y-auto rounded border border-slate-200 p-1 dark:border-slate-700">
                {filteredCatalogOptions.map(option => (
                  <button
                    key={option.article}
                    type="button"
                    role="option"
                    aria-selected={selectedArticle === option.article}
                    onClick={() => {
                      hasInteractedRef.current = true;
                      setSelectedArticle(option.article);
                      setValue(option.values);
                      setCatalogSearch(option.label);
                    }}
                    className={`block w-full rounded px-2 py-1.5 text-left text-xs hover:bg-indigo-50 dark:hover:bg-indigo-950/40 ${
                      selectedArticle === option.article
                        ? "bg-indigo-50 font-semibold text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200"
                        : "text-slate-700 dark:text-slate-300"
                    }`}
                  >
                    {option.label}
                  </button>
                ))}
                {options.filter(option => !normalizedCatalogSearch || normalizeKey(option.label).includes(normalizedCatalogSearch)).length > filteredCatalogOptions.length && (
                  <p className="px-2 py-1 text-[11px] text-slate-500">Refine your search to see more results.</p>
                )}
              </div>
            ) : (
              <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200" aria-live="polite">
                {strictItemMasterOnly
                  ? options.length === 0
                    ? "No Item Master articles are available in the loaded catalog. Create articles in Item Master first before creating a PO."
                    : "No matching Item Master article found. Create the article in Item Master first before adding it to a PO."
                  : options.length === 0
                  ? "No Item Master articles are available in the loaded catalog. Refresh the product catalog or continue with a provisional PO article."
                  : "No matching Item Master article found. You can continue with the entered values as a provisional PO article."}
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {FIELDS.map(({ key, label, type }) => (
              <div key={key} className="flex min-w-0 flex-col gap-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <label htmlFor={`article-mapping-${key}`}>{label}</label>
                <input
                  id={`article-mapping-${key}`}
                  list={`article-mapping-${key}-options`}
                  type={type || "text"}
                  min={type === "number" ? 0 : undefined}
                  step={type === "number" ? "any" : undefined}
                  value={value[key]}
                  readOnly={strictItemMasterOnly}
                  onChange={event => {
                    if (!strictItemMasterOnly) updateValue(key, event.target.value);
                  }}
                  className={`h-9 min-w-0 rounded border border-slate-300 px-2 text-sm text-slate-900 dark:border-slate-700 dark:text-slate-100 ${
                    strictItemMasterOnly
                      ? "cursor-not-allowed bg-slate-100 dark:bg-slate-900"
                      : "bg-white dark:bg-slate-950"
                  }`}
                />
                <datalist id={`article-mapping-${key}-options`}>
                  {(fieldOptions[key] || []).map(option => (
                    <option key={option} value={option} />
                  ))}
                </datalist>
              </div>
            ))}
          </div>
          <p className="rounded-md bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
            {selectedOption
              ? "Existing Item Master details are prefilled. Size quantities stay in the item grid."
              : strictItemMasterOnly
              ? "Select an existing Item Master article from the list above to link it to this PO."
              : "Defaults are prefilled where available. Size quantities stay in the item grid; this article remains provisional until PO approval."}
          </p>
          {!selectedOption && !strictItemMasterOnly && (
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
            disabled={(strictItemMasterOnly && !selectedOption) || !value.productName.trim() || !value.articleNo.trim()}
            onClick={() => onApply(value, !selectedOption)}
            className="rounded-md bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {strictItemMasterOnly || selectedOption ? "Apply existing match" : "Add provisional PO line"}
          </button>
        </footer>
      </section>
    </div>
  );
};
