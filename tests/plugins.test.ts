import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultPlugins,
  disabledToolNames,
  normalizePlugins,
  PLUGINS,
} from "../lib/plugins";

test("every plugin has a unique id and a boolean default", () => {
  assert.equal(new Set(PLUGINS.map((plugin) => plugin.id)).size, PLUGINS.length);
  const defaults = defaultPlugins();
  for (const plugin of PLUGINS) {
    assert.equal(typeof defaults[plugin.id], "boolean", plugin.id);
  }
});

test("normalize keeps known booleans and ignores junk", () => {
  const normalized = normalizePlugins({
    webFetch: false,
    git: true,
    nope: false,
    todo: "yes",
  });
  assert.equal(normalized.webFetch, false);
  assert.equal(normalized.git, true);
  assert.equal(normalized.todo, true);
  assert.equal(normalizePlugins(null).subagent, true);
});

test("disabled tools follow the toggles", () => {
  const plugins = { ...defaultPlugins(), webFetch: false, git: false };
  assert.deepEqual(disabledToolNames(plugins).sort(), ["fetch_url", "git"]);
  assert.deepEqual(disabledToolNames(defaultPlugins()), []);
});
