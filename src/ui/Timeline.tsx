import { useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Eye, GitBranch, History, RotateCw, ShieldAlert, Undo2, X } from 'lucide-react';
import { bump, go, modelName, S, toast, tryCall, when } from './store.ts';
import { Dot } from './bits.tsx';
import type { Message, Session } from '../core/types.ts';

/** Visual Time Machine: clickable milestone history with zero-risk live snapshot previews. */
export function Timeline({ s }: { s: Session }) {
  const milestones = s.messages.filter(m => m.role === 'assistant' && m.snap);
  const [picked, setPicked] = useState<string | null>(null);
  if (!milestones.length) return null;

  const active = milestones.find(m => m.id === picked) ?? null;

  const previewMoment = async (m: Message, idx: number) => {
    const snapId = m.snap!.after;
    const files = await tryCall<string[]>('checkpoint.files', { id: s.id, snapId });
    if (!files?.length) return toast('No files captured in this snapshot.', 'bad');
    const entry = files.find(f => f.toLowerCase() === 'index.html')
      ?? files.find(f => /\.html?$/i.test(f))
      ?? files.find(f => /\.(svg|png|md)$/i.test(f))
      ?? files[0];
    S.snapPreview = { sessionId: s.id, snapId, label: `Step #${idx + 1} (${modelName(m.brain!)})`, file: entry };
    S.panel = 'preview';
    bump();
  };

  const restore = async (m: Message) => {
    const r = await tryCall<{ done: number; conflicts: string[] }>('session.undo', { id: s.id, message: m.id, force: false });
    if (!r) return;
    if (r.conflicts.length) {
      toast(`Later edits exist on ${r.conflicts.join(', ')}. Use the Undo card in the thread to force restore.`, 'bad');
    } else {
      toast(`${r.done} file${r.done === 1 ? '' : 's'} restored.`);
    }
  };

  const branchHere = async (m: Message) => {
    const r = await tryCall<{ id: string }>('session.branch', { id: s.id, message: m.id });
    if (r) { go({ name: 'session', id: r.id }); toast('Branched a copy from this milestone.'); }
  };

  const openJump = (m: Message) => {
    setPicked(picked === m.id ? null : m.id);
    S.find = m.id;
    bump();
  };

  return (
    <div className="timeline">
      <div className="timeline-track">
        <span className="timeline-label"><History size={13} />Time Machine</span>
        {milestones.map((m, idx) => (
          <button
            key={m.id}
            className={`mile ${picked === m.id ? 'on' : ''} ${m.snap?.undone ? 'undone' : ''}`}
            title={m.snap?.summary ?? `${m.snap!.files} files changed`}
            onClick={() => openJump(m)}
          >
            <Dot id={m.brain?.provider ?? ''} />
            <b>#{idx + 1}</b>
            <span>{m.snap?.files} file{m.snap?.files === 1 ? '' : 's'}</span>
            {m.verification?.status === 'pass' && <CheckCircle2 size={11} className="good" />}
            {m.verification?.status === 'fail' && <ShieldAlert size={11} className="bad" />}
            {m.verification?.status === 'warn' && <ShieldAlert size={11} className="warn" />}
            {m.verification?.status === 'inconclusive' && <AlertCircle size={11} className="warn" />}
          </button>
        ))}
      </div>

      {active && (
        <div className="timeline-card">
          <div className="timeline-meta">
            <div>
              <b>{active.snap!.summary || `${active.snap!.files} file${active.snap!.files === 1 ? '' : 's'} changed`}</b>
              <small><Clock size={11} style={{ verticalAlign: '-1px', marginRight: 4 }} />{when(active.at)} · {modelName(active.brain!)}{active.snap!.undone ? ' · Currently undone' : ''}</small>
            </div>
            <div className="acts">
              <button className="chip" onClick={() => void previewMoment(active, milestones.indexOf(active))}><Eye size={13} />Preview this moment</button>
              <button className="chip" onClick={() => void restore(active)}>{active.snap!.undone ? <RotateCw size={12} /> : <Undo2 size={12} />}{active.snap!.undone ? 'Bring back' : 'Undo this step'}</button>
              <button className="chip" onClick={() => void branchHere(active)}><GitBranch size={12} />Branch from here</button>
              <button className="ghost" aria-label="Close milestone" onClick={() => setPicked(null)}><X size={14} /></button>
            </div>
          </div>
          {!!active.snap!.list?.length && (
            <ul className="timeline-files">
              {active.snap!.list.slice(0, 10).map(c => (
                <li key={c.path}><em className={c.how === 'added' ? 'good' : c.how === 'deleted' ? 'bad' : ''}>{c.how}</em> <span className="mono">{c.path}</span></li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
