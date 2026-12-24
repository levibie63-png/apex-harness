# Local Link API & Ephemeral MCP Bridge

`src/core/link.ts` exposes a loopback-only HTTP server on `127.0.0.1` (ephemeral OS-assigned port) serving two distinct interfaces:

1. **`/v1/*`** — Local companion API for scripts or desktop companion apps on the same computer.
2. **`/mcp`** — Ephemeral, turn-scoped Streamable HTTP MCP endpoint used internally to lend Apex Harness's extra tools (skills, memory, helpers, custom tools, optional desktop control) to subscription CLI and ACP turns.

---

## Discovery & Authentication

When the Local Link is enabled (**Settings → Connections → Open the local link**, on by default), Apex Harness writes `~/.apex-harness/link.json` (or `$APEX_HOME/link.json`) with POSIX mode `0600`:

```json
{
  "url": "http://127.0.0.1:54321",
  "token": "<48-hex-character-per-launch-token>",
  "version": "1.1.0",
  "pid": 12345
}
```

`link.json` is automatically removed when the link is turned off or when Apex Harness exits.

### Security Requirements on Every Request
- **Authorization Header**: `Authorization: Bearer <token>` (compared using constant-time `timingSafeEqual`).
- **No Browser `Origin` Header**: Requests containing an `Origin` header receive `403 Forbidden` (prevents cross-origin browser requests).
- **Loopback `Host` Header**: `Host` must match `^(127\.0\.0\.1|localhost)(:\d+)?$` (prevents DNS rebinding attacks).
- **Separate Tokens**: The `/v1/*` companion token is rejected by `/mcp` (`401 Unauthorized`). Each lent turn receives an independent 36-hex-char bearer token that is revoked in `finally` as soon as the turn finishes.
- **Mode Cap**: Sessions started via `/v1/run` cannot exceed `settings.linkMode` (default: `ask`).
- **Approval Gate**: `POST /v1/answer` returns `403 Forbidden` unless the user explicitly enables **Settings → Connections → Let other apps answer questions** (`settings.linkAnswer`).

---

## Companion Endpoints (`/v1/*`)

### `GET /v1/health`
Returns service health and live counters.

```json
{
  "app": "apex-harness",
  "version": "1.1.0",
  "running": 0,
  "asks": 0,
  "can_answer": false
}
```

### `GET /v1/state?since=<n>`
Returns current Apex Harness state plus incremental `news` events with sequence number `> since` (`finished`, `failed`, `asks`, `answered`).

Response fields: `version`, `can_answer`, `mode`, `news_n`, `news`, `asks`, `sessions` (up to 25 non-archived), `agents`, `flows`, `projects`, `automations`, and ready `brains`.

### `POST /v1/run`
Starts a new session or sends a message to an existing session (queued if the session is busy).

Request body:
```json
{
  "text": "Review the recent changes in src/core/",
  "session": "optional-existing-session-id",
  "project": "optional-project-name-or-path",
  "agent": "optional-agent-id-or-name",
  "flow": "optional-flow-id-or-name",
  "mode": "plan",
  "origin": "my-companion-script",
  "files": [
    { "name": "notes.txt", "data": "<base64-encoded-bytes>" }
  ]
}
```

Response: `{ "id": "<session-id>" }`

### `GET /v1/sessions/:id?from=<n>`
Returns session metadata and up to 60 messages starting at index `from` (default `0`).

### `POST /v1/sessions/:id/stop`
Aborts a currently running turn in session `:id`.

### `POST /v1/automation`
Runs or toggles a configured automation by `id` or `name`.

```json
{
  "name": "Weekly project check",
  "action": "run",
  "origin": "my-companion-script"
}
```
Supported `action` values: `"run"`, `"on"`, `"off"`.

### `POST /v1/answer`
Submits an allow/deny decision or answer to a pending single-question `Ask` card (only when `settings.linkAnswer === true`).

```json
{
  "id": "<ask-id>",
  "allow": true,
  "answer": "optional-answer-string",
  "reason": "optional-decline-reason"
}
```

---

## Example Client

Run the included Node.js client while Apex Harness is open:

```bash
node examples/link-client.mjs
```
