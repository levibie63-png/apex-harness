// Opt-in structured JSONL diagnostic logger with automatic secret redaction.
// Enabled via APEX_DEBUG=1 or settings.debugLog. Never writes raw API keys or tokens.
import { appendFileSync, mkdirSync, statSync, renameSync } from 'node:fs';
import { join } from 'node:path';

const REDACT_KEYS = /(api_?key|token|secret|password|authorization|cookie|credential|x-api-key|x-subscription-token)/i;
const REDACT_VALS = /\b(sk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}|gh[pousr]_[A-Za-z0-9]{15,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|nvapi-[A-Za-z0-9_-]{15,}|Bearer\s+[A-Za-z0-9._~+/=-]{12,})/gi;
const MAX_BYTES = 5_000_000;

export function redactString(s: string): string {
  return s.replace(REDACT_VALS, '[REDACTED]');
}

export function redact(value: unknown, depth = 0): unknown {
  if (depth > 6) return '[…]';
  if (typeof value === 'string') return redactString(value.slice(0, 4000));
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.slice(0, 50).map(v => redact(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = REDACT_KEYS.test(k) ? '[REDACTED]' : redact(v, depth + 1);
  }
  return out;
}

export class Logger {
  private dir: string;
  enabled: boolean;
  constructor(dir: string, enabled = /^(1|true|yes)$/i.test(process.env.APEX_DEBUG ?? '')) {
    this.dir = dir;
    this.enabled = enabled;
  }
  get file(): string {
    return join(this.dir, 'apex.jsonl');
  }
  log(level: 'info' | 'warn' | 'error', event: string, data?: Record<string, unknown>) {
    if (!this.enabled) return;
    try {
      mkdirSync(this.dir, { recursive: true });
      try {
        if (statSync(this.file).size > MAX_BYTES) renameSync(this.file, join(this.dir, `apex-${Date.now()}.jsonl`));
      } catch { /* file does not exist yet */ }
      const entry = { at: new Date().toISOString(), level, event, ...(data ? { data: redact(data) } : {}) };
      appendFileSync(this.file, JSON.stringify(entry) + '\n', { mode: 0o600 });
    } catch { /* logging must never crash the harness */ }
  }
}
