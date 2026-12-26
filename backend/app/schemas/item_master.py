"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.82.0
Created      : 2026-08-25
Modified     : 2026-10-15
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from typing import List, Optional, Dict, Any
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class ItemBarcodeItem(BaseModel):
    id: Optional[str] = None
    variant_id: Optional[str] = None
    barcode: str
    barcode_type: str = "EAN13"
    classification_code: Optional[str] = None
    source: Optional[str] = None
    encoding_standard: Optional[str] = None
    is_primary: bool = False
    is_active: bool = True
    is_tax_inclusive: Optional[bool] = None


class ItemVariantItem(BaseModel):
    id: Optional[str] = None
    variant_sku: Optional[str] = None
    variant_name: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    attributes_json: Dict[str, Any] = Field(default_factory=dict)
    mrp: float = 0.0
    selling_price: float = 0.0
    cost_price: Optional[float] = 0.0
    cost_code: Optional[str] = None
    cost_masked: bool = False
    tax_rate: Optional[float] = None
    is_active: bool = True
    barcodes: List[ItemBarcodeItem] = Field(default_factory=list)


class ItemBatchItem(BaseModel):
    id: Optional[str] = None
    variant_id: Optional[str] = None
    batch_number: str
    mfg_date: Optional[str] = None
    exp_date: Optional[str] = None
    mrp: float = 0.0
    cost_price: Optional[float] = 0.0
    cost_code: Optional[str] = None
    cost_masked: bool = False
    is_active: bool = True


class ItemSerialItem(BaseModel):
    id: Optional[str] = None
    variant_id: Optional[str] = None
    serial_number: str
    status: str = "AVAILABLE"
    warehouse_id: Optional[str] = None


class ItemLocationItem(BaseModel):
    id: Optional[str] = None
    warehouse_id: str
    location_bin: Optional[str] = None
    min_reorder_level: float = 0.0
    max_capacity: float = 0.0
    reorder_quantity: float = 0.0


class ItemCreateRequest(BaseModel):
    item_code: Optional[str] = None
    item_name: str
    item_type: str = "FINISHED_GOOD"
    category: str
    category_code: Optional[str] = None
    department: Optional[str] = None
    brand: Optional[str] = None
    style_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    vendor_code: Optional[str] = None
    hsn_code: Optional[str] = "0000"
    tax_rate: float = 5.0

    @field_validator("tax_rate", mode="before")
    @classmethod
    def validate_create_tax_rate(cls, v: Any) -> float:
        if v is None or (isinstance(v, str) and not v.strip()):
            return 5.0
        val = float(str(v).strip().rstrip("%").strip())
        if val < 0 or val > 100:
            raise ValueError("GST Tax Rate must be between 0 and 100.")
        return val
    primary_uom: str = "PCS"
    mrp: float = 0.0
    selling_price: float = 0.0
    cost_price: Optional[float] = 0.0
    cost_code: Optional[str] = None
    cost_masked: bool = False
    buying_price: Optional[float] = None
    # v2.2: LANDED_COST_PRICE is the canonical business name for cost_price
    landed_cost_price: Optional[float] = None
    # v2.2: first-class field (was least_saleable_qty in model; v2.2 spells it "salable")
    least_salable_qty: float = 1.0
    is_batch_tracked: bool = False
    is_serial_tracked: bool = False
    is_favorite: bool = False
    primary_image_url: Optional[str] = None
    tags: List[str] = Field(default_factory=list)
    attributes_json: Dict[str, Any] = Field(default_factory=dict)

    # ── v2.2 Promoted Attribute Fields ─────────────────────────────────────────
    gender: Optional[str] = None                # GENDER          (Col O) — System Master Lookup
    purchase_class: Optional[str] = None        # PURCHASE_CLASS  (Col P)
    product_type: Optional[str] = None          # PRODUCT_TYPE    (Col T) — System Master Lookup
    design_attribute: Optional[str] = None      # DESIGN_ATTRIBUTE(Col U) — System Master Lookup
    heel_type: Optional[str] = None             # HEEL_TYPE       (Col V) — System Master Lookup
    upper_material: Optional[str] = None        # UPPER_MATERIAL  (Col W) — System Master Lookup
    outsole_material: Optional[str] = None      # OUTSOLE_MATERIAL(Col X)
    collection_type: Optional[str] = None       # COLLECTION_TYPE (Col D)

    # ── v2.2 Business Logic Flags (IM-008 / IM-009) ────────────────────────────
    is_inventory_yn: bool = True                # IS_INVENTORY_YN (Col AE)
    is_billable_yn: bool = True                 # IS_BILLABLE_YN  (Col AF)
    is_service_yn: bool = False                 # IS_SERVICE_YN   (Col AG)

    auto_generate_article_number: bool = False  # Optional auto-numbering via document_series
    supplier: Optional[Dict[str, Any]] = None   # Optional Article-level vendor_product_assignment

    variants: List[ItemVariantItem] = Field(default_factory=list)
    barcodes: List[ItemBarcodeItem] = Field(default_factory=list)
    batches: List[ItemBatchItem] = Field(default_factory=list)
    locations: List[ItemLocationItem] = Field(default_factory=list)

    @model_validator(mode="before")
    @classmethod
    def resolve_aliases_and_rules(cls, data: Any) -> Any:
        if isinstance(data, dict):
            # ARTICLE_STYLE_CODE alias resolution
            if not data.get("style_code"):
                alias_val = (
                    data.get("styleCode")
                    or data.get("style")
                    or data.get("stylecode")
                    or data.get("article")
                    or data.get("article_no")
                    or data.get("style_article")
                )
                if alias_val is not None:
                    data["style_code"] = alias_val

            # LANDED_COST_PRICE alias: populate cost_price if not already set
            if data.get("landed_cost_price") and not data.get("cost_price"):
                data["cost_price"] = data["landed_cost_price"]

            # IM-009: Service items cannot be inventory-tracked
            if data.get("is_service_yn") is True:
                data["is_inventory_yn"] = False
        return data


class ItemUpdateRequest(BaseModel):
    item_name: Optional[str] = None
    category: Optional[str] = None
    department: Optional[str] = None
    brand: Optional[str] = None
    style_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    vendor_code: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: Optional[float] = None
    primary_uom: Optional[str] = None
    mrp: Optional[float] = None

    @field_validator("tax_rate", mode="before")
    @classmethod
    def validate_update_tax_rate(cls, v: Any) -> Optional[float]:
        if v is None:
            return None
        if isinstance(v, str) and not v.strip():
            raise ValueError("GST Tax Rate cannot be blank.")
        val = float(str(v).strip().rstrip("%").strip())
        if val < 0 or val > 100:
            raise ValueError("GST Tax Rate must be between 0 and 100.")
        return val
    selling_price: Optional[float] = None
    cost_price: Optional[float] = None
    cost_code: Optional[str] = None
    cost_masked: bool = False
    landed_cost_price: Optional[float] = None   # v2.2 alias for cost_price
    status: Optional[str] = None
    is_favorite: Optional[bool] = None
    tags: Optional[List[str]] = None
    attributes_json: Optional[Dict[str, Any]] = None

    # ── v2.2 Promoted Attribute Fields ─────────────────────────────────────────
    gender: Optional[str] = None
    purchase_class: Optional[str] = None
    product_type: Optional[str] = None
    design_attribute: Optional[str] = None
    heel_type: Optional[str] = None
    upper_material: Optional[str] = None
    outsole_material: Optional[str] = None
    collection_type: Optional[str] = None

    # ── v2.2 Business Logic Flags ──────────────────────────────────────────────
    is_inventory_yn: Optional[bool] = None
    is_billable_yn: Optional[bool] = None
    is_service_yn: Optional[bool] = None

    @model_validator(mode="before")
    @classmethod
    def resolve_aliases_and_rules(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if not data.get("style_code"):
                alias_val = (
                    data.get("styleCode")
                    or data.get("style")
                    or data.get("stylecode")
                    or data.get("article")
                    or data.get("article_no")
                    or data.get("style_article")
                )
                if alias_val is not None:
                    data["style_code"] = alias_val
            if data.get("landed_cost_price") and not data.get("cost_price"):
                data["cost_price"] = data["landed_cost_price"]
            # IM-009: Service items cannot be inventory-tracked
            if data.get("is_service_yn") is True:
                data["is_inventory_yn"] = False
        return data


class ItemTaxonomyUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    category: Optional[str] = None
    product_type: Optional[str] = None

    @model_validator(mode="before")
    @classmethod
    def normalize_values(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data

        normalized = dict(data)
        for field in ("category", "product_type"):
            if field not in normalized:
                continue
            value = normalized[field]
            if value is None:
                raise ValueError(f"{field} cannot be null.")
            if not isinstance(value, str) or not value.strip():
                raise ValueError(f"{field} cannot be blank.")
            normalized[field] = value.strip()
        return normalized

    @model_validator(mode="after")
    def require_taxonomy_field(self) -> "ItemTaxonomyUpdateRequest":
        if not self.model_fields_set:
            raise ValueError("At least one taxonomy field must be provided.")
        return self


class ItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    identity_code: Optional[str] = None
    item_code: str
    item_name: str
    item_type: str = "FINISHED_GOOD"
    category: Optional[str] = "GENERAL"
    category_code: Optional[str] = None
    department: Optional[str] = None
    brand: Optional[str] = None
    style_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    vendor_code: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: Optional[float] = 5.0
    primary_uom: Optional[str] = "PCS"
    mrp: Optional[float] = 0.0
    selling_price: Optional[float] = 0.0
    cost_price: Optional[float] = 0.0
    cost_code: Optional[str] = None
    cost_masked: bool = False
    least_saleable_qty: Optional[float] = 1.0
    is_batch_tracked: bool = False
    is_serial_tracked: bool = False
    status: str = "ACTIVE"

    # ── v2.2 Promoted Attribute Fields ─────────────────────────────────────────
    gender: Optional[str] = None
    purchase_class: Optional[str] = None
    product_type: Optional[str] = None
    design_attribute: Optional[str] = None
    heel_type: Optional[str] = None
    upper_material: Optional[str] = None
    outsole_material: Optional[str] = None
    collection_type: Optional[str] = None

    # ── v2.2 Business Logic Flags ──────────────────────────────────────────────
    is_inventory_yn: bool = True
    is_billable_yn: bool = True
    is_service_yn: bool = False

    # ── v2.2 Workflow Validation ───────────────────────────────────────────────
    validation_status: Optional[str] = None
    validation_message: Optional[str] = None

    variants: List[ItemVariantItem] = Field(default_factory=list)
    barcodes: List[ItemBarcodeItem] = Field(default_factory=list)
    batches: List[ItemBatchItem] = Field(default_factory=list)
    locations: List[ItemLocationItem] = Field(default_factory=list)


class MatrixVariantDimension(BaseModel):
    dimension_name: str  # "size", "color"
    values: List[str]  # ["S", "M", "L"]


class MatrixVariantGenRequest(BaseModel):
    dimensions: List[MatrixVariantDimension]
    base_mrp: Optional[float] = None
    base_selling_price: Optional[float] = None
    base_cost_price: Optional[float] = None
    auto_generate_barcodes: bool = Field(
        default=False,
        description=(
            "Barcode generation is disabled during matrix creation. Assign a supplier barcode "
            "or generate an internal Code 128 through the confirmed purchase-order workflow."
        ),
    )


class ItemResolutionResponse(BaseModel):
    matched_by: str  # BARCODE, VARIANT_SKU, BUYER_CODE, ITEM_CODE, SERIAL
    item_id: str
    product_id: Optional[str] = None
    item_code: str
    item_name: str
    variant_id: Optional[str] = None
    variant_sku: Optional[str] = None
    barcode: Optional[str] = None
    serial_number: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: Optional[float] = 0.00
    mrp: Optional[float] = 0.00
    selling_price: Optional[float] = 0.00
    cost_price: Optional[float] = 0.00
    cost_code: Optional[str] = None
    cost_masked: bool = False
    primary_uom: Optional[str] = None
    least_saleable_qty: Optional[float] = 1.0000
    category: Optional[str] = None
    brand: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    attributes_json: Optional[Dict[str, Any]] = None
    customer_article: Optional[str] = None
    contract_rate: Optional[float] = None
    contract_discount_pct: Optional[float] = None
    customer_style_description: Optional[str] = None
    effective_price: Optional[float] = None
    currency: Optional[str] = "INR"
    tax_treatment: Optional[str] = "TAXABLE_EXCLUSIVE"
    tax_amount: Optional[float] = 0.00
    effective_price_inclusive: Optional[float] = 0.00
    physical_on_hand: Optional[float] = 0.00
    in_transit_qty: Optional[float] = 0.00
    reserved_qty: Optional[float] = 0.00
    committed_qty: Optional[float] = 0.00
    quarantine_qty: Optional[float] = 0.00
    available_to_promise: Optional[float] = 0.00
    inventory: Optional[Dict[str, Any]] = None
    pricing_audit: Optional[Dict[str, Any]] = None


class LegacyProductAdapterResponse(BaseModel):
    id: str
    sku: str
    name: str
    category: str
    brand: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: float
    price: float
    cost: float
    mrp: float
    uom: str
    is_active: bool


# ── SMRITI Item Master Domain-Driven Schemas (Standard v2.2) ──────────────────

class ItemStyleCreateRequest(BaseModel):
    style_code: str
    style_name: str
    item_type: str = "FINISHED_GOOD"
    category: str = "GENERAL"
    category_code: Optional[str] = None
    department: Optional[str] = None
    brand: Optional[str] = None
    vendor_code: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: Optional[float] = None
    primary_uom: str = "PRS"

    @field_validator("tax_rate", mode="before")
    @classmethod
    def validate_style_tax_rate(cls, v: Any) -> Optional[float]:
        if v is None:
            return None
        if isinstance(v, str) and not v.strip():
            return 5.0
        val = float(str(v).strip().rstrip("%").strip())
        if val < 0 or val > 100:
            raise ValueError("GST Tax Rate must be between 0 and 100.")
        return val
    least_saleable_qty: float = 1.0
    gender: Optional[str] = None
    product_type: Optional[str] = None
    design_attribute: Optional[str] = None
    heel_type: Optional[str] = None
    upper_material: Optional[str] = None
    outsole_material: Optional[str] = None
    collection_type: Optional[str] = None
    is_inventory_yn: bool = True
    is_billable_yn: bool = True
    is_service_yn: bool = False
    allow_barcode_print: Optional[bool] = None
    attributes_json: Dict[str, Any] = Field(default_factory=dict)
    tags: List[str] = Field(default_factory=list)


class ItemStyleUpdateRequest(BaseModel):
    style_name: Optional[str] = None
    category: Optional[str] = None
    department: Optional[str] = None
    brand: Optional[str] = None
    vendor_code: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: Optional[float] = None
    primary_uom: Optional[str] = None
    gender: Optional[str] = None

    @field_validator("tax_rate", mode="before")
    @classmethod
    def validate_style_update_tax_rate(cls, v: Any) -> Optional[float]:
        if v is None:
            return None
        if isinstance(v, str) and not v.strip():
            raise ValueError("GST Tax Rate cannot be blank.")
        val = float(str(v).strip().rstrip("%").strip())
        if val < 0 or val > 100:
            raise ValueError("GST Tax Rate must be between 0 and 100.")
        return val
    product_type: Optional[str] = None
    heel_type: Optional[str] = None
    upper_material: Optional[str] = None
    outsole_material: Optional[str] = None
    collection_type: Optional[str] = None
    allow_barcode_print: Optional[bool] = None
    status: Optional[str] = None


class ItemStyleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    style_code: str = Field(alias="item_code")
    style_name: str = Field(alias="item_name")
    item_type: str = "FINISHED_GOOD"
    category: Optional[str] = None
    department: Optional[str] = None
    brand: Optional[str] = None
    vendor_code: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: float = 18.0
    primary_uom: Optional[str] = "PRS"
    gender: Optional[str] = None
    product_type: Optional[str] = None
    heel_type: Optional[str] = None
    upper_material: Optional[str] = None
    outsole_material: Optional[str] = None
    collection_type: Optional[str] = None
    status: str = "ACTIVE"
    is_inventory_yn: bool = True
    is_billable_yn: bool = True
    is_service_yn: bool = False
    allow_barcode_print: Optional[bool] = None
    variant_count: Optional[int] = 0
    barcode_count: Optional[int] = 0


class ItemUOMSettingSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    stock_uom_id: str
    stock_uom_code: Optional[str] = None
    sales_uom_id: Optional[str] = None
    sales_uom_code: Optional[str] = None
    purchase_uom_id: Optional[str] = None
    purchase_uom_code: Optional[str] = None
    conversion_factor: float = 1.0


class ItemPriceSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    cost_price: Optional[float] = 0.0
    selling_price: Optional[float] = 0.0
    mrp: Optional[float] = 0.0
    dealer_price: Optional[float] = None
    wholesale_price: Optional[float] = None
    minimum_selling_price: Optional[float] = None
    maximum_discount_percent: Optional[float] = 0.0
    currency: str = "INR"
    effective_from: Optional[str] = None
    effective_to: Optional[str] = None
    is_active: bool = True


class ItemTaxProfileSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    hsn_sac_code: Optional[str] = None
    tax_category: Optional[str] = None
    gst_rate: Optional[float] = None
    tax_inclusive: bool = True
    sales_tax_rate: Optional[float] = None
    purchase_tax_rate: Optional[float] = None
    tax_exempt: bool = False


class ItemSupplierSettingSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    preferred_supplier_id: Optional[str] = None
    preferred_supplier_name: Optional[str] = None
    supplier_item_code: Optional[str] = None
    purchase_uom_id: Optional[str] = None
    purchase_uom_code: Optional[str] = None
    minimum_purchase_qty: Optional[float] = 1.0
    purchase_cost: Optional[float] = None
    last_purchase_price: Optional[float] = None
    purchase_lead_time: Optional[int] = 0
    is_active: bool = True


class ItemSalesSettingSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    sales_uom_id: Optional[str] = None
    sales_uom_code: Optional[str] = None
    selling_price: Optional[float] = 0.0
    mrp: Optional[float] = 0.0
    wholesale_price: Optional[float] = None
    minimum_selling_price: Optional[float] = None
    maximum_discount_percent: Optional[float] = 0.0
    allow_discount: bool = True
    billable: bool = True


class ItemInventoryPolicySchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    minimum_stock: float = 0.0
    reorder_level: float = 0.0
    reorder_quantity: float = 0.0
    maximum_stock: float = 0.0
    safety_stock: float = 0.0
    lead_time: int = 0
    preferred_supplier_id: Optional[str] = None


class ItemReadinessResponse(BaseModel):
    status: str
    ready_for_sale: bool
    blocking_reasons: List[Dict[str, str]] = Field(default_factory=list)


class ItemVariantCreateRequest(BaseModel):
    style_id: str
    color: str
    size: str
    variant_sku: Optional[str] = None  # Auto-generated if omitted: {style_code}-{color}-{size}
    variant_name: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: Optional[float] = None
    attributes_json: Dict[str, Any] = Field(default_factory=dict)
    # Commercial price point
    mrp: Optional[float] = None
    selling_price: Optional[float] = None
    cost_price: Optional[float] = None
    cost_code: Optional[str] = None
    cost_masked: bool = False
    primary_barcode: Optional[str] = None
    primary_barcode_classification: Optional[str] = None
    barcodes: List[ItemBarcodeItem] = Field(default_factory=list)
    # Phase 2 domain extensions
    uom: Optional[Dict[str, Any]] = None
    pricing: Optional[Dict[str, Any]] = None
    tax: Optional[Dict[str, Any]] = None
    purchasing: Optional[Dict[str, Any]] = None
    sales: Optional[Dict[str, Any]] = None
    inventory_policy: Optional[Dict[str, Any]] = None
    allow_barcode_print: Optional[bool] = None


class ItemVariantResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    style_id: str = Field(alias="item_id")
    variant_sku: str
    variant_name: str
    color: Optional[str] = None
    size: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: Optional[float] = None
    mrp: Optional[float] = None

    @field_validator("tax_rate", mode="before")
    @classmethod
    def validate_variant_update_tax_rate(cls, v: Any) -> Optional[float]:
        if v is None:
            return None
        if isinstance(v, str) and not v.strip():
            raise ValueError("GST Tax Rate cannot be blank.")
        val = float(str(v).strip().rstrip("%").strip())
        if val < 0 or val > 100:
            raise ValueError("GST Tax Rate must be between 0 and 100.")
        return val
    selling_price: Optional[float] = None
    cost_price: Optional[float] = None
    cost_code: Optional[str] = None
    cost_masked: bool = False
    allow_barcode_print: Optional[bool] = None
    is_active: bool = True
    attributes_json: Dict[str, Any] = Field(default_factory=dict)
    gs1_barcode: Optional[str] = None
    barcodes: List[ItemBarcodeItem] = Field(default_factory=list)
    # Phase 2 domain extensions
    uom: Optional[ItemUOMSettingSchema] = None
    pricing: Optional[ItemPriceSchema] = None
    tax: Optional[ItemTaxProfileSchema] = None
    purchasing: Optional[ItemSupplierSettingSchema] = None
    sales: Optional[ItemSalesSettingSchema] = None
    inventory_policy: Optional[ItemInventoryPolicySchema] = None
    readiness: Optional[ItemReadinessResponse] = None


class ItemVariantUpdateRequest(BaseModel):
    color: Optional[str] = None
    size: Optional[str] = None
    variant_sku: Optional[str] = None
    variant_name: Optional[str] = None
    hsn_code: Optional[str] = None
    tax_rate: Optional[float] = None
    mrp: Optional[float] = None

    @field_validator("tax_rate", mode="before")
    @classmethod
    def validate_variant_update_tax_rate(cls, v: Any) -> Optional[float]:
        if v is None:
            return None
        if isinstance(v, str) and not v.strip():
            raise ValueError("GST Tax Rate cannot be blank.")
        val = float(str(v).strip().rstrip("%").strip())
        if val < 0 or val > 100:
            raise ValueError("GST Tax Rate must be between 0 and 100.")
        return val
    selling_price: Optional[float] = None
    cost_price: Optional[float] = None
    cost_code: Optional[str] = None
    cost_masked: bool = False
    primary_barcode: Optional[str] = None
    primary_barcode_classification: Optional[str] = None
    secondary_barcodes: Optional[List[str]] = None
    allow_barcode_print: Optional[bool] = None
    is_active: Optional[bool] = None
    attributes_json: Optional[Dict[str, Any]] = None


class ItemVariantDeletionStatusResponse(BaseModel):
    variant_id: str
    variant_sku: str
    is_active: bool
    can_hard_delete: bool
    transaction_count: int
    blocking_reasons: List[str] = Field(default_factory=list)
    recommendation: str


class ItemVariantHardDeleteResponse(BaseModel):
    success: bool
    variant_id: str
    released_sku: str
    released_barcodes: List[str] = Field(default_factory=list)
    parent_style_deleted: bool = False
    message: str


class ItemBarcodeCreateRequest(BaseModel):
    variant_id: str
    barcode: str
    barcode_type: str = "EAN13"
    classification_code: Optional[str] = None
    barcode_purpose: str = "RETAIL"
    source: Optional[str] = None
    encoding_standard: Optional[str] = None
    is_primary: bool = False
    allow_barcode_print: Optional[bool] = None
    allow_non_gs1_print: bool = False
    is_tax_inclusive: Optional[bool] = True
    least_saleable_qty: float = 1.0
    price_book_entry_id: Optional[str] = None
    # Optional commercial price points
    mrp: Optional[float] = None
    selling_price: Optional[float] = None


class ItemBarcodePrintPermissionRequest(BaseModel):
    allow_barcode_print: Optional[bool] = Field(
        default=None,
        description="Tri-state: None = Inherit from SKU/Style/Category/System default, True ('Yes') = Print, False ('No') = Block.",
    )
    allow_non_gs1_print: Optional[bool] = Field(
        default=None,
        description="Backward-compatible alias for allow_barcode_print when explicitly passed.",
    )


class ItemBarcodeReclassifyRequest(BaseModel):
    classification_code: str = Field(
        ...,
        min_length=1,
        description="Target barcode classification (strict one-way promotion to GS1).",
    )
    reason: Optional[str] = Field(
        default=None,
        max_length=500,
        description="Optional audit reason for reclassification.",
    )
    promote_to_primary: bool = Field(
        default=True,
        description="When promoting to GS1 on an assigned variant, automatically promote it to primary.",
    )


class ItemBarcodeBulkReclassifyPreviewRequest(BaseModel):
    barcodes: List[str] = Field(
        default_factory=list,
        description="Barcode strings pasted from Excel/CSV for bulk GS1 reclassification validation.",
    )
    classification_code: str = Field(
        default="GS1",
        min_length=1,
        description="Target classification (strict one-way promotion to GS1).",
    )


class ItemBarcodeBulkReclassifyPreviewRow(BaseModel):
    barcode: str
    barcode_id: Optional[str] = None
    variant_id: Optional[str] = None
    variant_sku: Optional[str] = None
    item_name: Optional[str] = None
    current_classification: Optional[str] = None
    assignment_status: Optional[str] = None
    is_primary: bool = False
    stock_qty: float = 0.0
    can_delete: bool = True
    current_allow_print: Optional[bool] = None
    projected_allow_print: Optional[bool] = None
    print_effect: Optional[str] = None
    state: str
    message: str
    conflicting_gs1_barcode: Optional[str] = None


class ItemBarcodeBulkReclassifyPreviewResponse(BaseModel):
    total_submitted: int
    unique_count: int
    duplicate_count: int
    ready_count: int
    already_gs1_count: int
    blocked_count: int
    rows: List[ItemBarcodeBulkReclassifyPreviewRow] = Field(default_factory=list)


class ItemBarcodeBulkReclassifyCommitRequest(BaseModel):
    barcodes: List[str] = Field(..., min_length=1)
    classification_code: str = Field(default="GS1", min_length=1)
    reason: str = Field(
        ...,
        min_length=3,
        max_length=500,
        description="Mandatory audit reason for bulk GS1 barcode reclassification.",
    )
    promote_to_primary: bool = Field(default=True)


class ItemBarcodeBulkReclassifyCommitResponse(BaseModel):
    promoted_count: int
    skipped_already_gs1_count: int
    blocked_count: int
    promoted_barcodes: List[str] = Field(default_factory=list)
    rows: List[ItemBarcodeBulkReclassifyPreviewRow] = Field(default_factory=list)


class ItemCategoryPrintPermissionRequest(BaseModel):
    category: str = Field(..., min_length=1, description="Category code or name in master_values.")
    allow_barcode_print: Optional[bool] = Field(
        default=None,
        description="Tri-state: None = Inherit from System default, True ('Yes') = Print, False ('No') = Block.",
    )


class ItemBarcodeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, populate_by_name=True)

    id: str
    style_id: Optional[str] = Field(None, alias="item_id")
    variant_id: Optional[str] = None
    barcode: str
    barcode_type: str = "EAN13"
    classification_code: Optional[str] = None
    barcode_purpose: str = "RETAIL"
    source: Optional[str] = None
    encoding_standard: Optional[str] = None
    is_primary: bool = False
    allow_barcode_print: Optional[bool] = None
    allow_non_gs1_print: bool = False
    allow_print: bool = False
    resolved_print_source: str = "SYSTEM_DEFAULT"
    is_active: bool = True
    is_tax_inclusive: Optional[bool] = None
    least_saleable_qty: Optional[float] = 1.0
    price_book_entry_id: Optional[str] = None
    status: str = "ASSIGNED"
    can_delete: bool = True
    delete_blocked_reason: Optional[str] = None


class ItemLookupsResponse(BaseModel):
    dimensions: Dict[str, List[Dict[str, Any]]]


class BulkGstUpdateRequest(BaseModel):
    mode: str = Field(
        default="AUTO_FIX_MISSING_ZERO",
        description="AUTO_FIX_MISSING_ZERO | SET_EXPLICIT",
    )
    target_gst_rate: Optional[float] = Field(
        default=None,
        description="Explicit GST percentage (0, 5, 18, 40) when mode is SET_EXPLICIT.",
    )
    use_price_slab: bool = Field(
        default=True,
        description="When auto-fixing, apply 5% for price <= Rs.2,500 and 18% for > Rs.2,500.",
    )
    include_retired_12: bool = Field(
        default=False,
        description="Also remediate legacy retired 12% slab items during AUTO_FIX_MISSING_ZERO.",
    )
    product_ids: Optional[List[str]] = Field(
        default=None,
        description="Optional list of product IDs to update; required for SET_EXPLICIT.",
    )


class BulkGstUpdateResponse(BaseModel):
    mode: str
    items_updated: int
    variants_updated: int
    products_updated: int
    tax_profiles_updated: int
    skipped_quarantine: int
    rate_breakdown: Dict[str, int] = Field(default_factory=dict)
