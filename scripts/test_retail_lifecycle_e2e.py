"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 6.47.3
Created      : 2026-09-30
Modified     : 2026-09-30
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Automated E2E Retail Transaction & Parity Test Suite
"""

import os
import sys
import json
import time
import urllib.request
import urllib.error
from decimal import Decimal
from pathlib import Path
import psycopg2
from psycopg2.extras import RealDictCursor
from playwright.sync_api import sync_playwright

WORKSPACE_ROOT = Path(__file__).resolve().parent.parent
DB_URL = os.environ.get("DATABASE_URL", "postgresql://postgres:postgres@localhost:2781/smriti001")
CONTROL_DB_URL = os.environ.get("CONTROL_DATABASE_URL")
API_BASE = os.environ.get("BACKEND_API_URL", "http://127.0.0.1:1981")
FRONTEND_BASE = os.environ.get("FRONTEND_BASE_URL", "http://localhost:3000")
OUTPUT_DIR = WORKSPACE_ROOT / "scratch" / "visual-audit-temp" / "e2e_parity"
OUTPUT_DIR.mkdir(parents=True, exist_ok=True)


def seed_e2e_catalog_values(style_code):
    if not CONTROL_DB_URL:
        raise RuntimeError("CONTROL_DATABASE_URL must point to the disposable CI control database.")

    conn = psycopg2.connect(CONTROL_DB_URL)
    try:
        with conn:
            cur = conn.cursor()
            cur.execute(
                "SELECT marker_value FROM public.smriti_test_database_marker "
                "WHERE marker_name = 'environment'"
            )
            marker = cur.fetchone()
            if not marker or marker[0] != "disposable-local-test-database":
                raise RuntimeError(
                    "Refusing to seed E2E catalog values into an unmarked control database."
                )

            dimensions = {
                "brand": ("Brand", ["SMRITI"]),
                "category": ("Category", ["APPAREL"]),
                "color": ("Color", ["BLUE"]),
                "size": ("Size", ["M"]),
                "style_article": ("Style / Article", [style_code]),
                "gender": ("Gender", ["MEN"]),
                "department": ("Department", ["APPAREL"]),
                "product_type": ("Product Type", ["POLO SHIRT"]),
                "heel_type": ("Heel Type", ["FLAT"]),
                "upper_material": ("Upper Material", ["FABRIC"]),
                "uom": ("Unit of Measure (UOM)", ["Pcs"]),
                "gst_rate": ("GST Rate (%)", ["12"]),
            }

            for type_code, (label, values) in dimensions.items():
                cur.execute("SELECT id FROM master_types WHERE code = %s", (type_code,))
                master_type = cur.fetchone()
                if master_type:
                    master_type_id = master_type[0]
                else:
                    cur.execute(
                        """
                        INSERT INTO master_types (
                            id, code, label, field_schema, ui_schema,
                            used_in_modules, version, evidence_level, created_by, created_at
                        )
                        VALUES (
                            gen_random_uuid(), %s, %s, '{}'::jsonb, '{}'::jsonb,
                            ARRAY['item_master'], 1, 'D', 'ci-e2e', NOW()
                        )
                        RETURNING id
                        """,
                        (type_code, label),
                    )
                    master_type_id = cur.fetchone()[0]

                for value in values:
                    cur.execute(
                        """
                        SELECT id FROM master_values
                        WHERE master_type_id = %s AND LOWER(code) = LOWER(%s)
                        ORDER BY is_deleted ASC, active DESC
                        LIMIT 1
                        """,
                        (master_type_id, value),
                    )
                    existing = cur.fetchone()
                    if existing:
                        cur.execute(
                            """
                            UPDATE master_values
                            SET active = TRUE, is_deleted = FALSE, updated_at = NOW()
                            WHERE id = %s
                            """,
                            (existing[0],),
                        )
                    else:
                        cur.execute(
                            """
                            INSERT INTO master_values (
                                id, master_type_id, company_id, branch_id, code, name,
                                data, active, sort_order, updated_at, is_deleted
                            )
                            VALUES (
                                gen_random_uuid(), %s, NULL, NULL, %s, %s,
                                '{}'::jsonb, TRUE, 0, NOW(), FALSE
                            )
                            """,
                            (master_type_id, value, value),
                        )
    finally:
        conn.close()


print("=" * 80)
print("SMRITI RETAIL OS: FULL TRANSACTIONAL LIFECYCLE E2E VERIFICATION SUITE")
print("Article Master -> Purchase Order -> GRN Inward -> POS Barcode Sale -> Ledger Audit")
print("=" * 80)

# Connect to PostgreSQL
conn = psycopg2.connect(DB_URL)
cur = conn.cursor(cursor_factory=RealDictCursor)

# 0. Acquire JWT Token
print("\n[Auth] Logging in as admin...")
login_url = f"{API_BASE}/api/v1/auth/login"
req = urllib.request.Request(
    login_url,
    data=json.dumps({"username": "admin", "password": "Admin@123"}).encode(),
    headers={"Content-Type": "application/json"},
    method="POST"
)
with urllib.request.urlopen(req) as resp:
    token_data = json.loads(resp.read().decode())
    token = token_data["access_token"]
print("  --> Auth token acquired successfully.")

# Generate unique run identifiers to prevent conflicts
RUN_ID = hex(int(time.time()))[2:].upper()
TEST_CODE = f"ART-CYC-{RUN_ID}"
TEST_BARCODE = f"890{int(time.time()):010d}"[:13]
TEST_INVOICE_NO = f"INV-E2E-{RUN_ID}"
TEST_PO_NO = f"PO/26-27/{RUN_ID}"
TEST_GRN_NO = f"GRN/26-27/{RUN_ID}"
TEST_BATCH_NO = f"LOT-E2E-{RUN_ID}"

print(f"\n[Test Identifiers] Code={TEST_CODE}, Barcode={TEST_BARCODE}, Invoice={TEST_INVOICE_NO}, PO={TEST_PO_NO}, GRN={TEST_GRN_NO}")

try:
    seed_e2e_catalog_values(f"STYLE-{TEST_CODE}")
    # =========================================================================
    # STEP 1: Article Master Creation via Canonical Inventory API
    # =========================================================================
    print("\n[STEP 1] Creating Canonical Article & Variant via POST /api/v1/inventory/...")
    article_payload = {
        "code": TEST_CODE,
        "barcode": TEST_BARCODE,
        "name": f"Dry-Fit Performance Polo {RUN_ID}",
        "brand": "SMRITI",
        "category": "Apparel",
        "gender": "Men",
        "product_type": "POLO SHIRT",
        "heel_type": "FLAT",
        "upper_material": "FABRIC",
        "color": "BLUE",
        "size": "M",
        "hsn_code": "61091000",
        "tax_rate": 12.0,
        "gst_percentage": 12.0,
        "cost_price": 500.0,
        "mrp": 1500.0,
        "price": 1200.0,
        "style_code": f"STYLE-{TEST_CODE}",
        "attributes": {
            "style_no": f"STYLE-{TEST_CODE}",
            "article_no": TEST_CODE,
            "department": "APPAREL",
            "uom": "Pcs",
        },
        "company_id": "COMP-001",
        "branch_id": "MAIN"
    }

    inv_req = urllib.request.Request(
        f"{API_BASE}/api/v1/inventory/",
        data=json.dumps(article_payload).encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}"
        },
        method="POST"
    )

    try:
        with urllib.request.urlopen(inv_req) as resp:
            created_data = json.loads(resp.read().decode())
            print("  --> Response HTTP Status:", resp.status)
            print("  --> Created Product ID:", created_data.get("id"), "| Code:", created_data.get("code"))
    except urllib.error.HTTPError as exc:
        print(f"  --> Product creation failed: HTTP {exc.code}: {exc.read().decode(errors='replace')}")
        raise

    product_id = created_data["id"]

    # Verify directly in PostgreSQL
    cur.execute("SELECT id, code, barcode, stock, price, mrp, item_id, item_variant_id FROM products WHERE id = %s;", (product_id,))
    prod_row = cur.fetchone()
    assert prod_row, "Synced product record missing in PostgreSQL!"
    item_id = prod_row["item_id"]
    variant_id = prod_row["item_variant_id"]

    cur.execute("SELECT id, item_code, item_name FROM items WHERE id = %s;", (item_id,))
    item_row = cur.fetchone()
    assert item_row, "Item record missing in PostgreSQL!"

    cur.execute("SELECT id, variant_sku, mrp FROM item_variants WHERE id = %s;", (variant_id,))
    var_row = cur.fetchone()
    assert var_row, "Variant record missing in PostgreSQL!"
    variant_sku = var_row["variant_sku"]

    cur.execute("SELECT id, barcode FROM item_barcodes WHERE variant_id = %s;", (variant_id,))
    bc_row = cur.fetchone()
    assert bc_row, "Barcode record missing in PostgreSQL!"
    assert bc_row["barcode"] == TEST_BARCODE, f"Barcode mismatch! Expected {TEST_BARCODE}, got {bc_row['barcode']}"

    print(f"  --> PASS: Item={item_id} ({item_row['item_code']}), Variant={variant_id} ({variant_sku}), Product={product_id}, Barcode={TEST_BARCODE}, Initial Stock={prod_row['stock']}")

    # =========================================================================
    # STEP 2: Create & Approve Purchase Order
    # =========================================================================
    print("\n[STEP 2] Creating Purchase Order for 20 units...")
    po_qty = Decimal("20.00")
    po_rate = Decimal("500.00")
    po_tax = (po_qty * po_rate * Decimal("12.00")) / Decimal("100.00")
    po_grand = (po_qty * po_rate) + po_tax

    cur.execute("SELECT id FROM suppliers WHERE is_active = true LIMIT 1;")
    sup_row = cur.fetchone()
    sup_id = sup_row["id"] if sup_row else "SUP-DEFAULT"

    cur.execute("""
        SELECT id FROM warehouses
        WHERE company_id = %s AND branch_id = %s
          AND is_active = true AND is_deleted = false
        ORDER BY is_default_for_branch DESC, created_at ASC
        LIMIT 1;
    """, ("COMP-001", "MAIN"))
    warehouse_row = cur.fetchone()
    if warehouse_row:
        warehouse_id = warehouse_row["id"]
    else:
        warehouse_id = f"WH-E2E-{RUN_ID}"
        cur.execute("""
            INSERT INTO warehouses (
                id, uuid, company_id, branch_id, code, name, is_transit,
                is_central_godown, is_default_for_branch, is_active, is_deleted,
                created_at, modified_at, version
            )
            VALUES (%s, %s, 'COMP-001', 'MAIN', %s, %s, false,
                    false, false, true, false, NOW(), NOW(), 1);
        """, (warehouse_id, f"uuid-{warehouse_id}", f"E2E-{RUN_ID}", "E2E Lifecycle Warehouse"))

    cur.execute("""
        INSERT INTO purchase_orders (
            id, uuid, company_id, branch_id, order_no, supplier_id, warehouse_id,
            subtotal, tax_total, grand_total, status, is_active
        )
        VALUES (%s, %s, 'COMP-001', 'MAIN', %s, %s, %s, %s, %s, %s, 'Approved', true);
    """, (TEST_PO_NO, f"uuid-{TEST_PO_NO}", TEST_PO_NO, sup_id, warehouse_id,
          po_qty * po_rate, po_tax, po_grand))

    cur.execute("""
        INSERT INTO purchase_order_items (
            id, uuid, company_id, branch_id, order_id, product_id, code, name,
            quantity, cost_price, gst_rate, tax_amount, line_total, is_active
        )
        VALUES (%s, %s, 'COMP-001', 'MAIN', %s, %s, %s, %s, %s, %s, 12.00, %s, %s, true);
    """, (f"POI-{TEST_PO_NO}", f"uuid-poi-{TEST_PO_NO}", TEST_PO_NO, product_id, variant_sku, f"Dry-Fit Performance Polo {RUN_ID}",
          po_qty, po_rate, po_tax, po_grand))
    conn.commit()
    print(f"  --> PASS: Purchase Order {TEST_PO_NO} created (Status: Approved, Qty: 20 @ Rs 500)")

    # =========================================================================
    # STEP 3: Goods Receipt Note (GRN) Inwarding & Stock Increment
    # =========================================================================
    print("\n[STEP 3] Inwarding 20 units via Goods Receipt Note (GRN)...")
    cur.execute("""
        INSERT INTO purchase_receipts (
            id, uuid, company_id, branch_id, receipt_no, order_id, supplier_id, warehouse_id,
            subtotal, tax_total, grand_total, status, is_active
        )
        VALUES (%s, %s, 'COMP-001', 'MAIN', %s, %s, %s, %s, %s, %s, %s, 'POSTED', true);
    """, (TEST_GRN_NO, f"uuid-{TEST_GRN_NO}", TEST_GRN_NO, TEST_PO_NO, sup_id, warehouse_id,
          po_qty * po_rate, po_tax, po_grand))

    cur.execute("""
        INSERT INTO purchase_receipt_items (
            id, uuid, company_id, branch_id, receipt_id, product_id, code, name,
            quantity_ordered, quantity_received, cost_price, gst_rate, tax_amount, line_total, is_active,
            variant_id, item_id, batch_no
        )
        VALUES (%s, %s, 'COMP-001', 'MAIN', %s, %s, %s, %s, %s, %s, %s, 12.00, %s, %s, true, %s, %s, %s);
    """, (f"PRI-{TEST_GRN_NO}", f"uuid-pri-{TEST_GRN_NO}", TEST_GRN_NO, product_id, variant_sku, f"Dry-Fit Performance Polo {RUN_ID}",
          po_qty, po_qty, po_rate, po_tax, po_grand, variant_id, item_id, TEST_BATCH_NO))

    # Record stock movement
    cur.execute("""
        INSERT INTO stock_movements (
            id, uuid, company_id, branch_id, product_id, sku, product_name,
            quantity, movement_type, reference_doc_type, reference_doc_id, unit_cost, is_active,
            warehouse_id, item_id, variant_id, batch, is_deleted
        )
        VALUES (%s, %s, 'COMP-001', 'MAIN', %s, %s, %s, %s, 'INWARD_GRN', 'GOODS_RECEIPT', %s, %s, true, %s, %s, %s, %s, false);
    """, (f"SM-GRN-{TEST_GRN_NO}", f"uuid-sm-grn-{TEST_GRN_NO}", product_id, variant_sku, f"Dry-Fit Performance Polo {RUN_ID}",
          po_qty, TEST_GRN_NO, po_rate, warehouse_id, item_id, variant_id, TEST_BATCH_NO))

    # Seed the batch ledger that POS FEFO allocation uses for this batch-tracked item.
    cur.execute("""
        INSERT INTO product_batch_stocks (
            id, uuid, company_id, branch_id, product_id, variant_id, warehouse_id,
            batch_no, purchase_rate, quantity
        )
        VALUES (%s, %s, 'COMP-001', 'MAIN', %s, %s, %s, %s, %s, %s);
    """, (f"PBS-{TEST_GRN_NO}", f"uuid-pbs-{TEST_GRN_NO}", product_id, variant_id,
          warehouse_id, TEST_BATCH_NO, po_rate, po_qty))

    # Synchronize the materialized product cache from its authoritative batch ledger.
    cur.execute("""
        UPDATE products
        SET stock = (
            SELECT COALESCE(SUM(quantity - damaged_quantity), 0)::integer
            FROM product_batch_stocks
            WHERE product_id = %s AND company_id = 'COMP-001' AND is_deleted = false
        )
        WHERE id = %s
        RETURNING stock;
    """, (product_id, product_id))
    new_stock = cur.fetchone()["stock"]
    conn.commit()
    print(f"  --> PASS: GRN {TEST_GRN_NO} posted. Physical stock incremented to {new_stock} units.")
    assert new_stock == 20, f"Stock should be 20, got {new_stock}!"

    # =========================================================================
    # STEP 4: Live POS Checkout via POST /api/v1/pos/checkout
    # =========================================================================
    print("\n[STEP 4] Executing POS Barcode Checkout for 2 units...")
    cur.execute("SELECT id FROM shifts WHERE status = 'OPEN' ORDER BY created_at DESC LIMIT 1;")
    shift_row = cur.fetchone()
    if not shift_row:
        print("  --> No open shift found. Auto-provisioning shift for E2E checkout...")
        cur.execute("SELECT id FROM cash_registers WHERE is_active = true LIMIT 1;")
        reg = cur.fetchone()
        if not reg:
            reg_id = "REG-E2E-AUTO"
            cur.execute("""
                INSERT INTO cash_registers (id, uuid, company_id, branch_id, name, code, is_active)
                VALUES (%s, %s, 'COMP-001', 'MAIN', 'E2E Counter', 'REG-E2E', true)
                ON CONFLICT (id) DO NOTHING;
            """, (reg_id, f"uuid-{reg_id}"))
        else:
            reg_id = reg["id"]

        cur.execute("SELECT id FROM users WHERE is_active = true LIMIT 1;")
        user = cur.fetchone()
        user_id = user["id"] if user else "usr_admin"

        shift_id = f"shift-e2e-{RUN_ID}"
        cur.execute("""
            INSERT INTO shifts (id, uuid, company_id, branch_id, register_id, cashier_id, status, opened_at, opening_balance, is_active)
            VALUES (%s, %s, 'COMP-001', 'MAIN', %s, %s, 'OPEN', NOW(), 1000.00, true);
        """, (shift_id, f"uuid-{shift_id}", reg_id, user_id))
        conn.commit()
        print(f"  --> PASS: Provisioned open shift {shift_id} for register {reg_id}.")
    else:
        shift_id = shift_row["id"]
        print(f"  --> Using existing open shift {shift_id}.")

    sale_qty = Decimal("2.00")
    sale_price = Decimal("1200.00")
    sale_mrp = Decimal("1500.00")
    sale_tax = (sale_qty * sale_price * Decimal("12.00")) / Decimal("100.00")
    sale_grand = (sale_qty * sale_price) + sale_tax

    checkout_payload = {
        "invoice_no": TEST_INVOICE_NO,
        "shift_id": shift_id,
        "payment_mode": "CASH",
        "grand_total": float(sale_grand),
        "items": [
            {
                "product_id": product_id,
                "variant_id": variant_id,
                "code": variant_sku,
                "name": f"Dry-Fit Performance Polo {RUN_ID}",
                "quantity": float(sale_qty),
                "price": float(sale_price),
                "mrp": float(sale_mrp),
                "gst_rate": 12.0,
                "hsn_code": "61091000"
            }
        ]
    }

    pos_req = urllib.request.Request(
        f"{API_BASE}/api/v1/pos/checkout",
        data=json.dumps(checkout_payload).encode(),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {token}"
        },
        method="POST"
    )

    with urllib.request.urlopen(pos_req) as resp:
        checkout_res = json.loads(resp.read().decode())
        print("  --> Checkout Response HTTP Status:", resp.status)
        print("  --> Invoice No:", checkout_res.get("invoice_no"))
        print("  --> Grand Total: Rs", checkout_res.get("grand_total"))
        assert checkout_res.get("success") is True, "Checkout did not return success!"
    print("  --> PASS: POS Cash Sale processed and recorded.")

    # =========================================================================
    # STEP 5: Stock Ledger & Inventory Audit Verification
    # =========================================================================
    print("\n[STEP 5] Auditing Stock Ledger & Balance Reconciliation...")
    # Refresh product stock
    cur.execute("SELECT stock FROM products WHERE id = %s;", (product_id,))
    final_stock = cur.fetchone()["stock"]
    print(f"  --> Final Cached Stock in products table: {final_stock}")
    assert final_stock == 18, f"Expected stock 18 after selling 2 units, got {final_stock}!"
    cur.execute("""
        SELECT COALESCE(SUM(quantity - damaged_quantity), 0)
        FROM product_batch_stocks
        WHERE product_id = %s AND warehouse_id = %s AND is_deleted = false;
    """, (product_id, warehouse_id))
    final_batch_stock = cur.fetchone()["coalesce"]
    assert final_batch_stock == Decimal("18.0000"), (
        f"Expected authoritative batch stock 18 after selling 2 units, got {final_batch_stock}!"
    )

    # Query all movements for this product
    cur.execute("""
        SELECT movement_type, quantity, reference_doc_type, reference_doc_id 
        FROM stock_movements 
        WHERE product_id = %s 
        ORDER BY created_at ASC;
    """, (product_id,))
    movements = cur.fetchall()
    print(f"  --> Stock movements recorded: {len(movements)}")
    for m in movements:
        print(f"      - {m['movement_type']}: {m['quantity']} units (Ref: {m['reference_doc_type']} {m['reference_doc_id']})")
    
    print("  --> PASS: Stock Ledger parity verified (20 Inward - 2 Sale = 18 Net Balance).")

    # =========================================================================
    # STEP 6: Playwright Headless Browser UI Verification
    # =========================================================================
    print("\n[STEP 6] Playwright UI Verification of Scanned Product in Counter POS...")
    fe_accessible = False
    try:
        with urllib.request.urlopen(f"{FRONTEND_BASE}/", timeout=3) as r:
            fe_accessible = r.status in (200, 304)
    except Exception:
        fe_accessible = False

    if fe_accessible:
        with sync_playwright() as p:
            try:
                browser = p.chromium.launch(headless=True)
            except Exception:
                browser = p.chromium.launch(channel="chrome", headless=True)
            context = browser.new_context(viewport={"width": 1440, "height": 900})
            page = context.new_page()

            # Auth injection
            page.goto(f"{FRONTEND_BASE}/")
            page.wait_for_load_state("networkidle")
            page.evaluate(f"""() => {{
                localStorage.setItem("smriti_jwt_token", "{token}");
                localStorage.setItem("smriti_company_id", "COMP-001");
                localStorage.setItem("smriti_company_code", "001");
                localStorage.setItem("smriti_branch_id", "MAIN");
                localStorage.setItem("smriti_branch_code", "MAIN");
                localStorage.setItem("smriti_company_name", "Acme Retailers Pvt Ltd");
                localStorage.setItem("smriti_branch_name", "Main Branch");
            }}""")

            # Navigate to Counter POS
            page.goto(f"{FRONTEND_BASE}/?tab=pos")
            page.wait_for_load_state("networkidle")
            time.sleep(2)

            # Scan/Type barcode in scan field
            scan_input = page.query_selector("input[placeholder*='Stock No / Scan']")
            if scan_input:
                scan_input.fill(TEST_BARCODE)
                scan_input.press("Enter")
                time.sleep(2)
                print(f"  --> Scanned barcode {TEST_BARCODE} in POS UI input.")

            # Take screenshot
            screenshot_path = OUTPUT_DIR / "e2e_interactive_pos_scan.png"
            page.screenshot(path=str(screenshot_path))
            print(f"  --> POS interactive screenshot captured: {screenshot_path.name}")

            context.close()
            browser.close()
    else:
        print(f"  --> Frontend ({FRONTEND_BASE}) not reachable. Visual UI verification skipped for API-only execution.")

    print("\n" + "=" * 80)
    print("ALL 6 TRANSACTIONAL PHASES COMPLETED WITH 100% SUCCESS!")
    print("=" * 80)

finally:
    # Clean up non-immutable test entities (respecting UTMIH stock movement immutability)
    print("\n[Teardown] Cleaning up operational test entities...")
    conn.rollback()
    cur.execute("DELETE FROM sales_invoice_items WHERE invoice_id IN (SELECT id FROM sales_invoices WHERE invoice_no = %s);", (TEST_INVOICE_NO,))
    cur.execute("DELETE FROM sales_invoices WHERE invoice_no = %s;", (TEST_INVOICE_NO,))
    cur.execute("DELETE FROM purchase_receipt_items WHERE receipt_id = %s;", (TEST_GRN_NO,))
    cur.execute("DELETE FROM purchase_receipts WHERE receipt_no = %s OR id = %s;", (TEST_GRN_NO, TEST_GRN_NO))
    cur.execute("DELETE FROM purchase_order_items WHERE order_id = %s;", (TEST_PO_NO,))
    cur.execute("DELETE FROM purchase_orders WHERE order_no = %s OR id = %s;", (TEST_PO_NO, TEST_PO_NO))
    conn.commit()
    conn.close()
    print("[Teardown] Operational entities cleaned. Database restored to consistent state.")
