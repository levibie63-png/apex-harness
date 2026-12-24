# Changelog

All notable changes to **Apex Harness** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.2.1] — 2026-12-24

Pre-launch QA stabilization, fail-safe verification parsing, Live Bake-Off safety protections, and Electron security hardening.

### Fixed
- **Rival Verification fail-safe parsing & pipeline** (`src/core/verify.ts`, `src/core/harness.ts`, `src/ui/Thread.tsx`, `src/ui/Timeline.tsx`): Empty, malformed, template-echoed, unrecognized, errored, or aborted verification checks now produce `inconclusive` instead of falsely passing; conflicting statuses apply conservative severity precedence (`fail > warn > inconclusive > pass`); explicit `PASS` responses containing contradictory concrete issues downgrade to `warn`; single-provider fallbacks clearly label themselves as self-checks; and the UI distinguishes `pass`, `warn`, `fail`, and `inconclusive` states cleanly.
- **Live Bake-Off Arena concurrent-edit & deletion safety** (`src/core/arena.ts`, `src/core/harness.ts`, `src/ui/Arena.tsx`): `adoptArena` now hashes live files before writing so concurrent user edits are never silently overwritten, requires explicit user confirmation before deleting project files (while preserving an Undo backup), cleans up temp folders and sessions if Arena setup fails, validates check commands against `policy.ts`, surfaces excluded secrets/symlinks/large files (`> 8 MB`), and clarifies file separation vs. OS/container process sandboxing.
- **Electron & runtime security hardening** (`src/main/main.ts`, `src/core/tools/mcp.ts`, `src/core/tools/toolbox.ts`, `src/core/publish.ts`, `src/core/policy.ts`, `src/core/tools/extra.ts`): Enforced fail-closed IPC `senderFrame.url` origin checks, stopped preview iframes from auto-launching external browsers on redirect, removed `cmd.exe` path interpolation in Windows `terminal()`, enforced `http(s)` on MCP HTTP URLs and web redirects, added inline hardcoded-API-key scanning to the Guided Publish Helper, and fixed CodeQL ReDoS / HTML-stripping warnings.
- **UI & Packaging Polish**: Filtered internal Arena slot sessions out of Home's recent list and `Ctrl+Tab`, added Linux `.deb` `maintainer` metadata in `package.json`, and aligned `README.md`, `ROADMAP.md`, and `SECURITY.md` with verified platform support (Windows x64 verified; macOS/Linux experimental/unverified on native hardware).

### Added
- **QA Regression Suite (`tests/qa-regressions.test.ts`)**: Added 4 comprehensive test suites covering fail-safe Rival Verification edge cases, full error/abort verification pipelines, Arena concurrent-edit/deletion/symlink/cleanup safety, and inline secret detection (85 total automated tests passing).

## [1.2.0] — 2026-12-24

Major cross-model platform update introducing five signature capabilities, cross-platform desktop packaging, diagnostic logging, and expanded protocol tests.

### Added
- **Live Bake-Off ("Arena")** (`src/core/arena.ts`, `src/ui/Arena.tsx`): Run 2 to 4 competing AIs in parallel inside isolated workspace sandboxes (excluding secrets and `node_modules`), auto-score builds with project check commands, inspect side-by-side live interactive previews, adopt the winner in 1 click (with an automatic Undo safety backup), or synthesize the best parts of all competitors.
- **Rival Verification ("Trust, But Verify")** (`src/core/verify.ts`, `src/ui/Thread.tsx`): Automatic or on-demand independent auditing by a second AI provider in read-only `plan` mode, displaying Verified/Flagged badges with plain-English findings and a 1-click **Send back to fix** button.
- **Auto-Pilot Brain & Savings Dashboard** (`src/core/router.ts`, `src/core/usage.ts`, `src/ui/bits.tsx`, `src/ui/Pages.tsx`): Deterministic task-tier classification, `Quality` / `Balanced` / `Save Limits` routing policies, automatic quota-guard shifting when plans exceed a configurable threshold, transparent routing explanations, and local quota-savings tracking.
- **Visual Time Machine with Live Snapshot Previews** (`src/core/checkpoints.ts`, `src/main/main.ts`, `src/ui/Timeline.tsx`): Interactive milestone strip per thread with plain-English summaries and isolated `apex-preview://snap.<session>.<snap>/` rendering directly from checkpoint blobs without modifying live disk files.
- **Plain-English Builder View** (`src/core/plain.ts`, `src/ui/Thread.tsx`): One-click switch between plain-English activity summaries and full Developer View diffs/commands.
- **1-Click Project Blueprints & Starter Packs** (`src/core/blueprints.ts`, `src/core/packs.ts`, `src/ui/Blueprints.tsx`): 6 starter project blueprints and 4 installable local skill/flow/agent packs.
- **Voice Conversation Mode & Guided Publish Helper** (`src/ui/Composer.tsx`, `src/core/publish.ts`, `src/ui/PublishModal.tsx`): Integrated speech dictation + auto read-aloud toggle, plus pre-flight secret inspection, deployment guides, and secret-free clean copy export.
- **Cross-Platform Desktop Packaging & Terminal Support**: Added macOS (`dmg`/`zip`) and Linux (`AppImage`/`deb`) `electron-builder` targets, multi-OS release workflow jobs, and macOS/Linux terminal launching in `src/main/main.ts`.
- **Opt-In Redacted Structured Logging** (`src/core/logger.ts`): JSONL diagnostic logs enabled via `APEX_DEBUG=1` or Settings → Safety with automatic key/token/authorization redaction.
- **Expanded Test Suite**: Added `tests/v12.test.ts` and `tests/protocols.test.ts` (Streamable HTTP MCP SSE/session tests and Claude tool mapping tests), bringing total verified tests from 72 to 80.

### Fixed
- Fixed POSIX backslash path normalization in `Harness.attach()`.
- Fixed a race condition in `Harness.startArena()` where competitor status could transition to `done` before the post-build verification check completed.

## [1.1.0] — 2026-12-24

Initial public open-source release under the Apache License 2.0.

### Added
- Open-source repository foundation: `LICENSE` (Apache-2.0), `NOTICE`, `ARCHITECTURE.md`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `SUPPORT.md`, `ROADMAP.md`, `THIRD_PARTY_NOTICES.md`, `.env.example`, `.editorconfig`, and `.gitattributes`.
- Detailed technical documentation under `docs/` covering providers, configuration, the Local Link API, and the security model.
- Working examples under `examples/` (custom skill, custom flow, custom agent, and Local Link client script).
- GitHub Actions workflows for cross-platform CI (Windows + Ubuntu), CodeQL and dependency security scanning, draft release packaging, and Dependabot configuration.
- Issue templates (bug report, feature request, provider request) and pull request template under `.github/`.
- Security and smoke tests (`tests/security-smoke.test.ts`), build/startup smoke script (`scripts/smoke.ts`), and local secret-scanning script (`scripts/check-secrets.mjs`).

### Hardening & Portability
- Enforced POSIX file permissions (`0o600`) when writing `link.json` and `vault.json`.
- Hardened `Harness.image()` to resolve symlinks via `realPath()` and validate allowed image extensions.
- Validated SearXNG base URLs in `searchWeb()` to allow only `http:` / `https:` without embedded credentials.
- Guarded Windows-only desktop helpers (`dictate`, `terminal`) cleanly on non-Windows platforms.
- Made shell-based tests in `tests/flows.test.ts` cross-platform so the full test suite passes on Windows, Linux, and macOS.

### Core Capabilities Included in 1.1.0
- **Multi-Engine Orchestration**: Unified session coordinator supporting Claude Code (`stream-json`), Codex (`app-server` JSON-RPC), Agent Client Protocol (ACP) agents, and a 4-wire streaming HTTP loop (`chat`, `responses`, `anthropic`, `ollama`) across 58 built-in providers plus custom endpoints.
- **Safety & Approvals**: Four modes (`plan`, `ask`, `edits`, `auto`), per-folder trust enforcement, deterministic command/path/secret/control-file policy engine, DNS-checked SSRF protection, and OS-encrypted API key vault (`safeStorage`).
- **Workflows & Automation**: Multi-step Flows with review gates and pauses, scheduled Automations with optional catch-up, per-project auto-check and repair loops, parallel read-only helper subagents, and message queuing.
- **Workspace & Extensibility**: Per-reply file checkpoints and conflict-checked undo/redo, thread branching, side-by-side brain comparison and answer synthesis, progressive `SKILL.md` skills, local TF-IDF memory, MCP client (stdio + Streamable HTTP), custom argv tools, lifecycle hooks, Local Link HTTP API (`/v1/*`) + turn-scoped `/mcp` tool lending, 13 built-in themes + theme editor, profiles, usage tracking, and thread/setup export.
