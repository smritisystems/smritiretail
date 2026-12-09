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
 * Capability    : @SmritiCapability(entity="product", capability="product.item_master_template_xlsx", role="CANONICAL")
 */

import {
  createZipPackage,
  escapeXML,
  getExcelColumnName,
} from "./globalExportService.ts";

export type ItemMasterTemplateLayout = "3col" | "1col";
export type ItemMasterTemplateFileFormat = "xlsx" | "csv" | "tsv";

export interface BarcodeClassificationRefOption {
  code: string;
  name: string;
  data?: Record<string, any>;
}

export interface ItemMasterTemplateInstruction {
  rule: string;
  details: string;
}

export interface ItemMasterTemplateSpec {
  layout: ItemMasterTemplateLayout;
  headers: string[];
  colWidths: number[];
  numericColumns: Set<number>;
  rows: string[][];
  lookupRows: Array<{
    code: string;
    name: string;
    multiplePerVariant: string;
    allowedInSizewisePo: string;
    description: string;
  }>;
  instructions: ItemMasterTemplateInstruction[];
}

export const DEFAULT_BARCODE_LOOKUP_OPTIONS: BarcodeClassificationRefOption[] = [
  {
    code: "GS1",
    name: "Registered GS1 Barcode",
    data: {
      description: "Verified GS1-registered company GTIN barcode (max 1 active per SKU).",
      allow_in_sizewise_po: true,
      allow_multiple_per_variant: false,
    },
  },
  {
    code: "UNREGISTERED",
    name: "Unregistered Barcode",
    data: {
      description: "Internal or unverified supplier/temporary barcode (multiple allowed).",
      allow_in_sizewise_po: false,
      allow_multiple_per_variant: true,
    },
  },
  {
    code: "EAN",
    name: "Manufacturer EAN / UPC Barcode",
    data: {
      description: "Manufacturer retail EAN/UPC barcode without GS1 registry proof (multiple allowed).",
      allow_in_sizewise_po: false,
      allow_multiple_per_variant: true,
    },
  },
];

export const ITEM_MASTER_TEMPLATE_INSTRUCTIONS: ItemMasterTemplateInstruction[] = [
  {
    rule: "Direct Classification Columns",
    details: "Paste barcodes directly under GS1, Unregistered, or EAN (header and classification names are case-insensitive).",
  },
  {
    rule: "Multiple Barcodes Per SKU",
    details: "Add multiple Unregistered or EAN barcodes on separate rows or comma-separated inside Unregistered / EAN (at most 1 active GS1 per SKU).",
  },
  {
    rule: "Blank GS1 Allowed",
    details: "Leave GS1 blank if the item does not have a verified GS1 barcode yet; buyer GS1 barcodes can be assigned later at GRN.",
  },
];

export function buildItemMasterTemplateSpec(
  layout: ItemMasterTemplateLayout = "3col",
  classifications: BarcodeClassificationRefOption[] = DEFAULT_BARCODE_LOOKUP_OPTIONS
): ItemMasterTemplateSpec {
  const effectiveLookups =
    classifications && classifications.length > 0 ? classifications : DEFAULT_BARCODE_LOOKUP_OPTIONS;

  const lookupRows = effectiveLookups.map((item) => {
    const code = String(item.code || "").trim().toUpperCase();
    const meta = item.data || {};
    const allowMultiple =
      meta.allow_multiple_per_variant !== undefined
        ? Boolean(meta.allow_multiple_per_variant)
        : code !== "GS1";
    const allowInPo =
      meta.allow_in_sizewise_po !== undefined ? Boolean(meta.allow_in_sizewise_po) : code === "GS1";
    const description =
      typeof meta.description === "string" && meta.description.trim()
        ? meta.description.trim()
        : code === "GS1"
          ? "Verified GS1-registered company GTIN barcode."
          : "Additional SKU barcode classification.";
    return {
      code,
      name: String(item.name || code).trim(),
      multiplePerVariant: allowMultiple ? "YES" : "NO (Max 1 Active)",
      allowedInSizewisePo: allowInPo ? "YES" : "NO",
      description,
    };
  });

  if (layout === "1col") {
    return {
      layout: "1col",
      headers: [
        "Style / Article Code",
        "Item Name",
        "Brand",
        "Category",
        "Color",
        "Size",
        "SKU",
        "Barcode",
        "Barcode Classification",
        "MRP",
        "Cost Price",
        "Sale Price",
        "HSN",
        "GST %",
      ],
      colWidths: [20, 24, 14, 14, 12, 10, 20, 18, 22, 12, 12, 12, 12, 10],
      numericColumns: new Set([9, 10, 11, 13]),
      rows: [
        [
          "ART-1001",
          "Classic Leather Derby",
          "Apex",
          "Footwear",
          "Black",
          "42",
          "ART-1001-BLK-42",
          "8901234567890",
          "GS1",
          "2999",
          "1200",
          "2499",
          "6403",
          "18",
        ],
        [
          "ART-1001",
          "Classic Leather Derby",
          "Apex",
          "Footwear",
          "Black",
          "43",
          "ART-1001-BLK-43",
          "INT-1003",
          "UNREGISTERED",
          "2999",
          "1200",
          "2499",
          "6403",
          "18",
        ],
      ],
      lookupRows,
      instructions: ITEM_MASTER_TEMPLATE_INSTRUCTIONS,
    };
  }

  return {
    layout: "3col",
    headers: [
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
    ],
    colWidths: [20, 24, 14, 14, 12, 10, 20, 18, 22, 18, 12, 12, 12, 12, 10],
    numericColumns: new Set([10, 11, 12, 14]),
    rows: [
      [
        "ART-1001",
        "Classic Leather Derby",
        "Apex",
        "Footwear",
        "Black",
        "42",
        "ART-1001-BLK-42",
        "8901234567890",
        "INT-1001,INT-1002",
        "4006381333931",
        "2999",
        "1200",
        "2499",
        "6403",
        "18",
      ],
      [
        "ART-1001",
        "Classic Leather Derby",
        "Apex",
        "Footwear",
        "Black",
        "43",
        "ART-1001-BLK-43",
        "",
        "INT-1003",
        "",
        "2999",
        "1200",
        "2499",
        "6403",
        "18",
      ],
    ],
    lookupRows,
    instructions: ITEM_MASTER_TEMPLATE_INSTRUCTIONS,
  };
}

function escapeCsvCell(val: string): string {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function generateItemMasterTemplateCsv(layout: ItemMasterTemplateLayout = "3col"): string {
  const spec = buildItemMasterTemplateSpec(layout);
  const allRows = [spec.headers, ...spec.rows];
  return allRows.map((row) => row.map(escapeCsvCell).join(",")).join("\n") + "\n";
}

export function generateItemMasterTemplateTsv(layout: ItemMasterTemplateLayout = "3col"): string {
  const spec = buildItemMasterTemplateSpec(layout);
  const allRows = [spec.headers, ...spec.rows];
  return (
    allRows
      .map((row) => row.map((cell) => String(cell ?? "").replace(/[\t\r\n]+/g, " ")).join("\t"))
      .join("\n") + "\n"
  );
}

/**
 * Generates a 2-sheet OpenXML `.xlsx` template:
 * - Sheet 1: `Item_Master_Import` (frozen header row, styled headers, `@` text format for barcodes/SKUs, optional dropdown on `1col`)
 * - Sheet 2: `Barcode_Lookup_Reference` (live `barcode_classification` rows + concise instructions)
 */
export function generateItemMasterTemplateXlsx(
  layout: ItemMasterTemplateLayout = "3col",
  classifications: BarcodeClassificationRefOption[] = DEFAULT_BARCODE_LOOKUP_OPTIONS
): Uint8Array {
  const encoder = new TextEncoder();
  const spec = buildItemMasterTemplateSpec(layout, classifications);

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Item_Master_Import" sheetId="1" r:id="rId1"/>
    <sheet name="Barcode_Lookup_Reference" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="3">
    <font><sz val="11"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>
    <font><b/><sz val="11"/><color rgb="FF003D9B"/><name val="Calibri"/><family val="2"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF003D9B"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE8F5E9"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFD1D5DB"/></left>
      <right style="thin"><color rgb="FFD1D5DB"/></right>
      <top style="thin"><color rgb="FFD1D5DB"/></top>
      <bottom style="thin"><color rgb="FFD1D5DB"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="5">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="49" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="right" vertical="center"/>
    </xf>
    <xf numFmtId="49" fontId="2" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="left" vertical="center"/>
    </xf>
  </cellXfs>
</styleSheet>`;

  // Sheet 1 rows
  const s1HeaderCells = spec.headers
    .map((label, colIdx) => `<c r="${getExcelColumnName(colIdx)}1" s="1" t="inlineStr"><is><t>${escapeXML(label)}</t></is></c>`)
    .join("");
  const s1RowsXml: string[] = [`<row r="1" ht="26" customHeight="1">${s1HeaderCells}</row>`];

  spec.rows.forEach((rowVals, rIdx) => {
    const excelRow = rIdx + 2;
    const cellsXml = rowVals
      .map((val, colIdx) => {
        const ref = `${getExcelColumnName(colIdx)}${excelRow}`;
        if (!val) {
          return `<c r="${ref}" s="2"/>`;
        }
        if (spec.numericColumns.has(colIdx) && /^-?\d+(\.\d+)?$/.test(val)) {
          return `<c r="${ref}" s="3"><v>${val}</v></c>`;
        }
        return `<c r="${ref}" s="2" t="inlineStr"><is><t>${escapeXML(val)}</t></is></c>`;
      })
      .join("");
    s1RowsXml.push(`<row r="${excelRow}" ht="20" customHeight="1">${cellsXml}</row>`);
  });

  const s1ColsXml = spec.colWidths
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`)
    .join("");

  const classColIdx = spec.headers.indexOf("Barcode Classification");
  const lookupEndRow = spec.lookupRows.length + 1;
  const dataValidationXml =
    classColIdx >= 0
      ? `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" sqref="${getExcelColumnName(classColIdx)}2:${getExcelColumnName(classColIdx)}500"><formula1>'Barcode_Lookup_Reference'!$A$2:$A$${lookupEndRow}</formula1></dataValidation></dataValidations>`
      : "";

  const sheet1Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetViews>
    <sheetView tabSelected="1" workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>${s1ColsXml}</cols>
  <sheetData>
    ${s1RowsXml.join("\n    ")}
  </sheetData>
  ${dataValidationXml}
</worksheet>`;

  // Sheet 2: Barcode_Lookup_Reference + Quick Instructions
  const s2Headers = ["Code", "Name", "Multiple_Per_Variant", "Allowed_In_Sizewise_PO", "Description"];
  const s2HeaderXml = s2Headers
    .map((label, colIdx) => `<c r="${getExcelColumnName(colIdx)}1" s="1" t="inlineStr"><is><t>${escapeXML(label)}</t></is></c>`)
    .join("");
  const s2RowsXml: string[] = [`<row r="1" ht="24" customHeight="1">${s2HeaderXml}</row>`];

  spec.lookupRows.forEach((lk, idx) => {
    const r = idx + 2;
    const vals = [lk.code, lk.name, lk.multiplePerVariant, lk.allowedInSizewisePo, lk.description];
    const cells = vals
      .map((v, cIdx) => `<c r="${getExcelColumnName(cIdx)}${r}" s="2" t="inlineStr"><is><t>${escapeXML(v)}</t></is></c>`)
      .join("");
    s2RowsXml.push(`<row r="${r}" ht="20" customHeight="1">${cells}</row>`);
  });

  const instrHeaderRow = lookupEndRow + 2;
  s2RowsXml.push(
    `<row r="${instrHeaderRow}" ht="22" customHeight="1"><c r="A${instrHeaderRow}" s="4" t="inlineStr"><is><t>Import Rule</t></is></c><c r="B${instrHeaderRow}" s="4" t="inlineStr"><is><t>Guidance</t></is></c></row>`
  );
  spec.instructions.forEach((inst, idx) => {
    const r = instrHeaderRow + 1 + idx;
    s2RowsXml.push(
      `<row r="${r}" ht="22" customHeight="1"><c r="A${r}" s="2" t="inlineStr"><is><t>${escapeXML(inst.rule)}</t></is></c><c r="B${r}" s="2" t="inlineStr"><is><t>${escapeXML(inst.details)}</t></is></c></row>`
    );
  });

  const sheet2Xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetViews>
    <sheetView workbookViewId="0">
      <pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <cols>
    <col min="1" max="1" width="20" customWidth="1"/>
    <col min="2" max="2" width="32" customWidth="1"/>
    <col min="3" max="3" width="22" customWidth="1"/>
    <col min="4" max="4" width="22" customWidth="1"/>
    <col min="5" max="5" width="56" customWidth="1"/>
  </cols>
  <sheetData>
    ${s2RowsXml.join("\n    ")}
  </sheetData>
</worksheet>`;

  return createZipPackage([
    { path: "[Content_Types].xml", data: encoder.encode(contentTypesXml) },
    { path: "_rels/.rels", data: encoder.encode(rootRelsXml) },
    { path: "xl/_rels/workbook.xml.rels", data: encoder.encode(workbookRelsXml) },
    { path: "xl/workbook.xml", data: encoder.encode(workbookXml) },
    { path: "xl/styles.xml", data: encoder.encode(stylesXml) },
    { path: "xl/worksheets/sheet1.xml", data: encoder.encode(sheet1Xml) },
    { path: "xl/worksheets/sheet2.xml", data: encoder.encode(sheet2Xml) },
  ]);
}

function unescapeXmlEntities(xml: string): string {
  return xml
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function columnLettersToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i++) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

async function decompressRawDeflate(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== "undefined") {
    const stream = new Blob([compressed.slice().buffer]).stream().pipeThrough(
      new DecompressionStream("deflate-raw")
    );
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  }
  throw new Error("Deflate decompression unavailable in this environment.");
}

async function extractZipTextEntries(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder("utf-8");
  const entries = new Map<string, string>();

  let offset = 0;
  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;
    const flags = view.getUint16(offset + 6, true);
    const method = view.getUint16(offset + 8, true);
    const compressedSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;

    // Bit 3 (data descriptor) indicates unknown size in local header -> bail cleanly to backend parser
    if ((flags & 0x08) !== 0 || compressedSize === 0xffffffff) {
      throw new Error("Streamed ZIP data descriptor requires server-side openpyxl parser.");
    }

    const entryPath = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const slice = bytes.subarray(dataStart, dataStart + compressedSize);
    offset = dataStart + compressedSize;

    if (!entryPath.endsWith(".xml") && !entryPath.endsWith(".rels")) continue;

    let rawBytes: Uint8Array;
    if (method === 0) {
      rawBytes = slice;
    } else if (method === 8) {
      rawBytes = await decompressRawDeflate(slice);
    } else {
      throw new Error(`Unsupported ZIP compression method ${method}.`);
    }
    entries.set(entryPath, decoder.decode(rawBytes));
  }
  return entries;
}

/**
 * Parses an OpenXML `.xlsx` file (Sheet 1 `Item_Master_Import` / `sheet1.xml`)
 * into clean tab-delimited text for `ItemMasterStudio` round-trip preview/commit.
 */
export async function parseItemMasterXlsxToTsv(buffer: ArrayBuffer): Promise<string> {
  const entries = await extractZipTextEntries(buffer);
  const sharedStrings: string[] = [];
  const ssXml = entries.get("xl/sharedStrings.xml");
  if (ssXml) {
    const siMatches = ssXml.match(/<si\b[^>]*>[\s\S]*?<\/si>/g) || [];
    for (const si of siMatches) {
      const tMatches = Array.from(si.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)).map((m) =>
        unescapeXmlEntities(m[1])
      );
      sharedStrings.push(tMatches.join(""));
    }
  }

  const sheetXml = entries.get("xl/worksheets/sheet1.xml");
  if (!sheetXml) {
    throw new Error("Worksheet sheet1.xml was not found inside the uploaded .xlsx workbook.");
  }

  const rowBlocks = sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) || [];
  const tsvLines: string[] = [];

  for (const rowXml of rowBlocks) {
    const cellRegex = /<c\b((?:[^>/]|\/(?!>))*)(?:\/>|>([\s\S]*?)<\/c>)/g;
    const rowCells: string[] = [];
    let match: RegExpExecArray | null;
    while ((match = cellRegex.exec(rowXml)) !== null) {
      const attrs = match[1] || "";
      const body = match[2] || "";
      const refMatch = attrs.match(/\br="([A-Z]+)\d+"/i);
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const colIdx = refMatch ? columnLettersToIndex(refMatch[1].toUpperCase()) : rowCells.length;
      const cellType = typeMatch ? typeMatch[1] : "";

      let value = "";
      if (cellType === "inlineStr") {
        const tMatches = Array.from(body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)).map((m) =>
          unescapeXmlEntities(m[1])
        );
        value = tMatches.join("");
      } else {
        const vMatch = body.match(/<v>([\s\S]*?)<\/v>/);
        const raw = vMatch ? unescapeXmlEntities(vMatch[1]) : "";
        if (cellType === "s" && raw !== "") {
          const idx = Number.parseInt(raw, 10);
          value = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : "";
        } else {
          value = raw;
        }
      }

      while (rowCells.length <= colIdx) rowCells.push("");
      rowCells[colIdx] = value.replace(/[\t\r\n]+/g, " ").trim();
    }

    if (rowCells.some((c) => c.length > 0)) {
      tsvLines.push(rowCells.join("\t"));
    }
  }

  return tsvLines.join("\n");
}
