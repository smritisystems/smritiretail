/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 7.2.0
 * Created      : 2026-12-20
 * Modified     : 2026-12-20
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 * Capability    : @SmritiCapability(entity="customer", capability="customer.crud", role="SPECIALIZED_UI", canonicalOwner="src/components/customer/CustMasterWs.tsx")
 */

import React from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  Edit3,
  GitBranch,
  Network,
  Search,
  XCircle,
} from "lucide-react";
import { CustomerDirectoryItem } from "./types.ts";
import { CustomerDirectoryRelationshipCell } from "./CustomerDirectoryRelationshipCell.tsx";

export type DirectoryRelationshipFilter = "all" | "parent" | "child" | "standalone";
export type DirectorySortField =
  | "name"
  | "code"
  | "status"
  | "customer_group"
  | "child_count"
  | "relationship";

export interface CustomerDirectoryPanelProps {
  directoryItems: CustomerDirectoryItem[];
  directoryTotal: number;
  directoryPage: number;
  directoryPageSize: number;
  directoryQuery: string;
  directoryStatus: string;
  directoryRelationship: DirectoryRelationshipFilter;
  directoryParentFilter: { id: string; name: string; code?: string | null } | null;
  directorySortBy: DirectorySortField;
  directorySortDir: "asc" | "desc";
  isDirectoryLoading: boolean;
  directoryError: string;
  onQueryChange: (query: string) => void;
  onRelationshipChange: (relationship: DirectoryRelationshipFilter) => void;
  onStatusChange: (status: string) => void;
  onClearParentFilter: () => void;
  onFilterByParent: (parent: { id: string; name: string; code?: string | null }) => void;
  onToggleSort: (field: DirectorySortField) => void;
  onPageChange: (nextPage: number) => void;
  onOpenSearchModal: () => void;
  onOpenHierarchy: (customer: CustomerDirectoryItem) => void;
  onOpenCustomer: (customer: CustomerDirectoryItem, intent?: "view" | "edit" | "360") => void;
}

export const CustomerDirectoryPanel: React.FC<CustomerDirectoryPanelProps> = ({
  directoryItems,
  directoryTotal,
  directoryPage,
  directoryPageSize,
  directoryQuery,
  directoryStatus,
  directoryRelationship,
  directoryParentFilter,
  directorySortBy,
  directorySortDir,
  isDirectoryLoading,
  directoryError,
  onQueryChange,
  onRelationshipChange,
  onStatusChange,
  onClearParentFilter,
  onFilterByParent,
  onToggleSort,
  onPageChange,
  onOpenSearchModal,
  onOpenHierarchy,
  onOpenCustomer,
}) => {
  const renderSortIcon = (field: DirectorySortField) => {
    if (directorySortBy !== field) {
      return <ArrowUpDown size={10} className="opacity-40" />;
    }
    return directorySortDir === "asc" ? (
      <ArrowUp size={11} className="text-[#00355f]" />
    ) : (
      <ArrowDown size={11} className="text-[#00355f]" />
    );
  };

  const getAriaSort = (field: DirectorySortField) =>
    directorySortBy === field ? (directorySortDir === "asc" ? "ascending" : "descending") : "none";

  return (
    <div className="flex-1 bg-white dark:bg-[#191c1e] border border-[#c6c6cd] dark:border-[#45464d] rounded-2xl shadow-xs overflow-hidden flex flex-col">
      <div className="p-3.5 bg-[#f2f4f6] dark:bg-[#131b2e] border-b border-[#c6c6cd] dark:border-[#45464d] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2">
          <span className="font-bold text-xs uppercase tracking-wider text-[#00355f] dark:text-[#8ebdf9]">
            Customer Directory ({directoryTotal} Accounts)
          </span>
          {directoryParentFilter && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200 rounded-lg text-xs font-semibold">
              <GitBranch size={13} className="text-indigo-600 dark:text-indigo-400" />
              <span>
                Filtered to children of: <strong>{directoryParentFilter.name}</strong>{" "}
                {directoryParentFilter.code ? `(${directoryParentFilter.code})` : ""}
              </span>
              <button
                type="button"
                onClick={onClearParentFilter}
                className="ml-1 p-0.5 hover:bg-indigo-200 dark:hover:bg-indigo-800 rounded text-indigo-700 dark:text-indigo-300"
                title="Clear parent filter"
                aria-label="Clear parent filter"
              >
                <XCircle size={13} />
              </button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="relative">
            <span className="sr-only">Search customer directory</span>
            <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              value={directoryQuery}
              onChange={event => onQueryChange(event.target.value)}
              placeholder="Search name, code, parent or phone"
              className="pl-8 pr-2 py-1.5 bg-white dark:bg-[#191c1e] border border-[#c6c6cd] dark:border-[#45464d] rounded-lg text-xs w-56 focus:outline-none focus:ring-1 focus:ring-[#00355f]"
            />
          </label>
          <label className="sr-only" htmlFor="customer-directory-relationship">
            Filter by relationship
          </label>
          <select
            id="customer-directory-relationship"
            data-testid="customer-directory-relationship-select"
            value={directoryRelationship}
            onChange={event =>
              onRelationshipChange(event.target.value as DirectoryRelationshipFilter)
            }
            className="px-2 py-1.5 bg-white dark:bg-[#191c1e] border border-[#c6c6cd] dark:border-[#45464d] rounded-lg text-xs font-medium"
          >
            <option value="all">All relationships</option>
            <option value="parent">Parent accounts</option>
            <option value="child">Child accounts</option>
            <option value="standalone">Standalone accounts</option>
          </select>
          <label className="sr-only" htmlFor="customer-directory-status">
            Filter by status
          </label>
          <select
            id="customer-directory-status"
            value={directoryStatus}
            onChange={event => onStatusChange(event.target.value)}
            className="px-2 py-1.5 bg-white dark:bg-[#191c1e] border border-[#c6c6cd] dark:border-[#45464d] rounded-lg text-xs"
          >
            <option value="all">All statuses</option>
            <option value="Active">Active</option>
            <option value="Inactive">Inactive</option>
            <option value="Archived">Archived</option>
            <option value="Merged">Merged</option>
          </select>
          <button
            type="button"
            onClick={onOpenSearchModal}
            className="px-3 py-1.5 bg-[#00355f] text-white rounded-lg text-xs font-bold flex items-center gap-1"
          >
            <Search size={12} /> Advanced Search
          </button>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-auto">
        <table className="w-full text-left text-xs border-collapse min-w-[760px]">
          <thead className="sticky top-0 bg-[#f7f9fb] dark:bg-[#131b2e] border-b border-[#c6c6cd] dark:border-[#45464d] font-bold text-[10px] uppercase text-[#515f74] dark:text-[#bec6e0] z-10">
            <tr>
              <th className="p-3">
                <button
                  type="button"
                  onClick={() => onToggleSort("code")}
                  className="inline-flex items-center gap-1 font-bold uppercase tracking-wider hover:text-[#00355f] dark:hover:text-[#8ebdf9]"
                  aria-sort={getAriaSort("code")}
                >
                  <span>Customer Code</span>
                  {renderSortIcon("code")}
                </button>
              </th>
              <th className="p-3">
                <button
                  type="button"
                  onClick={() => onToggleSort("name")}
                  className="inline-flex items-center gap-1 font-bold uppercase tracking-wider hover:text-[#00355f] dark:hover:text-[#8ebdf9]"
                  aria-sort={getAriaSort("name")}
                >
                  <span>Customer Name</span>
                  {renderSortIcon("name")}
                </button>
              </th>
              <th className="p-3">
                <button
                  type="button"
                  onClick={() => onToggleSort("relationship")}
                  className="inline-flex items-center gap-1 font-bold uppercase tracking-wider hover:text-[#00355f] dark:hover:text-[#8ebdf9]"
                  aria-sort={getAriaSort("relationship")}
                >
                  <span>Relationship & Hierarchy</span>
                  {renderSortIcon("relationship")}
                </button>
              </th>
              <th className="p-3 hidden md:table-cell">
                <button
                  type="button"
                  onClick={() => onToggleSort("customer_group")}
                  className="inline-flex items-center gap-1 font-bold uppercase tracking-wider hover:text-[#00355f] dark:hover:text-[#8ebdf9]"
                  aria-sort={getAriaSort("customer_group")}
                >
                  <span>Customer Group</span>
                  {renderSortIcon("customer_group")}
                </button>
              </th>
              <th className="p-3 hidden lg:table-cell">Phone</th>
              <th className="p-3">
                <button
                  type="button"
                  onClick={() => onToggleSort("status")}
                  className="inline-flex items-center gap-1 font-bold uppercase tracking-wider hover:text-[#00355f] dark:hover:text-[#8ebdf9]"
                  aria-sort={getAriaSort("status")}
                >
                  <span>Status</span>
                  {renderSortIcon("status")}
                </button>
              </th>
              <th className="p-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#eceef0] dark:divide-[#2d3133]">
            {isDirectoryLoading ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500">
                  Loading customers…
                </td>
              </tr>
            ) : directoryError ? (
              <tr>
                <td colSpan={7} role="alert" className="p-8 text-center text-red-700">
                  {directoryError}
                </td>
              </tr>
            ) : directoryItems.length === 0 ? (
              <tr>
                <td colSpan={7} className="p-8 text-center text-slate-500">
                  No customers match this search or hierarchy filter.
                </td>
              </tr>
            ) : (
              directoryItems.map(c => {
                const active = c.status?.toLowerCase() === "active" && c.is_active;
                const isParent = (c.child_count ?? 0) > 0 || c.relationship_type === "parent";
                const isChild = Boolean(
                  c.is_dependant ||
                    c.parent_customer_code ||
                    c.primary_account_code ||
                    c.relationship_type === "child"
                );
                const parentName = c.parent_customer_name || c.primary_account_name;
                const parentCode = c.parent_customer_code || c.primary_account_code;

                return (
                  <tr
                    key={c.id || c.code}
                    onClick={() => onOpenCustomer(c)}
                    className="hover:bg-[#f7f9fb] dark:hover:bg-[#2d3133] cursor-pointer transition"
                  >
                    <td className="p-3 font-mono font-bold text-[#00355f] dark:text-[#8ebdf9] align-top">
                      {c.code || "—"}
                    </td>
                    <td className="p-3 font-bold align-top">
                      <button
                        type="button"
                        onClick={event => {
                          event.stopPropagation();
                          onOpenCustomer(c);
                        }}
                        className="text-left hover:underline block text-[#1b1c1e] dark:text-[#e2e2e6]"
                      >
                        {c.name}
                      </button>
                      <div className="md:hidden mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-normal text-slate-500">
                        <span className="font-semibold text-slate-700 dark:text-slate-300">
                          {isParent
                            ? `Parent (${c.child_count ?? 0} children)`
                            : isChild
                              ? `Child of ${parentName || parentCode || "Unknown"}`
                              : "Standalone"}
                        </span>
                        <span>•</span>
                        <span>{c.customer_group_name || "General"}</span>
                      </div>
                    </td>
                    <td className="p-3 align-top" onClick={event => event.stopPropagation()}>
                      <CustomerDirectoryRelationshipCell
                        customer={c}
                        onOpenHierarchy={onOpenHierarchy}
                        onFilterByParent={onFilterByParent}
                      />
                    </td>
                    <td className="p-3 text-[11px] hidden md:table-cell align-top">
                      {c.customer_group_name || "—"}
                    </td>
                    <td className="p-3 font-mono hidden lg:table-cell align-top">
                      {c.mobile || "—"}
                    </td>
                    <td className="p-3 align-top">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          active
                            ? "bg-[#dcfce7] text-[#166534]"
                            : "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                        }`}
                      >
                        {c.status || "Unknown"}
                      </span>
                    </td>
                    <td className="p-3 text-right align-top" onClick={e => e.stopPropagation()}>
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenHierarchy(c)}
                          className="px-2 py-1 bg-white dark:bg-[#191c1e] border border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded-lg font-bold text-[11px] inline-flex items-center gap-1 transition shadow-2xs"
                          title={`View hierarchy for ${c.name}`}
                          data-testid={`customer-hierarchy-btn-${c.code}`}
                          aria-label={`View hierarchy for ${c.name}`}
                        >
                          <Network size={12} />
                          <span className="hidden sm:inline">Hierarchy</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenCustomer(c, "edit")}
                          className="px-2.5 py-1 bg-[#00355f] dark:bg-[#8ebdf9] text-white dark:text-[#001c37] hover:bg-[#0f4c81] dark:hover:bg-white rounded-lg font-bold text-[11px] inline-flex items-center gap-1 transition shadow-2xs"
                          title={`Edit Customer ${c.code}`}
                        >
                          <Edit3 size={12} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onOpenCustomer(c, "360")}
                          className="px-2.5 py-1 bg-white dark:bg-[#191c1e] border border-[#00355f] dark:border-[#8ebdf9] text-[#00355f] dark:text-[#8ebdf9] hover:bg-[#e0e8f0] dark:hover:bg-[#2d3133] rounded-lg font-bold text-[11px] inline-flex items-center gap-1 transition shadow-2xs"
                          title={`Open Corporate 360 for ${c.name}`}
                        >
                          <Building2 size={12} />
                          <span>360</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="px-4 py-3 border-t border-[#c6c6cd] dark:border-[#45464d] flex items-center justify-between text-xs shrink-0">
        <span aria-live="polite">
          {directoryTotal === 0
            ? "0 customers"
            : `Showing ${directoryPage * directoryPageSize + 1}–${Math.min(
                (directoryPage + 1) * directoryPageSize,
                directoryTotal
              )} of ${directoryTotal} customers`}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={directoryPage === 0 || isDirectoryLoading}
            onClick={() => onPageChange(Math.max(0, directoryPage - 1))}
            className="px-3 py-1.5 border rounded-lg disabled:opacity-40"
          >
            Previous
          </button>
          <span>
            Page {directoryPage + 1} of {Math.max(1, Math.ceil(directoryTotal / directoryPageSize))}
          </span>
          <button
            type="button"
            disabled={(directoryPage + 1) * directoryPageSize >= directoryTotal || isDirectoryLoading}
            onClick={() => onPageChange(directoryPage + 1)}
            className="px-3 py-1.5 border rounded-lg disabled:opacity-40"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
};
