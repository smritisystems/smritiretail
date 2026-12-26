/**
 * Project      : SMRITI Retail OS
 * Module       : POS Sales Order Quick-Recall Modal (Alt+O)
 * Author       : Jawahar Ramkripal Mallah <AITDL-Architect>
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 1.0.0
 * Created      : 2026-12-26
 * Modified     : 2026-12-26
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useEffect, useState } from "react";
import { Search, X, Loader2, ArrowRight, AlertCircle } from "lucide-react";
import { apiFetchV1 } from "../../../lib/apiFetchV1.ts";
import { formatCurrency } from "../../../utils/formatters.ts";
import { initialSourceBillingQuantities } from "../../../utils/sourceBillingQuantities.ts";
import type { Customer } from "../../../types.ts";
import type { SalesOrderRecallRecord } from "../../sales/SalesOrderSuiteTypes.ts";
import type { PreparedSource, SelectedSourceBilling } from "./SourceBillingSelectionModal.tsx";

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onRecallOrder: (customer: Customer, source: SelectedSourceBilling) => void;
}

export const OrderRecallModal: React.FC<Props> = ({ isOpen, onClose, onRecallOrder }) => {
  const [query, setQuery] = useState("");
  const [orders, setOrders] = useState<SalesOrderRecallRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [preparingId, setPreparingId] = useState<string | null>(null);
  const [commitEnabled, setCommitEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runSearch = async (term: string) => {
    setLoading(true);
    setError(null);
    try {
      const q = term.trim();
      const path = q
        ? `/sales/orders/recall/search?q=${encodeURIComponent(q)}&limit=25`
        : `/sales/orders/recall/search?limit=25`;
      const data = await apiFetchV1<SalesOrderRecallRecord[]>(path);
      setOrders(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not search open Sales Orders.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    void runSearch(query);
    void apiFetchV1<{ commit_enabled: boolean }>("/billing/sources/capabilities")
      .then((res) => setCommitEnabled(Boolean(res?.commit_enabled)))
      .catch(() => setCommitEnabled(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSelect = async (order: SalesOrderRecallRecord) => {
    setPreparingId(order.id);
    setError(null);
    try {
      const prepared = await apiFetchV1<PreparedSource>("/billing/sources/prepare", {
        method: "POST",
        body: JSON.stringify({
          source_type: "SALES_ORDER",
          source_document_id: order.id,
        }),
      });

      const qtyMap = initialSourceBillingQuantities("SALES_ORDER", prepared.lines || []);
      const selectedLines = (prepared.lines || [])
        .filter((l) => l.eligible)
        .flatMap((l) => {
          const q = Number(qtyMap[l.source_line_id] || 0);
          if (!Number.isFinite(q) || q <= 0 || q > Number(l.remaining_quantity)) return [];
          return [{
            sourceLineId: l.source_line_id,
            sourceDocumentId: l.source_document_id || order.id,
            quantity: q,
          }];
        });

      if (selectedLines.length === 0) {
        throw new Error(`Order ${order.order_no} has no eligible remaining lines to bill.`);
      }

      let customerObj: Customer = {
        id: prepared.customer_id,
        name: prepared.customer_name,
        mobile: order.customer_phone || "",
        gstNumber: order.customer_gstin || "",
        customerType: order.customer_gstin ? "Business" : "Individual",
        customerGroupId: "",
        outstanding: 0,
        status: "Active",
        createdDate: new Date().toISOString().slice(0, 10),
      };

      if (prepared.customer_id) {
        try {
          const fullCust = await apiFetchV1<Customer>(`/customers/${encodeURIComponent(prepared.customer_id)}`);
          if (fullCust?.id) customerObj = fullCust;
        } catch {
          // Use prepared snapshot if customer detail call is restricted
        }
      }

      onRecallOrder(customerObj, {
        sourceType: "SALES_ORDER",
        documentId: prepared.source_document_id || order.id,
        documentIds: [prepared.source_document_id || order.id],
        documentNumber: prepared.source_document_number || order.order_no,
        lines: selectedLines,
        prepared,
        commitEnabled,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not recall the selected Sales Order.");
    } finally {
      setPreparingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-950/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="POS Sales Order Quick-Recall (Alt+O)"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl rounded-lg border border-slate-200 bg-white shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Quick-Recall Open Sales Order (Alt+O)</h2>
            <p className="text-xs text-slate-500">
              Search by Order #, Customer Name, Mobile Number, or PO Reference — auto-loads customer, pending lines &amp; advance credit.
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-500 hover:bg-slate-200" aria-label="Close order recall modal">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(query);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                autoFocus
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Type Order #, Customer Mobile, Name, or PO Ref..."
                className="w-full h-9 rounded-md border border-slate-300 bg-white pl-9 pr-3 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-blue-700 px-3.5 text-xs font-semibold text-white hover:bg-blue-800"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Search
            </button>
          </form>

          {error && (
            <div className="flex items-center gap-2 rounded border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="max-h-80 overflow-y-auto rounded border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-3 py-2">Order #</th>
                  <th className="px-3 py-2">Customer &amp; Mobile</th>
                  <th className="px-3 py-2">Delivery</th>
                  <th className="px-3 py-2 text-right">Pending Qty</th>
                  <th className="px-3 py-2 text-right">Pending Value</th>
                  <th className="px-3 py-2 text-right">Advance Avail</th>
                  <th className="px-3 py-2 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {loading && orders.length === 0 ? (
                  <tr><td colSpan={7} className="py-8 text-center text-slate-500">Searching open orders...</td></tr>
                ) : orders.length === 0 ? (
                  <tr><td colSpan={7} className="py-8 text-center text-slate-500">No matching open Sales Orders found.</td></tr>
                ) : (
                  orders.map((ord) => (
                    <tr key={ord.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono font-bold text-blue-700">{ord.order_no}</td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-slate-900">{ord.customer_name}</div>
                        <div className="text-[11px] text-slate-500">
                          {ord.customer_phone || "No phone"}{ord.po_number ? ` · PO: ${ord.po_number}` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2 font-mono text-slate-600">{ord.delivery_date || ord.date}</td>
                      <td className="px-3 py-2 text-right font-mono font-semibold">{Number(ord.pending_qty || 0)}</td>
                      <td className="px-3 py-2 text-right font-mono">{formatCurrency(Number(ord.pending_value || 0))}</td>
                      <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700">
                        {formatCurrency(Number(ord.advance_available_total || 0))}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <button
                          type="button"
                          disabled={preparingId === ord.id}
                          onClick={() => void handleSelect(ord)}
                          className="inline-flex items-center gap-1 rounded bg-blue-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
                        >
                          {preparingId === ord.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <ArrowRight className="h-3 w-3" />}
                          Recall to Cart
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-4 py-2.5">
          <button type="button" onClick={onClose} className="h-8 rounded border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-100">
            Close (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
