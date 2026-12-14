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

import json
import os
import urllib.request
from typing import Optional


def get_admin_jwt_token(
    api_url: Optional[str] = None,
    username: str = "admin",
    password: str = "Admin@123",
    timeout: Optional[float] = None,
) -> Optional[str]:
    """Authenticate against SMRITI auth login endpoint and return the access JWT."""
    base_url = (api_url or os.environ.get("API_URL") or "http://localhost:8000").rstrip("/")
    login_url = f"{base_url}/api/v1/auth/login"
    payload = json.dumps({"username": username, "password": password}).encode("utf-8")
    req = urllib.request.Request(
        login_url,
        data=payload,
        headers={"Content-Type": "application/json"},
    )
    open_kwargs = {"timeout": timeout} if timeout is not None else {}
    try:
        with urllib.request.urlopen(req, **open_kwargs) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data.get("access_token")
    except Exception as exc:
        print(f"[Auth Error] Failed to get JWT token: {exc}")
        return None
