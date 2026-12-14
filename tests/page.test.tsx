import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
// Must run before the jsdom window is installed: fake-indexeddb attaches to
// `window` when one exists, but the app reads the global `indexedDB`.
import "fake-indexeddb/auto";

/**
 * Browser-level smoke test for the hydration gate: the page must leave the
 * boot skeleton, render the real shell, and open the key dialog when no key
 * is stored. Runs in jsdom against the real Page component.
 */
test("the page leaves the boot skeleton and mounts the harness", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", {
    url: "http://localhost:3250/",
  });
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = dom.window;
  g.document = dom.window.document;
  g.localStorage = dom.window.localStorage;
  g.HTMLElement = dom.window.HTMLElement;
  g.Node = dom.window.Node;
  g.getComputedStyle = dom.window.getComputedStyle;
  g.IS_REACT_ACT_ENVIRONMENT = true;

  const { act, fireEvent, render, screen, waitFor, within } =
    await import("@testing-library/react");
  const Page = (await import("../app/page")).default;

  render(<Page />);

  await waitFor(() => {
    assert.ok(screen.getByRole("heading", { name: "SubQ Synth" }));
  });
  // No API key stored: the settings dialog opens by itself.
  await waitFor(() => {
    assert.ok(screen.getByRole("dialog"));
  });
  // The models tab renders the third-party model manager.
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: /模型|Models/ }),
  );
  await waitFor(() => {
    assert.ok(
      screen.getByRole("heading", { name: /第三方模型|Third-party models/ }),
    );
  });
  // The report tab renders the product hero before anything is synthesized.
  // (The UI language follows navigator.language, so match either locale.)
  fireEvent.click(screen.getByRole("button", { name: /报告|Report/ }));
  await waitFor(() => {
    assert.ok(screen.getByRole("heading", { name: /上下文窗口|context window/ }));
  });

  // Back to chat: a pending write must expose an interactive approval.
  fireEvent.click(screen.getByRole("button", { name: /^(对话|Chat)$/ }));
  const { useSynthStore } = await import("../lib/store");
  act(() => {
    useSynthStore.getState().addMessage({
      id: "pending-1",
      role: "assistant",
      content: "I need your approval before changing files.",
      pendingApproval: {
        id: "ap-test",
        writes: [
          {
            callId: "c1",
            name: "write_file",
            path: "a.ts",
            diff: "+ hello",
            existed: false,
            hunks: [{ index: 0, header: "@@ -0,0 +1,1 @@", lines: ["+ hello"] }],
          },
        ],
        commands: [],
      },
      at: Date.now(),
    });
  });
  await waitFor(() => {
    assert.ok(screen.getAllByRole("button", { name: /批准|Approve/ }).length > 0);
  });
});
