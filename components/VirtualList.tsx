"use client";

import { useState, type ReactNode } from "react";

/**
 * Minimal fixed-row virtual list: only the visible window (plus overscan) is
 * rendered, so a 20k-file workspace scrolls like a small one.
 */
export function VirtualList<T>({
  items,
  rowHeight,
  height,
  className,
  render,
}: {
  items: T[];
  rowHeight: number;
  height: number;
  className?: string;
  render: (item: T, index: number) => ReactNode;
}) {
  const [scrollTop, setScrollTop] = useState(0);
  const overscan = 6;
  const start = Math.max(0, Math.floor(scrollTop / rowHeight) - overscan);
  const end = Math.min(
    items.length,
    Math.ceil((scrollTop + height) / rowHeight) + overscan,
  );

  return (
    <div
      className={className}
      style={{ height, overflowY: "auto" }}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
    >
      <div style={{ height: items.length * rowHeight, position: "relative" }}>
        {items.slice(start, end).map((item, index) => (
          <div
            key={start + index}
            style={{
              position: "absolute",
              top: (start + index) * rowHeight,
              left: 0,
              right: 0,
              height: rowHeight,
            }}
          >
            {render(item, start + index)}
          </div>
        ))}
      </div>
    </div>
  );
}
