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

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: "none" | "sm" | "md";
}

const PADDING_CLASSES: Record<NonNullable<CardProps["padding"]>, string> = {
  none: "",
  sm: "p-3",
  md: "p-4",
};

/**
 * Enterprise surface card using theme surface and border tokens.
 */
export const Card: React.FC<CardProps> = ({
  padding = "md",
  className = "",
  children,
  ...rest
}) => (
  <div
    className={`rounded-xl border border-theme-border bg-theme-surface-1 text-theme-body shadow-xs ${PADDING_CLASSES[padding]} ${className}`.trim()}
    {...rest}
  >
    {children}
  </div>
);
