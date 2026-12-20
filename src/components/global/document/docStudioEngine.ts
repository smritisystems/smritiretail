/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-20
 * Modified     : 2026-12-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Capability    : @SmritiCapability(entity="customer", capability="customer.lookup", role="ADAPTER", canonicalOwner="src/components/drilldown/UniversalBrowseEngine.tsx")
 */

import { apiFetchV1 } from "../../../lib/apiFetchV1.ts";
import type { DocumentHeaderState, DocumentLineItem, DocumentTotals } from "./types.ts";

export function calculateDocLineTotal(
  qty: number,
  price: number,
  discPercent: number,
  gstRate: number,
): number {
  const taxable = qty * price * (1 - discPercent / 100);
  const tax = taxable * (gstRate / 100);
  return Number((taxable + tax).toFixed(2));
}

export function computeDocStudioTotals(lines: DocumentLineItem[]): DocumentTotals {
  const itemCount = lines.length;
  let totalQuantity = 0;
  let subTotal = 0;
  let totalDiscount = 0;
  let taxableAmount = 0;
  let totalTax = 0;

  lines.forEach((line) => {
    const lineQty = Number(line.quantity) || 0;
    const lineRate = Number(line.price) || 0;
    const discPercent = Number(line.discountPercent) || 0;
    const gstRate = Number(line.gstRate) || 0;

    const rawAmount = lineQty * lineRate;
    const discAmount = (rawAmount * discPercent) / 100;
    const taxable = rawAmount - discAmount;
    const tax = (taxable * gstRate) / 100;

    totalQuantity += lineQty;
    subTotal += rawAmount;
    totalDiscount += discAmount;
    taxableAmount += taxable;
    totalTax += tax;
  });

  const unroundedGrand = taxableAmount + totalTax;
  const roundedGrand = Math.round(unroundedGrand);
  const roundOff = Number((roundedGrand - unroundedGrand).toFixed(2));

  return {
    itemCount,
    totalQuantity,
    subTotal: Number(subTotal.toFixed(2)),
    totalDiscount: Number(totalDiscount.toFixed(2)),
    taxableAmount: Number(taxableAmount.toFixed(2)),
    cgstAmount: Number((totalTax / 2).toFixed(2)),
    sgstAmount: Number((totalTax / 2).toFixed(2)),
    igstAmount: 0,
    totalTax: Number(totalTax.toFixed(2)),
    roundOff,
    grandTotal: roundedGrand,
  };
}

export async function lookupDocStudioProduct(query: string): Promise<any | null> {
  const encodedQuery = encodeURIComponent(query.trim());
  const searchRes = await apiFetchV1<any>(`/inventory/search?q=${encodedQuery}&limit=5`).catch(() => []);
  const searchList = searchRes?.items || (Array.isArray(searchRes) ? searchRes : []);
  if (searchList.length > 0) {
    return searchList[0];
  }

  const fallbackRes = await apiFetchV1<any>(`/products/?q=${encodedQuery}&page_size=5`).catch(() => null);
  const list = fallbackRes?.items || (Array.isArray(fallbackRes) ? fallbackRes : []);
  return list && list.length > 0 ? list[0] : null;
}

export async function submitDocStudioDocument(
  apiEndpoint: string,
  header: DocumentHeaderState,
  lines: DocumentLineItem[],
  totals: DocumentTotals,
  isDraft: boolean,
): Promise<void> {
  await apiFetchV1(apiEndpoint, {
    method: "POST",
    body: JSON.stringify({ header, lines, totals, isDraft }),
  });
}
