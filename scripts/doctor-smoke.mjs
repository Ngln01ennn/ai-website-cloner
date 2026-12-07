import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Exercise npm's entry point through the platform's default command shell.
// Hosted runners need not have an agent installed; either diagnostic result is valid.
const result = spawnSync("npm run doctor", { shell: true, encoding: "utf8", timeout: 120_000 });
process.stdout.write(result.stdout || "");
process.stderr.write(result.stderr || "");
assert.ok([0, 1].includes(result.status), `Unexpected exit: ${result.status}`);
assert.match(result.stdout, /Website Cloner setup doctor/);
assert.match(result.stdout, /Required checks passed|Setup needs attention/);
