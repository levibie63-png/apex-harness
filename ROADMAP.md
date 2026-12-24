# Roadmap

This roadmap reflects the actual current state of **Apex Harness** and planned areas of investment. Timelines are intentionally not promised; priorities adjust based on engineering reliability and community feedback.

## Current Baseline (`v1.1.0`)

- Headless TypeScript orchestration core (`src/core/`) with full automated unit/integration test suite.
- Desktop Electron + React 19 workspace with Windows x64 NSIS packaging.
- 58 built-in provider entries across subscription CLIs, ACP agents, API services, and local servers.
- Deterministic policy engine, per-folder trust, encrypted key vault, per-reply file checkpoints, Flows, Automations, MCP client, progressive `SKILL.md` skills, local memory, and Local Link HTTP/MCP bridge.

## Near-Term Priorities

### 1. Cross-Platform Desktop Support
- Add native macOS (`dmg`/`zip`) and Linux (`AppImage`/`deb`) packaging configurations in `electron-builder`.
- Implement cross-platform "Open terminal here" support for macOS Terminal/iTerm and common Linux terminal emulators.
- Verify Electron `safeStorage` behavior and tray/window polish on macOS and Linux desktops.

### 2. Engineering Quality & Observability
- Add optional structured diagnostic logging (with automatic secret redaction) to help debug provider streams, ACP handshakes, and MCP server errors.
- Add code formatting and linting checks (`eslint` / `prettier` or Biome) once community style conventions stabilize.
- Expand automated tests for `claude.ts` stream-json edge cases, `mcp.ts` Streamable HTTP reconnects, and UI store event reducers.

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
