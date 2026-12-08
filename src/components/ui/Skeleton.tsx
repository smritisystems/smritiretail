/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.34
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React from "react";
import { SmritiTableSkeleton } from "../common/SmritiTableSkeleton.tsx";

export {
  SmritiTableSkeleton as TableSkeleton,
  type SmritiTableSkeletonProps as TableSkeletonProps,
} from "../common/SmritiTableSkeleton.tsx";

export interface CardGridSkeletonProps {
  cards?: number;
  className?: string;
}

/**
 * Responsive KPI / tile grid shimmer skeleton built from SMRITI theme tokens.
 */
export const CardGridSkeleton: React.FC<CardGridSkeletonProps> = ({
  cards = 4,
  className = "",
}) => (
  <div
    aria-busy="true"
    aria-label="Loading cards"
    className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 ${className}`.trim()}
  >
    {Array.from({ length: cards }).map((_, idx) => (
      <div
        key={idx}
        className="rounded-xl border border-theme-border bg-theme-surface-1 p-3.5 space-y-2.5 animate-pulse"
      >
        <div className="h-3 w-24 rounded-full bg-theme-surface-2" />
        <div className="h-6 w-32 rounded-md bg-theme-surface-3" />
        <div className="h-2.5 w-20 rounded-full bg-theme-surface-2" />
      </div>
    ))}
  </div>
);

/**
 * Full-workspace loading shell replacing generic spinner fallbacks on lazy route transitions.
 */
export const WorkspaceLoadingSkeleton: React.FC<{ label?: string }> = ({
  label = "Loading workspace...",
}) => (
  <div
    className="w-full h-full p-4 md:p-6 bg-theme-base text-theme-body space-y-4 overflow-hidden"
    aria-busy="true"
    aria-label={label}
  >
    <div className="flex items-center justify-between gap-3 rounded-xl border border-theme-border bg-theme-surface-1 px-4 py-3 animate-pulse">
      <div className="space-y-2">
        <div className="h-4 w-48 rounded-md bg-theme-surface-3" />
        <div className="h-2.5 w-72 max-w-[60vw] rounded-full bg-theme-surface-2" />
      </div>
      <div className="flex items-center gap-2">
        <div className="h-8 w-24 rounded-lg bg-theme-surface-2" />
        <div className="h-8 w-24 rounded-lg bg-theme-surface-3" />
      </div>
    </div>

    <CardGridSkeleton cards={4} />

    <div className="rounded-xl border border-theme-border bg-theme-surface-1 overflow-hidden">
      <SmritiTableSkeleton rows={6} />
    </div>
  </div>
);
