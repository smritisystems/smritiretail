"""Restore item barcode price-book entry link.

Revision ID: v1602
Revises: v1601
# @migration_target('tenant')
"""

from alembic import op
import sqlalchemy as sa


revision = "v1602"
down_revision = "v1601_restore_tenant_customer_columns"
branch_labels = None
depends_on = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "item_barcodes" not in tables:
        return

    columns = {column["name"] for column in inspector.get_columns("item_barcodes")}
    if "price_book_entry_id" not in columns:
        op.add_column(
            "item_barcodes",
            sa.Column("price_book_entry_id", sa.String(length=50), nullable=True),
        )
        inspector = sa.inspect(bind)

    indexes = {index["name"] for index in inspector.get_indexes("item_barcodes")}
    if "ix_item_barcodes_price_book_entry_id" not in indexes:
        op.create_index(
            "ix_item_barcodes_price_book_entry_id",
            "item_barcodes",
            ["price_book_entry_id"],
            unique=False,
        )

    constraints = {constraint["name"] for constraint in inspector.get_foreign_keys("item_barcodes")}
    if (
        "fk_item_barcodes_price_book_entry" not in constraints
        and "price_book_entries" in tables
    ):
        op.create_foreign_key(
            "fk_item_barcodes_price_book_entry",
            "item_barcodes",
            "price_book_entries",
            ["price_book_entry_id"],
            ["id"],
            ondelete="SET NULL",
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    tables = set(inspector.get_table_names())
    if "item_barcodes" not in tables:
        return

    constraints = {constraint["name"] for constraint in inspector.get_foreign_keys("item_barcodes")}
    if "fk_item_barcodes_price_book_entry" in constraints:
        # UMGP:DESTRUCTIVE_APPROVED
        op.drop_constraint(
            "fk_item_barcodes_price_book_entry",
            "item_barcodes",
            type_="foreignkey",
        )

    indexes = {index["name"] for index in inspector.get_indexes("item_barcodes")}
    if "ix_item_barcodes_price_book_entry_id" in indexes:
        # UMGP:DESTRUCTIVE_APPROVED
        op.drop_index(
            "ix_item_barcodes_price_book_entry_id",
            table_name="item_barcodes",
        )

    columns = {column["name"] for column in inspector.get_columns("item_barcodes")}
    if "price_book_entry_id" in columns:
        # UMGP:DESTRUCTIVE_APPROVED
        op.drop_column("item_barcodes", "price_book_entry_id")
