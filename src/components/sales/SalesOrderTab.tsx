/**
 * Project      : SMRITI Retail OS
 * Module       : Sales Order Suite Console
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 4.0.0
 * Created      : 2026-08-31
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Plus,
  Search,
  Printer,
  Edit3,
  Wallet,
  Lock,
  Unlock,
  ArrowRightLeft,
  Download,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  X,
} from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../utils/formatters.ts";
import SalesOrderFormPremium, { SalesOrderFormData, SalesOrderItem } from "./SalesOrderFormPremium.tsx";
import { SalesOrderAdvanceModal } from "./SalesOrderAdvanceModal.tsx";
import { SalesOrderConversionView } from "./SalesOrderConversionView.tsx";
import { PendingOrderClosureView } from "./PendingOrderClosureView.tsx";
import type { SalesOrderRecord } from "./SalesOrderSuiteTypes.ts";
import type { SelectedSourceBilling } from "../billing/modals/SourceBillingSelectionModal.tsx";

export type SalesOrderWorkspaceTab = "console" | "conversion" | "closure";

interface SalesOrderTabProps {
  onClose?: () => void;
  initialWorkspace?: SalesOrderWorkspaceTab;
  onPushToBilling?: (selection: SelectedSourceBilling) => void;
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
}

type StatusFilter = "ALL" | "UNFULFILLED" | "PARTIALLY_BILLED" | "RESERVED" | "WITH_ADVANCE";

export const SalesOrderTab: React.FC<SalesOrderTabProps> = ({
  onClose,
  initialWorkspace = "console",
  onPushToBilling,
  onNotification,
}) => {
  const [workspaceTab, setWorkspaceTab] = useState<SalesOrderWorkspaceTab>(initialWorkspace);
  const [viewMode, setViewMode] = useState<"list" | "create" | "edit" | "view">("list");
  const [orders, setOrders] = useState<SalesOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filterMode, setFilterMode] = useState<StatusFilter>("ALL");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedOrder, setSelectedOrder] = useState<SalesOrderRecord | null>(null);
  const [advanceOrder, setAdvanceOrder] = useState<SalesOrderRecord | null>(null);
  const [conversionFocusId, setConversionFocusId] = useState<string | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    setWorkspaceTab(initialWorkspace);
    setViewMode("list");
  }, [initialWorkspace]);

  const fetchOrders = useCallback(async () => {
    try {
      setLoading(true);
      const data = await apiFetchV1<SalesOrderRecord[] | { data?: SalesOrderRecord[] }>("/sales/orders");
      const list = Array.isArray(data) ? data : data?.data || [];
      setOrders(list);
    } catch (err) {
      setBanner({
        type: "error",
        text: err instanceof Error ? err.message : "Could not load Sales Orders.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  const notify = (title: string, msg: string, type: "success" | "error" | "info" = "info") => {
    if (onNotification) {
      onNotification(title, msg, type);
    } else {
      setBanner({ type: type === "error" ? "error" : "success", text: `${title}: ${msg}` });
    }
  };

  const toFormInitialData = (ord: SalesOrderRecord): Partial<SalesOrderFormData> => ({
    id: ord.id,
    docPrefix: "SO",
    docNumber: ord.order_no,
    docDate: ord.date,
    deliveryDate: ord.delivery_date || undefined,
    trialDate: ord.trial_date || undefined,
    referenceNo: ord.po_number || "",
    deliveryTerms: ord.delivery_terms || "Counter Pickup",
    paymentTerms: ord.payment_terms || "Net 30",
    orderStatus: ord.status || "Confirmed",
    customerId: ord.customer_id || "",
    customerCode: ord.customer_id || "",
    customerName: ord.customer_name || "",
    customerGstin: ord.customer_gstin || "",
    salesStaff: ord.salesperson_id || "",
    remarks: ord.remarks || "",
    items: (ord.items || []).map((it): SalesOrderItem => ({
      id: `item-${it.id}`,
      productId: it.product_id,
      itemId: it.item_id || undefined,
      variantId: it.variant_id || undefined,
      stockNo: it.code,
      barcode: it.ean || it.code,
      description: it.name,
      hsn: it.hsn_code || undefined,
      uom: it.uom || "EA",
      rate: Number(it.price || 0),
      quantity: Number(it.quantity || 1),
      value: Number(it.quantity || 0) * Number(it.price || 0),
      discPercent: Number(it.discount_percent || 0),
      discAmount: Number(it.discount_amount || 0),
      taxPercent: Number(it.gst_rate || 18),
      taxAmount: Number(it.tax_amount || 0),
      total: Number(it.total_amount || 0),
      gstRate: Number(it.gst_rate || 18),
      itemRemarks: (it as any).item_remarks || "",
      measurementsJson: (it as any).measurements_json || null,
    })),
    autoReserveStock: Number(ord.reserved_qty_total || 0) > 0,
  });

  const buildOrderPayload = (formData: SalesOrderFormData) => ({
    order_no: formData.docNumber && formData.docNumber !== "Auto" ? formData.docNumber : `SO-${Date.now().toString().slice(-6)}`,
    date: formData.docDate,
    delivery_date: formData.deliveryDate || null,
    trial_date: formData.trialDate || null,
    po_number: formData.referenceNo || null,
    customer_id: formData.customerId || null,
    customer_name: formData.customerName || "Walk-in Customer",
    customer_gstin: formData.customerGstin || null,
    salesperson_id: formData.salesStaff || null,
    delivery_terms: formData.deliveryTerms || null,
    payment_terms: formData.paymentTerms || null,
    remarks: formData.remarks || null,
    status: formData.orderStatus || "Confirmed",
    items: (formData.items || []).map((item) => ({
      product_id: item.productId || item.stockNo,
      item_id: item.itemId || undefined,
      variant_id: item.variantId || undefined,
      code: item.stockNo,
      name: item.description,
      ean: item.barcode || undefined,
      hsn_code: item.hsn || undefined,
      uom: item.uom || "EA",
      quantity: Number(item.quantity || 1),
      price: Number(item.rate || 0),
      discount_percent: Number(item.discPercent || 0),
      discount_amount: Number(item.discAmount || 0),
      gst_rate: Number(item.gstRate || item.taxPercent || 18),
      tax_amount: Number(item.taxAmount || 0),
      total_amount: Number(item.total || 0),
      item_remarks: item.itemRemarks?.trim() || null,
      measurements_json: item.measurementsJson || null,
    })),
    tax_total: formData.totalTax || 0,
    grand_total: formData.netAmount || 0,
  });

  const handleSaveOrder = async (formData: SalesOrderFormData) => {
    const payload = buildOrderPayload(formData);
    let saved: SalesOrderRecord;
    if (viewMode === "edit" && selectedOrder?.id) {
      saved = await apiFetchV1<SalesOrderRecord>(`/sales/orders/${encodeURIComponent(selectedOrder.id)}`, {
        method: "PUT",
        body: JSON.stringify(payload),
      });
      setOrders((prev) => prev.map((o) => (o.id === saved.id ? saved : o)));
      notify("Sales Order Updated", `Saved changes to ${saved.order_no}.`, "success");
    } else {
      saved = await apiFetchV1<SalesOrderRecord>("/sales/orders", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setOrders((prev) => [saved, ...prev]);
      notify("Sales Order Created", `Created order ${saved.order_no}.`, "success");
    }

    if (formData.initialAdvanceAmount && formData.initialAdvanceAmount > 0) {
      try {
        await apiFetchV1(`/sales/orders/${encodeURIComponent(saved.id)}/advances`, {
          method: "POST",
          body: JSON.stringify({
            amount: Number(formData.initialAdvanceAmount),
            payment_mode: formData.initialAdvanceMode || "CASH",
            reference_no: formData.initialAdvanceRef?.trim() || null,
            remarks: `Advance collected on booking ${saved.order_no}`,
          }),
        });
      } catch (advErr) {
        notify(
          "Order Saved, Advance Pending",
          advErr instanceof Error ? advErr.message : "Collect advance from the Advance button on the order row.",
          "error",
        );
      }
    }

    if (
      formData.autoReserveStock &&
      !["CANCELLED", "CLOSED", "COMPLETED"].includes(String(saved.status || "").toUpperCase())
    ) {
      try {
        await apiFetchV1(`/sales/orders/${encodeURIComponent(saved.id)}/reserve`, {
          method: "POST",
          body: JSON.stringify({ idempotency_key: `res-${saved.id}-${Date.now()}` }),
        });
      } catch (resErr) {
        notify(
          "Order Saved Without Stock Lock",
          resErr instanceof Error ? resErr.message : "Insufficient branch stock to auto-reserve.",
          "error",
        );
      }
    }

    await fetchOrders();
    setViewMode("list");
    setSelectedOrder(null);
    if (formData.afterSaveAction === "save_and_bill") {
      setConversionFocusId(saved.id);
      setWorkspaceTab("conversion");
    }
  };

  const handleToggleReservation = async (ord: SalesOrderRecord) => {
    setBusyOrderId(ord.id);
    setBanner(null);
    const hasReserved = Number(ord.reserved_qty_total || 0) > 0;
    try {
      if (hasReserved) {
        await apiFetchV1(`/sales/orders/${encodeURIComponent(ord.id)}/release-reservation`, {
          method: "POST",
          body: JSON.stringify({ reason: "Released from Sales Order Console" }),
        });
        notify("Stock Released", `Released reserved stock for ${ord.order_no}.`, "success");
      } else {
        await apiFetchV1(`/sales/orders/${encodeURIComponent(ord.id)}/reserve`, {
          method: "POST",
          body: JSON.stringify({ idempotency_key: `res-${ord.id}-${Date.now()}` }),
        });
        notify("Stock Reserved", `Reserved barcode stock for ${ord.order_no}.`, "success");
      }
      await fetchOrders();
    } catch (err) {
      notify("Reservation Action Failed", err instanceof Error ? err.message : "Could not update stock reservation.", "error");
    } finally {
      setBusyOrderId(null);
    }
  };

  const filteredOrders = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return orders.filter((o) => {
      const fs = String(o.fulfillment_status || "UNFULFILLED").toUpperCase();
      if (filterMode === "UNFULFILLED" && fs !== "UNFULFILLED") return false;
      if (filterMode === "PARTIALLY_BILLED" && fs !== "PARTIALLY_BILLED") return false;
      if (filterMode === "RESERVED" && Number(o.reserved_qty_total || 0) <= 0) return false;
      if (filterMode === "WITH_ADVANCE" && Number(o.advance_available_total || 0) <= 0) return false;
      if (q) {
        const hay = `${o.order_no} ${o.customer_name} ${o.po_number || ""} ${o.customer_gstin || ""}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, filterMode, searchTerm]);

  const kpis = useMemo(() => {
    const todayIso = new Date().toISOString().slice(0, 10);
    let openCount = 0;
    let pendingQty = 0;
    let pendingVal = 0;
    let reservedQty = 0;
    let advanceHeld = 0;
    let overdueCount = 0;
    for (const o of orders) {
      const st = String(o.status || "").toUpperCase();
      const fs = String(o.fulfillment_status || "UNFULFILLED").toUpperCase();
      const pq = Number(o.pending_qty || 0);
      if (!["CANCELLED", "CLOSED", "COMPLETED"].includes(st) && fs !== "FULLY_BILLED") {
        openCount += 1;
        pendingQty += pq;
        pendingVal += Number(o.pending_value ?? o.grand_total ?? 0);
        if (o.delivery_date && o.delivery_date < todayIso && pq > 0) {
          overdueCount += 1;
        }
      }
      reservedQty += Number(o.reserved_qty_total || 0);
      advanceHeld += Number(o.advance_available_total || 0);
    }
    return { openCount, pendingQty, pendingVal, reservedQty, advanceHeld, overdueCount };
  }, [orders]);

  const handleExportCsv = () => {
    const headers = ["Order No", "Date", "Delivery Date", "Customer", "PO Ref", "Ordered Qty", "Billed Qty", "Pending Qty", "Order Value", "Advance Available", "Reserved Qty", "Status"];
    const rows = filteredOrders.map((o) => [
      o.order_no,
      o.date,
      o.delivery_date || "",
      `"${String(o.customer_name || "").replace(/"/g, '""')}"`,
      o.po_number || "",
      Number(o.total_qty || 0),
      Number(o.billed_qty || 0),
      Number(o.pending_qty || 0),
      Number(o.grand_total || 0).toFixed(2),
      Number(o.advance_available_total || 0).toFixed(2),
      Number(o.reserved_qty_total || 0),
      o.status,
    ]);
    const csv = [headers.join(","), ...rows.map((r) => r.join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `smriti-sales-orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (viewMode === "create" || viewMode === "edit" || viewMode === "view") {
    return (
      <div className="flex h-full min-h-0 flex-col bg-slate-100">
        <div className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-4">
          <div className="flex items-center gap-2">
            <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700">
              #SL-ORD-001
            </span>
            <h2 className="text-sm font-bold text-slate-900">
              {viewMode === "edit" ? `Edit Sales Order · ${selectedOrder?.order_no}` : viewMode === "view" ? `View Sales Order · ${selectedOrder?.order_no}` : "New Sales Order Booking"}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              setViewMode("list");
              setSelectedOrder(null);
            }}
            className="h-8 rounded border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            ← Back to Sales Orders
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto p-3">
          <SalesOrderFormPremium
            initialData={selectedOrder ? toFormInitialData(selectedOrder) : undefined}
            onSubmit={handleSaveOrder}
            onCancel={() => {
              setViewMode("list");
              setSelectedOrder(null);
            }}
            existingAdvanceTotal={selectedOrder ? Number(selectedOrder.advance_available_total || 0) : 0}
            onOpenAdvanceModal={selectedOrder ? () => setAdvanceOrder(selectedOrder) : undefined}
            onPrintOrder={
              selectedOrder
                ? () => window.open(`/api/v1/sales/orders/${encodeURIComponent(selectedOrder.id)}/pdf`, "_blank", "noopener")
                : undefined
            }
            readOnly={viewMode === "view"}
            workspaceFill
          />
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      {/* Single-Row Standardized Workspace Header */}
      <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 whitespace-nowrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700">
            {workspaceTab === "conversion" ? "#SL-CONV-002" : workspaceTab === "closure" ? "#SL-CLS-003" : "#SL-ORD-001"}
          </span>
          <h1 className="truncate text-[15px] font-bold text-slate-900">
            {workspaceTab === "conversion"
              ? "Sales Order Conversion Workbench"
              : workspaceTab === "closure"
                ? "Pending Order & Line Short-Closure"
                : "Sales Order Management & Advance Booking"}
          </h1>
          <div className="ml-2 hidden md:flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 p-0.5">
            {([
              { id: "console", label: "Orders Console" },
              { id: "conversion", label: "Order Conversion" },
              { id: "closure", label: "Pending Line Closure" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setWorkspaceTab(tab.id)}
                className={`rounded px-2.5 py-1 text-xs font-semibold transition ${
                  workspaceTab === tab.id
                    ? "bg-white text-blue-700 shadow-2xs border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void fetchOrders()}
            className="inline-flex h-8 items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedOrder(null);
              setViewMode("create");
            }}
            className="inline-flex h-8 items-center gap-1.5 rounded bg-blue-700 px-3 text-xs font-semibold text-white hover:bg-blue-800"
          >
            <Plus className="h-3.5 w-3.5" />
            New Sales Order
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 items-center rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
          )}
        </div>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
        {banner && (
          <div className={`flex items-center justify-between rounded-md border px-3 py-2 text-xs ${
            banner.type === "error"
              ? "border-rose-200 bg-rose-50 text-rose-700"
              : "border-emerald-200 bg-emerald-50 text-emerald-700"
          }`}>
            <div className="flex items-center gap-2">
              {banner.type === "error" ? <AlertCircle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
              <span>{banner.text}</span>
            </div>
            <button type="button" onClick={() => setBanner(null)} aria-label="Dismiss banner"><X className="h-3.5 w-3.5" /></button>
          </div>
        )}

        {workspaceTab === "conversion" && (
          <SalesOrderConversionView
            orders={orders}
            initialOrderId={conversionFocusId}
            onRefresh={fetchOrders}
            onPushToBilling={onPushToBilling}
            onNotification={notify}
          />
        )}

        {workspaceTab === "closure" && (
          <PendingOrderClosureView
            orders={orders}
            onRefresh={fetchOrders}
            onNotification={notify}
          />
        )}

        {workspaceTab === "console" && (
          <>
            {/* 5-Card Summary Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Open / Pending Orders</div>
                <div className="mt-1 text-lg font-extrabold text-slate-900 font-mono">{kpis.openCount}</div>
                <div className="text-[11px] text-slate-500">{kpis.pendingQty} Units Pending</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Pending Order Value</div>
                <div className="mt-1 text-lg font-extrabold text-slate-900 font-mono">{formatCurrency(kpis.pendingVal)}</div>
                <div className="text-[11px] text-slate-500">Across active bookings</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Reserved Stock Held</div>
                <div className="mt-1 text-lg font-extrabold text-slate-900 font-mono">{kpis.reservedQty}</div>
                <div className="text-[11px] text-slate-500">Barcode-locked inventory</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Advance Deposits Held</div>
                <div className="mt-1 text-lg font-extrabold text-emerald-700 font-mono">{formatCurrency(kpis.advanceHeld)}</div>
                <div className="text-[11px] text-slate-500">Unadjusted customer credits</div>
              </div>
              <div className="rounded-lg border border-slate-200 bg-white p-3">
                <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Overdue Delivery</div>
                <div className="mt-1 text-lg font-extrabold text-amber-700 font-mono">{kpis.overdueCount} Orders</div>
                <div className="text-[11px] text-slate-500">Past promised delivery date</div>
              </div>
            </div>

            {/* Filter & Table Panel */}
            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2.5">
                <div className="flex flex-wrap items-center gap-1">
                  {([
                    { id: "ALL", label: "All Orders" },
                    { id: "UNFULFILLED", label: "Open / Unfulfilled" },
                    { id: "PARTIALLY_BILLED", label: "Partially Billed" },
                    { id: "RESERVED", label: "Stock Reserved" },
                    { id: "WITH_ADVANCE", label: "With Advance Deposit" },
                  ] as const).map((pill) => (
                    <button
                      key={pill.id}
                      type="button"
                      onClick={() => setFilterMode(pill.id)}
                      className={`rounded px-2.5 py-1 text-xs font-semibold border ${
                        filterMode === pill.id
                          ? "border-slate-300 bg-white text-slate-900 shadow-2xs"
                          : "border-transparent text-slate-600 hover:bg-slate-200/70"
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                    <input
                      type="text"
                      value={searchTerm}
                      onChange={(e) => setSearchTerm(e.target.value)}
                      placeholder="Search Order #, Customer, PO Ref..."
                      className="h-8 w-64 rounded border border-slate-300 bg-white pl-8 pr-2.5 text-xs text-slate-900"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex h-8 items-center gap-1 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Export CSV
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2">Order #</th>
                      <th className="px-3 py-2">Booking / Delivery</th>
                      <th className="px-3 py-2">Customer</th>
                      <th className="px-3 py-2">PO / Ref</th>
                      <th className="px-3 py-2 text-right">Ord / Bil / Pend</th>
                      <th className="px-3 py-2 text-right">Order Value</th>
                      <th className="px-3 py-2 text-right">Advance Avail</th>
                      <th className="px-3 py-2">Reservation</th>
                      <th className="px-3 py-2">Status</th>
                      <th className="px-3 py-2 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {loading ? (
                      <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-500">Loading Sales Orders...</td></tr>
                    ) : filteredOrders.length === 0 ? (
                      <tr><td colSpan={10} className="px-4 py-10 text-center text-slate-500">No Sales Orders match the current filter.</td></tr>
                    ) : (
                      filteredOrders.map((ord) => {
                        const resQty = Number(ord.reserved_qty_total || 0);
                        const advAvail = Number(ord.advance_available_total || 0);
                        const isTerminal = ["CANCELLED", "CLOSED", "COMPLETED"].includes(String(ord.status || "").toUpperCase());
                        return (
                          <tr key={ord.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono font-bold text-blue-700">{ord.order_no}</td>
                            <td className="px-3 py-2">
                              <div className="font-mono text-slate-800">{ord.date}</div>
                              <div className="text-[11px] text-slate-500">
                                {ord.delivery_date ? `Del: ${ord.delivery_date}` : "No delivery date"}
                                {ord.trial_date ? ` · Trial: ${ord.trial_date}` : ""}
                              </div>
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-slate-900">{ord.customer_name}</div>
                              {ord.customer_gstin && <div className="text-[10px] font-mono text-slate-500">{ord.customer_gstin}</div>}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600">{ord.po_number || "—"}</td>
                            <td className="px-3 py-2 text-right font-mono">
                              <strong>{Number(ord.total_qty || 0)}</strong> / {Number(ord.billed_qty || 0)} /{" "}
                              <span className="font-bold text-blue-700">{Number(ord.pending_qty || 0)}</span>
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-semibold">{formatCurrency(Number(ord.grand_total || 0))}</td>
                            <td className="px-3 py-2 text-right font-mono font-semibold text-emerald-700">{formatCurrency(advAvail)}</td>
                            <td className="px-3 py-2">
                              {resQty > 0 ? (
                                <span className="inline-flex rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700">
                                  Reserved ({resQty})
                                </span>
                              ) : (
                                <span className="inline-flex rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-slate-600">
                                  Unreserved
                                </span>
                              )}
                            </td>
                            <td className="px-3 py-2">
                              <span className="inline-flex rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold uppercase text-blue-800">
                                {ord.fulfillment_status || ord.status}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap space-x-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedOrder(ord);
                                  setViewMode("edit");
                                }}
                                title="Edit Sales Order"
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Edit3 className="h-3 w-3" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => setAdvanceOrder(ord)}
                                title="Collect or View Advance Deposits"
                                className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                              >
                                <Wallet className="h-3 w-3" />
                                Advance
                              </button>
                              <button
                                type="button"
                                disabled={isTerminal || busyOrderId === ord.id}
                                onClick={() => void handleToggleReservation(ord)}
                                title={resQty > 0 ? "Release Barcode Reservation" : "Reserve Barcode Stock"}
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                              >
                                {resQty > 0 ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                                {resQty > 0 ? "Release" : "Reserve"}
                              </button>
                              <a
                                href={`/api/v1/sales/orders/${encodeURIComponent(ord.id)}/pdf`}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Download Order PDF"
                                className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100"
                              >
                                <Printer className="h-3 w-3" />
                                PDF
                              </a>
                              <button
                                type="button"
                                disabled={isTerminal || Number(ord.pending_qty || 0) <= 0}
                                onClick={() => {
                                  setConversionFocusId(ord.id);
                                  setWorkspaceTab("conversion");
                                }}
                                className="inline-flex items-center gap-1 rounded bg-blue-700 px-2 py-1 text-[11px] font-semibold text-white hover:bg-blue-800 disabled:opacity-40"
                              >
                                <ArrowRightLeft className="h-3 w-3" />
                                Convert
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>

      <SalesOrderAdvanceModal
        order={advanceOrder}
        onClose={() => setAdvanceOrder(null)}
        onUpdated={fetchOrders}
      />
    </div>
  );
};

export default SalesOrderTab;
