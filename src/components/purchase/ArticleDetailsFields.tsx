import React from "react";

export interface ArticleDetailsValues {
  brand: string;
  category: string;
  hsnCode: string;
  heelType: string;
  upperMaterial: string;
  outsoleMaterial: string;
  imageUrl: string;
}

export type ArticleDetailsField = keyof ArticleDetailsValues;

interface ArticleDetailsFieldsProps {
  value: ArticleDetailsValues;
  onChange: (field: ArticleDetailsField, value: string) => void;
  onChooseImage?: () => void;
}

const TEXT_FIELDS: Array<{ field: Exclude<ArticleDetailsField, "imageUrl">; label: string }> = [
  { field: "brand", label: "Brand" },
  { field: "category", label: "Category" },
  { field: "hsnCode", label: "HSN code" },
  { field: "upperMaterial", label: "Upper material" },
  { field: "outsoleMaterial", label: "Outsole material" },
  { field: "heelType", label: "Heel material / type" },
];

export const ArticleDetailsFields: React.FC<ArticleDetailsFieldsProps> = ({
  value,
  onChange,
  onChooseImage,
}) => (
  <div className="grid grid-cols-2 gap-3 p-3 text-xs sm:grid-cols-4">
    {TEXT_FIELDS.map(({ field, label }) => (
      <label key={field} className="flex flex-col gap-1 font-medium text-slate-600 dark:text-slate-300">
        {label}
        <input
          type="text"
          value={value[field]}
          onChange={event => onChange(field, event.target.value)}
          aria-label={label}
          className="h-8 rounded border border-slate-300 bg-white px-2 text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
      </label>
    ))}
    <label className="col-span-2 flex flex-col gap-1 font-medium text-slate-600 dark:text-slate-300 sm:col-span-4">
      Image
      <div className="flex gap-2">
        <input
          type="url"
          value={value.imageUrl}
          onChange={event => onChange("imageUrl", event.target.value)}
          aria-label="Article image URL"
          placeholder="Paste an image URL"
          className="h-8 min-w-0 flex-1 rounded border border-slate-300 bg-white px-2 text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
        />
        {onChooseImage && (
          <button
            type="button"
            onClick={onChooseImage}
            className="shrink-0 rounded border border-indigo-300 px-2 font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:text-indigo-300 dark:hover:bg-indigo-950/40"
          >
            Select / upload
          </button>
        )}
      </div>
    </label>
  </div>
);
