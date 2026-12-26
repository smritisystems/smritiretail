/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.5.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal — Stock Shifting & Goods Outwards Batch Allocation Helpers
 */

export interface BatchStockEntry {
  id: string;
  warehouse_id: string;
  product_id: string;
  batch_no: string;
  mfg_date?: string | null;
  expiry_date?: string | null;
  quantity: number;
  reserved_quantity: number;
  damaged_quantity: number;
  available_quantity: number;
  mrp?: number | null;
  purchase_rate?: number | null;
  sale_rate?: number | null;
}

export interface TransferAllocationLine {
  product_id: string;
  batch_no: string;
  quantity: number;
  unit_cost: number;
}

export interface TransferAllocationResult {
  lines: TransferAllocationLine[];
  totalAvailable: number;
  allocatedQty: number;
  shortfall: number;
}

export interface SizeMatrixProductSummary {
  id: string;
  sku?: string | null;
  barcode?: string | null;
  name: string;
  brand?: string | null;
  category?: string | null;
  style_code?: string | null;
  color?: string | null;
  size?: string | null;
  purchase_price?: number | null;
  mrp?: number | null;
}

export interface SizeMatrixGroup {
  key: string;
  styleCode: string;
  title: string;
  brand: string;
  category: string;
  color: string;
  variants: Array<{
    product: SizeMatrixProductSummary;
    sizeLabel: string;
  }>;
}

function getEffectiveAvailable(entry: BatchStockEntry): number {
  const avail = Number(entry.available_quantity);
  if (Number.isFinite(avail)) {
    return Math.max(0, avail);
  }
  const net =
    Number(entry.quantity || 0) -
    Number(entry.reserved_quantity || 0) -
    Number(entry.damaged_quantity || 0);
  return Math.max(0, Number.isFinite(net) ? net : 0);
}

/**
 * Returns FEFO-sorted batches with positive available stock for a product in a given godown.
 */
export function getBatchesForProductInWarehouse(
  productId: string,
  warehouseId: string,
  batchStocks: BatchStockEntry[]
): BatchStockEntry[] {
  if (!productId || !warehouseId) return [];
  return batchStocks
    .filter(
      (b) =>
        b.product_id === productId &&
        b.warehouse_id === warehouseId &&
        getEffectiveAvailable(b) > 0
    )
    .sort((a, b) => {
      const expA = a.expiry_date ? Date.parse(a.expiry_date) : Number.POSITIVE_INFINITY;
      const expB = b.expiry_date ? Date.parse(b.expiry_date) : Number.POSITIVE_INFINITY;
      if (expA !== expB) return expA - expB;
      return String(a.batch_no || "").localeCompare(String(b.batch_no || ""));
    });
}

/**
 * Computes total available stock for a product inside a godown/warehouse.
 */
export function getAvailableQtyForProductInWarehouse(
  productId: string,
  warehouseId: string,
  batchStocks: BatchStockEntry[]
): number {
  return getBatchesForProductInWarehouse(productId, warehouseId, batchStocks).reduce(
    (sum, b) => sum + getEffectiveAvailable(b),
    0
  );
}

/**
 * Automatically allocates a requested transfer quantity across FEFO batches in the source godown
 * so retail staff never need to type raw batch numbers manually.
 */
export function allocateBatchesForTransfer(
  productId: string,
  warehouseId: string,
  requestedQty: number,
  batchStocks: BatchStockEntry[],
  preferredBatchNo?: string | null
): TransferAllocationResult {
  const cleanQty = Math.max(0, Number(requestedQty) || 0);
  const availableBatches = getBatchesForProductInWarehouse(
    productId,
    warehouseId,
    batchStocks
  );
  const totalAvailable = availableBatches.reduce(
    (sum, b) => sum + getEffectiveAvailable(b),
    0
  );

  if (cleanQty <= 0) {
    return { lines: [], totalAvailable, allocatedQty: 0, shortfall: 0 };
  }

  const ordered = preferredBatchNo
    ? [
        ...availableBatches.filter((b) => b.batch_no === preferredBatchNo),
        ...availableBatches.filter((b) => b.batch_no !== preferredBatchNo),
      ]
    : availableBatches;

  let remaining = cleanQty;
  const lines: TransferAllocationLine[] = [];

  for (const batch of ordered) {
    if (remaining <= 0) break;
    const avail = getEffectiveAvailable(batch);
    if (avail <= 0) continue;
    const take = Math.min(remaining, avail);
    lines.push({
      product_id: productId,
      batch_no: batch.batch_no,
      quantity: take,
      unit_cost: Number(batch.purchase_rate || 0),
    });
    remaining -= take;
  }

  return {
    lines,
    totalAvailable,
    allocatedQty: cleanQty - remaining,
    shortfall: Math.max(0, remaining),
  };
}

/**
 * Groups catalog products sharing Style + Color/Shade for Shoper 9 Size-wise Stock Shifting / Goods Outwards.
 */
export function groupSizeMatrixVariants(
  products: SizeMatrixProductSummary[],
  query: string = ""
): SizeMatrixGroup[] {
  const q = query.trim().toLowerCase();
  const map = new Map<string, SizeMatrixGroup>();

  for (const p of products) {
    const haystack = [p.name, p.sku, p.barcode, p.style_code, p.brand, p.color, p.category]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    if (q && !haystack.includes(q)) continue;

    const styleCode = String(p.style_code || p.name || p.sku || p.id).trim();
    const color = String(p.color || "DEFAULT").trim();
    const key = `${styleCode.toUpperCase()}::${color.toUpperCase()}`;

    let group = map.get(key);
    if (!group) {
      group = {
        key,
        styleCode,
        title: p.name || styleCode,
        brand: String(p.brand || "—"),
        category: String(p.category || "—"),
        color,
        variants: [],
      };
      map.set(key, group);
    }

    group.variants.push({
      product: p,
      sizeLabel: String(p.size || p.sku || "STD").trim(),
    });
  }

  const groups = Array.from(map.values());
  for (const g of groups) {
    g.variants.sort((a, b) =>
      a.sizeLabel.localeCompare(b.sizeLabel, undefined, { numeric: true })
    );
  }
  return groups;
}

export interface GodownMatrixWarehouse {
  id: string;
  code: string;
  name: string;
}

export interface ProductByGodownMatrixRow {
  productId: string;
  sku: string;
  productName: string;
  size: string;
  totalAvailable: number;
  totalValue: number;
  byWarehouse: Record<string, number>;
}

/**
 * Builds an Item x Godown stock availability matrix from live BatchStock records.
 */
export function buildProductByGodownMatrix(
  batchStocks: BatchStockEntry[],
  warehouses: GodownMatrixWarehouse[],
  productMap: Map<string, SizeMatrixProductSummary>,
  query: string = ""
): ProductByGodownMatrixRow[] {
  const rows = new Map<string, ProductByGodownMatrixRow>();
  const q = query.trim().toLowerCase();

  for (const b of batchStocks) {
    const avail = getEffectiveAvailable(b);
    const prod = productMap.get(b.product_id);
    const sku = prod?.sku || prod?.barcode || b.product_id;
    const productName = prod?.name || b.product_id;
    const size = prod?.size || "—";

    if (q) {
      const hay = `${productName} ${sku} ${b.product_id} ${b.batch_no}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }

    let row = rows.get(b.product_id);
    if (!row) {
      row = {
        productId: b.product_id,
        sku,
        productName,
        size,
        totalAvailable: 0,
        totalValue: 0,
        byWarehouse: {},
      };
      for (const w of warehouses) {
        row.byWarehouse[w.id] = 0;
      }
      rows.set(b.product_id, row);
    }

    row.byWarehouse[b.warehouse_id] = (row.byWarehouse[b.warehouse_id] || 0) + avail;
    row.totalAvailable += avail;
    row.totalValue += avail * Number(b.purchase_rate || prod?.purchase_price || 0);
  }

  return Array.from(rows.values()).sort((a, b) =>
    a.productName.localeCompare(b.productName)
  );
}
