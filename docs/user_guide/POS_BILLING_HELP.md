<!--
  Project      : SMRITI Retail OS
  Author       : Jawahar Ramkripal Mallah
  Designation  : Chief Systems Architect & Creator
  Email        : support@smritibooks.com
  Websites     : smritibooks.com | erpnbook.com | aitdl.com
  Version      : 7.2.0
  Created      : 2026-12-24
  Modified     : 2026-12-24
  Copyright    : © SMRITIBooks.com. All Rights Reserved.
  License      : Proprietary Commercial Software
  Classification: Internal
-->

# SMRITI Retail OS — POS Billing Desk User Manual (Segment-by-Segment)

**Audience:** Cashiers, Billing Operators, Store Managers, and Administrators
**Module:** Billing Desk (`POS Billing` / `B2B & Retail Invoicing`)

This manual explains every screen segment of the Billing Desk, what each button and indicator does, and how Store Policy / System Parameters control billing rules.

---

## Segment 1 — Top Header & Document Actions

| Control | Shortcut | What it does |
| --- | --- | --- |
| **New** | `Ctrl+N` / `Alt+1` | Clears the current draft and starts a fresh invoice using the next server sequence number. |
| **Hold** | `F12` | Temporarily parks the active cart with a Hold Slip number so another customer can be billed first. |
| **Recall** | `Ctrl+R` | Opens the parked-bills drawer. Filter by Hold Slip, Prefix, or Customer, press **F2** to inspect line items, then resume. |
| **Return** | `Alt+3` | Opens the posted Invoices browser to select an existing bill for Sales Return / Credit Note. |
| **Exact Cash** | `F7` | Instantly settles the full Net Payable in Cash without opening the split-payment popup. |
| **Void** | `Alt+2` | Cancels/clears the current unposted bill and resets discounts cleanly. |
| **Prefix Edit** | — | Opens Bill Prefix & Numbering setup for the active store/terminal series. |
| **Help / Shortcuts** | — | Opens this Billing Desk Guide & Keyboard Shortcuts reference directly from any segment. |

---

## Segment 2 — Customer, Sales Channel & Salesperson Bar

- **Customer (`F2 Browse`):** Search by Customer Code, Name, Mobile, or GSTIN. Leave blank (or select Walk-in Cash) for standard counter retail sales; select a registered account for **B2B Credit** or **Modern Trade**.
- **Sales Channel (`POS Retail` / `B2B Wholesale` / `Modern Trade`):**
  - *POS Retail* treats item prices as **GST Inclusive (`TAX=Inc.`)** by default.
  - *Modern Trade* makes **Delivery Location / Store Code** mandatory before settlement.
- **Salesperson (`Staff`):** Controlled by Store Parameters (`AcceptSalemanInBill`, `ActivateItemwiseSalesman`, `SMSelectionCompulsary`):
  - Mode `0`: Bill-level salesperson only.
  - Mode `1`: Item-level salesperson only.
  - Mode `2`: Both Bill-level and Item-level salesperson enabled.
  - When **Salesperson Mandatory** is ON, invoices cannot be settled until every required salesperson field is assigned.

---

## Segment 3 — Item Grid, F11 Direct Entry & Pinned Item Tags

- **F11 Scan / SKU Input:** Type or scan a Barcode, SKU, or Item Name and press **Enter** (or press **F2** to browse stock & prices).
- **Rate Box:** Shows the resolved catalog/MRP selling rate. Locked (`read-only`) when **Allow Rate Alteration (`AllowRateAlterInBill`)** is OFF; editable when turned ON by Store Policy or Manager permission.
- **Qty (`F3`):** Focuses the quantity input. When **Apply LSQ (`ApplyLSQinBill`)** is ON and an item defines a Least Saleable Quantity (`LSQ > 1`), entry defaults to and validates multiples of that LSQ.
- **Duplicate Item Scanning (`ClubDupInBill`):**
  - When **ON**: scanning the same SKU at the same rate increases Qty on the existing row and recalculates promotions.
  - When **OFF**: each scan appends as its own separate line item.
- **2-Way Discount (`Disc % <-> Disc ₹`):** Typing either **Disc %** (supports up to 4 decimals) or **Disc ₹** automatically calculates and synchronizes the other box.
- **Pinned Item Tags Strip:** Displays `DESC`, `STYLE`, `BRAND`, `SIZE`, `CBQ` (Current Balance Quantity / ATP stock), `LSQ` (if `> 1`), `HSN`, `TAX` mode, and applied promo code. Toggle visibility anytime from **Item Tags** on the toolbar.

---

## Segment 4 — Bill Summary, GST Breakup & Settlement (`F7` / `F8`)

- **Bill Discount (`Alt+D` / `F6 Promos`):** Supports both **% Disc** and **₹ Flat Disc** synced against Gross Sales Value, or automatic/manual **F6** promotional offers.
- **Taxable Value & Tax Breakup:** Shows **CGST + SGST (Split)** for intra-state bills or **IGST** for inter-state bills, plus the compact **Inline GST Breakup** slab summary (`GST 5% / 12% / 18%`).
- **Settle & Save (`F8`):** Opens multi-tender settlement (Cash with denomination counter, Credit Card, Debit Card, UPI, Cheque, Credit Note). The initial non-credit tender defaults to your configured **`DefaultPayModeInBilling`** parameter.
- **Print & Audit:** Saved invoices open print preview immediately with server-assigned invoice number and cannot be edited after posting (use Sales Return for adjustments).

---

## Segment 5 — Negative Billing & Store Parameters Reference (`System Parameters Studio`)

Store administrators can configure Billing Desk behavior under **Setup → System Parameters Studio → `11. Billing`**:

| Parameter | Description | Values / Behavior |
| --- | --- | --- |
| **`ItemStockCheckInBill`** | Check Stock on Item Selection | `True` checks stock per mode below; `False` bypasses stock check (allows negative stock). |
| **`StockOutActionInBill`** | Stock Out Action in Billing | `1`: **Allow Billing With Warning** (warns cashier, saves bill) · `2`: **Disallow Billing** (blocks item entry) · `3`: **Stop Bill Update** (allows staging in grid, blocks Save/Settle). |
| **`ClubDupInBill`** | Club Duplicate Items | `True` merges same SKU + rate rows; `False` keeps separate lines. |
| **`AllowRateAlterInBill`** | Allow Rate Alteration | `False` locks Rate to catalog price; `True` lets cashiers override rate up to MRP. |
| **`ApplyLSQinBill`** | Apply Least Saleable Quantity | `True` enforces minimum & multiples of item `LSQ`; `False` ignores LSQ step. |
| **`AcceptSalemanInBill`** | Accept Salesman in Bill | `True` shows salesperson fields; `False` hides all salesperson selectors. |
| **`ActivateItemwiseSalesman`** | Salesman Scope | `0`: Bill-level only · `1`: Item-level only · `2`: Both Bill & Item level. |
| **`SMSelectionCompulsary`** | Mandatory Salesman | `0`: Optional · `1`: Blocks settlement unless required salesperson is selected. |
| **`DefaultPayModeInBilling`** | Default Payment Tender | `1`: Cash · `2`: Credit Card · `3`: Debit Card · `4–10`: Other tender modes. |
| **`ShowAllDiscounts`** | Discount Controls Visibility | Bitmask (`110`): digit 1 shows item-level discounts; digit 2 shows bill-level discounts. |
