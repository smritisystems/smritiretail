/**
 * Project      : SMRITI Retail OS
 * Module       : Sales Order Sizewise Matrix Unit Tests
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-27
 * Modified     : 2026-12-27
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import { describe, expect, it } from "vitest";
import type { Product } from "../types.ts";
import { buildArticleCatalogIndex, resolveVariantFromIndex } from "../components/purchase/articleFiltering.ts";
import {
  computeSalesSizewiseTotals,
  groupSalesOrderItemsForMatrix,
  mergeSalesMatrixSizeQty,
  SIZE_SCALE_PRESETS,
} from "../components/sales/SalesOrderSizewiseMatrix.tsx";
import type { SalesOrderItem } from "../components/sales/salesOrderTypesAndHelpers.ts";

const sampleCatalog: Product[] = [
  {
    id: "p-36",
    code: "CH-03-GOLD-36",
    barcode: "8901000000036",
    name: "Casual Chappal Gold 36",
    article: "CH-03",
    color: "GOLD",
    size: "36",
    category: "Footwear",
    price: 1200,
    mrp: 1200,
    gstPercentage: 5,
    stock: 10,
  } as unknown as Product,
  {
    id: "p-37",
    code: "CH-03-GOLD-37",
    barcode: "8901000000037",
    name: "Casual Chappal Gold 37",
    article: "CH-03",
    color: "GOLD",
    size: "37",
    category: "Footwear",
    price: 1200,
    mrp: 1200,
    gstPercentage: 5,
    stock: 6,
  } as unknown as Product,
  {
    id: "p-38",
    code: "CH-03-GOLD-38",
    barcode: "8901000000038",
    name: "Casual Chappal Gold 38",
    article: "CH-03",
    color: "GOLD",
    size: "38",
    category: "Footwear",
    price: 1200,
    mrp: 1200,
    gstPercentage: 5,
    stock: 4,
  } as unknown as Product,
];

describe("SalesOrderSizewiseMatrix helpers", () => {
  const catalogIndex = buildArticleCatalogIndex(sampleCatalog);

  it("groups variant SalesOrderItems by Article and Shade across size columns", () => {
    const items: SalesOrderItem[] = [
      {
        id: "l-36",
        productId: "p-36",
        stockNo: "CH-03-GOLD-36",
        barcode: "8901000000036",
        description: "Casual Chappal Gold 36",
        rate: 1200,
        quantity: 2,
        value: 2400,
        discPercent: 0,
        discAmount: 0,
        taxPercent: 5,
        taxAmount: 120,
        total: 2520,
      },
      {
        id: "l-38",
        productId: "p-38",
        stockNo: "CH-03-GOLD-38",
        barcode: "8901000000038",
        description: "Casual Chappal Gold 38",
        rate: 1200,
        quantity: 3,
        value: 3600,
        discPercent: 0,
        discAmount: 0,
        taxPercent: 5,
        taxAmount: 180,
        total: 3780,
      },
    ];

    const groups = groupSalesOrderItemsForMatrix(items, [], catalogIndex, sampleCatalog);
    expect(groups).toHaveLength(1);
    expect(groups[0].articleNo).toBe("CH-03");
    expect(groups[0].shade).toBe("GOLD");
    expect(groups[0].sizeQuantities["36"]).toBe(2);
    expect(groups[0].sizeQuantities["38"]).toBe(3);
    expect(groups[0].totalQty).toBe(5);
    expect(groups[0].netValue).toBe(6300);

    const totals = computeSalesSizewiseTotals(
      items,
      groups,
      SIZE_SCALE_PRESETS.FOOTWEAR_EU.sizes,
      {},
    );
    expect(totals.perSizeTotals["36"]).toBe(2);
    expect(totals.perSizeTotals["38"]).toBe(3);
    expect(totals.totalStyles).toBe(1);
    expect(totals.totalQuantity).toBe(5);
  });

  it("merges and removes size quantities back into flat SalesOrderItem variants", () => {
    const initialGroups = groupSalesOrderItemsForMatrix(
      [],
      [{ id: "d1", articleNo: "CH-03", shade: "GOLD" }],
      catalogIndex,
      sampleCatalog,
    );
    const v37 = resolveVariantFromIndex(catalogIndex, "CH-03", "GOLD", "37");
    expect(v37).toBeDefined();

    const afterAdd = mergeSalesMatrixSizeQty({
      items: [],
      group: initialGroups[0],
      size: "37",
      qty: 4,
      variant: v37,
    });
    expect(afterAdd).toHaveLength(1);
    expect(afterAdd[0].stockNo).toBe("CH-03-GOLD-37");
    expect(afterAdd[0].quantity).toBe(4);
    expect(afterAdd[0].total).toBeCloseTo(5040, 2);

    const updatedGroups = groupSalesOrderItemsForMatrix(afterAdd, [], catalogIndex, sampleCatalog);
    const afterRemove = mergeSalesMatrixSizeQty({
      items: afterAdd,
      group: updatedGroups[0],
      size: "37",
      qty: 0,
      variant: v37,
    });
    expect(afterRemove).toHaveLength(0);
  });
});
