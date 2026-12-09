import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const workflow = readFileSync(new URL("../.github/workflows/doctor.yml", import.meta.url), "utf8")
  .replace(/\r\n/g, "\n");

test("doctor workflow is compatible with the repository-wide immutable-action policy", () => {
  const references = [...workflow.matchAll(/^\s*-\s*uses:\s*([^\s#]+)/gm)].map((match) => match[1]);
  assert.equal(references.length, 2);
  for (const reference of references) {
    assert.match(reference, /^actions\/(?:checkout|setup-node)@[a-f0-9]{40}$/);
  }
  assert.match(workflow, /persist-credentials: false/);
});

test("doctor retains read-only permissions and the four cross-platform shell checks", () => {
  assert.match(workflow, /^permissions:\s*\n  contents: read\s*$/m);
  assert.doesNotMatch(workflow, /pull_request_target|contents: write/);
  for (const entry of [
    "- os: ubuntu-latest\n            shell: bash",
    "- os: macos-latest\n            shell: bash",
    "- os: windows-latest\n            shell: pwsh",
    "- os: windows-latest\n            shell: cmd",
  ]) assert.ok(workflow.includes(entry));
  assert.match(workflow, /run: node --test scripts\/doctor\.test\.mjs scripts\/doctor-ci-security\.test\.mjs/);
});
