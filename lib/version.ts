"use client";

import { localHeaders } from "./client-api";
import { useSynthStore } from "./store";

const POLL_MS = 45_000;

async function fetchVersion(): Promise<string | null> {
  try {
    const response = await fetch("/api/version", {
      cache: "no-store",
      headers: await localHeaders(),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { id?: unknown };
    return typeof data.id === "string" ? data.id : null;
  } catch {
    return null;
  }
}

/**
 * Detect a rebuild/restart under an open tab. A stale tab keeps old JS while
 * the server returns new payloads, which used to look like missing UI.
 */
export function initVersionWatch(): () => void {
  let known: string | null = null;
  let stopped = false;

  const check = async () => {
    const id = await fetchVersion();
    if (stopped || !id) return;
    if (known === null) {
      known = id;
      useSynthStore.getState().setServerVersion(id);
    } else if (id !== known) {
      useSynthStore.getState().setOutdated(true);
    }
  };

  void check();
  const timer = setInterval(() => void check(), POLL_MS);
  // Do not keep a Node test process (or CLI) alive because of the poller.
  (timer as unknown as { unref?: () => void }).unref?.();
  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
