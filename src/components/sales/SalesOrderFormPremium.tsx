/**
 * Project      : SMRITI Retail OS
 * Module       : Sales Order Form - Premium Edition
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * 
 * Description  : Enterprise-grade Sales Order Form with premium UI/UX
 *                Professional design, smooth interactions, and working lookups
 * 
 * Version      : 3.31.1
 * Created      : 2026-08-31
 * Modified     : 2026-11-03
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useState, useCallback, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import {
  Save,
  Plus,
  Trash2,
  FileText,
  User,
  Users,
  Clock,
  Search,
  Upload,
  ChevronDown,
  AlertCircle,
  CheckCircle,
  Printer,
  X,
  Loader2,
  Lock,
  Wallet,
  Grid3X3,
  ArrowRightLeft,
} from "lucide-react";
import { formatCurrency, formatQuantity } from "../../utils/formatters";
import { apiFetchV1 } from "../../lib/apiFetchV1";
import type { SalesTransaction } from "../../domain/sales/transaction";
import { calculateLineTotal } from "../../services/sales/transactionCalculator";
import {
  toSharedSalesLineItem,
  getSalesOrderSummary,
} from "./salesOrderTypesAndHelpers";
import type {
  SalesOrderItem,
  Customer,
  StockItem,
  SalesOrderFormData,
  SalesOrderItemMasterResolution,
  SalesOrderPricingResolution,
} from "./salesOrderTypesAndHelpers";
export type {
  SalesOrderItem,
  Customer,
  StockItem,
  SalesOrderFormData,
};
import { validateSalesTransaction } from "../../services/sales/transactionValidator";
import { validateSalesOrderItems } from "../../utils/salesOrderValidation";
import { TransactionAttachmentPanel } from "../common/TransactionAttachmentPanel";
import type { TransactionAttachment } from "../../domain/attachment";
import { useF2Screen } from "../../context/F2DispatcherContext.tsx";
import type { LookupResult } from "../../context/F2DispatcherContext.tsx";
import { GlobalGridImportModal } from "../gridInput/GlobalGridImportModal";
import { GRID_PROFILES } from "../../services/gridInput/gridProfiles";
import type { ParsedGridRow, GridImportMode } from "../../services/gridInput/types";
import { SalesOrderMatrixDrawer } from "./SalesOrderMatrixDrawer";

// ═══════════════════════════════════════════════════════════════════════════════
// TYPE DEFINITIONS
// ═══════════════════════════════════════════════════════════════════════════════

interface SalesOrderFormProps {
  initialData?: Partial<SalesOrderFormData>;
  onSubmit?: (data: SalesOrderFormData) => Promise<void>;
  onCancel?: () => void;
  compact?: boolean;
  readOnly?: boolean;
  workspaceFill?: boolean;
  existingAdvanceTotal?: number;
  onOpenAdvanceModal?: () => void;
  onPrintOrder?: () => void;
}

// ═══════════════════════════════════════════════════════════════════════════════
// CUSTOMER LOOKUP MODAL
// ═══════════════════════════════════════════════════════════════════════════════

const CustomerLookupModal: React.FC<{
  isOpen: boolean;
  onSelect: (customer: Customer) => void;
  onClose: () => void;
}> = ({ isOpen, onSelect, onClose }) => {
  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      searchInputRef.current?.focus();
      loadCustomers();
    }
  }, [isOpen]);

  const loadCustomers = async (query = "") => {
    setLoading(true);
    try {
      const data = await apiFetchV1("/crm/customers", {
        params: query ? { search: query } : {},
      });
      setCustomers(Array.isArray(data) ? data : data.data || []);
    } catch (err) {
      console.error("Failed to load customers:", err);
      setCustomers([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (value: string) => {
    setSearch(value);
    await loadCustomers(value.trim());
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl overflow-hidden"
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-blue-600 to-blue-700 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <User className="w-5 h-5 text-white" />
                <h2 className="text-lg font-bold text-white">Customer Lookup (F2)</h2>
              </div>
              <button onClick={onClose} className="text-white hover:bg-blue-800 p-1 rounded transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search */}
            <div className="p-4 border-b border-slate-200 bg-slate-50">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search by code or name..."
                  value={search}
                  onChange={(e) => handleSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
            </div>

            {/* Results */}
            <div className="max-h-96 overflow-y-auto">
              {loading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-5 h-5 text-blue-600 animate-spin" />
                </div>
              ) : customers.length === 0 ? (
                <div className="py-8 px-4 text-center text-slate-500">
                  <Users className="w-12 h-12 mx-auto mb-2 text-slate-300" />
                  <p>No customers found. Try a different search.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {customers.map((customer) => (
                    <motion.button
                      key={customer.id}
                      onClick={() => {
                        onSelect(customer);
                        onClose();
                      }}
                      whileHover={{ backgroundColor: "#f0f9ff" }}
                      className="w-full text-left p-4 hover:bg-blue-50 transition flex items-center justify-between"
                    >
                      <div className="flex-1">
                        <div className="font-semibold text-slate-900">{customer.name}</div>
                        <div className="text-sm text-slate-500 mt-0.5">
                          {customer.code} • {customer.phone || "—"}
                        </div>
                      </div>
                      <ChevronDown className="w-4 h-4 text-slate-400 rotate-[-90deg]" />
                    </motion.button>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

// ═══════════════════════════════════════════════════════════════════════════════
// STOCK LOOKUP MODAL
// ═══════════════════════════════════════════════════════════════════════════════

const StockLookupModal: React.FC<{
  isOpen: boolean;
  onSelect: (item: StockItem) => void;
  onClose: () => void;
}> = ({ isOpen, onSelect, onClose }) => {
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<StockItem[]>([]);
  const [loading, setLoading] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      searchInputRef.current?.focus();
      loadItems(search || "");
    }
  }, [isOpen]);

  const loadItems = async (query = "") => {
    setLoading(true);
    try {
      const data = await apiFetchV1("/inventory/", {
        params: query ? { q: query } : {},
      });
      const rows = Array.isArray(data) ? data : (data?.items || data?.data || []);
      setItems(rows.map((item: any) => ({
        ...item,
        productId: item.product_id || item.productId,
        itemId: item.item_id || item.itemId,
        variantId: item.variant_id || item.variantId,
        barcode: item.barcode || item.ean || item.item_barcode || "",
        code: item.code || item.stock_no || item.sku || item.barcode || "",
        description: item.description || item.name || "",
        rate: Number(item.rate ?? item.price ?? 0),
      })));
    } catch (err) {
      console.error("Failed to load items:", err);
      setItems([]);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = async (value: string) => {
    setSearch(value);
    await loadItems(value.trim());
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden"
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-emerald-600 to-emerald-700 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Search className="w-5 h-5 text-white" />
                <h2 className="text-lg font-bold text-white">Stock Item Lookup (F2)</h2>
              </div>
              <button onClick={onClose} className="text-white hover:bg-emerald-800 p-1 rounded transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search */}
            <div className="p-4 border-b border-slate-200 bg-slate-50">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  placeholder="Search by code or description..."
                  value={search}
                  onChange={(e) => handleSearch(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-emerald-500 focus:border-transparent"
                />
              </div>
            </div>

            {/* Results */}
            <div className="max-h-96 overflow-y-auto">
              {loading ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-5 h-5 text-emerald-600 animate-spin" />
                </div>
              ) : items.length === 0 ? (
                <div className="py-8 px-4 text-center text-slate-500">
                  <FileText className="w-12 h-12 mx-auto mb-2 text-slate-300" />
                  <p>No items found. Try a different search.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {items.map((item) => (
                    <motion.button
                      key={item.id}
                      onClick={() => {
                        onSelect(item);
                        onClose();
                      }}
                      whileHover={{ backgroundColor: "#f0fdf4" }}
                      className="w-full text-left p-4 hover:bg-emerald-50 transition flex items-center justify-between"
                    >
                      <div className="flex-1">
                        <div className="font-semibold text-slate-900">{item.code}</div>
                        <div className="text-sm text-slate-600 mt-1">{item.description}</div>
                        <div className="flex gap-4 mt-2 text-xs text-slate-500">
                          <span>Rate: {formatCurrency(item.rate)}</span>
                          {item.onhand !== undefined && <span>On-hand: {formatQuantity(item.onhand)}</span>}
                        </div>
                      </div>
                      <ChevronDown className="w-4 h-4 text-slate-400 rotate-[-90deg]" />
                    </motion.button>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

// ═══════════════════════════════════════════════════════════════════════════════
// GLOBAL GRID IMPORT INTEGRATION (SMRITI Standard v6.56.0)
// Powered by GlobalGridImportModal & GridInputEngine
// ═══════════════════════════════════════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════════════
// RECALL TRANSACTION MODAL
// ═══════════════════════════════════════════════════════════════════════════════

const RecallTransactionModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onRecall: (formData: Partial<SalesOrderFormData>) => void;
}> = ({ isOpen, onClose, onRecall }) => {
  const [transactions, setTransactions] = useState<Array<{ id: string; docNo: string; date: string; customer: string; amount: number; status: string }>>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (isOpen) {
      loadTransactions();
    }
  }, [isOpen]);

  const loadTransactions = async () => {
    setLoading(true);
    try {
      // Fetch suspended/previous orders from API
      const data = await apiFetchV1("/sales/orders", {
        params: { status: "suspended,draft", limit: 50, sort: "-date" },
      });
      setTransactions(
        Array.isArray(data) ? data.slice(0, 10) : data.data?.slice(0, 10) || []
      );
    } catch (err) {
      console.error("Failed to load transactions:", err);
      setTransactions([]);
    } finally {
      setLoading(false);
    }
  };

  const handleRecall = async (transactionId: string) => {
    try {
      const cleanId = String(transactionId || "").replace(/^:/, "").trim();
      if (!cleanId) return;
      const data = await apiFetchV1(`/sales/orders/${encodeURIComponent(cleanId)}`);
      if (data) {
        onRecall(data);
        onClose();
      }
    } catch (err) {
      console.error("Failed to recall transaction:", err);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9999] bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden"
          >
            {/* Header */}
            <div className="bg-gradient-to-r from-slate-700 to-slate-800 px-6 py-4 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <Clock className="w-5 h-5 text-white" />
                <h2 className="text-lg font-bold text-white">Recall Transaction</h2>
              </div>
              <button onClick={onClose} className="text-white hover:bg-slate-900 p-1 rounded transition">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Content */}
            <div className="max-h-96 overflow-y-auto">
              {loading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader2 className="w-6 h-6 text-slate-400 animate-spin" />
                </div>
              ) : transactions.length === 0 ? (
                <div className="py-12 px-6 text-center text-slate-500">
                  <Clock className="w-12 h-12 mx-auto mb-3 text-slate-300" />
                  <p>No suspended or draft orders found.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {transactions.map((txn) => (
                    <motion.button
                      key={txn.id}
                      onClick={() => handleRecall(txn.id)}
                      whileHover={{ backgroundColor: "#f8fafc" }}
                      className="w-full text-left p-4 hover:bg-slate-50 transition flex items-center justify-between"
                    >
                      <div className="flex-1">
                        <div className="font-semibold text-slate-900">{txn.docNo}</div>
                        <div className="text-sm text-slate-600 mt-1">
                          <span>{txn.customer}</span>
                          <span className="mx-2">•</span>
                          <span>{txn.date}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="font-bold text-slate-900">{formatCurrency(txn.amount)}</div>
                        <div className="text-xs text-slate-500 mt-1">{txn.status}</div>
                      </div>
                    </motion.button>
                  ))}
                </div>
              )}
            </div>

            {/* Footer */}
            <div className="border-t border-slate-200 px-6 py-4 flex gap-2 justify-end bg-slate-50">
              <button
                onClick={onClose}
                className="px-4 py-2 border border-slate-300 rounded-lg text-sm font-medium text-slate-700 hover:bg-white transition"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

// ═══════════════════════════════════════════════════════════════════════════════
// FLAT ENTERPRISE SALES ORDER HEADER COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

const PremiumSalesOrderHeader: React.FC<{
  formData: Partial<SalesOrderFormData>;
  onFieldChange: (field: string, value: any) => void;
  errors?: Record<string, string>;
  onImportClick?: () => void;
  onRecallClick?: () => void;
  onToggleMatrixClick?: () => void;
  onPrintOrder?: () => void;
  showMatrixDrawer?: boolean;
  readOnly?: boolean;
}> = ({
  formData,
  onFieldChange,
  errors = {},
  onImportClick,
  onRecallClick,
  onToggleMatrixClick,
  onPrintOrder,
  showMatrixDrawer = false,
  readOnly = false,
}) => {
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [staffOptions, setStaffOptions] = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    let active = true;
    void apiFetchV1<any>("/staff?limit=100")
      .then((res) => {
        if (!active) return;
        const list = Array.isArray(res) ? res : res?.items || res?.data || [];
        setStaffOptions(
          list
            .filter((s: any) => s && (s.name || s.full_name || s.code))
            .map((s: any) => ({ id: String(s.id || s.name), name: String(s.name || s.full_name || s.code) })),
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleCustomerSelect = (customer: Customer) => {
    onFieldChange("customerId", customer.id);
    onFieldChange("customerCode", customer.code);
    onFieldChange("customerName", customer.name);
  };

  const isExistingOrder = Boolean(formData.id || (formData.docNumber && formData.docNumber !== "Auto"));

  return (
    <>
      <div className="bg-white">
        {/* Compact Flat Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700">
              {readOnly ? "READ ONLY" : isExistingOrder ? "EDIT BOOKING" : "NEW BOOKING"}
            </span>
            <span className="font-mono text-xs font-bold text-slate-900">
              {formData.docNumber || "Auto Number"}
            </span>
            {formData.orderStatus && (
              <span className="rounded border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-semibold text-slate-700">
                {formData.orderStatus}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {!readOnly && (
              <>
                <button
                  type="button"
                  onClick={onImportClick}
                  className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  title="Import lines from CSV / Excel / PDT"
                >
                  <Upload className="h-3.5 w-3.5 text-slate-500" />
                  Import
                </button>
                <button
                  type="button"
                  onClick={onRecallClick}
                  className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                  title="Recall draft or previous order"
                >
                  <Clock className="h-3.5 w-3.5 text-slate-500" />
                  Recall
                </button>
                <button
                  type="button"
                  onClick={onToggleMatrixClick}
                  className={`inline-flex h-7 items-center gap-1 rounded border px-2.5 text-xs font-semibold transition ${
                    showMatrixDrawer
                      ? "border-indigo-600 bg-indigo-600 text-white"
                      : "border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                  }`}
                  title="Open live-catalog Size-Run Matrix entry drawer (F4)"
                >
                  <Grid3X3 className="h-3.5 w-3.5" />
                  Size Matrix (F4)
                </button>
              </>
            )}
            {onPrintOrder && (
              <button
                type="button"
                onClick={onPrintOrder}
                className="inline-flex h-7 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                title="Open Booking Slip PDF"
              >
                <Printer className="h-3.5 w-3.5 text-slate-600" />
                Print Slip
              </button>
            )}
          </div>
        </div>

        {/* High-Density 2-Row Header Grid */}
        <div className="grid grid-cols-2 gap-2.5 p-3 sm:grid-cols-4 lg:grid-cols-6">
          {/* Row 1: Document Metadata */}
          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Order No</label>
            <input
              type="text"
              value={formData.docNumber || "Auto"}
              readOnly
              className="h-8 rounded border border-slate-300 bg-slate-100 px-2 font-mono text-xs font-semibold text-slate-600 cursor-not-allowed"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Booking Date</label>
            <input
              type="date"
              value={formData.docDate || new Date().toISOString().split("T")[0]}
              onChange={(e) => onFieldChange("docDate", e.target.value)}
              readOnly={readOnly}
              disabled={readOnly}
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Delivery Date</label>
            <input
              type="date"
              value={formData.deliveryDate || ""}
              onChange={(e) => onFieldChange("deliveryDate", e.target.value)}
              readOnly={readOnly}
              disabled={readOnly}
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Trial / Fitting Dt</label>
            <input
              type="date"
              value={formData.trialDate || ""}
              onChange={(e) => onFieldChange("trialDate", e.target.value)}
              readOnly={readOnly}
              disabled={readOnly}
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Customer PO / Ref</label>
            <input
              type="text"
              value={formData.referenceNo || ""}
              onChange={(e) => onFieldChange("referenceNo", e.target.value)}
              placeholder="PO-2026-01 / Walk-in"
              readOnly={readOnly}
              disabled={readOnly}
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Order Status</label>
            <select
              value={formData.orderStatus || "Confirmed"}
              onChange={(e) => onFieldChange("orderStatus", e.target.value)}
              disabled={readOnly}
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            >
              <option value="Draft">Draft</option>
              <option value="Confirmed">Confirmed</option>
              <option value="Approved">Approved</option>
              <option value="Closed">Closed</option>
            </select>
          </div>

          {/* Row 2: Customer, Staff & Terms */}
          <div className="flex flex-col gap-1 col-span-2">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Customer (F2 Code / Name / Mobile)
            </label>
            <div className="flex items-center gap-1">
              <input
                type="text"
                data-f2-entity="customer"
                aria-label="Customer Code (F2 to browse)"
                value={formData.customerCode || ""}
                onChange={(e) => {
                  onFieldChange("customerCode", e.target.value);
                  onFieldChange("customerId", "");
                  onFieldChange("customerName", "");
                }}
                placeholder="Code"
                readOnly={readOnly}
                disabled={readOnly}
                className={`h-8 w-24 rounded border px-2 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100 ${
                  errors.customerCode ? "border-rose-500 bg-rose-50" : "border-slate-300 bg-white"
                }`}
              />
              <button
                type="button"
                onClick={() => setShowCustomerModal(true)}
                disabled={readOnly}
                className="h-8 rounded bg-blue-700 px-2.5 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-50"
                title="Browse Customers (F2)"
              >
                F2
              </button>
              <input
                type="text"
                value={formData.customerName || ""}
                readOnly
                placeholder="Select customer via F2..."
                className="h-8 min-w-0 flex-1 rounded border border-slate-300 bg-slate-50 px-2 text-xs font-medium text-slate-700"
              />
            </div>
            {errors.customerCode && (
              <span className="text-[10px] font-semibold text-rose-600">{errors.customerCode}</span>
            )}
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Sales Staff</label>
            <select
              value={formData.salesStaff || ""}
              onChange={(e) => onFieldChange("salesStaff", e.target.value)}
              disabled={readOnly}
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            >
              <option value="">-- Unassigned --</option>
              {staffOptions.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Delivery Mode</label>
            <select
              value={formData.deliveryTerms || "Counter Pickup"}
              onChange={(e) => onFieldChange("deliveryTerms", e.target.value)}
              disabled={readOnly}
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            >
              <option>Counter Pickup</option>
              <option>Door Delivery</option>
              <option>Courier / Transport</option>
              <option>Custom Fitting</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Payment Terms</label>
            <select
              value={formData.paymentTerms || "Net 30"}
              onChange={(e) => onFieldChange("paymentTerms", e.target.value)}
              disabled={readOnly}
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            >
              <option>Advance / On Delivery</option>
              <option>Cash</option>
              <option>Net 15</option>
              <option>Net 30</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Order Remarks</label>
            <input
              type="text"
              value={formData.remarks || ""}
              onChange={(e) => onFieldChange("remarks", e.target.value)}
              placeholder="Fitting / packing / dispatch note..."
              readOnly={readOnly}
              disabled={readOnly}
              className="h-8 rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
            />
          </div>
        </div>
      </div>

      <CustomerLookupModal
        isOpen={showCustomerModal}
        onClose={() => setShowCustomerModal(false)}
        onSelect={handleCustomerSelect}
      />
    </>
  );
};

// ═══════════════════════════════════════════════════════════════════════════════
// FLAT HIGH-DENSITY SALES ORDER DETAIL TABLE COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

const PremiumSalesOrderDetail: React.FC<{
  items: SalesOrderItem[];
  onItemsChange: (items: SalesOrderItem[]) => void;
  onResolveItem: (identifier: string) => Promise<SalesOrderItem | null>;
  allowRateOverride: boolean;
  allowDiscountOverride: boolean;
  readOnly: boolean;
}> = ({ items, onItemsChange, onResolveItem, allowRateOverride, allowDiscountOverride, readOnly }) => {
  const [selectedItemIndex, setSelectedItemIndex] = useState<number | null>(null);
  const [showStockModal, setShowStockModal] = useState(false);

  const handleAddItem = () => {
    const newItem: SalesOrderItem = {
      id: `item-${Date.now()}`,
      stockNo: "",
      barcode: "",
      description: "",
      rate: 0,
      quantity: 1,
      value: 0,
      discPercent: 0,
      discAmount: 0,
      taxPercent: 18,
      taxAmount: 0,
      total: 0,
      itemRemarks: "",
    };
    onItemsChange([...items, newItem]);
    setSelectedItemIndex(items.length);
  };

  const handleItemChange = (index: number, field: string, value: any) => {
    if (readOnly || (field === "rate" && !allowRateOverride) || (field === "discPercent" && !allowDiscountOverride)) return;
    const updated = [...items];
    const item = updated[index] as Record<string, any>;
    item[field] = value;
    if (field === "discPercent") item.discountSource = "MANUAL";

    if (field === "itemRemarks") {
      onItemsChange(updated);
      return;
    }

    const sharedLine = calculateLineTotal({
      id: item.id || `line-${index}`,
      productId: item.id,
      stockNo: item.stockNo,
      barcode: item.barcode || item.stockNo,
      itemDescription: item.description || item.stockNo || "Item",
      qty: Number(item.quantity || 0),
      rate: Number(item.rate || 0),
      value: Number(item.value || 0),
      discPercent: Number(item.discPercent || 0),
      discAmt: Number(item.discAmount || 0),
      taxPercent: Number(item.taxPercent || 0),
      taxAmount: Number(item.taxAmount || 0),
      total: Number(item.total || 0),
    });

    item.value = sharedLine.value;
    item.discAmount = sharedLine.discAmt;
    item.taxAmount = sharedLine.taxAmount;
    item.total = sharedLine.total;

    onItemsChange(updated);
  };

  const handleDeleteItem = (index: number) => {
    onItemsChange(items.filter((_, i) => i !== index));
  };

  const applyMasterItem = (index: number, masterItem: SalesOrderItem) => {
    const currentItem = items[index];
    if (!currentItem) return;

    const quantity = Number(currentItem.quantity || 1);
    const discountPercent = currentItem.discountSource === "MANUAL"
      ? Number(currentItem.discPercent || 0)
      : Number(masterItem.discPercent ?? currentItem.discPercent ?? 0);
    const sharedLine = calculateLineTotal({
      id: currentItem.id,
      productId: masterItem.productId,
      stockNo: masterItem.stockNo,
      barcode: masterItem.barcode,
      itemDescription: masterItem.description,
      qty: quantity,
      rate: masterItem.rate,
      value: quantity * masterItem.rate,
      discPercent: discountPercent,
      discAmt: Number(currentItem.discAmount || 0),
      taxPercent: Number(masterItem.taxPercent ?? currentItem.taxPercent ?? 18),
      taxAmount: 0,
      total: 0,
    });
    const updated = [...items];
    updated[index] = {
      ...currentItem,
      productId: masterItem.productId,
      itemId: masterItem.itemId,
      variantId: masterItem.variantId,
      stockNo: masterItem.stockNo,
      barcode: masterItem.barcode,
      description: masterItem.description,
      rate: masterItem.rate,
      hsn: masterItem.hsn,
      uom: masterItem.uom,
      gstRate: masterItem.gstRate,
      taxPercent: masterItem.taxPercent,
      discPercent: discountPercent,
      discountSource: currentItem.discountSource === "MANUAL" ? "MANUAL" : masterItem.discountSource,
      availableStock: masterItem.availableStock,
      pricingWarning: masterItem.pricingWarning,
      pricingSource: masterItem.pricingSource,
      value: sharedLine.value,
      discAmount: sharedLine.discAmt,
      taxAmount: sharedLine.taxAmount,
      total: sharedLine.total,
    };
    onItemsChange(updated);
  };

  const openStockLookup = (index: number) => {
    setSelectedItemIndex(index);
    setShowStockModal(true);
  };

  const handleStockSelect = async (stock: StockItem) => {
    if (selectedItemIndex === null) return;
    const resolved = await onResolveItem(stock.code || stock.barcode || "");
    if (resolved) applyMasterItem(selectedItemIndex, resolved);
  };

  const handleStockNoBlur = async (index: number, identifier: string) => {
    const code = identifier.trim();
    if (!code) return;
    const resolved = await onResolveItem(code);
    if (!resolved || items[index]?.stockNo.trim() !== code) return;
    applyMasterItem(index, resolved);
  };

  return (
    <>
      <div className="flex flex-col flex-1 min-h-0">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3 py-1.5">
          <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
            <span>Order Line Items</span>
            <span className="rounded bg-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
              {items.length}
            </span>
          </div>
          {!readOnly && (
            <button
              type="button"
              onClick={handleAddItem}
              className="inline-flex h-6 items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
            >
              <Plus className="h-3 w-3" />
              Add Blank Row
            </button>
          )}
        </div>

        <div className="overflow-x-auto flex-1">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-100 text-[10px] font-bold uppercase tracking-wider text-slate-600">
              <tr>
                <th className="px-2 py-2 w-8">#</th>
                <th className="px-2 py-2 min-w-[155px]">Stock No / Barcode</th>
                <th className="px-2 py-2 min-w-[200px]">Item Description</th>
                <th className="px-2 py-2 text-right w-14">Avail</th>
                <th className="px-2 py-2 text-right w-24">Rate (₹)</th>
                <th className="px-2 py-2 text-right w-16">Qty</th>
                <th className="px-2 py-2 text-right w-16">Disc %</th>
                <th className="px-2 py-2 text-right w-16">GST %</th>
                <th className="px-2 py-2 text-right w-24">Line Total</th>
                <th className="px-2 py-2 min-w-[150px]">Note / Measurement</th>
                <th className="px-2 py-2 text-center w-10">Del</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 bg-white">
              {items.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-4 py-10 text-center text-xs text-slate-500">
                    Scan a barcode above (`F11`), press `F2` in Stock No to search Item Master, or click{" "}
                    <strong className="text-indigo-700">Size Matrix (F4)</strong> to add size runs.
                  </td>
                </tr>
              ) : (
                items.map((item, index) => (
                  <tr
                    key={item.id}
                    onClick={() => setSelectedItemIndex(index)}
                    className={`hover:bg-slate-50 ${
                      selectedItemIndex === index ? "bg-blue-50/70" : ""
                    }`}
                  >
                    <td className="px-2 py-1.5 font-mono text-[11px] text-slate-400">{index + 1}</td>
                    <td className="px-2 py-1.5">
                      <div className="flex items-center gap-1">
                        <input
                          type="text"
                          value={item.stockNo}
                          onChange={(e) => {
                            const updated = [...items];
                            updated[index] = {
                              ...updated[index],
                              stockNo: e.target.value,
                              barcode: "",
                              description: "",
                              productId: undefined,
                              itemId: undefined,
                              variantId: undefined,
                              hsn: undefined,
                              uom: undefined,
                              gstRate: 18,
                              taxPercent: 18,
                              rate: 0,
                              value: 0,
                              taxAmount: 0,
                              total: 0,
                            };
                            onItemsChange(updated);
                          }}
                          onBlur={(e) => {
                            if (!showStockModal) void handleStockNoBlur(index, e.currentTarget.value);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              e.currentTarget.blur();
                            }
                          }}
                          placeholder="Scan / F2"
                          data-field-key="stock_no"
                          data-f2-entity="variant"
                          data-row-index={String(index)}
                          aria-label={`Stock No — row ${index + 1}, F2 to browse variants`}
                          readOnly={readOnly}
                          className="h-7 min-w-0 flex-1 rounded border border-slate-300 bg-white px-1.5 font-mono text-xs focus:border-blue-600 focus:outline-none"
                        />
                        {!readOnly && (
                          <button
                            type="button"
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => openStockLookup(index)}
                            aria-label={`Browse Item Master for row ${index + 1}`}
                            title="Browse Item Master (F2)"
                            className="flex h-7 w-7 shrink-0 items-center justify-center rounded border border-slate-300 bg-white text-slate-600 hover:bg-slate-100"
                          >
                            <Search className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="font-medium text-slate-900">{item.description || "—"}</div>
                      <div className="text-[10px] text-slate-500 flex flex-wrap gap-x-2">
                        {item.barcode && item.barcode !== item.stockNo && <span className="font-mono">{item.barcode}</span>}
                        {item.hsn && <span>HSN: {item.hsn}</span>}
                        {item.pricingWarning && <span className="text-amber-700 font-medium">{item.pricingWarning}</span>}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono">
                      {item.availableStock !== undefined ? (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            item.availableStock <= 0
                              ? "bg-rose-50 text-rose-700 border border-rose-200"
                              : Number(item.quantity || 0) > item.availableStock
                                ? "bg-amber-50 text-amber-800 border border-amber-200"
                                : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                          }`}
                        >
                          {formatQuantity(item.availableStock)}
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        value={item.rate}
                        onChange={(e) => handleItemChange(index, "rate", parseFloat(e.target.value) || 0)}
                        disabled={readOnly || !allowRateOverride}
                        aria-label={allowRateOverride ? "Rate" : "Rate (system controlled)"}
                        className="h-7 w-full rounded border border-slate-300 bg-white px-1.5 text-right font-mono text-xs disabled:bg-slate-100"
                        step="0.01"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        value={item.quantity}
                        onChange={(e) => handleItemChange(index, "quantity", parseFloat(e.target.value) || 0)}
                        readOnly={readOnly}
                        className="h-7 w-full rounded border border-slate-300 bg-white px-1.5 text-right font-mono text-xs"
                        min="0"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        value={item.discPercent || 0}
                        onChange={(e) => handleItemChange(index, "discPercent", parseFloat(e.target.value) || 0)}
                        disabled={readOnly || !allowDiscountOverride}
                        aria-label={allowDiscountOverride ? "Discount percent" : "Discount percent (system controlled)"}
                        data-field-key="disc_percent"
                        className="h-7 w-full rounded border border-slate-300 bg-white px-1.5 text-right font-mono text-xs disabled:bg-slate-100"
                        step="0.01"
                        max="100"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        value={item.taxPercent || 0}
                        onChange={(e) => handleItemChange(index, "taxPercent", parseFloat(e.target.value) || 0)}
                        readOnly={readOnly}
                        data-field-key="tax_percent"
                        className="h-7 w-full rounded border border-slate-300 bg-white px-1.5 text-right font-mono text-xs"
                        step="0.01"
                        max="100"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right font-mono font-bold text-slate-900">
                      {formatCurrency(item.total || 0)}
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={item.itemRemarks || ""}
                        onChange={(e) => handleItemChange(index, "itemRemarks", e.target.value)}
                        readOnly={readOnly}
                        placeholder="Fitting / note..."
                        className="h-7 w-full rounded border border-slate-300 bg-white px-1.5 text-xs focus:border-blue-600 focus:outline-none disabled:bg-slate-100"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-center">
                      {!readOnly && (
                        <button
                          onClick={() => handleDeleteItem(index)}
                          type="button"
                          title="Remove row"
                          className="rounded p-1 text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <StockLookupModal
        isOpen={showStockModal}
        onClose={() => setShowStockModal(false)}
        onSelect={handleStockSelect}
      />
    </>
  );
};

// ═══════════════════════════════════════════════════════════════════════════════
// MAIN PREMIUM SALES ORDER FORM COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

export const SalesOrderFormPremium: React.FC<SalesOrderFormProps> = ({
  initialData = {},
  onSubmit,
  onCancel,
  compact = false,
  readOnly = false,
  workspaceFill = false,
  existingAdvanceTotal = 0,
  onOpenAdvanceModal,
  onPrintOrder,
}) => {
  const quickScanRef = useRef<HTMLInputElement>(null);
  const [formData, setFormData] = useState<Partial<SalesOrderFormData>>({
    docPrefix: "SO",
    docDate: new Date().toISOString().split("T")[0],
    docTime: new Date().toTimeString().slice(0, 5),
    referenceNo: "",
    deliveryTerms: "Door Delivery",
    paymentTerms: "Net 30",
    orderStatus: "Confirmed",
    remarks: "",
    autoReserveStock: true,
    initialAdvanceAmount: 0,
    initialAdvanceMode: "CASH",
    initialAdvanceRef: "",
    items: [],
    ...initialData,
  });

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showImportModal, setShowImportModal] = useState(false);
  const [showRecallModal, setShowRecallModal] = useState(false);
  const [showMatrixDrawer, setShowMatrixDrawer] = useState(false);
  const [itemMasterNotice, setItemMasterNotice] = useState<{ title: string; message: string } | null>(null);
  const [allowRateOverride, setAllowRateOverride] = useState(false);
  const [allowDiscountOverride, setAllowDiscountOverride] = useState(false);
  const [isAttachmentsExpanded, setIsAttachmentsExpanded] = useState(false);
  const isAuditReadOnly = readOnly;
  const [quickEntry, setQuickEntry] = useState<{
    stockNo: string;
    barcode: string;
    productId: string;
    itemId: string;
    variantId: string;
    description: string;
    rate: string;
    qty: string;
    discCode: string;
    discQty: string;
    discPercent: string;
    discountSource: string;
    discAmount: string;
    taxPercent: string;
    taxAmount: string;
    gstRate: string;
    salesStaff: string;
    itemRemarks: string;
    availableStock: number | undefined;
  }>({
    stockNo: "",
    barcode: "",
    productId: "",
    itemId: "",
    variantId: "",
    description: "",
    rate: "",
    qty: "1",
    discCode: "",
    discQty: "",
    discPercent: "",
    discountSource: "",
    discAmount: "",
    taxPercent: "18",
    taxAmount: "",
    gstRate: "18",
    salesStaff: "",
    itemRemarks: "",
    availableStock: undefined,
  });

  const handleFieldChange = useCallback((field: string, value: any) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: "" }));
    }
  }, [errors]);

  const handleItemsChange = useCallback((items: SalesOrderItem[]) => {
    setFormData((prev) => {
      const summary = getSalesOrderSummary(items, { ...prev, items });
      return {
        ...prev,
        items,
        ...summary,
      };
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    void apiFetchV1<{
      allow_discount_override: boolean;
      allow_rate_override: boolean;
    }>("/pricing/sales-order-controls")
      .then((controls) => {
        if (cancelled) return;
        setAllowDiscountOverride(controls.allow_discount_override);
        setAllowRateOverride(controls.allow_rate_override);
      })
      .catch((controlsError) => {
        console.error("Failed to load Sales Order pricing controls:", controlsError);
        if (!cancelled) {
          setItemMasterNotice({
            title: "Pricing controls could not be loaded",
            message: "Rate and discount edits remain locked until System Parameter settings can be verified.",
          });
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const resolveSalesOrderPricing = useCallback(async (item: {
    itemId: string;
    productId?: string;
    variantId?: string;
    quantity: number;
  }) => {
    const pricing = await apiFetchV1<SalesOrderPricingResolution>("/pricing/sales-order-resolve", {
      method: "POST",
      body: JSON.stringify({
        item_id: item.itemId,
        product_id: item.productId,
        variant_id: item.variantId,
        customer_id: formData.customerId || undefined,
        quantity: item.quantity,
      }),
    });
    setAllowDiscountOverride(pricing.allow_discount_override);
    setAllowRateOverride(pricing.allow_rate_override);
    return pricing;
  }, [formData.customerId]);

  const resolveItemMasterCode = useCallback(async (identifier: string): Promise<SalesOrderItem | null> => {
    const code = identifier.trim();
    if (!code) return null;

    setItemMasterNotice(null);
    try {
      const response = await apiFetchV1<{
        results?: Array<SalesOrderItemMasterResolution & {
          success?: boolean;
          error_detail?: { explanation?: string };
          message?: string;
        }>;
      }>("/products/batch-resolve", {
        method: "POST",
        body: JSON.stringify({
          items: [{ line_no: 1, identifier: code, identifier_type: null }],
          allow_inactive: false,
        }),
      });
      const result = response.results?.[0];
      const productId = String(result?.product_id || "").trim();

      if (!result?.success || !productId) {
        setItemMasterNotice({
          title: "Item not found in Item Master",
          message: `"${code}" is not a valid stock code or barcode in Item Master. Select an existing item or correct the code.`,
        });
        return null;
      }

      const itemId = String(result.item_id || productId);
      const variantId = result.variant_id ? String(result.variant_id) : undefined;
      const pricing = await resolveSalesOrderPricing({
        itemId,
        productId,
        variantId,
        quantity: 1,
      });

      return {
        id: `item-${Date.now()}`,
        productId,
        itemId: result.item_id ? String(result.item_id) : undefined,
        variantId: result.variant_id ? String(result.variant_id) : undefined,
        stockNo: result.sku || code,
        barcode: result.barcode || code,
        description: result.name || "",
        rate: Number(pricing.effective_unit_price || 0),
        quantity: 1,
        value: 0,
        hsn: result.hsn_code,
        uom: result.uom,
        discPercent: Number(pricing.default_discount_percent || 0),
        discAmount: 0,
        taxPercent: Number(result.tax_rate ?? 18),
        taxAmount: 0,
        total: 0,
        gstRate: Number(result.tax_rate ?? 18),
        availableStock: pricing.available_stock ?? undefined,
        pricingWarning: pricing.warning || undefined,
        pricingSource: pricing.pricing_source,
        discountSource: pricing.discount_source,
      };
    } catch (lookupError) {
      console.error("Item Master verification failed:", lookupError);
      setItemMasterNotice({
        title: "Item Master lookup failed",
        message: `Could not verify "${code}" against Item Master. Check the connection and try again.`,
      });
      return null;
    }
  }, [resolveSalesOrderPricing]);

  const previousCustomerIdRef = useRef(formData.customerId || "");
  useEffect(() => {
    const customerId = formData.customerId || "";
    const previousCustomerId = previousCustomerIdRef.current;
    previousCustomerIdRef.current = customerId;
    if (!customerId || customerId === previousCustomerId || isAuditReadOnly || !(formData.items?.length)) return;

    let cancelled = false;
    void Promise.all((formData.items || []).map(async (item) => {
      const resolved = await resolveItemMasterCode(item.barcode || item.stockNo);
      if (!resolved) return item;
      const quantity = Number(item.quantity || 0);
      const discountPercent = item.discountSource === "MANUAL"
        ? Number(item.discPercent || 0)
        : Number(resolved.discPercent || 0);
      const line = calculateLineTotal({
        id: item.id,
        productId: resolved.productId,
        stockNo: resolved.stockNo,
        barcode: resolved.barcode,
        itemDescription: resolved.description,
        qty: quantity,
        rate: resolved.rate,
        value: quantity * resolved.rate,
        discPercent: discountPercent,
        discAmt: 0,
        taxPercent: Number(resolved.taxPercent ?? item.taxPercent ?? 18),
        taxAmount: 0,
        total: 0,
      });
      return {
        ...item,
        productId: resolved.productId,
        itemId: resolved.itemId,
        variantId: resolved.variantId,
        stockNo: resolved.stockNo,
        barcode: resolved.barcode,
        description: resolved.description,
        rate: resolved.rate,
        discPercent: discountPercent,
        discountSource: item.discountSource === "MANUAL" ? "MANUAL" : resolved.discountSource,
        taxPercent: resolved.taxPercent,
        gstRate: resolved.gstRate,
        availableStock: resolved.availableStock,
        pricingSource: resolved.pricingSource,
        pricingWarning: resolved.pricingWarning,
        value: line.value,
        discAmount: line.discAmt,
        taxAmount: line.taxAmount,
        total: line.total,
      };
    })).then((items) => {
      if (cancelled) return;
      setFormData((prev) => {
        const summary = getSalesOrderSummary(items, { ...prev, items });
        return { ...prev, items, ...summary };
      });
    }).catch((repriceError) => {
      console.error("Failed to refresh Sales Order prices for the selected customer:", repriceError);
      setItemMasterNotice({
        title: "Customer pricing refresh failed",
        message: "Some order lines could not be repriced for the selected customer. Re-scan those items before saving.",
      });
    });

    return () => {
      cancelled = true;
    };
  }, [formData.customerId, formData.items, isAuditReadOnly, resolveItemMasterCode]);

  // ─── F2 Universal Lookup Architecture v2 — Screen Registration (Phase B Batch 2) ──
  // Two variant lookup inputs in this screen:
  //   sofp-lineitem-stockno   → active line-item in PremiumSalesOrderDetail
  //   sofp-quickentry-stockno → quick-entry bar (setQuickEntry lives here in the parent)
  // useF2Screen is placed in the parent so both setQuickEntry and handleItemsChange are in scope.
  // document.activeElement?.id is read at the time the adapter fires to route to the correct field.
  useF2Screen({
    screenId: "SalesOrderFormPremium",
    defaultEntity: "general",
    adapter: (result: LookupResult) => {
      if (result.entity === "customer") {
        const rec = result.record as any;
        setFormData((prev) => ({
          ...prev,
          customerId: result.id || rec?.id || prev.customerId,
          customerCode: rec?.code || result.returnValue || prev.customerCode,
          customerName: result.displayValue || rec?.name || prev.customerName,
        }));
        return;
      }
      if (result.entity !== "variant" && result.entity !== "item" && result.entity !== "item_barcode") {
        if (process.env.NODE_ENV !== "production") {
          console.warn("[SalesOrderFormPremium][F2] FieldAdapter: unhandled entity:", result.entity);
        }
        return;
      }
      const stockVal = (result.record?.stock_no as string) || result.returnValue || "";
      // ── Route: quick-entry vs line-item ─────────────────────────────────────────────────
      // The originating element is document.activeElement at the time the adapter fires.
      // F2Dispatcher restores focus to the origin element before calling the adapter.
      //
      // Quick-entry: id="sofp-quickentry-stockno" (unique in DOM — only one quick-entry bar).
      // Line-item:   data-row-index="{index}" (unique per row, no shared static id).
      //   We read dataset.rowIndex from the focused element to get the exact originating row.
      //   This is safe: focus cannot be on two elements simultaneously.
      const origin = document.activeElement as HTMLElement | null;
      const originId = origin?.id ?? "";

      if (originId === "sofp-quickentry-stockno") {
        void resolveItemMasterCode(stockVal).then((product) => {
          if (!product) return;
          setQuickEntry((prev) => ({
            ...prev,
            stockNo: product.stockNo,
            barcode: product.barcode || "",
            description: product.description,
            rate: String(product.rate),
            discPercent: String(product.discPercent || 0),
            taxPercent: String(product.taxPercent ?? 18),
            gstRate: String(product.gstRate ?? 18),
            productId: product.productId || "",
            itemId: product.itemId || "",
            variantId: product.variantId || "",
            availableStock: product.availableStock,
          }));
        });
      } else {
        // ── Line-item grid path ──────────────────────────────────────────────
        // Read the exact row index from the originating element's data-row-index attribute.
        // This is written as data-row-index={String(index)} on the input at render time
        // and uniquely identifies which row was focused when F2 was pressed.
        const rowIndexStr = origin?.dataset?.rowIndex;
        const rowIdx = rowIndexStr !== undefined ? parseInt(rowIndexStr, 10) : -1;

        if (rowIdx < 0 || isNaN(rowIdx)) {
          // Cannot determine originating row — no-op rather than updating the wrong row.
          if (process.env.NODE_ENV !== "production") {
            console.warn(
              "[SalesOrderFormPremium][F2] FieldAdapter: could not determine originating row.",
              "origin:", origin, "dataset:", origin?.dataset
            );
          }
          return;
        }

        void resolveItemMasterCode(stockVal).then((product) => {
          if (!product) return;
          setFormData((prev) => {
            const updated = [...(prev.items ?? [])];
            if (rowIdx >= updated.length) return prev;
            const currentItem = updated[rowIdx];
            const discPercent = currentItem.discountSource === "MANUAL"
              ? Number(currentItem.discPercent || 0)
              : Number(product.discPercent || 0);
            const line = calculateLineTotal({
              id: currentItem.id,
              productId: product.productId,
              stockNo: product.stockNo,
              barcode: product.barcode,
              itemDescription: product.description,
              qty: Number(currentItem.quantity || 0),
              rate: product.rate,
              value: Number(currentItem.quantity || 0) * product.rate,
              discPercent,
              discAmt: currentItem.discountSource === "MANUAL" ? Number(currentItem.discAmount || 0) : 0,
              taxPercent: Number(product.taxPercent ?? currentItem.taxPercent ?? 18),
              taxAmount: 0,
              total: 0,
            });
            updated[rowIdx] = {
              ...currentItem,
              productId: product.productId,
              itemId: product.itemId,
              variantId: product.variantId,
              stockNo: product.stockNo,
              barcode: product.barcode,
              description: product.description,
              rate: product.rate,
              hsn: product.hsn,
              uom: product.uom,
              gstRate: product.gstRate,
              taxPercent: product.taxPercent,
              discPercent,
              discountSource: currentItem.discountSource === "MANUAL" ? "MANUAL" : product.discountSource,
              availableStock: product.availableStock,
              pricingWarning: product.pricingWarning,
              pricingSource: product.pricingSource,
              value: line.value,
              discAmount: line.discAmt,
              taxAmount: line.taxAmount,
              total: line.total,
            };
            const summary = getSalesOrderSummary(updated, { ...prev, items: updated });
            return { ...prev, items: updated, ...summary };
          });
        });
      }
    }
  });

  const handleGlobalImportCommit = useCallback(
    async (rows: ParsedGridRow[], mode: GridImportMode) => {
      const unresolvedRows = rows.filter((row) => !row.resolvedProduct?.productId);
      if (unresolvedRows.length > 0) {
        const codes = unresolvedRows.slice(0, 5).map((row) => row.identifier || `row ${row.rowNumber}`);
        setItemMasterNotice({
          title: "Import blocked: item not in Item Master",
          message: `Resolve these stock codes or barcodes in Item Master before importing: ${codes.join(", ")}.`,
        });
        return;
      }

      let newItems: SalesOrderItem[];
      try {
        newItems = [];
        for (let start = 0; start < rows.length; start += 8) {
          const batch = await Promise.all(rows.slice(start, start + 8).map(async (r, batchIndex) => {
            const prod = r.resolvedProduct;
            if (!prod?.productId) {
              throw new Error(`Row ${r.rowNumber} has no verified product.`);
            }

            const qty = r.quantity || 1;
            const pricing = await resolveSalesOrderPricing({
              itemId: prod.itemId || prod.productId,
              productId: prod.productId,
              variantId: prod.variantId,
              quantity: qty,
            });
            const hasImportedRate = r.rate !== undefined || r.sellingPrice !== undefined;
            const rate = pricing.allow_rate_override && hasImportedRate
              ? Number(r.rate ?? r.sellingPrice)
              : pricing.effective_unit_price;
            const hasImportedDiscount = r.discount !== undefined || r.discountAmount !== undefined;
            const useImportedDiscount = pricing.allow_discount_override && hasImportedDiscount;
            const discPercent = useImportedDiscount
              ? Number(r.discount ?? 0)
              : pricing.default_discount_percent;
            const discAmount = useImportedDiscount ? Number(r.discountAmount ?? 0) : 0;
            const taxPercent = Number(r.taxRate ?? prod.taxRate ?? 18);
            const index = start + batchIndex;
            const sharedLine = calculateLineTotal({
              id: `line-import-${Date.now()}-${index}`,
              productId: prod.productId,
              stockNo: prod.sku || r.identifier,
              barcode: prod.barcode || r.identifier,
              itemDescription: prod.name || r.identifier || "Item",
              qty,
              rate,
              value: qty * rate,
              discPercent,
              discAmt: discAmount,
              taxPercent,
              taxAmount: 0,
              total: 0,
            });

            return {
              id: `item-${Date.now()}-${index}`,
              productId: prod.productId,
              itemId: prod.itemId,
              variantId: prod.variantId,
              stockNo: prod.sku || r.identifier,
              barcode: prod.barcode || r.identifier,
              description: prod.name || r.identifier || "Imported Item",
              rate,
              quantity: qty,
              value: sharedLine.value,
              discPercent,
              discountSource: useImportedDiscount ? "MANUAL" : pricing.discount_source,
              discAmount: sharedLine.discAmt,
              taxPercent,
              taxAmount: sharedLine.taxAmount,
              total: sharedLine.total,
              gstRate: taxPercent,
              availableStock: pricing.available_stock ?? undefined,
              pricingWarning: pricing.warning || undefined,
              pricingSource: pricing.pricing_source,
            } satisfies SalesOrderItem;
          }));
          newItems.push(...batch);
        }
      } catch (importError) {
        console.error("Sales Order import pricing resolution failed:", importError);
        setItemMasterNotice({
          title: "Import pricing could not be resolved",
          message: "No imported lines were added. Check the connection and retry so customer pricing, discounts, and stock can be verified.",
        });
        return;
      }

      if (mode === "REPLACE") {
        handleItemsChange(newItems);
      } else if (mode === "MERGE") {
        const merged = [...(formData.items || [])];
        newItems.forEach((newItem) => {
          const existing = merged.find(
            (m) =>
              (m.barcode && m.barcode === newItem.barcode) ||
              (m.stockNo && m.stockNo === newItem.stockNo)
          );
          if (existing) {
            existing.quantity += newItem.quantity;
            const recomputed = calculateLineTotal({
              id: existing.id,
              productId: existing.id,
              stockNo: existing.stockNo,
              barcode: existing.barcode,
              itemDescription: existing.description,
              qty: existing.quantity,
              rate: existing.rate,
              value: existing.quantity * existing.rate,
              discPercent: existing.discPercent,
              discAmt: Number(existing.discAmount || 0),
              taxPercent: existing.taxPercent,
              taxAmount: 0,
              total: 0,
            });
            existing.value = recomputed.value;
            existing.discAmount = recomputed.discAmt;
            existing.taxAmount = recomputed.taxAmount;
            existing.total = recomputed.total;
          } else {
            merged.push(newItem);
          }
        });
        handleItemsChange(merged);
      } else {
        // APPEND
        handleItemsChange([...(formData.items || []), ...newItems]);
      }
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    },
    [formData.items, handleItemsChange, resolveSalesOrderPricing]
  );

  const handleRecall = useCallback((recalledData: Partial<SalesOrderFormData>) => {
    setFormData((prev) => ({
      ...prev,
      ...recalledData,
      // Reset date/time for new entry
      docDate: new Date().toISOString().split("T")[0],
      docTime: new Date().toTimeString().slice(0, 5),
    }));
    setSuccess(true);
    setTimeout(() => setSuccess(false), 3000);
  }, []);

  const handleQuickEntryLookup = useCallback(async (term: string) => {
    const cleanTerm = term.trim();
    if (!cleanTerm) {
      setQuickEntry((prev) => ({ ...prev, barcode: "", description: "", rate: "", productId: "", itemId: "", variantId: "", availableStock: undefined }));
      return;
    }

    const product = await resolveItemMasterCode(cleanTerm);
    if (!product) {
      setQuickEntry((prev) => ({
        ...prev,
        description: "",
        rate: "",
        productId: "",
        itemId: "",
        variantId: "",
        availableStock: undefined,
      }));
      return;
    }

    setQuickEntry((prev) => ({
      ...prev,
      stockNo: product.stockNo,
      barcode: product.barcode || "",
      description: product.description,
      rate: String(product.rate),
      discPercent: String(product.discPercent || 0),
      discountSource: product.discountSource || "",
      gstRate: String(product.gstRate ?? 18),
      taxPercent: String(product.taxPercent ?? 18),
      productId: product.productId || "",
      itemId: product.itemId || "",
      variantId: product.variantId || "",
      availableStock: product.availableStock,
    }));
  }, [resolveItemMasterCode]);

  const handleQuickAddItem = useCallback(async () => {
    if (isAuditReadOnly) return;

    let entry = quickEntry;
    const stockNo = entry.stockNo.trim();

    if (!stockNo && !entry.description.trim()) {
      return;
    }
    if (!entry.productId) {
      const resolved = await resolveItemMasterCode(stockNo);
      if (!resolved) return;
      entry = {
        ...entry,
        stockNo: resolved.stockNo,
        barcode: resolved.barcode || "",
        productId: resolved.productId || "",
        itemId: resolved.itemId || "",
        variantId: resolved.variantId || "",
        description: resolved.description,
        rate: String(resolved.rate),
        discPercent: String(resolved.discPercent || 0),
        discountSource: resolved.discountSource || "",
        taxPercent: String(resolved.taxPercent ?? 18),
        gstRate: String(resolved.gstRate ?? 18),
        availableStock: resolved.availableStock,
      };
      setQuickEntry(entry);
    }

    if (!entry.productId) {
      setItemMasterNotice({
        title: "Item not verified in Item Master",
        message: `"${stockNo || quickEntry.description}" has not been verified. Scan a valid barcode or choose an item from Item Master before adding it.`,
      });
      return;
    }

    const qty = Number(entry.qty || 1);
    const rate = Number(entry.rate || 0);
    const discPercent = Number(entry.discPercent || 0);
    const discAmount = Number(entry.discAmount || 0);
    const taxPercent = Number(entry.taxPercent || 18);
    const calcValue = rate * (Number.isFinite(qty) && qty > 0 ? qty : 1);
    const calcDiscAmount = discAmount || (calcValue * discPercent) / 100;
    const calcTaxAmount = ((calcValue - calcDiscAmount) * taxPercent) / 100;
    const calcTotal = calcValue - calcDiscAmount + calcTaxAmount;

    const newItem: SalesOrderItem = {
      id: `item-${Date.now()}`,
      productId: entry.productId || undefined,
      itemId: entry.itemId || undefined,
      variantId: entry.variantId || undefined,
      stockNo: entry.stockNo.trim(),
      barcode: entry.barcode || entry.stockNo.trim(),
      description: entry.description.trim(),
      rate,
      quantity: Number.isFinite(qty) && qty > 0 ? qty : 1,
      value: calcValue,
      discCode: entry.discCode || undefined,
      discQty: entry.discQty ? Number(entry.discQty) : undefined,
      discPercent,
      discountSource: entry.discountSource || undefined,
      discAmount: calcDiscAmount,
      taxPercent,
      taxAmount: calcTaxAmount,
      total: calcTotal,
      salesStaff: entry.salesStaff || undefined,
      gstRate: Number(entry.gstRate || 18),
      itemRemarks: entry.itemRemarks.trim() || undefined,
      availableStock: entry.availableStock,
    };

    handleItemsChange([...(formData.items || []), newItem]);
    setQuickEntry({
      stockNo: "",
      barcode: "",
      productId: "",
      itemId: "",
      variantId: "",
      description: "",
      rate: "",
      qty: "1",
      discCode: "",
      discQty: "",
      discPercent: "",
      discountSource: "",
      discAmount: "",
      taxPercent: "18",
      taxAmount: "",
      gstRate: "18",
      salesStaff: "",
      itemRemarks: "",
      availableStock: undefined,
    });
    requestAnimationFrame(() => quickScanRef.current?.focus());
  }, [isAuditReadOnly, quickEntry, formData.items, handleItemsChange, resolveItemMasterCode]);

  const validateForm = () => {
    const txn: SalesTransaction = {
      docType: "sales_order",
      docPrefix: formData.docPrefix || "SO",
      docNumber: formData.docNumber || "",
      docDate: formData.docDate || new Date().toISOString().split("T")[0],
      docTime: formData.docTime || new Date().toTimeString().slice(0, 5),
      customerId: formData.customerId,
      customerCode: formData.customerCode,
      customerName: formData.customerName,
      referenceNo: formData.referenceNo,
      deliveryTerms: formData.deliveryTerms,
      paymentTerms: formData.paymentTerms,
      orderStatus: formData.orderStatus,
      remarks: formData.remarks,
      items: (formData.items || []).map(toSharedSalesLineItem),
      subtotal: 0,
      discountTotal: 0,
      taxTotal: 0,
      netAmount: 0,
    };

    const validationErrors = validateSalesTransaction(txn);
    const newErrors: Record<string, string> = {};

    if (validationErrors.some((message) => message.toLowerCase().includes("customer"))) {
      newErrors.customerCode = "Customer is required";
    }
    if (!String(formData.customerId || "").trim()) {
      newErrors.customerCode = "Select a customer from the customer lookup.";
    }

    const itemValidationError = validateSalesOrderItems(formData.items || []);
    if (itemValidationError) {
      newErrors.items = itemValidationError;
      if (
        itemValidationError.includes("not verified in Item Master")
        || itemValidationError.includes("not found in Item Master")
      ) {
        setItemMasterNotice({
          title: "Item not verified in Item Master",
          message: itemValidationError,
        });
      }
    }

    if (validationErrors.some((message) => message.toLowerCase().includes("item") && message.toLowerCase().includes("required"))) {
      newErrors.items = "At least one item is required";
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (afterSaveAction: "save" | "save_and_bill" = "save") => {
    if (isAuditReadOnly || isSubmitting) return;
    if (!validateForm()) return;

    setIsSubmitting(true);
    setError(null);
    setSuccess(false);

    try {
      if (onSubmit) {
        await onSubmit({
          ...(formData as SalesOrderFormData),
          afterSaveAction,
        });
      }
      setSuccess(true);
    } catch (err: any) {
      setError(err?.message || "Failed to save sales order");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitRef = useRef(handleSubmit);
  handleSubmitRef.current = handleSubmit;

  useEffect(() => {
    if (isAuditReadOnly) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F11") {
        event.preventDefault();
        quickScanRef.current?.focus();
        quickScanRef.current?.select();
      } else if (event.key === "F4") {
        event.preventDefault();
        setShowMatrixDrawer((v) => !v);
      } else if (event.key === "F8") {
        event.preventDefault();
        void handleSubmitRef.current("save");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAuditReadOnly]);

  const summary = getSalesOrderSummary(formData.items || [], formData);
  const advanceHeldAmount = formData.id
    ? Number(existingAdvanceTotal || 0)
    : Math.max(0, Number(formData.initialAdvanceAmount || 0));
  const balanceDue = Math.max(0, summary.netAmount - advanceHeldAmount);

  const handleQuickEntryKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (!isAuditReadOnly) {
        void handleQuickAddItem();
      }
    }
  };

  return (
    <div className={`${workspaceFill
      ? "mx-0 flex h-full min-h-0 w-full max-w-none flex-col bg-slate-100 p-0"
      : compact
        ? "mx-0 min-h-screen max-w-none bg-slate-100 p-2"
        : "mx-auto min-h-screen w-full max-w-none bg-slate-100 p-3"}`}>
      <AnimatePresence>
        {error && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="mb-2 flex items-center gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            <AlertCircle className="h-4 w-4 flex-shrink-0" />
            <span>{error}</span>
          </motion.div>
        )}
        {success && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="mb-2 flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700"
          >
            <CheckCircle className="h-4 w-4 flex-shrink-0" />
            <span>Sales order saved successfully!</span>
          </motion.div>
        )}
      </AnimatePresence>

      <div className={`${workspaceFill ? "flex min-h-0 flex-1 flex-col" : "flex flex-col"} overflow-hidden rounded-md border border-slate-200 bg-white shadow-sm`}>
        <div className="sticky top-0 z-20 flex-shrink-0 border-b border-slate-200 bg-white">
          <PremiumSalesOrderHeader
            formData={formData}
            onFieldChange={handleFieldChange}
            errors={errors}
            onImportClick={() => setShowImportModal(true)}
            onRecallClick={() => setShowRecallModal(true)}
            onToggleMatrixClick={() => setShowMatrixDrawer((v) => !v)}
            onPrintOrder={onPrintOrder}
            showMatrixDrawer={showMatrixDrawer}
            readOnly={isAuditReadOnly}
          />
          {!isAuditReadOnly && (
            <SalesOrderMatrixDrawer
              isOpen={showMatrixDrawer}
              onClose={() => setShowMatrixDrawer(false)}
              onAddItems={(newItems) => handleItemsChange([...(formData.items || []), ...newItems])}
            />
          )}
        </div>

        <div className={`${workspaceFill ? "flex min-h-0 flex-1 flex-col xl:flex-row" : "flex min-h-[620px] flex-col xl:flex-row"}`}>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
            {/* Quick Scan / Entry Bar AT TOP (Counter Speed F11) */}
            <div className="border-b border-slate-200 bg-slate-50 px-3 py-2">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-700">
                    Quick Scan &amp; Add (F11)
                  </span>
                  <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                    F2 Item Lookup · Enter Adds Line
                  </span>
                  {quickEntry.availableStock !== undefined && (
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      quickEntry.availableStock > 0
                        ? "border border-emerald-200 bg-emerald-50 text-emerald-700"
                        : "border border-amber-200 bg-amber-50 text-amber-700"
                    }`}>
                      Avail: {quickEntry.availableStock}
                    </span>
                  )}
                </div>
                {errors.items && (
                  <span className="text-[11px] font-semibold text-red-600">{errors.items}</span>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5 md:grid-cols-4 xl:grid-cols-12">
                <div className="col-span-2 xl:col-span-3">
                  <label htmlFor="sofp-quickentry-stockno" className="mb-0.5 block text-[9px] font-bold uppercase text-slate-500">
                    Scan Barcode / Stock No
                  </label>
                  <input
                    ref={quickScanRef}
                    id="sofp-quickentry-stockno"
                    aria-label="Scan barcode or enter stock number"
                    type="text"
                    value={quickEntry.stockNo}
                    data-field-key="stock_no"
                    data-f2-entity="variant"
                    onChange={(e) => setQuickEntry((prev) => ({
                      ...prev,
                      stockNo: e.target.value,
                      barcode: "",
                      productId: "",
                      itemId: "",
                      variantId: "",
                      description: "",
                      rate: "",
                      availableStock: undefined,
                    }))}
                    onBlur={() => !isAuditReadOnly && void handleQuickEntryLookup(quickEntry.stockNo)}
                    onKeyDown={handleQuickEntryKeyDown}
                    placeholder="Scan barcode or F2..."
                    readOnly={isAuditReadOnly}
                    disabled={isAuditReadOnly}
                    className={`h-8 w-full rounded border border-slate-300 bg-white px-2 font-mono text-xs text-slate-900 focus:border-blue-500 focus:outline-none ${isAuditReadOnly ? "cursor-not-allowed bg-slate-100 text-slate-500" : ""}`}
                  />
                </div>
                <div className="col-span-2 xl:col-span-3">
                  <label className="mb-0.5 block text-[9px] font-bold uppercase text-slate-500">
                    Item Description
                  </label>
                  <input
                    type="text"
                    value={quickEntry.description}
                    readOnly
                    placeholder="Auto-filled on scan"
                    className="h-8 w-full rounded border border-slate-200 bg-slate-100 px-2 text-xs text-slate-700"
                  />
                </div>
                <div className="xl:col-span-1">
                  <label className="mb-0.5 block text-[9px] font-bold uppercase text-slate-500">
                    Rate (₹)
                  </label>
                  <input
                    type="number"
                    value={quickEntry.rate}
                    data-field-key="rate"
                    onChange={(e) => setQuickEntry((prev) => ({ ...prev, rate: e.target.value }))}
                    onKeyDown={handleQuickEntryKeyDown}
                    disabled={isAuditReadOnly || !allowRateOverride}
                    placeholder="0.00"
                    step="0.01"
                    className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
                  />
                </div>
                <div className="xl:col-span-1">
                  <label className="mb-0.5 block text-[9px] font-bold uppercase text-slate-500">
                    Qty
                  </label>
                  <input
                    type="number"
                    value={quickEntry.qty}
                    data-field-key="quantity"
                    onChange={(e) => setQuickEntry((prev) => ({ ...prev, qty: e.target.value }))}
                    onKeyDown={handleQuickEntryKeyDown}
                    disabled={isAuditReadOnly}
                    placeholder="1"
                    min="1"
                    className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="xl:col-span-1">
                  <label className="mb-0.5 block text-[9px] font-bold uppercase text-slate-500">
                    Disc %
                  </label>
                  <input
                    type="number"
                    value={quickEntry.discPercent}
                    data-field-key="disc_percent"
                    onChange={(e) => setQuickEntry((prev) => ({ ...prev, discPercent: e.target.value }))}
                    onKeyDown={handleQuickEntryKeyDown}
                    disabled={isAuditReadOnly || !allowDiscountOverride}
                    placeholder="0"
                    step="0.01"
                    max="100"
                    className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100 disabled:text-slate-600"
                  />
                </div>
                <div className="xl:col-span-1">
                  <label className="mb-0.5 block text-[9px] font-bold uppercase text-slate-500">
                    GST %
                  </label>
                  <input
                    type="number"
                    value={quickEntry.taxPercent}
                    data-field-key="tax_percent"
                    onChange={(e) => setQuickEntry((prev) => ({ ...prev, taxPercent: e.target.value }))}
                    onKeyDown={handleQuickEntryKeyDown}
                    disabled={isAuditReadOnly}
                    placeholder="18"
                    step="0.01"
                    max="100"
                    className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none"
                  />
                </div>
                <div className="col-span-2 flex items-end xl:col-span-2">
                  {!isAuditReadOnly && (
                    <button
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => void handleQuickAddItem()}
                      type="button"
                      className="inline-flex h-8 w-full items-center justify-center gap-1 rounded bg-emerald-600 px-3 text-xs font-bold text-white transition hover:bg-emerald-700"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Line (Enter)
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Persistent Data Grid Table */}
            <div className="min-h-0 flex-1 overflow-auto bg-white">
              <PremiumSalesOrderDetail
                items={formData.items || []}
                onItemsChange={handleItemsChange}
                onResolveItem={resolveItemMasterCode}
                allowRateOverride={allowRateOverride}
                allowDiscountOverride={allowDiscountOverride}
                readOnly={isAuditReadOnly}
              />
            </div>
          </div>

          {/* Right Execution & Financial Summary Rail */}
          <aside className="w-full shrink-0 overflow-y-auto border-t border-slate-200 bg-slate-50 p-2.5 xl:w-[310px] xl:border-l xl:border-t-0">
            <div className="space-y-2.5">
              {/* Order Financial Summary Card */}
              <div className="rounded-md border border-slate-200 bg-white p-3">
                <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    Order Summary
                  </span>
                  <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700">
                    {formData.orderStatus || "Confirmed"}
                  </span>
                </div>
                <div className="mb-2 rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs">
                  <div className="font-semibold text-slate-900">
                    {formData.customerName || "No Customer Selected"}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    Code: {formData.customerCode || "Press F2 in Customer box"}
                  </div>
                </div>
                <div className="space-y-1 text-xs">
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Items / Total Qty</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      {summary.totalItems} / {summary.totalQuantity}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Gross Value</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      ₹{summary.totalSalesValue.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>Discount</span>
                    <span className="font-semibold tabular-nums text-amber-700">
                      -₹{summary.totalDiscount.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-slate-600">
                    <span>GST Total</span>
                    <span className="font-semibold tabular-nums text-slate-900">
                      ₹{summary.totalTax.toFixed(2)}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                    <span>Grand Total</span>
                    <span className="tabular-nums text-blue-700">
                      ₹{summary.netAmount.toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Advance Deposit Card */}
              <div className="rounded-md border border-slate-200 bg-white p-3">
                <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    Advance Deposit
                  </span>
                  <span className="text-[10px] font-semibold tabular-nums text-emerald-700">
                    Held: ₹{advanceHeldAmount.toFixed(2)}
                  </span>
                </div>

                {formData.id ? (
                  <div className="space-y-2 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Balance on Delivery</span>
                      <span className="font-bold tabular-nums text-slate-900">
                        ₹{balanceDue.toFixed(2)}
                      </span>
                    </div>
                    {onOpenAdvanceModal && !isAuditReadOnly && (
                      <button
                        type="button"
                        onClick={onOpenAdvanceModal}
                        className="w-full rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                      >
                        Collect / Manage Advance
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2 text-xs">
                    <div className="grid grid-cols-2 gap-1.5">
                      <div>
                        <label className="mb-0.5 block text-[9px] font-bold uppercase text-slate-500">
                          Advance (₹)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={formData.initialAdvanceAmount ?? 0}
                          disabled={isAuditReadOnly}
                          onChange={(e) => handleFieldChange("initialAdvanceAmount", Number(e.target.value || 0))}
                          className="h-8 w-full rounded border border-slate-300 bg-white px-2 text-right text-xs tabular-nums text-slate-900 focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="mb-0.5 block text-[9px] font-bold uppercase text-slate-500">
                          Payment Mode
                        </label>
                        <select
                          value={formData.initialAdvanceMode || "CASH"}
                          disabled={isAuditReadOnly}
                          onChange={(e) => handleFieldChange("initialAdvanceMode", e.target.value)}
                          className="h-8 w-full rounded border border-slate-300 bg-white px-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                        >
                          <option value="CASH">Cash</option>
                          <option value="UPI">UPI</option>
                          <option value="CREDIT_CARD">Credit Card</option>
                          <option value="DEBIT_CARD">Debit Card</option>
                          <option value="BANK_TRANSFER">Bank Transfer</option>
                        </select>
                      </div>
                    </div>
                    {Number(formData.initialAdvanceAmount || 0) > 0 && (
                      <div>
                        <label className="mb-0.5 block text-[9px] font-bold uppercase text-slate-500">
                          Reference / UTR #
                        </label>
                        <input
                          type="text"
                          value={formData.initialAdvanceRef || ""}
                          disabled={isAuditReadOnly}
                          onChange={(e) => handleFieldChange("initialAdvanceRef", e.target.value)}
                          placeholder="Optional receipt / UTR ref"
                          className="h-7 w-full rounded border border-slate-300 bg-white px-2 text-xs text-slate-900 focus:border-blue-500 focus:outline-none"
                        />
                      </div>
                    )}
                    <div className="flex items-center justify-between border-t border-slate-100 pt-1.5 text-xs">
                      <span className="text-slate-600">Balance Due</span>
                      <span className="font-bold tabular-nums text-slate-900">
                        ₹{balanceDue.toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Fulfilment & Actions Card */}
              <div className="rounded-md border border-slate-200 bg-white p-3">
                <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600">
                    Booking Actions
                  </span>
                  <span className="text-[10px] text-slate-400">F8 Save</span>
                </div>

                {!isAuditReadOnly && (
                  <label className="mb-2.5 flex cursor-pointer items-center justify-between rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700">
                    <span className="font-medium">Auto-Reserve Stock on Save</span>
                    <input
                      type="checkbox"
                      checked={formData.autoReserveStock !== false}
                      onChange={(e) => handleFieldChange("autoReserveStock", e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                    />
                  </label>
                )}

                <div className="space-y-1.5">
                  {!isAuditReadOnly && (
                    <button
                      type="button"
                      onClick={() => void handleSubmit("save")}
                      disabled={isSubmitting}
                      className="flex w-full items-center justify-center gap-1.5 rounded bg-emerald-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <Save className="h-3.5 w-3.5" />
                      {isSubmitting
                        ? "Saving..."
                        : formData.autoReserveStock !== false
                          ? "Save & Reserve Stock (F8)"
                          : "Save Sales Order (F8)"}
                    </button>
                  )}
                  {!isAuditReadOnly && (
                    <button
                      type="button"
                      onClick={() => void handleSubmit("save_and_bill")}
                      disabled={isSubmitting}
                      className="w-full rounded border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-100 disabled:opacity-60"
                    >
                      Save &amp; Push to Conversion →
                    </button>
                  )}
                  {!isAuditReadOnly && (
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => setShowRecallModal(true)}
                        className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        Recall Draft
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowImportModal(true)}
                        className="rounded border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                      >
                        Global Import
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={onCancel}
                    className="w-full rounded border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
                  >
                    {isAuditReadOnly ? "Close" : "Cancel"}
                  </button>
                </div>
              </div>
            </div>
          </aside>
        </div>

        <section className="border-t border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setIsAttachmentsExpanded((expanded) => !expanded)}
            aria-expanded={isAttachmentsExpanded}
            className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            <span>Attachments</span>
            <span>{isAttachmentsExpanded ? "Hide" : "Show"}</span>
          </button>
          {isAttachmentsExpanded && (
            <div className="border-t border-slate-100 p-2.5">
              <TransactionAttachmentPanel
                documentType="sales_order"
                documentId={formData.docNumber || "new"}
                onAttachmentAdded={(att: TransactionAttachment) => {
                  if (formData.docNumber) {
                    console.log("Attachment added:", att.fileName);
                  }
                }}
                readOnly={isAuditReadOnly}
              />
            </div>
          )}
        </section>
      </div>

      <AnimatePresence>
        {itemMasterNotice && (
          <motion.div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="item-master-notice-title"
            aria-describedby="item-master-notice-message"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[10000] flex items-center justify-center bg-slate-950/45 p-4"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 8 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 8 }}
              className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-4 shadow-2xl"
            >
              <div className="flex items-start gap-3">
                <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                <div className="min-w-0 flex-1">
                  <h2 id="item-master-notice-title" className="text-sm font-bold text-slate-900">
                    {itemMasterNotice.title}
                  </h2>
                  <p id="item-master-notice-message" className="mt-1 text-xs leading-5 text-slate-600">
                    {itemMasterNotice.message}
                  </p>
                  <button
                    type="button"
                    onClick={() => setItemMasterNotice(null)}
                    className="mt-3 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-700"
                  >
                    OK
                  </button>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <GlobalGridImportModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        profile={GRID_PROFILES.SALES_ORDER}
        title="Sales Order Line Import & Resolution"
        existingRowCount={(formData.items || []).length}
        onCommit={handleGlobalImportCommit}
      />
      <RecallTransactionModal
        isOpen={showRecallModal}
        onClose={() => setShowRecallModal(false)}
        onRecall={handleRecall}
      />
    </div>
  );
};

export default SalesOrderFormPremium;
