"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { GlassCard } from "./Glass";
import { cn } from "@/lib/cn";

/**
 * A card that collapses to a single horizontal bar. The open state is
 * remembered per section in localStorage.
 */
export function CollapsibleSection({
  id,
  title,
  icon,
  actions,
  children,
  defaultOpen = true,
}: {
  id: string;
  title: string;
  icon: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState<boolean>(() => {
    if (typeof window === "undefined") return defaultOpen;
    try {
      const stored = window.localStorage.getItem(`subq-synth:section:${id}`);
      return stored === null ? defaultOpen : stored === "1";
    } catch {
      return defaultOpen;
    }
  });

  const toggle = () => {
    setOpen((value) => {
      const next = !value;
      try {
        window.localStorage.setItem(`subq-synth:section:${id}`, next ? "1" : "0");
      } catch {
        // storage is optional
      }
      return next;
    });
  };

  return (
    <GlassCard className="overflow-hidden">
      <div className="flex items-center gap-1 px-3 py-2">
        <button
          onClick={toggle}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left"
        >
          <span className="shrink-0 text-[var(--accent)]">{icon}</span>
          <span className="truncate text-xs font-semibold uppercase tracking-[0.16em] text-[var(--muted)]">
            {title}
          </span>
          <ChevronDown
            className={cn(
              "ml-auto h-3.5 w-3.5 shrink-0 text-[var(--faint)] transition-transform duration-200",
              open ? "" : "-rotate-90",
            )}
          />
        </button>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      <div
        className={cn(
          "grid transition-all duration-200 ease-out",
          open ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="min-h-0 overflow-hidden" inert={!open} aria-hidden={!open}>
          <div className="px-4 pb-4">{children}</div>
        </div>
      </div>
    </GlassCard>
  );
}
