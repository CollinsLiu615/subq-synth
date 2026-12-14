"use client";

import { useEffect, useRef } from "react";
import { pushEscape } from "./escape-stack";

/** Close the topmost layer on Escape without stacking duplicate listeners. */
export function useEscape(active: boolean, handler: () => void): void {
  const ref = useRef(handler);
  useEffect(() => {
    ref.current = handler;
  }, [handler]);

  useEffect(() => {
    if (!active) return;
    return pushEscape(() => ref.current());
  }, [active]);
}
