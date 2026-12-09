import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { runDoctor } from "./doctor.mjs";

const connected = "playwright: npx -y @playwright/mcp@latest - ✓ Connected";
function diagnose({ version = "24.0.0", git = true, agents = ["claude"], mcp = connected, status = 0 } = {}) {
  const lines = [];
  const code = runDoctor({
    nodeVersion: version,
    write: (line) => lines.push(line),
    run: (command, args) => {
      if (command === "git") return { status: git ? 0 : 1 };
      if (args[0] === "--version") return { status: agents.includes(command) ? 0 : null };
      return { status, stdout: mcp };
    },
  });
  return { code, output: lines.join("\n") };
}

test("Node 24+ and all must-haves pass with a connected Claude MCP", () => {
  for (const version of ["24.0.0", "25.1.0"]) {
    const result = diagnose({ version });
    assert.equal(result.code, 0);
    assert.match(result.output, /PASS Claude Playwright MCP/);
    assert.match(result.output, /does not verify sign-in/);
  }
});

test("every missing must-have produces a plain fix and non-zero exit", () => {
  const result = diagnose({ version: "22.0.0", git: false, agents: [] });
  assert.equal(result.code, 1);
  for (const name of ["Node.js", "Git", "Agent CLI"]) assert.ok(result.output.includes(`FAIL ${name}`));
  assert.equal((result.output.match(/Fix:/g) || []).length, 3);
  assert.match(result.output, /3 required check/);
});

test("alternative agents do not imply that browser access was verified", () => {
  for (const agent of ["codex", "opencode"]) {
    const result = diagnose({ agents: [agent] });
    assert.equal(result.code, 0);
    assert.match(result.output, /WARN Browser access/);
    assert.match(result.output, /configure a browser tool/);
  }
});

test("Claude still requires MCP when another agent is installed", () => {
  assert.equal(diagnose({ agents: ["claude", "codex"], mcp: "" }).code, 1);
});

test("absent, disconnected, failed, unrelated, and failed-command MCPs are rejected", () => {
  for (const mcp of ["", "No MCP servers configured", "playwright: example - Connected",
    "@playwright/mcp - Disconnected", "@playwright/mcp - Not connected",
    "@playwright/mcp - Failed to connect", "@playwright/mcp - Error: Connected",
    "@playwright/mcp-pretender - Connected", "@playwright/mcp - Connecting"]) {
    const result = diagnose({ mcp });
    assert.equal(result.code, 1, mcp);
    assert.match(result.output, /claude mcp add/);
    assert.match(result.output, /cmd \/c npx/);
  }
  assert.equal(diagnose({ status: 1 }).code, 1);
  assert.equal(diagnose({ status: null }).code, 1);
});

test("MCP matching accepts version pins, CRLF, and a custom server name", () => {
  assert.equal(diagnose({ mcp: "Other: example - Connected\r\nbrowser: npx @playwright/mcp@0.0.50 - Connected\r\n" }).code, 0);
});

test("real CLI resolves PATH executables and Windows .cmd shims in paths with spaces", () => {
  const directory = mkdtempSync(path.join(os.tmpdir(), "doctor tools & spaces "));
  const cli = fileURLToPath(new URL("./doctor.mjs", import.meta.url));
  try {
    const fixture = path.join(directory, "fixture.cjs");
    writeFileSync(fixture, `console.log(process.argv.includes("mcp") ? ${JSON.stringify(connected)} : "fixture 1.0");`);
    for (const tool of ["git", "claude"]) {
      const filename = path.join(directory, tool + (process.platform === "win32" ? ".cmd" : ""));
      writeFileSync(filename, process.platform === "win32"
        ? `@"${process.execPath}" "${fixture}" %*\r\n`
        : `#!/bin/sh\n"${process.execPath}" "${fixture}" "$@"\n`);
      if (process.platform !== "win32") chmodSync(filename, 0o755);
    }
    const env = { ...process.env, PATH: directory };
    const passing = spawnSync(process.execPath, [cli], { env, encoding: "utf8" });
    assert.equal(passing.status, 0, passing.stdout + passing.stderr);
    assert.match(passing.stdout, /PASS Claude Playwright MCP/);
    rmSync(path.join(directory, process.platform === "win32" ? "git.cmd" : "git"));
    const failing = spawnSync(process.execPath, [cli], { env, encoding: "utf8" });
    assert.equal(failing.status, 1, failing.stdout + failing.stderr);
    assert.match(failing.stdout, /FAIL Git/);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
