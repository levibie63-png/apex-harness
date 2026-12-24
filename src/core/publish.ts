// Guided Publish / Share Helper: read-only pre-flight inspection, secret hygiene checks,
// clean shareable folder export (no secrets or node_modules), and platform recipes.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { inside, isSecretFile } from './policy.ts';
import { findProgram } from './proc.ts';

export interface PublishCheck {
  label: string;
  ok: boolean;
  note: string;
}

export interface PublishReport {
  cwd: string;
  kind: 'static-site' | 'node-app' | 'python-app' | 'generic';
  entryFile?: string;
  hasGit: boolean;
  hasGhCli: boolean;
  hasGitignore: boolean;
  secretFiles: string[];
  fileCount: number;
  checks: PublishCheck[];
  recipes: { id: string; title: string; summary: string; steps: string[] }[];
}

const SKIP = new Set(['node_modules', '.git', 'dist', 'release', '.next', '.venv', 'venv', '__pycache__', '.cache']);
const INLINE_SECRET = /\b(sk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|AIza[0-9A-Za-z_-]{30,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{15,}|nvapi-[A-Za-z0-9_-]{20,})|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/;

export function inspectProject(cwd: string): PublishReport {
  const root = resolve(cwd);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error('That folder does not exist.');

  const secretFiles: string[] = [];
  const inlineSecretFiles: string[] = [];
  let fileCount = 0, scannedText = 0;
  const top = new Set<string>();
  const walk = (dir: string, depth = 0) => {
    let list;
    try { list = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.isSymbolicLink()) continue;
      const full = join(dir, e.name);
      if (depth === 0) top.add(e.name.toLowerCase());
      if (e.isDirectory()) {
        if (!SKIP.has(e.name) && depth < 5 && fileCount < 5000) walk(full, depth + 1);
      } else if (e.isFile()) {
        fileCount++;
        const rel = relative(root, full).replace(/\\/g, '/');
        if (isSecretFile(full)) {
          secretFiles.push(rel);
        } else if (scannedText < 500) {
          try {
            const st = statSync(full);
            if (st.size > 0 && st.size <= 512_000) {
              const buf = readFileSync(full);
              if (!buf.subarray(0, 4000).includes(0)) {
                scannedText++;
                if (INLINE_SECRET.test(buf.toString('utf8'))) inlineSecretFiles.push(rel);
              }
            }
          } catch { /* unreadable */ }
        }
      }
    }
  };
  walk(root);

  const hasIndex = top.has('index.html');
  const hasPkg = top.has('package.json');
  const hasPy = [...top].some(n => n.endsWith('.py')) || top.has('pyproject.toml') || top.has('requirements.txt');
  const kind: PublishReport['kind'] = hasIndex && !hasPkg ? 'static-site' : hasPkg ? 'node-app' : hasPy ? 'python-app' : 'generic';
  const entryFile = hasIndex ? 'index.html' : hasPkg ? 'package.json' : top.has('main.py') ? 'main.py' : undefined;
  const hasGit = existsSync(join(root, '.git'));
  const hasGhCli = !!findProgram('gh');
  const hasGitignore = top.has('.gitignore');

  const checks: PublishCheck[] = [
    { label: 'No secret files exposed', ok: secretFiles.length === 0, note: secretFiles.length ? `Found ${secretFiles.slice(0, 4).join(', ')} — automatically excluded from Export Clean Copy, and keep out of uploads.` : 'No .env or private key files found.' },
    { label: 'No hardcoded API keys detected in code', ok: inlineSecretFiles.length === 0, note: inlineSecretFiles.length ? `Possible secret pattern found inside ${inlineSecretFiles.slice(0, 4).join(', ')} — remove keys from code before sharing (Export Clean Copy only skips secret files, not text inside code).` : `Scanned ${scannedText} text file${scannedText === 1 ? '' : 's'} for common API key and private key patterns.` },
    { label: 'Main project file found', ok: !!entryFile, note: entryFile ? `Detected ${entryFile} (${kind.replace('-', ' ')}).` : 'No index.html or package.json at the top level.' },
    { label: 'Ignore file (.gitignore)', ok: hasGitignore, note: hasGitignore ? '.gitignore is present.' : 'Recommended before uploading to GitHub so temporary files stay private.' },
    { label: 'Git version control', ok: hasGit, note: hasGit ? 'This folder is already a Git repository.' : 'Not initialized as Git yet — fine for direct web uploads or clean folder exports.' },
  ];

  const recipes: PublishReport['recipes'] = [
    {
      id: 'clean-folder',
      title: 'Export a Clean Share Folder (Easiest)',
      summary: 'Creates a safe copy with all passwords, .env files, and node_modules stripped out.',
      steps: [
        'Click "Export Clean Copy" below and pick a destination folder.',
        'Drag that clean folder onto Netlify Drop (app.netlify.com/drop) for an instant live link, or zip it to send to a friend.',
      ],
    },
    ...(kind === 'static-site' || hasIndex ? [{
      id: 'github-pages',
      title: 'Publish Free on GitHub Pages',
      summary: 'Host any HTML/CSS/JS site or browser game for free at https://<you>.github.io/<repo>.',
      steps: [
        'Push this folder to a public GitHub repository (excluding any secret files).',
        'Open repository Settings -> Pages -> Deploy from branch (main / root).',
        'Your live website goes online in about 1 minute.',
      ],
    }] : []),
    {
      id: 'vercel',
      title: 'Deploy on Vercel or Netlify',
      summary: 'Automatic HTTPS hosting with live previews for web apps and Node.js projects.',
      steps: [
        'Push your project to GitHub (make sure .gitignore excludes .env and node_modules).',
        'Sign in at vercel.com or netlify.com and click "Import Git Repository".',
        'Confirm the build settings and click Deploy.',
      ],
    },
  ];

  return { cwd: root, kind, entryFile, hasGit, hasGhCli, hasGitignore, secretFiles, fileCount, checks, recipes };
}

/** Export a clean, secret-free, node_modules-free copy of `sourceCwd` into `destDir`. */
export function exportCleanCopy(sourceCwd: string, destDir: string): { copied: number; skippedSecrets: number } {
  const srcRoot = resolve(sourceCwd), dstRoot = resolve(destDir);
  if (inside(srcRoot, dstRoot)) throw new Error('Choose a destination folder outside the project folder.');
  mkdirSync(dstRoot, { recursive: true });
  let copied = 0, skippedSecrets = 0;

  const walk = (dir: string) => {
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP.has(e.name)) walk(full);
        continue;
      }
      if (!e.isFile()) continue;
      if (isSecretFile(full)) { skippedSecrets++; continue; }
      const rel = relative(srcRoot, full), out = resolve(dstRoot, rel);
      if (!inside(srcRoot, full) || !inside(dstRoot, out)) continue;
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, readFileSync(full));
      copied++;
    }
  };
  walk(srcRoot);
  return { copied, skippedSecrets };
}
