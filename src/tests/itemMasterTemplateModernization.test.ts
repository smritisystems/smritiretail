/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.1.0
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import { describe, it, expect } from "vitest";
import { inflateRawSync } from "node:zlib";
import {
  buildItemMasterTemplateSpec,
  generateItemMasterTemplateCsv,
  generateItemMasterTemplateTsv,
  generateItemMasterTemplateXlsx,
  parseItemMasterXlsxToTsv,
} from "../services/itemMasterTemplateGenerator";
import { GridInputEngine } from "../services/gridInput/gridInputEngine";
import { HeaderMappingEngine } from "../lib/headerMapping/HeaderMappingEngine";
import { SMRITI_ITEM_MASTER_FIELDS } from "../lib/headerMapping/HeaderAliasRegistry";
import { getUnifiedHeaderMappingFields } from "../services/unifiedFieldCatalog";

function readStoredZipXmlEntries(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder("utf-8");
  const out = new Map<string, string>();
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (view.getUint32(offset, true) !== 0x04034b50) break;
    const method = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const path = decoder.decode(bytes.subarray(offset + 30, offset + 30 + nameLen));
    const dataStart = offset + 30 + nameLen + extraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);
    const contentBytes = method === 8 ? new Uint8Array(inflateRawSync(rawSlice)) : rawSlice;
    out.set(path, decoder.decode(contentBytes));
    offset = dataStart + compSize;
  }
  return out;
}

describe("Item Master Modernized Template Generator & Round-Trip Mapping", () => {
  it("1. 3-column modern template uses GS1, Unregistered, EAN next to SKU and includes 2 realistic sample rows", () => {
    const spec = buildItemMasterTemplateSpec("3col");
    expect(spec.headers).toEqual([
      "Style / Article Code",
      "Item Name",
      "Brand",
      "Category",
      "Color",
      "Size",
      "SKU",
      "GS1",
      "Unregistered",
      "EAN",
      "MRP",
      "Cost Price",
      "Sale Price",
      "HSN",
      "GST %",
    ]);
    // No outdated single Barcode column in 3-col template
    expect(spec.headers).not.toContain("Barcode");

    // GS1, Unregistered, EAN sit directly next to SKU
    const skuIdx = spec.headers.indexOf("SKU");
    expect(spec.headers[skuIdx + 1]).toBe("GS1");
    expect(spec.headers[skuIdx + 2]).toBe("Unregistered");
    expect(spec.headers[skuIdx + 3]).toBe("EAN");

    // 2 sample rows: row 1 populated across all 3 barcode types; row 2 leaves GS1 blank
    expect(spec.rows).toHaveLength(2);
    expect(spec.rows[0][skuIdx + 1]).toBe("8901234567890");
    expect(spec.rows[0][skuIdx + 2]).toBe("INT-1001,INT-1002");
    expect(spec.rows[0][skuIdx + 3]).toBe("4006381333931");
    expect(spec.rows[1][skuIdx + 1]).toBe("");
    expect(spec.rows[1][skuIdx + 2]).toBe("INT-1003");
    expect(spec.rows[1][skuIdx + 3]).toBe("");
  });

  it("2. HeaderMappingEngine maps 100% of generated 3-col & 1-col headers in both HeaderAliasRegistry and unifiedFieldCatalog", () => {
    const spec3 = buildItemMasterTemplateSpec("3col");
    const registryEngine = new HeaderMappingEngine(SMRITI_ITEM_MASTER_FIELDS);
    const catalogEngine = new HeaderMappingEngine(getUnifiedHeaderMappingFields([]));

    const resReg = registryEngine.mapHeaders(spec3.headers, "ITEM_MASTER");
    const resCat = catalogEngine.mapHeaders(spec3.headers, "ITEM_MASTER");

    expect(resReg.unmappedCount).toBe(0);
    expect(resReg.missingRequiredFields.map((f) => f.key)).toEqual(["product_type", "department"]);
    expect(resCat.unmappedCount).toBe(0);

    const regMap = Object.fromEntries(resReg.columns.map((c) => [c.sourceHeader, c.mappedFieldKey]));
    expect(regMap["Style / Article Code"]).toBe("style_code");
    expect(regMap["Item Name"]).toBe("name");
    expect(regMap["SKU"]).toBe("code");
    expect(regMap["GS1"]).toBe("gs1_barcode");
    expect(regMap["Unregistered"]).toBe("unregistered_barcode");
    expect(regMap["EAN"]).toBe("ean_barcode");
    expect(regMap["Sale Price"]).toBe("price");
    expect(regMap["GST %"]).toBe("gstPercentage");

    const catMap = Object.fromEntries(resCat.columns.map((c) => [c.sourceHeader, c.mappedFieldKey]));
    expect(catMap["Style / Article Code"]).toBe("style_code");
    expect(catMap["GS1"]).toBe("gs1_barcode");
    expect(catMap["Unregistered"]).toBe("unregistered_barcode");
    expect(catMap["EAN"]).toBe("ean_barcode");
    expect(catMap["GST %"]).toBe("gst_percentage");

    const spec1 = buildItemMasterTemplateSpec("1col");
    const res1 = registryEngine.mapHeaders(spec1.headers, "ITEM_MASTER");
    expect(res1.unmappedCount).toBe(0);
    const map1 = Object.fromEntries(res1.columns.map((c) => [c.sourceHeader, c.mappedFieldKey]));
    expect(map1["Barcode"]).toBe("barcode");
    expect(map1["Barcode Classification"]).toBe("barcode_classification");
  });

  it("3. CSV and TSV templates preserve comma-separated Unregistered barcodes cleanly during GridInputEngine parsing", () => {
    const csvText = generateItemMasterTemplateCsv("3col");
    const csvParsed = GridInputEngine.parseDelimitedText(csvText);
    expect(csvParsed.delimiter).toBe(",");
    expect(csvParsed.matrix).toHaveLength(3);
    expect(csvParsed.matrix[0]).toHaveLength(15);
    expect(csvParsed.matrix[1][7]).toBe("8901234567890");
    expect(csvParsed.matrix[1][8]).toBe("INT-1001,INT-1002");
    expect(csvParsed.matrix[1][9]).toBe("4006381333931");

    const tsvText = generateItemMasterTemplateTsv("3col");
    const tsvParsed = GridInputEngine.parseDelimitedText(tsvText);
    expect(tsvParsed.delimiter).toBe("\t");
    expect(tsvParsed.matrix).toHaveLength(3);
    expect(tsvParsed.matrix[2][7]).toBe("");
    expect(tsvParsed.matrix[2][8]).toBe("INT-1003");
  });

  it("4. XLSX workbook contains frozen headers, Barcode_Lookup_Reference sheet with instructions, 1-col dropdown, and parses back cleanly", async () => {
    const customLookups = [
      { code: "GS1", name: "Registered GS1 Barcode", data: { allow_multiple_per_variant: false, allow_in_sizewise_po: true } },
      { code: "UNREGISTERED", name: "Unregistered Barcode", data: { allow_multiple_per_variant: true, allow_in_sizewise_po: false } },
      { code: "EAN", name: "Manufacturer EAN / UPC", data: { allow_multiple_per_variant: true, allow_in_sizewise_po: false } },
      { code: "UPC", name: "Custom UPC Lookup", data: { allow_multiple_per_variant: true, allow_in_sizewise_po: false } },
    ];

    const xlsx3 = generateItemMasterTemplateXlsx("3col", customLookups);
    expect(xlsx3[0]).toBe(0x50); // 'P'
    expect(xlsx3[1]).toBe(0x4b); // 'K'

    const entries3 = readStoredZipXmlEntries(xlsx3);
    expect(entries3.get("xl/workbook.xml")).toContain("Item_Master_Import");
    expect(entries3.get("xl/workbook.xml")).toContain("Barcode_Lookup_Reference");
    expect(entries3.get("xl/worksheets/sheet1.xml")).toContain('ySplit="1"');
    expect(entries3.get("xl/worksheets/sheet2.xml")).toContain("UPC");
    expect(entries3.get("xl/worksheets/sheet2.xml")).toContain("Custom UPC Lookup");
    expect(entries3.get("xl/worksheets/sheet2.xml")).toContain("Direct Classification Columns");

    // Round-trip XLSX -> TSV -> GridInputEngine -> HeaderMappingEngine
    const ab3 = xlsx3.slice().buffer;
    const roundTripTsv = await parseItemMasterXlsxToTsv(ab3);
    const parsedMatrix = GridInputEngine.parseDelimitedText(roundTripTsv).matrix;
    expect(parsedMatrix).toHaveLength(3);
    expect(parsedMatrix[0]).toEqual(buildItemMasterTemplateSpec("3col").headers);
    expect(parsedMatrix[1][7]).toBe("8901234567890");
    expect(parsedMatrix[1][8]).toBe("INT-1001,INT-1002");
    expect(parsedMatrix[2][7]).toBe("");
    expect(parsedMatrix[2][8]).toBe("INT-1003");

    const engine = new HeaderMappingEngine(SMRITI_ITEM_MASTER_FIELDS);
    const mapped = engine.mapHeaders(parsedMatrix[0], "ITEM_MASTER");
    expect(mapped.unmappedCount).toBe(0);

    // 1-col XLSX includes Excel list DataValidation pointing to Barcode_Lookup_Reference
    const xlsx1 = generateItemMasterTemplateXlsx("1col", customLookups);
    const entries1 = readStoredZipXmlEntries(xlsx1);
    expect(entries1.get("xl/worksheets/sheet1.xml")).toContain("<dataValidation type=\"list\"");
    expect(entries1.get("xl/worksheets/sheet1.xml")).toContain("'Barcode_Lookup_Reference'!$A$2:$A$5");
  });
});
