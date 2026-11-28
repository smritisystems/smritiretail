"""Seed the canonical Manager role referenced by user creation.

Revision ID: v1600_seed_missing_manager_role
Revises: v1596_control_plane_capability_alignment
# @migration_target('control')
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1600_seed_missing_manager_role"
down_revision: str | Sequence[str] | None = "v1596_control_plane_capability_alignment"
branch_labels: str | Sequence[str] | None = ("control",)
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(sa.text("SELECT current_database()")).scalar_one()
        validate_migration_execution("control", database)

    op.execute(
        sa.text(
            """
            INSERT INTO roles (
                id, uuid, name, description, permissions_json, is_system,
                is_deleted, created_at, modified_at
            )
            VALUES (
                'role-manager', 'role-manager', 'Manager',
                'Company and branch business manager.',
                '["pos.sell","inventory.view","inventory.manage","reports.view","staff.manage","settings.manage","purchase.write","roles.manage"]',
                true, false, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
            )
            ON CONFLICT DO NOTHING
            """
        )
    )


def downgrade() -> None:
    raise RuntimeError(
        "Revision v1600 is a forward-only role registry repair. "
        "Restore a verified database backup instead of deleting the Manager role."
    )
