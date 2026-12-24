# Security Policy

## Supported Versions

Security fixes are applied to the latest release on the `main` branch.

| Version | Supported |
| --- | --- |
| `1.2.x` | Yes |
| `< 1.2.0` | No |

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues.**

Instead, report vulnerabilities privately through **GitHub Security Advisories** ("Report a vulnerability" under the repository's **Security** tab).

Please include as much of the following as possible:

- A description of the vulnerability and affected component (for example, `src/core/policy.ts`, `src/core/link.ts`, `src/core/tools/toolbox.ts`, or `src/main/main.ts`).
- Reproduction steps or a minimal proof of concept.
- The potential impact (for example, policy bypass, SSRF, secret leakage, path traversal, or renderer privilege escalation).
- Any suggested mitigation or patch.

### Response Expectations

Because Apex Harness is maintained as an independent open-source project, response timelines are best-effort:

- Initial acknowledgment target: within 5 business days.
- Triage and remediation plan: communicated through the private advisory thread once reproduced.
- Coordinated disclosure: we aim to release a fix and credit reporters (if desired) before public disclosure.

## Security Model Summary

Apex Harness executes AI-driven file operations, shell commands, web requests, and local MCP/tool integrations. Its security boundaries are designed around explicit user control rather than an OS-level container sandbox:

1. **Folder Trust Boundary**: Untrusted folders are enforced as read-only (`plan` mode) regardless of the session mode setting. Root drives and the user's home directory cannot be added as trusted folders.
2. **Unified Policy Engine (`src/core/policy.ts`)**: Every engine (subscription CLIs, ACP agents, API/local tool loops, and lent MCP tools) passes approvals through the same deterministic policy engine.
   - Always-blocked commands (disk wiping, drive/home recursive deletion, shadow-copy/boot destruction, Defender/firewall disabling, HKLM registry deletion, credential dumping) are refused in all modes.
   - High-risk commands (file deletion, `git push`/`reset`/`clean`, package publishing, arbitrary inline interpreters, network exfiltration utilities, secret-file access) always prompt and cannot be "always allowed."
   - Secret files (`.env`, private keys, `vault.json`, `auth.json`, SSH/AWS/GnuPG folders) and control files (`.git/`, `.github/`, `.claude/`, `.codex/`, shell profiles) require explicit confirmation.
3. **Credential Protection**:
   - API keys saved in the desktop app are encrypted via Electron `safeStorage` (OS-backed encryption, such as DPAPI on Windows) and never sent back to the renderer UI or exported in setup files.
   - Secret environment variables matching `/(api_?key|token|secret|password|credential)/i` are stripped from child processes (commands, MCP servers, hooks, custom tools).
   - Memory storage (`src/core/memory.ts`) rejects text matching common API key or password patterns.
   - Custom API endpoints require `https://` for non-local hosts, reject embedded URL credentials, and clear saved keys if the base URL changes.
4. **Local Link (`src/core/link.ts`)**:
   - Binds exclusively to `127.0.0.1` on an ephemeral port.
   - Requires a per-launch random bearer token stored in `link.json` (created with `0o600` permissions on POSIX) and rejects requests carrying an `Origin` header or non-loopback `Host` header (DNS rebinding / browser CSRF defense).
   - Turn-scoped `/mcp` lending uses separate ephemeral per-turn bearer tokens that expire immediately when the turn finishes.
   - Companion apps are capped by the configured `linkMode` and cannot answer approval prompts unless `linkAnswer` is explicitly enabled.
5. **Electron Hardening (`src/main/main.ts`, `src/ui/index.html`, `package.json`)**:
   - `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, `webviewTag: false`.
   - Strict Content Security Policy and IPC sender-frame origin check (`apex://app/`).
   - Isolated `apex-preview://` origin for project previews (trusted folders only, secret files blocked, symlinks resolved).
   - Electron Fuses enabled in packaged builds (`runAsNode: false`, `enableNodeOptionsEnvironmentVariable: false`, `enableNodeCliInspectArguments: false`, `onlyLoadAppFromAsar: true`, `enableEmbeddedAsarIntegrityValidation: true`).
6. **Import Safety**: Shared setup files strip keys, sessions, and memories, cap imported agent/command/flow modes at `ask`, and arrive with all imported custom tools, MCP servers, and hooks switched off.

### Important Limitations

- **Not a sealed OS sandbox**: Policy checks inspect commands and paths before execution, and Live Bake-Off Arena workspace copies separate files on disk (excluding secrets, symlinks, and large assets) rather than providing OS/container process isolation. Complex shell scripts or already-approved build tools can perform arbitrary actions inside the user account. Use `Auto` mode only in trusted repositories with recoverable work.
- **MCP server credentials**: Unlike provider API and search keys (encrypted in `vault.json`), custom MCP server `env` and `headers` values are currently stored in plain text inside `settings.json` (the UI explicitly warns before saving).
- **Unsigned installer builds**: Self-built or community Windows installers are not code-signed unless signed by the distributor.
- **Local Link token scope**: Any local process running under the same OS user account that can read `~/.apex-harness/link.json` can call Local Link endpoints within the configured `linkMode`. Turn off the Local Link in **Settings → Connections** if you do not use local companion integrations.

See [docs/security-model.md](docs/security-model.md) for full details.
