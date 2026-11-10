import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";
import ts from "typescript";

const source = readFileSync(new URL("../src/components/recruiter/applications/skill-evidence.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2017 },
}).outputText;
const exports = {};
runInNewContext(compiled, { exports });
const { groupSkillEvidence } = exports;

test("legacy project inference is marked for verification and its shared quote appears once", () => {
  const source = "Suy luận từ dự án: Zolo (Cần phỏng vấn xác minh)";
  const evidenceText = "Implemented voice messages in Zolo.";
  const result = groupSkillEvidence(
    ["GitHub", "Code Review"],
    [{ skillName: "GitHub", source, evidenceText }, { skill_name: "code review", source, evidenceText }],
    [],
  );

  assert.equal(result.groups.direct.length, 0);
  assert.equal(result.groups.inferred.length, 2);
  assert.equal(result.excerpts.length, 1);
  assert.equal(result.excerpts[0].skills.join(", "), "GitHub, Code Review");
});

test("known declarations and direct quotes stay distinct from absent sources", () => {
  const { groups } = groupSkillEvidence(
    [{ name: "Flutter", source: "skills_list" }, "Dart", { name: "Git", source: null }],
    [{ skillName: "Dart", source: "Dự án: Pocket Audio", evidenceText: "Built an offline music player using Dart." }],
    ["flutter"],
  );
  assert.equal(groups.declared[0].requirement, "Bắt buộc");
  assert.equal(groups.direct[0].name, "Dart");
  assert.equal(groups.unknown[0].name, "Git");
  assert.equal(groups.unknown[0].requirement, null);
});

test("a verification flag takes precedence over an otherwise direct-looking source", () => {
  const { groups } = groupSkillEvidence(
    [{ name: "GitHub", requires_interview_verification: true }],
    [{ skillName: "GitHub", source: "Dự án: Zolo", evidenceText: "Project context" }],
    [],
  );
  assert.equal(groups.inferred[0].name, "GitHub");
  assert.equal(groups.direct.length, 0);
});
