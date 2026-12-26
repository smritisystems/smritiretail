"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.16.0
Created      : 2026-07-11
Modified     : 2026-07-13
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
"""

import re
from typing import List, Optional, Dict, Any
from datetime import date, datetime
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator, ValidationInfo


class ProductBase(BaseModel):
    variant_id: Optional[int] = None
    code: str = Field(..., max_length=50, description="Stock No / SKU")
    name: str = Field(..., max_length=255, description="Product Name / Title")
    price: Decimal = Field(..., ge=0, description="Selling Price")
    stock: int = 0
    category: str = Field(default="Footwear", max_length=100)
    is_favorite: Optional[bool] = False
    barcode: Optional[str] = Field(None, max_length=100, description="Optional barcode")
    secondary_barcodes: Optional[List[str]] = Field(default_factory=list)
    brand: Optional[str] = Field(None, max_length=100)
    vendor_code: Optional[str] = Field(None, max_length=100)
    color: Optional[str] = Field(None, max_length=50)
    size: Optional[str] = Field(None, max_length=50)
    mrp: Decimal = Field(..., ge=0, description="MRP")
    gst_percentage: Decimal = Field(..., ge=0, description="GST Tax Rate (%)")
    cess_rate: Optional[Decimal] = Field(Decimal("0.00"), ge=0, le=100, description="Compensation Cess Rate (%)")
    tax_inclusive: Optional[bool] = Field(True, description="True = Tax-Inclusive MRP, False = Tax-Exclusive Base Rate")
    purchase_tax_rate: Optional[Decimal] = Field(None, ge=0, le=100, description="Purchase Input GST Rate (%)")
    itc_eligibility: Optional[str] = Field("ELIGIBLE", max_length=30, description="ITC Eligibility Status")
    tax_exempt: Optional[bool] = Field(False, description="Exempt from GST")
    style_code: Optional[str] = Field(None, max_length=100)
    buying_price: Optional[Decimal] = None
    cost_price: Optional[Decimal] = None
    cost_code: Optional[str] = None
    cost_masked: bool = False
    sku: Optional[str] = Field(None, max_length=100)
    hsn_code: Optional[str] = Field("0000", max_length=15, description="HSN Code")
    pricing_mode: Optional[str] = "Fixed"
    tracking_mode: Optional[str] = "Standard"
    variant_template_id: Optional[str] = Field(None, max_length=50)
    weight_grams: Optional[Decimal] = Decimal("0.00")
    attributes: Optional[Dict[str, Any]] = Field(default_factory=dict)
    primary_image_url: Optional[str] = Field(None, max_length=512)
    gallery_images: Optional[List[str]] = Field(default_factory=list)
    historical_invoice_qty: Decimal = Decimal("0")

    # v2.2 Promoted Attribute Fields
    gender: Optional[str] = Field(None, max_length=50)
    product_type: Optional[str] = Field(None, max_length=100)
    heel_type: Optional[str] = Field(None, max_length=100)
    upper_material: Optional[str] = Field(None, max_length=100)
    design_attribute: Optional[str] = Field(None, max_length=100)
    outsole_material: Optional[str] = Field(None, max_length=100)
    collection_type: Optional[str] = Field(None, max_length=100)

    @field_validator("code", mode="before")
    @classmethod
    def validate_sku_code(cls, v: Any, info: ValidationInfo) -> str:
        if v is None:
            raise ValueError("SKU / Item Code is required.")
        s = str(v).strip()
        if not s:
            raise ValueError("SKU / Item Code is required.")
        return s

    @field_validator("name", mode="before")
    @classmethod
    def validate_product_name(cls, v: Any, info: ValidationInfo) -> str:
        if v is None:
            raise ValueError("Product Name is required.")
        s = str(v).strip()
        if not s:
            raise ValueError("Product Name is required.")
        return s

    @field_validator("barcode", mode="before")
    @classmethod
    def validate_barcode(cls, v: Any, info: ValidationInfo) -> Optional[str]:
        if v is None:
            return None
        s = str(v).strip()
        return s or None

    @field_validator("hsn_code", mode="before")
    @classmethod
    def validate_hsn_code(cls, v: Any) -> str:
        if v is None:
            return "0000"
        s = str(v).strip()
        if not s:
            raise ValueError("HSN Code is required.")
        # Normalise decimal HSN codes like '8471.30' → '847130'
        if "." in s:
            s = s.replace(".", "")
        # Accept '0000' as legacy placeholder; otherwise enforce 4, 6, or 8 pure digits
        if s != "0000" and not re.fullmatch(r"\d{4}|\d{6}|\d{8}", s):
            raise ValueError("HSN Code must contain a valid 4, 6 or 8 digit value.")
        return s


    @field_validator("mrp", "price", "gst_percentage", mode="before")
    @classmethod
    def validate_required_numeric(cls, v: Any, info: ValidationInfo) -> Decimal:
        field = info.field_name
        label_map = {
            "mrp":            "Retail Price (MRP)",
            "price":          "Retail Price",
            "gst_percentage": "GST %",
        }
        label = label_map.get(field, field)
        if v is None:
            raise ValueError(f"{label} is required.")
        if isinstance(v, str):
            v_clean = v.strip()
            if not v_clean:
                raise ValueError(f"{label} is required.")
            try:
                dec = Decimal(v_clean)
            except Exception:
                raise ValueError(f"{label} must be a valid number.")
        else:
            try:
                dec = Decimal(str(v))
            except Exception:
                raise ValueError(f"{label} must be a valid number.")
        if dec < 0:
            raise ValueError(f"{label} cannot be negative.")
        if field == "gst_percentage" and dec > Decimal("100"):
            raise ValueError(f"{label} cannot exceed 100%.")
        return dec

    @field_validator("buying_price", "cost_price", mode="before")
    @classmethod
    def validate_optional_numeric(cls, v: Any, info: ValidationInfo) -> Optional[Decimal]:
        if v is None:
            return None
        if isinstance(v, str):
            v_clean = v.strip()
            if not v_clean:
                return None
            try:
                dec = Decimal(v_clean)
            except Exception:
                raise ValueError(f"{info.field_name} must be a valid number.")
        else:
            try:
                dec = Decimal(str(v))
            except Exception:
                raise ValueError(f"{info.field_name} must be a valid number.")
        return dec

    @model_validator(mode="before")
    @classmethod
    def resolve_style_article_aliases(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if not data.get("style_code"):
                alias_val = (
                    data.get("style_code")
                    or data.get("styleCode")
                    or data.get("style")
                    or data.get("stylecode")
                    or data.get("article")
                    or data.get("article_no")
                    or data.get("style_article")
                )
                if alias_val is not None:
                    data["style_code"] = alias_val
        return data

    @model_validator(mode="after")
    def validate_pricing_hierarchy(self) -> "ProductBase":
        # Check if item is an exempt non-stock/service/sample/free item
        is_non_stock = (
            (self.tracking_mode and self.tracking_mode.lower() in ["no-stock", "nostock", "service", "non-stock"])
            or (self.pricing_mode and self.pricing_mode.lower() in ["free", "sample", "promotional"])
            or (self.category and self.category.lower() in ["service", "services", "sample", "samples", "promotion", "promotional", "free"])
        )

        if is_non_stock:
            # Pricing constraints are relaxed for non-stock / service / free items
            return self

        # For stock/inventory items:
        # Gracefully default missing prices for legacy / imported stock items to prevent serialization crashes
        if self.price is None:
            self.price = Decimal("0.00")
        if self.price < Decimal("0"):
            raise ValueError("Selling Price must be greater than or equal to 0.")

        if "buying_price" in self.model_fields_set:
            if self.buying_price is None:
                raise ValueError("Buying Price is mandatory for stock items.")
            if self.buying_price <= Decimal("0"):
                raise ValueError("Buying Price must be greater than 0.")
        else:
            if self.buying_price is None:
                self.buying_price = self.cost_price or (self.price if self.price > Decimal("0") else Decimal("100.00"))
            if self.buying_price <= Decimal("0"):
                self.buying_price = self.price if self.price > Decimal("0") else Decimal("100.00")

        if "cost_price" in self.model_fields_set:
            if self.cost_price is None:
                raise ValueError("Cost Price is mandatory for stock items.")
            if self.cost_price <= Decimal("0"):
                raise ValueError("Cost Price must be greater than 0.")
        else:
            if self.cost_price is None:
                self.cost_price = self.buying_price or self.price or Decimal("100.00")
            if self.cost_price <= Decimal("0"):
                self.cost_price = self.buying_price or self.price or Decimal("100.00")

        if self.mrp is None:
            self.mrp = self.price
        elif self.mrp < self.price:
            raise ValueError(f"MRP ({self.mrp}) must be greater than or equal to Selling Price ({self.price}).")

        if self.cost_price is not None and self.buying_price is not None and self.cost_price > self.buying_price:
            raise ValueError(f"Cost Price ({self.cost_price}) must be less than or equal to Buying Price ({self.buying_price}).")

        return self


class ProductCreate(ProductBase):
    id: Optional[str] = Field(default=None, max_length=50)
    auto_generate_article_number: Optional[bool] = False
    supplier: Optional[Dict[str, Any]] = None



class ProductUpdate(BaseModel):
    code: Optional[str] = None
    name: Optional[str] = None
    price: Optional[Decimal] = None
    stock: Optional[int] = None
    category: Optional[str] = None
    is_favorite: Optional[bool] = None
    barcode: Optional[str] = None
    secondary_barcodes: Optional[List[str]] = None
    brand: Optional[str] = None
    vendor_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    mrp: Optional[Decimal] = None
    gst_percentage: Optional[Decimal] = None
    cess_rate: Optional[Decimal] = None
    tax_inclusive: Optional[bool] = None
    purchase_tax_rate: Optional[Decimal] = None
    itc_eligibility: Optional[str] = Field(None, max_length=30)
    tax_exempt: Optional[bool] = None
    style_code: Optional[str] = None
    buying_price: Optional[Decimal] = None
    cost_price: Optional[Decimal] = None
    cost_code: Optional[str] = None
    cost_masked: bool = False
    sku: Optional[str] = None
    hsn_code: Optional[str] = None
    pricing_mode: Optional[str] = None
    tracking_mode: Optional[str] = None
    variant_template_id: Optional[str] = None
    weight_grams: Optional[Decimal] = None
    attributes: Optional[Dict[str, Any]] = None
    primary_image_url: Optional[str] = None
    gallery_images: Optional[List[str]] = None

    @field_validator("code", "name", "barcode", "hsn_code", mode="before")
    @classmethod
    def validate_update_string(cls, v: Any, info: ValidationInfo) -> Optional[str]:
        if v is None:
            return None
        s = str(v).strip()
        if not s:
            raise ValueError(f"{info.field_name} cannot be blank or whitespace-only.")
        return s

    @field_validator("mrp", "price", "gst_percentage", "cess_rate", "purchase_tax_rate", "buying_price", "cost_price", mode="before")
    @classmethod
    def validate_update_numeric(cls, v: Any, info: ValidationInfo) -> Optional[Decimal]:
        if v is None:
            return None
        if isinstance(v, str):
            v_clean = v.strip()
            if not v_clean:
                raise ValueError(f"{info.field_name} cannot be blank.")
            try:
                dec = Decimal(v_clean)
            except Exception:
                raise ValueError(f"{info.field_name} must be a valid number.")
        else:
            try:
                dec = Decimal(str(v))
            except Exception:
                raise ValueError(f"{info.field_name} must be a valid number.")
        return dec

    @model_validator(mode="before")
    @classmethod
    def resolve_update_style_article_aliases(cls, data: Any) -> Any:
        if isinstance(data, dict):
            if data.get("gst_percentage") is None and data.get("tax_rate") is not None:
                data["gst_percentage"] = data["tax_rate"]
            if not data.get("style_code"):
                alias_val = (
                    data.get("style_code")
                    or data.get("styleCode")
                    or data.get("style")
                    or data.get("stylecode")
                    or data.get("article")
                    or data.get("article_no")
                    or data.get("style_article")
                )
                if alias_val is not None:
                    data["style_code"] = alias_val
        return data

    @model_validator(mode="after")
    def validate_update_pricing_hierarchy(self) -> "ProductUpdate":
        if self.buying_price is not None and self.buying_price <= Decimal("0"):
            raise ValueError("Buying Price must be greater than 0.")
        if self.cost_price is not None and self.cost_price <= Decimal("0"):
            raise ValueError("Cost Price must be greater than 0.")
        if self.price is not None and self.price < Decimal("0"):
            raise ValueError("Selling Price must be greater than or equal to 0.")
        if self.cost_price is not None and self.buying_price is not None:
            if self.cost_price > self.buying_price:
                raise ValueError(f"Cost Price ({self.cost_price}) must be less than or equal to Buying Price ({self.buying_price}).")
        if self.mrp is not None and self.price is not None:
            if self.mrp < self.price:
                raise ValueError(f"MRP ({self.mrp}) must be greater than or equal to Selling Price ({self.price}).")
        if self.gst_percentage is not None and (self.gst_percentage < Decimal("0") or self.gst_percentage > Decimal("100")):
            raise ValueError("GST % must be between 0 and 100.")
        if self.cess_rate is not None and (self.cess_rate < Decimal("0") or self.cess_rate > Decimal("100")):
            raise ValueError("Cess % must be between 0 and 100.")
        if self.purchase_tax_rate is not None and (self.purchase_tax_rate < Decimal("0") or self.purchase_tax_rate > Decimal("100")):
            raise ValueError("Purchase GST % must be between 0 and 100.")
        return self


class ProductBarcodeSummary(BaseModel):
    id: Optional[str] = None
    barcode: str
    barcode_type: str = "EAN13"
    classification_code: str = "UNREGISTERED"
    is_primary: bool = False
    source: Optional[str] = None
    encoding_standard: Optional[str] = None
    is_active: bool = True


class ProductResponse(ProductBase):
    id: str
    item_id: Optional[str] = None
    item_variant_id: Optional[str] = None
    gs1_barcode: Optional[str] = None
    barcodes: List[ProductBarcodeSummary] = Field(default_factory=list)
    uuid: Optional[str] = None
    company_id: Optional[str] = None
    branch_id: Optional[str] = None
    created_at: Optional[datetime] = None
    modified_at: Optional[datetime] = None
    is_active: Optional[bool] = True
    is_deleted: Optional[bool] = False
    version: Optional[int] = 1

    model_config = ConfigDict(from_attributes=True)

    @field_validator("barcode", mode="before")
    @classmethod
    def fallback_empty_barcode(cls, v: Any, info: ValidationInfo) -> Optional[str]:
        s = str(v).strip() if v is not None else ""
        return s or None

    @model_validator(mode="after")
    def validate_pricing_hierarchy(self) -> "ProductResponse":  # type: ignore[override]
        """
        Override the strict input validator from ProductBase.
        During response serialization, legacy DB rows may have NULL buying_price /
        cost_price. We coerce to safe defaults instead of raising, so that
        existing inventory data never causes a 500 ResponseValidationError.
        """
        if self.price is None:
            self.price = Decimal("0.00")
        if self.mrp is None:
            self.mrp = self.price
        if self.buying_price is None or self.buying_price <= Decimal("0"):
            self.buying_price = self.price if self.price > Decimal("0") else Decimal("0.00")
        if self.cost_price is None or self.cost_price <= Decimal("0"):
            self.cost_price = self.buying_price
        return self


class StockMovementCreate(BaseModel):
    product_id: str = Field(..., max_length=50)
    product_name: str = Field(..., max_length=255)
    sku: str = Field(..., max_length=50)
    quantity: Decimal
    movement_type: str = Field(..., max_length=20)
    reference_doc_type: Optional[str] = Field(None, max_length=50)
    reference_doc_id: Optional[str] = Field(None, max_length=50)
    warehouse: Optional[str] = Field(None, max_length=100)
    bin: Optional[str] = Field(None, max_length=50)
    batch: Optional[str] = Field(None, max_length=50)
    serial: Optional[str] = Field(None, max_length=50)
    unit_cost: Optional[Decimal] = None
    remarks: Optional[str] = None
    user: Optional[str] = Field(None, max_length=100)
    device: Optional[str] = Field(None, max_length=100)
    branch: Optional[str] = Field(None, max_length=100)
    source_module: Optional[str] = Field(None, max_length=50)
    approval: Optional[str] = Field(None, max_length=50)
    id: Optional[str] = Field(None, max_length=50, description="REJECTED if provided. Persistent technical IDs must not be supplied by clients; they are governed and generated server-side by IdentityEngine.")
    company_id: Optional[str] = Field(None, max_length=50)
    branch_id: Optional[str] = Field(None, max_length=50)

    @field_validator("id")
    @classmethod
    def reject_client_supplied_id(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v.strip():
            raise ValueError("Persistent technical ID cannot be supplied by client; it is governed and generated server-side by IdentityEngine.")
        return None

    @field_validator("unit_cost")
    @classmethod
    def reject_client_supplied_unit_cost(cls, v: Optional[Decimal]) -> Optional[Decimal]:
        if v is not None:
            raise ValueError("unit_cost cannot be set by client payload; valuation is governed server-side via CostManagementEngine.")
        return None


class StockMovementResponse(BaseModel):
    id: str
    uuid: str
    product_id: str
    product_name: str
    sku: str
    quantity: Decimal
    movement_type: str
    reference_doc_type: Optional[str] = None
    reference_doc_id: Optional[str] = None
    reference_doc_no: Optional[str] = None
    warehouse: Optional[str] = None
    warehouse_id: Optional[str] = None
    bin: Optional[str] = None
    batch: Optional[str] = None
    serial: Optional[str] = None
    unit_cost: Optional[Decimal] = None
    remarks: Optional[str] = None
    user: Optional[str] = None
    device: Optional[str] = None
    branch: Optional[str] = None
    source_module: Optional[str] = None
    approval: Optional[str] = None
    company_id: Optional[str] = None
    branch_id: Optional[str] = None
    business_date: Optional[date] = None
    created_at: Optional[datetime] = None
    modified_at: Optional[datetime] = None
    barcode: Optional[str] = None
    style_code: Optional[str] = None
    color: Optional[str] = None
    size: Optional[str] = None
    brand: Optional[str] = None
    mrp: Optional[Decimal] = None
    selling_price: Optional[Decimal] = None
    buying_price: Optional[Decimal] = None
    cost_price: Optional[Decimal] = None
    cost_code: Optional[str] = None
    cost_masked: bool = False
    total_value: Optional[Decimal] = None
    in_qty: Optional[Decimal] = None
    out_qty: Optional[Decimal] = None
    opening_qty: Optional[Decimal] = None
    closing_qty: Optional[Decimal] = None
    in_value: Optional[Decimal] = None
    out_value: Optional[Decimal] = None
    closing_value: Optional[Decimal] = None

    model_config = ConfigDict(from_attributes=True)


class StockLedgerTotals(BaseModel):
    total_in_qty: Decimal = Decimal("0.00")
    total_out_qty: Decimal = Decimal("0.00")
    total_in_value: Decimal = Decimal("0.00")
    total_out_value: Decimal = Decimal("0.00")
    total_movement_value: Decimal = Decimal("0.00")
    total_moved_qty: Decimal = Decimal("0.00")
    net_qty: Decimal = Decimal("0.00")


class StockLedgerPageResponse(BaseModel):
    items: List[StockMovementResponse]
    total: int
    skip: int
    limit: int
    totals: StockLedgerTotals
