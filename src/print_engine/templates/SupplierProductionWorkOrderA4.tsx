import React from "react";
import smritiImagePlaceholder from "../../../myImages/smriti-image-placeholder.png";
import { getTenantCompanyContext } from "../../lib/apiFetchV1";
import {
  GoldenRatioImagePlaceholder,
  type FootwearArticleReference,
} from "./PurchaseOrderPrintA4";

export interface SupplierProductionWorkOrderItem {
  articleNo: string;
  productName?: string;
  color: string;
  sizeQuantities: Record<string, number>;
  totalQty: number;
  specifications: Record<string, string>;
}

export interface SupplierProductionWorkOrderData {
  workOrderReference: string;
  purchaseOrderNumber: string;
  issueDate: string;
  supplierName: string;
  supplierCode?: string;
  supplierAddress?: string;
  supplierGstin?: string;
  supplierContact?: string;
  supplierEmail?: string;
  deliveryLocation: string;
  deliveryDate: string;
  companyName: string;
  companyAddress?: string;
  companyGstin?: string;
  companyPan?: string;
  companyWebsite?: string;
  companyEmail?: string;
  logoUrl?: string;
  status?: string;
  sizeSystem: string;
  remarks?: string;
  specialInstructions?: string;
  preparedByName?: string;
  preparedByDate?: string;
  checkedByName?: string;
  checkedByDate?: string;
  authorizedSignatoryName?: string;
  authorizedSignatoryDesignation?: string;
  authorizedSignatoryDate?: string;
  itemReferences?: FootwearArticleReference[];
  itemReferenceFields?: {
    color?: boolean;
    collectionType?: boolean;
    heels?: boolean;
    upperMaterial?: boolean;
    outsole?: boolean;
  };
  imageColumns?: 2 | 4;
  items: SupplierProductionWorkOrderItem[];
}

interface SupplierProductionWorkOrderA4Props {
  data: SupplierProductionWorkOrderData;
  orientation?: "portrait" | "landscape";
}

const compareSizes = (left: string, right: string): number => {
  const leftNumber = Number.parseFloat(left.replace(/[^\d.-]/g, ""));
  const rightNumber = Number.parseFloat(right.replace(/[^\d.-]/g, ""));
  if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
    return leftNumber - rightNumber;
  }
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
};

const displayAttr = (value?: string): string => {
  if (!value || !value.trim() || value.trim() === "—" || value.trim() === "-") return "—";
  return value.trim();
};

export const SupplierProductionWorkOrderA4: React.FC<SupplierProductionWorkOrderA4Props> = ({
  data,
  orientation = "portrait",
}) => {
  const sizeColumns = Array.from(
    new Set(
      data.items.flatMap((item) =>
        Object.entries(item.sizeQuantities)
          .filter(([, quantity]) => Number(quantity) > 0)
          .map(([size]) => size)
      )
    )
  ).sort(compareSizes);

  const perSizeTotals = sizeColumns.map((sz) =>
    data.items.reduce((sum, item) => sum + (Number(item.sizeQuantities?.[sz]) || 0), 0)
  );
  const totalPairs = data.items.reduce((total, item) => total + (Number(item.totalQty) || 0), 0);

  const isLandscape = orientation === "landscape";
  const tenantCtx = typeof window !== "undefined" ? getTenantCompanyContext() : null;
  const companyName = data.companyName || tenantCtx?.companyName || "";
  const companyAddress = data.companyAddress || tenantCtx?.companyAddress || "";
  const companyGstin = data.companyGstin || tenantCtx?.companyGstin || "";
  const companyPan =
    data.companyPan ||
    (companyGstin && companyGstin.length >= 12 ? companyGstin.slice(2, 12) : "");
  const companyWebsite = data.companyWebsite || "";
  const companyEmail = data.companyEmail || tenantCtx?.companyEmail || "";
  const logoUrl = data.logoUrl || tenantCtx?.companyLogoUrl || null;
  const imageCols = data.imageColumns || ((data.itemReferences?.length || 0) <= 2 ? 2 : 4);
  const itemReferenceFields = data.itemReferenceFields ?? {
    color: true,
    collectionType: true,
    heels: true,
    upperMaterial: true,
    outsole: true,
  };

  return (
    <section
      data-testid="supplier-production-work-order"
      className="supplier-production-work-order bg-white text-slate-900 print:break-before-page"
      style={{ pageBreakBefore: "always", breakBefore: "page" }}
      aria-label="Supplier Production Work Order"
    >
      <article
        className={`relative bg-white text-slate-900 mx-auto box-border font-sans antialiased shadow-sm print:shadow-none print:m-0 print:p-0 print:w-full print:max-w-none print:min-h-0 print:h-auto ${
          isLandscape ? "w-[297mm] min-h-[210mm] p-6" : "w-[210mm] min-h-[297mm] p-6 sm:p-7"
        }`}
        style={{ fontFamily: "'Inter', system-ui, -apple-system, sans-serif" }}
      >
        {/* Document Background Watermark matching Purchase Order */}
        {companyName && (
          <div className="absolute inset-0 pointer-events-none flex items-center justify-center opacity-[0.07] z-20 overflow-hidden select-none print:opacity-[0.08] mix-blend-multiply">
            <div className="text-center font-black tracking-widest text-[#1e3a8a] rotate-[-28deg] border-4 border-dashed border-[#1e3a8a] px-10 py-6 rounded-3xl uppercase flex flex-col items-center justify-center shadow-xs">
              {logoUrl && (
                <img
                  src={logoUrl}
                  alt={companyName}
                  className="w-36 h-auto max-h-20 object-contain mb-2 print:max-h-20"
                />
              )}
              <div className="text-[48px] leading-tight font-black tracking-wider text-[#1e3a8a]">
                {companyName}
              </div>
              <div className="text-xl font-bold tracking-[0.22em] mt-1 text-slate-800 border-t-2 border-dashed border-[#1e3a8a]/40 pt-1 w-full">
                WORK ORDER
              </div>
            </div>
          </div>
        )}

        {/* ── 1. HEADER & COMPANY INFORMATION ─────────────────────────────── */}
        <header className="relative z-10 flex justify-between items-start pb-2 mb-2 border-b border-slate-200">
          <div className="flex items-start">
            {logoUrl && (
              <div className="pr-3.5 mr-3.5 border-r border-slate-200 flex flex-col justify-center">
                <img
                  src={logoUrl}
                  alt={companyName || "Logo"}
                  className="h-10 w-auto object-contain max-w-[135px]"
                />
              </div>
            )}
            <div className="text-[10px] text-slate-600 leading-snug">
              <h1 className="text-xs font-bold text-[#0f172a] leading-tight">
                {companyName || "COMPANY NAME NOT SET"}
              </h1>
              {companyAddress && (
                <p className="whitespace-pre-line text-slate-600 mt-0.5">{companyAddress}</p>
              )}
              {(companyGstin || companyPan) && (
                <p className="text-slate-700 font-medium mt-0.5">
                  {companyGstin && (
                    <>
                      GSTIN: <span className="font-mono">{companyGstin}</span>
                    </>
                  )}
                  {companyGstin && companyPan && <span className="mx-1 text-slate-300">|</span>}
                  {companyPan && (
                    <>
                      PAN: <span className="font-mono">{companyPan}</span>
                    </>
                  )}
                </p>
              )}
              {(companyWebsite || companyEmail) && (
                <p className="text-slate-500 text-[9px] mt-0.5 font-mono">
                  {[companyWebsite && `Web: ${companyWebsite}`, companyEmail && `Email: ${companyEmail}`]
                    .filter(Boolean)
                    .join(" | ")}
                </p>
              )}
            </div>
          </div>

          <div className="text-right flex flex-col items-end">
            <h2 className="text-lg font-black tracking-tight text-[#1e3a8a] uppercase leading-none mb-1.5">
              Supplier Production Work Order
            </h2>
            <div className="border border-slate-200 rounded-md bg-white p-1.5 min-w-[235px] text-[10px] leading-tight text-left shadow-2xs">
              <div className="grid grid-cols-[118px_8px_1fr] gap-y-0.5 items-center">
                <span className="text-slate-600">Work Order Ref</span>
                <span className="text-slate-400">:</span>
                <span className="font-mono font-bold text-slate-900">{data.workOrderReference}</span>

                <span className="text-slate-600">Linked PO</span>
                <span className="text-slate-400">:</span>
                <span className="font-mono font-semibold text-slate-800">
                  Linked Purchase Order: {data.purchaseOrderNumber}
                </span>

                <span className="text-slate-600">Issue Date</span>
                <span className="text-slate-400">:</span>
                <span className="font-semibold text-slate-800">{data.issueDate || "—"}</span>

                <span className="text-slate-600">Expected Delivery</span>
                <span className="text-slate-400">:</span>
                <span className="font-semibold text-slate-800">
                  {data.deliveryDate || "As per linked PO"}
                </span>

                <span className="text-slate-600">Warehouse</span>
                <span className="text-slate-400">:</span>
                <span className="font-semibold text-slate-800">{data.deliveryLocation}</span>

                <span className="text-slate-600">Status</span>
                <span className="text-slate-400">:</span>
                <span>
                  <span className="inline-block px-1.5 py-0.2 rounded text-[9px] font-bold tracking-wide uppercase bg-blue-50 text-blue-700 border border-blue-200">
                    {data.status || "CONFIRMED"}
                  </span>
                </span>
              </div>
            </div>
          </div>
        </header>

        {/* ── 2. SUPPLIER INFORMATION PANEL ──────────────────────────────── */}
        <section className="relative z-10 bg-[#eff6ff] border border-[#dbeafe] rounded-lg p-1.5 mb-2 text-[9.5px] text-slate-700 leading-snug">
          <div className="text-[9.5px] font-extrabold text-[#2563eb] uppercase tracking-wider mb-1">
            SUPPLIER / MANUFACTURER
          </div>
          <div className="font-bold text-[11.5px] text-slate-900 flex items-center gap-1.5">
            <span>{data.supplierName || "Selected Supplier"}</span>
            {data.supplierCode && (
              <span className="text-slate-500 font-mono text-[10px] font-semibold">
                ({data.supplierCode})
              </span>
            )}
          </div>
          {data.supplierAddress && data.supplierAddress.trim() && (
            <div className="whitespace-pre-line text-slate-600 mt-0.5">{data.supplierAddress}</div>
          )}
          <div className="flex flex-wrap items-center gap-x-3 text-slate-800 font-medium mt-1">
            {data.supplierGstin && (
              <div>
                GSTIN: <span className="font-mono">{data.supplierGstin}</span>
              </div>
            )}
            {(data.supplierContact || data.supplierEmail) && (
              <div className="flex items-center gap-2 text-slate-600">
                {data.supplierContact && <span>Contact: {data.supplierContact}</span>}
                {data.supplierContact && data.supplierEmail && <span className="text-slate-300">|</span>}
                {data.supplierEmail && <span>Email: {data.supplierEmail}</span>}
              </div>
            )}
          </div>
        </section>

        {/* ── 3. ITEM DETAILS TABLE (SIZEWISE — QUANTITIES ONLY) ────────── */}
        <section className="mb-2">
          <div className="flex justify-between items-center mb-1">
            <h3 className="text-xs font-black text-[#1e3a8a] uppercase tracking-wide">
              ITEM DETAILS (SIZEWISE SCHEDULE)
            </h3>
            <div className="flex items-center gap-3 text-[10px]">
              <span className="text-slate-500">Size System: {data.sizeSystem}</span>
              <span className="font-bold text-[#2563eb]">Total pairs: {totalPairs}</span>
            </div>
          </div>

          <div className="border border-[#cbd5e1] rounded-md overflow-hidden">
            <table className="w-full border-collapse text-[9.5px] table-auto">
              <thead>
                <tr className="bg-[#f8fafc] border-b border-[#cbd5e1] text-[#334155] font-bold uppercase text-[8.5px] tracking-tight">
                  <th rowSpan={2} className="p-1.5 border-r border-[#cbd5e1] text-center w-6">#</th>
                  <th rowSpan={2} className="p-1.5 border-r border-[#cbd5e1] text-left">
                    ARTICLE NO. &amp; SPECS
                  </th>
                  <th rowSpan={2} className="p-1.5 border-r border-[#cbd5e1] text-left w-24">
                    COLOR
                  </th>
                  <th
                    colSpan={Math.max(1, sizeColumns.length)}
                    className="px-1 py-0.5 border-r border-b border-[#cbd5e1] text-center bg-[#eff6ff] text-[#1e3a8a]"
                  >
                    SIZE MATRIX
                  </th>
                  <th rowSpan={2} className="px-1.5 py-1.5 text-center w-16 font-extrabold">
                    TOTAL QTY
                  </th>
                </tr>
                <tr className="bg-[#eff6ff]/60 border-b border-[#cbd5e1]">
                  {sizeColumns.length > 0 ? (
                    sizeColumns.map((sz) => (
                      <th
                        key={sz}
                        className="px-1 py-0.5 border-r border-[#cbd5e1] text-center font-bold text-[#2563eb] min-w-[26px] text-[8.5px]"
                      >
                        {sz}
                      </th>
                    ))
                  ) : (
                    <th className="px-1 py-0.5 border-r border-[#cbd5e1] text-center text-[#2563eb] text-[8.5px]">
                      —
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {data.items.length === 0 ? (
                  <tr>
                    <td
                      colSpan={Math.max(1, sizeColumns.length) + 4}
                      className="p-4 text-center italic text-slate-500"
                    >
                      No work order items recorded.
                    </td>
                  </tr>
                ) : (
                  data.items.map((item, idx) => {
                    const specifications = Object.entries(item.specifications || {}).filter(
                      ([, value]) => value && value.trim()
                    );
                    return (
                      <tr
                        key={`${item.articleNo}-${item.color}-${idx}`}
                        className={`border-b border-slate-200 ${idx % 2 === 1 ? "bg-slate-50/40" : "bg-white"}`}
                      >
                        <td className="p-1.5 text-center text-slate-500 border-r border-slate-200 text-[8.5px]">
                          {idx + 1}
                        </td>
                        <td className="px-1.5 py-1 border-r border-slate-200">
                          <div className="font-bold font-mono text-slate-900 text-[9.5px]">
                            {item.articleNo || "—"}
                          </div>
                          {specifications.length > 0 && (
                            <div className="text-[8px] text-slate-600 mt-0.5 leading-tight">
                              {specifications.map(([label, value]) => `${label}: ${value}`).join(" | ")}
                            </div>
                          )}
                        </td>
                        <td className="px-1.5 py-1 text-slate-800 border-r border-slate-200 text-[9px]">
                          {item.color || "—"}
                        </td>
                        {sizeColumns.length > 0 ? (
                          sizeColumns.map((sz) => {
                            const qty = Number(item.sizeQuantities?.[sz]) || 0;
                            return (
                              <td
                                key={sz}
                                className="px-1 py-1 text-center font-mono border-r border-slate-200 text-[9px] text-slate-800"
                              >
                                {qty > 0 ? qty : "—"}
                              </td>
                            );
                          })
                        ) : (
                          <td className="px-1 py-1 text-center border-r border-slate-200 text-[9px]">—</td>
                        )}
                        <td className="px-1.5 py-1 text-center font-bold font-mono text-slate-900 bg-blue-50/20 text-[9.5px]">
                          {item.totalQty}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              <tfoot>
                <tr className="bg-[#f8fafc] font-black border-t-2 border-[#cbd5e1]">
                  <td
                    colSpan={3}
                    className="px-1.5 py-1.5 text-right uppercase tracking-wider text-[#1e3a8a] border-r border-slate-300 text-[9px]"
                  >
                    TOTAL QUANTITY
                  </td>
                  {sizeColumns.length > 0 ? (
                    perSizeTotals.map((tot, idx) => (
                      <td
                        key={idx}
                        className="px-1 py-1.5 text-center font-bold font-mono text-slate-900 border-r border-slate-300 text-[8.5px]"
                      >
                        {tot > 0 ? tot : "—"}
                      </td>
                    ))
                  ) : (
                    <td className="px-1 py-1.5 text-center border-r border-slate-300 text-[8.5px]">—</td>
                  )}
                  <td className="px-1.5 py-1.5 text-center font-black font-mono text-[#1d4ed8] bg-blue-50/60 text-[9.5px]">
                    {totalPairs}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        {/* ── 4. ITEM REFERENCE IMAGES & SPECIFICATIONS (NO PRICING) ─────── */}
        {data.itemReferences && data.itemReferences.length > 0 && (
          <section className="mb-2 page-break-avoid">
            <h3 className="text-xs font-black text-[#1e3a8a] uppercase tracking-wide mb-1">
              ITEM REFERENCE IMAGES &amp; SPECIFICATIONS
            </h3>
            <div className={`grid ${imageCols === 4 ? "grid-cols-4 gap-2" : "grid-cols-2 gap-3"}`}>
              {data.itemReferences.map((ref, idx) => {
                const referenceFields = [
                  { key: "color" as const, label: "Color", value: ref.color },
                  { key: "collectionType" as const, label: "Collection", value: ref.collectionType },
                  { key: "heels" as const, label: "Heel", value: ref.heels },
                  { key: "upperMaterial" as const, label: "Upper", value: ref.upperMaterial },
                  { key: "outsole" as const, label: "Outsole", value: ref.outsole },
                ].filter((field) => (itemReferenceFields as any)[field.key]);

                return (
                  <div
                    key={idx}
                    className="page-break-avoid border border-[#cbd5e1] rounded-lg p-1.5 bg-white shadow-2xs flex flex-col justify-between"
                  >
                    <div
                      className={`${
                        imageCols === 4 ? "text-[10.5px]" : "text-[12px]"
                      } font-extrabold text-[#0f172a] mb-0.5 break-words`}
                    >
                      {ref.articleNo}
                    </div>
                    <div className="flex flex-col gap-1">
                      {referenceFields.length > 0 && (
                        <div
                          className={`grid ${
                            imageCols === 4
                              ? "grid-cols-1 gap-y-0.5 text-[8px]"
                              : "grid-cols-2 gap-x-3 gap-y-1 text-[9.5px]"
                          }`}
                        >
                          {referenceFields.map((field) => (
                            <div
                              className="grid grid-cols-[max-content_minmax(0,1fr)] items-start gap-x-1"
                              key={field.key}
                            >
                              <span className="text-slate-500 whitespace-nowrap">{field.label}:</span>
                              <span className="font-medium text-slate-800 min-w-0 whitespace-normal break-words leading-tight">
                                {displayAttr(field.value)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      <div
                        className="w-full flex items-center justify-center overflow-hidden relative bg-[#f8fafc] border border-slate-200/80 rounded-md p-1"
                        style={{
                          height: imageCols === 4 ? "82px" : "130px",
                          maxHeight: imageCols === 4 ? "82px" : "130px",
                        }}
                      >
                        {Boolean(
                          ref.imageUrl &&
                            ref.imageUrl.trim() &&
                            ref.imageUrl.trim().toLowerCase() !== "null" &&
                            ref.imageUrl.trim().toLowerCase() !== "undefined"
                        ) ? (
                          <img
                            src={ref.imageUrl}
                            alt={ref.articleNo}
                            className="max-h-full max-w-full w-auto h-auto object-contain"
                            onError={(e) => {
                              const imgElem = e.currentTarget;
                              imgElem.src = smritiImagePlaceholder || "/smriti-image-placeholder.png";
                              imgElem.alt = "Image Not Available";
                              imgElem.onerror = () => {
                                imgElem.src = "/assets/branding/smriti-image-placeholder.png";
                                imgElem.onerror = null;
                              };
                            }}
                          />
                        ) : (
                          <GoldenRatioImagePlaceholder companyName={companyName} articleNo={ref.articleNo} />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* ── 5. SUPPLIER PRODUCTION & PACKING INSTRUCTIONS ──────────────── */}
        <section className="bg-[#eff6ff] border border-[#dbeafe] rounded-lg p-2 mb-2 text-[9px] text-slate-700 page-break-avoid">
          <div className="font-extrabold text-[10px] text-[#1e3a8a] uppercase mb-1 pb-0.5 border-b border-blue-200/60">
            SUPPLIER INSTRUCTIONS
          </div>
          {data.specialInstructions && (
            <div className="mb-1.5 rounded bg-white/80 border border-blue-200 px-2 py-1 text-slate-800">
              <span className="font-bold text-[#1e3a8a]">Special Instructions: </span>
              <span>{data.specialInstructions}</span>
            </div>
          )}
          <ul className="mb-0 list-disc space-y-0.5 pl-4">
            <li>Supply only the listed Item Master article, color, size, and quantities.</li>
            <li>Do not substitute article, color, size, or construction without written buyer approval.</li>
            <li>
              Do not apply the buyer&apos;s registered GS1/barcode labels. The buyer assigns its barcode at
              warehouse GRN.
            </li>
            <li>
              If any linked PO instruction conflicts with this barcode instruction, stop and obtain written
              clarification from the buyer before labeling.
            </li>
            <li>Commercial terms are governed exclusively by the linked Purchase Order. This is not a tax invoice.</li>
          </ul>
        </section>

        {/* ── 6. REMARKS LINE ─────────────────────────────────────────────── */}
        <section className="mb-2 text-[9.5px] page-break-avoid">
          <div className="flex items-baseline">
            <span className="font-bold text-slate-900 mr-2 shrink-0">Remarks:</span>
            <div className="grow border-b border-slate-300 pb-0.5 text-slate-700 min-h-[16px]">
              {data.remarks || ""}
            </div>
          </div>
        </section>

        {/* ── 7. APPROVAL & SIGNATURES (3 BLOCKS) ─────────────────────────── */}
        <section className="grid grid-cols-3 gap-3 mb-2 pt-0.5 text-[9px] page-break-avoid">
          <div className="space-y-1">
            <div className="font-extrabold text-[#1e3a8a] uppercase text-[9.5px] mb-1.5">
              Prepared By
            </div>
            <div className="flex items-center">
              <span className="text-slate-500 w-12">Name</span>
              <span className="text-slate-400 mr-1">:</span>
              <span className="grow border-b border-slate-300 min-h-[14px] text-slate-800">
                {data.preparedByName || ""}
              </span>
            </div>
            <div className="flex items-center">
              <span className="text-slate-500 w-12">Date</span>
              <span className="text-slate-400 mr-1">:</span>
              <span className="grow border-b border-slate-300 min-h-[14px] text-slate-800">
                {data.preparedByDate || ""}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="font-extrabold text-[#1e3a8a] uppercase text-[9.5px] mb-1.5">
              Authorized Signatory
            </div>
            <div className="flex items-center">
              <span className="text-slate-500 w-18">Name</span>
              <span className="text-slate-400 mr-1">:</span>
              <span className="grow border-b border-slate-300 min-h-[14px] text-slate-800">
                {data.authorizedSignatoryName || ""}
              </span>
            </div>
            <div className="flex items-center">
              <span className="text-slate-500 w-18">Designation</span>
              <span className="text-slate-400 mr-1">:</span>
              <span className="grow border-b border-slate-300 min-h-[14px] text-slate-800">
                {data.authorizedSignatoryDesignation || ""}
              </span>
            </div>
          </div>

          <div className="space-y-1">
            <div className="font-extrabold text-[#1e3a8a] uppercase text-[9.5px] mb-1.5">
              Supplier Acknowledgement
            </div>
            <div className="flex items-center">
              <span className="text-slate-500 w-12">Stamp</span>
              <span className="text-slate-400 mr-1">:</span>
              <span className="grow border-b border-slate-300 min-h-[14px] text-slate-800" />
            </div>
            <div className="flex items-center">
              <span className="text-slate-500 w-12">Date</span>
              <span className="text-slate-400 mr-1">:</span>
              <span className="grow border-b border-slate-300 min-h-[14px] text-slate-800" />
            </div>
          </div>
        </section>

        {/* ── 8. SYSTEM FOOTER ───────────────────────────────────────────── */}
        <footer className="border-t border-slate-200 pt-2 flex justify-between items-center text-[8.5px] text-slate-400 font-sans page-break-avoid">
          <div>
            Computer-generated Supplier Work Order | SMRITI Retail OS | www.smritibooks.com
          </div>
          <div>Page 1 of 1</div>
        </footer>
      </article>
    </section>
  );
};
