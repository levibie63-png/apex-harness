# Roadmap

This roadmap reflects the actual current state of **Apex Harness** and planned areas of investment. Timelines are intentionally not promised; priorities adjust based on engineering reliability and community feedback.

## Current Baseline (`v1.2.1`)

- Headless TypeScript orchestration core (`src/core/`) with **85 automated tests** passing on Windows and Linux.
- Desktop Electron + React 19 workspace verified on **Windows x64** (`nsis`), with experimental macOS (`dmg`/`zip`) and Linux (`AppImage`/`deb`) packaging targets configured pending native hardware verification.
- 58 built-in provider entries across subscription CLIs, ACP agents, API services, and local servers.
- Signature cross-model features: Live Bake-Off Arena, Rival Verification ("Trust, But Verify"), Auto-Pilot Smart Router & Savings Dashboard, Visual Time Machine with Live Historical Snapshot Previews, Plain-English Builder View, 1-Click Project Blueprints, Curated Starter Packs, Voice Conversation Mode, and Guided Publish Helper.
- Deterministic policy engine, per-folder trust, encrypted key vault, opt-in redacted structured logging, per-reply file checkpoints, Flows, Automations, MCP client, progressive `SKILL.md` skills, local memory, and Local Link HTTP/MCP bridge.

## Near-Term Priorities

### 1. Live Desktop Verification & Code Signing
- Verify packaged macOS and Linux installers manually on native hardware and add code-signing / notarization certificates.
- Add live visual UI screenshot capture tests and visual demo media in `README.md`.

### 2. Engineering Quality & Dependency Hygiene
- Upgrade `electron-builder` once upstream resolves transitive build-time `tar` / `minimatch` / `semver` advisories ([#5](https://github.com/levibie63-png/apex-harness/issues/5)).
- Expand mock-process protocol tests for `src/core/engines/claude.ts` end-to-end `stream-json` turns.
- Evaluate automated formatting/linting checks in CI.

### 3. Provider & Protocol Ecosystem
- Keep wire adapters current as OpenAI Responses, Anthropic Messages, ACP, and MCP specifications evolve.
- Add richer model capability metadata (context windows, vision support, reasoning/effort controls, tool-calling compatibility) per provider.
- Improve onboarding diagnostics for local servers (Ollama, LM Studio, llama.cpp, vLLM) and ACP agent installations.

## Medium-Term Priorities

### 4. Stronger Execution Isolation
- Evaluate optional OS-native or container-backed command sandboxing profiles (e.g., Docker / bubblewrap / Job Objects) as an opt-in layer beneath `src/core/policy.ts`.
- Add fine-grained per-project allowlists for commands, network hosts, and MCP tools.

### 5. Developer & Community Workflow
- Code-signed release binaries for Windows (and notarized macOS builds when macOS packaging lands).
- Optional headless CLI entrypoint wrapping `src/core/harness.ts` for terminal-only or CI scripting workflows.
- Curated documentation and examples for community-contributed skills, flows, and custom agents.

## Out of Scope / Non-Goals

- Hosting a multi-tenant cloud proxy or reselling third-party AI subscriptions.
- Storing unencrypted credentials in plain configuration files or syncing private sessions to third-party servers by default.
- Claiming OS-container security guarantees from regex-based command inspection alone.
