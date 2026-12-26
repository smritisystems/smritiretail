/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.0.0
 * Created      : 2026-08-21
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useState, useEffect, useMemo, useRef } from "react";
import { Product } from "../../../types.ts";
import { ReturnItem } from "./types.ts";
import {
  X,
  RotateCcw,
  Search,
  AlertCircle,
  CheckCircle,
  FileText,
  Banknote,
  CreditCard,
  Loader2,
  ShieldCheck,
  User,
  Calendar,
  Phone,
  Barcode,
  ArrowRightLeft,
  Printer,
  Lock,
  Unlock,
  Plus,
  Trash2,
  Maximize2,
  Minimize2,
} from "lucide-react";
import {
  SalesReturnService,
  SalesReturnContext,
  SalesReturnPreviewResponse,
  BlindReturnPreviewResponse,
  CustomerInvoiceSummary,
} from "../../../services/salesReturnService.ts";
import { searchBackendProducts, AutoPopulateProductResult } from "../../../services/autoPopulateService.ts";
import { ProPosSupervisorAuthModal, SupervisorActionType, SupervisorAuthResult } from "./ProPosSupervisorAuthModal.tsx";

interface ExtendedReturnItem extends ReturnItem {
  invoiceItemId?: string;
  productId?: string;
  remainingQty?: number;
  catalogRate?: number;
  gstRate?: number;
  taxAmount?: number;
  reasonCode?: string;
  salespersonId?: string;
  rateAltered?: boolean;
}

export interface ExchangeCreditNoteHandoff {
  creditNoteNo: string;
  amount: number;
  customerId?: string;
  customerName?: string;
  returnNo: string;
  reuseAllowed: boolean;
}

interface SmritiProPosSalesReturnModalProps {
  initialReturnMode?: "WITH_REFERENCE" | "BLIND_RETURN";
  products?: Product[];
  onProcessReturn: (returnDetails: {
    originalBillNo?: string;
    items: ReturnItem[];
    totalRefund: number;
    refundMode: "CASH" | "CREDIT_NOTE" | "ORIGINAL_PAYMENT";
    isBlindReturn: boolean;
    creditNoteNumber?: string;
  }) => void;
  onExchangeWithCreditNote?: (handoff: ExchangeCreditNoteHandoff) => void;
  onClose: () => void;
}

const REASON_OPTIONS = [
  { code: "SIZE_MISMATCH", label: "Size Mismatch / Fit Issue" },
  { code: "DEFECTIVE", label: "Defective / Quality Issue" },
  { code: "CHANGED_MIND", label: "Customer Changed Mind" },
  { code: "WRONG_ITEM", label: "Wrong Item Sold" },
];

export const SmritiProPosSalesReturnModal: React.FC<SmritiProPosSalesReturnModalProps> = ({
  initialReturnMode = "WITH_REFERENCE",
  products = [],
  onProcessReturn,
  onExchangeWithCreditNote,
  onClose,
}) => {
  const [returnMode, setReturnMode] = useState<"WITH_REFERENCE" | "BLIND_RETURN">(initialReturnMode);
  const [billNumberInput, setBillNumberInput] = useState<string>("");
  const [refundMode, setRefundMode] = useState<"CASH" | "CREDIT_NOTE" | "ORIGINAL_PAYMENT">("CREDIT_NOTE");
  const [loadingContext, setLoadingContext] = useState<boolean>(false);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  // Referenced return state
  const [returnContext, setReturnContext] = useState<SalesReturnContext | null>(null);
  const [serverPreview, setServerPreview] = useState<SalesReturnPreviewResponse | null>(null);

  // Lost Receipt mobile lookup state
  const [showPhoneLookup, setShowPhoneLookup] = useState<boolean>(false);
  const [phoneSearchInput, setPhoneSearchInput] = useState<string>("");
  const [phoneSearchLoading, setPhoneSearchLoading] = useState<boolean>(false);
  const [phoneMatches, setPhoneMatches] = useState<CustomerInvoiceSummary[]>([]);

  // Unreferenced (Blind) mode SKU scan + Store Policy state
  const [blindPreview, setBlindPreview] = useState<BlindReturnPreviewResponse | null>(null);
  const [skuSearchInput, setSkuSearchInput] = useState<string>("");
  const [skuMatches, setSkuMatches] = useState<Array<{
    productId: string;
    code: string;
    name: string;
    price: number;
    gstRate: number;
    barcode?: string;
  }>>([]);
  const [searchingSku, setSearchingSku] = useState<boolean>(false);
  const [masterReasonCode, setMasterReasonCode] = useState<string>("SIZE_MISMATCH");
  const [masterCondition, setMasterCondition] = useState<"Good" | "Defective" | "Damaged">("Good");
  const [showSlipPreview, setShowSlipPreview] = useState<boolean>(true);
  const [windowSizeMode, setWindowSizeMode] = useState<"FIT" | "FULLSCREEN">("FIT");

  // Supervisor PIN verification state
  const [showSupervisorModal, setShowSupervisorModal] = useState<boolean>(false);
  const [supervisorActionType, setSupervisorActionType] = useState<SupervisorActionType>("HIGH_VALUE_RETURN");
  const [pendingSupervisorTokens, setPendingSupervisorTokens] = useState<Record<string, string>>({});
  const [launchExchangeAfterAuth, setLaunchExchangeAfterAuth] = useState<boolean>(false);

  // Return items state
  const [returnItems, setReturnItems] = useState<ExtendedReturnItem[]>([]);

  const skuInputRef = useRef<HTMLInputElement | null>(null);
  const billInputRef = useRef<HTMLInputElement | null>(null);

  // Default blind mode away from ORIGINAL_PAYMENT (not allowed without bill)
  useEffect(() => {
    if (returnMode === "BLIND_RETURN" && refundMode === "ORIGINAL_PAYMENT") {
      setRefundMode("CREDIT_NOTE");
    }
    setError(null);
  }, [returnMode, refundMode]);

  // Mode reset when toggling between Referenced and Unreferenced
  const switchMode = (nextMode: "WITH_REFERENCE" | "BLIND_RETURN") => {
    if (nextMode === returnMode) return;
    setReturnMode(nextMode);
    setError(null);
    setServerPreview(null);
    setBlindPreview(null);
    setReturnContext(null);
    setReturnItems([]);
    setPendingSupervisorTokens({});
    if (nextMode === "BLIND_RETURN") {
      if (refundMode === "ORIGINAL_PAYMENT") setRefundMode("CREDIT_NOTE");
      setTimeout(() => skuInputRef.current?.focus(), 60);
    } else {
      setTimeout(() => billInputRef.current?.focus(), 60);
    }
  };

  // Global keyboard shortcuts inside modal: Alt+3, Alt+5, F11, Esc
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (showSupervisorModal) return;
      if (e.altKey && e.key === "3") {
        e.preventDefault();
        switchMode("WITH_REFERENCE");
      } else if (e.altKey && e.key === "5") {
        e.preventDefault();
        switchMode("BLIND_RETURN");
      } else if (e.key === "F11" && returnMode === "BLIND_RETURN") {
        e.preventDefault();
        skuInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [returnMode, showSupervisorModal]);

  // Load Store Policy defaults immediately when opening Unreferenced mode
  useEffect(() => {
    if (returnMode !== "BLIND_RETURN") return;
    if (blindPreview) return;
    let cancelled = false;
    SalesReturnService.previewBlindReturn([], undefined, refundMode)
      .then((res) => {
        if (!cancelled) setBlindPreview(res);
      })
      .catch(() => {
        // Ignore silent baseline load errors; item-level preview surfaces concrete errors
      });
    return () => {
      cancelled = true;
    };
  }, [returnMode]);

  const totalReturnedQty = useMemo(() => {
    return returnItems.reduce((acc, item) => acc + item.returnQty, 0);
  }, [returnItems]);

  // Referenced return server preview key
  const refPreviewSelectionKey = useMemo(() => {
    if (returnMode !== "WITH_REFERENCE") return "";
    return JSON.stringify({
      invoiceId: returnContext?.invoice_id || "",
      items: returnItems
        .filter((i) => i.returnQty > 0)
        .map((i) => ({
          product_id: i.productId || i.sku || "PROD-GEN",
          sales_invoice_item_id: i.invoiceItemId,
          quantity: i.returnQty,
        })),
    });
  }, [returnContext?.invoice_id, returnMode, returnItems]);

  // Blind return server preview key
  const blindPreviewSelectionKey = useMemo(() => {
    if (returnMode !== "BLIND_RETURN") return "";
    return JSON.stringify({
      refundMode,
      items: returnItems
        .filter((i) => i.returnQty > 0)
        .map((i) => ({
          product_id: i.productId || i.sku || "",
          quantity: i.returnQty,
          override_rate: i.rateAltered ? i.unitPrice : undefined,
          condition: (i.condition || "Good").toUpperCase(),
          reason_code: i.reasonCode || masterReasonCode,
        })),
    });
  }, [returnMode, returnItems, refundMode, masterReasonCode]);

  // Live Referenced Preview
  useEffect(() => {
    if (returnMode !== "WITH_REFERENCE" || !refPreviewSelectionKey) return;
    const parsed = JSON.parse(refPreviewSelectionKey) as {
      invoiceId: string;
      items: Array<{ product_id: string; sales_invoice_item_id?: string; quantity: number }>;
    };
    if (!parsed.invoiceId || parsed.items.length === 0) {
      setServerPreview(null);
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    SalesReturnService.previewReturn(parsed.invoiceId, parsed.items, false)
      .then((preview) => {
        if (cancelled) return;
        setServerPreview(preview);
        setReturnItems((prev) =>
          prev.map((row) => {
            if (row.returnQty <= 0) {
              return { ...row, refundAmount: 0, taxAmount: 0 };
            }
            const matched = preview.lines.find(
              (pl) =>
                (row.invoiceItemId && pl.invoice_item_id === String(row.invoiceItemId)) ||
                pl.product_id === (row.productId || row.sku)
            );
            return {
              ...row,
              taxAmount: matched ? Number(matched.tax_amount) : 0,
              refundAmount: matched ? Number(matched.total_amount) : 0,
            };
          })
        );
      })
      .catch((err: any) => {
        if (cancelled) return;
        setServerPreview(null);
        setError(err?.message || "Unable to compute return refund quote.");
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [refPreviewSelectionKey, returnMode]);

  // Live Blind Preview
  useEffect(() => {
    if (returnMode !== "BLIND_RETURN" || !blindPreviewSelectionKey) return;
    const parsed = JSON.parse(blindPreviewSelectionKey) as {
      refundMode: string;
      items: Array<{
        product_id: string;
        quantity: number;
        override_rate?: number;
        condition?: "GOOD" | "DEFECTIVE" | "DAMAGED";
        reason_code?: string;
      }>;
    };
    if (parsed.items.length === 0) {
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    SalesReturnService.previewBlindReturn(parsed.items, undefined, parsed.refundMode)
      .then((preview) => {
        if (cancelled) return;
        setBlindPreview(preview);
        setReturnItems((prev) =>
          prev.map((row) => {
            if (row.returnQty <= 0) return { ...row, refundAmount: 0, taxAmount: 0 };
            const matched = preview.lines.find((pl) => pl.product_id === (row.productId || row.sku));
            return matched
              ? {
                  ...row,
                  catalogRate: Number(matched.catalog_unit_price),
                  unitPrice: Number(matched.applied_unit_price),
                  gstRate: Number(matched.gst_rate),
                  taxAmount: Number(matched.tax_amount),
                  refundAmount: Number(matched.total_amount),
                  rateAltered: Boolean(matched.rate_altered),
                }
              : row;
          })
        );
      })
      .catch((err: any) => {
        if (cancelled) return;
        setError(err?.message || "Unable to compute unreferenced return preview.");
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [blindPreviewSelectionKey, returnMode]);

  // SKU/Barcode live search for Without Bill Reference mode
  useEffect(() => {
    if (returnMode !== "BLIND_RETURN") return;
    const q = skuSearchInput.trim();
    if (!q) {
      setSkuMatches([]);
      return;
    }
    const lowerQ = q.toLowerCase();
    const localHits = products
      .filter(
        (p) =>
          (p.code && p.code.toLowerCase().includes(lowerQ)) ||
          (p.barcode && p.barcode.toLowerCase().includes(lowerQ)) ||
          (p.name && p.name.toLowerCase().includes(lowerQ))
      )
      .slice(0, 8)
      .map((p) => ({
        productId: p.id,
        code: p.code,
        name: p.name,
        price: Number(p.price || p.mrp || 0),
        gstRate: Number(p.gstPercentage ?? 18),
        barcode: p.barcode,
      }));
    if (localHits.length > 0) {
      setSkuMatches(localHits);
      return;
    }

    let active = true;
    setSearchingSku(true);
    searchBackendProducts(q)
      .then((rows: AutoPopulateProductResult[]) => {
        if (!active) return;
        setSkuMatches(
          (rows || []).slice(0, 8).map((r) => ({
            productId: r.id,
            code: r.code,
            name: r.name,
            price: Number(r.sellingPrice || r.mrp || 0),
            gstRate: Number(r.gstPercentage ?? 18),
            barcode: r.barcode,
          }))
        );
      })
      .catch(() => {
        if (active) setSkuMatches([]);
      })
      .finally(() => {
        if (active) setSearchingSku(false);
      });

    return () => {
      active = false;
    };
  }, [skuSearchInput, returnMode, products]);

  const totalTaxValue =
    returnMode === "WITH_REFERENCE"
      ? serverPreview
        ? Number(serverPreview.tax_total)
        : 0
      : blindPreview
      ? Number(blindPreview.tax_total)
      : 0;

  const totalRefundValue =
    returnMode === "WITH_REFERENCE"
      ? serverPreview
        ? Number(serverPreview.grand_total)
        : 0
      : blindPreview
      ? Number(blindPreview.grand_total)
      : 0;

  const previewReady =
    returnMode === "WITH_REFERENCE"
      ? Boolean(serverPreview && totalReturnedQty > 0)
      : Boolean(blindPreview && totalReturnedQty > 0 && blindPreview.lines.length > 0);

  const handleLoadBillById = async (invoiceRef: string) => {
    const cleanNo = invoiceRef.trim();
    if (!cleanNo) {
      setError("Please enter or scan an Invoice/Bill number.");
      return;
    }

    setLoadingContext(true);
    setError(null);
    try {
      const ctx = await SalesReturnService.getReturnContext(cleanNo);
      setReturnContext(ctx);
      setBillNumberInput(ctx.invoice_no || cleanNo);
      setShowPhoneLookup(false);

      const defaultReasonLabel =
        REASON_OPTIONS.find((r) => r.code === masterReasonCode)?.label || REASON_OPTIONS[0].label;

      const mappedItems: ExtendedReturnItem[] = (ctx.lines || []).map((line) => ({
        invoiceItemId: line.invoice_item_id,
        sku: line.code,
        name: line.name,
        productId: line.product_id,
        originalQty: line.original_quantity,
        remainingQty: line.remaining_quantity,
        returnQty: 0,
        unitPrice: line.unit_price,
        catalogRate: line.unit_price,
        gstRate: line.gst_rate,
        taxAmount: line.tax_amount,
        refundAmount: 0,
        returnReason: defaultReasonLabel,
        reasonCode: masterReasonCode,
        condition: masterCondition,
      }));

      setReturnItems(mappedItems);
      if (mappedItems.length === 0) {
        setError("This invoice has no line items available for return.");
      }
    } catch (err: any) {
      setError(err?.message || `Unable to load return context for invoice "${cleanNo}".`);
      setReturnContext(null);
      setReturnItems([]);
    } finally {
      setLoadingContext(false);
    }
  };

  const handleLoadBill = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    await handleLoadBillById(billNumberInput);
  };

  const handleSearchByPhone = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (phoneSearchInput.trim().length < 4) {
      setError("Enter at least 4 mobile digits or invoice characters to search.");
      return;
    }
    setPhoneSearchLoading(true);
    setError(null);
    try {
      const rows = await SalesReturnService.findInvoicesByPhone(phoneSearchInput);
      setPhoneMatches(rows || []);
      if (!rows || rows.length === 0) {
        setError(`No recent invoices found matching "${phoneSearchInput}".`);
      }
    } catch (err: any) {
      setError(err?.message || "Failed to look up invoices by phone.");
    } finally {
      setPhoneSearchLoading(false);
    }
  };

  const handleAddBlindItem = (hit: {
    productId: string;
    code: string;
    name: string;
    price: number;
    gstRate: number;
  }) => {
    setError(null);
    const defaultReasonLabel =
      REASON_OPTIONS.find((r) => r.code === masterReasonCode)?.label || REASON_OPTIONS[0].label;

    setReturnItems((prev) => {
      const existingIdx = prev.findIndex((r) => r.productId === hit.productId || r.sku === hit.code);
      if (existingIdx >= 0) {
        const updated = [...prev];
        updated[existingIdx] = {
          ...updated[existingIdx],
          returnQty: updated[existingIdx].returnQty + 1,
        };
        return updated;
      }
      return [
        ...prev,
        {
          productId: hit.productId,
          sku: hit.code,
          name: hit.name,
          originalQty: 0,
          returnQty: 1,
          unitPrice: hit.price,
          catalogRate: hit.price,
          gstRate: hit.gstRate,
          taxAmount: 0,
          refundAmount: hit.price,
          returnReason: defaultReasonLabel,
          reasonCode: masterReasonCode,
          condition: masterCondition,
          rateAltered: false,
        },
      ];
    });
    setSkuSearchInput("");
    setSkuMatches([]);
    skuInputRef.current?.focus();
  };

  const handleRemoveBlindItem = (index: number) => {
    setReturnItems((prev) => prev.filter((_, idx) => idx !== index));
  };

  const handleQtyChange = (index: number, qty: number) => {
    setError(null);
    if (returnMode === "WITH_REFERENCE") {
      setServerPreview(null);
    }
    setReturnItems((prev) => {
      const next = [...prev];
      if (returnMode === "WITH_REFERENCE") {
        const maxAllowed = next[index].remainingQty ?? next[index].originalQty ?? 1;
        const validQty = Math.max(0, Math.min(maxAllowed, qty));
        next[index] = { ...next[index], returnQty: validQty, refundAmount: 0 };
      } else {
        const validQty = Math.max(1, qty || 1);
        next[index] = { ...next[index], returnQty: validQty };
      }
      return next;
    });
  };

  const handleBlindRateChange = (index: number, newRate: number) => {
    if (!blindPreview?.allow_rate_alteration_wor) return;
    setError(null);
    setReturnItems((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        unitPrice: Math.max(0, newRate || 0),
        rateAltered: true,
      };
      return next;
    });
  };

  const handleReasonChange = (index: number, reasonCode: string) => {
    const label = REASON_OPTIONS.find((r) => r.code === reasonCode)?.label || reasonCode;
    setReturnItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], reasonCode, returnReason: label };
      return next;
    });
  };

  const handleConditionChange = (index: number, condition: "Good" | "Defective" | "Damaged") => {
    setReturnItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], condition };
      return next;
    });
  };

  const applyMasterDefaultsToAll = (nextReasonCode: string, nextCond: "Good" | "Defective" | "Damaged") => {
    const label = REASON_OPTIONS.find((r) => r.code === nextReasonCode)?.label || nextReasonCode;
    setReturnItems((prev) =>
      prev.map((row) => ({
        ...row,
        reasonCode: nextReasonCode,
        returnReason: label,
        condition: nextCond,
      }))
    );
  };

  const resolveRequiredSupervisorActions = (): SupervisorActionType[] => {
    if (returnMode === "WITH_REFERENCE") {
      return serverPreview && Array.isArray(serverPreview.required_actions)
        ? (serverPreview.required_actions as SupervisorActionType[])
        : [];
    }
    if (blindPreview && Array.isArray(blindPreview.required_actions)) {
      return blindPreview.required_actions as SupervisorActionType[];
    }
    return ["BLIND_RETURN"];
  };

  const submitSalesReturn = async (
    supervisorAuthToken?: string,
    supervisorAuthTokens?: Record<string, string>,
    triggerExchange?: boolean
  ) => {
    const activeReturnItems = returnItems.filter((i) => i.returnQty > 0);
    if (activeReturnItems.length === 0) {
      setError("Please select at least 1 item quantity to return.");
      return;
    }

    setSubmitting(true);
    setError(null);

    const ts = Date.now().toString().slice(-6);
    const returnNo = `RET-${ts}`;
    const isBlind = returnMode === "BLIND_RETURN";
    const targetInvoiceId = isBlind ? undefined : returnContext?.invoice_id || billNumberInput.trim();
    const effectiveRefundMode = isBlind && refundMode === "ORIGINAL_PAYMENT" ? "CREDIT_NOTE" : refundMode;

    const payload = {
      id: returnNo,
      return_no: returnNo,
      original_invoice_id: targetInvoiceId || undefined,
      return_reference_type: (isBlind ? "WITHOUT_REFERENCE" : "WITH_REFERENCE") as "WITH_REFERENCE" | "WITHOUT_REFERENCE",
      credit_note_number: effectiveRefundMode === "CREDIT_NOTE" ? `CN-${returnNo}` : undefined,
      refund_mode: effectiveRefundMode,
      is_blind_return: isBlind,
      reason_code: masterReasonCode,
      supervisor_auth_token: supervisorAuthToken,
      supervisor_auth_tokens:
        supervisorAuthTokens && Object.keys(supervisorAuthTokens).length > 0
          ? supervisorAuthTokens
          : undefined,
      reason: activeReturnItems[0]?.returnReason || "Customer Return",
      tax_total: totalTaxValue,
      grand_total: totalRefundValue,
      items: activeReturnItems.map((item) => {
        const refLine = serverPreview?.lines.find(
          (pl) =>
            (item.invoiceItemId && pl.invoice_item_id === String(item.invoiceItemId)) ||
            pl.product_id === (item.productId || item.sku)
        );
        const blindLine = blindPreview?.lines.find(
          (pl) => pl.product_id === (item.productId || item.sku)
        );
        return {
          sales_invoice_item_id: isBlind ? undefined : item.invoiceItemId,
          product_id: item.productId || item.sku || "PROD-GEN",
          code: item.sku || "CODE",
          name: item.name || "Item",
          quantity: item.returnQty,
          price: item.unitPrice || 0,
          gst_rate: item.gstRate || 0,
          tax_amount: refLine
            ? Number(refLine.tax_amount)
            : blindLine
            ? Number(blindLine.tax_amount)
            : Number(item.taxAmount || 0),
          total_amount: refLine
            ? Number(refLine.total_amount)
            : blindLine
            ? Number(blindLine.total_amount)
            : Number(item.refundAmount || 0),
          reason_code: item.reasonCode || masterReasonCode,
          condition: (item.condition || "Good").toUpperCase() as "GOOD" | "DEFECTIVE" | "DAMAGED",
          salesperson_id: item.salespersonId,
        };
      }),
    };

    try {
      const resp = await SalesReturnService.createSalesReturn(payload);
      const issuedCn = resp.credit_note_number || `CN-${resp.return_no || returnNo}`;
      const issuedAmt = Number(resp.grand_total || totalRefundValue);

      onProcessReturn({
        originalBillNo: targetInvoiceId,
        items: activeReturnItems,
        totalRefund: issuedAmt,
        refundMode: effectiveRefundMode,
        isBlindReturn: isBlind,
        creditNoteNumber: resp.credit_note_number,
      });

      if (triggerExchange && effectiveRefundMode === "CREDIT_NOTE" && onExchangeWithCreditNote) {
        onExchangeWithCreditNote({
          creditNoteNo: issuedCn,
          amount: issuedAmt,
          customerId: resp.customer_id || returnContext?.customer?.id,
          customerName: returnContext?.customer?.name,
          returnNo: resp.return_no || returnNo,
          reuseAllowed: blindPreview?.reuse_credit_note ?? true,
        });
      }
      onClose();
    } catch (err: any) {
      const msg = String(err?.message || "");
      if (!supervisorAuthToken && /supervisor authorization required/i.test(msg)) {
        const nextAction = /expired/i.test(msg)
          ? "EXPIRED_RETURN_WINDOW"
          : /blind/i.test(msg)
          ? "BLIND_RETURN"
          : /threshold|exceeds/i.test(msg)
          ? "HIGH_VALUE_RETURN"
          : "SALES_RETURN_OVERRIDE";
        setLaunchExchangeAfterAuth(Boolean(triggerExchange));
        setSupervisorActionType(nextAction);
        setShowSupervisorModal(true);
        return;
      }
      setError(msg || "Unable to process the sales return. Please review quantities and try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteReturn = async (triggerExchange: boolean = false) => {
    const activeReturnItems = returnItems.filter((i) => i.returnQty > 0);
    if (activeReturnItems.length === 0) {
      setError("Please select at least 1 item quantity to return.");
      return;
    }

    const requiredActions = resolveRequiredSupervisorActions();
    if (requiredActions.length > 0) {
      setLaunchExchangeAfterAuth(triggerExchange);
      setPendingSupervisorTokens({});
      setSupervisorActionType(requiredActions[0]);
      setShowSupervisorModal(true);
      return;
    }

    await submitSalesReturn(undefined, undefined, triggerExchange);
  };

  // Build compact 40-column thermal Credit Note / Return slip preview text
  const thermalSlipText = useMemo(() => {
    const pad = (l: string, r: string) => {
      const space = Math.max(1, 40 - l.length - r.length);
      return `${l.slice(0, Math.max(1, 40 - r.length - 1))}${" ".repeat(space)}${r}`;
    };
    const activeLines = returnItems.filter((i) => i.returnQty > 0);
    const hdr = [
      "           SMRITI RETAIL OS             ",
      "       SALES RETURN / CREDIT NOTE       ",
      "----------------------------------------",
      pad("Mode:", returnMode === "BLIND_RETURN" ? "WITHOUT BILL REF" : "WITH BILL REF"),
      pad("Ref Bill:", returnContext?.invoice_no || (returnMode === "BLIND_RETURN" ? "UNREFERENCED" : "-")),
      pad("Settlement:", refundMode),
      "----------------------------------------",
      "ITEM                  QTY     AMOUNT    ",
      "----------------------------------------",
      ...(activeLines.length > 0
        ? activeLines.map((ln) =>
            pad(
              `${(ln.name || ln.sku || "").slice(0, 20)}`,
              `${ln.returnQty}x  -${ln.refundAmount.toFixed(2)}`
            )
          )
        : ["(No items selected yet)"]),
      "----------------------------------------",
      pad("GST Reversal:", `₹${totalTaxValue.toFixed(2)}`),
      pad("NET CREDIT / REFUND:", `₹${totalRefundValue.toFixed(2)}`),
      "----------------------------------------",
      refundMode === "CREDIT_NOTE"
        ? `Valid for Exchange (${blindPreview?.reuse_credit_note === false ? "Single Use" : "Reusable Balance"})`
        : "Settled at POS Cash / Tender Drawer",
    ];
    return hdr.join("\n");
  }, [returnItems, returnMode, returnContext?.invoice_no, refundMode, totalTaxValue, totalRefundValue, blindPreview?.reuse_credit_note]);

  const isFullscreen = windowSizeMode === "FULLSCREEN";

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs ${
        isFullscreen ? "p-0" : "p-2 sm:p-4"
      }`}
    >
      <div
        data-testid="sales-return-modal-shell"
        className={`bg-white dark:bg-[#191c1e] text-[#191c1e] dark:text-[#eff1f3] shadow-2xl overflow-hidden flex flex-col transition-all ${
          isFullscreen
            ? "w-screen h-screen max-w-none max-h-none rounded-none border-0"
            : "w-[96vw] h-[92vh] max-w-[1440px] rounded-2xl border border-[#c4c5d5] dark:border-[#444653]"
        }`}
      >
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-[#c4c5d5] dark:border-[#444653] bg-[#f8f9fa] dark:bg-[#131b2e] flex justify-between items-center gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-[#ffdad6] dark:bg-[#93000a] text-[#ba1a1a] dark:text-white rounded-xl">
              <RotateCcw size={18} />
            </div>
            <div>
              <h2 className="text-base font-bold text-[#191c1d] dark:text-white">
                Sales Return, Credit Note &amp; Exchange Counter
              </h2>
              <p className="text-[11px] text-[#565e74] dark:text-[#bec6e0]">
                Referenced return with lost-receipt lookup (`Alt+3`) or unreferenced return (`Alt+5`).
              </p>
            </div>
          </div>

          {/* Mode Switcher */}
          <div className="flex items-center bg-[#e7e8e9] dark:bg-[#2d3133] p-1 rounded-xl shrink-0">
            <button
              type="button"
              onClick={() => switchMode("WITH_REFERENCE")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                returnMode === "WITH_REFERENCE"
                  ? "bg-white dark:bg-[#131b2e] text-[#00288e] dark:text-[#a8b8ff] shadow-xs"
                  : "text-[#565e74] dark:text-[#bec6e0]"
              }`}
            >
              With Bill Ref [Alt+3]
            </button>
            <button
              type="button"
              onClick={() => switchMode("BLIND_RETURN")}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg transition ${
                returnMode === "BLIND_RETURN"
                  ? "bg-white dark:bg-[#131b2e] text-[#ba1a1a] dark:text-[#ffdad6] shadow-xs"
                  : "text-[#565e74] dark:text-[#bec6e0]"
              }`}
            >
              Without Bill Ref [Alt+5]
            </button>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setWindowSizeMode((prev) => (prev === "FULLSCREEN" ? "FIT" : "FULLSCREEN"))}
              title={isFullscreen ? "Fit to Window" : "Expand to Full Screen"}
              aria-label={isFullscreen ? "Fit to Window" : "Full Screen"}
              className="text-[#565e74] hover:bg-[#e7e8e9] dark:hover:bg-[#2d3133] px-2 py-1.5 rounded-lg transition flex items-center gap-1 text-[11px] font-semibold"
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
              <span className="hidden sm:inline">{isFullscreen ? "Fit Window" : "Full Screen"}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Sales Return"
              className="text-[#565e74] hover:bg-[#f3f4f5] dark:hover:bg-[#2d3133] p-1.5 rounded-lg transition"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Error notification banner */}
        {error && (
          <div className="px-6 py-2 bg-rose-50 dark:bg-rose-950/40 border-b border-rose-200 dark:border-rose-900/60 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300 shrink-0">
            <AlertCircle size={15} className="shrink-0 text-rose-600" />
            <span className="font-medium">{error}</span>
          </div>
        )}

        {/* Controls Bar */}
        <div className="px-6 py-3.5 grid grid-cols-1 md:grid-cols-12 gap-4 bg-[#f8f9fa] dark:bg-[#131b2e] border-b border-[#c4c5d5] dark:border-[#444653] shrink-0">
          {returnMode === "WITH_REFERENCE" ? (
            <div className="md:col-span-6 flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold uppercase tracking-wider text-[#565e74] dark:text-[#bec6e0]">
                  Original Invoice / Bill Number
                </label>
                <button
                  type="button"
                  onClick={() => setShowPhoneLookup((prev) => !prev)}
                  className="text-[10px] font-bold text-[#00288e] hover:underline flex items-center gap-1"
                >
                  <Phone size={11} />
                  {showPhoneLookup ? "Hide Mobile Lookup" : "Lost Receipt? Find by Mobile"}
                </button>
              </div>
              <form onSubmit={handleLoadBill} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-[#757684]" size={15} />
                  <input
                    ref={billInputRef}
                    type="text"
                    value={billNumberInput}
                    onChange={(e) => setBillNumberInput(e.target.value)}
                    placeholder="Scan or enter Invoice No (e.g. INV-001)..."
                    className="w-full pl-9 pr-3 py-2 border border-[#c4c5d5] dark:border-[#444653] rounded-xl bg-white dark:bg-[#191c1e] text-xs font-mono font-bold outline-none focus:border-[#00288e]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loadingContext || !billNumberInput.trim()}
                  className="px-4 py-2 bg-[#00288e] text-white rounded-xl text-xs font-bold hover:bg-[#1e40af] transition shrink-0 flex items-center gap-1.5 disabled:opacity-50"
                >
                  {loadingContext ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />}
                  <span>Load Bill</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="md:col-span-6 flex flex-col gap-1 relative">
              <div className="flex items-center justify-between">
                <label className="text-[10px] font-bold uppercase tracking-wider text-[#ba1a1a]">
                  Scan Barcode / SKU or Search Product [F11]
                </label>
                <span className="text-[10px] font-semibold flex items-center gap-1 text-[#565e74]">
                  {blindPreview?.allow_rate_alteration_wor ? (
                    <>
                      <Unlock size={10} className="text-amber-600" /> Rate Editable (Store Policy ON)
                    </>
                  ) : (
                    <>
                      <Lock size={10} className="text-[#00288e]" /> Catalog Rate Locked
                    </>
                  )}
                </span>
              </div>
              <div className="relative">
                <Barcode className="absolute left-3 top-1/2 -translate-y-1/2 text-[#ba1a1a]" size={15} />
                <input
                  ref={skuInputRef}
                  type="text"
                  value={skuSearchInput}
                  onChange={(e) => setSkuSearchInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && skuMatches.length > 0) {
                      e.preventDefault();
                      handleAddBlindItem(skuMatches[0]);
                    }
                  }}
                  placeholder="Scan item barcode or type SKU / article name..."
                  className="w-full pl-9 pr-8 py-2 border border-[#ba1a1a]/60 rounded-xl bg-white dark:bg-[#191c1e] text-xs font-mono font-bold outline-none focus:border-[#ba1a1a]"
                />
                {searchingSku && (
                  <Loader2 size={13} className="animate-spin absolute right-3 top-1/2 -translate-y-1/2 text-[#757684]" />
                )}
              </div>

              {skuMatches.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 z-30 bg-white dark:bg-[#1e2226] border border-[#c4c5d5] dark:border-[#444653] rounded-xl shadow-xl overflow-hidden max-h-52 overflow-y-auto">
                  {skuMatches.map((hit) => (
                    <button
                      key={hit.productId}
                      type="button"
                      onClick={() => handleAddBlindItem(hit)}
                      className="w-full px-3 py-2 text-left text-xs hover:bg-[#f0f4ff] dark:hover:bg-[#1a233b] flex items-center justify-between border-b last:border-b-0 border-[#eceef0] dark:border-[#2d3133]"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Plus size={12} className="text-[#00288e] shrink-0" />
                        <span className="font-mono font-bold text-[#00288e] shrink-0">{hit.code}</span>
                        <span className="truncate">{hit.name}</span>
                      </div>
                      <span className="font-mono font-bold shrink-0 ml-2">₹{hit.price.toFixed(2)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Refund Settlement Method */}
          <div className="md:col-span-6 flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-[#565e74] dark:text-[#bec6e0]">
              Refund Settlement Method
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setRefundMode("CREDIT_NOTE")}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                  refundMode === "CREDIT_NOTE"
                    ? "bg-[#00288e] text-white shadow-xs"
                    : "bg-white dark:bg-[#2d3133] border border-[#c4c5d5] dark:border-[#444653]"
                }`}
              >
                <FileText size={13} />
                Credit Note
              </button>
              <button
                type="button"
                onClick={() => setRefundMode("CASH")}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                  refundMode === "CASH"
                    ? "bg-[#00288e] text-white shadow-xs"
                    : "bg-white dark:bg-[#2d3133] border border-[#c4c5d5] dark:border-[#444653]"
                }`}
              >
                <Banknote size={13} />
                Cash Refund
              </button>
              <button
                type="button"
                disabled={returnMode === "BLIND_RETURN"}
                onClick={() => setRefundMode("ORIGINAL_PAYMENT")}
                title={returnMode === "BLIND_RETURN" ? "Requires original invoice payment reference" : undefined}
                className={`py-2 px-3 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed ${
                  refundMode === "ORIGINAL_PAYMENT"
                    ? "bg-[#00288e] text-white shadow-xs"
                    : "bg-white dark:bg-[#2d3133] border border-[#c4c5d5] dark:border-[#444653]"
                }`}
              >
                <CreditCard size={13} />
                Original Mode
              </button>
            </div>
          </div>
        </div>

        {/* Lost Receipt Phone Search Drawer */}
        {returnMode === "WITH_REFERENCE" && showPhoneLookup && (
          <div className="px-6 py-3 bg-[#f0f4ff] dark:bg-[#161f36] border-b border-[#c4c5d5] dark:border-[#444653] shrink-0">
            <form onSubmit={handleSearchByPhone} className="flex items-center gap-2 mb-2">
              <Phone size={14} className="text-[#00288e]" />
              <input
                type="text"
                value={phoneSearchInput}
                onChange={(e) => setPhoneSearchInput(e.target.value)}
                placeholder="Enter customer mobile number or code (e.g. 9876543210)..."
                className="flex-1 px-3 py-1.5 border border-[#c4c5d5] dark:border-[#444653] rounded-lg bg-white dark:bg-[#191c1e] text-xs font-mono outline-none"
              />
              <button
                type="submit"
                disabled={phoneSearchLoading}
                className="px-3 py-1.5 bg-[#00288e] text-white rounded-lg text-xs font-bold flex items-center gap-1 disabled:opacity-50"
              >
                {phoneSearchLoading ? <Loader2 size={12} className="animate-spin" /> : <Search size={12} />}
                <span>Find Bills</span>
              </button>
            </form>
            {phoneMatches.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2 max-h-36 overflow-y-auto">
                {phoneMatches.map((inv) => (
                  <button
                    key={inv.invoice_id}
                    type="button"
                    onClick={() => void handleLoadBillById(inv.invoice_id)}
                    className="text-left p-2 rounded-lg bg-white dark:bg-[#191c1e] border border-[#c4c5d5] dark:border-[#444653] hover:border-[#00288e] text-xs transition"
                  >
                    <div className="flex justify-between font-mono font-bold text-[#00288e]">
                      <span>{inv.invoice_no}</span>
                      <span>₹{Number(inv.grand_total).toFixed(2)}</span>
                    </div>
                    <div className="text-[10px] text-[#565e74] flex justify-between mt-0.5">
                      <span>{inv.customer_name || "Customer"}</span>
                      <span>{inv.date} ({inv.item_count} items)</span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Invoice Context Header Banner */}
        {returnContext && returnMode === "WITH_REFERENCE" && (
          <div className="px-6 py-2 bg-[#f0f4ff] dark:bg-[#1a233b] border-b border-[#c4c5d5] dark:border-[#444653] flex flex-wrap items-center justify-between text-xs text-[#2e3135] dark:text-[#c4c5d5] shrink-0">
            <div className="flex items-center gap-4">
              <span className="flex items-center gap-1 font-mono font-bold text-[#00288e] dark:text-[#a8b8ff]">
                <FileText size={13} /> #{returnContext.invoice_no || returnContext.invoice_id}
              </span>
              <span className="flex items-center gap-1 text-[#565e74] dark:text-[#bec6e0]">
                <Calendar size={13} /> {returnContext.invoice_date}
              </span>
              {returnContext.customer && (
                <span className="flex items-center gap-1 text-[#565e74] dark:text-[#bec6e0]">
                  <User size={13} /> {returnContext.customer.name}
                </span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold flex items-center gap-1">
                <ShieldCheck size={11} /> Window: {returnContext.effective_policy?.return_window_days ?? 30} Days
              </span>
            </div>
          </div>
        )}

        {/* Blind Policy & Master Reason/Condition Bar */}
        <div className="px-6 py-2 bg-[#fcfcfd] dark:bg-[#181e2c] border-b border-[#eceef0] dark:border-[#2d3133] flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase text-[#565e74]">Default Reason:</span>
              <select
                value={masterReasonCode}
                onChange={(e) => {
                  setMasterReasonCode(e.target.value);
                  applyMasterDefaultsToAll(e.target.value, masterCondition);
                }}
                className="text-[11px] px-2 py-1 border border-[#c4c5d5] dark:border-[#444653] rounded-lg bg-white dark:bg-[#191c1e] outline-none"
              >
                {REASON_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold uppercase text-[#565e74]">Stock Bucket:</span>
              <select
                value={masterCondition}
                onChange={(e) => {
                  const next = e.target.value as "Good" | "Defective" | "Damaged";
                  setMasterCondition(next);
                  applyMasterDefaultsToAll(masterReasonCode, next);
                }}
                className="text-[11px] px-2 py-1 border border-[#c4c5d5] dark:border-[#444653] rounded-lg bg-white dark:bg-[#191c1e] outline-none"
              >
                <option value="Good">Good (Sellable)</option>
                <option value="Defective">Defective (Quarantine)</option>
                <option value="Damaged">Damaged (Quarantine)</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {returnMode === "BLIND_RETURN" && blindPreview && (
              <>
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#2d3133] text-[10px] font-semibold">
                  LSQ Pricing: {blindPreview.apply_lsq_for_return_wor ? "ON" : "OFF"}
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[10px] font-semibold">
                  Manager PIN Required
                </span>
                {blindPreview.below_min_credit_note_value && refundMode === "CREDIT_NOTE" && (
                  <span className="px-2 py-0.5 rounded bg-rose-50 text-rose-700 text-[10px] font-semibold">
                    Below Min CN (₹{Number(blindPreview.min_val_for_credit_note).toFixed(0)})
                  </span>
                )}
              </>
            )}
            <button
              type="button"
              onClick={() => setShowSlipPreview((prev) => !prev)}
              className="text-[11px] font-semibold text-[#00288e] flex items-center gap-1 hover:underline"
            >
              <Printer size={12} />
              {showSlipPreview ? "Hide 40-Col Slip" : "Show 40-Col Slip"}
            </button>
          </div>
        </div>

        {/* Main Workspace: Grid + Optional 40-Col Thermal Slip */}
        <div className="p-5 flex-1 flex gap-4 overflow-hidden">
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="flex justify-between items-center mb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#565e74] dark:text-[#bec6e0]">
                {returnMode === "WITH_REFERENCE"
                  ? `Eligible Items from Original Invoice (${returnItems.length})`
                  : `Scanned Unreferenced Return Basket (${returnItems.length})`}
              </span>
              <span className="text-xs font-bold font-mono text-[#ba1a1a]">
                Units Selected: {totalReturnedQty}
              </span>
            </div>

            <div className="border border-[#c4c5d5] dark:border-[#444653] rounded-xl overflow-hidden flex-1 flex flex-col">
              <div className="overflow-auto flex-1">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#edeeef] dark:bg-[#131b2e] sticky top-0 text-[10px] font-bold uppercase tracking-wider text-[#565e74] dark:text-[#bec6e0] border-b border-[#c4c5d5] dark:border-[#444653]">
                    <tr>
                      <th className="px-2.5 py-2.5 w-8 text-center">#</th>
                      <th className="px-2.5 py-2.5 w-24">SKU</th>
                      <th className="px-2.5 py-2.5">Item Description</th>
                      {returnMode === "WITH_REFERENCE" && (
                        <>
                          <th className="px-2 py-2.5 text-center w-16">Sold</th>
                          <th className="px-2 py-2.5 text-center w-16 text-emerald-600">Avail</th>
                        </>
                      )}
                      <th className="px-2 py-2.5 text-center w-20 text-[#ba1a1a]">Ret Qty</th>
                      <th className="px-2.5 py-2.5 text-right w-24">Unit Rate</th>
                      <th className="px-2.5 py-2.5 w-36">Return Reason</th>
                      <th className="px-2.5 py-2.5 w-28">Condition</th>
                      <th className="px-2.5 py-2.5 text-right w-24">Refund Value</th>
                      {returnMode === "BLIND_RETURN" && <th className="px-2 py-2.5 w-8"></th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#eceef0] dark:divide-[#2d3133]">
                    {returnItems.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="px-6 py-12 text-center text-[#757684]">
                          {loadingContext ? (
                            <div className="flex items-center justify-center gap-2">
                              <Loader2 size={16} className="animate-spin text-[#00288e]" />
                              <span>Loading return context...</span>
                            </div>
                          ) : returnMode === "WITH_REFERENCE" ? (
                            <span>Scan an Invoice number above or use Lost Receipt mobile lookup.</span>
                          ) : (
                            <span>Scan a Barcode or search SKU above (`F11`) to add unreferenced items.</span>
                          )}
                        </td>
                      </tr>
                    ) : (
                      returnItems.map((item, idx) => {
                        const isReturning = item.returnQty > 0;
                        const maxAllowed = item.remainingQty ?? item.originalQty ?? 999;
                        const rateEditable =
                          returnMode === "BLIND_RETURN" && Boolean(blindPreview?.allow_rate_alteration_wor);
                        return (
                          <tr
                            key={`${item.productId || item.sku}-${idx}`}
                            className={`transition ${
                              isReturning ? "bg-[#ffdad6]/20 dark:bg-[#93000a]/10 font-medium" : "opacity-75"
                            }`}
                          >
                            <td className="px-2.5 py-2 text-center font-mono text-[#757684]">{idx + 1}</td>
                            <td className="px-2.5 py-2 font-mono font-bold text-[#00288e] dark:text-[#a8b8ff]">
                              {item.sku}
                            </td>
                            <td className="px-2.5 py-2">{item.name}</td>
                            {returnMode === "WITH_REFERENCE" && (
                              <>
                                <td className="px-2 py-2 text-center font-mono">{item.originalQty}</td>
                                <td className="px-2 py-2 text-center font-mono font-bold text-emerald-600">
                                  {item.remainingQty ?? item.originalQty}
                                </td>
                              </>
                            )}
                            <td className="px-2 py-2 text-center">
                              <input
                                type="number"
                                min={returnMode === "BLIND_RETURN" ? 1 : 0}
                                max={returnMode === "WITH_REFERENCE" ? maxAllowed : undefined}
                                value={item.returnQty}
                                onChange={(e) => handleQtyChange(idx, parseInt(e.target.value, 10) || 0)}
                                className="w-16 h-7 px-2 border border-[#ba1a1a] rounded-lg text-center font-mono font-bold text-xs bg-white dark:bg-[#191c1e] text-[#ba1a1a] outline-none"
                              />
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono">
                              {rateEditable ? (
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={item.unitPrice ?? 0}
                                  onChange={(e) => handleBlindRateChange(idx, parseFloat(e.target.value))}
                                  className="w-20 h-7 px-1.5 border border-amber-500 rounded text-right font-mono font-bold text-xs bg-white dark:bg-[#191c1e] outline-none"
                                />
                              ) : (
                                <>₹{(item.unitPrice ?? 0).toFixed(2)}</>
                              )}
                            </td>
                            <td className="px-2.5 py-2">
                              <select
                                disabled={!isReturning}
                                value={item.reasonCode || masterReasonCode}
                                onChange={(e) => handleReasonChange(idx, e.target.value)}
                                className="w-full text-[11px] p-1 border border-[#c4c5d5] dark:border-[#444653] rounded-lg bg-white dark:bg-[#191c1e] outline-none"
                              >
                                {REASON_OPTIONS.map((opt) => (
                                  <option key={opt.code} value={opt.code}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="px-2.5 py-2">
                              <select
                                disabled={!isReturning}
                                value={item.condition}
                                onChange={(e) => handleConditionChange(idx, e.target.value as any)}
                                className="w-full text-[11px] p-1 border border-[#c4c5d5] dark:border-[#444653] rounded-lg bg-white dark:bg-[#191c1e] outline-none"
                              >
                                <option value="Good">Good (Sellable)</option>
                                <option value="Defective">Defective</option>
                                <option value="Damaged">Damaged</option>
                              </select>
                            </td>
                            <td className="px-2.5 py-2 text-right font-mono font-bold text-sm text-[#ba1a1a]">
                              -₹{item.refundAmount.toFixed(2)}
                            </td>
                            {returnMode === "BLIND_RETURN" && (
                              <td className="px-2 py-2 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveBlindItem(idx)}
                                  className="text-rose-500 hover:text-rose-700 p-1 rounded"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {showSlipPreview && (
            <div className="w-72 shrink-0 hidden lg:flex flex-col border border-[#c4c5d5] dark:border-[#444653] rounded-xl overflow-hidden bg-[#f8f9fa] dark:bg-[#131b2e]">
              <div className="px-3 py-2 border-b border-[#c4c5d5] dark:border-[#444653] flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-[#565e74]">
                <span className="flex items-center gap-1">
                  <Printer size={11} /> 40-Col Slip Preview
                </span>
                <span>{refundMode === "CREDIT_NOTE" ? "CN LEDGER" : refundMode}</span>
              </div>
              <pre className="p-3 text-[10px] leading-relaxed font-mono text-[#191c1e] dark:text-[#eff1f3] overflow-auto flex-1 whitespace-pre">
                {thermalSlipText}
              </pre>
            </div>
          )}
        </div>

        {/* Footer Summary & Actions */}
        <div className="px-6 py-4 bg-[#f8f9fa] dark:bg-[#131b2e] border-t border-[#c4c5d5] dark:border-[#444653] flex flex-wrap justify-between items-center gap-3 shrink-0">
          <div className="flex items-center gap-6">
            <div className="flex flex-col">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#565e74] dark:text-[#bec6e0]">
                Total Refund Payable (Incl. GST ₹{totalTaxValue.toFixed(2)})
              </span>
              <span className="text-2xl font-bold font-mono text-[#ba1a1a]">
                -₹{totalRefundValue.toFixed(2)}
              </span>
            </div>
            <div className="h-8 w-px bg-[#c4c5d5] dark:bg-[#444653]"></div>
            <span className="text-xs text-[#565e74] dark:text-[#bec6e0]">
              Mode: <strong>{refundMode}</strong>
            </span>
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-4 py-2.5 border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#2d3133] rounded-xl text-xs font-bold hover:bg-[#e7e8e9] transition disabled:opacity-50"
            >
              Cancel
            </button>
            {refundMode === "CREDIT_NOTE" && onExchangeWithCreditNote && (
              <button
                type="button"
                disabled={totalReturnedQty === 0 || submitting || previewLoading || !previewReady}
                onClick={() => void handleCompleteReturn(true)}
                className="px-4 py-2.5 bg-[#00288e] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-sm disabled:opacity-40"
              >
                {submitting || previewLoading ? <Loader2 size={14} className="animate-spin" /> : <ArrowRightLeft size={14} />}
                <span>Credit Note &amp; Exchange in New Bill [F8]</span>
              </button>
            )}
            <button
              type="button"
              disabled={totalReturnedQty === 0 || submitting || previewLoading || !previewReady}
              onClick={() => void handleCompleteReturn(false)}
              className="px-5 py-2.5 bg-[#ba1a1a] hover:bg-[#93000a] text-white rounded-xl text-xs font-bold transition flex items-center gap-2 shadow-sm disabled:opacity-40"
            >
              {submitting || previewLoading ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle size={15} />}
              <span>{previewLoading ? "Calculating..." : "Issue Return & Refund"}</span>
            </button>
          </div>
        </div>
      </div>

      {showSupervisorModal && (
        <ProPosSupervisorAuthModal
          isOpen={showSupervisorModal}
          onClose={() => setShowSupervisorModal(false)}
          actionType={supervisorActionType}
          referenceId={
            returnMode === "WITH_REFERENCE"
              ? returnContext?.invoice_id || billNumberInput.trim() || undefined
              : undefined
          }
          maxAmount={supervisorActionType === "HIGH_VALUE_RETURN" ? totalRefundValue : undefined}
          amountOrVariance={totalRefundValue}
          actionDescription="Supervisor verification required for blind return, expired return window, or return above threshold."
          onAuthorized={(authResult: SupervisorAuthResult) => {
            const nextTokens = {
              ...pendingSupervisorTokens,
              [supervisorActionType]: authResult.auth_token,
            };
            const requiredActions = resolveRequiredSupervisorActions();
            const remaining = requiredActions.find((act) => !nextTokens[act]);
            if (remaining) {
              setPendingSupervisorTokens(nextTokens);
              setSupervisorActionType(remaining);
              return;
            }
            setShowSupervisorModal(false);
            setPendingSupervisorTokens({});
            void submitSalesReturn(authResult.auth_token, nextTokens, launchExchangeAfterAuth);
          }}
        />
      )}
    </div>
  );
};

export default SmritiProPosSalesReturnModal;
