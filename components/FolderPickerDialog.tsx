"use client";

import { useEffect, useState } from "react";
import { ArrowUp, Folder, FolderOpen, Home, Loader2, Server } from "lucide-react";
import { GlassButton, GlassDialog, inputClass } from "./Glass";
import { localHeaders } from "@/lib/client-api";
import { useI18n } from "@/lib/use-i18n";

type Listing = {
  path: string;
  parent: string;
  dirs: string[];
  home: string;
  cwd: string;
};

export function FolderPickerDialog({
  open,
  initialPath,
  onClose,
  onSelect,
}: {
  open: boolean;
  initialPath: string;
  onClose: () => void;
  onSelect: (path: string) => void;
}) {
  const { t } = useI18n();
  const [listing, setListing] = useState<Listing | null>(null);
  const [current, setCurrent] = useState(initialPath);
  const [manual, setManual] = useState(initialPath);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError(null);
      try {
        const headers = await localHeaders();
        const response = await fetch(`/api/fs?path=${encodeURIComponent(current)}`, {
          headers,
        });
        const data = (await response.json()) as Listing & { error?: string };
        if (!response.ok) throw new Error(data.error ?? "Failed to list folder");
        if (cancelled) return;
        setListing(data);
        setManual(data.path);
      } catch (reason) {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, current]);

  const go = (path: string) => setCurrent(path);

  return (
    <GlassDialog open={open} onClose={onClose} title={t("picker.title")} wide>
      <div className="space-y-3">
        <div className="flex gap-2">
          <input
            className={`${inputClass} font-mono text-xs`}
            value={manual}
            onChange={(event) => setManual(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") go(manual);
            }}
            placeholder={t("tools.rootPlaceholder")}
            spellCheck={false}
          />
          <GlassButton onClick={() => go(manual)}>{t("picker.go")}</GlassButton>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <GlassButton
            size="sm"
            onClick={() => listing && go(listing.parent)}
            disabled={!listing}
          >
            <ArrowUp className="h-3.5 w-3.5" />
            {t("picker.up")}
          </GlassButton>
          {listing ? (
            <>
              <GlassButton size="sm" onClick={() => go(listing.home)}>
                <Home className="h-3.5 w-3.5" />
                {t("picker.home")}
              </GlassButton>
              <GlassButton size="sm" onClick={() => go(listing.cwd)}>
                <Server className="h-3.5 w-3.5" />
                {t("picker.app")}
              </GlassButton>
            </>
          ) : null}
        </div>

        <div className="border border-[var(--line)] bg-[var(--panel-2)]">
          <div className="flex items-center gap-2 border-b border-[var(--line)] px-3 py-2 font-mono text-[11px] text-[var(--muted)]">
            <FolderOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent)]" />
            <span className="min-w-0 flex-1 truncate" title={listing?.path}>
              {listing?.path ?? current}
            </span>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          </div>
          <div className="max-h-64 overflow-y-auto p-1">
            {error ? (
              <p className="px-2 py-3 text-xs text-[var(--danger)]">{error}</p>
            ) : listing && listing.dirs.length === 0 ? (
              <p className="px-2 py-3 text-xs text-[var(--faint)]">{t("picker.empty")}</p>
            ) : (
              (listing?.dirs ?? []).map((dir) => (
                <button
                  key={dir}
                  onClick={() => go(`${listing?.path.replace(/\/$/, "")}/${dir}`)}
                  className="flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs text-[var(--muted)] transition hover:bg-[var(--panel)] hover:text-[var(--ink)]"
                >
                  <Folder className="h-3.5 w-3.5 text-[var(--faint)]" />
                  <span className="truncate">{dir}</span>
                </button>
              ))
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[var(--faint)]" title={listing?.path}>
            {listing?.path ?? ""}
          </span>
          <GlassButton variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </GlassButton>
          <GlassButton
            variant="primary"
            onClick={() => listing && onSelect(listing.path)}
            disabled={!listing}
          >
            {t("picker.use")}
          </GlassButton>
        </div>
      </div>
    </GlassDialog>
  );
}
