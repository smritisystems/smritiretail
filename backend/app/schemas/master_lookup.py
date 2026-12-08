"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 3.17.0
Created      : 2026-07-14
Modified     : 2026-07-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


class MasterTypeCreate(BaseModel):
    code: str
    label: str
    field_schema: dict[str, Any]
    ui_schema: dict[str, Any] | None = None
    used_in_modules: list[str] | None = None
    depends_on: str | None = None
    version: int | None = 1
    evidence_level: str | None = 'D'
    created_by: str | None = None


class MasterTypeResponse(BaseModel):
    id: UUID
    code: str
    label: str
    field_schema: dict[str, Any]
    ui_schema: dict[str, Any] | None = None
    used_in_modules: list[str] | None = None
    depends_on: str | None = None
    version: int
    evidence_level: str
    created_by: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class MasterValueCreate(BaseModel):
    code: str
    name: str
    vendorCode: str | None = Field(None, alias="vendorCode")
    parent_value_id: UUID | None = None
    data: dict[str, Any] | None = None
    active: bool | None = True
    sort_order: int | None = 0


class MasterValueUpdate(BaseModel):
    code: str | None = None
    name: str | None = None
    vendorCode: str | None = Field(None, alias="vendorCode")
    parent_value_id: UUID | None = None
    data: dict[str, Any] | None = None
    active: bool | None = None
    sort_order: int | None = None


class MasterValueResponse(BaseModel):
    id: UUID
    master_type_id: UUID
    code: str
    name: str
    vendorCode: str | None = Field(None, validation_alias="vendor_code", serialization_alias="vendorCode")
    parent_value_id: UUID | None = None
    data: dict[str, Any] = Field(default_factory=dict)
    active: bool = True
    sort_order: int = 0
    updated_at: datetime

    @field_validator("data", mode="before")
    @classmethod
    def _coerce_null_data(cls, value: Any) -> dict[str, Any]:
        return {} if value is None else value

    @field_validator("active", mode="before")
    @classmethod
    def _coerce_null_active(cls, value: Any) -> bool:
        return True if value is None else bool(value)

    @field_validator("sort_order", mode="before")
    @classmethod
    def _coerce_null_sort_order(cls, value: Any) -> int:
        return 0 if value is None else int(value)

    model_config = {"from_attributes": True, "populate_by_name": True}


class MasterValueBulkCreate(BaseModel):
    items: list[MasterValueCreate] = Field(..., min_length=1, max_length=500)
    skip_existing: bool | None = True


class MasterValueBulkResponse(BaseModel):
    total: int
    created: int
    skipped: int
    items: list[MasterValueResponse] = []
