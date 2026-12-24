# Configuration & Extensibility Guide

All Apex Harness state and customization lives in plain files inside **`~/.apex-harness`** (or the custom path set in the `APEX_HOME` environment variable).

## Directory Layout

```text
~/.apex-harness/
├── settings.json         # App preferences, defaults, trusted folders, MCP, hooks, custom providers
├── vault.json            # Encrypted API/search keys (OS safeStorage; mode 0600 on POSIX)
├── link.json             # Active Local Link URL & per-launch bearer token (deleted on exit)
├── memory.json           # Long-term local memory entries
├── projects.json         # Per-project instructions, always-included files, check commands
├── automations.json      # Scheduled tasks
├── usage.json            # Daily token & duration usage ledger
├── window.json           # Saved Electron window bounds
├── sessions/             # One JSON file per conversation thread
├── checkpoints/          # Content-addressed file snapshots per session for undo/redo
├── images/               # Attached images and binary files per session
├── wallpapers/           # User-chosen background images
├── scratch/              # Default trusted scratch workspace
├── agents/               # Custom agent definitions (*.json)
├── commands/             # Custom slash commands (*.md with YAML frontmatter)
├── flows/                # Custom multi-step flows (*.json)
├── tools/                # Custom argv tools (*.json)
├── themes/               # Custom color/font themes (*.json)
└── skills/               # User skills (<skill-name>/SKILL.md)
```

---

## Environment Variables

See [`.env.example`](../.env.example) for a complete template. Key variables:

- `APEX_HOME`: Override the default `~/.apex-harness` storage directory (useful for isolated workspaces or testing).
- `FREEFALL_HOME`: Optional override for discovering a local ApexSkydive control directory (defaults to `~/.freefall`).
- Provider API key variables (for example `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `GEMINI_API_KEY`) — used as a fallback when no encrypted key is saved in `vault.json` for a built-in provider.

---

## Project-Level Context Files

Inside any trusted project folder, Apex Harness automatically detects:
- **Project Notes**: `APEX.md`, `AGENTS.md`, or `CLAUDE.md` (up to the first two found, capped at 12,000 characters each) for API and local engines.
- **Project Skills**: `<project>/.apex/skills/<name>/SKILL.md`, `<project>/.claude/skills/<name>/SKILL.md`, and `<project>/.agents/skills/<name>/SKILL.md`.
- **Per-Project Settings (`projects.json` / UI Project Page)**: Custom project name, instructions, `always`-included relative files, default brain/agent/mode, and an optional post-edit `check` command with `fixRounds` (0–6).

---

## Writing a Skill (`SKILL.md`)

Skills use progressive disclosure: only the `name` and one-line `description` from YAML frontmatter are advertised to the model until it invokes `use_skill`.

```markdown
---
name: my-skill
description: Short one-line description of when a brain should open this skill
---
Detailed step-by-step instructions go here.
```

Additional helper text files inside the same skill folder can be read by the model via `read_skill_file` (path traversal outside the skill directory is blocked). See [`examples/custom-skill/SKILL.md`](../examples/custom-skill/SKILL.md).

---

## Writing a Custom Slash Command

Place a `.md` file in `~/.apex-harness/commands/<name>.md` (or use **Settings → Commands**):

```markdown
---
description: Summarize git diff into release bullet points
agent: reviewer
mode: plan
---
Inspect the uncommitted changes and summarize them as concise release notes. $ARGUMENTS
```

A slash command's `mode` can only **tighten** the current session mode, never escalate it.

---

## Writing a Custom Flow

Place a `.json` file in `~/.apex-harness/flows/<id>.json` (or use the **Flows** page). See [`examples/custom-flow.json`](../examples/custom-flow.json).

Each step supports:
- `name` & `prompt` (`$INPUT` / `$ARGUMENTS` replaced with text typed after `/<flow-id>`)
- `agent`: optional agent ID override
- `brain`: optional fixed `{ provider, model, effort? }`
- `other`: `true` to route the step (for example a review step) to a different ready brain than the session's main brain
- `mode`: optional strictest mode cap (`plan`, `ask`, `edits`, `auto`)
- `gate`: `true` to append the `VERDICT: PASS` / `VERDICT: FIX` rule and loop up to `rounds` (1–6) using `fix`
- `pause`: `true` to prompt the user (`Go on` / `Stop here`) before executing the step

---

## Custom Argv Tools & Lifecycle Hooks

### Custom Tools (`~/.apex-harness/tools/<name>.json`)
Custom tools execute a direct `argv` array without a shell (`src/core/tools/toolbox.ts`):

```json
{
  "name": "repo_stats",
  "description": "Count files in a subdirectory",
  "enabled": true,
  "kind": "other",
  "command": ["node", "-e", "console.log(process.argv[1])", "{subdir}"],
  "parameters": {
    "type": "object",
    "properties": { "subdir": { "type": "string" } },
    "required": ["subdir"]
  }
}
```

- `{param}` placeholders are substituted **inside a single argument** (`fillArgs`), preventing argument splitting or shell injection.
- Arguments are also passed on `stdin` as JSON.
- Secret environment variables are stripped before execution.

### Lifecycle Hooks (`settings.json` → `hooks`)
Hooks run only in **trusted folders** for events: `turn-start`, `before-tool`, `after-tool`, `turn-end`. Each hook receives JSON event data on `stdin` and runs with a 30-second timeout. If a `before-tool` hook exits with a non-zero status code, the tool call is **denied** and the hook's output is returned as the reason.

---

## Sharing & Importing Setups

**Settings → Share** exports a portable `.apex.json` file containing custom agents, commands, flows, tools, themes, look settings, MCP descriptors (without `env` or `headers`), and hooks.

- **Never exported**: API keys (`vault.json`), sessions, memories, trusted folders, or MCP secrets.
- **On import**: Imported agents, commands, and flows have `auto` mode downgraded to `ask`; imported custom tools have `read` kind downgraded to `other`; all imported custom tools, MCP servers, and hooks arrive **disabled** (`enabled: false`) so you can inspect them before enabling.
