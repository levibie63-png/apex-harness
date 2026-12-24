<p align="center">
  <img src="assets/icon.svg" alt="Apex Harness logo" width="84" height="84" />
</p>

<h1 align="center">Apex Harness</h1>

<p align="center">
  <strong>A model-agnostic, extensible desktop workspace and orchestration harness for AI-assisted software engineering, research, and writing.</strong>
</p>

<p align="center">
  <a href="https://github.com/levibie63-png/apex-harness/actions/workflows/ci.yml"><img src="https://github.com/levibie63-png/apex-harness/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="https://github.com/levibie63-png/apex-harness/actions/workflows/security.yml"><img src="https://github.com/levibie63-png/apex-harness/actions/workflows/security.yml/badge.svg" alt="Security" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-Apache_2.0-blue.svg" alt="License: Apache-2.0" /></a>
</p>

<p align="center">
  TypeScript &middot; Electron &middot; React 19 &middot; Node.js 22.18+ / 24 LTS &middot; Zero-framework Core Engine
</p>

---

**Apex Harness** is an independently developed, open-source agentic AI coding harness inspired by the capabilities of OpenAI Codex, Claude Code, OpenCode, Google Antigravity, and other agentic software engineering platforms.

Instead of locking your workflow to a single model vendor or CLI, Apex Harness wraps **subscription CLIs**, **Agent Client Protocol (ACP) agents**, **direct API services**, and **local model servers** behind one unified desktop interface, one deterministic approval policy, and one portable session format. A single conversation can switch between models mid-thread, compare multiple models side by side, delegate parallel read-only helper tasks, run multi-step review-gated workflows, and roll back file changes per reply.

> **Current Status:** Active development (`v1.2.1`) — **Windows x64** is the verified desktop and installer platform (**macOS** and **Linux** packaging targets are configured/experimental and not yet verified on native hardware), backed by a cross-platform headless core engine verified by **85 automated tests** on Windows and Linux.

---

## Table of Contents

- [Project Vision](#project-vision)
- [Implemented Features](#implemented-features)
- [Experimental & Optional Integrations](#experimental--optional-integrations)
- [Supported AI Providers & Models](#supported-ai-providers--models)
- [System Requirements](#system-requirements)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Configuration](#configuration)
- [Practical Usage Examples](#practical-usage-examples)
- [Architecture Overview](#architecture-overview)
- [Security Considerations](#security-considerations)
- [Development Roadmap](#development-roadmap)
- [Contributing](#contributing)
- [Licensing & Third-Party Terms](#licensing--third-party-terms)
- [Support](#support)

---

## Project Vision

Modern AI-assisted engineering increasingly relies on combining strengths across models: using one model for architectural planning, another for implementation, a separate model for adversarial review, and local models for private or offline tasks.

Apex Harness aims to provide a transparent, locally owned, extensible engineering environment where:

- **Models are interchangeable** inside the same thread without losing conversation history or file-change provenance.
- **Safety rules are model-agnostic and deterministic**, enforced by code before tools run rather than relying on model self-restraint.
- **All user customization lives in plain files** (`~/.apex-harness`) that can be inspected, versioned, and safely shared without leaking credentials.

---

## Implemented Features

All capabilities below are implemented in the codebase and verified by the automated test suite (**85 tests** in `tests/`):

### Signature Cross-Model Capabilities (New in 1.2)
- **Live Bake-Off ("Arena")**: Give 2 to 4 different AIs the exact same build or bug-fix prompt. Apex Harness clones your trusted project into separate workspace copies on disk (excluding secrets, symlinks, `node_modules`, and files > 8 MB; folder limit 4,000 files / 120 MB — file separation, not an OS/container process sandbox), runs all competitors in parallel, automatically scores each build against your check/test command, renders **side-by-side live interactive previews** (`apex-preview://<session-id>`), checks for concurrent edits or deletions before applying, and lets you click **Keep This Winner** (with an automatic Undo safety backup) or **Combine Best Parts**.
- **Rival Verification ("Trust, But Verify")**: Toggle automatic or on-demand independent auditing where a second AI from a *different* provider inspects edited files in read-only `plan` mode for unfinished placeholders, broken claims, bugs, or obvious security issues. Uses fail-safe verdict parsing (`PASS`, `WARN`, `FAIL`, `INCONCLUSIVE` — empty, malformed, errored, or interrupted checks never pass) and offers a one-click **Send back to fix** button. *Rival Verification is an automated second-opinion check, not a guarantee of correctness or security.*
- **Auto-Pilot Brain (Smart Router & Quota Stretcher)**: Select **Auto-Pilot** in the Brain Picker (`Quality`, `Balanced`, or `Save Limits / Free First`). A fast deterministic classifier routes quick tasks to fast/free/local models and hard work to your strongest models, shifts routine turns off plans exceeding your configurable quota threshold (default `80%`), explains every choice in plain English, and tracks quota-saving turns in the **Usage & Savings Dashboard**.
- **Visual Time Machine & Plain-English Builder View**:
  - **Time Machine Bar**: Click any file-changing milestone along the top of a thread to see a plain-English summary, undo/redo, branch, or click **Preview This Moment** to interact with your project *as it existed at that historical checkpoint* (`apex-preview://snap.<session>.<snap>/`) without touching your live files on disk.
  - **Builder View vs. Developer View**: One-click switch between jargon-free plain-English activity summaries (*"Created game.html"*, *"Ran project tests — Passed"*) and full technical diffs/commands.
- **1-Click Project Blueprints, Starter Packs, Voice Mode & Safe Publish Helper**:
  - **6 Project Blueprints** (`Interactive Web App`, `Browser Game`, `Landing & Portfolio Site`, `Node.js Tool`, `Python Utility`, `Deep Research Workspace`) that scaffold clean starter files, live preview, instructions, and auto-checks.
  - **4 Curated Starter Packs** (`Web Designer`, `Game Maker`, `Bug Hunter`, `Security Auditor`) installing local `SKILL.md` guides, Flows, and Agents in one click.
  - **Voice Conversation Mode**: Combines speech dictation with automatic spoken read-aloud of finished replies.
  - **Guided Share / Publish Helper**: Pre-flight secret/readiness scan, deployment recipes (Netlify Drop, GitHub Pages, Vercel), and one-click **Clean Share Copy** export (strips secrets and `node_modules`).
  - **Opt-In Redacted Diagnostic Logging**: Structured JSONL logs (`APEX_DEBUG=1` or Settings → Safety) with automatic secret/token redaction.

### Multi-Model Orchestration
- **Mid-Thread Brain Switching & Rope Provenance**: Move a single conversation across different providers/models. A color-coded vertical "rope" along the thread indicates which provider wrote each turn, and engines receive an automatic handoff transcript of turns they have not seen.
- **Second Opinion & Side-by-Side Comparison**: Ask a different model for a read-only second opinion on the last answer, or compare 2 to 4 models simultaneously in read-only mode and synthesize a combined answer.
- **Rate-Limit Detection & Failover**: Detects quota/rate-limit errors, parses reset timestamps, and either offers one-click continuation with another ready brain (`ask`) or switches automatically through a user-defined failover list (`auto`).

### Agentic Workflows & Automation
- **Multi-Step Flows (`/build-and-check`, `/deep-research`, `/story`, `/second-look`, `/fix-until-green`)**: Named pipelines where each step can specify its own agent, brain (including an automatic *different* brain for independent review), mode cap, review gate (`VERDICT: PASS` / `VERDICT: FIX` retry loop), and human-in-the-loop pause point. Custom flows can be created in the UI or stored as JSON.
- **Project Auto-Check & Repair Loop**: Configure a per-project verification command (for example `npm test`) that runs automatically after file-modifying replies in trusted folders and optionally sends failures back to the model for up to `fixRounds` repair rounds.
- **Scheduled Automations**: Run recurring (`every` N minutes, `daily` on chosen weekdays) or one-shot (`once`) tasks in normal threads while Apex Harness is open (or minimized to the system tray), with optional missed-run catch-up.
- **Parallel Helper Subagents**: Models can spawn read-only helper agents (`ask_helper`) in parallel within the same project folder; helper approvals surface in the parent thread.
- **Message Queuing & Thread Branching**: Queue follow-up messages while a turn is running (reorder/cancel or interrupt-and-send-now) and branch a thread from any message to explore an alternative direction.

### Built-In Tooling, Skills, Memory & MCP
- **Built-In Tool Suite (API & Local Models)**: `read_file`, `list_files`, `search`, `write_file`, `edit_file`, `move_file`, `delete_file`, `run_command`, `read_web_page`, `ask_user`, plus long-running background process management (`start_process`, `read_process`, `stop_process`).
- **Model Context Protocol (MCP)**: Built-in MCP client (`2025-06-18`) supporting both local stdio servers and Streamable HTTP servers (trusted folders only).
- **Ephemeral Tool Lending to Plan CLIs**: Optionally exposes Apex Harness's memory, skills, helpers, and custom tools to subscription CLI engines over a turn-scoped loopback MCP endpoint (`/mcp`) that invalidates immediately when the turn ends.
- **Progressive-Disclosure Skills (`SKILL.md`)**: Discovers skills from `~/.apex-harness/skills`, project folders (`.apex/skills`, `.claude/skills`, `.agents/skills`), and optionally shared user directories (`~/.claude/skills`, `~/.codex/skills`, `~/.agents/skills`). Only one-line descriptions are advertised until a model calls `use_skill`.
- **Long-Term Local Memory**: Local TF-IDF + recency-weighted fact recall (`recall` / `remember`) scoped globally or per project, with automatic rejection of common secret/password patterns.
- **Web Search Adapters**: Optional web search tool for API and local models via Brave Search, Tavily, Exa, Serper, or a self-hosted SearXNG instance.
- **Custom Argv Tools & Lifecycle Hooks**: Register any local CLI program as a tool using safe argv template substitution (no shell string interpolation), and attach JSON-stdin hooks to `turn-start`, `before-tool` (blocking on non-zero exit), `after-tool`, and `turn-end`.

### Safety, Checkpoints & Workspace UI
- **Four Execution Modes (`Plan`, `Ask`, `Edits`, `Auto`)**: Plus per-folder trust enforcement (untrusted folders are locked to read-only `plan` mode).
- **Per-Reply Checkpoints & Undo/Redo**: Snapshots modified project files before and after file-changing turns (excluding secrets and heavy directories like `node_modules`/`.git`), supports per-reply undo/redo, and detects later manual edits before overwriting.
- **Workspace Panels**: Collapsible **Changes** panel (session diffs + uncommitted `git diff HEAD`), **Files** explorer, and isolated **Preview** panel (`apex-preview://` for trusted local HTML/SVG/PNG/Markdown or `localhost` dev servers).
- **Customization & Export**: 13 built-in themes, live CSS-variable theme editor, day/night system theme sync, wallpaper dimming, custom CSS, profiles, customizable keyboard shortcuts, global hotkeys, Command Palette (`Ctrl+K`), local usage tracking, thread export (Markdown, CSP-hardened HTML, JSON), and secret-stripped setup export/import.

---

## Experimental & Optional Integrations

The following capabilities exist in the codebase with known platform or ecosystem caveats:

- **Local Link Companion API (`src/core/link.ts`)**: A loopback-only (`127.0.0.1`) bearer-token HTTP API (`/v1/health`, `/v1/state`, `/v1/run`, `/v1/sessions/:id`, `/v1/sessions/:id/stop`, `/v1/automation`, `/v1/answer`) allowing local companion apps or scripts to launch sessions, monitor progress, and optionally submit approval responses (off by default). See [docs/local-link-api.md](docs/local-link-api.md).
- **ApexSkydive Desktop Control (`src/core/skydive.ts`)**: Optional integration with the local Windows desktop-automation companion *ApexSkydive 1.5* (discovered via `FREEFALL_HOME` or `~/.freefall`). If ApexSkydive is not installed/running, this integration remains inactive and can be switched to **Off** in **Settings → Connections**.
- **Cross-Platform Desktop Builds**: Windows x64 (`nsis`) is built and verified on Windows. macOS (`dmg`/`zip`, arm64 & x64) and Linux (`AppImage`/`deb`, x64) targets are configured in `package.json` (`npm run package:mac`, `npm run package:linux`) with cross-platform terminal launching (`src/main/main.ts`), but **have not yet been independently verified on native macOS or Linux desktop hardware**. Windows dictation hotkey injection and optional ApexSkydive integration remain Windows-only.

---

## Supported AI Providers & Models

Apex Harness ships with **58 built-in provider entries** in [`src/core/catalog.ts`](src/core/catalog.ts), plus support for adding arbitrary custom endpoints or ACP programs:

| Category | Built-In Count | Examples | Connection Mechanism |
| --- | --- | --- | --- |
| **Subscription Plans** | 3 | Claude plan (Claude Code), ChatGPT plan (Codex), Google AI plan (Antigravity `agy`) | Spawns the vendor's unmodified local CLI using your own local sign-in |
| **ACP Coding Agents** | 7 | GitHub Copilot, OpenCode, Gemini CLI, Cline, Goose, Qwen Code, Kimi CLI | Agent Client Protocol (JSON-RPC over stdio) |
| **API Services** | 39 | OpenAI (`responses`), Anthropic (`anthropic`), Google AI Studio, OpenRouter, Vercel AI Gateway, NVIDIA NIM, Hugging Face, Groq, Cerebras, DeepSeek, Mistral, xAI, Together, Fireworks, Cohere, Perplexity, Ollama Cloud, and 22 more | Direct HTTPS streaming (`chat`, `responses`, `anthropic`, or `ollama` wire format) |
| **Local Model Servers** | 9 | Ollama, LM Studio, llama.cpp server, vLLM, Jan, KoboldCpp, GPT4All, Docker Model Runner, Lemonade | Loopback HTTP (`127.0.0.1`), no API key required |
| **Custom Providers** | Unlimited | Any OpenAI-, Anthropic-, or Ollama-compatible URL, or any ACP CLI | Configured in **Settings → Brains → Add another service** |

> **Google AI Studio Free-Tier Guard:** Google AI Studio defaults to filtering/blocking non-free-tier models (`freeOnly` guard) until explicitly disabled in Settings. Keep sensitive or proprietary code off free-tier endpoints where provider terms allow training on submitted data.

For the complete provider table, wire protocols, and environment variable names, see [docs/providers.md](docs/providers.md).

---

## System Requirements

- **Node.js**: `>= 22.18.0` (recommended: **Node.js 24 LTS** — required for native TypeScript execution in tests and scripts without an extra transpile step)
- **npm**: bundled with Node.js (`npm 10+`)
- **Operating System**:
  - **Windows 10 / 11 (x64)**: Primary tested desktop & installer packaging target
  - **Linux / macOS**: Supported for headless core development, testing, and building from source; desktop packaging targets are configured/experimental and not yet verified on native hardware
- **Optional External CLIs**: Install and authenticate only the subscription CLIs or local runtimes you want to use (e.g., `claude`, `codex`, `agy`, `ollama`, etc.)

---

## Installation

### Run from Source (Recommended for Developers)

```bash
git clone https://github.com/levibie63-png/apex-harness.git
cd apex-harness
npm install
npm start
```

If Electron's binary was skipped by your npm configuration (for example, npm 11 install-script restrictions), install it once:

```bash
node node_modules/electron/install.js
```

### Build Desktop Installers

```bash
npm run package        # Windows x64 NSIS installer (release/APEX-Harness-Setup-1.2.1.exe)
npm run package:mac    # macOS arm64/x64 DMG + ZIP (run on macOS)
npm run package:linux  # Linux x64 AppImage + deb (run on Linux)
```

Note that locally built installers are **unsigned**, so Windows SmartScreen or macOS Gatekeeper may display a warning unless signed with a code-signing certificate.

### Verify Build & Tests

```bash
npm run typecheck
npm test
npm run build
npm run smoke
```

Or run the full verification suite in one command:

```bash
npm run check
```

---

## Quick Start

1. **Launch Apex Harness**: Run `npm start` (or install the packaged desktop build).
2. **Connect a Brain**: Open **Settings → Brains**:
   - **Subscription CLI**: If Claude Code, Codex, or Antigravity is already installed and signed in on your machine, click **Check again**.
   - **Local Model**: Start Ollama or LM Studio with a chat-capable model, then click **Check**.
   - **API Service**: Expand a service (for example OpenAI, Anthropic, OpenRouter, or Groq), paste your API key, and click **Save key** (encrypted via OS-level `safeStorage`). Alternatively, set environment variables listed in [`.env.example`](.env.example).
3. **Choose a Project Folder & Trust Mode**:
   - Start a new session on the Home screen and select a project folder.
   - New folders start **look-only (`Plan`)** until you click **Trust this folder**.
   - Pick an execution mode (`Plan`, `Ask`, `Edits`, or `Auto`).
4. **Work with Flows, Commands & `@` Mentions**:
   - Type `/` in the composer to trigger flows (such as `/build-and-check`, `/fix-until-green`, `/deep-research`) or slash commands (`/explain`, `/review`, `/fix`, `/rehearse`).
   - Type `@` to attach project files directly (secret files are automatically excluded).
   - Use **Changes**, **Files**, and **Preview** in the thread header, or press `Ctrl+K` to open the Command Palette.

---

## Configuration

All persistent user data lives in plain files inside **`~/.apex-harness`** (on Windows: `%USERPROFILE%\.apex-harness`), or the directory set in the `APEX_HOME` environment variable:

| Path | Contents |
| --- | --- |
| `settings.json` | UI preferences, defaults, trusted folders, custom providers, MCP servers, hooks, profiles |
| `vault.json` | Encrypted API and search keys (Electron `safeStorage` / DPAPI; never exported) |
| `link.json` | Runtime Local Link URL and per-launch bearer token (deleted on exit) |
| `sessions/<id>.json` | Saved thread history, provider metadata, and native engine resume pointers |
| `checkpoints/<session>/` | Content-addressed file snapshots for per-reply undo/redo |
| `agents/`, `commands/`, `flows/`, `tools/`, `themes/`, `skills/` | User-created customizations |
| `memory.json`, `projects.json`, `automations.json`, `usage.json` | Long-term memory, per-project configs, schedules, and local token/time ledger |

See [docs/configuration.md](docs/configuration.md) and [`.env.example`](.env.example) for full details.

---

## Practical Usage Examples

### 1. Run a Review-Gated Engineering Flow
In a trusted project session, type:
```text
/build-and-check Add input validation and unit tests for the CSV parser
```
Apex Harness executes:
1. **Plan** (`plan` mode) — inspects the codebase and proposes a plan.
2. **Build** — implements the changes and runs checks.
3. **Review** (`reviewer` agent, automatically routed to a *second* configured brain when available, gated on `VERDICT: PASS` / `VERDICT: FIX` for up to 3 repair rounds).

### 2. Query the Local Link API from a Companion Script
See [`examples/link-client.mjs`](examples/link-client.mjs):
```bash
node examples/link-client.mjs
```
Reads `~/.apex-harness/link.json`, checks `GET /v1/health`, and prints active sessions, ready brains, and available flows from `GET /v1/state`.

### 3. Add a Project Skill, Custom Flow, or Custom Agent
Ready-to-use templates live in [`examples/`](examples/README.md):
- [`examples/custom-skill/SKILL.md`](examples/custom-skill/SKILL.md) — drop into `.apex/skills/<name>/SKILL.md`
- [`examples/custom-flow.json`](examples/custom-flow.json) — drop into `~/.apex-harness/flows/`
- [`examples/custom-agent.json`](examples/custom-agent.json) — drop into `~/.apex-harness/agents/`

### 4. Developer Diagnostic Scripts
```bash
# Check reachability of all built-in API provider endpoints (sends no keys or personal data)
node scripts/check-providers.ts

# Run a temporary live end-to-end conversation test against a configured provider
node scripts/live.ts <provider-id> <model-id>
```

---

## Architecture Overview

Apex Harness separates headless orchestration from Electron and React so that all core logic can be tested directly in Node.js without starting a browser window:

```mermaid
flowchart LR
    UI["src/ui/ (React 19 Renderer)"] <-->|IPC Bridge| Main["src/main/ (Electron Main + SafeVault)"]
    Companion["Local Companions"] <-->|HTTP /v1/* + Token| Link["src/core/link.ts"]
    Main --> Harness["src/core/harness.ts (Session Orchestrator)"]
    Link --> Harness
    Harness --> Policy["src/core/policy.ts (Unified Safety Policy)"]
    Harness --> State["Custom / Flows / Checkpoints / Memory / Skills / Schedule / Usage"]
    Harness --> Engines["src/core/engines/"]
    Engines --> Claude["claude.ts (Claude Code CLI)"]
    Engines --> Codex["codex.ts (Codex App-Server)"]
    Engines --> ACP["acp.ts (ACP Agents)"]
    Engines --> API["api.ts + wires.ts (Chat / Responses / Anthropic / Ollama)"]
    API --> Tools["src/core/tools/ (ToolBox / MCP / Search / Helpers / Processes)"]
    Link -.->|Ephemeral /mcp| Tools
```

| Layer | Path | Responsibility |
| --- | --- | --- |
| **Core Orchestrator** | `src/core/` | Sessions, handoffs, failover, flows, checkpoints, policy engine, memory, skills, scheduler, local HTTP/MCP link, usage ledger |
| **Engine Adapters** | `src/core/engines/` | Claude Code (`stream-json`), Codex (`app-server` JSON-RPC), ACP agents, and 4-wire streaming HTTP loop |
| **Tools & Extensions** | `src/core/tools/` | Built-in file/command/web tools, SSRF/symlink checks, MCP client, web search, helpers, background processes, custom argv tools |
| **Electron Shell** | `src/main/` | Hardened BrowserWindow, `apex://` & `apex-preview://` protocols, `SafeVault` encryption, tray, notifications, hotkeys |
| **Desktop UI** | `src/ui/` | React 19 interface, rope thread view, composer, diff/file/preview panels, settings, theme editor, command palette |

Read [ARCHITECTURE.md](ARCHITECTURE.md) for the complete architecture reference.

---

## Security Considerations

Apex Harness implements defense-in-depth safeguards at the policy, credential, network, and Electron layers:

- **Untrusted folders are always read-only**, and root drives / home directories cannot be trusted.
- **Deterministic command & path policy** (`src/core/policy.ts`) refuses destructive commands in every mode, forces confirmation on risky commands and secret/control files, and resolves symlinks (`realPath`) before evaluating boundaries.
- **OS-encrypted key storage** (`safeStorage`) keeps keys out of renderer state, settings files, and exported setups; child processes have secret environment variables stripped.
- **SSRF & DNS rebinding protection** in both web fetching (private IP check after DNS resolution + redirect approval) and the Local Link server (loopback bind, per-launch token, `Origin` rejection, `Host` validation).
- **Important boundary:** Apex Harness is **not a sealed OS container sandbox**. Use `Auto` mode only in trusted folders with recoverable work.

Read [SECURITY.md](SECURITY.md) and [docs/security-model.md](docs/security-model.md) before running autonomous workflows or reporting vulnerabilities.

---

## Development Roadmap

Planned work is tracked in [ROADMAP.md](ROADMAP.md), including:

- Native hardware verification for macOS (`dmg`/`zip`) and Linux (`AppImage`/`deb`) desktop installers
- Expanded provider compatibility tests across live endpoints and Claude Code `stream-json` turns
- Optional containerized/OS-sandboxed command execution profiles beneath `src/core/policy.ts`
- Encrypted storage for MCP server environment variables and headers
- Code-signed installer releases

---

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md) and our [Code of Conduct](CODE_OF_CONDUCT.md) before opening a pull request.

Good starting areas include adding or testing model providers in `src/core/catalog.ts`, improving cross-platform desktop polish (macOS/Linux), expanding policy and engine unit tests, and improving documentation.

---

## Licensing & Third-Party Terms

- **Project License:** Licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for attribution details.
- **Third-Party Provider Rules:** Subscription plan integrations (`claude-plan`, `chatgpt-plan`, `google-plan`) invoke the user's own locally installed, unmodified official CLIs for personal use. Review each provider's terms of service before sharing, redistributing, or using subscriptions commercially:
  - Anthropic Claude Code legal & compliance: <https://code.claude.com/docs/en/legal-and-compliance>
  - OpenAI Codex / Sign in with ChatGPT documentation: <https://learn.chatgpt.com/docs/app-server>
  - Google Antigravity FAQ: <https://antigravity.google/docs/faq/>
- **Independence Disclaimer:** Apex Harness is an independent open-source project and is not affiliated with, made by, or endorsed by Anthropic, OpenAI, Google, or any listed model provider.

---

## Support

See [SUPPORT.md](SUPPORT.md) for documentation links, issue reporting guidelines, and community channels.
