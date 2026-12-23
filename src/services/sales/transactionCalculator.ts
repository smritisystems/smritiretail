import type { SalesLineItem, SalesTransaction } from "../../domain/sales/transaction";

export function calculateLineTotal(item: SalesLineItem): SalesLineItem {
  const qty = Number(item.qty || 0);
  const rate = Number(item.rate || 0);
  const value = qty * rate;

  const rawPctDisc =
    item.discPercent != null && item.discPercent !== 0
      ? Math.round(((value * Number(item.discPercent)) / 100) * 100) / 100
      : 0;
  const explicitDiscAmt = item.discAmt != null ? Math.round(Number(item.discAmt) * 100) / 100 : 0;
  const discAmt =
    item.discPercent != null && item.discPercent !== 0
      ? (explicitDiscAmt > 0 && Math.abs(rawPctDisc - explicitDiscAmt) <= 0.05 ? explicitDiscAmt : rawPctDisc)
      : explicitDiscAmt;

  const netAfterDisc = Math.max(0, value - discAmt);
  const taxRate = Number(item.taxPercent || 0);
  const isInclusive = Boolean(item.isTaxInclusive);

  let taxAmt: number;
  let total: number;
  if (isInclusive) {
    taxAmt =
      taxRate > 0
        ? Math.round((netAfterDisc - netAfterDisc / (1 + taxRate / 100)) * 100) / 100
        : 0;
    total = Math.round(netAfterDisc * 100) / 100;
  } else {
    taxAmt =
      item.taxPercent != null && item.taxPercent !== 0
        ? (netAfterDisc * taxRate) / 100
        : Number(item.taxAmount || 0);
    total = netAfterDisc + taxAmt;
  }

  return {
    ...item,
    value,
    discAmt,
    taxAmount: taxAmt,
    total,
  };
}

export function recomputeTransaction(txn: SalesTransaction): SalesTransaction {
  const items = txn.items.map(calculateLineTotal);
  const subtotal = items.reduce((sum, item) => sum + (item.value || 0), 0);
  const discountTotal = items.reduce((sum, item) => sum + (item.discAmt || 0), 0);
  const taxTotal = items.reduce((sum, item) => sum + (item.taxAmount || 0), 0);
  const netAmount = subtotal - discountTotal + taxTotal;

  return {
    ...txn,
    items,
    subtotal,
    discountTotal,
    taxTotal,
    netAmount,
  };
}
