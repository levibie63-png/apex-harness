# Changelog

All notable changes to **Apex Harness** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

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
