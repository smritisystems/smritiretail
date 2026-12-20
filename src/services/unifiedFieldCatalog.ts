/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.71.0
 * Created      : 2026-08-21
 * Modified     : 2026-10-13
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import { AttributeDefinition } from "../types.ts";
import { apiFetchV1 } from "../lib/apiFetchV1.ts";
import { SmritiFieldDefinition } from "../lib/headerMapping/types.ts";
import { ItemMasterFieldDefinition } from "../components/itemMaster/fieldTypes.ts";
import { getCustomAliases, getRemovedAliases } from "../lib/headerMapping/HeaderAliasRegistry.ts";
import { normalizeHeader } from "../lib/headerMapping/HeaderNormalizer.ts";

export type FieldSource = "core" | "dynamic";

export interface UnifiedItemField {
  id: string;
  key: string;
  label: string;
  datatype: "text" | "number" | "select" | "currency" | "date";
  required: boolean;
  defaultValue?: string | number;
  validValues?: string[];
  aliases: string[];
  groupId?: string;
  active: boolean;
  displayOrder: number;
  source: FieldSource;
  width?: string;
  align?: "left" | "right" | "center";
  attributeId?: string;
}

/**
 * Authoritative Core Standard Retail Fields Definition
 */
export const CORE_STANDARD_ITEM_FIELDS: UnifiedItemField[] = [
  {
    id: "stockNo",
    key: "code",
    label: "Stock No / SKU",
    datatype: "text",
    required: true,
    aliases: ["stock no", "sku", "sku code", "item code", "item no", "product code", "variant sku", "variant code", "matrix code"],
    active: true,
    displayOrder: 1,
    source: "core",
    width: "120px"
  },
  {
    id: "barcode",
    key: "barcode",
    label: "Barcode",
    datatype: "text",
    required: false,
    aliases: ["barcode", "barcode no", "barcode number", "barcode code", "ean code", "ean13", "ean 13", "upc", "upc code"],
    active: true,
    displayOrder: 2,
    source: "core",
    width: "140px"
  },
  {
    id: "barcodeClassification",
    key: "barcode_classification",
    label: "Barcode Classification",
    datatype: "select",
    required: false,
    validValues: ["GS1", "UNREGISTERED", "EAN"],
    aliases: ["barcode classification", "barcode_classification", "classification_code", "barcode class"],
    active: true,
    displayOrder: 2.1,
    source: "core",
    width: "150px"
  },
  {
    id: "gs1Barcode",
    key: "gs1_barcode",
    label: "GS1 Barcode",
    datatype: "text",
    required: false,
    aliases: ["gs1", "gs1 barcode", "gs1_barcode", "gs1 gtin", "registered gs1"],
    active: true,
    displayOrder: 2.2,
    source: "core",
    width: "140px"
  },
  {
    id: "unregisteredBarcode",
    key: "unregistered_barcode",
    label: "Unregistered Barcode",
    datatype: "text",
    required: false,
    aliases: ["unregistered", "unregistered barcode", "unregistered_barcode", "internal barcode"],
    active: true,
    displayOrder: 2.3,
    source: "core",
    width: "150px"
  },
  {
    id: "eanBarcode",
    key: "ean_barcode",
    label: "EAN Barcode",
    datatype: "text",
    required: false,
    aliases: ["ean", "ean barcode", "ean_barcode", "manufacturer ean"],
    active: true,
    displayOrder: 2.4,
    source: "core",
    width: "140px"
  },
  {
    id: "product",
    key: "name",
    label: "Product Name",
    datatype: "text",
    required: true,
    aliases: ["product", "item name", "product name", "item description", "description", "title", "ITEM DESCRIPTION", "product description"],
    active: true,
    displayOrder: 3,
    source: "core",
    width: "160px"
  },
  {
    id: "brand",
    key: "brand",
    label: "Brand",
    datatype: "text",
    required: true,
    aliases: ["brand", "brand name", "manufacturer", "make", "label"],
    active: true,
    displayOrder: 4,
    source: "core",
    width: "120px"
  },
  {
    id: "imageName",
    key: "imageName",
    label: "Image Name",
    datatype: "text",
    required: false,
    aliases: ["image", "image name", "image_name", "photo", "picture", "image file", "photo name", "img", "filename", "img name"],
    active: true,
    displayOrder: 5,
    source: "core",
    width: "130px"
  },
  {
    id: "category",
    key: "category",
    label: "Category",
    datatype: "text",
    required: true,
    aliases: ["category", "category name", "product category", "group"],
    active: true,
    displayOrder: 5,
    source: "core",
    width: "130px"
  },
  {
    id: "subCategory",
    key: "subCategory",
    label: "Sub-Category",
    datatype: "text",
    required: true,
    aliases: ["sub category", "subcategory", "sub-category", "segment"],
    active: true,
    displayOrder: 6,
    source: "core",
    width: "130px"
  },
  {
    id: "department",
    key: "department",
    label: "Department",
    datatype: "text",
    required: true,
    aliases: ["department", "dept", "division", "super class", "superclass", "SuperClass1"],
    active: true,
    displayOrder: 6.5,
    source: "core",
    width: "120px"
  },
  {
    id: "size",
    key: "size",
    label: "Size",
    datatype: "text",
    required: false,
    aliases: ["size", "product size", "item size", "dimension"],
    active: true,
    displayOrder: 7,
    source: "core",
    width: "90px"
  },
  {
    id: "sizeGroup",
    key: "size_group",
    label: "Size Group",
    datatype: "text",
    required: true,
    aliases: ["size group", "size_group", "sizeGroup", "sizegroup", "size group id"],
    active: true,
    displayOrder: 7.5,
    source: "core",
    width: "120px"
  },
  {
    id: "shade",
    key: "colour",
    label: "Color / Shade",
    datatype: "text",
    required: false,
    aliases: ["color", "colour", "shade", "colorway", "color name"],
    active: true,
    displayOrder: 8,
    source: "core",
    width: "110px"
  },
  {
    id: "mrp",
    key: "mrp",
    label: "MRP",
    datatype: "currency",
    required: true,
    aliases: ["mrp", "maximum retail price", "retail price", "list price", "planned mrp", "target mrp", "planned_mrp", "max retail price", "plate rate or mrp", "PLANNED MRP"],
    active: true,
    displayOrder: 9,
    source: "core",
    align: "right",
    width: "110px"
  },
  {
    id: "buyingPrice",
    key: "buying_price",
    label: "Buying Price",
    datatype: "currency",
    required: true,
    aliases: ["buying price", "buy price", "purchase price", "purchase rate", "dealer price", "bp"],
    active: true,
    displayOrder: 10,
    source: "core",
    align: "right",
    width: "110px"
  },
  {
    id: "costPrice",
    key: "cost_price",
    label: "Cost Price",
    datatype: "currency",
    required: true,
    aliases: ["cost price", "cost", "purchase rate", "landing cost", "landed cost", "landed cost price", "buy price", "net cost", "cp", "COST PRICE"],
    active: true,
    displayOrder: 11,
    source: "core",
    align: "right",
    width: "110px"
  },
  {
    id: "sellingPrice",
    key: "price",
    label: "Selling Price",
    datatype: "currency",
    required: true,
    aliases: ["selling price", "price", "sale price", "rate", "offer price", "sales price", "selling rate", "sale rate", "sp", "plate rate"],
    active: true,
    displayOrder: 12,
    source: "core",
    align: "right",
    width: "110px"
  },
  {
    id: "productTax",
    key: "gst_percentage",
    label: "GST Rate (%)",
    datatype: "select",
    required: true,
    validValues: ["STD_18", "GST_12", "GST_5", "EXEMPT", "18", "12", "5", "0"],
    aliases: ["product tax", "gst", "gst %", "tax rate", "gst percentage", "tax %", "vat", "tax", "product tax %", "tax percentage", "PRODUCT TAX"],
    active: true,
    displayOrder: 12,
    source: "core",
    width: "110px"
  },
  {
    id: "taxCategory",
    key: "tax_category",
    label: "Tax Category",
    datatype: "select",
    required: true,
    validValues: ["GOODS", "SERVICES"],
    aliases: ["tax category", "tax_category", "taxCategory", "tax_cat"],
    active: true,
    displayOrder: 12.5,
    source: "core",
    width: "120px"
  },
  {
    id: "hsnCode",
    key: "hsn_code",
    label: "HSN Code",
    datatype: "text",
    required: true,
    aliases: ["hsn", "hsn code", "hsn no", "hsn/sac", "sac", "HSN CODE", "HSN", "hsn sac"],
    active: true,
    displayOrder: 13,
    source: "core",
    width: "110px"
  },
  {
    id: "uom",
    key: "uom",
    label: "UOM",
    datatype: "select",
    required: false,
    validValues: ["Pcs", "Pair", "Box", "Set", "Kg", "Mtr"],
    aliases: ["uom", "unit", "unit of measure", "measure"],
    active: true,
    displayOrder: 14,
    source: "core",
    width: "90px"
  },
  {
    // IM-004: ARTICLE_STYLE_CODE is mandatory — never derived from SKU code.
    id: "style",
    key: "style_code",
    label: "Style / Article Code",
    datatype: "text",
    required: true,
    aliases: [
      "style", "style code", "article", "article no", "article/style",
      "article/style/model no.", "design no", "model",
      "ARTICLE_STYLE_CODE", "article style code", "style article code", "style/article code",
      "product style code", "product style", "product_style_code", "product_style",
      "style product code", "article code", "PRODUCT STYLE CODE"
    ],
    active: true,
    displayOrder: 15,
    source: "core",
    width: "120px"
  },
  {
    id: "vendorCode",
    key: "vendor_code",
    label: "Vendor Code",
    datatype: "text",
    required: false,
    aliases: ["vendor code", "vendor", "vendor id", "supplier code", "VENDOR_CODE", "supplier"],
    active: true,
    displayOrder: 16,
    source: "core",
    width: "120px"
  },
  {
    id: "merchandiseDepartment",
    key: "MERCHANDISE_DEPARTMENT",
    label: "Merchandise Department",
    datatype: "text",
    required: true,
    aliases: ["department", "dept", "division", "merchandise department", "MERCHANDISE_DEPARTMENT"],
    active: true,
    displayOrder: 17,
    source: "core",
    width: "140px"
  },
  {
    // v2.2 Field Notes: "MERCHANDISE CATEGORY" column values are PRODUCT_TYPE (CHAPPAL, SANDAL).
    // The backend routes this field to product_type on the Item row.
    id: "merchandiseCategory",
    key: "MERCHANDISE_CATEGORY",
    label: "Merchandise Category",
    datatype: "text",
    required: false,
    aliases: ["merchandise category", "MERCHANDISE CATEGORY", "MERCHANDISE_CATEGORY", "mc category"],
    active: true,
    displayOrder: 18,
    source: "core",
    width: "150px"
  },
  {
    // v2.2: First-class footwear attribute — mandatory per hardening directive
    id: "gender",
    key: "gender",
    label: "Gender",
    datatype: "text",
    required: true,
    aliases: ["gender", "target gender", "section", "GENDER", "Gndr"],
    active: true,
    displayOrder: 19,
    source: "core",
    width: "100px"
  },
  {
    // v2.2: First-class footwear attribute — mandatory per hardening directive
    id: "productType",
    key: "product_type",
    label: "Product Type",
    datatype: "text",
    required: true,
    aliases: ["product type", "product_type", "PRODUCT_TYPE", "Product_Type"],
    active: true,
    displayOrder: 20,
    source: "core",
    width: "120px"
  },
  {
    // v2.2: First-class footwear attribute — mandatory per hardening directive
    id: "heelType",
    key: "heel_type",
    label: "Heel Type",
    datatype: "text",
    required: true,
    aliases: ["heel type", "heel_type", "HEEL_TYPE", "Heel_Type", "heels", "heel", "HEELS"],
    active: true,
    displayOrder: 21,
    source: "core",
    width: "110px"
  },
  {
    // v2.2: First-class footwear attribute — mandatory per hardening directive
    id: "upperMaterial",
    key: "upper_material",
    label: "Upper Material",
    datatype: "text",
    required: true,
    aliases: ["upper material", "upper_material", "UPPER_MATERIAL", "Upper_Material", "shoe upper", "upper"],
    active: true,
    displayOrder: 22,
    source: "core",
    width: "130px"
  },
  {
    // v2.2: First-class footwear attribute — advisory
    id: "outsoleMaterial",
    key: "outsole_material",
    label: "Outsole Material",
    datatype: "text",
    required: false,
    aliases: ["outsole", "outsole material", "OUTSOLE_MATERIAL", "OUTSOLE", "sole", "sole material"],
    active: true,
    displayOrder: 23,
    source: "core",
    width: "130px"
  },
  {
    // v2.2: First-class footwear attribute — advisory
    id: "designAttribute",
    key: "design_attribute",
    label: "Design Attribute",
    datatype: "text",
    required: false,
    aliases: ["design attribute", "design_attribute", "DESIGN_ATTRIBUTE", "sub category", "sub-category"],
    active: true,
    displayOrder: 24,
    source: "core",
    width: "130px"
  },
  {
    // v2.2: First-class footwear attribute — advisory
    id: "collectionType",
    key: "collection_type",
    label: "Collection Type",
    datatype: "text",
    required: false,
    aliases: ["collection type", "collection_type", "COLLECTION_TYPE"],
    active: true,
    displayOrder: 25,
    source: "core",
    width: "130px"
  },
  {
    id: "purchaseClass",
    key: "purchase_class",
    label: "Purchase Class",
    datatype: "text",
    required: false,
    aliases: ["purchase class", "PURCHASE_CLASS", "purchase classification"],
    active: true,
    displayOrder: 26,
    source: "core",
    width: "120px"
  },
  {
    id: "itemDescription",
    key: "itemDescription",
    label: "Item Description",
    datatype: "text",
    required: false,
    aliases: ["item description", "description", "details"],
    active: true,
    displayOrder: 27,
    source: "core",
    width: "200px"
  },
  // Generic fallback slots for non-standard columns that don't map to any first-class field
  { id: "attr_a1", key: "a1", label: "Attribute 1 (A1)", datatype: "text", required: false, aliases: ["a1", "attr 1", "attribute 1", "attribute1"], active: true, displayOrder: 28, source: "core", width: "120px" },
  { id: "attr_a2", key: "a2", label: "Attribute 2 (A2)", datatype: "text", required: false, aliases: ["a2", "attr 2", "attribute 2", "attribute2"], active: true, displayOrder: 29, source: "core", width: "120px" },
  { id: "attr_a3", key: "a3", label: "Attribute 3 (A3)", datatype: "text", required: false, aliases: ["a3", "attr 3", "attribute 3", "attribute3"], active: true, displayOrder: 30, source: "core", width: "120px" }
];

/**
 * Resolves the complete unified item field catalog by merging Core Standard Fields
 * with active backend Dynamic Attribute Definitions.
 * Deactivated attributes (isEnabled: false) are filtered out automatically.
 */
export function resolveItemMasterCatalog(
  dynamicDefinitions: AttributeDefinition[] = []
): UnifiedItemField[] {
  const catalog: UnifiedItemField[] = [...CORE_STANDARD_ITEM_FIELDS];
  const existingKeySet = new Set(catalog.map(f => f.key.toLowerCase()));
  const existingIdSet = new Set(catalog.map(f => f.id.toLowerCase()));

  // Active dynamic attributes
  const activeDefinitions = dynamicDefinitions.filter(
    d => (d as any).isEnabled !== false && (d as any).is_enabled !== false
  );

  activeDefinitions.forEach((def, index) => {
    const cleanKey = def.name.toLowerCase().replace(/[^a-z0-9_]/g, "_");
    const fieldId = `dyn_attr_${cleanKey}`;

    // Deduplicate against core fields
    if (existingKeySet.has(cleanKey) || existingIdSet.has(cleanKey)) {
      return;
    }

    let datatype: UnifiedItemField["datatype"] = "text";
    if (def.dataType === "number") datatype = "number";
    else if (def.dataType === "select" || (def.validValues && def.validValues.length > 0)) datatype = "select";
    else if (def.dataType === "date") datatype = "date";

    const dynamicField: UnifiedItemField = {
      id: fieldId,
      key: cleanKey,
      label: def.label || def.name,
      datatype,
      required: Boolean(def.isMandatory),
      validValues: def.validValues || [],
      aliases: Array.from(new Set([
        def.label,
        def.name,
        cleanKey,
        def.label.toLowerCase(),
        def.name.toLowerCase()
      ])),
      active: true,
      displayOrder: (def as any).displayOrder ?? (100 + index),
      source: "dynamic",
      width: "130px",
      attributeId: def.id
    };

    catalog.push(dynamicField);
    existingKeySet.add(cleanKey);
    existingIdSet.add(fieldId);
  });

  return catalog;
}

/**
 * Converts the unified field catalog into ItemMasterFieldDefinitions for ItemEntryView
 */
export function getUnifiedItemMasterFields(
  dynamicDefinitions: AttributeDefinition[] = []
): ItemMasterFieldDefinition[] {
  const catalog = resolveItemMasterCatalog(dynamicDefinitions);

  return catalog.map(f => ({
    id: f.id,
    key: f.key,
    label: f.label,
    isMandatory: f.required,
    type: f.datatype,
    options: f.validValues,
    width: f.width || "120px",
    align: f.align,
    aliases: f.aliases,
    isDynamic: f.source === "dynamic",
    attributeId: f.attributeId
  }));
}

/**
 * Converts the unified field catalog into SmritiFieldDefinitions for HeaderMappingEngine
 */
export function getUnifiedHeaderMappingFields(
  dynamicDefinitions: AttributeDefinition[] = []
): SmritiFieldDefinition[] {
  const catalog = resolveItemMasterCatalog(dynamicDefinitions);
  const customAliasMap = getCustomAliases();
  const removedAliasMap = getRemovedAliases();

  return catalog.map(f => {
    const key = f.source === "dynamic" ? `attr_${f.key}` : f.key;
    const extraAliases = customAliasMap[key] || customAliasMap[f.key] || [];
    const removedForField = (removedAliasMap[key] || removedAliasMap[f.key] || []).map(r => r.toLowerCase().trim());
    const rawCombined = Array.from(new Set([...(f.aliases || []), ...extraAliases]));
    const activeAliases = rawCombined.filter(
      a => !removedForField.includes(a.toLowerCase().trim()) && !removedForField.includes(normalizeHeader(a))
    );

    return {
      key,
      label: f.label.toUpperCase(),
      required: f.required,
      aliases: activeAliases,
      description: f.source === "dynamic" ? `Dynamic Item Attribute: ${f.label}` : `Standard Field: ${f.label}`
    };
  });
}

/**
 * Serializes item attributes into canonical JSON structure for Product.attributes
 */
export function serializeProductAttributes(
  itemData: Record<string, any>,
  dynamicDefinitions: AttributeDefinition[] = []
): Record<string, any> {
  const activeDefinitions = dynamicDefinitions.filter(
    d => (d as any).isEnabled !== false && (d as any).is_enabled !== false
  );

  const attributesPayload: Record<string, any> = {
    ...(itemData.customFields || {}),
    ...(itemData.attributes || {})
  };

  // Extract canonical keys for dynamic attributes
  activeDefinitions.forEach(def => {
    const cleanKey = def.name.toLowerCase().replace(/[^a-z0-9_]/g, "_");
    const dynId = `dyn_attr_${cleanKey}`;

    let rawVal = 
      itemData[cleanKey] ?? 
      itemData[dynId] ?? 
      itemData[def.name] ?? 
      itemData[def.label] ??
      itemData.customFields?.[cleanKey] ?? 
      itemData.customFields?.[dynId] ??
      itemData.attributes?.[cleanKey] ??
      itemData.attributes?.[def.name];

    if ((rawVal === undefined || rawVal === null || String(rawVal).trim() === "") && (cleanKey === "style_no" || cleanKey === "style")) {
      rawVal = itemData.style ?? itemData.style_code ?? itemData.style_no ?? itemData.code;
    }
    if ((rawVal === undefined || rawVal === null || String(rawVal).trim() === "") && (cleanKey === "article_no" || cleanKey === "article")) {
      rawVal = itemData.article ?? itemData.article_no ?? itemData.style ?? itemData.style_code ?? itemData.code;
    }

    if (rawVal !== undefined && rawVal !== null && String(rawVal).trim() !== "") {
      attributesPayload[cleanKey] = String(rawVal).trim();
    }
  });

  // Standard inherited attributes
  const resolvedStyle = itemData.style || itemData.style_code || itemData.style_no || itemData.code;
  if (resolvedStyle) {
    attributesPayload.style = String(resolvedStyle).trim();
    attributesPayload.style_no = String(resolvedStyle).trim();
  }
  const resolvedArticle = itemData.article || itemData.article_no || itemData.style || itemData.style_code || itemData.code;
  if (resolvedArticle) {
    attributesPayload.article = String(resolvedArticle).trim();
    attributesPayload.article_no = String(resolvedArticle).trim();
  }
  if (itemData.brand) attributesPayload.brand = String(itemData.brand).trim();
  if (itemData.category) attributesPayload.category = String(itemData.category).trim();
  if (itemData.subCategory) attributesPayload.subCategory = String(itemData.subCategory).trim();
  if (itemData.size) attributesPayload.size = String(itemData.size).trim();
  if (itemData.colour || itemData.shade || itemData.color) {
    attributesPayload.color = String(itemData.colour || itemData.shade || itemData.color).trim();
  }
  if (itemData.uom) attributesPayload.uom = String(itemData.uom).trim();

  return attributesPayload;
}

const GLOBAL_COLUMN_ORDER_KEY = "smriti_global_attribute_column_order";
const GLOBAL_FIELD_VISIBILITY_KEY = "smriti_global_field_visibility";

/**
 * Saves the global visible fields list and column arrangement across the entire application
 */
export function saveGlobalFieldVisibility(visibleKeys: string[]): void {
  try {
    const normalizedKeys = Array.from(new Set(visibleKeys));
    localStorage.setItem(GLOBAL_FIELD_VISIBILITY_KEY, JSON.stringify(normalizedKeys));
    localStorage.setItem(GLOBAL_COLUMN_ORDER_KEY, JSON.stringify(normalizedKeys));
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("smriti_field_visibility_updated", { detail: { visibleKeys: normalizedKeys } }));
    }
    void persistGlobalFieldVisibility(normalizedKeys);
  } catch (err) {
    console.error("Failed to save global field visibility:", err);
  }
}

/** Hydrate the cached global ItemMaster order from the authenticated user's server preferences. */
export async function hydrateGlobalFieldVisibility(): Promise<string[] | null> {
  try {
    const response = await apiFetchV1<{ itemMaster?: { visibleFields?: unknown } }>('/layout/preferences');
    const fields = response?.itemMaster?.visibleFields;
    if (!Array.isArray(fields) || !fields.every(value => typeof value === 'string')) return getGlobalFieldVisibility();
    const visibleKeys = Array.from(new Set(fields));
    localStorage.setItem(GLOBAL_FIELD_VISIBILITY_KEY, JSON.stringify(visibleKeys));
    localStorage.setItem(GLOBAL_COLUMN_ORDER_KEY, JSON.stringify(visibleKeys));
    window.dispatchEvent(new CustomEvent("smriti_field_visibility_updated", { detail: { visibleKeys } }));
    return visibleKeys;
  } catch {
    return getGlobalFieldVisibility();
  }
}

/** Hydrate the shared company/role ItemMaster profile before the user profile/cache. */
export async function hydrateRoleGlobalFieldVisibility(role?: string | null): Promise<string[] | null> {
  try {
    const response = await apiFetchV1<{ visibleFields?: unknown }>("/layout/item-master-profile");
    const fields = response?.visibleFields;
    if (!Array.isArray(fields) || !fields.every(value => typeof value === "string") || fields.length === 0) {
      return hydrateGlobalFieldVisibility();
    }
    const visibleKeys = Array.from(new Set(fields));
    localStorage.setItem(GLOBAL_FIELD_VISIBILITY_KEY, JSON.stringify(visibleKeys));
    localStorage.setItem(GLOBAL_COLUMN_ORDER_KEY, JSON.stringify(visibleKeys));
    window.dispatchEvent(new CustomEvent("smriti_field_visibility_updated", { detail: { visibleKeys, role } }));
    return visibleKeys;
  } catch {
    return hydrateGlobalFieldVisibility();
  }
}

/** Persist global ItemMaster order/visibility for the authenticated user. */
export async function persistGlobalFieldVisibility(visibleKeys: string[]): Promise<void> {
  try {
    await apiFetchV1('/layout/preferences', {
      method: 'POST',
      body: JSON.stringify({
        itemMaster: {
          visibleFields: Array.from(new Set(visibleKeys)),
          updatedAt: new Date().toISOString(),
        },
      }),
    });
  } catch (error) {
    console.warn('[FieldCatalog] Server preference persistence unavailable:', error);
  }
}

/** Persist the active company/role ItemMaster profile when the operator is authorized. */
export async function persistRoleGlobalFieldVisibility(visibleKeys: string[], role?: string | null): Promise<void> {
  try {
    await apiFetchV1("/layout/item-master-profile", {
      method: "POST",
      body: JSON.stringify({ visibleFields: Array.from(new Set(visibleKeys)), role: role || undefined }),
    });
  } catch (error) {
    console.warn("[FieldCatalog] Role profile persistence unavailable:", error);
  }
}

/**
 * Saves the custom arrangement of columns & attributes for all screens and reports
 */
export function saveGlobalColumnOrder(orderedKeys: string[]): void {
  saveGlobalFieldVisibility(orderedKeys);
}

/**
 * Retrieves the saved global visible fields list
 */
export function getGlobalFieldVisibility(): string[] | null {
  try {
    const raw = localStorage.getItem(GLOBAL_FIELD_VISIBILITY_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Retrieves the saved custom arrangement of columns & attributes
 */
export function getGlobalColumnOrder(): string[] | null {
  return getGlobalFieldVisibility();
}

/**
 * Checks if a specific field key is globally visible across all screens and reports
 */
export function isFieldGloballyVisible(fieldKey: string): boolean {
  const visible = getGlobalFieldVisibility();
  if (!visible || visible.length === 0) return true;
  return visible.includes(fieldKey);
}

/**
 * Returns all active catalog fields strictly filtered and sorted according to the saved global visibility and arrangement
 */
export function getOrderedFields(
  dynamicDefinitions: AttributeDefinition[] = []
): UnifiedItemField[] {
  const fields = resolveItemMasterCatalog(dynamicDefinitions);
  const savedVisible = getGlobalFieldVisibility();

  if (!savedVisible || savedVisible.length === 0) {
    return fields.sort((a, b) => a.displayOrder - b.displayOrder);
  }

  const orderMap = new Map<string, number>();
  savedVisible.forEach((key, index) => orderMap.set(key, index));

  // Filter out any field that has been deselected, then sort by the saved order
  return fields
    .filter(f => orderMap.has(f.key))
    .sort((a, b) => {
      const posA = orderMap.get(a.key) as number;
      const posB = orderMap.get(b.key) as number;
      return posA - posB;
    });
}

/**
 * Alias for getOrderedFields ensuring total global visibility enforcement
 */
export function getGloballyVisibleFields(
  dynamicDefinitions: AttributeDefinition[] = []
): UnifiedItemField[] {
  return getOrderedFields(dynamicDefinitions);
}
