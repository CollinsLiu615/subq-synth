import { test } from "node:test";
import assert from "node:assert/strict";
import { dictionaries, themeLabelKey, translate } from "../lib/i18n";
import { EFFORTS } from "../lib/types";

test("every English message has a non-empty Chinese translation", () => {
  const en = dictionaries.en;
  const zh = dictionaries.zh;
  const enKeys = Object.keys(en).sort();
  assert.deepEqual(Object.keys(zh).sort(), enKeys);
  for (const key of enKeys) {
    assert.ok(zh[key as keyof typeof zh].trim().length > 0, key);
  }
});

test("interpolation fills every placeholder", () => {
  assert.equal(translate("en", "workspace.files", { count: 3 }), "3 files");
  assert.match(translate("zh", "workspace.files", { count: 3 }), /3 个文件/);
  assert.match(translate("zh", "file.truncated", { shown: 10, total: 42 }), /10.*42/);
});

test("theme labels resolve for every theme id", () => {
  for (const id of ["deep-space", "paper", "violet-hour"] as const) {
    const key = themeLabelKey(id);
    assert.ok(translate("en", key).length > 0);
    assert.ok(translate("zh", key).length > 0);
  }
});

test("reasoning effort exposes exactly the values SubQ documents", () => {
  assert.deepEqual(EFFORTS, ["low", "high", "max"]);
});
