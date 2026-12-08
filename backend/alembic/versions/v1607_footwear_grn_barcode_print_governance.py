"""Add GRN barcode snapshot and print job GRN audit governance columns.

Revision ID: v1607
Revises: v1606
# @migration_target('tenant')
"""

import sqlalchemy as sa

from alembic import op

revision = "v1607"
down_revision = "v1606"
branch_labels = None
depends_on = None


def _has_column(inspector: sa.Inspector, table_name: str, column_name: str) -> bool:
    return any(col.get("name") == column_name for col in inspector.get_columns(table_name))


def _has_index(inspector: sa.Inspector, table_name: str, index_name: str) -> bool:
    return any(idx.get("name") == index_name for idx in inspector.get_indexes(table_name))


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "purchase_receipt_items" in tables:
        if not _has_column(inspector, "purchase_receipt_items", "barcode"):
            op.add_column("purchase_receipt_items", sa.Column("barcode", sa.String(100), nullable=True))

    if "barcode_print_jobs" in tables:
        if not _has_column(inspector, "barcode_print_jobs", "source_type"):
            op.add_column(
                "barcode_print_jobs",
                sa.Column("source_type", sa.String(32), nullable=False, server_default=sa.text("'GRN'")),
            )
        if not _has_column(inspector, "barcode_print_jobs", "grn_id"):
            op.add_column("barcode_print_jobs", sa.Column("grn_id", sa.String(50), nullable=True))
        if not _has_column(inspector, "barcode_print_jobs", "reprint_reason"):
            op.add_column("barcode_print_jobs", sa.Column("reprint_reason", sa.Text(), nullable=True))
        if not _has_index(inspector, "barcode_print_jobs", "ix_barcode_print_jobs_grn_id"):
            op.create_index("ix_barcode_print_jobs_grn_id", "barcode_print_jobs", ["grn_id"])

    if "print_histories" in tables:
        if not _has_column(inspector, "print_histories", "grn_id"):
            op.add_column("print_histories", sa.Column("grn_id", sa.String(50), nullable=True))
        if not _has_column(inspector, "print_histories", "grn_item_id"):
            op.add_column("print_histories", sa.Column("grn_item_id", sa.String(50), nullable=True))
        if not _has_column(inspector, "print_histories", "reprint_reason"):
            op.add_column("print_histories", sa.Column("reprint_reason", sa.Text(), nullable=True))
        if not _has_index(inspector, "print_histories", "ix_print_histories_grn_item_id"):
            op.create_index("ix_print_histories_grn_item_id", "print_histories", ["grn_item_id"])


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())

    if "print_histories" in tables:
        if _has_index(inspector, "print_histories", "ix_print_histories_grn_item_id"):
            op.drop_index("ix_print_histories_grn_item_id", table_name="print_histories")
        if _has_column(inspector, "print_histories", "reprint_reason"):
            op.drop_column("print_histories", "reprint_reason")
        if _has_column(inspector, "print_histories", "grn_item_id"):
            op.drop_column("print_histories", "grn_item_id")
        if _has_column(inspector, "print_histories", "grn_id"):
            op.drop_column("print_histories", "grn_id")

    if "barcode_print_jobs" in tables:
        if _has_index(inspector, "barcode_print_jobs", "ix_barcode_print_jobs_grn_id"):
            op.drop_index("ix_barcode_print_jobs_grn_id", table_name="barcode_print_jobs")
        if _has_column(inspector, "barcode_print_jobs", "reprint_reason"):
            op.drop_column("barcode_print_jobs", "reprint_reason")
        if _has_column(inspector, "barcode_print_jobs", "grn_id"):
            op.drop_column("barcode_print_jobs", "grn_id")
        if _has_column(inspector, "barcode_print_jobs", "source_type"):
            op.drop_column("barcode_print_jobs", "source_type")

    if "purchase_receipt_items" in tables:
        if _has_column(inspector, "purchase_receipt_items", "barcode"):
            op.drop_column("purchase_receipt_items", "barcode")
