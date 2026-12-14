"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-14
Modified     : 2026-12-14
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Internal
"""

import re
from typing import Any


def clean_addr(text: Any, max_len: int = 120) -> str:
    """Normalize address lines for statutory GST/E-Way Bill JSON payloads."""
    normalized = re.sub(r"[\r\n\t]+", " ", str(text or "")).strip()
    cleaned = re.sub(r"[^a-zA-Z0-9\s@#\-/&.,]", "", normalized).strip()
    return cleaned[:max_len]
