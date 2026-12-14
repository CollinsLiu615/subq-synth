import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";

test("file references become buttons that open the drawer at a line", async () => {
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

  const { useSynthStore } = await import("../lib/store");
  useSynthStore.setState({
    files: [{ path: "src/a.ts", content: "const a = 1;\n", bytes: 14 }],
  });

  const { render, screen, fireEvent } = await import("@testing-library/react");
  const { MarkdownView } = await import("../components/MarkdownView");

  render(
    <MarkdownView>{"See src/a.ts:12 and `src/a.ts:3` and nope.ts:1."}</MarkdownView>,
  );

  fireEvent.click(screen.getByRole("button", { name: "src/a.ts:12" }));
  assert.equal(useSynthStore.getState().fileDetailPath, "src/a.ts");
  assert.equal(useSynthStore.getState().fileDetailLine, 12);

  fireEvent.click(screen.getByRole("button", { name: "src/a.ts:3" }));
  assert.equal(useSynthStore.getState().fileDetailLine, 3);

  // Paths that are not in the workspace stay plain text.
  assert.equal(screen.queryByRole("button", { name: "nope.ts:1" }), null);

  // Fenced code is syntax-highlighted.
  const code = render(
    <MarkdownView>{"```ts\nconst a: number = 1;\n```"}</MarkdownView>,
  );
  assert.ok(code.container.querySelector("code.hljs"));
  assert.match(code.container.innerHTML, /hljs-keyword/);
});
