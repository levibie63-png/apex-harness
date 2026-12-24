// 1-Click Skill & Flow Starter Packs: curated local bundles of SKILL.md guides, Flows, and Agents.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Customize } from './custom.ts';
import type { Agent, Flow } from './types.ts';

export interface StarterPack {
  id: string;
  name: string;
  tagline: string;
  skills: { slug: string; name: string; description: string; body: string }[];
  flows: Flow[];
  agents?: Agent[];
}

export const STARTER_PACKS: StarterPack[] = [
  {
    id: 'web-designer',
    name: 'Web Designer Pack',
    tagline: 'UI polish skill, Designer agent, and /design-review flow',
    skills: [{
      slug: 'pack-ui-polish',
      name: 'ui-polish',
      description: 'Elevate visual hierarchy, spacing, color contrast, responsive layout, and micro-interactions in web apps',
      body: `# UI Polish Checklist\n\n1. Check visual hierarchy: one clear focal point per view, generous whitespace, readable line lengths (60–75ch).\n2. Verify WCAG AA contrast on text, buttons, and status badges in both light and dark modes.\n3. Ensure mobile and narrow-pane layouts stack cleanly without horizontal overflow.\n4. Replace generic browser defaults with purposeful hover, focus-visible, and empty-state treatments.\n`,
    }],
    agents: [{
      id: 'designer',
      name: 'Designer',
      color: '#ff9ece',
      description: 'Focuses on visual craft, usability, accessibility, and clean responsive interfaces.',
      memory: true,
      instructions: 'You are a senior product designer and front-end craftsperson. Prioritize clarity, tactile polish, strong typography, accessibility (focus states, contrast, labels), and responsive layouts without bloating dependencies.',
    }],
    flows: [{
      id: 'design-review',
      name: 'Design & polish',
      description: 'Audit visual quality, apply upgrades, then verify with a second brain',
      steps: [
        { name: 'Visual Audit', agent: 'designer', mode: 'plan', prompt: 'Inspect the UI for: $INPUT\n\nList the top 5 highest-impact visual, usability, and responsiveness improvements.' },
        { name: 'Apply Polish', agent: 'designer', prompt: 'Implement the visual and usability improvements cleanly. Keep existing behavior intact.' },
        { name: 'Independent QA', agent: 'reviewer', other: true, gate: true, rounds: 2, prompt: 'Check the updated UI files for layout bugs, broken links/assets, accessibility issues, or regressions against: $INPUT', fix: 'Fix every UI or accessibility defect found in the review.' },
      ],
    }],
  },
  {
    id: 'game-maker',
    name: 'Game Maker Pack',
    tagline: 'Game-feel skill and /playtest-polish flow for browser games',
    skills: [{
      slug: 'pack-game-feel',
      name: 'game-feel',
      description: 'Improve browser game responsiveness, hit feedback, difficulty curve, sound effects, and restart loops',
      body: `# Game Feel Guide\n\n1. Use fixed or delta-clamped timesteps so gameplay speed is consistent on 60Hz and 144Hz monitors.\n2. Give immediate feedback on actions: subtle screen shake, particles, hit flashes, and Web Audio synth cues.\n3. Make start, pause, score/high-score, and instant 1-key restart effortless.\n4. Prevent arrow/space page scrolling and support both keyboard and mouse/touch where appropriate.\n`,
    }],
    flows: [{
      id: 'playtest-polish',
      name: 'Playtest & polish game',
      description: 'Build or upgrade gameplay, add juice and controls, then verify win/lose/restart loops',
      steps: [
        { name: 'Gameplay Plan', mode: 'plan', prompt: 'Plan gameplay mechanics, controls, win/lose conditions, and game-feel polish for: $INPUT' },
        { name: 'Build & Juice', prompt: 'Build the playable game with smooth controls, HUD, audio cues, and clean restart handling. Use the game-feel skill.' },
        { name: 'Playtest Audit', agent: 'reviewer', other: true, gate: true, rounds: 2, prompt: 'Inspect the game code for collision edge cases, impossible spawns, stuck states, unhandled errors, or broken restart loops for: $INPUT', fix: 'Fix every gameplay bug and edge case found in the playtest audit.' },
      ],
    }],
  },
  {
    id: 'bug-hunter',
    name: 'Bug Hunter Pack',
    tagline: 'Root-cause triage skill and /regression-hunt flow',
    skills: [{
      slug: 'pack-root-cause',
      name: 'root-cause-triage',
      description: 'Isolate bugs systematically with minimal reproduction tests before editing production code',
      body: `# Root-Cause Triage\n\n1. Reproduce the failure first and read the full error trace.\n2. Form a falsifiable hypothesis and inspect the exact code path before editing.\n3. Write a failing regression test that proves the bug exists.\n4. Apply the minimal fix at the root cause, verify the new test passes, and run the full test suite.\n`,
    }],
    flows: [{
      id: 'regression-hunt',
      name: 'Regression hunt',
      description: 'Reproduce with a failing test, fix the root cause, and have another brain audit edge cases',
      steps: [
        { name: 'Isolate Cause', mode: 'plan', prompt: 'Use the root-cause-triage skill to diagnose: $INPUT\n\nShow exact file paths and reproduction steps without changing files yet.' },
        { name: 'Test & Fix', prompt: 'Add a regression test reproducing the issue, fix the root cause cleanly, and run all tests.' },
        { name: 'Edge-Case Audit', agent: 'reviewer', other: true, gate: true, rounds: 2, prompt: 'Check whether the fix handles boundary conditions, error paths, and cross-platform behavior for: $INPUT', fix: 'Address the edge cases found and re-run the test suite.' },
      ],
    }],
  },
  {
    id: 'security-auditor',
    name: 'Security Auditor Pack',
    tagline: 'AppSec review skill and /security-audit flow with pause gate',
    skills: [{
      slug: 'pack-secure-review',
      name: 'secure-review',
      description: 'Audit code for injection, path traversal, SSRF, XSS, secret exposure, and unsafe permissions',
      body: `# Security Review Checklist\n\n1. Input & Command Boundaries: check for shell interpolation, SQL/NoSQL injection, and unchecked deserialization.\n2. File & Path Safety: verify path traversal prevention, symlink resolution, and secret-file exclusions.\n3. Web & XSS Safety: check HTML sanitization, CSP headers, URL scheme allowlists, and SSRF private-IP guards.\n4. Secrets Hygiene: confirm no credentials are logged, hardcoded, or leaked into client bundles or child env vars.\n`,
    }],
    flows: [{
      id: 'security-audit',
      name: 'Security audit',
      description: 'Threat review, pause for confirmation, fix findings, and independently re-verify',
      steps: [
        { name: 'Threat Review', agent: 'reviewer', mode: 'plan', prompt: 'Use the secure-review skill to audit: $INPUT\n\nRank concrete findings by severity with exact file paths and exploit scenarios.' },
        { name: 'Harden & Test', agent: 'builder', pause: true, prompt: 'Fix the verified security findings cleanly and add automated regression tests for each boundary.' },
        { name: 'Independent Re-Check', agent: 'reviewer', other: true, gate: true, rounds: 2, prompt: 'Independently verify all findings for $INPUT are fully closed without regressions.', fix: 'Resolve the remaining security gaps and re-run checks.' },
      ],
    }],
  },
];

export function installPack(home: string, custom: Customize, packId: string): StarterPack {
  const pack = STARTER_PACKS.find(p => p.id === packId);
  if (!pack) throw new Error(`Unknown starter pack: ${packId}`);
  for (const s of pack.skills) {
    const dir = join(home, 'skills', s.slug);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: ${s.name}\ndescription: ${s.description}\n---\n${s.body}`, 'utf8');
  }
  for (const a of pack.agents ?? []) custom.saveAgent(a);
  for (const f of pack.flows) custom.saveFlow(f);
  const installed = [...new Set([...custom.settings.packsInstalled, pack.id])];
  custom.save({ packsInstalled: installed });
  return pack;
}

export function uninstallPack(home: string, custom: Customize, packId: string): void {
  const pack = STARTER_PACKS.find(p => p.id === packId);
  if (!pack) throw new Error(`Unknown starter pack: ${packId}`);
  for (const s of pack.skills) rmSync(join(home, 'skills', s.slug), { recursive: true, force: true });
  for (const a of pack.agents ?? []) custom.remove('agents', a.id);
  for (const f of pack.flows) custom.remove('flows', f.id);
  custom.save({ packsInstalled: custom.settings.packsInstalled.filter(id => id !== pack.id) });
}
