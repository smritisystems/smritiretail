/**
 * Project      : SMRITI Retail OS
 * Module       : Walk-in Footfall & Lost-Sale Size Demand Register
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
import { Plus, RefreshCw, TrendingUp, Users } from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";

interface WalkinRecord {
  id: string;
  entry_no: string;
  entry_date: string;
  visitor_name?: string | null;
  visitor_phone?: string | null;
  party_size: number;
  salesperson_name?: string | null;
  interest_category?: string | null;
  requested_article?: string | null;
  requested_size?: string | null;
  requested_color?: string | null;
  converted_to_sale: boolean;
  lost_sale_reason?: string | null;
  remarks?: string | null;
}

interface WalkinAnalytics {
  total_entries: number;
  total_visitors: number;
  converted_count: number;
  lost_count: number;
  conversion_pct: number;
  top_lost_reasons: Array<{ reason: string; count: number }>;
  top_missed_sizes: Array<{ size: string; count: number }>;
}

interface Props {
  onNotification?: (title: string, msg: string, type?: "success" | "error" | "info") => void;
}

export const WalkinRegisterWorkspace: React.FC<Props> = ({ onNotification }) => {
  const [entries, setEntries] = useState<WalkinRecord[]>([]);
  const [analytics, setAnalytics] = useState<WalkinAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [visitorName, setVisitorName] = useState("");
  const [visitorPhone, setVisitorPhone] = useState("");
  const [partySize, setPartySize] = useState(1);
  const [category, setCategory] = useState("Footwear");
  const [article, setArticle] = useState("");
  const [reqSize, setReqSize] = useState("");
  const [reqColor, setReqColor] = useState("");
  const [converted, setConverted] = useState(false);
  const [lostReason, setLostReason] = useState("Size Out of Stock");

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [rows, stats] = await Promise.all([
        apiFetchV1<WalkinRecord[]>("/retail-floor/walkins"),
        apiFetchV1<WalkinAnalytics>("/retail-floor/walkins/analytics"),
      ]);
      setEntries(Array.isArray(rows) ? rows : []);
      setAnalytics(stats || null);
    } catch (err) {
      onNotification?.("Load Failed", err instanceof Error ? err.message : "Could not load Walk-in Register.", "error");
    } finally {
      setLoading(false);
    }
  }, [onNotification]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleLogWalkin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetchV1("/retail-floor/walkins", {
        method: "POST",
        body: JSON.stringify({
          visitor_name: visitorName.trim() || null,
          visitor_phone: visitorPhone.trim() || null,
          party_size: partySize,
          interest_category: category,
          requested_article: article.trim() || null,
          requested_size: reqSize.trim() || null,
          requested_color: reqColor.trim() || null,
          converted_to_sale: converted,
          lost_sale_reason: converted ? null : lostReason,
        }),
      });
      onNotification?.("Walk-in Logged", "Customer visit / demand entry recorded.", "success");
      setVisitorName("");
      setVisitorPhone("");
      setArticle("");
      setReqSize("");
      setReqColor("");
      await loadData();
    } catch (err) {
      onNotification?.("Save Failed", err instanceof Error ? err.message : "Could not record walk-in.", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100">
      <header className="flex h-[50px] shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4">
        <div className="flex items-center gap-2.5">
          <span className="rounded border border-blue-200 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700">
            #SL-WLK-001
          </span>
          <h1 className="text-[15px] font-bold text-slate-900">Walk-in Footfall &amp; Lost-Sale Register</h1>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-slate-300 bg-white px-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </header>

      <div className="flex-1 space-y-3 overflow-y-auto p-3">
        {/* KPI Strip */}
        <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4">
          <div className="rounded-md border border-slate-200 bg-white p-3">
            <div className="text-[10px] font-bold uppercase text-slate-500">Logged Visits</div>
            <div className="mt-1 text-xl font-bold tabular-nums text-slate-900">{analytics?.total_entries ?? 0}</div>
          </div>
          <div className="rounded-md border border-slate-200 bg-white p-3">
            <div className="text-[10px] font-bold uppercase text-slate-500">Total Visitors</div>
            <div className="mt-1 flex items-center gap-1.5 text-xl font-bold tabular-nums text-slate-900">
              <Users className="h-4 w-4 text-indigo-600" />
              {analytics?.total_visitors ?? 0}
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-white p-3">
            <div className="text-[10px] font-bold uppercase text-slate-500">Conversion Rate</div>
            <div className="mt-1 flex items-center gap-1.5 text-xl font-bold tabular-nums text-emerald-700">
              <TrendingUp className="h-4 w-4" />
              {analytics?.conversion_pct ?? 0}%
            </div>
          </div>
          <div className="rounded-md border border-slate-200 bg-white p-3">
            <div className="text-[10px] font-bold uppercase text-slate-500">Top Missed Sizes</div>
            <div className="mt-1.5 flex flex-wrap gap-1">
              {(analytics?.top_missed_sizes || []).slice(0, 4).map((m) => (
                <span key={m.size} className="rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-amber-800">
                  {m.size}: {m.count}
                </span>
              ))}
              {(!analytics?.top_missed_sizes || analytics.top_missed_sizes.length === 0) && (
                <span className="text-xs text-slate-400">No missed sizes logged</span>
              )}
            </div>
          </div>
        </div>

        {/* Fast Floor Entry Form */}
        <form onSubmit={(e) => void handleLogWalkin(e)} className="rounded-md border border-slate-200 bg-white p-3">
          <div className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-600">Quick Floor Visit Entry</div>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-9">
            <input
              type="text"
              value={visitorName}
              onChange={(e) => setVisitorName(e.target.value)}
              placeholder="Visitor Name"
              className="h-8 rounded border border-slate-300 px-2 text-xs"
            />
            <input
              type="text"
              value={visitorPhone}
              onChange={(e) => setVisitorPhone(e.target.value)}
              placeholder="Phone"
              className="h-8 rounded border border-slate-300 px-2 text-xs"
            />
            <input
              type="number"
              min="1"
              value={partySize}
              onChange={(e) => setPartySize(Math.max(1, Number(e.target.value || 1)))}
              title="Group / Party Size"
              className="h-8 rounded border border-slate-300 px-2 text-right font-mono text-xs"
            />
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-8 rounded border border-slate-300 px-2 text-xs">
              <option value="Footwear">Footwear</option>
              <option value="Apparel">Apparel</option>
              <option value="Accessories">Accessories</option>
            </select>
            <input
              type="text"
              value={article}
              onChange={(e) => setArticle(e.target.value)}
              placeholder="Asked Article / Style"
              className="h-8 rounded border border-slate-300 px-2 font-mono text-xs"
            />
            <input
              type="text"
              value={reqSize}
              onChange={(e) => setReqSize(e.target.value)}
              placeholder="Size (e.g. 40 / XL)"
              className="h-8 rounded border border-slate-300 px-2 font-mono text-xs"
            />
            <select
              value={converted ? "CONVERTED" : lostReason}
              onChange={(e) => {
                if (e.target.value === "CONVERTED") {
                  setConverted(true);
                } else {
                  setConverted(false);
                  setLostReason(e.target.value);
                }
              }}
              className="col-span-2 h-8 rounded border border-slate-300 px-2 text-xs"
            >
              <option value="Size Out of Stock">Missed — Size Out of Stock</option>
              <option value="Color Unavailable">Missed — Color Unavailable</option>
              <option value="Price Mismatch">Missed — Price Mismatch</option>
              <option value="Just Browsing">Just Browsing</option>
              <option value="CONVERTED">Converted to Sale</option>
            </select>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-8 items-center justify-center gap-1 rounded bg-indigo-600 px-3 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Plus className="h-3.5 w-3.5" />
              Log Visit
            </button>
          </div>
        </form>

        {/* Entries Table */}
        <div className="overflow-auto rounded-md border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-[10px] font-bold uppercase text-slate-500">
              <tr>
                <th className="px-3 py-2">Entry #</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Visitor</th>
                <th className="px-3 py-2">Category / Requested Item</th>
                <th className="px-3 py-2">Size</th>
                <th className="px-3 py-2">Outcome</th>
                <th className="px-3 py-2">Staff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {entries.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50">
                  <td className="px-3 py-2 font-mono font-bold text-slate-900">{row.entry_no}</td>
                  <td className="px-3 py-2 font-mono text-slate-600">{row.entry_date}</td>
                  <td className="px-3 py-2">
                    <span className="font-semibold text-slate-900">{row.visitor_name || "Walk-in"}</span>
                    {row.visitor_phone && <span className="ml-1.5 text-slate-500">({row.visitor_phone})</span>}
                  </td>
                  <td className="px-3 py-2">
                    <span className="text-slate-700">{row.interest_category || "—"}</span>
                    {row.requested_article && <span className="ml-1.5 font-mono text-indigo-700">{row.requested_article}</span>}
                  </td>
                  <td className="px-3 py-2 font-mono font-bold">{row.requested_size || "—"}</td>
                  <td className="px-3 py-2">
                    {row.converted_to_sale ? (
                      <span className="rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">
                        CONVERTED
                      </span>
                    ) : (
                      <span className="rounded border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                        {row.lost_sale_reason || "LOST"}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{row.salesperson_name || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
