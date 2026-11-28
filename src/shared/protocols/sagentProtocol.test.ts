import assert from "node:assert/strict";
import test from "node:test";

import {
  parseSagentRekursivContext,
  parseSagentSkillList,
} from "./sagentProtocol";

test("parses skills consistently in skill lists and Rekursiv context", () => {
  const skills = [
    { name: "project-skill", description: "Project workflow", source: "project" },
    { name: "builtin-skill", description: 42, source: "unknown" },
    { description: "missing name" },
    "invalid",
  ];

  const expected = [
    { name: "project-skill", description: "Project workflow", source: "project" },
    { name: "builtin-skill", description: "", source: "user" },
  ];

  assert.deepEqual(parseSagentSkillList({ skills }), expected);
  assert.deepEqual(
    parseSagentRekursivContext({ skills, mode: "rekursiv" }).skills,
    expected,
  );
});
