"""
Project      : SMRITI Retail OS
Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
Designation  : Chief Systems Architect & Creator
Email        : support@smritibooks.com
Websites     : smritibooks.com | erpnbook.com | aitdl.com
Version      : 1.0.0
Created      : 2026-12-26
Modified     : 2026-12-26
Copyright    : © SMRITIBooks.com. All Rights Reserved.
License      : Proprietary Commercial Software
Classification: Alembic Tenant Migration — Cost Mask Cipher & POS Hotkey Params (Track 1D)

Revision ID: v1626_cost_mask_cipher_and_pos_params
Revises: v1625_invoice_payment_amendments
# @migration_target('tenant')
Create Date: 2026-12-26
"""

from collections.abc import Sequence

import sqlalchemy as sa
from sqlalchemy import text

from alembic import context, op
from alembic.migration_contract import validate_migration_execution

revision: str = "v1626_cost_mask_cipher_and_pos_params"
down_revision: str | Sequence[str] | None = "v1625_invoice_payment_amendments"
branch_labels: str | Sequence[str] | None = None
depends_on = None


def upgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.execute(
        sa.text(
            """
            INSERT INTO system_parameters (
                id, uuid, company_id, branch_id, terminal_id, param_code, canonical_code,
                category, category_name, description, data_type, mutability,
                profile_type, val_text, scope_level, is_locked, display_order,
                default_value, version, is_active, is_deleted, created_at, modified_at
            )
            VALUES (
                'SP-GLOBAL-PolicyCostMaskCipher-COMMON',
                gen_random_uuid()::text,
                NULL, NULL, 'COMMON',
                'PolicyCostMaskCipher',
                'SMRITI.CATALOG.PRICING.POLICY_COST_MASK_CIPHER',
                '04. Item Master',
                'Item Master',
                '10-character digit substitution cipher (0..9) used to mask item cost prices for POS cashiers and thermal shelf/box labels.',
                'Text',
                'Variable',
                'COMMON',
                'ABCDEFGHIJ',
                'GLOBAL',
                FALSE,
                901,
                'ABCDEFGHIJ',
                1,
                TRUE,
                FALSE,
                NOW(),
                NOW()
            )
            ON CONFLICT (id) DO UPDATE SET
                canonical_code = EXCLUDED.canonical_code,
                description = EXCLUDED.description,
                default_value = EXCLUDED.default_value,
                val_text = COALESCE(system_parameters.val_text, EXCLUDED.val_text),
                modified_at = NOW();
            """
        )
    )

    op.execute(
        sa.text(
            """
            INSERT INTO system_parameters (
                id, uuid, company_id, branch_id, terminal_id, param_code, canonical_code,
                category, category_name, description, data_type, mutability,
                profile_type, val_boolean, scope_level, is_locked, display_order,
                default_value, version, is_active, is_deleted, created_at, modified_at
            )
            VALUES (
                'SP-GLOBAL-InstantCashCheckoutF7-COMMON',
                gen_random_uuid()::text,
                NULL, NULL, 'COMMON',
                'InstantCashCheckoutF7',
                'SMRITI.BILLING.INSTANT_CASH_CHECKOUT_F7',
                '11. Billing',
                'Billing',
                'When ON, F7 executes immediate Exact Cash checkout. When OFF, F7 opens the Settlement modal pre-selected on Cash.',
                'Boolean',
                'Variable',
                'COMMON',
                TRUE,
                'GLOBAL',
                FALSE,
                902,
                'true',
                1,
                TRUE,
                FALSE,
                NOW(),
                NOW()
            )
            ON CONFLICT (id) DO UPDATE SET
                canonical_code = EXCLUDED.canonical_code,
                description = EXCLUDED.description,
                default_value = EXCLUDED.default_value,
                val_boolean = COALESCE(system_parameters.val_boolean, EXCLUDED.val_boolean),
                modified_at = NOW();
            """
        )
    )

    op.execute(
        sa.text(
            "ALTER TABLE system_parameters DROP CONSTRAINT IF EXISTS chk_system_parameters_cost_mask_cipher_len;"
        )
    )
    op.create_check_constraint(
        "chk_system_parameters_cost_mask_cipher_len",
        "system_parameters",
        "param_code <> 'PolicyCostMaskCipher' OR char_length(trim(coalesce(val_text, ''))) = 10",
    )


def downgrade() -> None:
    if not context.is_offline_mode():
        database = op.get_bind().execute(text("SELECT current_database()")).scalar_one()
        validate_migration_execution("tenant", database)

    op.drop_constraint(
        "chk_system_parameters_cost_mask_cipher_len",
        "system_parameters",
        type_="check",
    )
    op.execute(
        sa.text(
            "DELETE FROM system_parameters WHERE id IN ("
            "'SP-GLOBAL-PolicyCostMaskCipher-COMMON',"
            "'SP-GLOBAL-InstantCashCheckoutF7-COMMON'"
            ")"
        )
    )
