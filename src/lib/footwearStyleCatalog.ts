/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 *
 * Founders
 * - Pushpa Devi Jawahar Mallah (Founder & Chairperson)
 * - Jawahar Ramkripal Mallah (Founder, CEO & Chief Software Architect)
 *
 * Websites: aitdl.com | erpnbook.com | smritibooks.com
 *
 * Version    : 3.35.0
 * Created    : 2026-10-19
 * Modified   : 2026-12-20
 * Copyright  : © AITDL.com and SMRITIBooks.com. All Rights Reserved.
 * License    : Proprietary Commercial Software
 * Classification: Internal
 */

import catalogData from "./footwearStyleCatalog.data.json";

export interface FootwearStyleMetadata {
  heelType?: string;
  upperMaterial?: string;
  outsole?: string;
  category?: string;
  subCategory?: string;
  gender?: string;
  department?: string;
  brand?: string;
}

export const FOOTWEAR_STYLE_CATALOG: Record<string, FootwearStyleMetadata> =
  catalogData.styles as Record<string, FootwearStyleMetadata>;

export const FOOTWEAR_BARCODE_CATALOG: Record<string, FootwearStyleMetadata> =
  catalogData.barcodes as Record<string, FootwearStyleMetadata>;

export function lookupFootwearStyleMetadata(key?: string): FootwearStyleMetadata | undefined {
  if (!key) return undefined;
  const clean = key.trim().toUpperCase();
  if (FOOTWEAR_BARCODE_CATALOG[clean]) return FOOTWEAR_BARCODE_CATALOG[clean];
  if (FOOTWEAR_STYLE_CATALOG[clean]) return FOOTWEAR_STYLE_CATALOG[clean];

  // Try style prefix extraction e.g. SND-10-J-BLACK-36 -> SND-10-J or SND-10
  const parts = clean.split("-");
  if (parts.length >= 2) {
    const twoPart = `${parts[0]}-${parts[1]}`;
    if (FOOTWEAR_STYLE_CATALOG[twoPart]) return FOOTWEAR_STYLE_CATALOG[twoPart];
    if (parts.length >= 3) {
      const threePart = `${parts[0]}-${parts[1]}-${parts[2]}`;
      if (FOOTWEAR_STYLE_CATALOG[threePart]) return FOOTWEAR_STYLE_CATALOG[threePart];
    }
  }

  // Substring search fallback
  for (const [styleName, meta] of Object.entries(FOOTWEAR_STYLE_CATALOG)) {
    if (clean.includes(styleName) || styleName.includes(clean)) {
      return meta;
    }
  }
  return undefined;
}
