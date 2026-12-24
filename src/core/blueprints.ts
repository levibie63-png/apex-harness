// 1-Click Project Blueprints: scaffold clean starter folders with sensible instructions,
// preview files, and optional auto-check commands so anyone can start building immediately.
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { inside } from './policy.ts';
import type { Mode } from './types.ts';

export interface Blueprint {
  id: string;
  name: string;
  tagline: string;
  icon: string;
  agentId: string;
  mode: Mode;
  previewFile?: string;
  check?: string;
  instructions: string;
  starterPrompt: string;
  files: Record<string, string>;
}

export const BLUEPRINTS: Blueprint[] = [
  {
    id: 'web-app',
    name: 'Interactive Web App',
    tagline: 'Modern HTML, CSS, and JS app with instant live preview',
    icon: 'globe',
    agentId: 'builder',
    mode: 'edits',
    previewFile: 'index.html',
    instructions: 'Build clean, self-contained HTML/CSS/JavaScript web apps with zero build-step friction. Use semantic HTML, responsive design, accessible contrast, and smooth polish.',
    starterPrompt: '/build-and-check Build a polished web app: ',
    files: {
      'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>My Apex App</title>
  <link rel="stylesheet" href="style.css" />
</head>
<body>
  <main class="shell">
    <h1>My Apex App</h1>
    <p>Ready to build. Tell Apex what you want this app to do.</p>
  </main>
  <script src="app.js"></script>
</body>
</html>
`,
      'style.css': `:root { color-scheme: dark; font-family: system-ui, sans-serif; }
body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #11151f; color: #eef2ff; }
.shell { max-width: 720px; padding: 32px; border-radius: 16px; background: #1a2030; border: 1px solid #2b354d; }
`,
      'app.js': `console.log('Apex Web App starter ready');\n`,
    },
  },
  {
    id: 'browser-game',
    name: 'Browser Game',
    tagline: 'HTML5 Canvas game starter with live playable preview',
    icon: 'gamepad',
    agentId: 'builder',
    mode: 'edits',
    previewFile: 'index.html',
    instructions: 'Build responsive HTML5 Canvas browser games with smooth 60fps requestAnimationFrame loops, crisp controls, clear score/restart UI, and Web Audio sound effects (no external image/audio URLs required).',
    starterPrompt: '/build-and-check Make a fun, playable browser game: ',
    files: {
      'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Apex Arcade</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #0d1018; color: #f1f5f9; font-family: system-ui, sans-serif; }
    canvas { border: 2px solid #2e3852; border-radius: 12px; background: #141926; max-width: 96vw; }
  </style>
</head>
<body>
  <canvas id="game" width="720" height="460"></canvas>
  <script src="game.js"></script>
</body>
</html>
`,
      'game.js': `const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
ctx.fillStyle = '#e2e8f0';
ctx.font = '24px system-ui';
ctx.textAlign = 'center';
ctx.fillText('Ready to build your game!', canvas.width / 2, canvas.height / 2);
`,
    },
  },
  {
    id: 'landing-page',
    name: 'Landing & Portfolio Site',
    tagline: 'Clean responsive showcase page ready to share online',
    icon: 'sparkles',
    agentId: 'builder',
    mode: 'edits',
    previewFile: 'index.html',
    instructions: 'Design distinctive, modern responsive websites with strong typography, balanced spacing, mobile layout support, and clean accessible HTML/CSS.',
    starterPrompt: '/build-and-check Design a clean, modern website for: ',
    files: {
      'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Portfolio</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <header class="hero"><h1>Welcome</h1><p>Tell Apex what this site is for.</p></header>
</body>
</html>
`,
      'styles.css': `body { margin: 0; font-family: system-ui, sans-serif; background: #faf8f5; color: #1d1b18; }
.hero { max-width: 880px; margin: 0 auto; padding: 96px 24px; }
`,
    },
  },
  {
    id: 'node-cli',
    name: 'Node.js Tool / Script',
    tagline: 'Zero-dependency Node.js tool with automatic unit tests',
    icon: 'code',
    agentId: 'builder',
    mode: 'edits',
    check: 'node --test',
    instructions: 'Write clean modern ESM Node.js code using built-in node:* modules and node:test unit tests. Always verify with `node --test`.',
    starterPrompt: '/build-and-check Build a Node.js tool that: ',
    files: {
      'package.json': `{
  "name": "apex-node-tool",
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "test": "node --test"
  }
}
`,
      'index.mjs': `export function greet(name = 'world') {
  return \`Hello, \${name}!\`;
}
`,
      'index.test.mjs': `import test from 'node:test';
import assert from 'node:assert/strict';
import { greet } from './index.mjs';

test('greet returns greeting', () => {
  assert.equal(greet('Apex'), 'Hello, Apex!');
});
`,
    },
  },
  {
    id: 'python-tool',
    name: 'Python Utility',
    tagline: 'Clean Python script with built-in unittest verification',
    icon: 'rocket',
    agentId: 'builder',
    mode: 'edits',
    check: 'python -m unittest discover -s . -p "test_*.py"',
    instructions: 'Write readable, standard-library-first Python 3 code with type hints and unittest tests. Keep dependencies minimal.',
    starterPrompt: '/build-and-check Build a Python utility that: ',
    files: {
      'main.py': `def greet(name: str = "world") -> str:
    return f"Hello, {name}!"

if __name__ == "__main__":
    print(greet())
`,
      'test_main.py': `import unittest
from main import greet

class TestMain(unittest.TestCase):
    def test_greet(self):
        self.assertEqual(greet("Apex"), "Hello, Apex!")

if __name__ == "__main__":
    unittest.main()
`,
    },
  },
  {
    id: 'research-report',
    name: 'Deep Research Workspace',
    tagline: 'Fact-checked research report workflow with cited sources',
    icon: 'search',
    agentId: 'researcher',
    mode: 'ask',
    previewFile: 'report.md',
    instructions: 'Separate primary facts from inferences. Include dates and source URLs for every key claim, and save structured findings into report.md.',
    starterPrompt: '/deep-research ',
    files: {
      'report.md': `# Research Report\n\n*Use \`/deep-research <topic>\` to investigate and generate a fact-checked report here.*\n`,
    },
  },
];

/** Write starter files into `targetDir` without overwriting any existing files. */
export function scaffoldBlueprint(id: string, targetDir: string): { blueprint: Blueprint; created: string[] } {
  const bp = BLUEPRINTS.find(b => b.id === id);
  if (!bp) throw new Error(`Unknown blueprint: ${id}`);
  mkdirSync(targetDir, { recursive: true });
  const created: string[] = [];
  for (const [rel, content] of Object.entries(bp.files)) {
    const full = resolve(targetDir, rel);
    if (!inside(targetDir, full)) continue;
    if (existsSync(full)) continue;
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, content, 'utf8');
    created.push(rel);
  }
  return { blueprint: bp, created };
}
