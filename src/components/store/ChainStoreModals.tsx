/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.4.0
 * Created      : 2026-12-25
 * Modified     : 2026-12-25
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Store Governance Modals — Add/Edit HO Chain Store & Multi-Brand Visibility Policy
 */

import React, { useEffect, useState } from "react";
import { Building2, Eye, X, ShieldCheck } from "lucide-react";
import {
  chainStoreService,
  type ChainNetworkNode,
  type VisibilityMetadataDto,
  type VisibilityScopeProfileDto,
} from "../../services/chainStoreService";
import { toFriendlyError } from "../../utils/userMessages";

interface ChainStoreEditorModalProps {
  open: boolean;
  editingNode: ChainNetworkNode | null;
  metadata: VisibilityMetadataDto;
  existingGroups: string[];
  onClose: () => void;
  onSaved: () => void;
  onNotify?: (title: string, msg: string, type?: "success" | "error" | "info" | "warning") => void;
}

export const ChainStoreEditorModal: React.FC<ChainStoreEditorModalProps> = ({
  open,
  editingNode,
  metadata,
  existingGroups,
  onClose,
  onSaved,
  onNotify,
}) => {
  const isNewBranch = !editingNode;
  const isBranchEditable = isNewBranch || editingNode?.node_kind === "INTERNAL_BRANCH";

  const [saving, setSaving] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [nodeType, setNodeType] = useState("COCO_RETAIL");
  const [visGroup, setVisGroup] = useState("MAIN_CHAIN");
  const [city, setCity] = useState("");
  const [stateName, setStateName] = useState("");
  const [gstin, setGstin] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [isActive, setIsActive] = useState(true);

  const [allowInward, setAllowInward] = useState(true);
  const [allowOutward, setAllowOutward] = useState(true);
  const [allowIndent, setAllowIndent] = useState(true);
  const [parentBranchId, setParentBranchId] = useState("");
  const [linkedCustomerId, setLinkedCustomerId] = useState("");
  const [linkedVendorId, setLinkedVendorId] = useState("");
  const [buyingFactor, setBuyingFactor] = useState("1.0000");
  const [sellingFactor, setSellingFactor] = useState("1.0000");
  const [transferMarkup, setTransferMarkup] = useState("0");
  const [creditLimit, setCreditLimit] = useState("");
  const [franchiseMargin, setFranchiseMargin] = useState("");
  const [compCode, setCompCode] = useState("");
  const [environment, setEnvironment] = useState("Retail");
  const [syncMode, setSyncMode] = useState("ONLINE");
  const [bankName, setBankName] = useState("");
  const [bankAcct, setBankAcct] = useState("");

  useEffect(() => {
    if (!open) return;
    if (editingNode) {
      setCode(editingNode.store_code);
      setName(editingNode.store_name);
      setNodeType(editingNode.policy.chain_node_type || "COCO_RETAIL");
      setVisGroup(editingNode.policy.visibility_group_code || "MAIN_CHAIN");
      setCity(editingNode.city || "");
      setStateName(editingNode.state || "");
      setGstin(editingNode.gstin || "");
      setAddress(editingNode.address || "");
      setPhone(editingNode.phone || "");
      setEmail(editingNode.email || "");
      setIsDefault(editingNode.is_default);
      setIsActive(editingNode.status === "ACTIVE");
      setAllowInward(editingNode.policy.allow_goods_inward);
      setAllowOutward(editingNode.policy.allow_goods_outward);
      setAllowIndent(editingNode.policy.allow_inter_branch_indent);
      setParentBranchId(editingNode.policy.parent_branch_id || "");
      setLinkedCustomerId(editingNode.policy.linked_customer_id || "");
      setLinkedVendorId(editingNode.policy.linked_vendor_id || "");
      setBuyingFactor(String(editingNode.policy.buying_factor ?? 1));
      setSellingFactor(String(editingNode.policy.selling_factor ?? 1));
      setTransferMarkup(String(editingNode.policy.transfer_markup_pct ?? 0));
      setCreditLimit(editingNode.policy.credit_limit != null ? String(editingNode.policy.credit_limit) : "");
      setFranchiseMargin(editingNode.policy.franchise_margin_pct != null ? String(editingNode.policy.franchise_margin_pct) : "");
      setCompCode(editingNode.policy.shoper_comp_code || "");
      setEnvironment(editingNode.policy.shoper_environment || "Retail");
      setSyncMode(editingNode.policy.sync_mode || "ONLINE");
      setBankName(String(editingNode.policy.settlement_bank_json?.bank_name || ""));
      setBankAcct(String(editingNode.policy.settlement_bank_json?.account_no || ""));
    } else {
      setCode("");
      setName("");
      setNodeType("COCO_RETAIL");
      setVisGroup("MAIN_CHAIN");
      setCity("");
      setStateName("");
      setGstin("");
      setAddress("");
      setPhone("");
      setEmail("");
      setIsDefault(false);
      setIsActive(true);
      setAllowInward(true);
      setAllowOutward(true);
      setAllowIndent(true);
      setParentBranchId("");
      setLinkedCustomerId("");
      setLinkedVendorId("");
      setBuyingFactor("1.0000");
      setSellingFactor("1.0000");
      setTransferMarkup("0");
      setCreditLimit("");
      setFranchiseMargin("");
      setCompCode("");
      setEnvironment("Retail");
      setSyncMode("ONLINE");
      setBankName("");
      setBankAcct("");
    }
  }, [open, editingNode]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim() || !name.trim()) {
      onNotify?.("Validation", "Store code and name are required.", "warning");
      return;
    }
    setSaving(true);
    try {
      const commonPolicy = {
        chain_store_code: code.trim().toUpperCase(),
        chain_store_name: name.trim(),
        chain_node_type: nodeType,
        parent_branch_id: parentBranchId || null,
        visibility_group_code: visGroup.trim().toUpperCase() || "MAIN_CHAIN",
        allow_goods_inward: allowInward,
        allow_goods_outward: allowOutward,
        allow_inter_branch_indent: allowIndent,
        is_ho: nodeType === "HEAD_OFFICE",
        linked_customer_id: linkedCustomerId || null,
        linked_vendor_id: linkedVendorId || null,
        buying_factor: Number(buyingFactor) || 1,
        selling_factor: Number(sellingFactor) || 1,
        transfer_markup_pct: Number(transferMarkup) || 0,
        credit_limit: creditLimit.trim() ? Number(creditLimit) : null,
        franchise_margin_pct: franchiseMargin.trim() ? Number(franchiseMargin) : null,
        shoper_comp_code: compCode.trim().toUpperCase() || null,
        shoper_environment: environment,
        sync_mode: syncMode,
        settlement_bank_json: {
          ...(editingNode?.policy?.settlement_bank_json || {}),
          bank_name: bankName.trim() || undefined,
          account_no: bankAcct.trim() || undefined,
        },
      };

      if (isBranchEditable) {
        const payload = {
          code: code.trim().toUpperCase(),
          name: name.trim(),
          city: city.trim() || null,
          state: stateName.trim() || null,
          gstin: gstin.trim().toUpperCase() || null,
          address: address.trim() || null,
          phone: phone.trim() || null,
          email: email.trim() || null,
          is_default: isDefault,
          is_active: isActive,
          ...commonPolicy,
        };
        if (editingNode) {
          await chainStoreService.updateBranch(editingNode.canonical_id, payload);
        } else {
          await chainStoreService.createBranch(payload);
        }
      } else if (editingNode) {
        await chainStoreService.upsertNodePolicy(editingNode.node_kind, editingNode.canonical_id, commonPolicy);
      }

      onNotify?.("Chain Store Saved", `${code.trim().toUpperCase()} governance settings updated.`, "success");
      onSaved();
      onClose();
    } catch (err) {
      onNotify?.("Unable to Save Chain Store", toFriendlyError(err), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#0B2D6B] px-6 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Building2 className="h-5 w-5 text-orange-400" />
            <div>
              <h3 className="text-sm font-bold">
                {editingNode ? `Edit Chain Policy · ${editingNode.store_code}` : "Add New HO / Chain Store Branch"}
              </h3>
              <p className="text-[11px] text-slate-200">
                Configure store classification, stock movement gates, visibility zone, and franchise/sync terms
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-200 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-5 overflow-y-auto p-6 text-xs text-slate-700">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block font-semibold">Store / Branch Code *</label>
              <input
                type="text"
                data-field-key="branch_code"
                required
                disabled={!isBranchEditable}
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="e.g. HO-MUM or BR-002"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase disabled:bg-slate-100"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block font-semibold">Store / Branch Name *</label>
              <input
                type="text"
                data-field-key="branch_name"
                required
                disabled={!isBranchEditable}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Flagship Linking Road Store"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs disabled:bg-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block font-semibold">Chain Store Type</label>
              <select
                value={nodeType}
                onChange={(e) => setNodeType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="HEAD_OFFICE">Head Office (HO)</option>
                <option value="COCO_RETAIL">COCO Retail Showroom</option>
                <option value="FOFO_FRANCHISE">FOFO Franchisee Store</option>
                <option value="WAREHOUSE">Warehouse / Godown</option>
                <option value="DISTRIBUTION_POINT">Distribution Point / Hub</option>
                <option value="SIS_PARTNER">SIS / Partner Store</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Stock Visibility Group</label>
              <input
                list="visibility-groups-list"
                data-field-key="visibility_group_code"
                value={visGroup}
                onChange={(e) => setVisGroup(e.target.value.toUpperCase())}
                placeholder="e.g. MUMBAI_SOUTH"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
              />
              <datalist id="visibility-groups-list">
                {existingGroups.map((g) => (
                  <option key={g} value={g} />
                ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Reporting Parent Branch</label>
              <select
                value={parentBranchId}
                onChange={(e) => setParentBranchId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="">None (Top Level)</option>
                {metadata.branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {isBranchEditable && (
            <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 md:grid-cols-3">
              <div>
                <label className="mb-1 block font-semibold">City</label>
                <input
                  type="text"
                  data-field-key="city"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">State</label>
                <input
                  type="text"
                  data-field-key="state"
                  value={stateName}
                  onChange={(e) => setStateName(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">GSTIN</label>
                <input
                  type="text"
                  data-field-key="gstin"
                  value={gstin}
                  onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs uppercase"
                />
              </div>
              <div className="md:col-span-2">
                <label className="mb-1 block font-semibold">Mailing Address</label>
                <input
                  type="text"
                  data-field-key="address_line1"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Phone</label>
                <input
                  type="text"
                  data-field-key="phone"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                />
              </div>
            </div>
          )}

          {/* Transfer & Sync Gates */}
          <div className="rounded-lg border border-slate-200 p-4">
            <h4 className="mb-3 font-bold text-slate-900">Stock Movement Gates & Inter-Store Exchange</h4>
            <div className="mb-4 flex flex-wrap gap-6">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={allowInward}
                  onChange={(e) => setAllowInward(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0B2D6B]"
                />
                Allow Goods Inwards from this Node
              </label>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={allowOutward}
                  onChange={(e) => setAllowOutward(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0B2D6B]"
                />
                Allow Goods Outwards to this Node
              </label>
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={allowIndent}
                  onChange={(e) => setAllowIndent(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300 text-[#0B2D6B]"
                />
                Allow Inter-Branch Indent
              </label>
              {isBranchEditable && (
                <label className="flex items-center gap-2 font-medium">
                  <input
                    type="checkbox"
                    checked={isDefault}
                    onChange={(e) => setIsDefault(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#0B2D6B]"
                  />
                  Default Company Branch
                </label>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
              <div>
                <label className="mb-1 block font-semibold">Partner Comp Code</label>
                <input
                  type="text"
                  data-field-key="shoper_comp_code"
                  value={compCode}
                  onChange={(e) => setCompCode(e.target.value.toUpperCase())}
                  placeholder="e.g. A01"
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs uppercase"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Environment</label>
                <select
                  value={environment}
                  onChange={(e) => setEnvironment(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                >
                  <option value="Retail">Retail POS</option>
                  <option value="Distributor">Distributor / HO</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block font-semibold">Buying Factor</label>
                <input
                  type="number"
                  data-field-key="buying_factor"
                  step="0.0001"
                  min="0.0001"
                  value={buyingFactor}
                  onChange={(e) => setBuyingFactor(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold">Selling Factor</label>
                <input
                  type="number"
                  data-field-key="selling_factor"
                  step="0.0001"
                  min="0.0001"
                  value={sellingFactor}
                  onChange={(e) => setSellingFactor(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-1.5 font-mono text-xs"
                />
              </div>
            </div>
          </div>

          {/* Franchisee & B2B Settlement Links */}
          <div className="grid grid-cols-1 gap-4 rounded-lg border border-slate-200 bg-slate-50 p-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block font-semibold">Linked B2B / Franchisee Customer</label>
              <select
                value={linkedCustomerId}
                onChange={(e) => setLinkedCustomerId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="">None (Internal Only)</option>
                {metadata.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.code} — {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Linked HO Supplier / Principal</label>
              <select
                value={linkedVendorId}
                onChange={(e) => setLinkedVendorId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="">None</option>
                {metadata.principals.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.code} — {p.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Sync Mode</label>
              <select
                value={syncMode}
                onChange={(e) => setSyncMode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              >
                <option value="ONLINE">Real-Time Online Sync</option>
                <option value="SCHEDULED">Scheduled Batch Sync</option>
                <option value="OFFLINE_PT">Offline PT Flat-File Exchange</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Franchise Credit Limit (₹)</label>
              <input
                type="number"
                data-field-key="credit_limit"
                step="0.01"
                value={creditLimit}
                onChange={(e) => setCreditLimit(e.target.value)}
                placeholder="Optional"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Franchise / SIS Margin %</label>
              <input
                type="number"
                data-field-key="franchise_margin_pct"
                step="0.01"
                value={franchiseMargin}
                onChange={(e) => setFranchiseMargin(e.target.value)}
                placeholder="e.g. 22.5"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Settlement Bank / Account Ref</label>
              <input
                type="text"
                data-field-key="settlement_bank_ref"
                value={bankName ? `${bankName}${bankAcct ? ` · ${bankAcct}` : ""}` : bankAcct}
                onChange={(e) => {
                  const parts = e.target.value.split("·");
                  setBankName((parts[0] || "").trim());
                  setBankAcct((parts[1] || "").trim());
                }}
                placeholder="Bank Name · A/C No."
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#F16906] px-5 py-2 font-bold text-white shadow-xs hover:bg-[#d85c04] disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Chain Store"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface VisibilityProfileModalProps {
  open: boolean;
  editingProfile: VisibilityScopeProfileDto | null;
  metadata: VisibilityMetadataDto;
  existingGroups: string[];
  onClose: () => void;
  onSaved: () => void;
  onNotify?: (title: string, msg: string, type?: "success" | "error" | "info" | "warning") => void;
}

export const VisibilityProfileModal: React.FC<VisibilityProfileModalProps> = ({
  open,
  editingProfile,
  metadata,
  existingGroups,
  onClose,
  onSaved,
  onNotify,
}) => {
  const [saving, setSaving] = useState(false);
  const [profileCode, setProfileCode] = useState("");
  const [name, setName] = useState("");
  const [subjectType, setSubjectType] = useState("ROLE");
  const [subjectId, setSubjectId] = useState("MANAGER");
  const [scopeMode, setScopeMode] = useState<"ALL_ACCESS" | "SCOPED">("SCOPED");
  const [selectedGroups, setSelectedGroups] = useState<string[]>([]);
  const [selectedBranches, setSelectedBranches] = useState<string[]>([]);
  const [selectedWarehouses, setSelectedWarehouses] = useState<string[]>([]);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedPrincipals, setSelectedPrincipals] = useState<string[]>([]);
  const [maskCost, setMaskCost] = useState(true);
  const [allowCrossChain, setAllowCrossChain] = useState(true);
  const [isActive, setIsActive] = useState(true);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!open) return;
    if (editingProfile) {
      setProfileCode(editingProfile.profile_code);
      setName(editingProfile.name);
      setSubjectType(editingProfile.subject_type);
      setSubjectId(editingProfile.subject_id);
      setScopeMode(editingProfile.scope_mode);
      setSelectedGroups(editingProfile.allowed_visibility_groups || []);
      setSelectedBranches(editingProfile.allowed_branch_ids || []);
      setSelectedWarehouses(editingProfile.allowed_warehouse_ids || []);
      setSelectedBrands(editingProfile.allowed_brands || []);
      setSelectedPrincipals(editingProfile.allowed_principal_ids || []);
      setMaskCost(editingProfile.mask_cost_and_margin);
      setAllowCrossChain(editingProfile.allow_cross_chain_stock_view);
      setIsActive(editingProfile.is_active);
      setNotes(editingProfile.notes || "");
    } else {
      setProfileCode("");
      setName("");
      setSubjectType("USER");
      setSubjectId(metadata.users[0]?.id || "PROMOTER");
      setScopeMode("SCOPED");
      setSelectedGroups([]);
      setSelectedBranches([]);
      setSelectedWarehouses([]);
      setSelectedBrands([]);
      setSelectedPrincipals([]);
      setMaskCost(true);
      setAllowCrossChain(true);
      setIsActive(true);
      setNotes("");
    }
  }, [open, editingProfile, metadata.users]);

  if (!open) return null;

  const toggleArr = (arr: string[], val: string, setter: (next: string[]) => void) => {
    setter(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profileCode.trim() || !name.trim() || !subjectId.trim()) {
      onNotify?.("Validation", "Profile code, name, and target subject are required.", "warning");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        profile_code: profileCode.trim().toUpperCase(),
        name: name.trim(),
        subject_type: subjectType,
        subject_id: subjectId.trim(),
        scope_mode: scopeMode,
        allowed_visibility_groups: selectedGroups,
        allowed_branch_ids: selectedBranches,
        allowed_warehouse_ids: selectedWarehouses,
        allowed_customer_store_ids: editingProfile?.allowed_customer_store_ids || [],
        allowed_brands: selectedBrands,
        allowed_principal_ids: selectedPrincipals,
        allowed_categories: editingProfile?.allowed_categories || [],
        mask_cost_and_margin: maskCost,
        allow_cross_chain_stock_view: allowCrossChain,
        is_active: isActive,
        notes: notes.trim() || null,
      };
      if (editingProfile) {
        await chainStoreService.updateVisibilityProfile(editingProfile.id, payload);
      } else {
        await chainStoreService.createVisibilityProfile(payload);
      }
      onNotify?.("Visibility Policy Saved", `${profileCode.trim().toUpperCase()} is now active.`, "success");
      onSaved();
      onClose();
    } catch (err) {
      onNotify?.("Unable to Save Policy", toFriendlyError(err), "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#0B2D6B] px-6 py-4 text-white">
          <div className="flex items-center gap-2.5">
            <Eye className="h-5 w-5 text-orange-400" />
            <div>
              <h3 className="text-sm font-bold">
                {editingProfile ? `Edit Visibility Policy · ${editingProfile.profile_code}` : "Create Multi-Brand & Principal Visibility Policy"}
              </h3>
              <p className="text-[11px] text-slate-200">
                Isolate Brand Promoters, Franchisees, and Principals to their authorized Brands, Nodes & Visibility Groups
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-slate-200 hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-6 text-xs text-slate-700">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block font-semibold">Profile Code *</label>
              <input
                type="text"
                data-field-key="visibility_profile_code"
                required
                value={profileCode}
                onChange={(e) => setProfileCode(e.target.value.toUpperCase())}
                placeholder="e.g. CAMPUS_MUM_REP"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs uppercase"
              />
            </div>
            <div className="md:col-span-2">
              <label className="mb-1 block font-semibold">Policy Name *</label>
              <input
                type="text"
                data-field-key="visibility_profile_name"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Campus Footwear Promoter — West Zone"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block font-semibold">Applies To</label>
              <select
                value={subjectType}
                onChange={(e) => setSubjectType(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="USER">Specific Staff / Portal User</option>
                <option value="ROLE">User Role</option>
                <option value="PROMOTER">Brand Promoter</option>
                <option value="FRANCHISEE">Franchisee</option>
                <option value="PRINCIPAL">Principal / Brand Owner</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block font-semibold">Target Subject *</label>
              {subjectType === "USER" ? (
                <select
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                >
                  <option value="">Select user...</option>
                  {metadata.users.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.full_name || u.username} ({u.role})
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  data-field-key="visibility_subject_id"
                  value={subjectId}
                  onChange={(e) => setSubjectId(e.target.value)}
                  placeholder="e.g. CASHIER, MANAGER, PROMOTER"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs"
                />
              )}
            </div>
            <div>
              <label className="mb-1 block font-semibold">Access Mode</label>
              <select
                value={scopeMode}
                onChange={(e) => setScopeMode(e.target.value as "ALL_ACCESS" | "SCOPED")}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              >
                <option value="SCOPED">Scoped (Enforce Brands/Principals/Nodes)</option>
                <option value="ALL_ACCESS">All Access (HO Central Merchandiser)</option>
              </select>
            </div>
          </div>

          {scopeMode === "SCOPED" && (
            <div className="space-y-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div>
                <div className="mb-1.5 font-semibold text-slate-900">Allowed Brands (Leave empty for all)</div>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                  {metadata.brands.length === 0 ? (
                    <span className="text-slate-400">No brands indexed yet.</span>
                  ) : (
                    metadata.brands.map((b) => {
                      const active = selectedBrands.includes(b);
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => toggleArr(selectedBrands, b, setSelectedBrands)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? "border-[#0B2D6B] bg-[#0B2D6B] text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {b}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div>
                <div className="mb-1.5 font-semibold text-slate-900">Allowed Principals / Suppliers (Resolves Catalog Assignments)</div>
                <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
                  {metadata.principals.length === 0 ? (
                    <span className="text-slate-400">No principals or suppliers loaded.</span>
                  ) : (
                    metadata.principals.slice(0, 40).map((p) => {
                      const active = selectedPrincipals.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => toggleArr(selectedPrincipals, p.id, setSelectedPrincipals)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                            active
                              ? "border-[#0B2D6B] bg-[#0B2D6B] text-white"
                              : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                          }`}
                        >
                          {p.name}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div>
                  <div className="mb-1.5 font-semibold text-slate-900">Allowed Visibility Groups</div>
                  <div className="flex flex-wrap gap-1.5">
                    {existingGroups.map((g) => {
                      const active = selectedGroups.includes(g);
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => toggleArr(selectedGroups, g, setSelectedGroups)}
                          className={`rounded-full border px-2.5 py-1 font-mono text-[11px] font-medium ${
                            active
                              ? "border-[#0B2D6B] bg-[#0B2D6B] text-white"
                              : "border-slate-300 bg-white text-slate-700"
                          }`}
                        >
                          {g}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <div className="mb-1.5 font-semibold text-slate-900">Allowed Branches</div>
                  <div className="flex max-h-24 flex-wrap gap-1.5 overflow-y-auto">
                    {metadata.branches.map((br) => {
                      const active = selectedBranches.includes(br.id);
                      return (
                        <button
                          key={br.id}
                          type="button"
                          onClick={() => toggleArr(selectedBranches, br.id, setSelectedBranches)}
                          className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                            active
                              ? "border-[#0B2D6B] bg-[#0B2D6B] text-white"
                              : "border-slate-300 bg-white text-slate-700"
                          }`}
                        >
                          {br.code} · {br.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="flex flex-wrap gap-6 rounded-lg border border-slate-200 p-3.5">
            <label className="flex items-center gap-2 font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={maskCost}
                onChange={(e) => setMaskCost(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#0B2D6B]"
              />
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Mask Landing Cost & Gross Margin %
            </label>
            <label className="flex items-center gap-2 font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={allowCrossChain}
                onChange={(e) => setAllowCrossChain(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#0B2D6B]"
              />
              Allow Stock across Chain Lookup
            </label>
            <label className="flex items-center gap-2 font-semibold text-slate-800">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-[#0B2D6B]"
              />
              Policy Active
            </label>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-[#F16906] px-5 py-2 font-bold text-white shadow-xs hover:bg-[#d85c04] disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save Visibility Policy"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
