"use client";

import { Logo } from "./Logo";
import { cn } from "@/lib/cn";

/**
 * Opening animation. It doubles as the boot screen: visible until the
 * hydration gate is ready, then fades out and stops intercepting clicks.
 * Timer-free on purpose, so it adds no state churn.
 */
export function Splash({ ready }: { ready: boolean }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-[var(--bg)]",
        ready ? "splash-ready" : "opacity-100",
      )}
    >
      <div className="relative flex h-24 w-24 items-center justify-center">
        <span className="splash-ring absolute inset-0 rounded-3xl border border-[var(--accent)]/30" />
        <span className="splash-glow absolute inset-2 rounded-2xl bg-[var(--accent)]/10 blur-xl" />
        <Logo className="splash-logo relative h-16 w-16 text-[var(--ink)]" animated />
      </div>
      <div className="text-center">
        <div className="text-lg font-semibold tracking-tight text-[var(--ink)]">
          SubQ Synth
        </div>
        <div className="mt-1 font-mono text-[11px] uppercase tracking-[0.3em] text-[var(--faint)]">
          subq-savant-1.4
        </div>
      </div>
      <div className="h-px w-40 overflow-hidden bg-[var(--line)]">
        <div className="splash-progress h-full w-1/2 bg-gradient-to-r from-[var(--accent)] to-[var(--accent-2)]" />
      </div>
    </div>
  );
}
