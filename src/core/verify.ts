// Rival Verification ("Trust, But Verify"): uses an independent second brain in read-only mode
// to audit changes and claims made by the author brain and report plain-English findings.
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

Ignore personal style preferences. Respond in plain English using this exact structure:
VERIFY_STATUS: PASS | WARN | FAIL
SUMMARY: One short, plain-English sentence suitable for a non-coder.
ISSUES:
- (If PASS, write "None". Otherwise list 1 to 5 specific, actionable issues with file names where relevant.)`;
}

export function parseVerification(text: string, brain: Brain, now = Date.now()): Verification {
  const statusMatch = [...text.matchAll(/VERIFY_STATUS\W{0,6}(PASS|WARN|FAIL)/gi)].at(-1);
  const rawStatus = statusMatch?.[1]?.toUpperCase();
  const status: Verification['status'] = rawStatus === 'FAIL' ? 'fail' : rawStatus === 'WARN' ? 'warn' : 'pass';

  const summaryMatch = text.match(/SUMMARY:\s*(.+)/i);
  const issuesBlock = text.match(/ISSUES:\s*([\s\S]*)$/i)?.[1] ?? '';
  const issues = issuesBlock
    .split(/\r?\n/)
    .map(l => l.replace(/^\s*[-*•\d.)]+\s*/, '').trim())
    .filter(l => l && !/^none\.?$/i.test(l) && !/^no issues/i.test(l))
    .slice(0, 8);

  // If the model wrote concrete issues despite omitting status, downgrade PASS to WARN.
  const finalStatus: Verification['status'] = !rawStatus && issues.length ? 'warn' : status;
  const fallbackSummary = finalStatus === 'pass'
    ? 'Verified — looks solid and matches your request.'
    : finalStatus === 'warn'
      ? `Found ${issues.length || 1} point${issues.length === 1 ? '' : 's'} worth double-checking.`
      : `Found ${issues.length || 1} issue${issues.length === 1 ? '' : 's'} that should be fixed before relying on this.`;

  return {
    status: finalStatus,
    brain,
    summary: summaryMatch?.[1]?.trim().slice(0, 260) || fallbackSummary,
    issues,
    checkedAt: now,
  };
}

export function buildFixPrompt(v: Verification): string {
  const list = v.issues.length ? v.issues.map((x, i) => `${i + 1}. ${x}`).join('\n') : v.summary;
  return `An independent review by ${v.brain.model} flagged these issues in your last reply:\n\n${list}\n\nVerify each issue against the real files, fix every genuine problem cleanly, and re-run any project checks.`;
}
