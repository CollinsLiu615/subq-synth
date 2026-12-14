import { test } from "node:test";
import assert from "node:assert/strict";
import { SKILLS, skillInstruction } from "../lib/skills";

test("only real skills add an instruction", () => {
  assert.equal(skillInstruction("none"), "");
  for (const skill of SKILLS.filter((entry) => entry.id !== "none")) {
    assert.ok(skillInstruction(skill.id).length > 20, skill.id);
  }
});

test("skill ids are unique", () => {
  assert.equal(new Set(SKILLS.map((skill) => skill.id)).size, SKILLS.length);
});
