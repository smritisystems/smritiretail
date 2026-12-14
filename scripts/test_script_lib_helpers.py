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

import ast
import io
import json
import os
import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

SCRIPTS_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPTS_DIR.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

from lib.address_utils import clean_addr
from lib.headless_auth import get_admin_jwt_token
from lib.invoice_fixtures import InvoiceItemMock, InvoiceMock


class HeadlessAuthHelperTests(unittest.TestCase):
    def test_uses_explicit_api_url_and_returns_token(self) -> None:
        mock_resp = MagicMock()
        mock_resp.read.return_value = json.dumps({"access_token": "jwt-123"}).encode("utf-8")
        mock_cm = MagicMock()
        mock_cm.__enter__.return_value = mock_resp
        mock_cm.__exit__.return_value = False

        with patch("lib.headless_auth.urllib.request.urlopen", return_value=mock_cm) as mock_open:
            token = get_admin_jwt_token("http://127.0.0.1:1981/", timeout=5)

        self.assertEqual(token, "jwt-123")
        req_arg = mock_open.call_args[0][0]
        self.assertEqual(req_arg.full_url, "http://127.0.0.1:1981/api/v1/auth/login")
        self.assertEqual(mock_open.call_args.kwargs, {"timeout": 5})

    def test_uses_env_api_url_fallback_and_returns_none_on_error(self) -> None:
        with patch.dict(os.environ, {"API_URL": "http://127.0.0.1:8000"}):
            with patch("lib.headless_auth.urllib.request.urlopen", side_effect=OSError("offline")) as mock_open:
                with patch("sys.stdout", new_callable=io.StringIO):
                    token = get_admin_jwt_token()

        self.assertIsNone(token)
        req_arg = mock_open.call_args[0][0]
        self.assertEqual(req_arg.full_url, "http://127.0.0.1:8000/api/v1/auth/login")
        self.assertEqual(mock_open.call_args.kwargs, {})


class AddressUtilsTests(unittest.TestCase):
    def test_normalizes_whitespace_strips_disallowed_chars_and_truncates(self) -> None:
        raw = "Line1!\r\n\tLine2 $% Shop #4, A/B-1 & Co."
        self.assertEqual(clean_addr(raw), "Line1 Line2  Shop #4, A/B-1 & Co.")
        self.assertEqual(clean_addr("A" * 150), "A" * 120)
        self.assertEqual(clean_addr(None), "")


class InvoiceFixturesTests(unittest.TestCase):
    def test_invoice_and_item_mocks_support_both_variants(self) -> None:
        item = InvoiceItemMock(
            line_no=1,
            code="SKU-1",
            name="Shoe",
            qty=2,
            price=100,
            mrp=150,
            disc_pct=0,
            taxable_value=200,
            hsn_code="6403",
            gst_rate=12,
            tax_amount=24,
            cgst_amount=12,
            sgst_amount=12,
            igst_amount=0,
            total_amount=224,
        )
        self.assertEqual(item.quantity, 2)

        inv_basic = InvoiceMock(
            id="id-1",
            invoice_no="TT2026-2027/129",
            date="2026-08-24",
            sis_code="8319",
            pos_state="Karnataka",
            po_reference="PO-1",
            eway_bill_no=None,
            customer_name="Reliance Retail",
            customer_gstin="29AABCR1718E1ZL",
            site_name="BLR",
            billing_address="Addr 1",
            shipping_address="Addr 2",
            taxable_value=200,
            tax_total=24,
            grand_total=224,
            is_interstate=False,
            bank_name="HDFC",
            account_no="123",
            ifsc_code="HDFC0001",
            bank_branch="Main",
            items=[item],
        )
        self.assertIsNone(inv_basic.dispatch_from_snapshot)
        self.assertEqual(inv_basic.status, "COMPLETED")
        self.assertEqual(inv_basic.e_invoice_status, "NOT_APPLICABLE")

        inv_dispatch = InvoiceMock(
            id="id-2",
            invoice_no="TT2026-2027/195",
            date="2026-09-09",
            sis_code="TGX1",
            pos_state="Telangana",
            po_reference="PO-2",
            eway_bill_no="EWB-1",
            customer_name="Reliance Retail",
            customer_gstin="36AABCR1718E1ZQ",
            site_name="HYD",
            billing_address="Addr 1",
            shipping_address="Addr 2",
            taxable_value=200,
            tax_total=24,
            grand_total=224,
            is_interstate=True,
            bank_name="HDFC",
            account_no="123",
            ifsc_code="HDFC0001",
            bank_branch="Main",
            items=[item],
            dispatch_from_snapshot={"code": "WH-NGP"},
        )
        self.assertEqual(inv_dispatch.dispatch_from_snapshot, {"code": "WH-NGP"})


class DuplicateExtractionContractTests(unittest.TestCase):
    def test_no_duplicate_helper_defs_remain_outside_scripts_lib(self) -> None:
        protected_names = {"get_admin_jwt_token", "clean_addr", "InvoiceMock", "InvoiceItemMock"}
        scan_dirs = [REPO_ROOT / "scripts", REPO_ROOT / "backend" / "scripts"]
        duplicates = []
        for scan_dir in scan_dirs:
            for py_file in sorted(scan_dir.glob("*.py")):
                tree = ast.parse(py_file.read_text(encoding="utf-8", errors="replace"), filename=str(py_file))
                for node in tree.body:
                    if isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in protected_names:
                        duplicates.append(f"{py_file.relative_to(REPO_ROOT)}:{node.lineno}:{node.name}")
        self.assertEqual(duplicates, [])


if __name__ == "__main__":
    unittest.main()
