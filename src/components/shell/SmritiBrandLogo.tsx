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
 * Classification: Animated Vector Brand Logo (Top Header)
 */

import React, { useId } from "react";

interface SmritiBrandLogoProps {
  compact?: boolean;
  className?: string;
}

/**
 * Crisp animated SVG reproduction of the SM₹ITI Retail OS brand mark.
 * Uses pure SVG vector paths for the Rupee glyph and tapered wing bars,
 * subtle hover/ambient gradient shimmer, and respects prefers-reduced-motion.
 */
export const SmritiBrandLogo: React.FC<SmritiBrandLogoProps> = ({
  compact = false,
  className = "",
}) => {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const gradMain = `smriti-rupee-grad-${uid}`;
  const gradShine = `smriti-shine-grad-${uid}`;
  const gradWingLeft = `smriti-wing-l-${uid}`;
  const gradWingRight = `smriti-wing-r-${uid}`;
  const clipRupee = `smriti-rupee-clip-${uid}`;

  // Exact vector silhouette traced from the brand ₹ glyph (bounded inside x=[149..211], y=[4..65])
  const rupeePath =
    "M 150 4 L 211 4 L 208 13 L 191 13 C 192 15 193 16.5 193 18 L 209 18 L 206 27 L 194 27 C 193 36 184 42.5 168 43 L 199 65 L 182 65 L 150 41 L 150 32 L 165 32 C 174 32 179 29.5 179 27 L 150 27 L 150 18 L 178 18 C 177 15.5 174 13 167 13 L 150 13 Z";

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={compact ? 88 : 114}
      height={compact ? 25 : 32}
      viewBox="0 0 344 98"
      role="img"
      aria-label="SMRITI Retail OS"
      data-testid="smriti-brand-logo"
      className={`${compact ? "h-6" : "h-8"} w-auto shrink-0 select-none overflow-visible smriti-brand-svg ${className}`}
    >
      <style>{`
        @keyframes smritiSlideLeft {
          0% { opacity: 0; transform: translateX(-8px); }
          100% { opacity: 1; transform: translateX(0); }
        }
        @keyframes smritiSlideRight {
          0% { opacity: 0; transform: translateX(8px); }
          100% { opacity: 1; transform: translateX(0); }
        }
        @keyframes smritiRupeePop {
          0% { opacity: 0; transform: scale(0.86); }
          70% { opacity: 1; transform: scale(1.04); }
          100% { opacity: 1; transform: scale(1); }
        }
        @keyframes smritiWingExpandLeft {
          0% { opacity: 0; transform: scaleX(0); }
          100% { opacity: 1; transform: scaleX(1); }
        }
        @keyframes smritiWingExpandRight {
          0% { opacity: 0; transform: scaleX(0); }
          100% { opacity: 1; transform: scaleX(1); }
        }
        @keyframes smritiSubFade {
          0% { opacity: 0; transform: translateY(4px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        @keyframes smritiRupeeGlow {
          0%, 100% { filter: drop-shadow(0 0 0px rgba(34, 211, 238, 0)); }
          50% { filter: drop-shadow(0 0 5px rgba(34, 211, 238, 0.48)); }
        }
        .smriti-part-left {
          animation: smritiSlideLeft 0.48s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .smriti-part-right {
          animation: smritiSlideRight 0.48s cubic-bezier(0.22, 1, 0.36, 1) both;
        }
        .smriti-part-rupee {
          transform-origin: 180px 35px;
          animation: smritiRupeePop 0.55s cubic-bezier(0.22, 1, 0.36, 1) both, smritiRupeeGlow 4.5s ease-in-out 1s infinite;
          transition: transform 0.2s ease, filter 0.2s ease;
        }
        .smriti-brand-svg:hover .smriti-part-rupee {
          transform: scale(1.05);
          filter: drop-shadow(0 0 7px rgba(56, 189, 248, 0.72));
        }
        .smriti-part-sub {
          animation: smritiSubFade 0.5s ease-out 0.16s both;
        }
        .smriti-wing-left {
          transform-origin: 86px 83.5px;
          animation: smritiWingExpandLeft 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.22s both;
        }
        .smriti-wing-right {
          transform-origin: 249px 83.5px;
          animation: smritiWingExpandRight 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.22s both;
        }
        @media (prefers-reduced-motion: reduce) {
          .smriti-part-left,
          .smriti-part-right,
          .smriti-part-rupee,
          .smriti-part-sub,
          .smriti-wing-left,
          .smriti-wing-right {
            animation: none !important;
            transition: none !important;
          }
        }
      `}</style>

      <defs>
        <linearGradient id={gradMain} x1="0%" y1="0%" x2="25%" y2="100%">
          <stop offset="0%" stopColor="#0B74FF" />
          <stop offset="55%" stopColor="#0EA5E9" />
          <stop offset="100%" stopColor="#22D3EE" />
        </linearGradient>

        <linearGradient id={gradShine} x1="-60%" y1="0%" x2="-10%" y2="100%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="48%" stopColor="#FFFFFF" stopOpacity="0.65" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          <animate
            attributeName="x1"
            values="-70%;150%;150%"
            keyTimes="0;0.35;1"
            dur="4.8s"
            repeatCount="indefinite"
          />
          <animate
            attributeName="x2"
            values="-20%;200%;200%"
            keyTimes="0;0.35;1"
            dur="4.8s"
            repeatCount="indefinite"
          />
        </linearGradient>

        <linearGradient id={gradWingLeft} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#0284C7" />
        </linearGradient>

        <linearGradient id={gradWingRight} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#0284C7" />
          <stop offset="100%" stopColor="#38BDF8" stopOpacity="0.35" />
        </linearGradient>

        <clipPath id={clipRupee}>
          <path d={rupeePath} />
        </clipPath>
      </defs>

      {/* SM */}
      <text
        x="141"
        y="59"
        textAnchor="end"
        fill="#FFFFFF"
        fontFamily="'Space Grotesk', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif"
        fontWeight="800"
        fontSize="62"
        letterSpacing="1.5"
        className="smriti-part-left"
      >
        SM
      </text>

      {/* Animated ₹ Rupee Mark */}
      <g className="smriti-part-rupee">
        <path d={rupeePath} fill={`url(#${gradMain})`} />
        <rect
          x="145"
          y="0"
          width="70"
          height="70"
          fill={`url(#${gradShine})`}
          clipPath={`url(#${clipRupee})`}
        />
      </g>

      {/* ITI */}
      <text
        x="220"
        y="59"
        textAnchor="start"
        fill="#FFFFFF"
        fontFamily="'Space Grotesk', 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif"
        fontWeight="800"
        fontSize="62"
        letterSpacing="2"
        className="smriti-part-right"
      >
        ITI
      </text>

      {/* Tapered Left Wing */}
      <polygon
        points="18,83.5 86,79.5 86,87.5"
        fill={`url(#${gradWingLeft})`}
        className="smriti-wing-left"
      />

      {/* Retail OS Subtitle */}
      <text
        x="167.5"
        y="91"
        textAnchor="middle"
        fill="#FFFFFF"
        fontFamily="'Plus Jakarta Sans', 'Space Grotesk', system-ui, -apple-system, sans-serif"
        fontWeight="700"
        fontSize="24.5"
        letterSpacing="0.8"
        className="smriti-part-sub"
      >
        Retail OS
      </text>

      {/* Tapered Right Wing */}
      <polygon
        points="249,79.5 320,83.5 249,87.5"
        fill={`url(#${gradWingRight})`}
        className="smriti-wing-right"
      />
    </svg>
  );
};
