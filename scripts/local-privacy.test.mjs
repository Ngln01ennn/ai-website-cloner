import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (file) => readFile(file, "utf8");

test("Git and Docker exclude all environment variants, including nested site apps", async () => {
  const gitignore = await read(".gitignore");
  const dockerignore = await read(".dockerignore");
  assert.match(gitignore, /^\.env\*$/m);
  assert.match(dockerignore, /^\.env\*$/m);
  assert.match(dockerignore, /^\*\*\/\.env\*$/m);
  assert.doesNotMatch(gitignore, /^!\.env/m);
  assert.doesNotMatch(dockerignore, /^!.*\.env/m);
});

test("Docker build context excludes private browser state and package registry credentials", async () => {
  const dockerignore = await read(".dockerignore");
  for (const pattern of [".npmrc*", "**/.npmrc*", "playwright/.auth", "**/playwright/.auth", ".auth", "**/.auth"]) {
    assert.ok(dockerignore.split(/\r?\n/).includes(pattern), `missing Docker exclusion: ${pattern}`);
  }
  const gitignore = await read(".gitignore");
  assert.match(gitignore, /^\.npmrc\*$/m);
  assert.match(gitignore, /^playwright\/\.auth\/$/m);
  assert.match(gitignore, /^\.auth\/$/m);
});

test("Docker Compose development port is loopback-only by default", async () => {
  const compose = await read("docker-compose.yml");
  assert.match(compose, /"127\.0\.0\.1:\$\{DEV_PORT:-3001\}:3000"/);
  assert.doesNotMatch(compose, /"\$\{DEV_PORT:-3001\}:3000"/);
  // Production publishing is an explicit deployment action; do not silently alter it.
  assert.match(compose, /"\$\{PORT:-3000\}:3000"/);
});
