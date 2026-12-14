"use client";

/**
 * One writer per browser: the first tab holds a Web Lock, later tabs are told
 * they are secondary. Nothing is blocked; the user is simply warned before two
 * tabs overwrite each other's IndexedDB writes.
 */
export function initTabLock(onChange: (otherTabOpen: boolean) => void): () => void {
  if (typeof navigator === "undefined" || !navigator.locks?.request) {
    return () => undefined;
  }

  let released = false;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let release: (() => void) | undefined;

  const acquire = () => {
    void navigator.locks.request("subq-synth-writer", { ifAvailable: true }, (lock) => {
      if (released) return undefined;
      if (!lock) {
        onChange(true);
        retry = setTimeout(acquire, 5000);
        return undefined;
      }
      onChange(false);
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    });
  };

  acquire();

  return () => {
    released = true;
    if (retry) clearTimeout(retry);
    release?.();
  };
}
