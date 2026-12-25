/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.70.55
 * Created      : 2026-09-11
 * Modified     : 2026-10-15
 * Copyright    : © SMRITIBooks.com. All Rights Reserved>
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Source Module: Staff 360 Workspace & HR User Governance
 *
 * Changelog v6.70.55 (2026-10-15):
 *   - Added onNavigate callback support to route to Muster Roll & Wages workspace.
 *   - Added direct quick links in Staff 360 header toolbar and Attendance tab.
 * Changelog v6.70.54 (2026-10-12):
 *   - Sanitized payment and KYC payload with null fallbacks to prevent backend validation failure.
 *   - Added in-form user-facing editError alert banner for clear human-readable error reporting.
 *   - Reset editError state on mode transitions and tab switches.
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertCircle,
  BadgeCheck,
  Building2,
  CalendarDays,
  Camera,
  CheckCircle2,
  CircleUserRound,
  ClipboardCheck,
  Clock3,
  Eye,
  EyeOff,
  FileText,
  Heart,
  KeyRound,
  Landmark,
  MapPin,
  Plus,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  UserRound,
  Users,
  WalletCards,
  X,
  XCircle,
} from "lucide-react";
import { apiFetchV1 } from "../../lib/apiFetchV1.ts";
import { toFriendlyError } from "../../utils/userMessages.ts";
import { User } from "../../types.ts";
import { withCapability } from "../../types/architecture.ts";
import { collectCustomerOptions } from "./staffCustomerLoader";
import StaffPrintModal from "./StaffPrintModal.tsx";
import { CommissionStudioModal } from "../hr/CommissionStudioModal.tsx";
import { EmployeeAttendanceModal } from "../hr/EmployeeAttendanceModal.tsx";
import { FloorSalespeopleModal } from "./FloorSalespeopleModal.tsx";
import { dateAfter, validateReassignment } from "./staffPlacementHelpers.ts";

export interface StaffMasterWsProps {
  currentUser?: { role: string; name: string } | null;
  onNotification?: (title: string, message: string, type: "success" | "error" | "info" | "warning") => void;
  onNavigate?: (moduleId: string) => void;
}

type StaffTab = "overview" | "identity" | "employment" | "bank" | "attendance" | "leave" | "access" | "assignments" | "compensation" | "sessions" | "activity" | "lifecycle";

const STAFF_TABS: Array<{ id: StaffTab; label: string; icon: React.ReactNode }> = [
  { id: "overview", label: "Overview", icon: <CircleUserRound size={14} /> },
  { id: "identity", label: "Identity", icon: <UserRound size={14} /> },
  { id: "employment", label: "Employment", icon: <Building2 size={14} /> },
  { id: "bank", label: "Bank & KYC", icon: <Landmark size={14} /> },
  { id: "attendance", label: "Attendance", icon: <CalendarDays size={14} /> },
  { id: "leave", label: "Leave", icon: <ClipboardCheck size={14} /> },
  { id: "access", label: "Roles & Permissions", icon: <ShieldCheck size={14} /> },
  { id: "assignments", label: "Assignments", icon: <MapPin size={14} /> },
  { id: "compensation", label: "Compensation", icon: <WalletCards size={14} /> },
  { id: "sessions", label: "Sessions", icon: <KeyRound size={14} /> },
  { id: "activity", label: "Activity & Audit", icon: <Activity size={14} /> },
  { id: "lifecycle", label: "Lifecycle", icon: <Clock3 size={14} /> },
];

export const DEFAULT_PHOTO_MAX_DIM = 500;
export const DEFAULT_PHOTO_QUALITY = 0.85;

export const STANDARD_STAFF_DEPARTMENTS = [
  "Sales", "Accounts", "Inventory", "Management", "Operations",
  "Billing", "Customer Service", "Security", "IT", "HR"
];

export const STANDARD_STAFF_DESIGNATIONS = [
  "Sales Executive", "Cashier", "Store Manager", "Assistant Store Manager",
  "Accountant", "Inventory Supervisor", "Security Officer", "Floor Supervisor",
  "Brand Promoter", "Stock Associate"
];

const STORE_ROLE_OPTIONS = ["Sales Executive", "Store Manager", "Cashier", "Brand Promoter", "Visual Merchandiser", "Stock Associate", "Security" ];

export const SYSTEM_CORE_ROLES: Array<{ value: string; label: string }> = [
  { value: "SYSADMIN", label: "SYSADMIN" },
  { value: "ADMIN", label: "ADMIN" },
  { value: "STORE_MANAGER", label: "STORE MANAGER" },
  { value: "BRANCH_ADMIN", label: "BRANCH ADMIN" },
  { value: "MANAGER", label: "MANAGER" },
  { value: "INVENTORY_MANAGER", label: "INVENTORY MANAGER" },
  { value: "PURCHASE_EXECUTIVE", label: "PURCHASE EXECUTIVE" },
  { value: "SALES_EXECUTIVE", label: "SALES EXECUTIVE" },
  { value: "CASHIER", label: "CASHIER" },
  { value: "ACCOUNTANT", label: "ACCOUNTANT" },
  { value: "AUDITOR", label: "AUDITOR" },
  { value: "HR_EXECUTIVE", label: "HR EXECUTIVE" },
  { value: "REPORT_USER", label: "REPORT USER" },
  { value: "VIEWER", label: "VIEWER" },
];

const emptyStaff: User = {
  id: "", userId: "", employeeId: "", username: "", passwordHash: "", role: "CASHIER", status: "Active",
  photo: "", fullName: "", displayName: "", employeeCode: "", gender: "", dateOfBirth: "", mobile: "",
  email: "", emergencyContact: "", address: "", city: "", state: "", country: "India", pinCode: "",
  department: "", designation: "", branch: "", dateOfJoining: "", reportingManager: "", employmentType: "Permanent",
  allowedBranches: [], preferences: { theme: "dark", language: "English", timeZone: "Asia/Kolkata" }, notificationSettings: { salaryCredit: true, commissionEarned: true, targetAchievement: true, travelClaimApproval: true, leaveApproval: true, attendanceAlerts: true, holidayWeeklyOff: true, birthdayAnniversary: true, policyAnnouncements: true },
  payment: {
    frequency: "Monthly",
    paymentMode: "Bank Transfer",
    bankName: "",
    accountNumber: "",
    ifscCode: "",
    branchName: "",
    accountType: "Savings",
    nameAsPerBank: "",
    bankDetails: "",
    upi: "",
    salaryEffectiveFrom: "",
    commissionEffectiveFrom: "",
    panNumber: "",
    aadhaarNumber: "",
    providentFundUan: "",
    esicNumber: "",
    bloodGroup: "",
    fatherSpouseName: "",
    maritalStatus: "",
    emergencyContactRelation: "",
    permanentAddress: "",
  },
};

const displayValue = (value: unknown, fallback = "Not provided") => value === undefined || value === null || value === "" ? fallback : String(value);

const storeCode = (location: { store_code?: string; storeCode?: string }) => location.store_code || location.storeCode || "Store code unavailable";
const storeName = (location: { location_name?: string; locationName?: string }) => location.location_name || location.locationName || "Store name unavailable";
const storeLabel = (location: { store_code?: string; storeCode?: string; location_name?: string; locationName?: string }) => `${storeCode(location)} · ${storeName(location)}`;

const maskAccountNumber = (val?: string | null) => {
  if (!val) return "Not provided";
  const clean = String(val).trim();
  if (clean.length <= 4) return clean;
  return `•••• •••• ${clean.slice(-4)}`;
};

const maskAadhaarNumber = (val?: string | null) => {
  if (!val) return "Not provided";
  const clean = String(val).replace(/\s+/g, "");
  if (clean.length <= 4) return clean;
  return `•••• •••• ${clean.slice(-4)}`;
};

const StaffMasterWsBase: React.FC<StaffMasterWsProps> = ({ currentUser, onNotification, onNavigate }) => {
  const [staff, setStaff] = useState<User[]>([]);
  const [selectedId, setSelectedId] = useState<string>("");
  const [selected, setSelected] = useState<User>(emptyStaff);
  const [activeTab, setActiveTab] = useState<StaffTab>("overview");
  const [search, setSearch] = useState("");
  const [showDirectory, setShowDirectory] = useState(true);
  const [showPrint, setShowPrint] = useState(false);
  const [showCommissionModal, setShowCommissionModal] = useState(false);
  const [showAttendanceModal, setShowAttendanceModal] = useState(false);
  const [showFloorSalesModal, setShowFloorSalesModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [activeEditSubTab, setActiveEditSubTab] = useState<"general" | "bank" | "kyc">("general");
  const [showMaskedAccount, setShowMaskedAccount] = useState(true);
  const [showMaskedAadhaar, setShowMaskedAadhaar] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const photoFileInputRef = useRef<HTMLInputElement>(null);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [editDraft, setEditDraft] = useState({
    fullName: "",
    displayName: "",
    department: "",
    designation: "",
    branch: "",
    status: "Active",
    role: "CASHIER",
    allowInBilling: true,
    accountExpiresAt: "",
    photo: "",
    bankName: "",
    accountNumber: "",
    ifscCode: "",
    branchName: "",
    accountType: "Savings",
    nameAsPerBank: "",
    paymentMode: "Bank Transfer",
    upi: "",
    panNumber: "",
    aadhaarNumber: "",
    providentFundUan: "",
    esicNumber: "",
    bloodGroup: "",
    fatherSpouseName: "",
    maritalStatus: "Single",
    emergencyContactRelation: "",
    permanentAddress: "",
  });
  const [showNew, setShowNew] = useState(false);
  const [creatingStaff, setCreatingStaff] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [newStaff, setNewStaff] = useState({ fullName: "", username: "", email: "", password: "", role: "CASHIER" });
  const [attendance, setAttendance] = useState<Array<{ id: string; attendance_date: string; status: string; check_in_at?: string; check_out_at?: string; register_source?: string; device_source?: string; correction_status?: string }>>([]);
  const [attendanceFrom, setAttendanceFrom] = useState("");
  const [attendanceTo, setAttendanceTo] = useState("");
  const [attendanceSummary, setAttendanceSummary] = useState<{
    total_days: number;
    present_days: number;
    late_days: number;
    half_days: number;
    absent_days: number;
    leave_days: number;
    holiday_days: number;
    total_hours_worked: number;
    avg_daily_hours: number;
  } | null>(null);
  const [todayPunching, setTodayPunching] = useState(false);
  const [leaveRequests, setLeaveRequests] = useState<Array<{ id: string; leave_type: string; start_date: string; end_date: string; total_days: number; status: string; reason?: string }>>([]);
  const [placements, setPlacements] = useState<Array<{ id: string; placement_type: string; host_store_code?: string; host_store_name?: string; host_customer_id?: string; internal_branch_id?: string; internal_branch_code?: string; internal_branch_name?: string; internal_store_code?: string; internal_store_name?: string; role_at_location?: string; stock_model: string; effective_from: string; effective_to?: string; status: string }>>([]);
  const [hrLoading, setHrLoading] = useState(false);
  const [showReassign, setShowReassign] = useState(false);
  const [reassignSaving, setReassignSaving] = useState(false);
  const [reassignRoleMode, setReassignRoleMode] = useState("Sales Executive");
  const [reassignDraft, setReassignDraft] = useState({ placementType: "THIRD_PARTY_STORE", internalBranchId: "", internalStoreId: "", hostCustomerId: "", hostDeliveryLocationId: "", roleAtLocation: "", stockModel: "OUTRIGHT_SALE", effectiveFrom: new Date().toISOString().slice(0, 10) });
  const [showAssign, setShowAssign] = useState(false);
  const [assignSaving, setAssignSaving] = useState(false);
  const [assignRoleMode, setAssignRoleMode] = useState("Sales Executive");
  const [customers, setCustomers] = useState<Array<{ id: string; name: string }>>([]);
  const [locations, setLocations] = useState<Array<{ id: string; store_code?: string; storeCode?: string; location_name?: string; locationName?: string; address_line1?: string; city?: string; state?: string; pincode?: string }>>([]);
  const [assignDraft, setAssignDraft] = useState({ placementType: "THIRD_PARTY_STORE", internalBranchId: "", internalStoreId: "", customerId: "", locationId: "", roleAtLocation: "", effectiveFrom: new Date().toISOString().slice(0, 10) });
  const [branches, setBranches] = useState<Array<{ id: string; code?: string; name?: string }>>([]);
  const [stores, setStores] = useState<Array<{ id: string; code?: string; name?: string; branch_id?: string }>>([]);

  const loadStaff = async () => {
    setLoading(true);
    try {
      const response = await apiFetchV1<{ users?: User[] }>("/staff/directory");
      const rows = Array.isArray(response) ? response : response?.users || [];
      setStaff(rows);
      if (!selectedId && rows[0]?.id) setSelectedId(rows[0].id);
    } catch (error: any) {
      onNotification?.("Staff Load Error", toFriendlyError(error, "We couldn't load staff records right now."), "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadStaff(); }, []);

  useEffect(() => {
    if (!selectedId) return;
    setDetailLoading(true);
    apiFetchV1<User>(`/staff/directory/${selectedId}`)
      .then((user) => {
        setSelected(user);
        const p = user.payment;
        setEditDraft({
          fullName: user.fullName || "",
          displayName: user.displayName || "",
          department: user.department || "",
          designation: user.designation || "",
          branch: user.branch || "",
          status: user.status || "Active",
          role: user.role || "CASHIER",
          allowInBilling: user.allowInBilling ?? true,
          accountExpiresAt: user.accountExpiresAt ? String(user.accountExpiresAt).slice(0, 10) : "",
          photo: user.photo || "",
          bankName: p?.bankName || "",
          accountNumber: p?.accountNumber || "",
          ifscCode: p?.ifscCode || "",
          branchName: p?.branchName || "",
          accountType: p?.accountType || "Savings",
          nameAsPerBank: p?.nameAsPerBank || "",
          paymentMode: p?.paymentMode || "Bank Transfer",
          upi: p?.upi || "",
          panNumber: p?.panNumber || "",
          aadhaarNumber: p?.aadhaarNumber || "",
          providentFundUan: p?.providentFundUan || "",
          esicNumber: p?.esicNumber || "",
          bloodGroup: p?.bloodGroup || "",
          fatherSpouseName: p?.fatherSpouseName || "",
          maritalStatus: p?.maritalStatus || "Single",
          emergencyContactRelation: p?.emergencyContactRelation || "",
          permanentAddress: p?.permanentAddress || "",
        });
      })
      .catch((error: any) => onNotification?.("Staff Detail Error", error?.message || "Unable to load staff details.", "error"))
      .finally(() => setDetailLoading(false));
  }, [selectedId, onNotification]);

  useEffect(() => {
    if (!selectedId || !["attendance", "leave", "assignments"].includes(activeTab)) return;
    setHrLoading(true);
    let endpoint = "";
    if (activeTab === "attendance") {
      endpoint = `/staff/attendance?user_id=${encodeURIComponent(selectedId)}`;
      if (attendanceFrom) endpoint += `&from_date=${attendanceFrom}`;
      if (attendanceTo) endpoint += `&to_date=${attendanceTo}`;
    } else if (activeTab === "leave") {
      endpoint = `/staff/leave/requests?user_id=${encodeURIComponent(selectedId)}`;
    } else {
      endpoint = `/staff/placements?user_id=${encodeURIComponent(selectedId)}&_staff360=${Date.now()}`;
    }
    apiFetchV1<{ records?: typeof attendance; requests?: typeof leaveRequests; placements?: typeof placements }>(endpoint, { cache: "no-store" })
      .then(async (data) => {
        if (activeTab === "attendance") {
          setAttendance(Array.isArray(data.records) ? data.records : []);
          apiFetchV1<any>(`/staff/attendance/summary?user_id=${encodeURIComponent(selectedId)}`)
            .then((summData) => setAttendanceSummary(summData))
            .catch(() => setAttendanceSummary(null));
          return;
        }
        if (activeTab === "leave") {
          setLeaveRequests(Array.isArray(data.requests) ? data.requests : []);
          return;
        }
        if (activeTab === "assignments") {
          const list = Array.isArray(data?.placements) ? data.placements : [];
          if (list.length) {
            setPlacements(list);
            return;
          }
          const retry = await apiFetchV1<{ placements?: typeof placements }>(`${endpoint}&_retry=${Date.now()}`, { cache: "no-store" });
          setPlacements(Array.isArray(retry?.placements) ? retry.placements : []);
        }
      })
      .catch((error: any) => {
        if (activeTab === "attendance") {
          setAttendance([]);
          setAttendanceSummary(null);
        }
        if (activeTab === "leave") setLeaveRequests([]);
        if (activeTab === "assignments") setPlacements([]);
        const isNotFound = error?.status === 404 || error?.statusCode === 404 || String(error?.message || "").includes("404");
        if (!isNotFound) {
          onNotification?.("HR Data Error", error?.message || "Unable to load HR records.", "error");
        }
      })
      .finally(() => setHrLoading(false));
  }, [activeTab, selectedId, attendanceFrom, attendanceTo, onNotification]);

  const handleQuickPunch = async (punchType: "AUTO" | "IN" | "OUT" = "AUTO") => {
    if (!selectedId) return;
    setTodayPunching(true);
    try {
      const res = await apiFetchV1<{ success: boolean; action: string; message: string }>(
        "/staff/attendance/punch",
        {
          method: "POST",
          body: {
            user_id: selectedId,
            punch_type: punchType,
            device_source: "STAFF_360_WORKSPACE",
          },
        }
      );
      if (res?.success) {
        onNotification?.("Punch Recorded", res.message || "Shift punch recorded successfully.", "success");
        const [attData, summData] = await Promise.all([
          apiFetchV1<{ records: any[] }>(`/staff/attendance?user_id=${encodeURIComponent(selectedId)}`),
          apiFetchV1<any>(`/staff/attendance/summary?user_id=${encodeURIComponent(selectedId)}`),
        ]);
        setAttendance(Array.isArray(attData?.records) ? attData.records : []);
        if (summData) setAttendanceSummary(summData);
      } else {
        onNotification?.("Punch Failed", res?.message || "Could not record punch.", "error");
      }
    } catch (err: any) {
      onNotification?.("Punch Error", err?.message || "Failed to record attendance punch.", "error");
    } finally {
      setTodayPunching(false);
    }
  };

  const safeStaff = Array.isArray(staff) ? staff : [];
  const safePlacements = Array.isArray(placements) ? placements : [];

  const filteredStaff = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return safeStaff;
    return safeStaff.filter((person) => [person.fullName, person.username, person.role, person.department, person.designation, person.branch]
      .some((value) => String(value || "").toLowerCase().includes(query)));
  }, [search, safeStaff]);

  const activeCount = safeStaff.filter((person) => person.status === "Active").length;
  const adminCount = safeStaff.filter((person) => ["SYSADMIN", "ADMIN", "MANAGER"].includes(String(person.role))).length;
  const profileFields = [selected.fullName, selected.employeeId || selected.employeeCode, selected.email, selected.mobile, selected.department, selected.designation, selected.branch, selected.dateOfJoining, selected.reportingManager, selected.photo];
  const profileCompletion = Math.round((profileFields.filter(Boolean).length / profileFields.length) * 100);
  const photoUrl = selected.photo || "";

  const handleCreate = async () => {
    setCreateError(null);
    if (!newStaff.fullName?.trim() || !newStaff.username?.trim() || !newStaff.password) {
      const msg = "Full name, username, and temporary password are required.";
      setCreateError(msg);
      onNotification?.("Required Fields", msg, "error");
      return;
    }
    const pwd = newStaff.password;
    if (pwd.length < 8) {
      const msg = "Password must be at least 8 characters long.";
      setCreateError(msg);
      onNotification?.("Password Policy", msg, "error");
      return;
    }
    if (!/[A-Z]/.test(pwd)) {
      const msg = "Password must contain at least one uppercase letter (A-Z).";
      setCreateError(msg);
      onNotification?.("Password Policy", msg, "error");
      return;
    }
    if (!/[a-z]/.test(pwd)) {
      const msg = "Password must contain at least one lowercase letter (a-z).";
      setCreateError(msg);
      onNotification?.("Password Policy", msg, "error");
      return;
    }
    if (!/[0-9]/.test(pwd)) {
      const msg = "Password must contain at least one number (0-9).";
      setCreateError(msg);
      onNotification?.("Password Policy", msg, "error");
      return;
    }
    if (!/[!@#$%^&*()_\-+=\[\]{}|;:'",.<>/?`~]/.test(pwd)) {
      const msg = "Password must contain at least one special character (!@#$%^&*...).";
      setCreateError(msg);
      onNotification?.("Password Policy", msg, "error");
      return;
    }
    if (creatingStaff) return;
    setCreatingStaff(true);
    try {
      const created = await apiFetchV1<User>("/users/", {
        method: "POST",
        body: {
          fullName: newStaff.fullName.trim(),
          username: newStaff.username.trim(),
          email: newStaff.email?.trim() || undefined,
          role: newStaff.role,
          passwordHash: newStaff.password,
        },
      });
      onNotification?.("Staff Created", `${newStaff.fullName} was added to Staff 360.`, "success");
      setNewStaff({ fullName: "", username: "", email: "", password: "", role: "CASHIER" });
      setCreateError(null);
      setShowNew(false);
      setSelectedId(created.id);
      await loadStaff();
    } catch (error: any) {
      const errorMsg = error?.message || "Unable to create staff account. Please verify input details.";
      setCreateError(errorMsg);
      onNotification?.("Staff Creation Failed", errorMsg, "error");
    } finally {
      setCreatingStaff(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setEditError(null);
    try {
      const payload: any = {
        fullName: (editDraft.fullName || "").trim(),
        displayName: (editDraft.displayName || "").trim(),
        department: (editDraft.department || "").trim(),
        designation: (editDraft.designation || "").trim(),
        branch: (editDraft.branch || "").trim(),
        status: editDraft.status || "Active",
        role: editDraft.role || "CASHIER",
        allowInBilling: Boolean(editDraft.allowInBilling),
        accountExpiresAt: editDraft.accountExpiresAt ? editDraft.accountExpiresAt : null,
        photo: editDraft.photo || null,
        payment: {
          ...(selected.payment || {}),
          frequency: selected.payment?.frequency || "Monthly",
          paymentMode: editDraft.paymentMode || "Bank Transfer",
          bankName: editDraft.bankName || "",
          accountNumber: editDraft.accountNumber || "",
          ifscCode: editDraft.ifscCode || "",
          branchName: editDraft.branchName || "",
          accountType: editDraft.accountType || "Savings",
          nameAsPerBank: editDraft.nameAsPerBank || "",
          bankDetails: editDraft.accountNumber
            ? `${editDraft.bankName || "Bank"} - ${editDraft.accountNumber}`
            : (selected.payment?.bankDetails || ""),
          upi: editDraft.upi || "",
          salaryEffectiveFrom: selected.payment?.salaryEffectiveFrom || "",
          commissionEffectiveFrom: selected.payment?.commissionEffectiveFrom || "",
          panNumber: (editDraft.panNumber || "").trim().toUpperCase(),
          aadhaarNumber: (editDraft.aadhaarNumber || "").trim(),
          providentFundUan: (editDraft.providentFundUan || "").trim(),
          esicNumber: (editDraft.esicNumber || "").trim(),
          bloodGroup: editDraft.bloodGroup || "",
          fatherSpouseName: (editDraft.fatherSpouseName || "").trim(),
          maritalStatus: editDraft.maritalStatus || "Single",
          emergencyContactRelation: (editDraft.emergencyContactRelation || "").trim(),
          permanentAddress: (editDraft.permanentAddress || "").trim(),
        },
      };
      const updated = await apiFetchV1<User>(`/staff/directory/${selected.id}/profile`, { method: "PATCH", body: payload });
      setSelected(updated);
      setIsEditing(false);
      setEditError(null);
      onNotification?.("Staff Updated", `${updated.fullName} was saved successfully.`, "success");
      await loadStaff();
    } catch (error: any) {
      const errorMsg = toFriendlyError(error, "We couldn't save those staff changes. Check the fields and your permissions.");
      setEditError(errorMsg);
      onNotification?.("Staff Update Failed", errorMsg, "error");
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      onNotification?.("Invalid File", "Please select a valid image file (JPG, PNG, WebP).", "error");
      return;
    }

    setPhotoUploading(true);
    try {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = async () => {
          const canvas = document.createElement("canvas");
          const MAX_DIM = DEFAULT_PHOTO_MAX_DIM;
          let width = img.width;
          let height = img.height;
          if (width > height) {
            if (width > MAX_DIM) {
              height = Math.round((height * MAX_DIM) / width);
              width = MAX_DIM;
            }
          } else {
            if (height > MAX_DIM) {
              width = Math.round((width * MAX_DIM) / height);
              height = MAX_DIM;
            }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext("2d");
          ctx?.drawImage(img, 0, 0, width, height);
          const dataUrl = canvas.toDataURL("image/webp", DEFAULT_PHOTO_QUALITY);

          if (selected?.id) {
            try {
              const resp = await apiFetchV1<{ success: boolean; photoUrl: string }>(
                `/staff/directory/${selected.id}/photo`,
                {
                  method: "POST",
                  body: { photo_data: dataUrl },
                }
              );
              if (resp.photoUrl) {
                setEditDraft((prev) => ({ ...prev, photo: resp.photoUrl }));
                setSelected((prev) => ({ ...prev, photo: resp.photoUrl }));
                onNotification?.("Photo Uploaded", "Staff photo optimized and attached successfully.", "success");
                await loadStaff();
                return;
              }
            } catch (err: any) {
              console.warn("Direct photo upload error, falling back to draft state", err);
            }
          }
          setEditDraft((prev) => ({ ...prev, photo: dataUrl }));
        };
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);
    } catch (error: any) {
      onNotification?.("Photo Error", error?.message || "Failed to process photo.", "error");
    } finally {
      setPhotoUploading(false);
    }
  };

  const handleRemovePhoto = async () => {
    setPhotoUploading(true);
    try {
      if (selected?.id && editDraft.photo && editDraft.photo.startsWith("/api/v1/staff/photos/")) {
        await apiFetchV1(`/staff/directory/${selected.id}/photo`, { method: "DELETE" });
      }
      setEditDraft((prev) => ({ ...prev, photo: "" }));
      setSelected((prev) => ({ ...prev, photo: "" }));
      if (photoFileInputRef.current) photoFileInputRef.current.value = "";
      onNotification?.("Photo Removed", "Staff photo has been removed.", "info");
      await loadStaff();
    } catch (err: any) {
      onNotification?.("Remove Failed", err?.message || "Failed to remove photo.", "error");
    } finally {
      setPhotoUploading(false);
    }
  };

  const openAssign = async () => {
    setShowAssign(true);
    setAssignDraft({ placementType: "THIRD_PARTY_STORE", internalBranchId: "", internalStoreId: "", customerId: "", locationId: "", roleAtLocation: "", effectiveFrom: new Date().toISOString().slice(0, 10) });
    setAssignRoleMode("Sales Executive");
    if (customers.length) return;
    try {
      const rows = await collectCustomerOptions((endpoint) => apiFetchV1<any>(endpoint));
      setCustomers(rows);
    } catch (error: any) {
      onNotification?.("Customer Load Error", error?.message || "Unable to load approved customers.", "error");
    }
  };

  const openReassign = async () => {
    const activePlacement = safePlacements.find((placement) => placement.status === "ACTIVE");
    if (!activePlacement) return;
    setShowReassign(true);
    setReassignRoleMode("Sales Executive");
    setReassignDraft((draft) => ({ ...draft, placementType: "THIRD_PARTY_STORE", hostCustomerId: "", hostDeliveryLocationId: "", roleAtLocation: "", effectiveFrom: dateAfter(activePlacement.effective_from) }));
    if (customers.length) return;
    try {
      const rows = await collectCustomerOptions((endpoint) => apiFetchV1<any>(endpoint));
      setCustomers(rows);
    } catch (error: any) {
      onNotification?.("Customer Load Error", error?.message || "Unable to load approved customers.", "error");
    }
  };

  const handleAssign = async () => {
    if (assignDraft.placementType === "INTERNAL_BRANCH" && !assignDraft.internalBranchId) {
      onNotification?.("Branch Required", "Select the company-owned branch for this assignment.", "error");
      return;
    }
    if (assignDraft.placementType !== "INTERNAL_BRANCH" && (!assignDraft.customerId || !assignDraft.locationId)) {
      onNotification?.("Location Required", "Select a customer and approved delivery location.", "error");
      return;
    }
    setAssignSaving(true);
    try {
      const created = await apiFetchV1<{ id: string }>(`/staff/users/${selected.id}/placements`, {
        method: "POST",
        body: assignDraft.placementType === "INTERNAL_BRANCH"
          ? { placement_type: "INTERNAL_BRANCH", internal_branch_id: assignDraft.internalBranchId, internal_store_id: assignDraft.internalStoreId || undefined, role_at_location: assignDraft.roleAtLocation || undefined, stock_model: "OUTRIGHT_SALE", effective_from: assignDraft.effectiveFrom }
          : { placement_type: "THIRD_PARTY_STORE", host_customer_id: assignDraft.customerId, host_delivery_location_id: assignDraft.locationId, role_at_location: assignDraft.roleAtLocation || undefined, stock_model: "OUTRIGHT_SALE", effective_from: assignDraft.effectiveFrom },
      });
      await apiFetchV1(`/staff/placements/${created.id}/decision`, { method: "PATCH", body: { status: "ACTIVE", approval_reason: "Approved from Staff 360" } });
      setShowAssign(false);
      setActiveTab("assignments");
      onNotification?.("Staff Assigned", "The approved store placement is now active.", "success");
      const data = await apiFetchV1<{ placements?: typeof placements }>(`/staff/placements?user_id=${encodeURIComponent(selected.id)}&_staff360=${Date.now()}`, { cache: "no-store" });
      setPlacements(data.placements || []);
    } catch (error: any) {
      onNotification?.("Assignment Failed", error?.message || "Unable to assign the staff member.", "error");
    } finally {
      setAssignSaving(false);
    }
  };

  useEffect(() => {
    if (!showAssign) return;
    apiFetchV1<{ branches?: typeof branches; stores?: typeof stores }>("/staff/placement-options")
      .then((data) => { setBranches(data.branches || []); setStores(data.stores || []); })
      .catch(async () => {
        const [branchRows, storeRows] = await Promise.all([
          apiFetchV1<any[]>("/masters/branches"),
          apiFetchV1<any[]>("/masters/stores"),
        ]);
        setBranches(Array.isArray(branchRows) ? branchRows : []);
        setStores(Array.isArray(storeRows) ? storeRows : []);
      })
      .catch(() => { setBranches([]); setStores([]); });
  }, [showAssign]);

  useEffect(() => {
    if (assignDraft.placementType !== "INTERNAL_BRANCH" || !assignDraft.internalBranchId) return;
    setAssignDraft((draft) => ({ ...draft, internalStoreId: "" }));
  }, [assignDraft.placementType, assignDraft.internalBranchId]);

  useEffect(() => {
    if (!assignDraft.customerId) { setLocations([]); return; }
    apiFetchV1<any[]>(`/crm/customers/${assignDraft.customerId}/delivery-locations`)
      .then((rows) => setLocations(Array.isArray(rows) ? rows : []))
      .catch(() => setLocations([]));
  }, [assignDraft.customerId]);

  useEffect(() => {
    if (!reassignDraft.hostCustomerId) { setLocations([]); return; }
    apiFetchV1<any[]>(`/crm/customers/${reassignDraft.hostCustomerId}/delivery-locations`)
      .then((rows) => setLocations(Array.isArray(rows) ? rows : []))
      .catch(() => setLocations([]));
  }, [reassignDraft.hostCustomerId]);

  const handleReassign = async () => {
    const activePlacement = safePlacements.find((placement) => placement.status === "ACTIVE");
    if (!activePlacement) return;
    const validation = validateReassignment(
      {
        placementType: reassignDraft.placementType,
        hostCustomerId: reassignDraft.hostCustomerId || undefined,
        hostDeliveryLocationId: reassignDraft.hostDeliveryLocationId || undefined,
        internalBranchId: reassignDraft.internalBranchId || undefined,
        internalStoreId: reassignDraft.internalStoreId || undefined,
        roleAtLocation: reassignDraft.roleAtLocation || undefined,
        stockModel: reassignDraft.stockModel,
        effectiveFrom: reassignDraft.effectiveFrom,
      },
      activePlacement,
    );
    if (!validation.valid) {
      onNotification?.(validation.errorTitle || "Validation Error", validation.errorMessage || "Check reassignment values.", "error");
      return;
    }
    setReassignSaving(true);
    try {
      const result = await apiFetchV1<{ replacement: typeof placements[number] }>(`/staff/users/${selected.id}/placements/reassign`, {
        method: "POST",
        body: {
          current_placement_id: activePlacement.id,
          placement_type: reassignDraft.placementType,
          host_customer_id: reassignDraft.hostCustomerId || undefined,
          host_delivery_location_id: reassignDraft.hostDeliveryLocationId || undefined,
          role_at_location: reassignDraft.roleAtLocation || undefined,
          stock_model: reassignDraft.stockModel,
          effective_from: reassignDraft.effectiveFrom,
        },
      });
      setShowReassign(false);
      onNotification?.("Placement Reassignment Submitted", "The previous placement was closed and the replacement is pending manager approval.", "success");
      const data = await apiFetchV1<{ placements?: typeof placements }>(`/staff/placements?user_id=${encodeURIComponent(selected.id)}&_staff360=${Date.now()}`, { cache: "no-store" });
      setPlacements(data.placements || (result.replacement ? [result.replacement] : []));
    } catch (error: any) {
      onNotification?.("Placement Reassignment Failed", error?.message || "Unable to reassign this staff member.", "error");
    } finally {
      setReassignSaving(false);
    }
  };

  const handleApprovePlacement = async (placementId: string) => {
    try {
      await apiFetchV1(`/staff/placements/${placementId}/decision`, {
        method: "PATCH",
        body: { status: "ACTIVE", approval_reason: "Approved from Staff 360" },
      });
      onNotification?.("Placement Approved", "The placement is now active.", "success");
      const data = await apiFetchV1<{ placements?: typeof placements }>(`/staff/placements?user_id=${encodeURIComponent(selected.id)}&_staff360=${Date.now()}`, { cache: "no-store" });
      setPlacements(data.placements || []);
    } catch (error: any) {
      onNotification?.("Approval Failed", error?.message || "Unable to approve placement.", "error");
    }
  };


  const renderField = (label: string, value: unknown, sensitive = false) => (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3">
      <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">{sensitive ? "Restricted field" : displayValue(value)}</div>
    </div>
  );

  const renderUnavailable = (title: string, description: string) => (
    <div className="flex min-h-56 flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/70 dark:bg-slate-900/60 p-8 text-center">
      <XCircle size={28} className="text-slate-400" />
      <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-slate-100">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-slate-500">{description}</p>
    </div>
  );

  const renderTab = () => {
    if (detailLoading) return <div className="p-8 text-sm text-slate-500">Loading staff record...</div>;
    if (!selectedId) return renderUnavailable("Select a staff member", "Choose a staff record from the directory to inspect its governed workspace.");
    switch (activeTab) {
      case "overview":
        return <div className="space-y-4"><div className="grid gap-3 sm:grid-cols-3"><div className="rounded-lg border border-indigo-200 bg-indigo-50 p-3 dark:border-indigo-900 dark:bg-indigo-950/30"><div className="flex items-center justify-between text-[10px] uppercase tracking-wide text-indigo-700 dark:text-indigo-300"><span>Profile completion</span><span className="font-black">{profileCompletion}%</span></div><div className="mt-2 h-2 overflow-hidden rounded-full bg-indigo-100 dark:bg-indigo-950"><div className="h-full rounded-full bg-indigo-600" style={{ width: `${profileCompletion}%` }} /></div></div><div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/30"><div className="flex items-center gap-2 text-[10px] uppercase tracking-wide text-emerald-700 dark:text-emerald-300"><BadgeCheck size={14} />Identity status</div><div className="mt-2 text-sm font-bold">{selected.email && selected.mobile ? "Contact details present" : "Contact details incomplete"}</div></div><div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900"><div className="text-[10px] uppercase tracking-wide text-slate-500">Photo visibility</div><div className="mt-2 text-sm font-bold">{photoUrl ? "Object URL available" : "Not provided"}</div></div></div><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {renderField("Account status", selected.status)}
          {renderField("Employee code", selected.employeeCode || selected.employeeId)}
          {renderField("Role", selected.role)}
          {renderField("Department", selected.department)}
          {renderField("Designation", selected.designation)}
          {renderField("Current branch", selected.branch)}
          {renderField("Last login", undefined)}
          {renderField("MFA status", undefined)}
          {renderField("Risk flags", "None reported")}
        </div></div>;
      case "identity":
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center gap-4">
                {photoUrl ? (
                  <img
                    src={photoUrl}
                    alt={`${displayValue(selected.fullName, "Staff")} profile`}
                    className="h-20 w-20 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shadow-sm"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                      if (e.currentTarget.parentElement) {
                        const fallback = document.createElement("div");
                        fallback.className = "flex h-20 w-20 items-center justify-center rounded-xl bg-indigo-100 text-2xl font-black text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300";
                        fallback.textContent = displayValue(selected.fullName, "S").charAt(0).toUpperCase();
                        e.currentTarget.parentElement.appendChild(fallback);
                      }
                    }}
                  />
                ) : (
                  <div className="flex h-20 w-20 items-center justify-center rounded-xl bg-indigo-100 text-2xl font-black text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    {displayValue(selected.fullName, "S").charAt(0).toUpperCase()}
                  </div>
                )}
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">Staff Headshot & Photo</div>
                  <div className="mt-1 text-xs text-slate-500">
                    {photoUrl
                      ? photoUrl.startsWith("/api/v1/staff/photos/")
                        ? "Optimized WebP headshot active (ready for ID card printing)."
                        : photoUrl.startsWith("http")
                        ? "Loaded from external / CDN URL."
                        : "Photo attached."
                      : "No photo has been added yet."}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setActiveEditSubTab("general");
                  setIsEditing(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 transition-colors"
              >
                <Camera size={13} />
                {photoUrl ? "Update Photo" : "Add Photo"}
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {renderField("Full name", selected.fullName)}
              {renderField("Display name", selected.displayName)}
              {renderField("Username", selected.username)}
              {renderField("Email", selected.email)}
              {renderField("Mobile", selected.mobile)}
              {renderField("Date of birth", selected.dateOfBirth)}
              {renderField("Address", selected.address)}
              {renderField("Photo", photoUrl ? "Photo active" : "Not provided")}
            </div>
          </div>
        );
      case "employment":
        return <div className="grid gap-3 sm:grid-cols-2">{renderField("Employee ID", selected.employeeId)}{renderField("Employment type", selected.employmentType)}{renderField("Date of joining", selected.dateOfJoining)}{renderField("Reporting manager", selected.reportingManager)}{renderField("Department", selected.department)}{renderField("Designation", selected.designation)}{renderField("Emergency contact", selected.emergencyContact)}</div>;
      case "attendance":
        return hrLoading ? <div className="p-8 text-sm text-slate-500">Loading attendance...</div> : (
          <div className="space-y-3">
            {/* Live Today's Shift Punch Console */}
            {(() => {
              const todayStr = new Date().toISOString().split("T")[0];
              const todayRecord = attendance.find((r) => r.attendance_date === todayStr);
              const isClockedIn = Boolean(todayRecord?.check_in_at);
              const isClockedOut = Boolean(todayRecord?.check_out_at);

              return (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50/50 p-3.5 dark:border-indigo-900/50 dark:bg-indigo-950/20">
                  <div className="flex items-center gap-3">
                    <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
                      <Clock3 size={16} />
                    </span>
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                        Today's Shift Status ({todayStr})
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            isClockedOut
                              ? "bg-slate-400"
                              : isClockedIn
                              ? "bg-emerald-500 animate-pulse"
                              : "bg-amber-400"
                          }`}
                        />
                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                          {isClockedOut
                            ? `Clocked Out (${new Date(todayRecord!.check_out_at!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`
                            : isClockedIn
                            ? `Clocked In (${new Date(todayRecord!.check_in_at!).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })})`
                            : "Not Clocked In Today"}
                        </span>
                        {todayRecord?.status && (
                          <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${
                            todayRecord.status === "LATE" ? "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300" :
                            todayRecord.status === "HALF_DAY" ? "bg-violet-100 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300" :
                            "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                          }`}>
                            {todayRecord.status}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      id="staff360-btn-attendance-punch"
                      type="button"
                      disabled={todayPunching}
                      onClick={() => handleQuickPunch("AUTO")}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold text-white shadow transition-all disabled:opacity-50 ${
                        isClockedIn && !isClockedOut
                          ? "bg-amber-600 hover:bg-amber-500"
                          : isClockedOut
                          ? "bg-slate-700 hover:bg-slate-600"
                          : "bg-emerald-600 hover:bg-emerald-500"
                      }`}
                    >
                      {todayPunching ? (
                        <span>Recording…</span>
                      ) : isClockedIn && !isClockedOut ? (
                        <><span>⏱</span> Clock Out</>
                      ) : isClockedOut ? (
                        <><span>↻</span> Update Punch</>
                      ) : (
                        <><span>⏱</span> Clock In</>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAttendanceModal(true)}
                      className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      title="Open full Attendance Studio"
                    >
                      Studio Modal
                    </button>
                    <button
                      id="staff-tab-muster-roll-btn"
                      type="button"
                      onClick={() => onNavigate?.("muster-roll")}
                      className="flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 dark:hover:bg-indigo-900/60"
                      title="Open Form II Muster Roll & Monthly Wage Reconciliation"
                    >
                      <CalendarDays size={12} className="text-indigo-600 dark:text-indigo-400" />
                      Muster Roll
                    </button>
                  </div>
                </div>
              );
            })()}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold text-slate-600 dark:text-slate-300">Date Range:</span>
                <input
                  aria-label="From date"
                  type="date"
                  value={attendanceFrom}
                  onChange={(e) => setAttendanceFrom(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                />
                <span className="text-slate-400">to</span>
                <input
                  aria-label="To date"
                  type="date"
                  value={attendanceTo}
                  onChange={(e) => setAttendanceTo(e.target.value)}
                  className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs outline-none dark:border-slate-700 dark:bg-slate-800"
                />
                {(attendanceFrom || attendanceTo) && (
                  <button
                    onClick={() => { setAttendanceFrom(""); setAttendanceTo(""); }}
                    className="rounded-lg border border-slate-200 px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
                  >
                    Clear Filter
                  </button>
                )}
              </div>
            </div>

            {/* Authoritative PostgreSQL Attendance KPI Summary */}
            {attendanceSummary ? (
              <div className="grid gap-2 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-3 text-center dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Present Shifts</div>
                  <div className="mt-1 text-base font-black font-mono text-emerald-600 dark:text-emerald-400">{attendanceSummary.present_days}d</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3 text-center dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Late Punches</div>
                  <div className="mt-1 text-base font-black font-mono text-amber-600 dark:text-amber-400">{attendanceSummary.late_days}d</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3 text-center dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Half Day Shifts</div>
                  <div className="mt-1 text-base font-black font-mono text-violet-600 dark:text-violet-400">{attendanceSummary.half_days}d</div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-3 text-center dark:border-slate-800 dark:bg-slate-900">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Hours Logged</div>
                  <div className="mt-1 text-base font-black font-mono text-sky-600 dark:text-sky-400">{attendanceSummary.total_hours_worked}h ({attendanceSummary.avg_daily_hours}h/d)</div>
                </div>
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-3">
                {renderField("Records this view", attendance.length)}
                {renderField("Present / late", attendance.filter((record) => ["PRESENT", "LATE"].includes(record.status)).length)}
                {renderField("Leave / absent", attendance.filter((record) => ["LEAVE", "ABSENT"].includes(record.status)).length)}
              </div>
            )}

            {attendance.length ? (
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-6 gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-[10px] font-bold uppercase text-slate-500 dark:border-slate-800 dark:bg-slate-900">
                  <span>Date</span>
                  <span>Status</span>
                  <span>Check In</span>
                  <span>Check Out</span>
                  <span>Hours</span>
                  <span>Source / Terminal</span>
                </div>
                {attendance.map((record) => {
                  const checkIn = record.check_in_at ? new Date(record.check_in_at) : null;
                  const checkOut = record.check_out_at ? new Date(record.check_out_at) : null;
                  const hours = checkIn && checkOut
                    ? Math.round(((checkOut.getTime() - checkIn.getTime()) / 3600000) * 10) / 10
                    : null;
                  return (
                    <div key={record.id} className="grid grid-cols-6 gap-2 border-b border-slate-100 px-4 py-3 text-xs last:border-0 dark:border-slate-800 items-center">
                      <span className="font-mono text-slate-600 dark:text-slate-400">{record.attendance_date}</span>
                      <div>
                        <span className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          record.status === "PRESENT" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400" :
                          record.status === "LATE" ? "bg-amber-100 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400" :
                          record.status === "HALF_DAY" ? "bg-violet-100 text-violet-700 dark:bg-violet-950/40 dark:text-violet-400" :
                          record.status === "ABSENT" ? "bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400" :
                          record.status === "LEAVE" ? "bg-blue-100 text-blue-700 dark:bg-blue-950/40 dark:text-blue-400" :
                          "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-400"
                        }`}>
                          {record.status}
                        </span>
                      </div>
                      <span className="font-mono">{checkIn ? checkIn.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</span>
                      <span className="font-mono">{checkOut ? checkOut.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "—"}</span>
                      <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">{hours != null ? `${hours}h` : "—"}</span>
                      <span className="truncate text-[10px] text-slate-400" title={record.device_source || record.register_source || ""}>
                        {record.device_source ? `📡 ${record.device_source.split(",")[0].trim()}` : record.register_source || "—"}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : renderUnavailable("No attendance records", "Attendance will appear here after an authorized attendance entry is recorded.")}
          </div>
        );
      case "leave":
        return hrLoading ? <div className="p-8 text-sm text-slate-500">Loading leave requests...</div> : leaveRequests.length ? <div className="space-y-3">{leaveRequests.map((request) => <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><div><div className="text-sm font-bold">{request.leave_type} leave · {request.total_days} day{request.total_days === 1 ? "" : "s"}</div><div className="mt-1 text-xs text-slate-500">{request.start_date} to {request.end_date}{request.reason ? ` · ${request.reason}` : ""}</div></div><span className="rounded-full border border-amber-200 px-2 py-1 text-[10px] font-bold text-amber-700 dark:border-amber-900 dark:text-amber-300">{request.status}</span></div>)}</div> : renderUnavailable("No leave requests", "Leave applications and manager decisions will appear here from the canonical HR workflow.");
      case "access":
        return <div className="space-y-3"><div className="grid gap-3 sm:grid-cols-2">{renderField("Type of staff role", selected.role)}{renderField("Role source", "System access role")}{renderField("Menu access", "Resolved by security policy")}{renderField("Sensitive data", "Permission-gated")}</div><div className="rounded-lg border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900 dark:bg-indigo-950/20"><label className="text-[10px] font-bold uppercase tracking-wide text-slate-500" htmlFor="staff-role-editor">Type of staff role</label><select id="staff-role-editor" aria-label="Type of staff role" value={editDraft.role} onChange={(event) => { setEditDraft({ ...editDraft, role: event.target.value }); setIsEditing(true); }} className="mt-2 w-full rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800">{SYSTEM_CORE_ROLES.map((r) => (<option key={r.value} value={r.value}>{r.label}</option>))}</select><p className="mt-2 text-xs text-slate-500">Use Save Changes above to apply the access role.</p></div>{renderUnavailable("Permission diff requires access contract", "The current backend exposes menu access policy but not a staff-specific effective-permission diff endpoint. No permissions are fabricated here.")}</div>;
      case "assignments": {
        const activePlacement = safePlacements.find((placement) => placement.status === "ACTIVE");
        return (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="grid gap-3 sm:grid-cols-2">{renderField("Company", "Resolved by active tenant context")}{renderField("Default store code", selected.branchId || selected.branch)}{renderField("Allowed branches", selected.allowedBranches?.join(", "))}</div>
              <div className="flex gap-2">
                <button onClick={openAssign} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white">Assign Store</button>
                {activePlacement && <button onClick={openReassign} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">Reassign</button>}
              </div>
            </div>
            {safePlacements.length ? (
              <div className="space-y-3">{safePlacements.map((placement) => <div key={placement.id} className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900"><div className="flex flex-wrap items-start justify-between gap-3"><div><div className="text-sm font-bold">{placement.placement_type === "INTERNAL_BRANCH" ? `${placement.internal_store_code ? `${placement.internal_store_code} · ${placement.internal_store_name || "Unnamed store"}` : `${placement.internal_branch_code || "No code"} · ${placement.internal_branch_name || "Internal branch"}`}` : `${placement.host_store_code || "No code"} · ${placement.host_store_name || "Partner store"}`}</div><div className="mt-1 text-xs text-slate-500">{placement.placement_type === "INTERNAL_BRANCH" ? `${placement.internal_store_code ? "Company-owned store" : "Company branch only"}` : `Partner store: ${placement.host_store_code || "Not provided"} · ${placement.host_store_name || "Store name not provided"}`}{placement.role_at_location ? ` · Role: ${placement.role_at_location}` : ""}</div></div><div className="flex items-center gap-2"><span className="rounded-full border border-indigo-200 px-2 py-1 text-[10px] font-bold text-indigo-700 dark:border-indigo-900 dark:text-indigo-300">{placement.status}</span>{placement.status === "PENDING" && <button onClick={() => handleApprovePlacement(placement.id)} className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-emerald-700">Approve</button>}</div></div><div className="mt-3 grid gap-3 text-xs sm:grid-cols-3"><div><div className="text-[10px] uppercase text-slate-500">Stock model</div><div className="mt-1 font-bold">{placement.stock_model}</div></div><div><div className="text-[10px] uppercase text-slate-500">Effective from</div><div className="mt-1 font-bold">{placement.effective_from}</div></div><div><div className="text-[10px] uppercase text-slate-500">Effective to</div><div className="mt-1 font-bold">{placement.effective_to || "Ongoing"}</div></div></div></div>)}</div>
            ) : renderUnavailable("No placement assigned", "Assign this staff member to an internal branch or approved partner store code to track location-specific attendance and sell-through.")}
            {showAssign && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
                <div className="w-full max-w-lg rounded-xl bg-white p-5 shadow-2xl dark:bg-slate-900">
                  <div className="flex items-center justify-between"><h2 className="text-base font-black">Assign Store</h2><button title="Close" onClick={() => setShowAssign(false)}>×</button></div>
                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    <select aria-label="Company" disabled value={selected.companyId || "ACTIVE_COMPANY"} onChange={() => undefined} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800"><option value={selected.companyId || "ACTIVE_COMPANY"}>{selected.companyId || "Active company"}</option></select>
                    <select aria-label="Assignment type" value={assignDraft.placementType} onChange={(e) => setAssignDraft({ ...assignDraft, placementType: e.target.value, internalBranchId: "", internalStoreId: "", customerId: "", locationId: "" })} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800"><option value="INTERNAL_BRANCH">Company branch / store</option><option value="THIRD_PARTY_STORE">Partner store</option></select>
                    {assignDraft.placementType === "INTERNAL_BRANCH" ? <>
                      <select aria-label="Company branch" value={assignDraft.internalBranchId} onChange={(e) => setAssignDraft({ ...assignDraft, internalBranchId: e.target.value, internalStoreId: "" })} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800"><option value="">Select company branch</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.code || "No code"} · {branch.name || "Unnamed branch"}</option>)}</select>
                      <select aria-label="Company store" value={assignDraft.internalStoreId} onChange={(e) => setAssignDraft({ ...assignDraft, internalStoreId: e.target.value })} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" disabled={!assignDraft.internalBranchId}><option value="">Branch-only assignment</option>{stores.filter((store) => store.branch_id === assignDraft.internalBranchId).map((store) => <option key={store.id} value={store.id}>{store.code || "No code"} · {store.name || "Unnamed store"}</option>)}</select>
                    </> : <>
                    <select aria-label="Customer" value={assignDraft.customerId} onChange={(e) => setAssignDraft({ ...assignDraft, customerId: e.target.value, locationId: "" })} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800">
                      <option value="">Select customer</option>
                      {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
                    </select>
                    <select aria-label="Delivery location" value={assignDraft.locationId} onChange={(e) => setAssignDraft({ ...assignDraft, locationId: e.target.value })} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" disabled={!assignDraft.customerId}>
                      <option value="">Select store</option>
                      {locations.map((loc) => <option key={loc.id} value={loc.id}>{storeLabel(loc)}</option>)}
                    </select>
                    </>}
                    <div className="space-y-2"><select aria-label="Role at store" value={assignRoleMode} onChange={(e) => { setAssignRoleMode(e.target.value); setAssignDraft({ ...assignDraft, roleAtLocation: e.target.value === "__CUSTOM__" ? "" : e.target.value }); }} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800"><option value="">Select role at store</option>{STORE_ROLE_OPTIONS.map((role) => <option key={role} value={role}>{role}</option>)}<option value="__CUSTOM__">Add new store role...</option></select>{assignRoleMode === "__CUSTOM__" && <input aria-label="New role at store" value={assignDraft.roleAtLocation} onChange={(e) => setAssignDraft({ ...assignDraft, roleAtLocation: e.target.value })} className="w-full rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" placeholder="Enter new role at store" />}</div>
                    <input aria-label="Effective from" type="date" value={assignDraft.effectiveFrom} onChange={(e) => setAssignDraft({ ...assignDraft, effectiveFrom: e.target.value })} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
                  </div>
                  <div className="mt-5 flex justify-end gap-2"><button onClick={() => setShowAssign(false)} className="rounded-lg border px-3 py-2 text-xs">Cancel</button><button disabled={assignSaving} onClick={handleAssign} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white">{assignSaving ? "Assigning..." : "Create Placement"}</button></div>
                </div>
              </div>
            )}
            {showReassign && activePlacement && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
                <div className="w-full max-w-lg rounded-xl bg-white p-5 shadow-2xl dark:bg-slate-900">
                  <div className="flex items-center justify-between"><h2 className="text-base font-black">Reassign Store</h2><button title="Close" onClick={() => setShowReassign(false)}>×</button></div>
                  <div className="mt-5 grid gap-3 sm:grid-cols-2">
                    <select aria-label="Reassign customer" value={reassignDraft.hostCustomerId} onChange={(e) => { setReassignDraft({ ...reassignDraft, hostCustomerId: e.target.value, hostDeliveryLocationId: "" }); }} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800">
                      <option value="">Select customer</option>
                      {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
                    </select>
                    <select aria-label="Reassign delivery location" value={reassignDraft.hostDeliveryLocationId} onChange={(e) => setReassignDraft({ ...reassignDraft, hostDeliveryLocationId: e.target.value })} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" disabled={!reassignDraft.hostCustomerId}>
                      <option value="">Select store</option>
                      {locations.filter((loc) => loc.id && reassignDraft.hostCustomerId).map((loc) => <option key={loc.id} value={loc.id}>{storeLabel(loc)}</option>)}
                    </select>
                    <div className="space-y-2"><select aria-label="Role at store" value={reassignRoleMode} onChange={(e) => { setReassignRoleMode(e.target.value); setReassignDraft({ ...reassignDraft, roleAtLocation: e.target.value === "__CUSTOM__" ? "" : e.target.value }); }} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800"><option value="">Select role at store</option>{STORE_ROLE_OPTIONS.map((role) => <option key={role} value={role}>{role}</option>)}<option value="__CUSTOM__">Add new store role...</option></select>{reassignRoleMode === "__CUSTOM__" && <input aria-label="New role at store" value={reassignDraft.roleAtLocation} onChange={(e) => setReassignDraft({ ...reassignDraft, roleAtLocation: e.target.value })} className="w-full rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" placeholder="Enter new role at store" />}</div>
                    <input aria-label="Effective from" type="date" value={reassignDraft.effectiveFrom} onChange={(e) => setReassignDraft({ ...reassignDraft, effectiveFrom: e.target.value })} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" />
                  </div>
                  <div className="mt-5 flex justify-end gap-2"><button onClick={() => setShowReassign(false)} className="rounded-lg border px-3 py-2 text-xs">Cancel</button><button disabled={reassignSaving} onClick={handleReassign} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white">{reassignSaving ? "Submitting..." : "Submit Reassignment"}</button></div>
                </div>
              </div>
            )}
          </div>
        );
      }
      case "bank":
        return (
          <div className="space-y-6">
            {/* Bank Remittance Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Landmark className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-slate-100">Banking & Salary Remittance</h3>
                    <p className="text-xs text-slate-500">Governed bank account details for payroll and compensation transfers.</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
                    Direct Deposit Active
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowMaskedAccount(!showMaskedAccount)}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    title={showMaskedAccount ? "Show full account number" : "Mask account number"}
                  >
                    {showMaskedAccount ? <Eye size={13} /> : <EyeOff size={13} />}
                    <span>{showMaskedAccount ? "Reveal" : "Mask"}</span>
                  </button>
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {renderField("Beneficiary Name", selected.payment?.nameAsPerBank || selected.fullName)}
                {renderField("Bank Name", selected.payment?.bankName)}
                {renderField(
                  "Account Number",
                  showMaskedAccount ? maskAccountNumber(selected.payment?.accountNumber) : selected.payment?.accountNumber
                )}
                {renderField("IFSC Code", selected.payment?.ifscCode)}
                {renderField("Branch Name", selected.payment?.branchName)}
                {renderField("Account Type", selected.payment?.accountType || "Savings")}
                {renderField("Remittance Mode", selected.payment?.paymentMode || "Bank Transfer")}
                {renderField("UPI ID", selected.payment?.upi)}
                {renderField("Payment Frequency", selected.payment?.frequency || "Monthly")}
              </div>
            </div>

            {/* Statutory KYC Card */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-slate-100">Statutory KYC & Identification</h3>
                    <p className="text-xs text-slate-500">Government compliance identifiers, tax credentials, and labor welfare records.</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {selected.payment?.bloodGroup && (
                    <span className="flex items-center gap-1 rounded-full bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700 dark:bg-rose-950/40 dark:text-rose-300">
                      <Heart size={11} className="fill-rose-500 text-rose-500" /> Blood Group: {selected.payment.bloodGroup}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMaskedAadhaar(!showMaskedAadhaar)}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                    title={showMaskedAadhaar ? "Show full Aadhaar" : "Mask Aadhaar"}
                  >
                    {showMaskedAadhaar ? <Eye size={13} /> : <EyeOff size={13} />}
                    <span>{showMaskedAadhaar ? "Reveal Aadhaar" : "Mask Aadhaar"}</span>
                  </button>
                </div>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {renderField("PAN Number", selected.payment?.panNumber)}
                {renderField(
                  "Aadhaar Number",
                  showMaskedAadhaar ? maskAadhaarNumber(selected.payment?.aadhaarNumber) : selected.payment?.aadhaarNumber
                )}
                {renderField("Blood Group", selected.payment?.bloodGroup)}
                {renderField("EPFO UAN Number", selected.payment?.providentFundUan)}
                {renderField("ESIC Insurance IP", selected.payment?.esicNumber)}
                {renderField("Marital Status", selected.payment?.maritalStatus || "Single")}
                {renderField("Father / Spouse Name", selected.payment?.fatherSpouseName)}
                {renderField("Emergency Contact Relation", selected.payment?.emergencyContactRelation)}
                {renderField("Permanent Address", selected.payment?.permanentAddress || selected.address)}
              </div>
            </div>
          </div>
        );
      case "compensation":
        return (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {renderField("Compensation Access", "Governed by HR Payroll")}
              {renderField("Base Monthly Salary", selected.salary?.fixedMonthly ? `₹${Number(selected.salary.fixedMonthly).toLocaleString("en-IN")}` : "Not configured")}
              {renderField("Remittance Mode", selected.payment?.paymentMode || "Bank Transfer")}
              {renderField("Bank Account", selected.payment?.accountNumber ? maskAccountNumber(selected.payment.accountNumber) : "Not configured")}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {renderField("Remittance Bank", selected.payment?.bankName || "Not configured")}
              {renderField("IFSC Code", selected.payment?.ifscCode || "Not configured")}
              {renderField("Performance Target", selected.performance?.targetsAssigned ? `₹${Number(selected.performance.targetsAssigned).toLocaleString("en-IN")}` : "Standard quota")}
              {renderField("Monthly Sales Recorded", selected.performance?.monthlySales ? `₹${Number(selected.performance.monthlySales).toLocaleString("en-IN")}` : "₹0")}
            </div>
          </div>
        );
      case "sessions":
        return (
          <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-wrap items-center justify-between gap-4 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">User Logins, Lockouts &amp; Account Expiry</h3>
              <p className="text-xs text-slate-500 mt-1">Manage sign-in status, failed-login unlocks, password resets, and expiry dates inside Security Management.</p>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate("security-management")}
                className="rounded-lg bg-[#0B2D6B] hover:bg-[#092352] px-4 py-2 text-xs font-bold text-white transition"
              >
                Open Security Management
              </button>
            )}
          </div>
        );
      case "activity":
        return (
          <div className="rounded-xl border border-slate-200 bg-white p-6 flex flex-wrap items-center justify-between gap-4 dark:border-slate-800 dark:bg-slate-900">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">Operator Activity &amp; Audit History</h3>
              <p className="text-xs text-slate-500 mt-1">Review immutable login, role change, and security events in the central Audit Log.</p>
            </div>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate("audit-logs")}
                className="rounded-lg bg-[#0B2D6B] hover:bg-[#092352] px-4 py-2 text-xs font-bold text-white transition"
              >
                Open Audit Logs
              </button>
            )}
          </div>
        );
      case "lifecycle": return <div className="grid gap-3 sm:grid-cols-2">{renderField("Current status", selected.status)}{renderField("Allow in POS Billing", selected.allowInBilling === false ? "Hidden" : "Enabled")}{renderField("Account Expiry Date", selected.accountExpiresAt ? String(selected.accountExpiresAt).slice(0, 10) : "Unlimited")}{renderField("Password Access", "Managed in Security Management -> Users")}</div>;
    }
  };

  return <div className="relative flex h-full min-h-0 overflow-hidden bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100"><button title={showDirectory ? "Hide Staff Directory" : "Show Staff Directory"} aria-label={showDirectory ? "Hide Staff Directory" : "Show Staff Directory"} onClick={() => setShowDirectory((visible) => !visible)} className="absolute bottom-5 left-5 z-40 rounded-lg border border-slate-300 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900">{showDirectory ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}</button><button title="Print staff form or physical ID" aria-label="Print staff form or physical ID" onClick={() => setShowPrint(true)} className="absolute bottom-5 left-16 z-40 rounded-lg border border-slate-300 bg-white p-2 shadow-lg dark:border-slate-700 dark:bg-slate-900"><Printer size={16} /></button>
    {showDirectory && <aside className="flex w-80 shrink-0 flex-col border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/70">
      <div className="space-y-3 border-b border-slate-200 p-4 dark:border-slate-800">
        <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Users size={18} className="text-indigo-600" /><span className="text-sm font-black">Staff Directory</span></div><div className="flex gap-1"><button title="Refresh staff" onClick={loadStaff} className="rounded-lg border border-slate-200 p-1.5 dark:border-slate-700"><RefreshCw size={14} /></button><button title="Create staff" onClick={() => { setShowNew(true); setCreateError(null); }} className="rounded-lg bg-indigo-600 p-1.5 text-white"><Plus size={14} /></button></div></div>
        <div className="relative"><Search size={14} className="absolute left-3 top-2.5 text-slate-400" /><input aria-label="Search staff" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search staff, role, branch..." className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-xs outline-none dark:border-slate-700 dark:bg-slate-800" /></div>
      </div>
      <div className="grid grid-cols-3 gap-2 border-b border-slate-200 p-3 text-center dark:border-slate-800"><div><div className="text-lg font-black">{staff.length}</div><div className="text-[10px] text-slate-500">Staff</div></div><div><div className="text-lg font-black text-emerald-600">{activeCount}</div><div className="text-[10px] text-slate-500">Active</div></div><div><div className="text-lg font-black text-indigo-600">{adminCount}</div><div className="text-[10px] text-slate-500">Admin</div></div></div>
      <div className="min-h-0 flex-1 overflow-y-auto">{loading ? <div className="p-6 text-xs text-slate-500">Loading staff directory...</div> : filteredStaff.map((person) => <button key={person.id} onClick={() => { setSelectedId(person.id); setActiveTab("overview"); }} className={`w-full border-b border-slate-100 p-3 text-left dark:border-slate-800 ${person.id === selectedId ? "border-l-4 border-l-indigo-600 bg-indigo-50 dark:bg-indigo-950/30" : "hover:bg-slate-50 dark:hover:bg-slate-800/50"}`}><div className="flex items-center justify-between"><span className="truncate text-xs font-bold">{displayValue(person.fullName, person.username)}</span><span className="text-[9px] font-mono text-indigo-600">{person.role}</span></div><div className="mt-1 flex justify-between text-[10px] text-slate-500"><span>{displayValue(person.designation, "Operator")}</span><span>{displayValue(person.branch, "No branch")}</span></div></button>)}</div>
    </aside>}
    <section className="min-w-0 flex-1 overflow-y-auto"><div className="border-b border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900/70"><div className="flex flex-wrap items-start justify-between gap-4"><div><div className="flex items-center gap-2 text-xs uppercase tracking-widest text-indigo-600"><ShieldCheck size={14} />Staff 360</div><h1 className="mt-1 text-xl font-black">{displayValue(selected.fullName, "Staff & User Access Management")}</h1><p className="mt-1 text-xs text-slate-500">Identity, employment, access scope, sensitive data, sessions, audit, and lifecycle governance.</p></div><div className="flex items-center gap-2"><button id="staff-floor-sales-btn" type="button" onClick={() => setShowFloorSalesModal(true)} className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700" title="Manage login-less floor salespeople & POS tags"><Users size={14} className="text-[#0B2D6B]" />Floor Salespeople</button><button id="staff-commissions-btn" type="button" onClick={() => setShowCommissionModal(true)} className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700" title="Commission Payouts & Performance Leaderboard"><WalletCards size={14} className="text-indigo-600" />Commissions</button><button id="staff-attendance-modal-btn" type="button" onClick={() => setShowAttendanceModal(true)} className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700" title="Attendance Ledger & Clock Times"><CalendarDays size={14} className="text-indigo-600" />Attendance Studio</button><button id="staff-muster-roll-btn" type="button" onClick={() => onNavigate?.("muster-roll")} className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700" title="Form II Muster Roll & Monthly Wage Reconciliation"><CalendarDays size={14} className="text-indigo-600" />Muster Roll & Wages</button><div className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-xs dark:border-slate-700"><CheckCircle2 size={14} className="text-emerald-500" />{currentUser?.role || "Authorized operator"}</div>{selectedId && !isEditing && <button onClick={() => { setIsEditing(true); setEditError(null); }} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white">Edit Staff</button>}{isEditing && <><button onClick={() => { setIsEditing(false); setEditError(null); }} className="rounded-lg border px-3 py-2 text-xs">Cancel</button><button disabled={saving} onClick={handleSave} className="rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white">{saving ? "Saving..." : "Save Changes"}</button></>}</div></div>{isEditing && (
          <div className="mt-4 rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 dark:border-indigo-900 dark:bg-indigo-950/20">
            {editError && (
              <div className="mb-3 flex items-start justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
                <div className="flex items-start gap-2">
                  <AlertCircle size={16} className="mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
                  <div>
                    <span className="font-bold">Unable to Save Changes: </span>
                    <span>{editError}</span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setEditError(null)}
                  className="rounded p-0.5 text-rose-500 hover:bg-rose-100 hover:text-rose-700 dark:hover:bg-rose-900"
                >
                  <X size={14} />
                </button>
              </div>
            )}
            <div className="mb-3 flex items-center justify-between border-b border-indigo-100 pb-2 dark:border-indigo-900/50">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setActiveEditSubTab("general")}
                  className={`rounded-lg px-3 py-1 text-xs font-bold transition-all ${
                    activeEditSubTab === "general"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  General Info
                </button>
                <button
                  type="button"
                  onClick={() => setActiveEditSubTab("bank")}
                  className={`rounded-lg px-3 py-1 text-xs font-bold transition-all ${
                    activeEditSubTab === "bank"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  Bank Remittance
                </button>
                <button
                  type="button"
                  onClick={() => setActiveEditSubTab("kyc")}
                  className={`rounded-lg px-3 py-1 text-xs font-bold transition-all ${
                    activeEditSubTab === "kyc"
                      ? "bg-indigo-600 text-white shadow-sm"
                      : "bg-white text-slate-700 hover:bg-slate-100 dark:bg-slate-800 dark:text-slate-300"
                  }`}
                >
                  Statutory KYC
                </button>
              </div>
              <span className="text-[11px] text-slate-500">Editing {selected.fullName || "Staff"}</span>
            </div>

            {activeEditSubTab === "general" && (
              <div className="space-y-4">
                {/* Photo Upload Card */}
                <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5">
                  <div className="relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 flex items-center justify-center shadow-xs">
                    {editDraft.photo ? (
                      <img
                        src={editDraft.photo}
                        alt="Preview"
                        className="h-full w-full object-cover"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    ) : (
                      <UserRound size={32} className="text-slate-400" />
                    )}
                  </div>
                  <div className="flex-1 min-w-[240px] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">Staff Headshot Photo</span>
                      {editDraft.photo && (
                        <button
                          type="button"
                          disabled={photoUploading}
                          onClick={handleRemovePhoto}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 hover:text-rose-700"
                        >
                          <Trash2 size={11} /> Remove
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={photoFileInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/jpg"
                        onChange={handlePhotoFileUpload}
                        className="hidden"
                        id="staff-photo-upload-input"
                      />
                      <button
                        type="button"
                        disabled={photoUploading}
                        onClick={() => photoFileInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50 dark:bg-indigo-950/40 px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 transition-colors"
                      >
                        <Upload size={12} />
                        {photoUploading ? "Optimizing..." : "Upload Photo / Camera"}
                      </button>
                      <span className="text-[11px] text-slate-400">or URL:</span>
                      <input
                        aria-label="Staff Photo URL"
                        type="url"
                        value={editDraft.photo && !editDraft.photo.startsWith("data:") ? editDraft.photo : ""}
                        onChange={(e) => setEditDraft({ ...editDraft, photo: e.target.value })}
                        placeholder="https://... or /api/v1/staff/photos/..."
                        className="flex-1 min-w-[160px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
                      />
                    </div>
                    <div className="text-[10px] text-slate-400">
                      Supports JPG, PNG, WebP. Automatically converted and compressed for CR-80 ID badge printing.
                    </div>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-500">Full Name</label>
                    <input
                      aria-label="Edit full name"
                      value={editDraft.fullName}
                      onChange={(e) => setEditDraft({ ...editDraft, fullName: e.target.value })}
                      className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                      placeholder="Full name"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-500">Display Name</label>
                    <input
                      aria-label="Edit display name"
                      value={editDraft.displayName}
                      onChange={(e) => setEditDraft({ ...editDraft, displayName: e.target.value })}
                      className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                      placeholder="Display name"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-500">Department</label>
                    <input
                      aria-label="Edit department"
                      list="staff-departments-list"
                      value={editDraft.department}
                      onChange={(e) => setEditDraft({ ...editDraft, department: e.target.value })}
                      className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                      placeholder="Select or enter Department"
                    />
                    <datalist id="staff-departments-list">
                      {STANDARD_STAFF_DEPARTMENTS.map((dept) => (
                        <option key={dept} value={dept} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-500">Designation</label>
                    <input
                      aria-label="Edit designation"
                      list="staff-designations-list"
                      value={editDraft.designation}
                      onChange={(e) => setEditDraft({ ...editDraft, designation: e.target.value })}
                      className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                      placeholder="Select or enter Designation"
                    />
                    <datalist id="staff-designations-list">
                      {STANDARD_STAFF_DESIGNATIONS.map((desig) => (
                        <option key={desig} value={desig} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-500">Branch</label>
                    <input
                      aria-label="Edit branch"
                      value={editDraft.branch}
                      onChange={(e) => setEditDraft({ ...editDraft, branch: e.target.value })}
                      className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                      placeholder="Branch"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-500">Status</label>
                    <select
                      aria-label="Edit status"
                      value={editDraft.status}
                      onChange={(e) => setEditDraft({ ...editDraft, status: e.target.value })}
                      className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    >
                      <option>Active</option>
                      <option>Inactive</option>
                      <option>Suspended</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-slate-500">Account Expiry Date</label>
                    <input
                      aria-label="Edit account expiry date"
                      type="date"
                      value={editDraft.accountExpiresAt}
                      onChange={(e) => setEditDraft({ ...editDraft, accountExpiresAt: e.target.value })}
                      className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div className="flex items-center pt-5">
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={Boolean(editDraft.allowInBilling)}
                        onChange={(e) => setEditDraft({ ...editDraft, allowInBilling: e.target.checked })}
                        className="h-4 w-4 accent-[#0B2D6B]"
                      />
                      Allow in POS Billing Salesperson List
                    </label>
                  </div>
                </div>
              </div>
            )}

            {activeEditSubTab === "bank" && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Bank Name</label>
                  <input
                    aria-label="Edit bank name"
                    value={editDraft.bankName}
                    onChange={(e) => setEditDraft({ ...editDraft, bankName: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    placeholder="e.g. HDFC Bank, SBI, ICICI"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Account Number</label>
                  <input
                    aria-label="Edit account number"
                    value={editDraft.accountNumber}
                    onChange={(e) => setEditDraft({ ...editDraft, accountNumber: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                    placeholder="Account number"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">IFSC Code</label>
                  <input
                    aria-label="Edit IFSC code"
                    value={editDraft.ifscCode}
                    onChange={(e) => setEditDraft({ ...editDraft, ifscCode: e.target.value.toUpperCase() })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs font-mono uppercase dark:border-slate-700 dark:bg-slate-800"
                    placeholder="e.g. HDFC0001234"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Branch Name</label>
                  <input
                    aria-label="Edit bank branch"
                    value={editDraft.branchName}
                    onChange={(e) => setEditDraft({ ...editDraft, branchName: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    placeholder="Branch name or city"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Account Type</label>
                  <select
                    aria-label="Edit account type"
                    value={editDraft.accountType}
                    onChange={(e) => setEditDraft({ ...editDraft, accountType: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="Savings">Savings Account</option>
                    <option value="Salary">Salary Account</option>
                    <option value="Current">Current Account</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Beneficiary Name</label>
                  <input
                    aria-label="Edit beneficiary name"
                    value={editDraft.nameAsPerBank}
                    onChange={(e) => setEditDraft({ ...editDraft, nameAsPerBank: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    placeholder="Name as per bank records"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Payment Mode</label>
                  <select
                    aria-label="Edit payment mode"
                    value={editDraft.paymentMode}
                    onChange={(e) => setEditDraft({ ...editDraft, paymentMode: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="Bank Transfer">Bank Transfer (NEFT/RTGS)</option>
                    <option value="IMPS">Instant IMPS</option>
                    <option value="UPI">UPI Direct</option>
                    <option value="Cheque">Cheque</option>
                    <option value="Cash">Cash</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">UPI ID / VPA</label>
                  <input
                    aria-label="Edit UPI ID"
                    value={editDraft.upi}
                    onChange={(e) => setEditDraft({ ...editDraft, upi: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    placeholder="e.g. employee@okaxis"
                  />
                </div>
              </div>
            )}

            {activeEditSubTab === "kyc" && (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">PAN Number</label>
                  <input
                    aria-label="Edit PAN number"
                    value={editDraft.panNumber}
                    onChange={(e) => setEditDraft({ ...editDraft, panNumber: e.target.value.toUpperCase() })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs font-mono uppercase dark:border-slate-700 dark:bg-slate-800"
                    placeholder="e.g. ABCDE1234F"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Aadhaar Number</label>
                  <input
                    aria-label="Edit Aadhaar number"
                    value={editDraft.aadhaarNumber}
                    onChange={(e) => setEditDraft({ ...editDraft, aadhaarNumber: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                    placeholder="12-digit UID"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Blood Group</label>
                  <select
                    aria-label="Edit blood group"
                    value={editDraft.bloodGroup}
                    onChange={(e) => setEditDraft({ ...editDraft, bloodGroup: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="">Select Blood Group</option>
                    <option value="A+">A+</option>
                    <option value="A-">A-</option>
                    <option value="B+">B+</option>
                    <option value="B-">B-</option>
                    <option value="AB+">AB+</option>
                    <option value="AB-">AB-</option>
                    <option value="O+">O+</option>
                    <option value="O-">O-</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">EPFO UAN Number</label>
                  <input
                    aria-label="Edit UAN number"
                    value={editDraft.providentFundUan}
                    onChange={(e) => setEditDraft({ ...editDraft, providentFundUan: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                    placeholder="12-digit UAN"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">ESIC Insurance IP No</label>
                  <input
                    aria-label="Edit ESIC IP"
                    value={editDraft.esicNumber}
                    onChange={(e) => setEditDraft({ ...editDraft, esicNumber: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs font-mono dark:border-slate-700 dark:bg-slate-800"
                    placeholder="17-digit ESIC IP"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Marital Status</label>
                  <select
                    aria-label="Edit marital status"
                    value={editDraft.maritalStatus}
                    onChange={(e) => setEditDraft({ ...editDraft, maritalStatus: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                  >
                    <option value="Single">Single</option>
                    <option value="Married">Married</option>
                    <option value="Divorced">Divorced</option>
                    <option value="Widowed">Widowed</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Father / Spouse Name</label>
                  <input
                    aria-label="Edit father or spouse name"
                    value={editDraft.fatherSpouseName}
                    onChange={(e) => setEditDraft({ ...editDraft, fatherSpouseName: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    placeholder="Full name of father / spouse"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Emergency Contact Relation</label>
                  <input
                    aria-label="Edit emergency contact relation"
                    value={editDraft.emergencyContactRelation}
                    onChange={(e) => setEditDraft({ ...editDraft, emergencyContactRelation: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    placeholder="e.g. Spouse, Father, Mother, Brother"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold uppercase text-slate-500">Permanent Address</label>
                  <input
                    aria-label="Edit permanent address"
                    value={editDraft.permanentAddress}
                    onChange={(e) => setEditDraft({ ...editDraft, permanentAddress: e.target.value })}
                    className="mt-1 w-full rounded-lg border p-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                    placeholder="Permanent / Domicile Address"
                  />
                </div>
              </div>
            )}
          </div>
        )}<div className="mt-5 flex gap-1 overflow-x-auto">{STAFF_TABS.map((tab) => <button key={tab.id} onClick={() => setActiveTab(tab.id)} className={`flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold ${activeTab === tab.id ? "bg-indigo-600 text-white" : "text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"}`}>{tab.icon}{tab.label}</button>)}</div></div><div className="p-5">{renderTab()}</div></section>
    {showNew && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"><div className="w-full max-w-lg rounded-xl bg-white p-5 shadow-2xl dark:bg-slate-900"><div className="flex items-center justify-between"><h2 className="text-base font-black">Create Staff Account</h2><button title="Close" onClick={() => { setShowNew(false); setCreateError(null); }}>×</button></div><p className="mt-1 text-xs text-slate-500">An explicit temporary password is required. No default credentials are generated.</p>{createError && (<div className="mt-3 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900/50 dark:bg-rose-950/40 dark:text-rose-300"><AlertCircle size={15} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" /><div className="flex-1 font-medium leading-relaxed">{createError}</div></div>)}<div className="mt-5 grid gap-3 sm:grid-cols-2"><input aria-label="Full name" placeholder="Full name" value={newStaff.fullName} onChange={(e) => { setNewStaff({ ...newStaff, fullName: e.target.value }); setCreateError(null); }} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" /><input aria-label="Username" placeholder="Username" value={newStaff.username} onChange={(e) => { setNewStaff({ ...newStaff, username: e.target.value }); setCreateError(null); }} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" /><input aria-label="Email" placeholder="Email address (optional)" value={newStaff.email} onChange={(e) => { setNewStaff({ ...newStaff, email: e.target.value }); setCreateError(null); }} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" /><input aria-label="Temporary password" type="password" placeholder="Temporary password" value={newStaff.password} onChange={(e) => { setNewStaff({ ...newStaff, password: e.target.value }); setCreateError(null); }} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800" /><select aria-label="Role" value={newStaff.role} onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })} className="rounded-lg border p-2 text-sm dark:border-slate-700 dark:bg-slate-800">{SYSTEM_CORE_ROLES.map((r) => (<option key={r.value} value={r.value}>{r.label}</option>))}</select><p className="text-[11px] text-slate-500 sm:col-span-2">Password must be at least 8 characters with 1 uppercase, 1 lowercase, 1 number, and 1 special symbol (e.g. Staff@2026).</p></div><div className="mt-5 flex justify-end gap-2"><button onClick={() => { setShowNew(false); setCreateError(null); }} className="rounded-lg border px-3 py-2 text-xs">Cancel</button><button disabled={creatingStaff} onClick={handleCreate} className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{creatingStaff ? "Creating..." : "Create Staff"}</button></div></div></div>}
    {showPrint && <StaffPrintModal isOpen={showPrint} onClose={() => setShowPrint(false)} staff={selected} />}
    {showCommissionModal && (
      <CommissionStudioModal
        isOpen={showCommissionModal}
        onClose={() => setShowCommissionModal(false)}
        onNotification={onNotification ? (title, msg, type) => onNotification(title, msg, type === "info" ? "info" : type) : undefined}
      />
    )}
    {showFloorSalesModal && (
      <FloorSalespeopleModal
        isOpen={showFloorSalesModal}
        onClose={() => setShowFloorSalesModal(false)}
        onNotification={onNotification ? (title, msg, type) => onNotification(title, msg, type) : undefined}
      />
    )}
    {showAttendanceModal && (
      <EmployeeAttendanceModal
        isOpen={showAttendanceModal}
        onClose={() => setShowAttendanceModal(false)}
        initialUserId={selectedId}
        onNotification={onNotification ? (title, msg, type) => onNotification(title, msg, type === "info" ? "info" : type) : undefined}
      />
    )}
  </div>;
};

export const StaffMasterWs = withCapability(StaffMasterWsBase, {
  entity: "hr_domain",
  capability: "hr.staff_master",
  role: "CANONICAL",
  canonicalOwner: "StaffMasterWs.tsx",
  decisionId: "ADR-HR-001",
});

export default StaffMasterWs;
