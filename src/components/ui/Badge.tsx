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

export type BadgeTone = "neutral" | "info" | "success" | "warning" | "error";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  tone?: BadgeTone;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-theme-surface-2 text-theme-text-secondary border-theme-border",
  info: "bg-theme-info-bg text-theme-info border-theme-info/30",
  success: "bg-theme-success-bg text-theme-success border-theme-success/30",
  warning: "bg-theme-warning-bg text-theme-warning border-theme-warning/30",
  error: "bg-theme-error-bg text-theme-error border-theme-error/30",
};

/**
 * Semantic status pill backed by `--c-theme-*` CSS tokens for light and dark parity.
 */
export const Badge: React.FC<BadgeProps> = ({
  tone = "neutral",
  className = "",
  children,
  ...rest
}) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold tracking-wide ${TONE_CLASSES[tone]} ${className}`.trim()}
    {...rest}
  >
    {children}
  </span>
);
