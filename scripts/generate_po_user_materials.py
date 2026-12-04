from __future__ import annotations

import base64
import struct
from html import escape
from pathlib import Path

from playwright.sync_api import sync_playwright
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "docs" / "presentations"
PDF_PATH = OUTPUT / "Purchase_Order_User_Manual.pdf"
PPTX_PATH = OUTPUT / "Purchase_Order_Workflow_User_Guide.pptx"
SCREENSHOTS = ROOT / "docs" / "walkthrough"

NAVY = "14233B"
BLUE = "2857A4"
CYAN = "14B8A6"
INK = "243247"
MUTED = "64748B"
PALE = "F1F5F9"
WHITE = "FFFFFF"
AMBER = "FFF4D6"
RED = "FDECEC"
GREEN = "E7F7EF"

MANUAL_PAGES = [
    {
        "kicker": "START HERE",
        "title": "Purchase order workflow",
        "intro": "A practical guide for buyers, purchase managers, approvers, warehouse receivers, and finance teams using Purchase Studio.",
        "blocks": [
            ("flow", [
                "Plan & source",
                "Create DRAFT",
                "Submit",
                "Approval*",
                "Confirm",
                "Barcode",
                "Receive in GRN",
            ]),
        ],
    },
    {
        "kicker": "BEFORE YOU BEGIN",
        "title": "Roles and preparation",
        "intro": "Gather the commercial and catalog information before entering an order. Use the least-privilege role assigned by your organization.",
        "blocks": [
            ("table", ["Role / team", "Typical responsibility"], [
                ["Buyer / Purchase Executive", "Prepare a draft, check products and quantities, and coordinate supplier details. Draft editing is permission-controlled."],
                ["Manager / Sysadmin", "Submit and confirm a PO when authorized; review exceptions and release orders."],
                ["Designated approver", "Review a threshold-triggered request under the company's approval policy."],
                ["Warehouse / receiving", "Record actual delivered quantities and condition in Goods Receipt (GRN)."],
                ["Accounts / finance", "Match the supplier bill to the PO and receipt, then record payment through the finance workflow."],
            ]),
            ("bullets", "Check before creating", [
                "Supplier is correct and active; use the approved supplier record.",
                "Receiving warehouse, branch, expected delivery date, and currency are known.",
                "Correct item, article/style, variant, size scale, unit, rate, tax, freight, and payment terms are available.",
                "Commercial quote or requisition is approved internally where your process requires it.",
            ]),
            ("callout", "Maker-checker", "Do not use another person's credentials. The application enforces role permissions at the service/API boundary."),
            ("small", "This manual describes the current Purchase Studio workflow. Company policy, role permissions, and menu visibility may differ by tenant."),
        ],
    },
    {
        "kicker": "CREATE",
        "title": "Start a purchase order",
        "intro": "Open Purchase Studio and select Generate PO. Choose the entry mode that matches the goods you are ordering.",
        "blocks": [
            ("steps", "Common header steps", [
                "Open Purchase Studio → Generate PO.",
                "Choose By item for individual product/barcode lines, or By size for footwear/apparel assortments.",
                "Select the supplier and verify the order number, order date, expected delivery date, warehouse, currency, and buyer details.",
                "Review supplier commercial terms. Confirm freight, payment, delivery, and tax treatment before adding lines.",
            ]),
            ("image", "Standard PO entry screen: supplier, delivery, and item-line controls.", "purchase/evidence/po_standard_active_view.png"),
            ("callout", "Numbering", "Use the number shown by the application. If a duplicate-number warning appears, do not repeatedly resubmit; follow the displayed recovery guidance and confirm the saved PO in Workspace."),
            ("small", "Purchase requisitions and supplier quotations can support sourcing and comparison before PO generation. They are optional when your organization's process does not require them."),
        ],
    },
    {
        "kicker": "ITEM ENTRY",
        "title": "Enter and validate the lines",
        "intro": "The two entry modes produce a purchase order; they differ only in how product quantities are entered.",
        "blocks": [
            ("table", ["By item", "By size"], [
                ["Add one row per item / SKU or barcode. Search the catalog or use the item finder; verify the selected variant.", "Choose the matching size scale, then enter quantity for each size under the correct article and color."],
                ["Enter quantity, unit rate, tax, and delivery information for each line.", "Check the total pairs, each size quantity, rate, tax, and article/color grouping."],
                ["Use grid import only with reviewed, correctly mapped columns; resolve product matches before committing.", "Clipboard / spreadsheet import is supported; resolve item matches and inspect the resulting matrix before saving."],
            ]),
            ("bullets", "Before saving, verify", [
                "No unintended duplicate or wrong-variant lines.",
                "All quantities are positive and in the expected unit.",
                "Rates, tax, freight/other charges, and computed totals are correct.",
                "Delivery destination and supplier-facing instructions are correct; keep internal notes out of supplier-facing terms.",
            ]),
            ("callout", "New articles", "If entering a provisional/new article, complete the required product, category, and unit details. Resolve any catalog or variant validation message before proceeding."),
            ("image", "Sizewise Purchase Studio: enter quantities against the selected size scale.", "purchase/evidence/po_sizewise_active_view.png"),
        ],
    },
    {
        "kicker": "SAVE & SUBMIT",
        "title": "Draft, submit, and confirm",
        "intro": "A DRAFT is editable and not yet authorized for fulfillment. Submission and confirmation are separate lifecycle steps.",
        "blocks": [
            ("flow", ["DRAFT", "SUBMITTED", "approval (if triggered)", "CONFIRMED"]),
            ("steps", "Standard operating sequence", [
                "Select Save Draft when details still need review. The PO should appear under Workspace → Draft.",
                "Review the saved order and make permitted corrections while it is DRAFT (or SUBMITTED where your role permits editing).",
                "An authorized Manager or Sysadmin selects Submit from Workspace, or uses Save & Confirm after reviewing a new order.",
                "Confirm only when the order is approved and ready to be issued to the supplier. Check the resulting status in Workspace.",
            ]),
            ("callout", "Do not assume success", "If Save & Confirm displays an error, the draft may already have been saved or submitted. Open Workspace, search by PO number, check status, and continue from that status instead of creating a duplicate."),
            ("callout", "Important", "A purchase order authorizes an order; it does not receive stock or record a supplier invoice. Confirm the PO before receiving against it."),
            ("small", "Never treat a DRAFT or SUBMITTED PO as permission to receive goods. The PO must be CONFIRMED first."),
        ],
    },
    {
        "kicker": "THRESHOLD APPROVAL",
        "title": "When extra approval is required",
        "intro": "Approval limits and approver roles are company policy. This guide deliberately does not prescribe monetary limits.",
        "blocks": [
            ("steps", "If the PO is flagged for approval", [
                "Keep the PO in SUBMITTED status; do not create a replacement PO or try to bypass the approval.",
                "Record the PO number and any approval request number/message shown by the application.",
                "Send the request to the designated company approver and follow your internal authorization procedure.",
                "After approval is recorded, an authorized Manager or Sysadmin confirms the PO from Workspace.",
                "If the approval request is not visible or the application reports an approval conflict, stop and contact your procurement/system administrator.",
            ]),
            ("callout", "Current interface limitation", "Threshold enforcement can leave a PO SUBMITTED while approval is pending. The approval request/decision is not yet fully integrated into a dedicated end-user PO approval screen. Do not rely on the legacy Approval Matrix queue to approve threshold requests; escalate through your authorized administrator workflow."),
            ("small", "Only an authorized company administrator should configure PURCHASE_ORDER approval policies. Agree and document thresholds, currency, role hierarchy, and effective date before activation."),
        ],
    },
    {
        "kicker": "NEW ARTICLES & BARCODES",
        "title": "New article? Add barcode after confirmation",
        "intro": "A barcode is not required to draft a new article PO. The item must be promoted into the catalog before barcode assignment.",
        "blocks": [
            ("steps", "New article barcode workflow", [
                "Choose New Article in the PO entry screen. Enter the article number/SKU, product name, category, unit, and required product details.",
                "Save the PO as a draft without a barcode. Recheck that article number and SKU are unique and the size/color details are correct.",
                "When an authorized user confirms the PO, the system creates the Item Master article, variant, and catalog product from the provisional line. The barcode remains unassigned.",
                "After confirmation, open Workspace and select Attach barcode. A Manager or Sysadmin can assign a supplier barcode or generate an internal Code 128.",
                "Complete barcode assignment before creating or posting any GRN. Check that the code resolves to the intended item and variant.",
            ]),
            ("table", ["Barcode source", "What to do"], [
                ["Supplier barcode", "Scan or enter the supplier's code, choose its correct type (for example EAN-13 or Code 128), and assign it to the matching variant."],
                ["Internal barcode", "Generate a unique internal Code 128 when no supplier code is available; print labels through the approved barcode-label process."],
            ]),
            ("callout", "One barcode per sellable variant", "If each size has its own barcode, each size must exist as a separate canonical variant/SKU. A sizewise article-and-color row may represent several sizes together; do not attach one barcode to that grouped row as a substitute for size-level variants. Use separate item/variant lines or ask Item Master to set them up."),
            ("callout", "If confirmation or assignment is blocked", "A duplicate article/SKU or a missing/inactive canonical variant must be resolved by the Item Master team. Do not invent a duplicate code, reuse another variant's barcode, or try to attach a barcode after receiving has started."),
            ("image", "Attach barcode dialog shown with a sample PO. Select the barcode source and type, enter the supplier code, then choose Assign.", "purchase/evidence/16_po_attach_barcode_dialog_training.png"),
        ],
    },
    {
        "kicker": "ISSUE THE ORDER",
        "title": "Workspace, print, and supplier",
        "intro": "Workspace is the operational list for finding an order, checking its status, and taking available lifecycle actions.",
        "blocks": [
            ("steps", "Find and issue a PO", [
                "Open Purchase Studio → Workspace and choose All orders or the relevant status tab.",
                "Search by PO number, supplier, or notes. Verify the supplier and status before acting.",
                "For a confirmed order, open Print / Print Preview and check the PO number, supplier, items, sizes, quantities, rates, tax, totals, destination, delivery date, and terms.",
                "Use the approved print template. Print or save as PDF using the browser print dialog; check page size and all pages.",
                "Send the approved PO to the supplier using your organization's authorized communication process and retain the issued copy.",
            ]),
            ("callout", "Print check", "A preview or printed PO is not proof that the supplier accepted it. Follow the organization's supplier acknowledgment and audit-retention process."),
            ("image", "Workspace: locate the PO, check its status, and open available actions.", "purchase/evidence/01_po_workspace_overview.png"),
        ],
    },
    {
        "kicker": "RECEIVING",
        "title": "Receive against the PO (GRN)",
        "intro": "Warehouse staff record what physically arrived; the receipt updates stock and the PO's receiving status.",
        "blocks": [
            ("steps", "Receive goods", [
                "From a CONFIRMED PO in Workspace, select Receive (GRN), or open the GRN workspace and select the PO.",
                "Match the delivery to the supplier, PO lines, item/variant, quantities, and delivery documents.",
                "Enter actual quantities received and record shortage, damage, or other discrepancies accurately.",
                "Review warehouse, receipt date, tax/cost details, freight/landed cost, and supporting documents.",
                "Post the GRN only after checking the receipt. Confirm that the receipt and PO status update as expected.",
            ]),
            ("flow", ["CONFIRMED", "PARTIALLY_RECEIVED", "RECEIVED"]),
            ("callout", "Partial delivery", "Partial receipts are supported, but remaining-line reconciliation and follow-up are a known operational gap. Review Pending Delivery / inward reports and track outstanding quantities with your receiving team."),
            ("small", "Do not post a receipt for quantities not physically received. Do not use a PO cancellation to correct stock already posted; use the governed return/debit-note process."),
        ],
    },
    {
        "kicker": "INVOICE & EXCEPTIONS",
        "title": "Match bills and handle changes",
        "intro": "After receiving, Finance links and checks the supplier bill. Do not treat the PO as a supplier invoice or payment record.",
        "blocks": [
            ("bullets", "Three-way invoice check", [
                "PO: ordered products, approved quantities, and agreed rates.",
                "GRN: quantities actually received and accepted.",
                "Supplier bill: invoiced quantities, prices, GST, and totals.",
                "Resolve quantity, rate, or tax mismatches before posting or paying the bill.",
            ]),
            ("table", ["Situation", "Correct action"], [
                ["PO still DRAFT", "Edit the draft and recheck all totals before submission."],
                ["PO SUBMITTED, approval pending", "Do not duplicate or confirm. Follow the threshold approval procedure on page 6."],
                ["PO CONFIRMED, terms/items must change", "Use the formal Amend workflow; it creates a replacement revision and supersedes the original."],
                ["PO not received and must be stopped", "Use Workspace → Cancel, choose a reason, and verify CANCELLED status."],
                ["Goods already received or damaged", "Use the governed return/debit-note process; do not cancel the received PO."],
                ["Supplier bill differs from PO/GRN", "Pause posting/payment and resolve through the authorized purchasing/finance discrepancy process."],
            ]),
            ("image", "Three-way reconciliation compares the purchase order, GRN, and supplier invoice.", "procurement/evidence/procurement_cycle_step6_three_way_match.png"),
        ],
    },
    {
        "kicker": "QUICK REFERENCE",
        "title": "Release checklist & support",
        "intro": "Use this check before the PO is sent to a supplier and again before goods are posted into stock.",
        "blocks": [
            ("bullets", "Before confirming / issuing", [
                "Supplier, order number, branch, warehouse, and delivery date are correct.",
                "All products / variants / sizes, quantities, rates, taxes, freight, and totals are checked.",
                "Commercial terms and approval are in place; no pending threshold approval remains.",
                "PO status is CONFIRMED and the print preview matches the saved order.",
            ]),
            ("bullets", "Before posting a GRN", [
                "Physical delivery is matched to the confirmed PO.",
                "Only actual accepted quantities are recorded; discrepancies are documented.",
                "Receipt warehouse, costs, and supporting records are checked.",
                "After posting, the PO/GRN status and pending balance are reviewed.",
            ]),
            ("table", ["Status", "Meaning / next step"], [
                ["DRAFT", "Not submitted; edit and review."],
                ["SUBMITTED", "Waiting for authorized confirmation or required threshold approval."],
                ["CONFIRMED", "Approved for supplier fulfillment; can be received."],
                ["PARTIALLY_RECEIVED", "Some quantity received; reconcile remaining delivery."],
                ["RECEIVED", "Receipt completed; continue bill matching / finance."],
                ["CANCELLED", "Stopped or superseded; use a replacement PO if required."],
            ]),
            ("callout", "Need help?", "Give your administrator the PO number, current status, exact error message, supplier, and whether a GRN has been posted. Never share passwords or bypass a financial control."),
            ("small", "Companion presentation: Purchase_Order_Workflow_User_Guide.pptx  •  Prepared 4 December 2026"),
        ],
    },
]

SLIDES = [
    {
        "title": "Purchase order workflow",
        "subtitle": "A user guide from planning through receipt and invoice matching",
        "cards": [
            ("THE CONTROL", "Create → review → approve → confirm → receive → match bill"),
            ("KEY RULE", "A draft is not an authorization to order or receive stock."),
        ],
        "flow": ["Plan", "Draft", "Submit", "Approve*", "Confirm", "Barcode", "GRN", "Match bill"],
    },
    {
        "title": "Who does what?",
        "subtitle": "Keep purchasing, approval, receiving, and finance responsibilities clear.",
        "bullets": [
            "Buyer / Purchase Executive: prepare and validate the draft.",
            "Manager / Sysadmin: submit and confirm when authorized.",
            "Designated approver: decide threshold exceptions under company policy.",
            "Warehouse: record actual quantities and condition in GRN.",
            "Finance: three-way match the PO, GRN, and supplier bill.",
        ],
        "note": "The application enforces access by role. Never share credentials.",
    },
    {
        "title": "Prepare the PO",
        "subtitle": "Gather the facts before entering line items.",
        "bullets": [
            "Verify supplier, branch, warehouse, delivery date, and currency.",
            "Confirm article / SKU / variant and size scale against the catalog.",
            "Agree quantities, unit rates, GST, freight, and commercial terms.",
            "Use the approved requisition / quotation process when required.",
        ],
        "screenshot": "purchase/evidence/po_standard_active_view.png",
        "screenshot_caption": "Purchase Studio standard PO entry screen",
        "note": "Do not invent approval thresholds; they are set by company policy.",
    },
    {
        "title": "Choose an entry mode",
        "subtitle": "Purchase Studio → Generate PO",
        "cards": [
            ("BY ITEM", "One row per item or SKU. Review selected variant, quantity, unit rate, tax, and line total."),
            ("BY SIZE", "Choose the correct size scale. Enter quantities by size for each article and color."),
        ],
        "bullets": [
            "Grid / clipboard imports need product resolution and a careful review.",
            "Review the header, warehouse, delivery, terms, and calculated total before saving.",
        ],
    },
    {
        "title": "Draft to confirmation",
        "subtitle": "The order moves through distinct lifecycle states.",
        "flow": ["DRAFT", "SUBMITTED", "Approval if required", "CONFIRMED"],
        "bullets": [
            "Save Draft for an order that still needs review.",
            "An authorized Manager / Sysadmin submits and confirms.",
            "After an error, check Workspace before retrying; the PO may already exist.",
        ],
    },
    {
        "title": "Threshold approval",
        "subtitle": "Use the tenant's authorized approval policy—never guess the amount or role.",
        "steps": [
            "Keep the PO SUBMITTED if approval is pending.",
            "Capture PO number and approval request reference.",
            "Route the request to the designated approver.",
            "After approval is recorded, an authorized Manager confirms in Workspace.",
        ],
        "note": "Current UI limitation: threshold request decisions are not fully integrated into a dedicated end-user PO approval screen. If the request is not visible, stop and contact the administrator. Do not use the legacy Approval Matrix queue to approve it.",
    },
    {
        "title": "New article: add its barcode",
        "subtitle": "A barcode is optional while drafting. The new catalog record is created on confirmation.",
        "bullets": [
            "Enter the new article/SKU, product name, category, unit, and required item details; check the code is unique.",
            "Save the draft without a barcode. On PO confirmation, the system promotes the provisional line into Item Master, a variant, and a catalog product.",
            "After confirmation, a Manager / Sysadmin uses Workspace → Attach barcode before any GRN starts.",
            "Choose Supplier barcode and scan/enter its correct type, or Generate internal code for a unique internal Code 128.",
            "For footwear/apparel with a different code per size, each size must be a separate canonical variant/SKU. Do not put multiple size codes on a grouped article/color row.",
        ],
        "screenshot": "purchase/evidence/16_po_attach_barcode_dialog_training.png",
        "screenshot_caption": "Attach barcode dialog (sample PO; supplier barcode option)",
        "note": "Do not replace an existing primary barcode. Resolve duplicate article/SKU or missing variant problems in Item Master; barcode assignment is blocked after receiving starts.",
    },
    {
        "title": "Print and issue",
        "subtitle": "Send only the confirmed, reviewed document.",
        "bullets": [
            "Purchase Studio → Workspace → find and open the PO.",
            "Verify status, supplier, PO number, items, sizes, quantities, rates, tax, total, warehouse, and terms.",
            "Use the approved print template; check A4 page layout and every page.",
            "Send through your organization's approved supplier communication channel.",
        ],
        "screenshot": "purchase/evidence/01_po_workspace_overview.png",
        "screenshot_caption": "PO Workspace with status tabs and order actions",
        "note": "A printout is not proof that the supplier accepted the order.",
    },
    {
        "title": "Receive with GRN",
        "subtitle": "Record what arrived—not what was ordered.",
        "flow": ["CONFIRMED", "PARTIALLY_RECEIVED", "RECEIVED"],
        "bullets": [
            "Start from Receive (GRN) in Workspace or select the PO in GRN.",
            "Match delivered goods to PO lines and record actual accepted quantity.",
            "Document shortages, damage, and landed cost; review before posting.",
            "Review pending inward quantities after a partial delivery.",
        ],
        "screenshot": "procurement/evidence/procurement_cycle_step4_grn_studio_inward.png",
        "screenshot_caption": "Goods Receipt (GRN) entry screen",
        "note": "Partial receipts are supported; remaining-line follow-up/reconciliation is an identified operational gap.",
    },
    {
        "title": "Match the supplier bill",
        "subtitle": "Finance checks the three records before payment.",
        "cards": [
            ("PO", "What was authorized?"),
            ("GRN", "What was received?"),
            ("BILL", "What did the supplier invoice?"),
        ],
        "screenshot": "procurement/evidence/procurement_cycle_step6_three_way_match.png",
        "screenshot_caption": "Three-way PO, GRN, and supplier invoice reconciliation",
        "bullets": [
            "Resolve quantity, rate, GST, and total mismatches before posting/payment.",
            "The PO is not itself a supplier bill or a payment record.",
        ],
    },
    {
        "title": "Exceptions & final checks",
        "subtitle": "Choose the controlled workflow that matches the situation.",
        "bullets": [
            "DRAFT: edit and review.",
            "Approval pending: keep SUBMITTED; escalate to designated approver/admin.",
            "CONFIRMED change: use formal Amend; review the new revision.",
            "Stop an unreceived order: Cancel with a reason.",
            "Received/damaged goods: return/debit-note process, not PO cancellation.",
        ],
        "note": "Before issue: verify vendor, warehouse, quantities, terms, approval, CONFIRMED status, and print preview.",
    },
]


def _html_block(block: tuple) -> str:
    kind, *data = block
    if kind == "image":
        image_path = SCREENSHOTS / data[1]
        encoded_image = base64.b64encode(image_path.read_bytes()).decode("ascii")
        return (
            '<figure class="screenshot">'
            f'<img src="data:image/png;base64,{encoded_image}" alt="{escape(data[0])}">'
            f'<figcaption>{escape(data[0])}</figcaption></figure>'
        )
    if kind == "flow":
        return '<div class="flow">' + "".join(
            f'<span>{escape(item)}</span>' for item in data[0]
        ) + "</div>"
    if kind == "callout":
        return (
            '<div class="callout"><strong>'
            + escape(data[0])
            + "</strong><p>"
            + escape(data[1])
            + "</p></div>"
        )
    if kind == "small":
        return f'<p class="small">{escape(data[0])}</p>'
    if kind in ("bullets", "steps"):
        title, items = data
        tag = "ol" if kind == "steps" else "ul"
        return (
            f"<h2>{escape(title)}</h2><{tag}>"
            + "".join(f"<li>{escape(item)}</li>" for item in items)
            + f"</{tag}>"
        )
    if kind == "table":
        headers, rows = data
        head = "".join(f"<th>{escape(cell)}</th>" for cell in headers)
        body = "".join(
            "<tr>" + "".join(f"<td>{escape(cell)}</td>" for cell in row) + "</tr>"
            for row in rows
        )
        return f'<table><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table>'
    return ""


def build_pdf() -> None:
    css = """
    @page { size: A4; margin: 15mm 16mm 15mm; }
    * { box-sizing: border-box; }
    body { font-family: "Segoe UI", Arial, sans-serif; color: #243247; font-size: 10.4pt; line-height: 1.48; margin: 0; }
    .page { position: relative; min-height: 265mm; padding: 1mm 0 12mm; break-after: page; page-break-after: always; }
    .topline { color: #2857A4; font-weight: 700; font-size: 8pt; letter-spacing: 1.4px; text-transform: uppercase; margin-bottom: 5mm; }
    h1 { font-size: 28pt; line-height: 1.1; color: #14233B; margin: 0 0 5mm; }
    .intro { font-size: 12pt; color: #52647B; margin: 0 0 8mm; max-width: 165mm; }
    h2 { font-size: 13pt; color: #14233B; margin: 6mm 0 2mm; }
    p { margin: 0 0 3mm; }
    ul, ol { margin: 2mm 0 5mm; padding-left: 6mm; }
    li { margin: 0 0 2.2mm; padding-left: 1mm; }
    table { width: 100%; border-collapse: collapse; margin: 4mm 0 6mm; font-size: 9.2pt; }
    th { background: #14233B; color: white; text-align: left; padding: 2.7mm 3mm; }
    td { padding: 2.5mm 3mm; border-bottom: 1px solid #D9E1EA; vertical-align: top; }
    tr:nth-child(even) td { background: #F7F9FC; }
    .callout { background: #FFF4D6; border-left: 3px solid #E5A321; padding: 3.5mm 4mm; margin: 5mm 0; border-radius: 2mm; }
    .callout strong { color: #714B00; }
    .callout p { margin: 1mm 0 0; }
    .small { color: #64748B; font-size: 8.6pt; margin-top: 6mm; }
    .flow { display: flex; flex-wrap: wrap; align-items: center; gap: 2mm; margin: 5mm 0 7mm; }
    .flow span { background: #E8F0FC; border: 1px solid #C4D5F0; color: #1D427D; border-radius: 4mm; padding: 2mm 3mm; font-size: 9pt; font-weight: 700; }
    .brand { position: absolute; bottom: 1mm; left: 0; right: 0; padding-top: 2mm; border-top: 1px solid #D9E1EA; color: #718096; font-size: 8pt; display: flex; justify-content: space-between; }
    .cover { display: flex; flex-direction: column; justify-content: center; min-height: 250mm; }
    .cover-mark { color: #14B8A6; font-weight: 800; letter-spacing: 2px; font-size: 10pt; margin-bottom: 10mm; }
    .cover h1 { font-size: 38pt; max-width: 160mm; }
    .cover .intro { font-size: 15pt; max-width: 150mm; }
    .cover-band { height: 3mm; width: 45mm; background: #14B8A6; margin: 4mm 0 8mm; border-radius: 3mm; }
    .cover-meta { color: #2857A4; font-weight: 700; font-size: 9pt; letter-spacing: .5px; margin-top: 8mm; }
    .page-7 { font-size: 9.7pt; line-height: 1.35; }
    .page-7 h1 { font-size: 25pt; margin-bottom: 3mm; }
    .page-7 .intro { font-size: 11pt; margin-bottom: 4mm; }
    .page-7 h2 { font-size: 12pt; margin: 3mm 0 1mm; }
    .page-7 ol { margin: 1mm 0 3mm; }
    .page-7 li { margin-bottom: 1mm; }
    .page-7 table { margin: 2mm 0 3mm; font-size: 8.7pt; }
    .page-7 th, .page-7 td { padding: 1.7mm 2mm; }
    .page-7 .callout { padding: 2mm 3mm; margin: 2mm 0; }
    .page-7 .screenshot { margin: 1mm auto 1mm; }
    .page-7 .screenshot img { max-width: 140mm; max-height: 52mm; }
    .screenshot { margin: 3mm auto 4mm; text-align: center; break-inside: avoid; }
    .screenshot img { display: block; width: auto; max-width: 150mm; height: auto; max-height: 53mm; margin: 0 auto; object-fit: contain; }
    .screenshot figcaption { color: #64748B; font-size: 8pt; margin-top: 1.5mm; }
    """
    pages = []
    for index, page in enumerate(MANUAL_PAGES, start=1):
        body = "".join(_html_block(block) for block in page["blocks"])
        if index == 1:
            contents = (
                '<div class="cover"><div class="cover-mark">SMRITI RETAIL OS · PROCUREMENT</div>'
                f'<div class="topline">{escape(page["kicker"])}</div>'
                f'<h1>{escape(page["title"])}</h1><div class="cover-band"></div>'
                f'<p class="intro">{escape(page["intro"])}</p>'
                '<p class="cover-meta">DRAFT  →  SUBMITTED  →  CONFIRMED  →  BARCODE  →  GRN  →  BILL MATCH'
                '<br><br>USER GUIDE  ·  04 DECEMBER 2026</p></div>'
            )
        else:
            contents = (
                f'<div class="topline">{escape(page["kicker"])}</div>'
                f'<h1>{escape(page["title"])}</h1>'
                f'<p class="intro">{escape(page["intro"])}</p>{body}'
            )
        pages.append(
            f'<section class="page page-{index}">{contents}'
            f'<div class="brand"><span>Purchase Order User Manual · 04 Dec 2026</span>'
            f'<span>{index:02d} / {len(MANUAL_PAGES):02d}</span></div></section>'
        )

    html = (
        "<!doctype html><html><head><meta charset='utf-8'><style>"
        + css
        + "</style></head><body>"
        + "".join(pages)
        + "</body></html>"
    )
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        page = browser.new_page()
        page.set_content(html, wait_until="load")
        page.pdf(
            path=str(PDF_PATH),
            format="A4",
            print_background=True,
            prefer_css_page_size=True,
        )
        browser.close()


def rgb(value: str) -> RGBColor:
    return RGBColor.from_string(value)


def set_background(slide, color: str = WHITE) -> None:
    fill = slide.background.fill
    fill.solid()
    fill.fore_color.rgb = rgb(color)


def add_text(slide, x, y, w, h, text, size=17, color=INK, bold=False, font="Aptos"):
    shape = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    frame = shape.text_frame
    frame.clear()
    frame.word_wrap = True
    frame.margin_left = Inches(0.04)
    frame.margin_right = Inches(0.04)
    frame.margin_top = Inches(0.02)
    frame.margin_bottom = Inches(0.02)
    paragraph = frame.paragraphs[0]
    paragraph.text = text
    paragraph.font.name = font
    paragraph.font.size = Pt(size)
    paragraph.font.bold = bold
    paragraph.font.color.rgb = rgb(color)
    return shape


def add_header(slide, number: int, title: str, subtitle: str) -> None:
    add_text(slide, 0.62, 0.28, 12.0, 0.28, "SMRITI RETAIL OS  /  PROCUREMENT", 9, BLUE, True)
    add_text(slide, 0.62, 0.68, 12.0, 0.56, title, 26, NAVY, True)
    add_text(slide, 0.65, 1.30, 12.0, 0.48, subtitle, 12, MUTED)
    line = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0.65), Inches(1.86), Inches(12.0), Inches(0.025))
    line.fill.solid()
    line.fill.fore_color.rgb = rgb("D9E1EA")
    line.line.fill.background()
    add_text(slide, 0.65, 7.12, 9.2, 0.2, "Purchase Order Workflow User Guide · 04 Dec 2026", 8, MUTED)
    add_text(slide, 12.0, 7.10, 0.6, 0.22, f"{number:02d}", 9, BLUE, True)


def add_card(slide, x, y, w, h, heading: str, body: str, accent: str = BLUE) -> None:
    rect = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    rect.fill.solid()
    rect.fill.fore_color.rgb = rgb(PALE)
    rect.line.color.rgb = rgb("D9E1EA")
    accent_bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(x), Inches(y), Inches(0.08), Inches(h))
    accent_bar.fill.solid()
    accent_bar.fill.fore_color.rgb = rgb(accent)
    accent_bar.line.fill.background()
    add_text(slide, x + 0.25, y + 0.22, w - 0.48, 0.35, heading.upper(), 11, accent, True)
    add_text(slide, x + 0.25, y + 0.68, w - 0.48, h - 0.82, body, 15, INK)


def add_bullets(slide, items: list[str], x=0.88, y=2.15, w=11.6, h=4.4, size=18):
    box = slide.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    frame = box.text_frame
    frame.clear()
    frame.word_wrap = True
    frame.margin_left = Inches(0.05)
    frame.margin_right = Inches(0.05)
    frame.margin_top = Inches(0.04)
    for index, item in enumerate(items):
        p = frame.paragraphs[0] if index == 0 else frame.add_paragraph()
        p.text = item
        p.level = 0
        p.font.name = "Aptos"
        p.font.size = Pt(size)
        p.font.color.rgb = rgb(INK)
        p.space_after = Pt(15)


def add_flow(slide, items: list[str], x=0.75, y=2.1, total_w=11.85):
    gap = 0.15
    n = len(items)
    box_w = (total_w - gap * (n - 1)) / n
    for index, item in enumerate(items):
        left = x + index * (box_w + gap)
        shape = slide.shapes.add_shape(
            MSO_SHAPE.ROUNDED_RECTANGLE,
            Inches(left), Inches(y), Inches(box_w), Inches(0.88),
        )
        shape.fill.solid()
        shape.fill.fore_color.rgb = rgb("E8F0FC" if index % 2 == 0 else "E4F7F4")
        shape.line.color.rgb = rgb("C4D5F0")
        tf = shape.text_frame
        tf.clear()
        tf.vertical_anchor = MSO_ANCHOR.MIDDLE
        tf.word_wrap = True
        p = tf.paragraphs[0]
        p.text = item
        p.alignment = PP_ALIGN.CENTER
        p.font.name = "Aptos"
        p.font.size = Pt(11 if len(item) > 18 else 13)
        p.font.bold = True
        p.font.color.rgb = rgb(NAVY)
        if index < n - 1:
            add_text(slide, left + box_w, y + 0.29, gap, 0.28, "›", 18, CYAN, True)


def add_screenshot(slide, path: str, caption: str, x: float, y: float, w: float, h: float) -> None:
    image_path = SCREENSHOTS / path
    with image_path.open("rb") as image_file:
        image_file.seek(16)
        image_width, image_height = struct.unpack(">II", image_file.read(8))
    scale = min(w / image_width, h / image_height)
    picture_width = image_width * scale
    picture_height = image_height * scale
    slide.shapes.add_picture(
        str(image_path),
        Inches(x + (w - picture_width) / 2),
        Inches(y + (h - picture_height) / 2),
        width=Inches(picture_width),
        height=Inches(picture_height),
    )
    add_text(slide, x, y + h + 0.04, w, 0.28, caption, 9, MUTED)


def build_pptx() -> None:
    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]

    slide = prs.slides.add_slide(blank)
    set_background(slide, NAVY)
    add_text(slide, 0.82, 0.72, 11.6, 0.35, "SMRITI RETAIL OS  /  PROCUREMENT", 11, "69E2D0", True)
    add_text(slide, 0.82, 1.62, 11.6, 1.35, "Purchase Order\nWorkflow", 34, WHITE, True)
    add_text(slide, 0.86, 3.30, 10.8, 0.8, "User guide: from planning and creation to approval, goods receipt, and invoice matching.", 18, "D7E1EE")
    add_flow(slide, SLIDES[0]["flow"], x=0.82, y=5.0, total_w=11.7)
    add_text(slide, 0.84, 6.93, 10.5, 0.22, "04 December 2026  ·  User training", 9, "C4D0DE")

    for number, item in enumerate(SLIDES[1:], start=2):
        slide = prs.slides.add_slide(blank)
        set_background(slide)
        add_header(slide, number, item["title"], item["subtitle"])
        has_screenshot = bool(item.get("screenshot"))
        if item.get("flow"):
            add_flow(slide, item["flow"], y=2.18 if has_screenshot else 2.25)
        if item.get("cards") and not has_screenshot:
            cards = item["cards"]
            n = len(cards)
            gap = 0.28
            width = (11.8 - gap * (n - 1)) / n
            for idx, (heading, body) in enumerate(cards):
                add_card(slide, 0.76 + idx * (width + gap), 2.25, width, 1.55, heading, body, CYAN if idx % 2 else BLUE)
        elif item.get("cards"):
            for idx, (heading, body) in enumerate(item["cards"]):
                add_card(slide, 0.82, 2.18 + idx * 0.94, 5.35, 0.82, heading, body, CYAN if idx % 2 else BLUE)
        if item.get("steps") and not has_screenshot:
            start_y = 2.12 if item.get("flow") else 2.18
            for idx, step in enumerate(item["steps"], start=1):
                y = start_y + (idx - 1) * 0.63
                circle = slide.shapes.add_shape(MSO_SHAPE.OVAL, Inches(0.86), Inches(y), Inches(0.38), Inches(0.38))
                circle.fill.solid()
                circle.fill.fore_color.rgb = rgb(BLUE)
                circle.line.fill.background()
                tf = circle.text_frame
                tf.clear()
                tf.vertical_anchor = MSO_ANCHOR.MIDDLE
                p = tf.paragraphs[0]
                p.text = str(idx)
                p.alignment = PP_ALIGN.CENTER
                p.font.size = Pt(11)
                p.font.bold = True
                p.font.color.rgb = rgb(WHITE)
                add_text(slide, 1.42, y - 0.01, 10.8, 0.48, step, 15, INK)
        if has_screenshot and item.get("steps"):
            for idx, step in enumerate(item["steps"], start=1):
                y = 2.20 + (idx - 1) * 0.78
                add_text(slide, 0.88, y, 5.45, 0.65, f"{idx}. {step}", 12.5, INK)
        if item.get("bullets"):
            if has_screenshot:
                by = 3.30 if item.get("flow") else (5.10 if item.get("cards") else 2.18)
                bh = 2.48 if item.get("flow") else (1.25 if item.get("cards") else 3.72)
                bullet_width = 5.40
                bullet_size = 12.5 if item.get("title", "").startswith("New article") else 13.5
            else:
                by = 4.12 if item.get("cards") else (3.45 if item.get("flow") else 2.15)
                if item.get("cards"):
                    bh = 2.55
                elif item.get("note"):
                    bh = 2.15 if item.get("flow") else 3.55
                else:
                    bh = 2.55 if item.get("flow") else 4.35
                bullet_width = 11.6
                bullet_size = 16
            add_bullets(slide, item["bullets"], y=by, h=bh, w=bullet_width, size=bullet_size)
        if has_screenshot:
            image_y = 3.22 if item.get("flow") else 2.18
            image_h = 2.52 if item.get("flow") else 3.55
            add_screenshot(
                slide,
                item["screenshot"],
                item["screenshot_caption"],
                6.72,
                image_y,
                5.72,
                image_h,
            )
        if item.get("note"):
            note_y = 6.14 if has_screenshot else (5.85 if item.get("steps") or item.get("bullets") else 6.10)
            note_h = 0.72 if has_screenshot else (0.87 if len(item["note"]) > 160 else 0.62)
            note_color = RED if "limitation" in item["note"].lower() else AMBER
            note = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.78), Inches(note_y), Inches(11.8), Inches(note_h))
            note.fill.solid()
            note.fill.fore_color.rgb = rgb(note_color)
            note.line.fill.background()
            add_text(slide, 1.00, note_y + 0.11, 11.35, note_h - 0.18, item["note"], 11, INK)

    prs.save(PPTX_PATH)


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    build_pdf()
    build_pptx()
    print(f"Created {PDF_PATH}")
    print(f"Created {PPTX_PATH}")


if __name__ == "__main__":
    main()
