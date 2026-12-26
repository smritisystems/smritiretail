/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.0.0
 * Created      : 2026-08-21
 * Modified     : 2026-08-21
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useState, useEffect } from "react";
import { X, Printer, Search, FileText, CheckCircle, Clock, Calendar, RefreshCw } from "lucide-react";
import { apiFetchV1 } from "../../../lib/apiFetchV1.ts";

interface SmritiProPosReprintDlgProps {
  initialDocType?: "BILL" | "RETURN" | "TILL";
  onReprintBill: (docType: "BILL" | "RETURN" | "TILL", docNo: string) => void;
  onAmendTender?: (invoice: { invoice_id: string; invoice_no: string; payment_mode: string; grand_total: number; customer_name?: string }) => void;
  onClose: () => void;
}

const FALLBACK_DOCUMENTS = [
  { docNo: "INV-84919", docType: "BILL" as const, customer: "Farida Jameel", time: "19:45 PM", amount: 1798.20, itemsCount: 2 },
  { docNo: "INV-84918", docType: "BILL" as const, customer: "Customer01 (Walk-in)", time: "18:30 PM", amount: 899.10, itemsCount: 1 },
  { docNo: "CRN-1002", docType: "RETURN" as const, customer: "Rajesh Kumar", time: "17:15 PM", amount: 999.00, itemsCount: 1 },
  { docNo: "INV-84917", docType: "BILL" as const, customer: "Priya Sharma", time: "16:05 PM", amount: 2697.30, itemsCount: 3 }
];

export const SmritiProPosReprintDlg: React.FC<SmritiProPosReprintDlgProps> = ({
  initialDocType = "BILL",
  onReprintBill,
  onAmendTender,
  onClose
}) => {
  const [docType, setDocType] = useState<"BILL" | "RETURN" | "TILL">(initialDocType);
  const [docPrefix, setDocPrefix] = useState<string>(initialDocType === "RETURN" ? "CRN" : initialDocType === "TILL" ? "TILL" : "INV");
  const [docNumber, setDocNumber] = useState<string>("");
  const [documents, setDocuments] = useState<any[]>(FALLBACK_DOCUMENTS);
  const [selectedDoc, setSelectedDoc] = useState<string>(FALLBACK_DOCUMENTS[0].docNo);
  const [tillThermalSlip, setTillThermalSlip] = useState<string[] | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  useEffect(() => {
    setDocType(initialDocType);
  }, [initialDocType]);

  useEffect(() => {
    let isMounted = true;
    const fetchLiveDocs = async () => {
      setIsLoading(true);
      setTillThermalSlip(null);
      try {
        if (docType === "BILL") {
          const res = await apiFetchV1<any>("/sales/invoices?page_size=20");
          const list = Array.isArray(res) ? res : (res?.items || []);
          if (isMounted) {
            const mapped = list.map((inv: any) => ({
              invoiceId: inv.id,
              docNo: inv.invoice_no || inv.id,
              docType: "BILL" as const,
              customer: inv.customer_name || "Counter Customer",
              paymentMode: inv.payment_mode || "CASH",
              time: inv.date || "Today",
              amount: Number(inv.grand_total || 0),
              itemsCount: Array.isArray(inv.items) ? inv.items.length : 1
            }));
            const finalList = mapped.length > 0 ? mapped : FALLBACK_DOCUMENTS;
            setDocuments(finalList);
            setSelectedDoc(finalList[0].docNo);
          }
        } else if (docType === "TILL") {
          const res = await apiFetchV1<Array<any>>("/pos/tills/till-events?limit=30");
          const list = Array.isArray(res) ? res : [];
          if (isMounted) {
            const mapped = list.map((ev: any) => ({
              docNo: ev.event_id,
              docType: "TILL" as const,
              customer: `${ev.receipt_type} · ${ev.register_name || ev.register_id}`,
              time: String(ev.created_at || "").slice(0, 16).replace("T", " "),
              amount: Number(ev.amount || 0),
              itemsCount: 1,
              reason: ev.reason,
            }));
            setDocuments(mapped);
            setSelectedDoc(mapped[0]?.docNo || "");
          }
        } else {
          const res = await apiFetchV1<any>("/sales/returns?page_size=20");
          const list = Array.isArray(res) ? res : (res?.items || []);
          if (isMounted) {
            const mapped = list.map((ret: any) => ({
              docNo: ret.return_no || ret.id,
              docType: "RETURN" as const,
              customer: ret.customer_name || "Customer",
              time: ret.date || "Today",
              amount: Number(ret.grand_total || 0),
              itemsCount: Array.isArray(ret.items) ? ret.items.length : 1
            }));
            const finalList = mapped.length > 0 ? mapped : FALLBACK_DOCUMENTS;
            setDocuments(finalList);
            setSelectedDoc(finalList[0].docNo);
          }
        }
      } catch {
        if (isMounted) {
          setDocuments(FALLBACK_DOCUMENTS);
          setSelectedDoc(FALLBACK_DOCUMENTS[0].docNo);
        }
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };
    void fetchLiveDocs();
    return () => { isMounted = false; };
  }, [docType]);

  const handlePrint = async (targetNo?: string) => {
    if (docType === "TILL") {
      const targetEventId = targetNo || selectedDoc;
      if (!targetEventId) return;
      try {
        const receipt = await apiFetchV1<any>(`/pos/tills/till-events/${encodeURIComponent(targetEventId)}/receipt`);
        if (receipt?.thermal_lines) {
          setTillThermalSlip(receipt.thermal_lines);
          onReprintBill("TILL", targetEventId);
          return;
        }
      } catch {
        // Fallback to parent callback
      }
      onReprintBill("TILL", targetEventId);
      onClose();
      return;
    }
    const finalNo = targetNo || (docNumber.trim() ? `${docPrefix}-${docNumber.trim()}` : selectedDoc);
    if (!finalNo) return;
    onReprintBill(docType, finalNo);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
      <div className="bg-white dark:bg-[#191c1e] text-[#191c1e] dark:text-[#eff1f3] w-full max-w-xl rounded-2xl shadow-2xl overflow-hidden flex flex-col border border-[#c4c5d5] dark:border-[#444653] max-h-[85vh]">
        
        {/* Header */}
        <div className="px-6 py-3.5 border-b border-[#c4c5d5] dark:border-[#444653] bg-[#f8f9fa] dark:bg-[#131b2e] flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="p-1.5 bg-[#00288e] text-white rounded-lg">
              <Printer size={18} />
            </div>
            <div>
              <h3 className="text-base font-bold text-[#191c1d] dark:text-white">Reprint Document [Alt+6]</h3>
              <p className="text-xs text-[#565e74] dark:text-[#bec6e0]">Reprint a previously generated Tax Invoice or Sales Return Credit Note.</p>
            </div>
          </div>
          <button 
            type="button"
            onClick={onClose}
            className="text-[#565e74] hover:bg-[#f3f4f5] p-1.5 rounded-lg transition"
          >
            <X size={18} />
          </button>
        </div>

        {/* Mode Selector */}
        <div className="p-4 border-b border-[#eceef0] dark:border-[#2d3133] bg-[#f8f9fa] dark:bg-[#131b2e] flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              setDocType("BILL");
              setDocPrefix("INV");
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
              docType === "BILL"
                ? "bg-[#00288e] text-white shadow-xs"
                : "bg-white dark:bg-[#2d3133] border border-[#c4c5d5] dark:border-[#444653] text-[#565e74]"
            }`}
          >
            <FileText size={15} />
            <span>Tax Invoice / Bill</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDocType("RETURN");
              setDocPrefix("CRN");
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
              docType === "RETURN"
                ? "bg-[#00288e] text-white shadow-xs"
                : "bg-white dark:bg-[#2d3133] border border-[#c4c5d5] dark:border-[#444653] text-[#565e74]"
            }`}
          >
            <FileText size={15} />
            <span>Sales Return (Credit Note)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setDocType("TILL");
              setDocPrefix("TILL");
            }}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 ${
              docType === "TILL"
                ? "bg-[#00288e] text-white shadow-xs"
                : "bg-white dark:bg-[#2d3133] border border-[#c4c5d5] dark:border-[#444653] text-[#565e74]"
            }`}
          >
            <Printer size={15} />
            <span>Till Slips</span>
          </button>
        </div>

        {/* Input & Recent Documents */}
        <div className="p-6 space-y-4 flex-1 overflow-y-auto">
          
          {/* Direct Search */}
          <div className="grid grid-cols-3 gap-2 items-end">
            <div>
              <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">Prefix</label>
              <input
                type="text"
                value={docPrefix}
                onChange={e => setDocPrefix(e.target.value)}
                className="w-full px-3 py-2 border border-[#c4c5d5] dark:border-[#444653] rounded-xl text-xs font-mono font-bold bg-[#f8f9fa] dark:bg-[#131b2e] text-center"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-[10px] font-bold uppercase text-[#565e74] mb-1">Document Number</label>
              <input
                type="text"
                value={docNumber}
                onChange={e => setDocNumber(e.target.value)}
                placeholder="e.g. 84919"
                className="w-full px-3 py-2 border border-[#c4c5d5] dark:border-[#444653] rounded-xl text-xs font-mono font-bold bg-white dark:bg-[#131b2e]"
              />
            </div>
          </div>

          {/* Recent Invoices Table */}
          <div>
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-[#565e74] dark:text-[#bec6e0] mb-2">
              Recent Transactions
            </h4>
            <div className="border border-[#c4c5d5] dark:border-[#444653] rounded-xl overflow-hidden divide-y divide-[#eceef0] dark:divide-[#2d3133]">
              {isLoading ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#565e74] dark:text-[#bec6e0]">
                  <RefreshCw size={14} className="animate-spin text-[#00288e]" />
                  <span>Loading recent transactions...</span>
                </div>
              ) : (
                documents.map(doc => {
                  const isSelected = selectedDoc === doc.docNo;
                  return (
                    <div
                      key={doc.docNo}
                      onClick={() => setSelectedDoc(doc.docNo)}
                      className={`p-3 flex items-center justify-between cursor-pointer transition ${
                        isSelected
                          ? "bg-[#dde1ff] dark:bg-[#1e40af]/30 font-bold"
                          : "hover:bg-[#f8f9fa] dark:hover:bg-[#191c1e]"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <FileText size={16} className="text-[#00288e] dark:text-[#a8b8ff]" />
                        <div>
                          <span className="font-mono text-xs">{doc.docNo}</span>
                          <div className="text-[11px] text-[#565e74] dark:text-[#bec6e0]">
                            {doc.customer} • {doc.time}
                          </div>
                        </div>
                      </div>

                      <div className="text-right flex items-center gap-2">
                        {docType === "BILL" && doc.invoiceId && onAmendTender && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onAmendTender({
                                invoice_id: doc.invoiceId,
                                invoice_no: doc.docNo,
                                payment_mode: doc.paymentMode || "CASH",
                                grand_total: doc.amount,
                                customer_name: doc.customer,
                              });
                              onClose();
                            }}
                            className="px-2 py-1 rounded border border-[#c4c5d5] bg-white hover:bg-slate-100 text-[10px] font-bold text-[#00288e] cursor-pointer"
                          >
                            Amend Tender
                          </button>
                        )}
                        <div>
                          <span className="font-mono font-bold text-xs">₹{doc.amount.toFixed(2)}</span>
                          <div className="text-[10px] text-[#565e74] dark:text-[#bec6e0]">
                            {docType === "TILL" ? doc.reason || "Till Slip" : `${doc.itemsCount} items`}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}

            </div>
          </div>

          {tillThermalSlip && (
            <pre className="p-3 rounded-xl bg-slate-900 text-emerald-300 font-mono text-[11px] leading-snug overflow-x-auto border border-slate-700">
              {tillThermalSlip.join("\n")}
            </pre>
          )}

        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#c4c5d5] dark:border-[#444653] bg-[#f8f9fa] dark:bg-[#131b2e] flex justify-between items-center shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 border border-[#c4c5d5] dark:border-[#444653] bg-white dark:bg-[#2d3133] rounded-xl text-xs font-bold hover:bg-[#eceef0] transition"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => handlePrint()}
            className="px-6 py-2 bg-[#00288e] hover:bg-[#1e40af] text-white rounded-xl text-xs font-bold transition flex items-center gap-1.5 shadow-sm"
          >
            <Printer size={15} />
            <span>Reprint Slip [Enter]</span>
          </button>
        </div>

      </div>
    </div>
  );
};

export default SmritiProPosReprintDlg;
