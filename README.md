<div align="center">

# AI Website Cloner

### Clone a website with your AI coding agent

Give your agent a URL and it rebuilds the page as a clean Next.js app you can edit.

**Best results with [Claude Code](https://docs.anthropic.com/en/docs/claude-code) + Opus 5.5. Also supports Codex, Cursor, and OpenCode.**

[![Use this template](https://img.shields.io/badge/Use_this_template-Create_your_copy-2ea44f?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Ngln01ennn/ai-website-cloner/generate) [![Stuck at setup?](https://img.shields.io/badge/Stuck_at_setup%3F-Ask_here-5865F2?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Ngln01ennn/ai-website-cloner/issues/new/choose)

[Before you start](#before-you-start) · [Quick Start](#quick-start) · [Watch Demo](#demo) · [Windows notes](#windows-notes)

<a href="https://github.com/Ngln01ennn/ai-website-cloner/blob/master/LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT License" /></a> <img src="https://img.shields.io/endpoint?url=https://raw.githubusercontent.com/Ngln01ennn/ai-website-cloner/badges/token-badge.json" alt="tokens" />

<sub>Maintained by [N01ennn](https://github.com/Ngln01ennn). Based on [JCodesMore/ai-website-cloner-template](https://github.com/JCodesMore/ai-website-cloner-template) by JCodesMore, used under the MIT License.</sub>

</div>

---

## Demo

[![Watch the demo](docs/design-references/comparison.png)](https://youtu.be/O669pVZ_qr0)

> Click the image above to watch the demo of the original template on YouTube (by JCodesMore).

## Before you start

You need five things on your computer. Set them up once; it usually takes 10–20 minutes. On Windows, read the [Windows notes](#windows-notes) first.

1. **Node.js 24 or newer.** Install it from [nodejs.org](https://nodejs.org/) (Windows: `winget install OpenJS.NodeJS.LTS`). Check with `node -v`.
2. **Git.** Install it from [git-scm.com](https://git-scm.com/downloads) (Windows: `winget install Git.Git`). Check with `git --version`.
3. **An AI coding agent you can run in a terminal.** We recommend Claude Code:

   ```bash
   # macOS, Linux or WSL
   curl -fsSL https://claude.ai/install.sh | bash
   ```

   ```powershell
   # Windows PowerShell
   irm https://claude.ai/install.ps1 | iex
   ```

   Check with `claude --version`. Using another agent? Install it from its own page: [Codex CLI](https://github.com/openai/codex), [OpenCode](https://opencode.ai/), [Cursor](https://cursor.com/).

4. **A signed-in account or a model key.** The template is free, but the agent needs model access: a paid plan or API credits from its provider. For Claude Code, run `claude` and follow the sign-in: use a Claude subscription, or an Anthropic Console account billed per use (or set `ANTHROPIC_API_KEY`). Codex signs in with ChatGPT or an `OPENAI_API_KEY`. Check current prices on the provider's site before you start.
5. **Browser access for the agent.** The agent has to open the website and take screenshots to copy it. Have Google Chrome installed, then add the [Playwright MCP](https://github.com/microsoft/playwright-mcp) browser tool:

   ```bash
   # macOS, Linux or WSL
   claude mcp add playwright -- npx @playwright/mcp@latest
   ```

   ```powershell
   # Windows PowerShell (native Windows needs the cmd /c wrapper)
   claude mcp add playwright -- cmd /c npx @playwright/mcp@latest
   ```

   Check it: start `claude`, type `/mcp` and look for `playwright` as connected, then ask *"Open https://example.com and take a screenshot."* In Codex, Cursor or OpenCode, add the same Playwright MCP server in the agent's MCP settings.

Stuck on any step? [Open a "Stuck at setup" issue](https://github.com/Ngln01ennn/ai-website-cloner/issues/new/choose) and say which step and what you saw.

## Quick Start

### 1. Get the project

**Recommended: ask your agent.** Start your agent (`claude`) and paste this:

```text
Set up https://github.com/Ngln01ennn/ai-website-cloner
as a standalone project in a new folder on my computer.
Ask me where to put it. Clone the repository, remove its origin remote,
install dependencies with npm ci, and run npm run check. Leave it ready for me
to clone a website.
```

**Or do it yourself in a terminal:**

```bash
git clone https://github.com/Ngln01ennn/ai-website-cloner.git my-clone
cd my-clone
npm ci
npm run check
```

**Or create your own GitHub repository:**

[![Use this template](https://img.shields.io/badge/Use_this_template-Create_your_copy-2ea44f?style=for-the-badge&logo=github&logoColor=white)](https://github.com/Ngln01ennn/ai-website-cloner/generate)

Give it a name and click **Create repository**. Then clone your new repository onto your computer, run `npm ci`, and run `npm run check`.

`npm run check` should end without errors. That means the project is ready.

### 2. Clone a website

Open a terminal in the project folder and start your agent with browser access (see [Before you start](#before-you-start), step 5):

```bash
cd my-clone
claude
```

In Claude Code or Cursor, run:

```text
/clone-website https://example.com
```

In Codex or OpenCode, ask: *"Use the clone-website skill to clone https://example.com"*.

Replace the URL with a website you own or are allowed to copy. The agent inspects it, builds it, compares it with the original, and runs the final check. That can take a while for a big page; start with a simple one.

### 3. Look at your clone

```bash
npm run dev
```

Open http://localhost:3000 in your browser. Before cloning you see a "Clone target not yet built" page; after cloning you see your copy. Ask your agent for any changes you want.

### 4. Tell us it worked

Finished your first clone? [Open a "My first clone" issue](https://github.com/Ngln01ennn/ai-website-cloner/issues/new/choose). It takes a minute and helps the next person.

*Coming soon: each cloned site in its own folder, so one project can hold several clones.*

## Windows notes

- Use **PowerShell** or **Windows Terminal**. After installing Node.js, Git or Claude Code, close and reopen the terminal so the new commands are found.
- If PowerShell says *"running scripts is disabled on this system"* when you run `npm` or `npx`, run this once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
- Claude Code on Windows needs [Git for Windows](https://git-scm.com/downloads/win) (step 2). WSL works too; then follow the macOS/Linux commands inside WSL.
- MCP servers started with `npx` need the `cmd /c` wrapper on native Windows, as shown in step 5.
- Keep the project in a short path without spaces, such as `C:\dev\my-clone`, to avoid long-path errors in `node_modules`.

## Supported Platforms

| Agent                                                         | Status                     |
| ------------------------------------------------------------- | -------------------------- |
| [Claude Code](https://docs.anthropic.com/en/docs/claude-code) | **Recommended** — Opus 5.5 |
| [Codex CLI](https://github.com/openai/codex)                  | Supported                  |
| [OpenCode](https://opencode.ai/)                              | Supported                  |
| [Cursor](https://cursor.com/)                                 | Supported                  |

## Prerequisites

See [Before you start](#before-you-start): Node.js 24+, Git, an AI coding agent with model access, and browser access for the agent.

## Tech Stack

- **Next.js 16** — App Router, React 19, TypeScript strict
- **shadcn/ui** — Base UI primitives + Tailwind CSS v4
- **Tailwind CSS v4** — oklch design tokens
- **Lucide React** — default icons (replaced by extracted SVGs during cloning)

## How It Works

The `/clone-website` skill follows four steps:

1. **Map** — map source URLs to local routes and preserve existing work.
2. **Observe** — inspect desktop/mobile pages, extract real assets and fonts, and exercise alternate states.
3. **Build** — implement editable components and working interactions; delegate independent sections when useful.
4. **Compare** — review source and local pages at matched sizes/states, repair visible differences, and run the production check.

Framer pages and animated sites have focused inspection guidance for responsive variants, media, sticky scenes, and scroll/time-driven motion. Direct HTTP or asset tools handle extraction where practical; browser comparisons establish appearance and behavior. Deliverables include route mappings, run instructions, comparison screenshots, and any remaining gaps.

## Use Cases

- **Platform migration** — rebuild a site you own from WordPress/Webflow/Squarespace into a modern Next.js codebase
- **Lost source code** — your site is live but the repo is gone, the developer left, or the stack is legacy. Get the code back in a modern format
- **Learning** — deconstruct how production sites achieve specific layouts, animations, and responsive behavior by working with real code

## Not Intended For

- **Phishing or impersonation** — this project must not be used for deceptive purposes, impersonation, or any activity that breaks the law.
- **Passing off someone's design as your own** — logos, brand assets, and original copy belong to their owners.
- **Violating terms of service** — some sites explicitly prohibit scraping or reproduction. Check first.

## Project Structure

```
src/
  app/              # Next.js routes
  components/       # React components
    ui/             # shadcn/ui primitives
    sites/<site>/   # Source-specific components and extracted SVGs
  lib/utils.ts      # cn() utility
  types/            # TypeScript interfaces
  hooks/            # Custom React hooks
public/
  sites/<site>/     # Source-specific images, fonts, videos, and other assets
docs/
  research/<site>/  # Page brief, asset map, and inspection evidence
  design-references/ # Screenshots
.agents/skills/
  clone-website/    # Canonical skill and inspection reference
.claude/commands/
  clone-website.md  # Thin Claude Code bridge
AGENTS.md           # Agent instructions (single source of truth)
CLAUDE.md           # Claude Code config (imports AGENTS.md)
```

## Commands

```bash
npm run dev    # Start dev server
npm run build  # Production build
npm run lint   # ESLint check
npm run typecheck # TypeScript check
npm run check  # Run lint + typecheck + build
```

### If using docker

```bash
docker compose up app --build # build and run the app
docker compose up dev --build # run the app in dev mode on port 3001
```

## Agent Support

The project keeps one portable Agent Skill at `.agents/skills/clone-website/`. Codex, Cursor, and OpenCode read it directly. Claude Code uses the small command bridge at `.claude/commands/clone-website.md` so `/clone-website` and its arguments continue to work without exposing a duplicate skill to the other agents.

## License

MIT. See [LICENSE](LICENSE).

Based on [JCodesMore/ai-website-cloner-template](https://github.com/JCodesMore/ai-website-cloner-template), copyright (c) 2025 JCodesMore, under the MIT License. Changes in this copy are by N01ennn.
