import React from "react";

export interface SupplierProductionWorkOrderItem {
  articleNo: string;
  productName: string;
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
  supplierAddress?: string;
  supplierContact?: string;
  deliveryLocation: string;
  deliveryDate: string;
  companyName: string;
  companyAddress?: string;
  sizeSystem: string;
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
  const isLandscape = orientation === "landscape";

  return (
    <section
      data-testid="supplier-production-work-order"
      className="supplier-production-work-order bg-white text-slate-900 print:break-before-page"
      style={{ pageBreakBefore: "always", breakBefore: "page" }}
      aria-label="Supplier Production Work Order"
    >
      <article
        className="mx-auto box-border bg-white p-8 font-sans"
        style={{
          width: isLandscape ? "297mm" : "210mm",
          minHeight: isLandscape ? "210mm" : "297mm",
        }}
      >
        <header className="border-b-2 border-slate-900 pb-4">
          <div className="flex items-start justify-between gap-6">
            <div className="min-w-0">
              <p className="m-0 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-500">
                {data.companyName}
              </p>
              {data.companyAddress && (
                <p className="mt-1 text-[10px] text-slate-600">{data.companyAddress}</p>
              )}
            </div>
            <div className="text-right">
              <h1 className="m-0 text-xl font-black uppercase tracking-wide text-slate-950">
                Supplier Production Work Order
              </h1>
              <p className="mt-1 font-mono text-xs font-bold">
                Work Order Ref: {data.workOrderReference}
              </p>
              <p className="m-0 font-mono text-xs">
                Linked Purchase Order: {data.purchaseOrderNumber}
              </p>
            </div>
          </div>
        </header>

        <section className="mt-4 grid grid-cols-2 gap-3 text-xs">
          <div className="rounded border border-slate-300 bg-slate-50 p-3">
            <h2 className="m-0 border-b border-slate-200 pb-1 text-[10px] font-bold uppercase tracking-wide">
              Supplier / Manufacturer
            </h2>
            <p className="mt-2 font-bold">{data.supplierName}</p>
            {data.supplierAddress && <p className="mt-1 text-slate-600">{data.supplierAddress}</p>}
            {data.supplierContact && <p className="mt-1 text-slate-600">{data.supplierContact}</p>}
          </div>
          <div className="rounded border border-slate-300 bg-slate-50 p-3">
            <h2 className="m-0 border-b border-slate-200 pb-1 text-[10px] font-bold uppercase tracking-wide">
              Issue and Delivery
            </h2>
            <p className="mt-2">
              <strong>Issued:</strong> {data.issueDate || "—"}
            </p>
            <p className="mt-1">
              <strong>Deliver to:</strong> {data.deliveryLocation}
            </p>
            <p className="mt-1">
              <strong>Required by:</strong> {data.deliveryDate || "As per linked PO"}
            </p>
          </div>
        </section>

        <section className="mt-5">
          <div className="mb-2 flex items-end justify-between gap-4">
            <div>
              <h2 className="m-0 text-sm font-black uppercase">Article and Size Schedule</h2>
              <p className="m-0 mt-1 text-[10px] text-slate-500">
                Size values are shown exactly as configured in Item Master ({data.sizeSystem}).
              </p>
            </div>
            <p className="m-0 text-xs font-bold">
              Total pairs: {data.items.reduce((total, item) => total + item.totalQty, 0)}
            </p>
          </div>

          <div className="overflow-hidden rounded border border-slate-400">
            <div
              className="grid bg-slate-900 text-[9px] font-bold uppercase text-white"
              style={{
                gridTemplateColumns: `minmax(145px, 2.4fr) repeat(${sizeColumns.length}, minmax(28px, 1fr)) minmax(48px, 1.1fr)`,
              }}
            >
              <div className="border-r border-slate-600 p-2">Article / Color / Specifications</div>
              {sizeColumns.map((size) => (
                <div key={size} className="border-r border-slate-600 p-2 text-center">
                  {size}
                </div>
              ))}
              <div className="p-2 text-center">Total Pairs</div>
            </div>

            {data.items.map((item, index) => {
              const specifications = Object.entries(item.specifications).filter(
                ([, value]) => value.trim()
              );
              return (
                <div
                  key={`${item.articleNo}-${item.color}-${index}`}
                  className="grid border-t border-slate-300 text-[10px]"
                  style={{
                    gridTemplateColumns: `minmax(145px, 2.4fr) repeat(${sizeColumns.length}, minmax(28px, 1fr)) minmax(48px, 1.1fr)`,
                  }}
                >
                  <div className="border-r border-slate-300 p-2">
                    <p className="m-0 font-bold">{item.articleNo}</p>
                    <p className="m-0 mt-0.5">{item.productName}</p>
                    <p className="m-0 mt-0.5 text-slate-600">Color: {item.color}</p>
                    {specifications.length > 0 && (
                      <p className="m-0 mt-1 text-[9px] text-slate-600">
                        {specifications.map(([label, value]) => `${label}: ${value}`).join(" | ")}
                      </p>
                    )}
                  </div>
                  {sizeColumns.map((size) => (
                    <div key={size} className="border-r border-slate-300 p-2 text-center">
                      {Number(item.sizeQuantities[size]) || "—"}
                    </div>
                  ))}
                  <div className="p-2 text-center font-bold">{item.totalQty}</div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="mt-4 rounded border border-amber-400 bg-amber-50 p-3 text-[10px]">
          <h2 className="m-0 font-bold uppercase tracking-wide">Supplier Instructions</h2>
          <ul className="mb-0 mt-2 list-disc space-y-1 pl-4">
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
            <li>Prices, tax, payment, and other commercial terms are governed by the linked Purchase Order.</li>
          </ul>
        </section>

        <p className="mt-3 text-[9px] text-slate-500">
          This is a supplier production/supply instruction attached to the linked PO. It is not a tax invoice
          or a GST job-work challan.
        </p>

        <footer className="mt-6 grid grid-cols-2 gap-4 text-[10px]">
          <div className="min-h-16 rounded border border-slate-300 p-2">
            <p className="m-0 font-bold uppercase">Buyer Authorization</p>
            <p className="mt-8 border-t border-dashed border-slate-400 pt-1">Name / Signature / Date</p>
          </div>
          <div className="min-h-16 rounded border border-slate-300 p-2">
            <p className="m-0 font-bold uppercase">Supplier Acknowledgement</p>
            <p className="mt-8 border-t border-dashed border-slate-400 pt-1">
              Name / Signature / Company Stamp / Date
            </p>
          </div>
        </footer>
      </article>
    </section>
  );
};
