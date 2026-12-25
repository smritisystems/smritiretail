"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-25
Modified     : 2026-12-25
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Integration Test — Read-Only Past Sales Return Refund & Unmatched Audit SQL
"""

import os
import subprocess
import sys
import uuid
from decimal import Decimal
from pathlib import Path

import sqlalchemy as sa

from app.db.tenant_harness import EphemeralTenantHarness

BACKEND_DIR = Path(__file__).resolve().parents[1]
SQL_AUDIT_PATH = BACKEND_DIR / "scripts" / "audit_past_sales_return_refunds.sql"


def _upgrade_ephemeral_tenant_head(db_name: str, info: dict) -> None:
    marker_engine = sa.create_engine(
        f"postgresql://{info['user']}:{info['password']}@{info['host']}:{info['port']}/{db_name}"
    )
    with marker_engine.begin() as conn:
        conn.execute(
            sa.text(
                "CREATE TABLE IF NOT EXISTS public.smriti_test_database_marker "
                "(marker_name TEXT PRIMARY KEY, marker_value TEXT NOT NULL)"
            )
        )
        conn.execute(
            sa.text(
                "INSERT INTO public.smriti_test_database_marker (marker_name, marker_value) "
                "VALUES ('environment', 'disposable-local-test-database') "
                "ON CONFLICT (marker_name) DO UPDATE SET marker_value = EXCLUDED.marker_value"
            )
        )
    marker_engine.dispose()

    env = os.environ.copy()
    env["POSTGRES_HOST"] = str(info["host"])
    env["POSTGRES_PORT"] = str(info["port"])
    env["POSTGRES_USER"] = str(info["user"])
    env["POSTGRES_PASSWORD"] = str(info["password"])
    env["POSTGRES_DB"] = db_name
    env["TESTING"] = "1"
    env["ENVIRONMENT"] = "test"
    env["DATABASE_URL"] = (
        f"postgresql+asyncpg://{info['user']}:{info['password']}"
        f"@{info['host']}:{info['port']}/{db_name}"
    )
    proc = subprocess.run(
        [
            sys.executable,
            "-m",
            "alembic",
            "-x",
            "target=tenant",
            "-x",
            f"db={db_name}",
            "-x",
            "test_scope_filter=true",
            "upgrade",
            "tenant@head",
        ],
        cwd=str(BACKEND_DIR),
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert proc.returncode == 0, (
        f"Tenant upgrade failed (exit={proc.returncode}):\n"
        f"STDOUT:\n{proc.stdout}\nSTDERR:\n{proc.stderr}"
    )


def test_audit_past_sales_return_refunds_sql_on_seeded_pg18():
    """
    Execute the canonical read-only audit SQL against a freshly migrated PG18 tenant DB
    seeded with healthy returns, partial over-refunds, bill-discount over-refunds,
    over-returned quantities, legacy unique SKU over-refunds, and every unmatched mode.
    """
    assert SQL_AUDIT_PATH.exists(), f"Missing audit SQL file: {SQL_AUDIT_PATH}"
    audit_sql = SQL_AUDIT_PATH.read_text(encoding="utf-8")

    db_name = f"smriti_test_sql_{uuid.uuid4().hex[:8]}"
    EphemeralTenantHarness.create_ephemeral_database(db_name)
    try:
        info = EphemeralTenantHarness._get_pg_admin_connection_info()
        _upgrade_ephemeral_tenant_head(db_name, info)

        engine = sa.create_engine(
            f"postgresql://{info['user']}:{info['password']}@{info['host']}:{info['port']}/{db_name}"
        )
        with engine.begin() as conn:
            conn.execute(
                sa.text(
                    """
                    INSERT INTO companies (
                        id, uuid, name, country, currency_code, timezone,
                        date_format, number_format, is_active, is_deleted
                    ) VALUES (
                        'COMP-SQL', :cuuid, 'SQL Audit Store Pvt Ltd', 'India', 'INR',
                        'Asia/Kolkata', 'DD/MM/YYYY', 'INDIAN_LAKH_CRORE', true, false
                    );
                    INSERT INTO branches (
                        id, uuid, company_id, name, code, is_active, is_deleted, is_default
                    ) VALUES (
                        'BR-SQL', :buuid, 'COMP-SQL', 'Main Store', 'MAIN', true, false, true
                    );
                    INSERT INTO customers (
                        id, uuid, company_id, branch_id, code, name, is_active, is_deleted
                    ) VALUES (
                        'CUST-SQL', :cust_uuid, 'COMP-SQL', 'BR-SQL', 'C-001', 'Audit Customer', true, false
                    );
                    INSERT INTO products (
                        id, uuid, company_id, branch_id, code, name, category,
                        stock, price, is_active, is_deleted
                    ) VALUES
                        (
                            'PROD-A', :pa, 'COMP-SQL', 'BR-SQL', 'SKU-A', 'Shoe Alpha',
                            'Footwear', 100, 100.00, true, false
                        ),
                        (
                            'PROD-B', :pb, 'COMP-SQL', 'BR-SQL', 'SKU-B', 'Shoe Beta',
                            'Footwear', 100, 50.00, true, false
                        ),
                        (
                            'PROD-C', :pc, 'COMP-SQL', 'BR-SQL', 'SKU-C', 'Shoe Gamma',
                            'Footwear', 100, 120.00, true, false
                        );
                    """
                ),
                {
                    "cuuid": str(uuid.uuid4()),
                    "buuid": str(uuid.uuid4()),
                    "cust_uuid": str(uuid.uuid4()),
                    "pa": str(uuid.uuid4()),
                    "pb": str(uuid.uuid4()),
                    "pc": str(uuid.uuid4()),
                },
            )

            def insert_inv(
                inv_id, inv_no, grand_total, round_off=Decimal("0"), is_deleted=False
            ):
                conn.execute(
                    sa.text(
                        """
                        INSERT INTO sales_invoices (
                            id, uuid, company_id, branch_id, invoice_no, date, customer_id,
                            customer_name, grand_total, rounding_amount, status, is_active, is_deleted
                        ) VALUES (
                            :id, :u, 'COMP-SQL', 'BR-SQL', :no, CURRENT_DATE, 'CUST-SQL',
                            'Audit Customer', :gt, :ro, 'Completed', true, :del
                        )
                        """
                    ),
                    {
                        "id": inv_id,
                        "u": str(uuid.uuid4()),
                        "no": inv_no,
                        "gt": grand_total,
                        "ro": round_off,
                        "del": is_deleted,
                    },
                )

            def insert_inv_item(inv_id, prod_id, code, qty, price, tax_amt, tot_amt):
                return conn.execute(
                    sa.text(
                        """
                        INSERT INTO sales_invoice_items (
                            uuid, company_id, branch_id, invoice_id, product_id, code, name,
                            quantity, price, gst_rate, tax_amount, total_amount, is_active, is_deleted
                        ) VALUES (
                            :u, 'COMP-SQL', 'BR-SQL', :inv_id, :pid, :code, :code,
                            :qty, :price, 18.00, :tax, :tot, true, false
                        ) RETURNING id
                        """
                    ),
                    {
                        "u": str(uuid.uuid4()),
                        "inv_id": inv_id,
                        "pid": prod_id,
                        "code": code,
                        "qty": qty,
                        "price": price,
                        "tax": tax_amt,
                        "tot": tot_amt,
                    },
                ).scalar_one()

            def insert_ret(ret_id, ret_no, inv_id, grand_total, status="Completed"):
                conn.execute(
                    sa.text(
                        """
                        INSERT INTO sales_returns (
                            id, uuid, company_id, branch_id, return_no, original_invoice_id,
                            date, tax_total, grand_total, status, is_active, is_deleted
                        ) VALUES (
                            :id, :u, 'COMP-SQL', 'BR-SQL', :no, :inv_id,
                            CURRENT_DATE, 0.00, :gt, :st, true, false
                        )
                        """
                    ),
                    {
                        "id": ret_id,
                        "u": str(uuid.uuid4()),
                        "no": ret_no,
                        "inv_id": inv_id,
                        "gt": grand_total,
                        "st": status,
                    },
                )

            def insert_ret_item(ret_id, inv_item_id, prod_id, code, qty, price, tot_amt):
                conn.execute(
                    sa.text(
                        """
                        INSERT INTO sales_return_items (
                            uuid, company_id, branch_id, return_id, sales_invoice_item_id,
                            product_id, code, name, quantity, price, gst_rate, tax_amount,
                            total_amount, is_active, is_deleted
                        ) VALUES (
                            :u, 'COMP-SQL', 'BR-SQL', :ret_id, :sii_id,
                            :pid, :code, :code, :qty, :price, 18.00, 0.00,
                            :tot, true, false
                        )
                        """
                    ),
                    {
                        "u": str(uuid.uuid4()),
                        "ret_id": ret_id,
                        "sii_id": inv_item_id,
                        "pid": prod_id,
                        "code": code,
                        "qty": qty,
                        "price": price,
                        "tot": tot_amt,
                    },
                )

            # 1. Healthy 2-step full return + ignored Cancelled return
            insert_inv("INV-OK-1", "INV-OK-1", Decimal("300.00"))
            ok1_line = insert_inv_item(
                "INV-OK-1", "PROD-A", "SKU-A", Decimal("3"), Decimal("100.00"),
                Decimal("45.76"), Decimal("300.00"),
            )
            insert_ret("RET-OK-1A", "RET-OK-1A", "INV-OK-1", Decimal("100.00"))
            insert_ret_item(
                "RET-OK-1A", ok1_line, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("100.00"), Decimal("100.00"),
            )
            insert_ret("RET-OK-1B", "RET-OK-1B", "INV-OK-1", Decimal("200.00"))
            insert_ret_item(
                "RET-OK-1B", ok1_line, "PROD-A", "SKU-A",
                Decimal("2"), Decimal("100.00"), Decimal("200.00"),
            )
            insert_ret(
                "RET-CANC-1", "RET-CANC-1", "INV-OK-1", Decimal("999.00"), status="Cancelled"
            )
            insert_ret_item(
                "RET-CANC-1", ok1_line, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("999.00"), Decimal("999.00"),
            )

            # 2. Healthy rounded 3-way split (33.33 + 33.34 = 66.67 == ROUND(100*2/3, 2))
            insert_inv("INV-RND-OK", "INV-RND-OK", Decimal("100.00"))
            rnd_line = insert_inv_item(
                "INV-RND-OK", "PROD-A", "SKU-A", Decimal("3"), Decimal("33.33"),
                Decimal("0.00"), Decimal("100.00"),
            )
            insert_ret("RET-RND-1", "RET-RND-1", "INV-RND-OK", Decimal("33.33"))
            insert_ret_item(
                "RET-RND-1", rnd_line, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("33.33"), Decimal("33.33"),
            )
            insert_ret("RET-RND-2", "RET-RND-2", "INV-RND-OK", Decimal("33.34"))
            insert_ret_item(
                "RET-RND-2", rnd_line, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("33.34"), Decimal("33.34"),
            )

            # 3. Partial over-refund (4 billed @ 100 = 400; 1 returned @ 150 -> +50.00)
            insert_inv("INV-PART-OVER", "INV-PART-OVER", Decimal("400.00"))
            part_line = insert_inv_item(
                "INV-PART-OVER", "PROD-A", "SKU-A", Decimal("4"), Decimal("100.00"),
                Decimal("0.00"), Decimal("400.00"),
            )
            insert_ret("RET-PART-OVER", "RET-PART-OVER", "INV-PART-OVER", Decimal("150.00"))
            insert_ret_item(
                "RET-PART-OVER", part_line, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("150.00"), Decimal("150.00"),
            )

            # 4. Bill-level discount over-refund (gross 100, grand_total 80 -> 40/unit, refund 50)
            insert_inv("INV-DISC-OVER", "INV-DISC-OVER", Decimal("80.00"))
            disc_line = insert_inv_item(
                "INV-DISC-OVER", "PROD-B", "SKU-B", Decimal("2"), Decimal("50.00"),
                Decimal("0.00"), Decimal("100.00"),
            )
            insert_ret("RET-DISC-OVER", "RET-DISC-OVER", "INV-DISC-OVER", Decimal("50.00"))
            insert_ret_item(
                "RET-DISC-OVER", disc_line, "PROD-B", "SKU-B",
                Decimal("1"), Decimal("50.00"), Decimal("50.00"),
            )

            # 5. Over-returned quantity + over-refund (2 billed @ 100, 3 returned for 300)
            insert_inv("INV-QTY-OVER", "INV-QTY-OVER", Decimal("200.00"))
            qty_line = insert_inv_item(
                "INV-QTY-OVER", "PROD-A", "SKU-A", Decimal("2"), Decimal("100.00"),
                Decimal("0.00"), Decimal("200.00"),
            )
            insert_ret("RET-QTY-1", "RET-QTY-1", "INV-QTY-OVER", Decimal("200.00"))
            insert_ret_item(
                "RET-QTY-1", qty_line, "PROD-A", "SKU-A",
                Decimal("2"), Decimal("100.00"), Decimal("200.00"),
            )
            insert_ret("RET-QTY-2", "RET-QTY-2", "INV-QTY-OVER", Decimal("100.00"))
            insert_ret_item(
                "RET-QTY-2", qty_line, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("100.00"), Decimal("100.00"),
            )

            # 6. Legacy NULL link with unique SKU match & partial over-refund (+30.00)
            insert_inv("INV-LEG-UNQ", "INV-LEG-UNQ", Decimal("200.00"))
            insert_inv_item(
                "INV-LEG-UNQ", "PROD-A", "SKU-A", Decimal("2"), Decimal("100.00"),
                Decimal("0.00"), Decimal("200.00"),
            )
            insert_ret("RET-LEG-OVER", "RET-LEG-OVER", "INV-LEG-UNQ", Decimal("130.00"))
            insert_ret_item(
                "RET-LEG-OVER", None, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("130.00"), Decimal("130.00"),
            )

            # 7. Unmatched: NULL link & no matching SKU on invoice
            insert_ret("RET-UNM-NOMATCH", "RET-UNM-NOMATCH", "INV-OK-1", Decimal("99.00"))
            insert_ret_item(
                "RET-UNM-NOMATCH", None, "PROD-C", "SKU-C",
                Decimal("1"), Decimal("99.00"), Decimal("99.00"),
            )

            # 8. Unmatched: NULL link & multiple lines for same SKU on invoice
            insert_inv("INV-MULTI", "INV-MULTI", Decimal("220.00"))
            insert_inv_item(
                "INV-MULTI", "PROD-A", "SKU-A", Decimal("1"), Decimal("100.00"),
                Decimal("0.00"), Decimal("100.00"),
            )
            insert_inv_item(
                "INV-MULTI", "PROD-A", "SKU-A", Decimal("1"), Decimal("120.00"),
                Decimal("0.00"), Decimal("120.00"),
            )
            insert_ret("RET-UNM-AMB", "RET-UNM-AMB", "INV-MULTI", Decimal("120.00"))
            insert_ret_item(
                "RET-UNM-AMB", None, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("120.00"), Decimal("120.00"),
            )

            # 9. Unmatched: original invoice deleted (inactive)
            insert_inv("INV-DEL", "INV-DEL", Decimal("100.00"), is_deleted=True)
            del_line = insert_inv_item(
                "INV-DEL", "PROD-A", "SKU-A", Decimal("1"), Decimal("100.00"),
                Decimal("0.00"), Decimal("100.00"),
            )
            insert_ret("RET-ORPHAN-INV", "RET-ORPHAN-INV", "INV-DEL", Decimal("100.00"))
            insert_ret_item(
                "RET-ORPHAN-INV", del_line, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("100.00"), Decimal("100.00"),
            )

            # 10. Unmatched: broken invoice item link pointing to line on different invoice
            insert_ret("RET-BROKEN-FK", "RET-BROKEN-FK", "INV-PART-OVER", Decimal("50.00"))
            insert_ret_item(
                "RET-BROKEN-FK", ok1_line, "PROD-A", "SKU-A",
                Decimal("1"), Decimal("50.00"), Decimal("50.00"),
            )

            # 11. Unmatched: return header with zero active items
            insert_ret("RET-NO-ITEMS", "RET-NO-ITEMS", "INV-OK-1", Decimal("75.00"))

        with engine.connect() as ro_conn:
            ro_conn.execute(sa.text("SET TRANSACTION READ ONLY"))
            rows = ro_conn.execute(sa.text(audit_sql)).mappings().all()

        by_key = {(r["finding_type"], r["invoice_id"], r["return_nos"]): r for r in rows}

        # Healthy cases must NOT be flagged
        assert not any(
            r["invoice_id"] == "INV-RND-OK" for r in rows
        ), f"Healthy rounded return was falsely flagged: {rows}"
        assert not any(
            r["invoice_id"] == "INV-OK-1" and r["audit_scope"] == "LINE_REFUND_AUDIT"
            for r in rows
        ), f"Healthy INV-OK-1 full return / cancelled return falsely flagged: {rows}"

        # Expected LINE_REFUND_AUDIT rows
        part_row = by_key[("OVER_REFUND_PARTIAL", "INV-PART-OVER", "RET-PART-OVER")]
        assert part_row["charged_for_returned_qty"] == Decimal("100.00")
        assert part_row["refunded_amount"] == Decimal("150.00")
        assert part_row["excess_refund_amount"] == Decimal("50.00")

        disc_row = by_key[("OVER_REFUND_PARTIAL", "INV-DISC-OVER", "RET-DISC-OVER")]
        assert disc_row["charged_line_total"] == Decimal("80.00")
        assert disc_row["charged_for_returned_qty"] == Decimal("40.00")
        assert disc_row["refunded_amount"] == Decimal("50.00")
        assert disc_row["excess_refund_amount"] == Decimal("10.00")

        qty_row = by_key[("OVER_REFUND_AND_OVER_QTY", "INV-QTY-OVER", "RET-QTY-1, RET-QTY-2")]
        assert qty_row["excess_returned_qty"] == Decimal("1.0000")
        assert qty_row["excess_refund_amount"] == Decimal("100.00")

        leg_row = by_key[("OVER_REFUND_PARTIAL", "INV-LEG-UNQ", "RET-LEG-OVER")]
        assert leg_row["charged_for_returned_qty"] == Decimal("100.00")
        assert leg_row["refunded_amount"] == Decimal("130.00")
        assert leg_row["excess_refund_amount"] == Decimal("30.00")

        # Expected UNMATCHED_RETURN rows
        assert ("UNLINKED_NO_PRODUCT_MATCH", "INV-OK-1", "RET-UNM-NOMATCH") in by_key
        assert ("UNLINKED_AMBIGUOUS_MULTI_LINE", "INV-MULTI", "RET-UNM-AMB") in by_key
        assert ("MISSING_OR_INACTIVE_INVOICE", "INV-DEL", "RET-ORPHAN-INV") in by_key
        assert ("BROKEN_INVOICE_ITEM_LINK", "INV-PART-OVER", "RET-BROKEN-FK") in by_key
        assert ("RETURN_WITHOUT_ITEMS", "INV-OK-1", "RET-NO-ITEMS") in by_key
        assert len(rows) == 9, (
            f"Expected exact 9 findings, got {len(rows)}: {list(by_key.keys())}"
        )

        engine.dispose()
    finally:
        EphemeralTenantHarness.drop_ephemeral_database(db_name)
