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

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-theme-primary hover:bg-theme-primary-hover text-white border border-theme-primary-hover shadow-xs",
  secondary:
    "bg-theme-surface-1 hover:bg-theme-surface-hover text-theme-text-primary border border-theme-border shadow-2xs",
  ghost:
    "bg-transparent hover:bg-theme-surface-2 text-theme-text-secondary border border-transparent",
  danger:
    "bg-theme-error hover:opacity-90 text-white border border-theme-error shadow-xs",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "h-7 px-2.5 text-[11px] rounded-md gap-1.5",
  md: "h-9 px-3.5 text-xs rounded-lg gap-2",
  lg: "h-10 px-4 text-sm rounded-lg gap-2",
};

/**
 * Tokenized theme-aware action button using SMRITI CSS variables.
 */
export const Button: React.FC<ButtonProps> = ({
  variant = "primary",
  size = "md",
  loading = false,
  disabled,
  icon,
  type = "button",
  className = "",
  children,
  ...rest
}) => {
  const isDisabled = Boolean(disabled || loading);
  return (
    <button
      type={type}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${VARIANT_CLASSES[variant]} ${SIZE_CLASSES[size]} ${className}`.trim()}
      {...rest}
    >
      {icon ? <span className="inline-flex shrink-0">{icon}</span> : null}
      <span>{loading ? "Working..." : children}</span>
    </button>
  );
};
