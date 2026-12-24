// One safety policy for every brain. It never asks a model for an opinion.
// Deterministic risk classification and always-on destructive command blocks.
import { isAbsolute, normalize, relative, resolve } from 'node:path';
import { homedir } from 'node:os';
import type { Ask, Mode } from './types.ts';

export interface Verdict { do: 'allow' | 'ask' | 'block'; reason: string; canAlways: boolean }

/** Never run, in any mode, whoever approves it. */
const BLOCKED: [RegExp, string][] = [
  [/\b(format(\.com)?\s+[a-z]:|diskpart|mkfs(\.\w+)?\b|clear-disk|initialize-disk|format-volume)/i, 'would erase a disk'],
  [/\brm\s+(?:-[a-eg-qs-z0-9_]+\s+)*-[a-eg-qs-z0-9_]*[rf]\w*(?:\s+-\w+)*\s+["']?(\/|~|\/\*|\$HOME|[a-z]:[\\/]?)["']?(\s|$|;|&|\|)/i, 'would delete a whole drive or home folder'],
  [/\b(remove-item|ri|del|erase|rd|rmdir)\b[^;|&]*\s["']?([a-z]:[\\/]?(\*|windows|users|program files)?|~|\$home|\$env:userprofile|%userprofile%)["']?\\?(\s|$|;|&|\|)/i, 'would delete a whole drive or home folder'],
  [/vssadmin\s+delete|wbadmin\s+delete|bcdedit\s|wevtutil\s+cl|cipher\s+\/w/i, 'would destroy backups, boot settings or logs'],
  [/set-mppreference|add-mppreference|disable-windowsoptionalfeature.*defender|netsh\s+advfirewall\s+set.*off/i, 'would weaken Windows security'],
  [/\breg(\.exe)?\s+(delete|save)\s+["']?(hklm|hkey_local_machine)/i, 'would damage or copy the system registry'],
  [/mimikatz|sekurlsa|procdump.*lsass|\/login data\b.*(copy|cp)/i, 'would extract saved passwords'],
];
/** Consequential enough that every mode stops to ask, every time. */
const RISKY = /\b(rm|del|erase|rd|rmdir|remove-item|ri|unlink|shred|truncate|clear-content|sudo|runas|shutdown|restart-computer|stop-computer|taskkill|stop-process|kill|reg|regedit|schtasks|sc|net|setx|icacls|takeown|chmod|chown|attrib|set-executionpolicy|invoke-expression|iex|new-service|register-scheduledtask|curl|wget|invoke-webrequest|iwr|invoke-restmethod|irm|start-bitstransfer|ssh|scp|sftp|ftp|telnet|nc|twine|gh|aws|gcloud|az|kubectl|terraform|docker|vercel|netlify|wrangler|winget|choco|scoop|msiexec|start-process|start)\b|git\b[^;&|\n]*?\s(push|reset|clean|rebase|checkout|restore|filter-branch|gc|remote|config)|\b(npm|pnpm|yarn|bun)\s+(publish|login|token|owner|unpublish)|(powershell|pwsh|cmd|bash|sh|python3?|node|deno|ruby|perl|php)(\.exe)?["']?\s+(\S+\s+)*?(-e\w*|-c\w*|\/c|\/k|--eval|-p)\s|frombase64string|>\s*["']?(\/|~|[a-z]:)/i;
/** Read-only commands that may run without asking, provided nothing is chained or redirected. */
const SAFE = /^(git\s+(status|diff|log|show|branch|rev-parse|ls-files|blame|describe)|ls|dir|pwd|cat|type|head|tail|wc|echo|whoami|where|which|get-childitem|gci|get-content|gc|get-location|gl|select-string|test-path|rg|grep|findstr|tree|(node|npm|python|git|dotnet|cargo|go|tsc)\s+(-v|--version))(\s|$)/i;
/** `git diff --output=x`, `rg --pre cmd` and friends write files or start programs from an otherwise read-only command. */
const SAFE_ESCAPE = /[;&|<>`$(){}\r\n%]|--output|--pre\b|--ext-diff|--textconv|--open-files|\s-O\S*|--no-index|--exec/i;
const CONSEQUENTIAL = /(^|[_\W])(send|delete|remove|purchase|buy|pay|payment|checkout|order|submit|share|publish|post|transfer|uninstall|reset|grant|merge|deploy|email|invite|drop|execute|terminate|cancel|refund)([_\W]|$)/i;

const SECRET_FILE = /(^|[\\/])(\.env(\.(?!example|sample)[\w.-]+)?|\.npmrc|\.netrc|\.pypirc|\.git-credentials|id_(rsa|ed25519|ecdsa|dsa)[^\\/]*|[^\\/]+\.(pem|pfx|p12|key|kdbx|dpapi)|vault\.json|auth\.json|\.credentials\.json|credentials(\.json)?|login data|cookies)$|[\\/]\.(ssh|aws|gnupg)[\\/]/i;
/** Files that change how tools behave later. Editing them is never routine. */
const CONTROL_FILE = /(^|[\\/])(\.git|\.claude|\.codex|\.agents|\.gemini|\.vscode|\.husky|\.github)[\\/]|(^|[\\/])(profile\.ps1|microsoft\.powershell_profile\.ps1|\.bashrc|\.zshrc|\.profile|\.bash_profile|\.gitconfig)$|start menu[\\/]programs[\\/]startup|(^|[\\/])\.apex-harness[\\/]/i;

export function inside(root: string, path: string): boolean {
  const r = relative(resolve(root), resolve(root, path));
  return r === '' || (!r.startsWith('..') && !isAbsolute(r));
}
export const isSecretFile = (p: string) => SECRET_FILE.test(normalize(p));
export function privateHost(host: string): boolean {
  const h = host.replace(/^\[|\]$/g, '').toLowerCase();
  return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || !h.includes('.') && !h.includes(':')
    || /^(127|10|0)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\.|^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h) || /^(::1?$|f[cd]|fe80|::ffff:)/.test(h);
}

/** What "always allow in this session" would cover. Kept narrow on purpose. */
export function ruleKey(a: Ask): string {
  switch (a.kind) {
    case 'command': return `command:${a.command}`;
    case 'edit': return 'edit:folder';
    case 'fetch': return `fetch:${a.url ? safeHost(a.url) : a.tool}`;
    default: return `${a.kind}:${a.tool}`;
  }
}
const safeHost = (u: string) => { try { return new URL(u).host; } catch { return u; } };

export function judge(mode: Mode, a: Ask, cwd: string, rules: ReadonlySet<string>, trusted: boolean): Verdict {
  const allow = (reason: string): Verdict => ({ do: 'allow', reason, canAlways: false });
  const ask = (reason: string, canAlways = true): Verdict => ({ do: 'ask', reason, canAlways });
  const block = (reason: string): Verdict => ({ do: 'block', reason, canAlways: false });
  if (!trusted) mode = 'plan';
  const known = rules.has(ruleKey(a));

  if (a.questions) return ask('The model has a question for you', false);
  if (a.kind === 'command') {
    const c = a.command ?? '';
    for (const [re, why] of BLOCKED) if (re.test(c)) return block(`Always blocked: this ${why}`);
    const namesSecret = c.split(/[\s"'=;|&<>]+/).some(isSecretFile);
    const safe = SAFE.test(c.trim()) && !SAFE_ESCAPE.test(c) && !namesSecret;
    if (safe && !mentionsOutside(c, cwd)) return allow('Read-only command');
    if (mode === 'plan') return block('Plan mode does not run commands that could change something');
    if (namesSecret) return ask('This command touches a file that may hold passwords or keys', false);
    if (RISKY.test(c)) return ask('This command can delete, send, install or change something', false);
    if (known) return allow('You allowed this command for the session');
    return mode === 'auto' ? allow('Auto mode') : ask('Commands need your approval in this mode');
  }
  if (a.kind === 'read') {
    if (a.path && isSecretFile(a.path)) return ask('This file may hold passwords or keys', false);
    if (a.path && !inside(cwd, a.path)) return known ? allow('You allowed this for the session') : ask('This is outside the project folder');
    return allow('Reading the project folder');
  }
  if (a.kind === 'edit') {
    if (mode === 'plan') return block('Plan mode does not change files');
    const paths = [a.path, ...(a.diffs ?? []).map(d => d.path)].filter((p): p is string => !!p);
    if (paths.some(p => !inside(cwd, p))) return ask('This changes a file outside the project folder', false);
    if (paths.some(p => isSecretFile(p) || CONTROL_FILE.test(normalize(p)))) return ask('This changes a settings or key file', false);
    if (!paths.length) return known || mode === 'auto' ? allow('Edits allowed') : ask('The model wants to change files');
    return known || mode !== 'ask' ? allow('Edits inside the project folder') : ask('Edits need your approval in this mode');
  }
  if (a.kind === 'fetch') {
    if (a.url) {
      let u: URL; try { u = new URL(a.url); } catch { return block('Not a valid web address'); }
      if (!/^https?:$/.test(u.protocol)) return block('Only web addresses can be opened');
      if (privateHost(u.hostname)) return ask('This address is on your own computer or network', false);
      if (u.username || u.password) return block('Web addresses may not contain a password');
    }
    return known || mode === 'auto' ? allow('Web access allowed') : ask('Opening a web page can reveal what you are working on');
  }
  if (a.kind === 'desktop') return mode === 'plan' ? block('Plan mode does not control the computer') : ask('This takes over your real mouse and keyboard', false);
  if (mode === 'plan') return block('Plan mode only looks');
  if (a.kind === 'mcp' && CONSEQUENTIAL.test(a.tool.replace(/([a-z])([A-Z])/g, '$1_$2'))) return ask('This tool can send, delete, buy or publish something', false);
  return known || mode === 'auto' ? allow('Allowed') : ask('This tool needs your approval in this mode');
}
function mentionsOutside(c: string, cwd: string): boolean {
  return c.split(/\s+/).slice(1).map(t => t.replace(/["']/g, '')).some(t => /^([a-z]:|[\\/~]|\.\.)|[\\/]\.\./i.test(t) && !inside(cwd, t.replace(/^~/, homedir())));
}
