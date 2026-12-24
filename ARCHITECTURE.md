# Architecture

This document describes the verified software architecture of **Apex Harness** (`v1.2.0`), its runtime boundaries, data flow, and extension points.

## Design Principles

1. **Headless Core First**: All session management, model protocols, tools, policy checks, checkpoints, memory, flows, and automations live in `src/core/` with **zero dependency on Electron or React**. The full core test suite runs directly on Node.js (`node --test`).
2. **Unified Security Policy**: Every engine—whether an external CLI (`claude`, `codex`), an ACP agent, an API/local tool loop, or an ephemeral MCP tool bridge—routes tool approvals through `Harness.approve()` → `judge()` in `src/core/policy.ts`.
3. **Plain-File Local State**: User settings, sessions, agents, commands, flows, custom tools, themes, skills, memories, and usage logs are stored as inspectable files under `~/.apex-harness` (or `APEX_HOME`) using atomic temporary-file renames (`src/core/store.ts`). Only API/search keys are encrypted (`vault.json`).
4. **Minimal Dependency Footprint**: The core engine uses only Node.js built-in modules (`node:http`, `node:net`, `node:fs`, `node:crypto`, `node:child_process`, `node:dns/promises`, `node:path`). Third-party packages are used exclusively for Markdown/code rendering and the Electron + React desktop shell.

---

## High-Level System Diagram

```mermaid
flowchart TB
    subgraph Renderer["Renderer Process (src/ui/ — sandboxed React 19)"]
        UI["main.tsx / Thread.tsx / Composer.tsx / Pages.tsx / Settings.tsx / Palette.tsx"]
        UIStore["src/ui/store.ts (IPC client & reactive store)"]
    end

    subgraph Main["Electron Main Process (src/main/)"]
        Preload["preload.ts (contextBridge: call + on)"]
        ElectronMain["main.ts (IPC API, SafeVault, apex:// & apex-preview:// protocols, Tray, Hotkeys)"]
    end

    subgraph Core["Headless Core Engine (src/core/)"]
        Harness["harness.ts (Session & Turn Coordinator)"]
        Policy["policy.ts (Deterministic Safety Policy)"]
        Custom["custom.ts + themes.ts + flows.ts"]
        Storage["checkpoints.ts / memory.ts / skills.ts / schedule.ts / usage.ts / store.ts"]
        Link["link.ts (Loopback HTTP /v1/* & Turn-Scoped /mcp)"]
        Skydive["skydive.ts (Optional ApexSkydive TCP Client)"]

        subgraph Engines["Engine Adapters (src/core/engines/)"]
            Claude["claude.ts (Claude Code CLI)"]
            Codex["codex.ts (Codex App-Server)"]
            ACP["acp.ts (ACP JSON-RPC Agents)"]
            API["api.ts + wires.ts (Chat / Responses / Anthropic / Ollama)"]
        end

        subgraph Tools["Tool Runtime (src/core/tools/)"]
            ToolBox["toolbox.ts (10 Built-in Tools + Custom Argv + Hooks)"]
            MCP["mcp.ts (Stdio & HTTP MCP Client)"]
            Extra["extra.ts (Skills / Helpers / Web Search / Processes / Desktop)"]
        end
    end

    UI <--> UIStore
    UIStore <-->|window.apex| Preload
    Preload <-->|ipcMain apex| ElectronMain
    ElectronMain <--> Harness
    Link <--> Harness
    Harness --> Policy
    Harness --> Custom
    Harness --> Storage
    Harness --> Skydive
    Harness --> Engines
    API --> ToolBox
    ToolBox --> MCP
    ToolBox --> Extra
    Link -.->|Lends extra tools to Plan/ACP turns| ToolBox
```

---

## Module Breakdown

### 1. Core Orchestration (`src/core/`)

| File | Responsibility |
| --- | --- |
| `harness.ts` | Central `Harness` class: provider catalog + probing, session lifecycle, turn execution, mid-thread transcript handoff, failover, flows, project auto-checks, checkpoints/undo, branching, search, automations, helper subagents, and Local Link route registration. |
| `types.ts` | Shared TypeScript interfaces for `Mode`, `Brain`, `Provider`, `Session`, `Message`, `Part`, `Ask`, `Decision`, `EngineEvent`, `Flow`, `Automation`, `Project`, `Skill`, `Hook`, `Theme`, `Settings`, and `TurnRequest`. |
| `catalog.ts` | Declarative registry of 58 built-in providers (`plan`, `agent`, `api`, `local`) including base URLs, wire types, environment variable lookups, key portal links, and free-tier guards. |
| `policy.ts` | Stateless policy engine (`judge`, `inside`, `isSecretFile`, `privateHost`, `ruleKey`). Enforces untrusted-folder read-only locks, always-blocked destructive patterns, always-ask risky patterns, secret/control-file rules, and session allow-rule scoping. |
| `custom.ts` | Manages `settings.json`, built-in + custom agents, slash commands (Markdown + YAML frontmatter), flows (`cleanFlow`), custom tools, projects, profiles, themes (`cleanTheme`), and sanitized setup export/import. |
| `flows.ts` | Five built-in multi-step flows (`build-and-check`, `deep-research`, `story`, `second-look`, `fix-until-green`), prompt `$INPUT`/`$ARGUMENTS` substitution, and review-gate verdict parsing (`VERDICT: PASS` / `VERDICT: FIX`). |
| `checkpoints.ts` | Content-addressed (SHA-1 blob store) per-session snapshots with mtime/size reuse, secret/heavy-directory exclusion, diffing, and conflict-checked restore (`undo` / redo). |
| `memory.ts` | Local memory store using Unicode accent-normalized tokenization, inverse document frequency (IDF) weighting, exponential recency boost, project scoping, and secret-pattern rejection. |
| `skills.ts` | Progressive-disclosure `SKILL.md` discovery across `~/.apex-harness/skills`, project directories (`.apex/skills`, `.claude/skills`, `.agents/skills`), and optional shared directories. |
| `schedule.ts` | Pure date arithmetic (`nextRun`, `sayWhen`) for `every`, `daily`, and `once` automations in local timezone, enforcing a 5-minute minimum interval. |
| `link.ts` | Loopback HTTP server (`127.0.0.1`, ephemeral port) hosting both `/v1/*` companion routes (per-launch bearer token in `link.json`) and `/mcp` Streamable HTTP tool lending (per-turn ephemeral bearer token). |
| `proc.ts` | Shell-free process utilities: `findProgram` (unwraps Windows npm `.cmd` shims directly to `node <script>` so arguments never pass through `cmd.exe`), `cleanEnv` (strips secret env vars), `killTree`, `LineProc` (NDJSON stdio), `Rpc` (JSON-RPC 2.0 over stdio), and `run` (output-capped subprocess runner). |
| `diff.ts` | LCS-based compact unified diff generator (`makeDiff`) with quadratic fallback for large edits, plus unified diff line counting (`fromUnified`). |
| `export.ts` | Exports threads to Markdown, JSON, or standalone HTML with a strict CSP (`default-src 'none'; style-src 'unsafe-inline'`) and URI-scheme sanitization. |
| `store.ts` | Atomic file writes (`writeText` / `writeJson` with PID temp file, rename retry for Windows file locks, optional POSIX file mode), resilient JSON loading (renames corrupted files with `.damaged-<timestamp>`), and `slug` normalization. |
| `usage.ts` | Daily token, duration, and Auto-Pilot quota-savings ledger (`usage.json`) decoupled from sessions so deleting threads preserves usage history. |
| `arena.ts` | Live Bake-Off Arena sandbox cloning (excluding secrets, symlinks, and heavy folders), diffing, preview entry detection, and safe winner application. |
| `router.ts` | Deterministic Auto-Pilot task classifier (`simple`/`coding`/`complex`/`creative`/`vision`) and quota-aware multi-provider brain router. |
| `verify.ts` | Rival Verification ("Trust, But Verify") read-only audit prompt builder, verdict/issues parser, and fix-prompt generator. |
| `plain.ts` | Pure JS/TS Plain-English Builder View translator for tool parts and checkpoint summaries (safe in both Node and browser renderer). |
| `blueprints.ts` | Six 1-click project scaffolding blueprints (`web-app`, `browser-game`, `landing-page`, `node-cli`, `python-tool`, `research-report`). |
| `packs.ts` | Four 1-click installable local Starter Packs (`web-designer`, `game-maker`, `bug-hunter`, `security-auditor`) bundling skills, flows, and agents. |
| `publish.ts` | Read-only project publish readiness inspector and clean secret-free share-folder exporter. |
| `logger.ts` | Opt-in structured JSONL diagnostic logger with automatic key/token/header redaction and file rotation. |
| `themes.ts` | 13 built-in CSS variable themes and strict variable allowlist (`THEME_VARS`). |
| `skydive.ts` | Optional local TCP NDJSON client for ApexSkydive 1.5 (`control-*.json` discovery under `FREEFALL_HOME` or `~/.freefall`). |

### 2. Engine Adapters (`src/core/engines/`)

| File | Protocol & Behavior |
| --- | --- |
| `claude.ts` | Runs `claude -p --input-format stream-json --output-format stream-json --permission-prompt-tool stdio`. Intercepts `can_use_tool` control requests, maps `AskUserQuestion` and `ExitPlanMode`, disables background tools Apex cannot supervise, isolates user settings unless opted in, and parses rate-limit reset timestamps. |
| `codex.ts` | Maintains a persistent `codex app-server` JSON-RPC process. Maps modes to Codex `approvalPolicy` and `sandboxPolicy` (`readOnly` vs `workspaceWrite`), handles `item/commandExecution/requestApproval`, `item/fileChange/requestApproval`, and `item/tool/requestUserInput`, and reads account/rate-limit windows. |
| `acp.ts` | Generic Agent Client Protocol client (`initialize`, `session/new`, `session/resume`, `session/set_mode`, `session/set_model`, `session/prompt`, `session/request_permission`). Explicitly avoids selecting any agent's self-auto-approve ("yolo") mode so approvals remain under Apex policy. |
| `api.ts` | Multi-step agentic loop for direct HTTP API and local models. Converts thread history to wire-neutral `Msg[]`, fits messages to context budget without orphaning tool call/result pairs, detects repetitive generation loops (`loopWatch`), executes parallel `ask_helper` calls, detects repeated identical tool calls (>3), and enforces `maxSteps` and `freeOnly` guards. |
| `wires.ts` | Streaming HTTP adapters for four wire formats: OpenAI `chat` (`/chat/completions`), OpenAI `responses` (`/responses`), Anthropic `anthropic` (`/messages`), and Ollama `ollama` (`/api/chat`). Includes `<think>` tag stream splitting, model discovery (`listModels`), automatic rejection-field stripping on 400/422, and backoff retries on transient 429/5xx errors. |
| `shared.ts` | Base64 image reader and cross-provider quota/rate-limit message + reset-time parser (`limitFrom`, `resetFrom`). |

### 3. Tool Runtime (`src/core/tools/`)

| File | Responsibility |
| --- | --- |
| `toolbox.ts` | Implements the 10 built-in tools (`read_file`, `list_files`, `search`, `write_file`, `edit_file`, `move_file`, `delete_file`, `run_command`, `read_web_page`, `ask_user`), memory tools (`recall`, `remember`), custom argv-only tools (`fillArgs`), and MCP proxy tools. Enforces `before-tool` / `after-tool` hooks, symlink resolution (`realPath`), DNS-checked SSRF blocking, and cross-host redirect approvals. |
| `mcp.ts` | `McpHub` managing lazy persistent connections to stdio (`Rpc`) and Streamable HTTP (`HttpMcp`) MCP servers, tool discovery, status tracking, and tool invocation. |
| `extra.ts` | Progressive skill tools (`use_skill`, `read_skill_file`), parallel helper subagent tool (`ask_helper`), web search tool + 5 provider clients (`brave`, `tavily`, `exa`, `serper`, `searxng`), managed long-running background `Processes`, and optional ApexSkydive tools (`control_computer`, `computer_status`). |

### 4. Electron Shell (`src/main/`) & Desktop UI (`src/ui/`)

- **`src/main/main.ts`**: Registers privileged `apex://` (app UI + local wallpapers) and `apex-preview://` (isolated per-session project preview) schemes, enforces single-instance lock, initializes `SafeVault` (`safeStorage`), wires the typed `ipcMain.handle('apex', ...)` dispatcher with sender-frame verification (`apex://app/`), manages window bounds, tray, notifications, and global hotkeys.
- **`src/main/preload.ts`**: Exposes only `{ call(method, params), on(listener) }` via `contextBridge.exposeInMainWorld('apex', ...)`.
- **`src/ui/`**: Single-page React 19 application bundled with Vite (`scripts/build.mjs`), using a lightweight `useSyncExternalStore` state store (`src/ui/store.ts`), sanitized Markdown rendering (`marked` + `DOMPurify` + `highlight.js`), and constructed stylesheets (`CSSStyleSheet`) for instant theme and layout updates.

---

## Turn Execution Lifecycle

1. **Input Preparation**: `Harness.send()` validates attachments (rejecting secret filenames and oversized payloads), checks for `/<flow>` or `/<command>` invocation, appends the user message, and acquires the session run lock (`work()`).
2. **Pre-Turn Snapshot & Hooks**: If checkpoints are enabled and the folder is trusted (non-`plan` mode), `Checkpoints.take()` records a pre-turn snapshot. Enabled `turn-start` hooks run (trusted folders only).
3. **Context Assembly**: `Harness.turn()` gathers agent instructions, project instructions and always-included files, `aboutMe`/`replyLanguage`, recalled memories (top 6), active skills, and engine-specific handoff transcripts (`handoff` since the engine's last `seen` index, or `fullHandoff` on a fresh engine session).
4. **Optional Tool Lending**: For subscription/ACP engines (when `apexTools` is enabled), `Link.lend()` creates a turn-scoped `/mcp` bearer token exposing Apex's extra tools (skills, helpers, memory, custom tools, optional desktop control) for the duration of the single turn.
5. **Streaming & Approval Loop**: The selected engine streams text, thinking deltas, tool status updates, and usage stats. Every tool request calls `Harness.approve()` → `policy.judge()`. `allow` executes immediately; `block` denies immediately; `ask` emits a `PendingAsk` card and awaits the user's `Decision`.
6. **Failover, Post-Turn Checkpoint & Auto-Check**:
   - On `limit` errors with `failover === 'auto'`, `exchange()` moves to the next non-limited brain in `failoverOrder`.
   - After completion, `Checkpoints.take()` computes changed files and attaches `m.snap` if files changed.
   - If the project defines a `check` command, `prove()` runs it and optionally feeds failing output back for repair rounds.
   - `turn-end` hooks run, token usage is recorded in `usage.json`, queued messages drain sequentially, and a `done` event fires.

---

## Build Pipeline

`scripts/build.mjs` runs three concurrent bundles:
1. `esbuild` bundles `src/main/main.ts` → `dist/main/main.mjs` (ESM, `node24`, `electron` external).
2. `esbuild` bundles `src/main/preload.ts` → `dist/main/preload.cjs` (CJS, `node24`, `electron` external).
3. `vite` builds `src/ui/` → `dist/ui/` (React 19, `chrome140` target).

Packaging (`npm run package`) wraps `dist/**` and `package.json` inside an integrity-validated ASAR archive with Electron Fuses hardened.
