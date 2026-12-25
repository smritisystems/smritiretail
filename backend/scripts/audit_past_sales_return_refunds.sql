/*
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
  Classification: Read-Only Audit Query — Past Sales Return Refunds & Unmatched Returns
*/

-- Read-only audit query (no DML/DDL):
-- 1. Reconstructs authoritative charged line totals per active sales_invoice_items row,
--    including proportional apportionment of bill-level discounts (negative invoice delta)
--    and positive rounding adjustments, matching _resolve_invoice_line_charge_totals().
-- 2. Compares cumulative active refunds per matched invoice line against the prorated
--    charged amount for the cumulative returned quantity (catching partial over-refunds,
--    bill-discount over-refunds, full over-refunds, and over-returned quantities).
-- 3. Explicitly lists unmatched returns (missing/inactive invoice, broken line FK link,
--    product mismatch on line link, unlinked return lines with no SKU match, ambiguous
--    multi-line SKU matches without sales_invoice_item_id, and return headers with no items).

WITH active_invoices AS (
    SELECT
        si.id,
        si.company_id,
        si.branch_id,
        si.invoice_no,
        si.date,
        si.grand_total,
        COALESCE(si.rounding_amount, 0)::NUMERIC(15, 4) AS rounding_amount
    FROM sales_invoices si
    WHERE COALESCE(si.is_deleted, false) = false
      AND LOWER(COALESCE(si.status, '')) NOT IN ('cancelled', 'void', 'voided')
),
invoice_lines_raw AS (
    SELECT
        ai.id AS invoice_id,
        ai.company_id,
        ai.branch_id,
        ai.invoice_no,
        ai.date AS invoice_date,
        ai.grand_total AS inv_grand_total,
        ai.rounding_amount AS inv_round_off,
        sii.id AS invoice_line_id,
        sii.product_id,
        sii.code AS item_code,
        COALESCE(sii.quantity, 0)::NUMERIC(15, 4) AS billed_qty,
        COALESCE(
            sii.total_amount,
            ROUND(
                COALESCE(sii.quantity, 0) * COALESCE(sii.price, 0) + COALESCE(sii.tax_amount, 0),
                2
            )
        )::NUMERIC(15, 2) AS raw_line_total
    FROM active_invoices ai
    JOIN sales_invoice_items sii
      ON sii.invoice_id = ai.id
     AND COALESCE(sii.is_deleted, false) = false
),
invoice_lines_windowed AS (
    SELECT
        ilr.*,
        SUM(ilr.raw_line_total) OVER (PARTITION BY ilr.invoice_id) AS inv_lines_sum,
        SUM(CASE WHEN ilr.raw_line_total > 0 THEN ilr.raw_line_total ELSE 0 END)
            OVER (PARTITION BY ilr.invoice_id) AS eligible_sum,
        ROW_NUMBER() OVER (
            PARTITION BY ilr.invoice_id, CASE WHEN ilr.raw_line_total > 0 THEN 1 ELSE 0 END
            ORDER BY ilr.invoice_line_id ASC
        ) AS pos_rn,
        SUM(CASE WHEN ilr.raw_line_total > 0 THEN 1 ELSE 0 END)
            OVER (PARTITION BY ilr.invoice_id) AS pos_count
    FROM invoice_lines_raw ilr
),
invoice_lines_delta AS (
    SELECT
        ilw.*,
        CASE
            WHEN (COALESCE(ilw.inv_grand_total, ilw.inv_lines_sum) - ilw.inv_lines_sum) < 0
                THEN (COALESCE(ilw.inv_grand_total, ilw.inv_lines_sum) - ilw.inv_lines_sum)
            WHEN (COALESCE(ilw.inv_grand_total, ilw.inv_lines_sum) - ilw.inv_lines_sum) > 0
                 AND ilw.inv_round_off > 0
                THEN LEAST(
                    (COALESCE(ilw.inv_grand_total, ilw.inv_lines_sum) - ilw.inv_lines_sum),
                    ilw.inv_round_off
                )
            ELSE 0::NUMERIC
        END AS apportion_delta
    FROM invoice_lines_windowed ilw
),
invoice_lines_base_adj AS (
    SELECT
        ild.*,
        CASE
            WHEN ild.apportion_delta <> 0
                 AND ild.raw_line_total > 0
                 AND ild.eligible_sum > 0
                THEN ROUND(ild.apportion_delta * ild.raw_line_total / ild.eligible_sum, 2)
            ELSE 0.00::NUMERIC(15, 2)
        END AS base_adj
    FROM invoice_lines_delta ild
),
invoice_lines_eff AS (
    SELECT
        ilb.invoice_id,
        ilb.company_id,
        ilb.branch_id,
        ilb.invoice_no,
        ilb.invoice_date,
        ilb.invoice_line_id,
        ilb.product_id,
        ilb.item_code,
        ilb.billed_qty,
        GREATEST(
            0.00::NUMERIC(15, 2),
            ilb.raw_line_total
            + ilb.base_adj
            + CASE
                WHEN ilb.raw_line_total > 0 AND ilb.pos_rn = ilb.pos_count
                    THEN ilb.apportion_delta - SUM(ilb.base_adj) OVER (PARTITION BY ilb.invoice_id)
                ELSE 0.00::NUMERIC(15, 2)
              END
        )::NUMERIC(15, 2) AS charged_line_total
    FROM invoice_lines_base_adj ilb
),
active_returns AS (
    SELECT
        sr.id AS return_id,
        sr.company_id,
        sr.branch_id,
        sr.return_no,
        sr.original_invoice_id,
        sr.date AS return_date,
        sr.grand_total AS return_grand_total
    FROM sales_returns sr
    WHERE COALESCE(sr.is_deleted, false) = false
      AND LOWER(COALESCE(sr.status, 'completed')) IN (
          'approved', 'processed', 'completed', 'submitted', 'draft', 'confirmed', 'active'
      )
),
active_return_items AS (
    SELECT
        ar.return_id,
        ar.company_id,
        ar.branch_id,
        ar.return_no,
        ar.original_invoice_id,
        ar.return_date,
        sri.id AS return_item_id,
        sri.sales_invoice_item_id,
        sri.product_id,
        sri.code AS item_code,
        COALESCE(sri.quantity, 0)::NUMERIC(15, 4) AS returned_qty,
        COALESCE(sri.total_amount, 0)::NUMERIC(15, 2) AS refunded_amount
    FROM active_returns ar
    JOIN sales_return_items sri
      ON sri.return_id = ar.return_id
     AND COALESCE(sri.is_deleted, false) = false
),
return_item_candidates AS (
    SELECT
        ari.*,
        ai.id AS valid_invoice_id,
        ai.invoice_no,
        ai.date AS invoice_date,
        fk_ile.invoice_line_id AS fk_line_id,
        fk_ile.product_id AS fk_line_product_id,
        (
            SELECT COUNT(*)
            FROM invoice_lines_eff sku_ile
            WHERE sku_ile.invoice_id = ai.id
              AND (
                  (ari.product_id IS NOT NULL AND sku_ile.product_id = ari.product_id)
                  OR (ari.product_id IS NULL AND sku_ile.item_code = ari.item_code)
              )
        ) AS sku_match_count,
        (
            SELECT MIN(sku_ile.invoice_line_id)
            FROM invoice_lines_eff sku_ile
            WHERE sku_ile.invoice_id = ai.id
              AND (
                  (ari.product_id IS NOT NULL AND sku_ile.product_id = ari.product_id)
                  OR (ari.product_id IS NULL AND sku_ile.item_code = ari.item_code)
              )
        ) AS unique_sku_line_id
    FROM active_return_items ari
    LEFT JOIN active_invoices ai
      ON ai.id = ari.original_invoice_id
     AND ai.company_id = ari.company_id
    LEFT JOIN invoice_lines_eff fk_ile
      ON fk_ile.invoice_line_id = ari.sales_invoice_item_id
     AND fk_ile.invoice_id = ai.id
),
return_item_classified AS (
    SELECT
        ric.*,
        CASE
            WHEN ric.valid_invoice_id IS NULL
                THEN NULL
            WHEN ric.sales_invoice_item_id IS NOT NULL AND ric.fk_line_id IS NULL
                THEN NULL
            WHEN ric.sales_invoice_item_id IS NOT NULL
                 AND ric.product_id IS NOT NULL
                 AND ric.fk_line_product_id IS DISTINCT FROM ric.product_id
                THEN NULL
            WHEN ric.sales_invoice_item_id IS NOT NULL
                THEN ric.fk_line_id
            WHEN ric.sku_match_count = 1
                THEN ric.unique_sku_line_id
            ELSE NULL
        END AS matched_invoice_line_id,
        CASE
            WHEN ric.valid_invoice_id IS NULL
                THEN 'MISSING_OR_INACTIVE_INVOICE'
            WHEN ric.sales_invoice_item_id IS NOT NULL AND ric.fk_line_id IS NULL
                THEN 'BROKEN_INVOICE_ITEM_LINK'
            WHEN ric.sales_invoice_item_id IS NOT NULL
                 AND ric.product_id IS NOT NULL
                 AND ric.fk_line_product_id IS DISTINCT FROM ric.product_id
                THEN 'PRODUCT_MISMATCH_ON_LINE_LINK'
            WHEN ric.sales_invoice_item_id IS NULL AND ric.sku_match_count = 0
                THEN 'UNLINKED_NO_PRODUCT_MATCH'
            WHEN ric.sales_invoice_item_id IS NULL AND ric.sku_match_count > 1
                THEN 'UNLINKED_AMBIGUOUS_MULTI_LINE'
            ELSE NULL
        END AS unmatched_reason
    FROM return_item_candidates ric
),
matched_line_aggregates AS (
    SELECT
        ile.company_id,
        ile.branch_id,
        ile.invoice_id,
        ile.invoice_no,
        ile.invoice_date,
        ile.invoice_line_id,
        ile.product_id,
        ile.item_code,
        ile.billed_qty,
        ile.charged_line_total,
        SUM(ric.returned_qty)::NUMERIC(15, 4) AS cum_returned_qty,
        SUM(ric.refunded_amount)::NUMERIC(15, 2) AS cum_refunded_amount,
        COUNT(DISTINCT ric.return_id) AS return_count,
        STRING_AGG(DISTINCT ric.return_no, ', ' ORDER BY ric.return_no) AS return_nos
    FROM return_item_classified ric
    JOIN invoice_lines_eff ile
      ON ile.invoice_line_id = ric.matched_invoice_line_id
    WHERE ric.matched_invoice_line_id IS NOT NULL
    GROUP BY
        ile.company_id,
        ile.branch_id,
        ile.invoice_id,
        ile.invoice_no,
        ile.invoice_date,
        ile.invoice_line_id,
        ile.product_id,
        ile.item_code,
        ile.billed_qty,
        ile.charged_line_total
),
line_refund_findings AS (
    SELECT
        'LINE_REFUND_AUDIT'::TEXT AS audit_scope,
        CASE
            WHEN (mla.cum_refunded_amount - expected.charged_for_returned_qty) > 0
                 AND mla.cum_returned_qty > mla.billed_qty
                THEN 'OVER_REFUND_AND_OVER_QTY'
            WHEN mla.cum_returned_qty > mla.billed_qty
                THEN 'OVER_RETURNED_QTY'
            WHEN (mla.cum_refunded_amount - expected.charged_for_returned_qty) > 0
                 AND mla.cum_returned_qty < mla.billed_qty
                THEN 'OVER_REFUND_PARTIAL'
            ELSE 'OVER_REFUND_FULL'
        END AS finding_type,
        mla.company_id,
        mla.branch_id,
        mla.invoice_id,
        mla.invoice_no,
        mla.invoice_date,
        mla.invoice_line_id,
        mla.product_id,
        mla.item_code,
        mla.billed_qty,
        mla.charged_line_total,
        mla.cum_returned_qty AS returned_qty,
        expected.charged_for_returned_qty,
        mla.cum_refunded_amount AS refunded_amount,
        (mla.cum_refunded_amount - expected.charged_for_returned_qty)::NUMERIC(15, 2) AS excess_refund_amount,
        GREATEST(0::NUMERIC(15, 4), mla.cum_returned_qty - mla.billed_qty) AS excess_returned_qty,
        mla.return_count,
        mla.return_nos
    FROM matched_line_aggregates mla
    CROSS JOIN LATERAL (
        SELECT
            CASE
                WHEN mla.billed_qty > 0
                    THEN ROUND(
                        mla.charged_line_total * LEAST(mla.cum_returned_qty, mla.billed_qty) / mla.billed_qty,
                        2
                    )
                ELSE 0.00::NUMERIC(15, 2)
            END::NUMERIC(15, 2) AS charged_for_returned_qty
    ) expected
    WHERE (mla.cum_refunded_amount - expected.charged_for_returned_qty) > 0
       OR mla.cum_returned_qty > mla.billed_qty
),
unmatched_item_findings AS (
    SELECT
        'UNMATCHED_RETURN'::TEXT AS audit_scope,
        ric.unmatched_reason AS finding_type,
        ric.company_id,
        ric.branch_id,
        ric.original_invoice_id AS invoice_id,
        ric.invoice_no,
        ric.invoice_date,
        ric.sales_invoice_item_id AS invoice_line_id,
        ric.product_id,
        ric.item_code,
        NULL::NUMERIC(15, 4) AS billed_qty,
        NULL::NUMERIC(15, 2) AS charged_line_total,
        ric.returned_qty,
        0.00::NUMERIC(15, 2) AS charged_for_returned_qty,
        ric.refunded_amount,
        ric.refunded_amount AS excess_refund_amount,
        NULL::NUMERIC(15, 4) AS excess_returned_qty,
        1::BIGINT AS return_count,
        ric.return_no AS return_nos
    FROM return_item_classified ric
    WHERE ric.unmatched_reason IS NOT NULL
),
returns_without_items_findings AS (
    SELECT
        'UNMATCHED_RETURN'::TEXT AS audit_scope,
        'RETURN_WITHOUT_ITEMS'::TEXT AS finding_type,
        ar.company_id,
        ar.branch_id,
        ar.original_invoice_id AS invoice_id,
        ai.invoice_no,
        ai.date AS invoice_date,
        NULL::INTEGER AS invoice_line_id,
        NULL::VARCHAR(50) AS product_id,
        NULL::VARCHAR(50) AS item_code,
        NULL::NUMERIC(15, 4) AS billed_qty,
        NULL::NUMERIC(15, 2) AS charged_line_total,
        0.0000::NUMERIC(15, 4) AS returned_qty,
        0.00::NUMERIC(15, 2) AS charged_for_returned_qty,
        COALESCE(ar.return_grand_total, 0)::NUMERIC(15, 2) AS refunded_amount,
        COALESCE(ar.return_grand_total, 0)::NUMERIC(15, 2) AS excess_refund_amount,
        NULL::NUMERIC(15, 4) AS excess_returned_qty,
        1::BIGINT AS return_count,
        ar.return_no AS return_nos
    FROM active_returns ar
    LEFT JOIN active_invoices ai
      ON ai.id = ar.original_invoice_id
     AND ai.company_id = ar.company_id
    WHERE NOT EXISTS (
        SELECT 1
        FROM sales_return_items sri
        WHERE sri.return_id = ar.return_id
          AND COALESCE(sri.is_deleted, false) = false
    )
)
SELECT *
FROM (
    SELECT * FROM line_refund_findings
    UNION ALL
    SELECT * FROM unmatched_item_findings
    UNION ALL
    SELECT * FROM returns_without_items_findings
) audit_rows
ORDER BY audit_scope ASC, company_id ASC, invoice_id ASC, return_nos ASC, invoice_line_id ASC NULLS LAST;
