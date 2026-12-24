# Examples

Ready-to-use templates and scripts demonstrating how to customize and integrate with **Apex Harness**.

| File | Description | How to Use |
| --- | --- | --- |
| [`custom-skill/SKILL.md`](custom-skill/SKILL.md) | Example progressive-disclosure skill for writing concise changelogs | Copy the `custom-skill/` folder into `~/.apex-harness/skills/changelog-writer/` or `<project>/.apex/skills/changelog-writer/` |
| [`custom-flow.json`](custom-flow.json) | Example 3-step security & test audit flow with a review gate and human pause | Copy into `~/.apex-harness/flows/security-audit.json` (or create via the **Flows** UI), then run `/security-audit <target>` |
| [`custom-agent.json`](custom-agent.json) | Example read-only Architecture Analyst agent | Copy into `~/.apex-harness/agents/architect.json` (or create via **Settings → Agents**) |
| [`link-client.mjs`](link-client.mjs) | Minimal Node.js script that connects to the Local Link HTTP API | Start Apex Harness with Local Link enabled, then run `node examples/link-client.mjs` |

All example files are automatically validated by `tests/security-smoke.test.ts` during `npm test`.
