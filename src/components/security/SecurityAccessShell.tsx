/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.68.0
 * Created      : 2026-09-26
 * Modified     : 2026-10-03
 * Copyright    : (c) SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Source Module: Security & Access Management — Full-Page Shell (SMRITI Retail OS)
 *
 * REFACTOR NOTES (v6.45.2)
 * ─────────────────────────────────────────────────────────────────────────
 * Replaces the legacy SecManageDlg modal-in-tab anti-pattern with a native
 * full-page shell that matches the SMRITI Retail OS visual direction.
 *
 * UNCHANGED:
 *   - All authentication / permission logic in securityStore.ts
 *   - MenuAccessView.tsx (logic + API calls)
 *   - SecConfigView.tsx (logic + API calls)
 *   - All backend API contracts (/security/menu-access, /security/config,
 *     /users/, /roles/)
 *   - types.ts data models
 *
 * CHANGED (presentation only):
 *   - Dark navy grouped sidebar replacing the flat modal sidebar
 *   - Header with SMRITI shield icon matching reference design
 *   - Primary tab bar (Users | Roles & Groups | Menu Access | Data Access |
 *     Security Policies | Audit Log) inside the content area
 *   - UsersView, DataAccessView wired in; MenuAccessView reused
 */

import React, { useState, useEffect, useCallback } from "react";
import {
  Shield,
  Users,
  UserCheck,
  Layers,
  Database,
  ShieldCheck,
  FileText,
  Lock,
  Activity,
  UserCircle2,
  KeyRound,
  Settings,
  Star,
  CheckCircle2,
  AlertTriangle,
  X,
} from "lucide-react";
import { PageHeader } from "../ui/PageHeader.tsx";
import { SubNavTabs } from "../ui/SubNavTabs.tsx";
import { UsersView } from "./UsersView.tsx";
import { DataAccessView } from "./DataAccessView.tsx";
import { MenuAccessView } from "./MenuAccessView.tsx";
import { SecConfigView } from "./SecConfigView.tsx";
import { RolesGroupsView } from "./RolesGroupsView.tsx";
import { LockedUsersView } from "./LockedUsersView.tsx";
import { AuditLogView } from "./AuditLogView.tsx";
import { MyProfileView } from "./MyProfileView.tsx";
import { ChangePasswordView } from "./ChangePasswordView.tsx";
import { MenuShortcutsView } from "./MenuShortcutsView.tsx";
import { AdminMenuManagementModal } from "../AdminMenuMgmtDlg.tsx";
import { SecManageDlg } from "./SecManageDlg.tsx";

// ── Nav hierarchy matching reference design ───────────────────────────────

type SecuritySection =
  | "users"
  | "roles-groups"
  | "menu-access"
  | "data-access"
  | "security-policies"
  | "locked-users"
  | "audit-log"
  | "my-profile"
  | "change-password"
  | "menu-shortcuts"
  | "security-config";

interface NavGroup {
  heading: string;
  items: {
    id: SecuritySection;
    label: string;
    icon: React.ElementType;
  }[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: "Security & Access",
    items: [
      { id: "users",             label: "Users",             icon: Users },
      { id: "roles-groups",      label: "Roles & Groups",    icon: UserCheck },
      { id: "menu-access",       label: "Menu Access",       icon: Layers },
      { id: "data-access",       label: "Data Access",       icon: Database },
      { id: "security-policies", label: "Security Policies", icon: ShieldCheck },
    ],
  },
  {
    heading: "Security Operations",
    items: [
      { id: "locked-users", label: "Locked Users",          icon: Lock },
      { id: "audit-log",    label: "Activity / Audit Log",  icon: Activity },
    ],
  },
  {
    heading: "My Account",
    items: [
      { id: "my-profile",      label: "My Profile",      icon: UserCircle2 },
      { id: "change-password", label: "Change Password",  icon: KeyRound },
    ],
  },
  {
    heading: "Utilities",
    items: [
      { id: "menu-shortcuts",  label: "Menu Shortcuts",         icon: Star },
      { id: "security-config", label: "Security Configuration", icon: Settings },
    ],
  },
];

const PRIMARY_TABS: { id: SecuritySection; label: string; icon: React.ElementType }[] = [
  { id: "users",             label: "Users",             icon: Users },
  { id: "roles-groups",      label: "Roles & Groups",    icon: UserCheck },
  { id: "menu-access",       label: "Menu Access",       icon: Layers },
  { id: "data-access",       label: "Data Access",       icon: Database },
  { id: "security-policies", label: "Security Policies", icon: ShieldCheck },
  { id: "audit-log",         label: "Audit Log",         icon: FileText },
];

const SECTION_META: Record<SecuritySection, { title: string; sub: string }> = {
  "users":             { title: "Security & Access Management", sub: "Manage users, roles, menu access, data access and security policies." },
  "roles-groups":      { title: "Roles & Groups",               sub: "Define and manage security roles and user groups." },
  "menu-access":       { title: "Menu Access Control",          sub: "Configure menu and operation permissions by user, group or node." },
  "data-access":       { title: "Data Access Control",          sub: "Configure data level restrictions for users, groups and menu access." },
  "security-policies": { title: "Security Policies",            sub: "Password complexity, session timeouts and account lockout rules." },
  "locked-users":      { title: "Locked Users",                 sub: "Review and unlock operator accounts locked due to failed login attempts." },
  "audit-log":         { title: "Activity / Audit Log",         sub: "Track and review all system events, operator actions and security incidents." },
  "my-profile":        { title: "My Profile",                   sub: "View and update your personal profile and operator details." },
  "change-password":   { title: "Change Password",              sub: "Update your operator account password." },
  "menu-shortcuts":    { title: "Menu Shortcuts",               sub: "Configure and manage quick-access menu shortcuts." },
  "security-config":   { title: "Security Configuration",       sub: "Advanced security settings — housekeeping, retention and system parameters." },
};

// ── Props ─────────────────────────────────────────────────────────────────

interface SecurityAccessShellProps {
  initialSection?: SecuritySection;
  onNavigateAway?: () => void;
  currentUser?: { role: string; name: string };
}

interface ToastState {
  type: "success" | "error" | "warning";
  message: string;
}

// ── Stub for sections without a dedicated component yet ───────────────────

const ComingSoonView: React.FC<{ section: SecuritySection }> = ({ section }) => {
  const meta = SECTION_META[section];
  return (
    <div className="flex flex-col items-center justify-center h-full text-[#94a3b8] select-none py-24">
      <ShieldCheck size={40} className="mb-3 text-[#cbd5e1]" aria-hidden="true" />
      <div className="font-bold text-[#64748b] text-sm mb-1">{meta?.title}</div>
      <div className="text-xs text-center max-w-xs leading-relaxed text-[#94a3b8]">{meta?.sub}</div>
      <div className="mt-5 px-4 py-2 bg-[#f1f5f9] border border-[#e2e8f0] rounded-xl text-[11px] text-[#94a3b8] font-mono">
        Module available in next sprint
      </div>
    </div>
  );
};

// ── Shell ─────────────────────────────────────────────────────────────────

export const SecurityAccessShell: React.FC<SecurityAccessShellProps> = ({
  initialSection = "users",
  onNavigateAway,
}) => {
  const [activeSection, setActiveSection] = useState<SecuritySection>(initialSection);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [showAdminMenuModal, setShowAdminMenuModal] = useState<boolean>(false);
  const [showClassicSecDlg, setShowClassicSecDlg] = useState<boolean>(false);

  useEffect(() => { setActiveSection(initialSection); }, [initialSection]);

  const showToast = useCallback((n: { type: ToastState["type"]; message: string }) => {
    setToast(n);
    setTimeout(() => setToast(null), 3500);
  }, []);

  const meta = SECTION_META[activeSection];

  const renderContent = () => {
    switch (activeSection) {
      case "users":
        return <UsersView onNotification={showToast} />;
      case "roles-groups":
        return <RolesGroupsView onNotification={showToast} />;
      case "menu-access":
        return <MenuAccessView onClose={onNavigateAway ?? (() => {})} />;
      case "data-access":
        return <DataAccessView onNotification={showToast} />;
      case "security-policies":
      case "security-config":
        return <SecConfigView onClose={onNavigateAway ?? (() => {})} />;
      case "locked-users":
        return <LockedUsersView onNotification={showToast} />;
      case "audit-log":
        return <AuditLogView onNotification={showToast} />;
      case "my-profile":
        return <MyProfileView onNotification={showToast} />;
      case "change-password":
        return <ChangePasswordView onNotification={showToast} />;
      case "menu-shortcuts":
        return <MenuShortcutsView onNotification={showToast} />;
      default:
        return <ComingSoonView section={activeSection} />;
    }
  };

  return (
    <div className="w-full max-w-none flex flex-col h-full bg-[#f8fafc] font-sans overflow-hidden">
      <PageHeader
        icon={<Shield size={18} />}
        title={meta.title}
        subtitle={meta.sub}
        secondaryActions={[
          {
            id: "security-admin-menu-mgmt-btn",
            label: "Menu Registry",
            icon: <Settings size={14} />,
            onClick: () => setShowAdminMenuModal(true),
            title: "Configure Global Menu Registry & Navigation Nodes",
          },
          {
            id: "security-classic-dlg-btn",
            label: "Classic Dialog",
            icon: <Shield size={14} />,
            onClick: () => setShowClassicSecDlg(true),
            title: "Open Classic Security Management Dialog",
          },
        ]}
        rightSlot={
          toast ? (
            <div
              role="status"
              aria-live="polite"
              className={
                "flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border shrink-0 " +
                (toast.type === "success" ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : toast.type === "error" ? "bg-rose-50 border-rose-200 text-rose-700"
                  : "bg-amber-50 border-amber-200 text-amber-800")
              }
            >
              {toast.type === "success"
                ? <CheckCircle2 size={14} className="text-emerald-600 shrink-0" aria-hidden="true" />
                : <AlertTriangle size={14} className="text-rose-500 shrink-0" aria-hidden="true" />}
              <span className="max-w-xs truncate">{toast.message}</span>
              <button type="button" onClick={() => setToast(null)} aria-label="Dismiss notification" className="ml-1 opacity-60 hover:opacity-100 transition">
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          ) : undefined
        }
      />

      <SubNavTabs
        activeTabId={activeSection}
        onChange={(id) => setActiveSection(id as SecuritySection)}
        tabs={[
          ...PRIMARY_TABS.map((t) => ({
            id: t.id,
            label: t.label,
            icon: <t.icon size={13} />,
          })),
          { id: "locked-users", label: "Locked Users", icon: <Lock size={13} /> },
        ]}
        secondaryActions={[
          { id: "sec-my-profile", label: "My Profile", icon: <UserCircle2 size={13} />, onClick: () => setActiveSection("my-profile") },
          { id: "sec-change-pwd", label: "Change Password", icon: <KeyRound size={13} />, onClick: () => setActiveSection("change-password") },
          { id: "sec-shortcuts", label: "Menu Shortcuts", icon: <Star size={13} />, onClick: () => setActiveSection("menu-shortcuts") },
          { id: "sec-config", label: "Security Config", icon: <Settings size={13} />, onClick: () => setActiveSection("security-config") },
        ]}
      />

      <main className="w-full max-w-none flex-1 overflow-hidden" aria-label={meta.title}>
        {renderContent()}
      </main>

      {showAdminMenuModal && (
        <AdminMenuManagementModal
          isOpen={showAdminMenuModal}
          onClose={() => setShowAdminMenuModal(false)}
        />
      )}

      {showClassicSecDlg && (
        <SecManageDlg
          isOpen={showClassicSecDlg}
          onClose={() => setShowClassicSecDlg(false)}
        />
      )}
    </div>
  );
};

export default SecurityAccessShell;
