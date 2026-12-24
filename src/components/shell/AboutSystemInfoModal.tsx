/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.3.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Setup Modal — Non-Essential Static Metadata (Version, Serial, License Edition)
 * Capability    : @SmritiCapability("SYSTEM", "ABOUT_SYSTEM_INFO")
 */

import React, { useEffect, useState } from "react";
import { Info, Monitor, Shield, Tag, X } from "lucide-react";
import {
  APP_BUILD_NAME,
  APP_RELEASE_STAGE,
  APP_VERSION,
} from "../../config/version.ts";
import { apiFetchV1, getTenantCompanyContext, hasAuthSession } from "../../lib/apiFetchV1.ts";
import { getOrCreateDeviceId } from "../../layout_engine/shellLayout.ts";

interface AboutSystemInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenFullReference?: () => void;
  userName?: string;
  userRole?: string;
}

export const AboutSystemInfoModal: React.FC<AboutSystemInfoModalProps> = ({
  isOpen,
  onClose,
  onOpenFullReference,
  userName,
  userRole,
}) => {
  const [serverMeta, setServerMeta] = useState<any>(null);

  useEffect(() => {
    if (!isOpen) return;
    let mounted = true;
    if (hasAuthSession()) {
      apiFetchV1("/metadata")
        .then((data) => {
          if (mounted) setServerMeta(data);
        })
        .catch(() => {
          if (mounted) setServerMeta(null);
        });
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => {
      mounted = false;
      window.removeEventListener("keydown", handleEsc);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const tenant = typeof window !== "undefined" ? getTenantCompanyContext() : { companyName: "", companyCode: "", branchName: "", branchCode: "" };
  const terminalId = (typeof window !== "undefined" && (localStorage.getItem("smriti_terminal_id") || localStorage.getItem("smriti_branch_code"))) || getOrCreateDeviceId();
  const serialNo = serverMeta?.serial_no || serverMeta?.license?.serial_no || terminalId.toUpperCase();
  const edition = serverMeta?.edition || serverMeta?.license?.edition || "Enterprise Retail Edition";
  const siteId = (typeof window !== "undefined" && localStorage.getItem("smriti_company_code")) || tenant.companyCode || "A01";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="About SMRITI System Information"
      data-testid="about-system-info-modal"
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100">
        <div className="flex items-center justify-between px-5 py-4 bg-[#0f2b63] text-white border-b border-white/15">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-white text-[#0f2b63] font-black text-sm flex items-center justify-center">
              S
            </div>
            <div>
              <h2 className="text-sm font-bold tracking-wide">{APP_BUILD_NAME} — About &amp; System Info</h2>
              <p className="text-[11px] text-blue-100">Version, License Edition, Serial Number &amp; Environment Details</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close system info"
            className="p-1.5 rounded-lg hover:bg-white/15 text-white/85 hover:text-white cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-2.5">
            <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider text-[11px]">
              <Tag size={14} className="text-blue-600 dark:text-blue-400" />
              <span>Version Information</span>
            </div>
            <dl className="space-y-1.5">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Application</dt>
                <dd className="font-semibold text-right">{APP_BUILD_NAME}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Release Version</dt>
                <dd className="font-mono font-bold text-blue-700 dark:text-blue-300">{APP_VERSION}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Stage</dt>
                <dd className="font-semibold">{APP_RELEASE_STAGE}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Architecture</dt>
                <dd className="font-semibold">{serverMeta?.architecture || "FastAPI + PostgreSQL + React"}</dd>
              </div>
            </dl>
          </section>

          <section className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-2.5">
            <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider text-[11px]">
              <Shield size={14} className="text-emerald-600 dark:text-emerald-400" />
              <span>Edition &amp; License</span>
            </div>
            <dl className="space-y-1.5">
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Serial Number</dt>
                <dd className="font-mono font-semibold text-right truncate max-w-[170px]" title={serialNo}>{serialNo}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Edition</dt>
                <dd className="font-semibold text-right">{edition}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">Site / Tenant Code</dt>
                <dd className="font-mono font-semibold">{siteId}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-slate-500 dark:text-slate-400">License</dt>
                <dd className="font-semibold text-right">Proprietary Commercial</dd>
              </div>
            </dl>
          </section>

          <section className="md:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/50 p-4 space-y-2">
            <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-100 uppercase tracking-wider text-[11px]">
              <Monitor size={14} className="text-indigo-600 dark:text-indigo-400" />
              <span>Terminal &amp; Session</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2">
                <div className="text-[10px] uppercase text-slate-400">Signed-In User</div>
                <div className="font-semibold truncate">{userName || "Account"} ({userRole || "User"})</div>
              </div>
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2">
                <div className="text-[10px] uppercase text-slate-400">Company / Branch</div>
                <div className="font-semibold truncate">{tenant.companyName || "Active Company"}</div>
              </div>
              <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-3 py-2">
                <div className="text-[10px] uppercase text-slate-400">Terminal ID</div>
                <div className="font-mono font-semibold truncate">{terminalId}</div>
              </div>
            </div>
          </section>
        </div>

        <div className="flex items-center justify-between px-5 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs">
          <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
            <Info size={14} />
            <span>© SMRITIBooks.com · Retail OS</span>
          </div>
          <div className="flex items-center gap-2">
            {onOpenFullReference && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullReference();
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Open Full Reference Desk
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 rounded-lg bg-[#0f2b63] hover:bg-[#173d88] text-white font-semibold cursor-pointer"
            >
              Close (Esc)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
