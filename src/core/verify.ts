// Rival Verification ("Trust, But Verify"): uses an independent second brain in read-only mode
// to audit changes and claims made by the author brain and report plain-English findings.
// Fail-safe by design: empty, malformed, unrecognized, or interrupted responses NEVER pass.
import type { Brain, FileDiff, Verification } from './types.ts';

export function buildVerifyPrompt(o: {
  request: string;
  answer: string;
  diffs: FileDiff[];
  changedFiles: string[];
}): string {
  const diffBlock = o.diffs.length
    ? o.diffs.map(d => `### ${d.path} (+${d.added} -${d.removed})\n\`\`\`diff\n${d.diff.slice(0, 6000)}\n\`\`\``).join('\n\n').slice(0, 18_000)
    : o.changedFiles.length
      ? `Changed files: ${o.changedFiles.join(', ')}`
      : '(No file edits were recorded in this reply.)';

  return `You are an independent verifier checking another AI's work. Read real project files if needed. Change nothing.

Original user request:
${o.request.slice(0, 3000)}

What the author AI claimed it did:
${o.answer.slice(0, 5000)}

Recorded edits:
${diffBlock}

Check strictly for:
1. Unfinished placeholders, TODOs, or mock stubs presented as finished work.
2. Claims that do not match the actual files on disk.
3. Concrete bugs, broken imports, syntax errors, or security issues (hardcoded secrets, unsafe HTML/shell injection).
4. Missed core requirements from the user's request.

If you cannot inspect enough evidence to make a real judgment, use INCONCLUSIVE rather than guessing PASS.
Ignore personal style preferences. Respond in plain English using this exact structure:
VERIFY_STATUS: PASS | WARN | FAIL | INCONCLUSIVE
SUMMARY: One short, plain-English sentence suitable for a non-coder.
ISSUES:
- (If PASS, write "None". Otherwise list 1 to 5 specific, actionable issues with file names where relevant.)`;
}

type VerdictToken = 'pass' | 'warn' | 'fail' | 'inconclusive';
const RANK: Record<VerdictToken, number> = { pass: 0, inconclusive: 1, warn: 2, fail: 3 };

function extractIssues(text: string): string[] {
  const match = text.match(/(?:^|\r?\n)\s*(?:\*\*|__)?ISSUES(?:\*\*|__)?\s*:\s*([\s\S]*)$/i);
  if (!match) return [];
  const lines = match[1].split(/\r?\n/);
  const out: string[] = [];
  for (const raw of lines) {
    // Stop if another top-level VERIFY_STATUS / SUMMARY section appears later in output.
    if (/^\s*(?:\*\*|__)?(?:VERIFY_STATUS|SUMMARY)(?:\*\*|__)?\s*[:=-]/i.test(raw)) break;
    const cleaned = raw.replace(/^\s*(?:[-*•]+|\d+[.)])\s*/, '').replace(/^\s*[-*•]+\s*/, '').trim();
    if (!cleaned) continue;
    if (/^(?:none|no issues(?: found)?|n\/a|nothing(?: found)?)\.?$/i.test(cleaned)) continue;
    out.push(cleaned.slice(0, 300));
    if (out.length >= 8) break;
  }
  return out;
}

function extractSummary(text: string): string {
  const m = text.match(/(?:^|\r?\n)\s*(?:\*\*|__)?SUMMARY(?:\*\*|__)?\s*:\s*(.+)/i);
  if (!m) return '';
  return m[1].replace(/^\s*(?:\*\*|__)|(?:\*\*|__)\s*$/g, '').trim().slice(0, 260);
}

export function parseVerification(
  text: string,
  brain: Brain,
  now = Date.now(),
  opts?: { independent?: boolean },
): Verification {
  const trimmed = (text ?? '').trim();
  const baseMeta = { brain, checkedAt: now, ...(opts?.independent !== undefined ? { independent: opts.independent } : {}) };

  // 1. Empty responses must NEVER pass.
  if (!trimmed) {
    return {
      status: 'inconclusive',
      ...baseMeta,
      summary: 'Verification returned an empty response and could not confirm the work.',
      issues: [],
    };
  }

  // 2. Collect every VERIFY_STATUS directive on its own line (allowing optional markdown bold/whitespace).
  const directives = [...trimmed.matchAll(/(?:^|\r?\n)\s*(?:\*\*|__)?VERIFY_STATUS(?:\*\*|__)?\s*[:=-]\s*(?:\*\*|__)?([^\r\n]*)/gi)];
  const recognized = new Set<VerdictToken>();
  let unrecognizedCount = 0;

  for (const m of directives) {
    const rest = (m[1] ?? '').replace(/[*_`]+/g, '').trim();
    const token = rest.match(/^([A-Za-z_]+)/)?.[1]?.toUpperCase();
    // Reject ambiguous multi-status template echoes like "PASS | WARN | FAIL"
    if (/\|/.test(rest) && /\b(PASS|WARN|FAIL|INCONCLUSIVE)\b.*\b(PASS|WARN|FAIL|INCONCLUSIVE)\b/i.test(rest)) {
      unrecognizedCount++;
      continue;
    }
    if (token === 'PASS') recognized.add('pass');
    else if (token === 'WARN' || token === 'WARNING') recognized.add('warn');
    else if (token === 'FAIL' || token === 'FAILED') recognized.add('fail');
    else if (token === 'INCONCLUSIVE') recognized.add('inconclusive');
    else unrecognizedCount++;
  }

  const issues = extractIssues(trimmed);
  const rawSummary = extractSummary(trimmed);

  // 3. Missing or solely unrecognized VERIFY_STATUS -> NEVER pass.
  // If concrete issues were explicitly listed under ISSUES:, surface as a warning so the user can review/fix them;
  // otherwise return inconclusive.
  if (recognized.size === 0) {
    const status: VerdictToken = issues.length > 0 && unrecognizedCount === 0 ? 'warn' : 'inconclusive';
    const summary = rawSummary
      || (unrecognizedCount > 0
        ? 'Verification returned an unrecognized status and could not confirm the work.'
        : issues.length
          ? `Verification omitted a status line, but flagged ${issues.length} item${issues.length === 1 ? '' : 's'} to review.`
          : 'Verification response was incomplete or malformed, so the result is inconclusive.');
    return {
      status,
      ...baseMeta,
      summary: summary.slice(0, 260),
      issues,
    };
  }

  // 4. Conflicting statuses (e.g., both PASS and FAIL, or valid status + unrecognized directive):
  // handle conservatively by taking the strictest verdict (fail > warn > inconclusive > pass).
  const conflicted = recognized.size > 1 || (unrecognizedCount > 0 && recognized.has('pass'));
  let status: VerdictToken = 'pass';
  for (const s of recognized) {
    if (RANK[s] > RANK[status]) status = s;
  }
  if (unrecognizedCount > 0 && status === 'pass') status = 'inconclusive';

  // 5. Explicit PASS containing contradictory concrete issue findings -> downgrade to WARN.
  const contradictoryPass = status === 'pass' && issues.length > 0;
  if (contradictoryPass) status = 'warn';

  let summary = rawSummary;
  if (contradictoryPass) {
    const note = `Verifier wrote PASS but also flagged ${issues.length} issue${issues.length === 1 ? '' : 's'} — review recommended.`;
    summary = summary ? `${note} (${summary})`.slice(0, 260) : note;
  } else if (conflicted && status !== 'fail') {
    const note = 'Verifier reported conflicting statuses — treating conservatively.';
    summary = summary ? `${note} ${summary}`.slice(0, 260) : note;
  } else if (conflicted && status === 'fail') {
    const note = 'Verifier reported conflicting statuses including FAIL — review required.';
    summary = summary ? `${note} ${summary}`.slice(0, 260) : note;
  }

  if (!summary) {
    summary = status === 'pass'
      ? 'Checked against your request and project files with no issues found.'
      : status === 'inconclusive'
        ? 'Verification could not reach a definitive result.'
        : status === 'warn'
          ? `Found ${issues.length || 1} point${issues.length === 1 ? '' : 's'} worth double-checking.`
          : `Found ${issues.length || 1} issue${issues.length === 1 ? '' : 's'} that should be fixed before relying on this.`;
  }

  return { status, ...baseMeta, summary: summary.slice(0, 260), issues };
}

export function buildFixPrompt(v: Verification): string {
  const list = v.issues.length ? v.issues.map((x, i) => `${i + 1}. ${x}`).join('\n') : v.summary;
  return `An independent review by ${v.brain.model} flagged these issues in your last reply:\n\n${list}\n\nVerify each issue against the real files, fix every genuine problem cleanly, and re-run any project checks.`;
}
