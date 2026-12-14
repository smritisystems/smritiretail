/**
 * Project      : SMRITI Retail OS
 * Repository   : SMRITIRetailNX
 * Organization : AITDL NETWORKS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.33
 * Created      : 2026-07-10
 * Modified     : 2026-12-14
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: MOD-11 Report Share Modal
 * @SmritiCapability({ entity: "report", capability: "report.prepared_service", role: "ADAPTER", canonicalOwner: "src/components/ReportDesignerTab.tsx" })
 */

import React from "react";
import { motion, AnimatePresence } from "motion/react";
import { Share2, ShieldAlert, X } from "lucide-react";

export interface ReportShareModalProps {
  showShareModal: boolean;
  setShowShareModal: (v: boolean) => void;
  shareType: "Email" | "WhatsApp";
  setShareType: (t: "Email" | "WhatsApp") => void;
  shareForm: { email: string; phone: string; subject: string; message: string };
  setShareForm: React.Dispatch<React.SetStateAction<{ email: string; phone: string; subject: string; message: string }>>;
  handleShareReport: (e: React.FormEvent) => void;
  selectedReport: any;
  activeRole: string;
}

export const ReportShareModal: React.FC<ReportShareModalProps> = ({
  showShareModal,
  setShowShareModal,
  shareType,
  setShareType,
  shareForm,
  setShareForm,
  handleShareReport,
  selectedReport,
  activeRole,
}) => {
  return (
    <AnimatePresence>
        {showShareModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm" onClick={() => setShowShareModal(false)}></div>
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-theme-surface-1 border border-theme-divider rounded-2xl w-full max-w-md shadow-2xl overflow-hidden relative z-50 font-sans"
            >
              <div className="p-5 border-b border-theme-divider flex items-center justify-between bg-theme-surface-2">
                <div className="flex items-center gap-2">
                  <Share2 size={16} className="text-violet-400" />
                  <h4 className="font-bold text-theme-body text-sm">Direct Report Dispatcher</h4>
                </div>
                <button onClick={() => setShowShareModal(false)} className="text-theme-muted hover:text-white">
                  <X size={16} />
                </button>
              </div>

              <form onSubmit={handleShareReport} className="p-5 space-y-4 text-xs">
                {activeRole === "Cashier" && (
                  <div className="p-3.5 bg-rose-500/10 border border-rose-500/20 text-rose-400 rounded-xl flex items-start gap-2.5">
                    <ShieldAlert size={16} className="shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">Access Restrained (Rule 10)</div>
                      <p className="text-[10px] mt-0.5">Cashiers are blocked from external email or social sharing of reports.</p>
                    </div>
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-theme-muted font-bold block uppercase">Active Report</label>
                  <input
                    type="text"
                    readOnly
                    value={selectedReport?.title || ""}
                    className="w-full bg-theme-surface-3 border border-theme-divider rounded-lg px-3 py-2 text-theme-muted cursor-not-allowed"
                  />
                </div>

                <div className="flex items-center gap-2 bg-theme-surface-2 p-1 rounded-xl border border-theme-divider">
                  <button
                    type="button"
                    onClick={() => setShareType("Email")}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      shareType === "Email" ? "bg-blue-600 text-white" : "text-theme-muted hover:text-white"
                    }`}
                  >
                    Dispatch Email
                  </button>
                  <button
                    type="button"
                    onClick={() => setShareType("WhatsApp")}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition-all ${
                      shareType === "WhatsApp" ? "bg-emerald-600 text-white" : "text-theme-muted hover:text-white"
                    }`}
                  >
                    WhatsApp Message
                  </button>
                </div>

                {shareType === "Email" ? (
                  <div className="space-y-3">
                    <div className="space-y-1">
                      <label className="text-theme-muted font-bold block uppercase">Recipient Email</label>
                      <input
                        type="email"
                        required
                        value={shareForm.email}
                        onChange={(e) => setShareForm({...shareForm, email: e.target.value})}
                        placeholder="auditor@smritibooks.com"
                        className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-theme-body focus:outline-none focus:border-blue-500"
                        disabled={activeRole === "Cashier"}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-theme-muted font-bold block uppercase">Subject Line</label>
                      <input
                        type="text"
                        required
                        value={shareForm.subject}
                        onChange={(e) => setShareForm({...shareForm, subject: e.target.value})}
                        className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-theme-body focus:outline-none focus:border-blue-500"
                        disabled={activeRole === "Cashier"}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1">
                    <label className="text-theme-muted font-bold block uppercase">Recipient WhatsApp Phone (with Country Code)</label>
                    <input
                      type="tel"
                      required
                      value={shareForm.phone}
                      onChange={(e) => setShareForm({...shareForm, phone: e.target.value})}
                      placeholder="919876543210"
                      className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-theme-body focus:outline-none focus:border-blue-500"
                      disabled={activeRole === "Cashier"}
                    />
                  </div>
                )}

                <div className="space-y-1">
                  <label className="text-theme-muted font-bold block uppercase">Message Body</label>
                  <textarea
                    rows={3}
                    value={shareForm.message}
                    onChange={(e) => setShareForm({...shareForm, message: e.target.value})}
                    className="w-full bg-theme-surface-2 border border-theme-divider rounded-lg px-3 py-2 text-theme-body focus:outline-none focus:border-blue-500 resize-none"
                    disabled={activeRole === "Cashier"}
                  />
                </div>

                <div className="pt-4 flex items-center justify-end gap-2.5 border-t border-theme-divider">
                  <button
                    type="button"
                    onClick={() => setShowShareModal(false)}
                    className="px-4 py-2 bg-theme-surface-2 border border-theme-divider rounded-lg font-bold text-theme-muted hover:text-white transition-colors"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={activeRole === "Cashier"}
                    className={`px-5 py-2 rounded-lg font-bold shadow-lg transition-all ${
                      shareType === "Email"
                        ? "bg-blue-600 hover:bg-blue-700 shadow-blue-500/10"
                        : "bg-emerald-600 hover:bg-emerald-700 shadow-emerald-500/10"
                    } text-white disabled:bg-slate-800 disabled:text-theme-muted`}
                  >
                    Dispatch Now
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
  );
};
