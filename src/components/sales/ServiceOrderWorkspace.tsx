/**
 * Project      : SMRITI Retail OS
 * Module       : Service, Alteration & Footwear Repair Order Workbench
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-27
 * Modified     : 2026-12-27
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useCallback, useEffect, useState } from "react";
import { Plus, RefreshCw, Wrench } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../utils/formatters.ts";

interface ServiceOrderRecord {
  id: string;
  service_no: string;
  order_date: string;
  promised_date?: string | null;
  customer_name: string;
  customer_phone?: string | null;
  article_code?: string | null;
  item_description: string;
  work_type: string;
  issue_notes?: string | null;
  estimated_charge: number;
  advance_paid: number;
  balance_due: number;
  status: string;
}

interface Props {
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
}

export const ServiceOrderWorkspace: React.FC<Props> = ({ onNotification }) => {
  const [orders, setOrders] = useState<ServiceOrderRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [articleCode, setArticleCode] = useState("");
  const [itemDesc, setItemDesc] = useState("");
  const [workType, setWorkType] = useState("ALTERATION");
  const [promisedDate, setPromisedDate] = useState("");
  const [estCharge, setEstCharge] = useState("0");
  const [advPaid, setAdvPaid] = useState("0");
  const [notes, setNotes] = useState("");

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter !== "ALL") qs.set("status", statusFilter);
      if (search.trim()) qs.set("q", search.trim());
      const rows = await apiFetchV1<ServiceOrderRecord[]>(`/retail-floor/service-orders?${qs.toString()}`);
      setOrders(Array.isArray(rows) ? rows : []);
    } catch (err) {
      onNotification?.("Load Failed", err instanceof Error ? err.message : "Could not load service orders.", "error");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, onNotification]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim() || !itemDesc.trim()) {
      onNotification?.("Validation", "Customer name and item description are required.", "error");
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetchV1<ServiceOrderRecord>("/retail-floor/service-orders", {
        method: "POST",
        body: JSON.stringify({
          customer_name: customerName.trim(),
          customer_phone: customerPhone.trim() || null,
          article_code: articleCode.trim() || null,
          item_description: itemDesc.trim(),
          work_type: workType,
          promised_date: promisedDate || null,
          estimated_charge: Number(estCharge || 0),
          advance_paid: Number(advPaid || 0),
          issue_notes: notes.trim() || null,
        }),
      });
      onNotification?.("Service Order Created", `Job Ticket ${created.service_no} logged.`, "success");
      setCustomerName("");
      setCustomerPhone("");
      setArticleCode("");
      setItemDesc("");
      setNotes("");
      await loadOrders();
    } catch (err) {
      onNotification?.("Save Failed", err instanceof Error ? err.message : "Could not create service order.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleTransition = async (id: string, nextStatus: string) => {
    try {
      await apiFetchV1(`/retail-floor/service-orders/${encodeURIComponent(id)}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotification?.("Status Updated", `Job moved to ${nextStatus}.`, "success");
      await loadOrders();
    } catch (err) {
      onNotification?.("Update Failed", err instanceof Error ? err.message : "Could not update job status.", "error");
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-2.5">
          <span className="rounded border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-bold text-indigo-700">
            #SL-SRV-001
          </span>
          <h1 className="flex items-center gap-1.5 text-[15px] font-bold text-slate-900">
            <Wrench className="h-4 w-4 text-indigo-600" />
            Service, Alteration &amp; Repair Orders
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadOrders()}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        <form onSubmit={(e) => void handleCreate(e)} className="rounded-md border border-slate-200 bg-white p-3">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">New Repair / Alteration Intake</div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-8">
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Customer Name *"
              className="h-8 rounded border border-slate-300 px-2 text-xs"
            />
            <input
              type="text"
              value={customerPhone}
              onChange={(e) => setCustomerPhone(e.target.value)}
              placeholder="Phone"
              className="h-8 rounded border border-slate-300 px-2 text-xs"
            />
            <input
              type="text"
              value={articleCode}
              onChange={(e) => setArticleCode(e.target.value)}
              placeholder="Article / SKU"
              className="h-8 rounded border border-slate-300 px-2 font-mono text-xs"
            />
            <input
              type="text"
              value={itemDesc}
              onChange={(e) => setItemDesc(e.target.value)}
              placeholder="Item & Work Description *"
              className="col-span-2 h-8 rounded border border-slate-300 px-2 text-xs"
            />
            <select value={workType} onChange={(e) => setWorkType(e.target.value)} className="h-8 rounded border border-slate-300 px-2 text-xs">
              <option value="ALTERATION">Alteration / Fitting</option>
              <option value="SOLE_REPAIR">Sole / Heel Repair</option>
              <option value="STITCHING">Custom Stitching</option>
              <option value="CUSTOM_FITTING">Custom Measurement</option>
              <option value="WARRANTY_CLAIM">Warranty Claim</option>
            </select>
            <input
              type="date"
              value={promisedDate}
              onChange={(e) => setPromisedDate(e.target.value)}
              title="Promised Delivery Date"
              className="h-8 rounded border border-slate-300 px-2 text-xs"
            />
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-8 items-center justify-center gap-1 rounded bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Create Job
            </button>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-4">
            <input
              type="number"
              min="0"
              value={estCharge}
              onChange={(e) => setEstCharge(e.target.value)}
              placeholder="Estimated Charge ₹"
              className="h-7 rounded border border-slate-300 px-2 text-xs"
            />
            <input
              type="number"
              min="0"
              value={advPaid}
              onChange={(e) => setAdvPaid(e.target.value)}
              placeholder="Advance Paid ₹"
              className="h-7 rounded border border-slate-300 px-2 text-xs"
            />
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Measurements / repair instructions..."
              className="md:col-span-2 h-7 rounded border border-slate-300 px-2 text-xs"
            />
          </div>
        </form>

        <div className="rounded-md border border-slate-200 bg-white p-3">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1">
              {["ALL", "RECEIVED", "IN_PROCESS", "READY", "DELIVERED", "CANCELLED"].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`rounded px-2.5 py-1 text-xs font-semibold ${
                    statusFilter === st ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticket / phone / customer..."
              className="h-8 w-56 rounded border border-slate-300 px-2.5 text-xs"
            />
          </div>

          <div className="overflow-auto rounded border border-slate-200">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
                <tr>
                  <th className="px-3 py-2">Ticket #</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2">Item &amp; Work Type</th>
                  <th className="px-3 py-2">Promised</th>
                  <th className="px-3 py-2 text-right">Charge / Bal</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Next Stage</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {orders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono font-bold text-indigo-700">{ord.service_no}</td>
                    <td className="px-3 py-2">
                      <div className="font-semibold text-slate-900">{ord.customer_name}</div>
                      <div className="text-[11px] text-slate-500">{ord.customer_phone || "—"}</div>
                    </td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-900">{ord.item_description}</div>
                      <div className="text-[11px] text-slate-500">
                        {ord.work_type} {ord.article_code ? `· ${ord.article_code}` : ""}
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">{ord.promised_date || "—"}</td>
                    <td className="px-3 py-2 text-right font-mono">
                      <div>{formatCurrency(ord.estimated_charge)}</div>
                      <div className="text-[11px] text-slate-500">Bal: {formatCurrency(ord.balance_due)}</div>
                    </td>
                    <td className="px-3 py-2">
                      <span className="rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold text-slate-700">
                        {ord.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <div className="inline-flex gap-1">
                        {ord.status === "RECEIVED" && (
                          <button
                            type="button"
                            onClick={() => void handleTransition(ord.id, "IN_PROCESS")}
                            className="rounded border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] font-semibold text-blue-700 hover:bg-blue-100"
                          >
                            Start
                          </button>
                        )}
                        {(ord.status === "RECEIVED" || ord.status === "IN_PROCESS") && (
                          <button
                            type="button"
                            onClick={() => void handleTransition(ord.id, "READY")}
                            className="rounded border border-amber-200 bg-amber-50 px-2 py-1 text-[11px] font-semibold text-amber-800 hover:bg-amber-100"
                          >
                            Mark Ready
                          </button>
                        )}
                        {ord.status === "READY" && (
                          <button
                            type="button"
                            onClick={() => void handleTransition(ord.id, "DELIVERED")}
                            className="rounded bg-emerald-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-emerald-700"
                          >
                            Deliver
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
