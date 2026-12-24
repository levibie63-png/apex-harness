// Flows: several brains and agents working through one job in order, each step in the same thread.
import type { Flow } from './types.ts';

export const FLOWS: Flow[] = [
  { id: 'build-and-check', name: 'Build and check', description: 'Plan, build, then another brain reviews until it passes', steps: [
    { name: 'Plan', mode: 'plan', prompt: 'We are going to build this: $INPUT\n\nLook at what is already in the project. Then give a short plan: what done looks like, the files you will touch, the order of work, and how we will know it works. Choose sensible defaults instead of asking, unless a choice would change the whole result.' },
    { name: 'Build', prompt: 'Now build it, following the plan. Finish everything: no placeholders and no "to do" notes. Run it or its checks before you say it is done, and tell me what you saw.' },
    { name: 'Review', agent: 'reviewer', other: true, gate: true, rounds: 3, prompt: 'Review the work above against what was asked: $INPUT\n\nOpen the real files. Look for things that do not work, missing parts and mistakes a user would notice. Ignore matters of taste.', fix: 'Fix every problem the review found, then check again that it works.' },
  ] },
  { id: 'deep-research', name: 'Deep research', description: 'Questions, sources, a written report, then a fact check', steps: [
    { name: 'Questions', agent: 'researcher', mode: 'plan', prompt: 'I want to know: $INPUT\n\nList the 4 to 7 questions that must be answered to settle this, what kind of source would answer each one, and what would change the conclusion. Be brief.' },
    { name: 'Research', agent: 'researcher', prompt: 'Now research each question on the web. Open the pages themselves, prefer primary and recent sources, and note the date of each. Keep a list of claims with the exact link that supports each one. Say where sources disagree.' },
    { name: 'Report', agent: 'researcher', prompt: 'Write the report. Start with the answer in two or three sentences, then the reasons, then what is uncertain. Put a link beside every claim that matters. If this folder can be written to, also save it as report.md.' },
    { name: 'Fact check', agent: 'reviewer', other: true, gate: true, rounds: 2, prompt: 'Fact check the report above. Open the links for its most important claims and see whether each page really says that. Look for outdated numbers, claims with no source and conclusions the evidence does not support.', fix: 'Correct the report using that fact check, and save the corrected version.' },
  ] },
  { id: 'story', name: 'Story', description: 'Outline, draft, an honest edit, then a final pass', steps: [
    { name: 'Outline', agent: 'writer', mode: 'plan', prompt: 'Let us write this: $INPUT\n\nGive an outline: whose story it is, what they want, what stands in the way, the turn, and how it ends. Name the tone and point of view. Keep it to one page.' },
    { name: 'Draft', agent: 'writer', prompt: 'Write the full draft from the outline. Concrete detail, dialogue that sounds like people, no summary where a scene belongs.' },
    { name: 'Edit', agent: 'reviewer', other: true, gate: true, rounds: 1, prompt: 'Read the draft as a demanding editor. Where does it drag, repeat itself, contradict itself or fall back on stock phrases? Quote the lines.', fix: 'Revise the draft with that edit in mind. Keep what works. Give the complete revised text.' },
  ] },
  { id: 'second-look', name: 'Second look', description: 'One brain answers, another challenges it, then a final answer', steps: [
    { name: 'Answer', prompt: '$INPUT' },
    { name: 'Challenge', other: true, mode: 'plan', prompt: 'Challenge the answer above. What is wrong, missing or stated with too much confidence? Give your own answer where you disagree, with reasons.' },
    { name: 'Final answer', prompt: 'Weigh that challenge fairly: accept what is right and say why the rest does not hold. Then give your final answer on its own, complete and short.' },
  ] },
  { id: 'fix-until-green', name: 'Fix until it passes', description: 'Find the cause, repair it, prove it', steps: [
    { name: 'Find the cause', mode: 'plan', prompt: 'Something is wrong: $INPUT\n\nFind the root cause. Show the evidence. Do not change anything yet.' },
    { name: 'Repair', prompt: 'Fix the root cause with the smallest change that fully solves it. If the project has tests, add one that fails without the fix. Run the checks and show the result.' },
    { name: 'Prove it', agent: 'reviewer', other: true, gate: true, rounds: 3, prompt: 'Was the problem really solved, at its cause, without breaking something else? The problem was: $INPUT', fix: 'Address that, then run the checks again.' },
  ] },
].map(f => ({ ...f, builtin: true }) as Flow);

export const GATE_RULE = 'Finish with one line on its own that says either "VERDICT: PASS" (good enough to use as it is) or "VERDICT: FIX" (something real must change first).';
/** Models dress the line up in bold or quotes, or repeat it. The last one counts; no verdict counts as a pass, so a flow never loops on silence. */
export function verdict(text: string): 'pass' | 'fix' | null { const m = [...text.matchAll(/VERDICT\W{0,6}(PASS|FIX|FAIL)/gi)].at(-1); return m ? /pass/i.test(m[1]) ? 'pass' : 'fix' : null; }
export const fill = (prompt: string, input: string) => prompt.replaceAll('$INPUT', () => input.trim() || 'what we were just talking about').replaceAll('$ARGUMENTS', () => input.trim());
