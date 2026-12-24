import { useEffect, useState } from 'react';
import { AlertTriangle, Check, CheckCircle2, Folder, MonitorPlay, Plus, ShieldAlert, Sparkles, Swords, Trash2, Trophy, XCircle } from 'lucide-react';
import { available, call, folder, go, isTrusted, load, modelName, provider, S, toast, tryCall, useStore, when } from './store.ts';
import { AgentPicker, BrainPicker, Danger, Diff, Dot, ModePicker, pickFolder } from './bits.tsx';
import { AskCard, Messages } from './Thread.tsx';
import type { Arena as ArenaType, Brain, FileDiff, Mode } from '../core/types.ts';

interface SlotDetail {
  slotId: string; sessionId: string; brain: Brain; sandboxCwd: string;
  status: 'running' | 'done' | 'error' | 'stopped';
  filesChanged: number; added: number; removed: number; ms?: number;
  check?: { command: string; passed: boolean; output: string };
  error?: string;
  changes: { path: string; how: string }[];
  deletions?: string[];
  skippedLarge?: { path: string; size: number }[];
  diffs: FileDiff[];
  previewFile: string | null;
  answer: string;
}

interface AdoptResponse {
  sessionId?: string;
  applied: number;
  conflicts: string[];
  deletions: string[];
  needsConfirm?: boolean;
}

export function ArenaView({ id }: { id?: string }) {
  const st = useStore(), b = st.boot!;
  if (id) return <ArenaLive id={id} />;
  const [text, setText] = useState('');
  const [cwd, setCwd] = useState(b.settings.defaultCwd || b.scratch);
  const [agentId, setAgent] = useState(b.settings.defaultAgent);
  const [mode, setMode] = useState<Mode>('edits');
  const [check, setCheck] = useState('');
  const [brains, setBrains] = useState<Brain[]>(() => [
    b.settings.defaultBrain.provider === 'auto' ? (available()[0] ?? { provider: 'claude-plan', model: 'opus' }) : b.settings.defaultBrain,
    available(b.settings.defaultBrain.provider)[0] ?? { provider: 'ollama', model: '' },
  ]);
  const [starting, setStarting] = useState(false);

  const trusted = isTrusted(cwd);
  const ready = text.trim() && trusted && brains.every(x => x.provider !== 'auto' && x.model) && new Set(brains.map(x => `${x.provider}:${x.model}`)).size === brains.length;

  const launch = async () => {
    setStarting(true);
    try {
      const a = await tryCall<ArenaType>('arena.start', { text, cwd, agentId, mode, check: check.trim() || undefined, brains });
      if (a) go({ name: 'arena', id: a.id });
    } finally { setStarting(false); }
  };

  return (
    <main className="home">
      <div className="bar" />
      <div className="scroll">
        <div className="center wide-center">
          <h1><Swords size={26} style={{ verticalAlign: '-4px', marginRight: 8 }} />Live Bake-Off</h1>
          <p className="lead">Give 2 to 4 different AIs the exact same goal. Each AI works in its own separate copy of your project folder, builds in parallel, runs optional checks, and shows a live working preview side-by-side. Click <b>Keep This Winner</b> when you see the one you love.</p>
          <p className="hint arena-note"><b>How isolation works:</b> Each AI gets its own workspace copy on disk (secret files, symlinks, and files over 8 MB are excluded; folder cap 4,000 files / 120 MB). This separates project files, not an OS/container sandbox—commands still follow APEX&apos;s approval rules on this computer.</p>

          <div className="composer">
            {!trusted && (
              <div className="trust">
                <p><b>Trust needed.</b> Trust “{folder(cwd)}” so Apex can create separate Bake-Off copies of it (secrets, symlinks, and node_modules are never copied).</p>
                <button onClick={() => void tryCall('trust', { cwd })}>Trust this folder</button>
              </div>
            )}
            <textarea autoFocus className="tall" aria-label="Bake-Off goal" placeholder="Describe what the competing AIs should build or fix (e.g. Build a modern Pomodoro timer app with sound alerts and daily stats)" value={text} onChange={e => setText(e.target.value)} />
            <div className="tools wrap">
              {brains.map((x, i) => (
                <span key={i} className="pair">
                  <BrainPicker value={x} allowAuto={false} onChange={n => setBrains(brains.map((o, k) => k === i ? n : o))} />
                  {brains.length > 2 && <button className="ghost" aria-label="Remove competitor" onClick={() => setBrains(brains.filter((_, k) => k !== i))}>×</button>}
                </span>
              ))}
              {brains.length < 4 && <button className="chip" onClick={() => setBrains([...brains, available(brains[0]?.provider)[brains.length - 1] ?? { provider: 'ollama', model: '' }])}><Plus size={13} />Add AI</button>}
            </div>
            <div className="tools wrap">
              <button className="chip" title={cwd} onClick={() => void pickFolder().then(c => c && setCwd(c))}><Folder size={13} />{folder(cwd)}</button>
              <AgentPicker value={agentId} onChange={setAgent} />
              <ModePicker value={mode === 'plan' ? 'edits' : mode} onChange={m => setMode(m === 'plan' ? 'edits' : m)} />
              <input className="arena-check" placeholder="Optional check command (e.g. npm test)" value={check} onChange={e => setCheck(e.target.value)} aria-label="Optional verification command" />
              <span className="grow" />
              <button className="primary" disabled={!ready || starting} onClick={() => void launch()}>{starting ? 'Preparing copies…' : 'Start Live Bake-Off'}</button>
            </div>
          </div>

          {!!b.arenas.length && (
            <section className="status">
              <h4>Recent Bake-Offs</h4>
              {b.arenas.slice(0, 8).map(a => (
                <div key={a.id} className="arena-row">
                  <button className="recent" onClick={() => go({ name: 'arena', id: a.id })}>
                    <Swords size={14} />
                    <b>{a.title}</b>
                    <span>{a.slots.length} AIs · {a.winnerSessionId ? 'Winner adopted' : a.slots.some(s => s.status === 'running') ? 'Building…' : 'Ready to pick'} · {when(a.updatedAt)}</span>
                  </button>
                  <button className="ghost" aria-label="Delete Bake-Off" title="Delete Bake-Off" onClick={() => void tryCall('arena.remove', { id: a.id })}><Trash2 size={13} /></button>
                </div>
              ))}
            </section>
          )}
        </div>
      </div>
    </main>
  );
}

function ArenaLive({ id }: { id: string }) {
  const st = useStore(), b = st.boot!, arena = b.arenas.find(a => a.id === id);
  const [details, setDetails] = useState<{ arena: ArenaType; slots: SlotDetail[] } | null>(null);
  const [tabs, setTabs] = useState<Record<string, 'preview' | 'chat' | 'diffs'>>({});
  const [adopting, setAdopting] = useState<string | null>(null);
  const [confirmAdopt, setConfirmAdopt] = useState<{ sessionId: string; model: string; conflicts: string[]; deletions: string[] } | null>(null);

  const running = arena?.slots.some(s => s.status === 'running') ?? false;
  const sig = arena ? arena.slots.map(s => `${s.status}:${s.filesChanged}:${s.check?.passed}`).join('|') : '';

  useEffect(() => {
    if (!arena) return;
    for (const sl of arena.slots) if (!S.open.has(sl.sessionId)) void load(sl.sessionId);
    void call<{ arena: ArenaType; slots: SlotDetail[] }>('arena.details', { id }).then(d => {
      setDetails(d);
      setTabs(prev => {
        const next = { ...prev };
        for (const sl of d.slots) {
          if (!next[sl.slotId]) next[sl.slotId] = sl.status === 'done' && sl.previewFile ? 'preview' : 'chat';
          else if (sl.status === 'done' && sl.previewFile && prev[sl.slotId] === 'chat' && !running) next[sl.slotId] = 'preview';
        }
        return next;
      });
    }, () => {});
  }, [id, sig, running]);

  if (!arena) return <main className="home"><div className="center"><p className="empty">That Live Bake-Off no longer exists.</p><button onClick={() => go({ name: 'arena' })}>Back to Live Bake-Off</button></div></main>;

  const adopt = async (sessionId: string, modelLabel: string, force = false) => {
    setAdopting(sessionId);
    try {
      const r = await tryCall<AdoptResponse>('arena.adopt', { id: arena.id, sessionId, force });
      if (!r) return;
      if (r.needsConfirm) {
        setConfirmAdopt({ sessionId, model: modelLabel, conflicts: r.conflicts, deletions: r.deletions });
        return;
      }
      setConfirmAdopt(null);
      if (r.sessionId) {
        toast(`Applied winning build (${r.applied} file${r.applied === 1 ? '' : 's'}) with Undo safety backup.`);
        go({ name: 'session', id: r.sessionId });
      }
    } finally { setAdopting(null); }
  };

  const combine = async () => {
    const brain = b.settings.defaultBrain.provider === 'auto' ? (available()[0] ?? arena.slots[0].brain) : b.settings.defaultBrain;
    const sid = await tryCall<string>('arena.synthesize', { id: arena.id, brain });
    if (sid) { toast('Combining the best parts into your project…'); go({ name: 'session', id: sid }); }
  };

  const slots: SlotDetail[] = details?.slots ?? arena.slots.map(sl => ({ ...sl, changes: [], deletions: [], diffs: [], previewFile: null, answer: '' }));

  return (
    <main className="thread">
      <header className="bar">
        <div className="where">
          <Swords size={15} />
          <b title={arena.prompt}>{arena.title}</b>
          <span>{folder(arena.sourceCwd)} · {arena.slots.length} separate workspace copies</span>
        </div>
        <nav>
          {!running && <button className="chip" onClick={() => void combine()}><Sparkles size={13} />Combine best parts</button>}
          <Danger run={() => void tryCall('arena.remove', { id: arena.id }).then(() => go({ name: 'arena' }))}>Delete</Danger>
        </nav>
      </header>

      {(!!arena.skippedLarge?.length || !!arena.skippedSecrets || !!arena.skippedSymlinks) && (
        <div className="arena-banner">
          <AlertTriangle size={14} className="warn" />
          <span>
            Workspace copy exclusions:
            {arena.skippedSecrets ? ` ${arena.skippedSecrets} secret file${arena.skippedSecrets === 1 ? '' : 's'} kept private` : ''}
            {arena.skippedSymlinks ? `${arena.skippedSecrets ? ' ·' : ''} ${arena.skippedSymlinks} symlink${arena.skippedSymlinks === 1 ? '' : 's'} skipped` : ''}
            {arena.skippedLarge?.length ? `${arena.skippedSecrets || arena.skippedSymlinks ? ' ·' : ''} ${arena.skippedLarge.length} large file${arena.skippedLarge.length === 1 ? '' : 's'} (>8 MB) not copied (${arena.skippedLarge.slice(0, 3).map(x => x.path).join(', ')}${arena.skippedLarge.length > 3 ? '…' : ''})` : ''}
          </span>
        </div>
      )}

      {confirmAdopt && (
        <div className="arena-confirm card bad">
          <b><ShieldAlert size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Review before applying {confirmAdopt.model}</b>
          {!!confirmAdopt.conflicts.length && (
            <p><b>Changed in your real folder since the Bake-Off started:</b> <span className="mono">{confirmAdopt.conflicts.join(', ')}</span>. Applying this winner will overwrite those edits (an Undo backup will still be saved).</p>
          )}
          {!!confirmAdopt.deletions.length && (
            <p><b>Files this winner will delete from your project:</b> <span className="mono">{confirmAdopt.deletions.join(', ')}</span>.</p>
          )}
          <div className="acts">
            <button className="danger" disabled={!!adopting} onClick={() => void adopt(confirmAdopt.sessionId, confirmAdopt.model, true)}>Apply anyway (with Undo backup)</button>
            <button className="ghost" onClick={() => setConfirmAdopt(null)}>Cancel</button>
          </div>
        </div>
      )}

      <div className="arena-grid" style={{ gridTemplateColumns: `repeat(${Math.min(slots.length, 3)}, minmax(320px, 1fr))` }}>
        {slots.map(sl => {
          const tab = tabs[sl.slotId] ?? (sl.previewFile && sl.status === 'done' ? 'preview' : 'chat');
          const won = arena.winnerSessionId === sl.sessionId;
          const asks = b.asks.filter(a => a.sessionId === sl.sessionId);
          const delCount = sl.deletions?.length ?? sl.changes.filter(c => c.how === 'deleted').length;
          return (
            <section key={sl.slotId} className={`arena-card ${won ? 'winner' : ''}`}>
              <header className="arena-head">
                <div className="arena-who">
                  <Dot id={sl.brain.provider} />
                  <div>
                    <b>{modelName(sl.brain)}</b>
                    <small>{provider(sl.brain.provider)?.name ?? sl.brain.provider}{sl.ms ? ` · ${(sl.ms / 1000).toFixed(1)}s` : ''}</small>
                  </div>
                </div>
                <div className="arena-badges">
                  {sl.status === 'running' && <span className="pill working"><i className="spin" />Building</span>}
                  {sl.status === 'done' && <span className="pill good"><Check size={12} />Done</span>}
                  {sl.status === 'error' && <span className="pill bad">Error</span>}
                  {sl.status === 'stopped' && <span className="pill warn">Stopped</span>}
                  {sl.filesChanged > 0 && <span className="pill">{sl.filesChanged} file{sl.filesChanged === 1 ? '' : 's'} <b className="add">+{sl.added}</b> <b className="del">−{sl.removed}</b></span>}
                  {delCount > 0 && <span className="pill bad">{delCount} file{delCount === 1 ? '' : 's'} deleted</span>}
                  {sl.check && (
                    <span className={`pill ${sl.check.passed ? 'good' : 'bad'}`} title={sl.check.output || sl.check.command}>
                      {sl.check.passed ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                      {sl.check.passed ? 'Check passed' : 'Check failed'}
                    </span>
                  )}
                </div>
              </header>

              <div className="arena-tabs">
                <div className="seg">
                  <button className={tab === 'preview' ? 'on' : ''} disabled={!sl.previewFile} onClick={() => setTabs({ ...tabs, [sl.slotId]: 'preview' })}><MonitorPlay size={12} /> Live Preview</button>
                  <button className={tab === 'chat' ? 'on' : ''} onClick={() => setTabs({ ...tabs, [sl.slotId]: 'chat' })}>Progress</button>
                  <button className={tab === 'diffs' ? 'on' : ''} onClick={() => setTabs({ ...tabs, [sl.slotId]: 'diffs' })}>Changes ({sl.filesChanged})</button>
                </div>
                <span className="grow" />
                {won ? (
                  <span className="pill good"><Trophy size={12} />Adopted Winner</span>
                ) : (
                  <button className="primary" disabled={sl.status === 'running' || !!adopting} onClick={() => void adopt(sl.sessionId, modelName(sl.brain))}>
                    <Trophy size={13} />{adopting === sl.sessionId ? 'Applying…' : 'Keep This Winner'}
                  </button>
                )}
              </div>

              <div className="arena-body">
                {tab === 'preview' && sl.previewFile ? (
                  <iframe
                    className="arena-frame"
                    src={`apex-preview://${sl.sessionId}/${sl.previewFile.split('/').map(encodeURIComponent).join('/')}`}
                    title={`${modelName(sl.brain)} preview`}
                    sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-modals"
                    allow="fullscreen; gamepad; autoplay"
                  />
                ) : tab === 'diffs' ? (
                  <div className="arena-diffs">
                    {!!sl.changes.length && (
                      <ul className="timeline-files" style={{ marginBottom: 10 }}>
                        {sl.changes.map(c => (
                          <li key={c.path}><em className={c.how === 'added' ? 'good' : c.how === 'deleted' ? 'bad' : ''}>{c.how}</em> <span className="mono">{c.path}</span></li>
                        ))}
                      </ul>
                    )}
                    {sl.diffs.length ? sl.diffs.map(d => <Diff key={d.path} d={d} />) : !sl.changes.length && <p className="empty">No file changes recorded yet.</p>}
                  </div>
                ) : (
                  <div className="arena-chat">
                    <Messages id={sl.sessionId} />
                    {asks.map(a => <AskCard key={a.id} a={a} />)}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
