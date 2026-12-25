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
 * Classification: Shared Enterprise Data Table Wrapper Primitive
 */

import React from "react";

export interface DataTableWrapperProps {
  children: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
}

/**
 * Framed above-the-fold data table shell with horizontal scroll containment
 * and optional sticky pagination/status footer.
 */
export const DataTableWrapper: React.FC<DataTableWrapperProps> = ({
  children,
  footer,
  className = "",
}) => (
  <div
    className={`w-full max-w-none rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs ${className}`.trim()}
  >
    <div className="w-full overflow-x-auto [&_table]:w-full [&_table]:table-auto">{children}</div>
    {footer && (
      <div className="px-4 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between text-xs text-slate-600 dark:text-slate-400">
        {footer}
      </div>
    )}
  </div>
);
