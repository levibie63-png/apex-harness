// Plain-English Builder View translator: turns raw tool calls and checkpoints into
// jargon-free descriptions that anyone can understand at a glance. Pure JS (safe in Node and UI).
import type { ToolPart } from './types.ts';

export interface PlainTool {
  headline: string;
  detail?: string;
  tone: 'neutral' | 'good' | 'warn' | 'bad';
}

const baseOf = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '').split('/').at(-1) || p;
const fileName = (p: unknown) => {
  const s = String(p ?? '').trim();
  return s ? baseOf(s) : 'a file';
};

export function describeTool(t: ToolPart): PlainTool {
  const input = (t.input ?? {}) as Record<string, unknown>;
  const tone: PlainTool['tone'] = t.status === 'done' ? 'good' : t.status === 'denied' ? 'warn' : t.status === 'error' ? 'bad' : 'neutral';
  const name = t.name.toLowerCase();

  if (/^(read_file|read)$/.test(name)) {
    return { headline: `Read ${fileName(input.path ?? input.file_path ?? t.title)}`, tone };
  }
  if (/^(list_files|glob|ls)$/.test(name)) {
    return { headline: input.pattern ? `Looked for files matching ${input.pattern}` : `Checked files in ${input.path || 'your project'}`, tone };
  }
  if (/^(search|grep)$/.test(name)) {
    return { headline: `Searched your project for “${String(input.text ?? input.pattern ?? '').slice(0, 60)}”`, tone };
  }
  if (/^(write_file|write)$/.test(name)) {
    const d = t.diffs?.[0];
    const isNew = d && d.removed === 0;
    return {
      headline: `${isNew ? 'Created' : 'Saved'} ${fileName(input.path ?? input.file_path ?? d?.path)}`,
      detail: d ? `${d.added} line${d.added === 1 ? '' : 's'} written` : undefined,
      tone,
    };
  }
  if (/^(edit_file|edit|multiedit|filechange)$/.test(name)) {
    const files = t.diffs?.map(d => fileName(d.path)) ?? [fileName(input.path ?? input.file_path)];
    const added = t.diffs?.reduce((n, d) => n + d.added, 0) ?? 0;
    const removed = t.diffs?.reduce((n, d) => n + d.removed, 0) ?? 0;
    return {
      headline: `Updated ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` (+${files.length - 3} more)` : ''}`,
      detail: added || removed ? `+${added} added, ${removed} removed` : undefined,
      tone,
    };
  }
  if (name === 'move_file') {
    return { headline: `Moved ${fileName(input.from)} to ${fileName(input.to)}`, tone };
  }
  if (name === 'delete_file') {
    return { headline: `Deleted ${fileName(input.path)}`, tone };
  }
  if (/^(run_command|command|bash|powershell)$/.test(name)) {
    const cmd = String(input.command ?? t.title).trim();
    if (/\b(test|pytest|vitest|jest|cargo test|go test)\b/i.test(cmd)) {
      return { headline: t.status === 'done' ? 'Ran project tests — Passed' : t.status === 'error' ? 'Ran project tests — Found failures' : 'Running project tests…', detail: cmd.slice(0, 100), tone };
    }
    if (/\b(build|compile|tsc|vite|webpack|cargo build)\b/i.test(cmd)) {
      return { headline: t.status === 'done' ? 'Built the project — Ready' : t.status === 'error' ? 'Project build ran into an error' : 'Building the project…', detail: cmd.slice(0, 100), tone };
    }
    if (/\b(npm|pnpm|yarn|pip)\s+install\b/i.test(cmd)) {
      return { headline: t.status === 'done' ? 'Installed project packages' : 'Installing project packages…', detail: cmd.slice(0, 100), tone };
    }
    return { headline: t.status === 'running' ? 'Running a step on your computer…' : 'Ran a command in your project', detail: cmd.slice(0, 100), tone };
  }
  if (/^(web_search|web search|websearch)$/.test(name)) {
    return { headline: `Searched the web for “${String(input.query ?? t.title).slice(0, 70)}”`, tone };
  }
  if (/^(read_web_page|webfetch)$/.test(name)) {
    return { headline: `Read web page ${String(input.url ?? t.title).slice(0, 70)}`, tone };
  }
  if (name === 'ask_helper') {
    return { headline: `Asked a ${input.agent ? `${input.agent} ` : ''}helper to check: ${String(input.task ?? '').slice(0, 70)}`, tone };
  }
  if (name === 'use_skill') {
    return { headline: `Opened the “${input.name}” guide`, tone };
  }
  if (name === 'recall') {
    return { headline: `Checked saved memory for “${String(input.about ?? '').slice(0, 50)}”`, tone };
  }
  if (name === 'remember') {
    return { headline: `Saved a note to memory`, detail: String(input.fact ?? '').slice(0, 100), tone };
  }
  if (name === 'start_process') {
    return { headline: `Started a background server`, detail: String(input.command ?? '').slice(0, 80), tone };
  }
  return { headline: t.title.slice(0, 100), tone };
}

export function summarizeChanges(changes: { path: string; how: 'added' | 'changed' | 'deleted' }[]): string {
  if (!changes.length) return 'No files changed';
  const added = changes.filter(c => c.how === 'added');
  const changed = changes.filter(c => c.how === 'changed');
  const deleted = changes.filter(c => c.how === 'deleted');
  const parts: string[] = [];
  if (added.length) parts.push(`created ${added.length} file${added.length === 1 ? '' : 's'}`);
  if (changed.length) parts.push(`updated ${changed.length} file${changed.length === 1 ? '' : 's'}`);
  if (deleted.length) parts.push(`removed ${deleted.length} file${deleted.length === 1 ? '' : 's'}`);
  const names = changes.slice(0, 3).map(c => baseOf(c.path)).join(', ');
  const more = changes.length > 3 ? ` +${changes.length - 3} more` : '';
  const lead = parts.join(', ');
  return `${lead[0].toUpperCase()}${lead.slice(1)} (${names}${more})`;
}
