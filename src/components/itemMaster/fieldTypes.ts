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
 * Capability    : @SmritiCapability(entity="item", capability="item.catalog", role="ADAPTER", canonicalOwner="src/components/itemMaster/ItemMasterWs.tsx")
 */

export interface ItemMasterFieldDefinition {
  id: string;
  key: string;
  label: string;
  isMandatory: boolean;
  type: "text" | "number" | "select" | "currency" | "date";
  defaultValue?: string | number;
  width?: string;
  align?: "left" | "right" | "center";
  options?: string[];
  aliases?: string[];
  isDynamic?: boolean;
  attributeId?: string;
}

export interface ItemMasterCommonFieldValues {
  brand: string;
  category: string;
  subCategory: string;
  taxRate: string;
  supplier: string;
  season: string;
  status: "active" | "inactive";
  department: string;
  merchandiseCategory: string;
  hsnCode?: string; // optional -- used as fallback in ItemEntryView line entry
}

export interface ItemMasterGridRow {
  id: string;
  stockNo: string;
  barcode: string;
  product: string;
  brand: string;
  style: string;
  shade: string;
  size: string;
  itemDescription: string;
  mrp: string;
  sellingPrice: string;
  dealerPrice: string;
  costPrice: string;
  productTax: string;
  hsnCode: string;
  uom: string;
  customFields?: Record<string, string>;
  attributes?: Record<string, string>;
  isNewRow?: boolean;
  [key: string]: any;
}

export type ItemMasterActiveSubTab = "view" | "details";
