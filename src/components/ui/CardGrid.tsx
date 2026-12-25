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
 * Classification: Shared Symmetrical Card Grid Primitive
 */

import React from "react";

export type CardGridLayout = "2x2" | "2x3" | "2x4";

export interface CardGridProps {
  layout?: CardGridLayout;
  children: React.ReactNode;
  className?: string;
}

const GRID_LAYOUT_CLASSES: Record<CardGridLayout, string> = {
  "2x2": "grid-cols-1 sm:grid-cols-2",
  "2x3": "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  "2x4": "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
};

/**
 * Responsive symmetrical card grid enforcing balanced multi-column layouts
 * (2x2, 2x3, or 2x4) to eliminate ragged trailing rows.
 */
export const CardGrid: React.FC<CardGridProps> = ({
  layout = "2x4",
  children,
  className = "",
}) => (
  <div className={`w-full max-w-none grid ${GRID_LAYOUT_CLASSES[layout]} gap-3 ${className}`.trim()}>
    {children}
  </div>
);
