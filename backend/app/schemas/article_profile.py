from decimal import Decimal
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator


class ArticleProfileFields(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = None
    product_name: str | None = Field(None, max_length=255)
    category: str | None = Field(None, max_length=100)
    brand: str | None = Field(None, max_length=100)
    hsn_code: str | None = Field(None, max_length=15)
    gst_rate: Decimal | None = Field(None, ge=0, le=100)
    tax_category: str | None = Field(None, max_length=30)
    uom: str | None = Field(None, max_length=30)
    size_scale_key: str | None = Field(None, max_length=80)
    size_values: list[str] = Field(default_factory=list)
    heel_type: str | None = Field(None, max_length=100)
    upper_material: str | None = Field(None, max_length=100)
    outsole_material: str | None = Field(None, max_length=100)
    specifications: dict[str, Any] = Field(default_factory=dict)
    mrp_markup_percent: Decimal | None = Field(None, ge=0, le=1000)
    mrp_margin_basis: Literal["markup_on_cost", "gross_margin_on_sale"] = "markup_on_cost"
    mrp_rounding: Literal["none", "nearest_1", "nearest_10", "ending_99"] = "none"
    is_default: bool = False

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        normalized = " ".join(value.split())
        if not normalized:
            raise ValueError("Profile name cannot be blank.")
        return normalized


class ArticleProfileCreate(ArticleProfileFields):
    pass


class ArticleProfileUpdate(BaseModel):
    name: str | None = Field(None, min_length=1, max_length=120)
    description: str | None = None
    product_name: str | None = Field(None, max_length=255)
    category: str | None = Field(None, max_length=100)
    brand: str | None = Field(None, max_length=100)
    hsn_code: str | None = Field(None, max_length=15)
    gst_rate: Decimal | None = Field(None, ge=0, le=100)
    tax_category: str | None = Field(None, max_length=30)
    uom: str | None = Field(None, max_length=30)
    size_scale_key: str | None = Field(None, max_length=80)
    size_values: list[str] = Field(default_factory=list)
    heel_type: str | None = Field(None, max_length=100)
    upper_material: str | None = Field(None, max_length=100)
    outsole_material: str | None = Field(None, max_length=100)
    specifications: dict[str, Any] = Field(default_factory=dict)
    mrp_markup_percent: Decimal | None = Field(None, ge=0, le=1000)
    mrp_margin_basis: Literal["markup_on_cost", "gross_margin_on_sale"] | None = None
    mrp_rounding: Literal["none", "nearest_1", "nearest_10", "ending_99"] | None = None
    is_default: bool | None = None

    @field_validator("name")
    @classmethod
    def normalize_name(cls, value: str | None) -> str | None:
        if value is None:
            return None
        normalized = " ".join(value.split())
        if not normalized:
            raise ValueError("Profile name cannot be blank.")
        return normalized


class ArticleProfileResponse(ArticleProfileFields):
    id: str
    is_active: bool
    version: int

    model_config = ConfigDict(from_attributes=True)
