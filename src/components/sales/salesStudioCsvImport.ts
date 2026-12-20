/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-20
 * Modified     : 2026-12-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Capability    : @SmritiCapability(entity="sales_invoice", capability="sales_invoice.transaction_browser", role="ADAPTER", canonicalOwner="src/components/billing/InvoicingTransactionBrowserModal.tsx")
 */

import { Customer, CustomerGroup } from "../../types.js";
import { GridInputEngine } from "../../services/gridInput/gridInputEngine";
import { isValidMobile } from "../../utils/validators.ts";

export interface ParsedRow {
  name: string;
  mobile: string;
  email: string;
  gstNumber: string;
  pan: string;
  customerGroupId: string;
  status: "Active" | "Inactive" | "Blocked";
  outstanding: number;
  rowNumber: number;
  warnings: string[];
  errors: string[];
}

export function parseCSV(text: string): string[][] {
  if (!text || !text.trim()) return [];
  const parseResult = GridInputEngine.parseDelimitedText(text);
  return parseResult.matrix;
}

export function generateNextCustomerId(existing: Customer[], indexOffset: number = 0): string {
  let maxNum = 0;
  existing.forEach((c) => {
    const match = c.id.match(/^CUST-(\d+)$/);
    if (match) {
      const num = parseInt(match[1], 10);
      if (num > maxNum) maxNum = num;
    }
  });
  const nextNum = maxNum + 1 + indexOffset;
  return `CUST-${String(nextNum).padStart(3, "0")}`;
}

export function processParsedRows(
  headers: string[],
  dataRows: string[][],
  groups: CustomerGroup[],
  existingCustomers: Customer[],
): ParsedRow[] {
  const headerMap: Record<string, number> = {};

  headers.forEach((h, idx) => {
    const clean = h.trim().toLowerCase();
    if (clean === "name" || clean === "customer name" || clean === "full name" || clean === "client" || clean === "party") {
      headerMap["name"] = idx;
    } else if (clean === "mobile" || clean === "phone" || clean === "mobile no" || clean === "mobile number" || clean === "contact") {
      headerMap["mobile"] = idx;
    } else if (clean === "email" || clean === "email address" || clean === "email_id" || clean === "email id") {
      headerMap["email"] = idx;
    } else if (clean === "gst" || clean === "gstin" || clean === "gst number" || clean === "gstnumber" || clean === "tax id") {
      headerMap["gstNumber"] = idx;
    } else if (clean === "pan" || clean === "pan number" || clean === "pan no") {
      headerMap["pan"] = idx;
    } else if (clean === "group" || clean === "group id" || clean === "customergroupid" || clean === "customer group id" || clean === "tier") {
      headerMap["customerGroupId"] = idx;
    } else if (clean === "status" || clean === "state" || clean === "active") {
      headerMap["status"] = idx;
    } else if (clean === "outstanding" || clean === "outstanding balance" || clean === "balance" || clean === "due") {
      headerMap["outstanding"] = idx;
    }
  });

  if (headerMap["name"] === undefined && headers.length > 0) headerMap["name"] = 0;
  if (headerMap["mobile"] === undefined && headers.length > 1) headerMap["mobile"] = 1;
  if (headerMap["email"] === undefined && headers.length > 2) headerMap["email"] = 2;
  if (headerMap["gstNumber"] === undefined && headers.length > 3) headerMap["gstNumber"] = 3;
  if (headerMap["pan"] === undefined && headers.length > 4) headerMap["pan"] = 4;
  if (headerMap["customerGroupId"] === undefined && headers.length > 5) headerMap["customerGroupId"] = 5;
  if (headerMap["status"] === undefined && headers.length > 6) headerMap["status"] = 6;
  if (headerMap["outstanding"] === undefined && headers.length > 7) headerMap["outstanding"] = 7;

  const batchMobiles = new Set<string>();
  const batchEmails = new Set<string>();

  return dataRows.map((row, rowIdx) => {
    const getValue = (field: string, fallback: string = ""): string => {
      const idx = headerMap[field];
      return idx !== undefined && row[idx] !== undefined ? row[idx].trim() : fallback;
    };

    const rawName = getValue("name");
    const name = rawName || `Unnamed Customer ${rowIdx + 1}`;
    const mobile = getValue("mobile");
    const email = getValue("email");
    const gstNumber = getValue("gstNumber");
    const pan = getValue("pan");
    const groupInput = getValue("customerGroupId");
    const statusInput = getValue("status");
    const outstandingInput = getValue("outstanding");

    const warnings: string[] = [];
    const errors: string[] = [];

    if (!rawName) {
      errors.push("Customer Name is required.");
    }

    if (!mobile) {
      errors.push("Mobile number is required.");
    } else {
      const cleanMobile = mobile.replace(/[- ]/g, "");
      if (!isValidMobile(cleanMobile)) {
        errors.push("Mobile number must be exactly 10 digits.");
      } else {
        const isDupExisting = existingCustomers.some((c) => c.mobile === cleanMobile || c.mobile === mobile);
        if (isDupExisting) {
          errors.push(`Mobile number '${mobile}' matches an existing Customer in the database.`);
        }
        if (batchMobiles.has(cleanMobile)) {
          errors.push(`Duplicate mobile number '${mobile}' within this import batch.`);
        } else {
          batchMobiles.add(cleanMobile);
        }
      }
    }

    if (!email) {
      errors.push("Email address is required.");
    } else {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        errors.push("Invalid email address format.");
      } else {
        const isDupEmailExisting = existingCustomers.some((c) => c.email && c.email.toLowerCase() === email.toLowerCase());
        if (isDupEmailExisting) {
          errors.push(`Email address '${email}' matches an existing Customer in the database.`);
        }
        const lowerEmail = email.toLowerCase();
        if (batchEmails.has(lowerEmail)) {
          errors.push(`Duplicate email '${email}' within this import batch.`);
        } else {
          batchEmails.add(lowerEmail);
        }
      }
    }

    let resolvedGroup = "CG-Retail";
    if (!groupInput) {
      errors.push("Customer Group is required.");
    } else {
      const normalizedGroup = groupInput.toLowerCase();
      const groupFound = groups.find(
        (g) =>
          g.id.toLowerCase() === normalizedGroup ||
          g.name.toLowerCase() === normalizedGroup ||
          g.name.toLowerCase().includes(normalizedGroup),
      );
      if (groupFound) {
        resolvedGroup = groupFound.id;
      } else {
        errors.push(`Customer Group '${groupInput}' is invalid or not found.`);
      }
    }

    let resolvedStatus: "Active" | "Inactive" | "Blocked" = "Active";
    if (statusInput) {
      const normalizedStatus = statusInput.toLowerCase();
      if (normalizedStatus === "inactive") resolvedStatus = "Inactive";
      else if (normalizedStatus === "blocked") resolvedStatus = "Blocked";
    }

    let resolvedOutstanding = 0;
    if (outstandingInput) {
      const parsedOut = parseFloat(outstandingInput.replace(/[^\d.-]/g, ""));
      if (!isNaN(parsedOut)) {
        resolvedOutstanding = parsedOut;
      }
    }

    return {
      name,
      mobile,
      email,
      gstNumber,
      pan,
      customerGroupId: resolvedGroup,
      status: resolvedStatus,
      outstanding: resolvedOutstanding,
      rowNumber: rowIdx + 2,
      warnings,
      errors,
    };
  });
}
