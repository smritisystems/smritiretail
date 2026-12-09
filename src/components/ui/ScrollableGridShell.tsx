/**
 * Project      : SMRITI Retail OS
 * Author       : Jawahar Ramkripal Mallah
 * Designation  : Chief Systems Architect & Creator
 * Email        : support@smritibooks.com
 * Websites     : smritibooks.com | erpnbook.com | aitdl.com
 * Version      : 6.99.36
 * Created      : 2026-12-09
 * Modified     : 2026-12-09
 * Copyright    : © SMRITIBooks.com. All Rights Reserved.
 * License      : Proprietary Commercial Software
 * Classification: Internal
 */

import React, { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";

export interface ScrollableGridShellProps {
  children: React.ReactNode;
  className?: string;
  scrollClassName?: string;
  tabIndex?: number;
  title?: string;
  onPaste?: React.ClipboardEventHandler<HTMLDivElement>;
}

/**
 * Wraps wide data tables with subtle left/right overflow shadows and a tap-to-scroll cue
 * so off-screen horizontal columns remain discoverable on laptops and touchscreens.
 */
export const ScrollableGridShell: React.FC<ScrollableGridShellProps> = ({
  children,
  className = "",
  scrollClassName = "overflow-x-auto",
  tabIndex,
  title,
  onPaste,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const syncScrollIndicators = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setCanScrollLeft(el.scrollLeft > 4);
    setCanScrollRight(maxScroll > 4 && el.scrollLeft < maxScroll - 4);
  }, []);

  useEffect(() => {
    syncScrollIndicators();
    const el = scrollerRef.current;
    if (!el) return;

    window.addEventListener("resize", syncScrollIndicators);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(syncScrollIndicators);
      observer.observe(el);
      if (el.firstElementChild) {
        observer.observe(el.firstElementChild);
      }
    }

    return () => {
      window.removeEventListener("resize", syncScrollIndicators);
      observer?.disconnect();
    };
  }, [syncScrollIndicators]);

  const handleScrollRightCue = () => {
    const el = scrollerRef.current;
    if (!el) return;
    if (typeof el.scrollBy === "function") {
      el.scrollBy({ left: 260, behavior: "smooth" });
    } else {
      el.scrollLeft += 260;
    }
  };

  return (
    <div className={`relative min-w-0 ${className}`.trim()}>
      <div
        ref={scrollerRef}
        tabIndex={tabIndex}
        title={title}
        onPaste={onPaste}
        onScroll={syncScrollIndicators}
        className={`custom-scrollbar ${scrollClassName}`.trim()}
      >
        {children}
      </div>

      {canScrollLeft && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-slate-900/10 dark:from-black/30 to-transparent z-30"
        />
      )}

      {canScrollRight && (
        <>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-slate-900/15 dark:from-black/40 to-transparent z-30"
          />
          <button
            type="button"
            onClick={handleScrollRightCue}
            aria-label="Scroll columns right"
            title="More columns available — scroll right"
            className="absolute right-2 bottom-2 z-30 inline-flex items-center gap-0.5 rounded-full bg-slate-900/80 dark:bg-slate-800/90 text-white px-2 py-0.5 text-[10px] font-semibold shadow-sm hover:bg-slate-900 transition cursor-pointer"
          >
            <span>More</span>
            <ChevronRight size={12} />
          </button>
        </>
      )}
    </div>
  );
};
