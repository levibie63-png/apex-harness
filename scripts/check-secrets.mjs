// Lightweight repository secret and local-path hygiene check.
// Runs locally (`npm run lint:secrets`) and in CI.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'release', 'coverage', '.apex-harness']);
const SKIP_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.ico', '.icns', '.exe', '.blockmap', '.zip', '.asar', '.mp4', '.webm']);
const SKIP_FILES = new Set(['package-lock.json']);

// Patterns that should never appear in committed repository files.
const RULES = [
  { name: 'Private key header', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/ },
  { name: 'OpenAI/Anthropic-style key', re: /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/ },
  { name: 'GitHub token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { name: 'Google API key', re: /\bAIza[0-9A-Za-z_-]{30,}\b/ },
  { name: 'AWS access key ID', re: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'Slack token', re: /\bxox[abpr]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'NVIDIA API key', re: /\bnvapi-[A-Za-z0-9_-]{20,}\b/ },
  { name: 'Hardcoded Windows user path', re: /[A-Za-z]:\\Users\\(?!me\\|<user>\\)[^\\\s"']+/i },
  { name: 'Hardcoded macOS user path', re: /\/Users\/(?!<user>|me\b)[^/\s"']+/ },
];

// Synthetic test literals intentionally verifying secret rejection in unit tests.
const ALLOW = [
  { file: 'tests/custom.test.ts', re: /sk-abcdefghijklmnopqrst/ },
  { file: 'tests/v12.test.ts', re: /sk-1234567890abcdef1234|ghp_1234567890abcdefghij/ },
  { file: 'tests/policy.test.ts', re: /C:\\Users\\me\\/ },
  { file: 'scripts/check-secrets.mjs', re: /./ },
];

function* walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) {
      if (!SKIP_DIRS.has(e.name)) yield* walk(join(dir, e.name));
    } else if (e.isFile()) {
      if (SKIP_FILES.has(e.name) || SKIP_EXTS.has(extname(e.name).toLowerCase())) continue;
      yield join(dir, e.name);
    }
  }
}

const findings = [];
for (const file of walk(process.cwd())) {
  if (statSync(file).size > 2_000_000) continue;
  const rel = relative(process.cwd(), file).replace(/\\/g, '/');
  if (/^\.env(\.(?!example|sample).+)?$/i.test(rel.split('/').at(-1))) {
    findings.push(`${rel}: forbidden environment file present`);
    continue;
  }
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  lines.forEach((line, idx) => {
    for (const rule of RULES) {
      if (!rule.re.test(line)) continue;
      if (ALLOW.some(a => a.file === rel && a.re.test(line))) continue;
      findings.push(`${rel}:${idx + 1}: ${rule.name}`);
    }
  });
}

if (findings.length) {
  console.error('Secret/hygiene check failed:');
  for (const f of findings) console.error(`  - ${f}`);
  process.exit(1);
}
console.log('secret check ok');
