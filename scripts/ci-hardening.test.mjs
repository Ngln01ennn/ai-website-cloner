import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

const workflowDir = path.resolve(".github/workflows");

test("third-party workflow actions use immutable commit references", async () => {
  const files = (await readdir(workflowDir)).filter((file) => /\.ya?ml$/.test(file));
  let actions = 0;
  for (const file of files) {
    const text = await readFile(path.join(workflowDir, file), "utf8");
    for (const match of text.matchAll(/^\s*uses:\s*([^\s#]+)/gm)) {
      const reference = match[1];
      if (reference.startsWith("./")) continue;
      actions += 1;
      assert.match(reference, /^[\w.-]+\/[\w./-]+@[a-f0-9]{40}$/, `${file}: ${reference}`);
    }
    assert.doesNotMatch(text, /^\s*pull_request_target\s*:/m, `${file}: privileged PR trigger`);
  }
  assert.ok(actions > 0, "workflow fixtures must contain actions");
});

test("quality CI has an explicit read-only token and no persisted checkout credential", async () => {
  const ci = await readFile(path.join(workflowDir, "ci.yml"), "utf8");
  assert.match(ci, /^permissions:\s*\n  contents: read\s*$/m);
  assert.doesNotMatch(ci, /^\s+contents: write\s*$/m);
  assert.match(ci, /persist-credentials: false/);
  assert.match(ci, /os: \[ubuntu-latest, windows-latest\]/);
  assert.match(ci, /run: node --test\s*$/m);
  assert.match(ci, /run: npm audit --audit-level=high\s*$/m);
});

test("badge publisher still references its runtime token rather than a literal credential", async () => {
  const badge = await readFile(path.join(workflowDir, "token-badge.yml"), "utf8");
  assert.ok(badge.includes("${GH_TOKEN}@github.com/"));
  assert.match(badge, /GH_TOKEN: \$\{\{ github\.token \}\}/);
});
