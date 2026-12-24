# Contributing to Apex Harness

Thank you for your interest in contributing to **Apex Harness**! This guide covers local development setup, coding standards, testing, and how to submit high-quality pull requests.

Please review our [Code of Conduct](CODE_OF_CONDUCT.md) before participating.

---

## Prerequisites

- **Node.js `>= 22.18.0`** (Node.js **24 LTS** recommended)
- **npm** (bundled with Node.js)
- **Git**

---

## Local Development Setup

```bash
git clone https://github.com/levibie63-png/apex-harness.git
cd apex-harness
npm install
```

Run verification checks before making changes:

```bash
npm run typecheck   # Strict TypeScript checking (tsc --noEmit)
npm test            # Node.js built-in test runner (tests/*.test.ts)
npm run build       # Bundles main, preload, and React UI into dist/
npm run smoke       # Verifies build artifacts and headless Harness startup
npm run lint:secrets # Checks tracked source files for accidental secrets
```

To launch the Electron desktop app locally:

```bash
npm start
```

> If Electron was not downloaded during `npm install`, run `npx install-electron` once.

---

## Repository Layout

- `src/core/` — Headless orchestration engine (must remain **free of Electron and DOM imports**)
- `src/core/engines/` — Model & CLI protocol adapters (`claude.ts`, `codex.ts`, `acp.ts`, `api.ts`, `wires.ts`)
- `src/core/tools/` — Built-in tools, MCP client, web search, helpers, background processes
- `src/main/` — Electron main process, preload bridge, and OS key vault
- `src/ui/` — React 19 renderer interface and CSS
- `tests/` — Automated unit and integration tests using `node:test` and local mock servers (`fakes.mjs`, `helpers.ts`)
- `scripts/` — Build, smoke check, secret scan, and manual live-provider check scripts
- `docs/` — Extended technical documentation
- `examples/` — Example skills, flows, agents, and Local Link client script

See [ARCHITECTURE.md](ARCHITECTURE.md) for a detailed module map.

---

## Coding Conventions

1. **Strict TypeScript (`erasableSyntaxOnly`)**:
   - Keep `tsconfig.json` strictness intact (`strict: true`, `verbatimModuleSyntax: true`, `erasableSyntaxOnly: true`).
   - Use explicit `.ts` / `.tsx` extensions on relative imports (required for native Node.js TypeScript test execution).
   - Avoid TypeScript features that require runtime emit (such as `enum`, `namespace`, or parameter properties).
2. **Keep Core Engine Headless & Dependency-Light**:
   - Do not import `electron` or browser APIs inside `src/core/`.
   - Prefer Node.js built-in modules over adding new npm packages unless strictly justified.
3. **Preserve Security Boundaries**:
   - Never invoke external CLIs or custom tools through a shell string when an `argv` array works (`src/core/proc.ts`).
   - Always resolve paths through `realPath()` before boundary checks (`inside()`), and preserve `isSecretFile()` / `privateHost()` checks.
   - Never log, return to the UI, export, or write plaintext API keys to `settings.json` or test snapshots.
4. **Cross-Platform Tests**:
   - Tests in `tests/*.test.ts` must pass on both Windows and POSIX (Linux/macOS) without needing real API keys or internet access. Use `helpers.ts` (`serve`, `sse`, `tmp`, `makeHarness`) and `fakes.mjs`.

---

## Common Contribution Tasks

### Adding an API, Local, or ACP Provider
1. Add an entry to `CATALOG` in [`src/core/catalog.ts`](src/core/catalog.ts) using `api(...)`, `local(...)`, or `agent(...)`.
2. Ensure API providers use `https://` and local providers bind to loopback (`127.0.0.1` / `localhost`).
3. Verify the endpoint responds using `node scripts/check-providers.ts` (for API services).
4. Update [docs/providers.md](docs/providers.md) and `.env.example` if a new environment variable is added.

### Adding a Built-In Theme or Flow
- Themes live in `src/core/themes.ts` and must only set variables listed in `THEME_VARS`.
- Built-in flows live in `src/core/flows.ts` and must pass `cleanFlow()` validation (verified automatically by `tests/flows.test.ts`).

### Adding or Updating Policy Rules
- Modify `src/core/policy.ts` and add regression cases in `tests/policy.test.ts` covering both true positives (blocked/asked) and false-positive edge cases.

---

## Pull Request Process

1. Fork the repository and create a descriptive branch from `main` (for example `feat/add-provider-foo` or `fix/policy-symlink-edge`).
2. Keep pull requests focused on a single logical change.
3. Add or update unit/integration tests for every behavioral change or bug fix.
4. Update relevant documentation (`README.md`, `docs/`, `ARCHITECTURE.md`, `CHANGELOG.md`) when adding or modifying user-facing behavior.
5. Verify locally:
   ```bash
   npm run check
   ```
6. Open a pull request using the PR template and describe how you tested your changes.

## Security Disclosures

Do **not** open a public issue or PR for security vulnerabilities. Follow [SECURITY.md](SECURITY.md).
