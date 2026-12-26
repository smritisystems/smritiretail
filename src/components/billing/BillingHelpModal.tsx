/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-24
 * Modified     : 2026-12-24
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Capability    : @SmritiCapability("SALES", "UNIFIED_CANONICAL_BILLING")
 */

import React, { useEffect, useMemo, useState } from "react";
import { BookOpen, HelpCircle, Keyboard, Search, Sliders, X } from "lucide-react";

export type BillingHelpSectionId =
  | "all"
  | "shortcuts"
  | "header"
  | "customer"
  | "entry"
  | "summary"
  | "parameters";

interface HelpTopic {
  id: Exclude<BillingHelpSectionId, "all" | "shortcuts">;
  title: string;
  subtitle: string;
  items: Array<{
    label: string;
    detail: string;
    badge?: string;
  }>;
}

export const BILLING_SHORTCUTS: Array<{ label: string; keys: string; segment: string }> = [
  { label: "Billing Workspace Focus / Menu", keys: "F1", segment: "Header" },
  { label: "Universal Lookup (Customer / SKU / Recall Lines / Bills)", keys: "F2", segment: "Contextual" },
  { label: "Focus Direct Entry Barcode / SKU", keys: "F11", segment: "Item Entry" },
  { label: "Focus Entry Qty / Selected Row Qty", keys: "F3", segment: "Item Entry" },
  { label: "Live Bill Totals Summary Overlay", keys: "F9", segment: "Bill Summary" },
  { label: "Bill Discount Amount Focus", keys: "Alt+D", segment: "Bill Summary" },
  { label: "Promotional Discounts Modal", keys: "F6", segment: "Bill Summary" },
  { label: "Exact Cash Quick Settlement (Param Gated)", keys: "F7", segment: "Bill Summary" },
  { label: "Tender Settlement & Save Modal", keys: "F8", segment: "Bill Summary" },
  { label: "Hold / Park Active Cart", keys: "F12", segment: "Header" },
  { label: "Recall Held / Suspended Bills", keys: "Ctrl+R", segment: "Header" },
  { label: "New / Void / Return / Blind Return / Reprint", keys: "Alt+1 / 2 / 3 / 5 / 6", segment: "Header" },
  { label: "Audited No-Sale Cash Drawer Kick", keys: "Ctrl+Shift+O", segment: "Till" },
  { label: "POS Hotkeys Guide / Print Invoice", keys: "Alt+H / Ctrl+P", segment: "Global" },
];

export const BILLING_HELP_TOPICS: HelpTopic[] = [
  {
    id: "header",
    title: "Segment 1 — Header, Hold & Return",
    subtitle: "Document actions, numbering prefix, bill parking, and returns",
    items: [
      { label: "New (Ctrl+N / Alt+1)", detail: "Clears current draft and starts a fresh invoice using the next server prefix sequence." },
      { label: "Hold (F12) & Recall (Ctrl+R)", detail: "Parks the current cart with a Hold Slip. In Recall, filter by slip/customer and press F2 to preview items inline before resuming." },
      { label: "Return (Alt+3)", detail: "Opens posted Sales Invoices browser so you can select an invoice for Sales Return / Credit Note." },
      { label: "Bill Prefix Edit", detail: "Opens store/terminal numbering series configuration for Tax Invoice vs Retail Receipt." },
    ],
  },
  {
    id: "customer",
    title: "Segment 2 — Customer, Channel & Salesperson",
    subtitle: "Walk-in retail vs B2B credit, Modern Trade stores, and staff assignment",
    items: [
      { label: "Customer (F2 Browse)", detail: "Leave blank or use Walk-in for counter Cash bills; pick a registered party for B2B Credit or customer price groups." },
      { label: "Sales Channel", detail: "POS Retail applies GST Inclusive rates. Modern Trade requires selecting Delivery Location / Store Code before settlement." },
      { label: "Salesperson Rules", detail: "Driven by AcceptSalemanInBill, ActivateItemwiseSalesman (0=Bill, 1=Item, 2=Both), and SMSelectionCompulsary (Required check)." },
    ],
  },
  {
    id: "entry",
    title: "Segment 3 — F11 Item Entry, LSQ & Pinned Tags",
    subtitle: "Fast barcode scan, 2-way discount calculation, stock CBQ, and LSQ",
    items: [
      { label: "Barcode / SKU (F11 / F2)", detail: "Type or scan barcode/SKU and press Enter to add, or press F2 to browse SKU + available stock." },
      { label: "2-Way Discount (% <-> ₹)", detail: "Enter Disc % (up to 4 decimals) OR Disc ₹ — the paired box auto-calculates in real time." },
      { label: "Pinned Tags (STYLE / CBQ / LSQ)", detail: "Shows STYLE, BRAND, SIZE, CBQ (available stock), and LSQ (if > 1) cleanly below the grid. Toggle via toolbar Item Tags." },
      { label: "LSQ & Duplicate Scan Rules", detail: "ApplyLSQinBill enforces multiples of item Least Saleable Qty. ClubDupInBill toggles merging vs separate rows." },
    ],
  },
  {
    id: "summary",
    title: "Segment 4 — Bill Summary, GST & Settlement",
    subtitle: "Bill discounts, inline GST slab breakup, Exact Cash (F7), and Split Tender (F8)",
    items: [
      { label: "Bill Discount (Alt+D / F6)", detail: "Synced % and ₹ inputs on Gross Value, or click F6 Promos to apply store-approved promotional offers." },
      { label: "Inline GST Breakup", detail: "Displays CGST + SGST (split) or IGST, tax inclusivity status (TAX=Inc. / TAX=Exc.), and per-slab tax totals." },
      { label: "Exact Cash (F7) & Settle (F8)", detail: "F7 posts full Cash settlement in one keystroke; F8 opens Cash denominations and multi-tender split (default tender per DefaultPayModeInBilling)." },
    ],
  },
  {
    id: "parameters",
    title: "Segment 5 — Negative Billing & Store Parameters",
    subtitle: "Retail POS policy switches configurable in System Parameters Studio",
    items: [
      {
        label: "ItemStockCheckInBill & StockOutActionInBill",
        badge: "Negative Stock",
        detail: "True checks stock: Mode 1 = Allow Billing With Warning, Mode 2 = Disallow at Item Entry, Mode 3 = Stop Bill Update (block at Save). Set ItemStockCheckInBill = False to bypass check.",
      },
      {
        label: "ClubDupInBill / AllowRateAlterInBill / ApplyLSQinBill",
        badge: "Item Entry",
        detail: "Controls merging duplicate SKU scans, locking vs unlocking unit Rate overrides, and enforcing Least Saleable Quantity multiples.",
      },
      {
        label: "AcceptSalemanInBill / ActivateItemwiseSalesman / SMSelectionCompulsary",
        badge: "Salesman",
        detail: "Shows/hides Bill & Item salesperson pickers and optionally blocks invoice save when unassigned.",
      },
      {
        label: "DefaultPayModeInBilling & ShowAllDiscounts",
        badge: "Settlement & Disc",
        detail: "Sets default non-credit tender in Settlement modal (1=Cash, 2=Credit Card, 3=Debit Card, etc.) and toggles item/bill discount inputs.",
      },
    ],
  },
];

interface BillingHelpModalProps {
  isOpen: boolean;
  initialSection?: BillingHelpSectionId;
  onClose: () => void;
}

export const BillingHelpModal: React.FC<BillingHelpModalProps> = ({
  isOpen,
  initialSection = "all",
  onClose,
}) => {
  const [activeSection, setActiveSection] = useState<BillingHelpSectionId>(initialSection);
  const [searchQuery, setSearchQuery] = useState<string>("");

  useEffect(() => {
    if (isOpen) {
      setActiveSection(initialSection);
      setSearchQuery("");
    }
  }, [isOpen, initialSection]);

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen, onClose]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredShortcuts = useMemo(() => {
    if (activeSection !== "all" && activeSection !== "shortcuts" && !normalizedQuery) return [];
    if (!normalizedQuery) return BILLING_SHORTCUTS;
    return BILLING_SHORTCUTS.filter((s) =>
      `${s.label} ${s.keys} ${s.segment}`.toLowerCase().includes(normalizedQuery),
    );
  }, [activeSection, normalizedQuery]);

  const filteredTopics = useMemo(() => {
    return BILLING_HELP_TOPICS.filter((topic) => {
      if (activeSection !== "all" && activeSection !== "shortcuts" && topic.id !== activeSection && !normalizedQuery) {
        return false;
      }
      if (!normalizedQuery) {
        return activeSection === "all" || topic.id === activeSection;
      }
      const topicMatch = `${topic.title} ${topic.subtitle}`.toLowerCase().includes(normalizedQuery);
      const itemMatch = topic.items.some((it) =>
        `${it.label} ${it.detail} ${it.badge || ""}`.toLowerCase().includes(normalizedQuery),
      );
      return topicMatch || itemMatch;
    }).map((topic) => {
      if (!normalizedQuery) return topic;
      const matchesHeader = `${topic.title} ${topic.subtitle}`.toLowerCase().includes(normalizedQuery);
      if (matchesHeader) return topic;
      return {
        ...topic,
        items: topic.items.filter((it) =>
          `${it.label} ${it.detail} ${it.badge || ""}`.toLowerCase().includes(normalizedQuery),
        ),
      };
    });
  }, [activeSection, normalizedQuery]);

  if (!isOpen) return null;

  const tabs: Array<{ id: BillingHelpSectionId; label: string }> = [
    { id: "all", label: "All Segments" },
    { id: "shortcuts", label: "Shortcuts" },
    { id: "header", label: "Header & Hold" },
    { id: "customer", label: "Customer & Staff" },
    { id: "entry", label: "F11 Entry & LSQ" },
    { id: "summary", label: "Summary & GST" },
    { id: "parameters", label: "Store Parameters" },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="SMRITI Billing Workspace Help and Shortcuts"
      data-testid="billing-help-modal"
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div className="bg-white dark:bg-[#191c1e] text-[#191c1e] dark:text-[#eff1f3] rounded-2xl shadow-2xl border border-[#c4c5d5] dark:border-[#444653] max-w-3xl w-full max-h-[88vh] flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-700 shrink-0">
          <div className="flex items-center gap-2.5">
            <BookOpen size={18} className="text-[#00288e] dark:text-[#a8b8ff]" />
            <div>
              <h3 className="font-bold text-sm">SMRITI Billing Workspace Shortcuts &amp; User Guide</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Segment-by-segment guide, keyboard hotkeys, and Store Policy parameter behavior
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <X size={16} />
          </button>
        </div>

        {/* Search + Segment Filter Pills */}
        <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 space-y-2.5 shrink-0">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search help (e.g. negative stock, LSQ, F7, salesman, Hold, GST, Rate)..."
              data-testid="billing-help-search"
              className="w-full h-9 pl-8 pr-3 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSection(tab.id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition cursor-pointer ${
                  activeSection === tab.id
                    ? "bg-[#00288e] text-white shadow-2xs"
                    : "bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {filteredShortcuts.length > 0 && (
            <section>
              <div className="flex items-center gap-1.5 font-bold text-slate-800 dark:text-slate-100 mb-2">
                <Keyboard size={14} className="text-blue-600" />
                <span>Keyboard Shortcuts</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {filteredShortcuts.map((shortcut) => (
                  <div
                    key={shortcut.keys}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#f3f4f5] dark:bg-[#25292e]"
                  >
                    <span className="text-slate-700 dark:text-slate-200">{shortcut.label}</span>
                    <kbd className="px-2 py-0.5 rounded bg-white dark:bg-black/40 font-mono font-bold shadow-2xs shrink-0">
                      {shortcut.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </section>
          )}

          {filteredTopics.map((topic) => (
            <section
              key={topic.id}
              className="rounded-xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/50 dark:bg-slate-900/30 p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-xs text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                    {topic.id === "parameters" ? (
                      <Sliders size={13} className="text-indigo-600 dark:text-indigo-400" />
                    ) : (
                      <HelpCircle size={13} className="text-blue-600 dark:text-blue-400" />
                    )}
                    <span>{topic.title}</span>
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{topic.subtitle}</p>
                </div>
              </div>
              <div className="grid grid-cols-1 gap-2">
                {topic.items.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-lg bg-white dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">{item.label}</span>
                      {item.badge && (
                        <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold">
                          {item.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          ))}

          {filteredShortcuts.length === 0 && filteredTopics.length === 0 && (
            <div className="py-10 text-center text-slate-500 dark:text-slate-400">
              No matching help section found for &ldquo;{searchQuery}&rdquo;. Try searching &ldquo;stock&rdquo;, &ldquo;LSQ&rdquo;, &ldquo;Hold&rdquo;, or &ldquo;GST&rdquo;.
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-2.5 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
          <span>Full printable guide: docs/user_guide/POS_BILLING_HELP.md</span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 bg-[#00288e] text-white rounded-lg text-xs font-bold shadow-xs hover:bg-[#002075] transition cursor-pointer"
          >
            Close (Esc)
          </button>
        </div>
      </div>
    </div>
  );
};
