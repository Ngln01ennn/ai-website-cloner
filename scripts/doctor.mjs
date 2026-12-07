import { spawnSync } from "node:child_process";
import { accessSync, constants } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Resolve npm's .cmd shims as well as native executables on Windows.
function probe(command, args) {
  const windows = process.platform === "win32";
  const extensions = windows
    ? (process.env.PATHEXT || ".COM;.EXE;.BAT;.CMD").split(";")
    : [""];
  let executable;
  for (const directory of (process.env.PATH || "").split(path.delimiter)) {
    if (!directory) continue;
    for (const extension of extensions) {
      const candidate = path.resolve(directory.replace(/^"|"$/g, ""), command + extension);
      try {
        accessSync(candidate, windows ? constants.F_OK : constants.X_OK);
        executable = candidate;
        break;
      } catch {
        // Try the next PATH entry.
      }
    }
    if (executable) break;
  }
  if (!executable) return { status: null, stdout: "" };
  const batch = windows && /\.(cmd|bat)$/i.test(executable);
  // Only fixed, internal arguments reach cmd.exe. Never interpolate user input.
  // Refuse expansion characters in a shim path rather than letting cmd expand them.
  if (batch && /[%!\r\n"]/.test(executable)) return { status: null, stdout: "" };
  try {
    return spawnSync(
      batch ? (process.env.ComSpec || "cmd.exe") : executable,
      batch ? ["/d", "/s", "/c", `""${executable}" ${args.join(" ")}"`] : args,
      {
        encoding: "utf8",
        timeout: 15_000,
        maxBuffer: 1024 * 1024,
        windowsHide: true,
        windowsVerbatimArguments: batch,
      },
    );
  } catch {
    return { status: null, stdout: "" };
  }
}

/** Read-only preflight. A runner seam lets tests exercise every failure without installs. */
export function runDoctor({ run = probe, nodeVersion = process.versions.node, write = console.log } = {}) {
  let failures = 0;
  const check = (ok, name, detail, fix) => {
    write(`${ok ? "PASS" : "FAIL"} ${name}: ${detail}`);
    if (!ok) {
      failures++;
      write(`  Fix: ${fix}`);
    }
  };
  write("Website Cloner setup doctor (read-only)");
  check(
    Number(nodeVersion.split(".")[0]) >= 24,
    "Node.js",
    `${nodeVersion} (requires 24+)`,
    "Install Node.js 24 or newer from https://nodejs.org/ then reopen your terminal.",
  );
  check(
    run("git", ["--version"]).status === 0,
    "Git",
    "git --version",
    "Install Git from https://git-scm.com/downloads then reopen your terminal.",
  );
  const agents = ["claude", "codex", "opencode"].filter(
    (agent) => run(agent, ["--version"]).status === 0,
  );
  check(
    agents.length > 0,
    "Agent CLI",
    agents.length ? agents.join(", ") : "No working claude, codex, or opencode on PATH.",
    "Install Claude Code (https://code.claude.com/docs/en/setup), Codex (https://developers.openai.com/codex/cli), or OpenCode (https://opencode.ai/docs/). Reopen your terminal and run its --version command.",
  );
  if (agents.includes("claude")) {
    const mcp = run("claude", ["mcp", "list"]);
    // Match the actual package, not merely a server named 'playwright'.
    // A configured-but-disconnected server is not ready for a first clone.
    const connected = mcp.status === 0 && (mcp.stdout || "").split(/\r?\n/).some(
      (line) => /@playwright\/mcp(?:@[\w.^~*-]+)?(?=\s|$)/i.test(line)
        && /\bconnected\b/i.test(line)
        && !/\b(not connected|disconnected|failed|error)\b/i.test(line),
    );
    check(
      connected,
      "Claude Playwright MCP",
      connected ? "Playwright MCP is connected." : "No connected @playwright/mcp entry from claude mcp list.",
      'In this folder run: claude mcp add --transport stdio playwright -- npx -y @playwright/mcp@latest\n  Then run claude mcp list. If the entry already exists, use claude mcp get playwright and fix its command or connection. On Windows, if npx cannot launch, re-add it with: claude mcp add --transport stdio playwright -- cmd /c npx -y @playwright/mcp@latest',
    );
  } else {
    write("WARN Browser access: Claude Playwright MCP not checked (Claude Code is not installed).");
    write("  For Codex/OpenCode, configure a browser tool in that agent and ask it to open a URL and take a screenshot before cloning.");
  }
  write("NOTE CLI presence does not verify sign-in, model access, browser installation, or a finished clone.");
  write(failures
    ? `Setup needs attention: ${failures} required check(s) failed. Fix the items above and rerun npm run doctor.`
    : "Required checks passed. Next: verify agent sign-in and ask it to open a URL and take a screenshot.");
  return failures ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  process.exitCode = runDoctor();
}
