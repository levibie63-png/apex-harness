import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowDown, Download, ExternalLink, FileDiff as FD, FileText, FolderOpen, GitBranch, Globe, MonitorPlay, PenLine, RotateCcw, RotateCw, ShieldAlert, ShieldCheck, Sparkles, TerminalSquare, Files, Undo2, Volume2, VolumeX, Wrench, X } from 'lucide-react';
import { available, brainColor, bump, call, folder, go, hush, load, modelName, provider, S, save, short, speak, toast, tryCall, useStore, when, type PanelName } from './store.ts';
import { BrainPicker, CopyButton, Diff, Dot, Markdown, Pop } from './bits.tsx'; import { Composer } from './Composer.tsx'; import { Timeline } from './Timeline.tsx';
import { describeTool } from '../core/plain.ts';
import type { Brain, Decision, FileDiff, Message, Part, PendingAsk, Session, ToolPart } from '../core/types.ts';

const textOf = (m: Message) => m.parts.filter(p => p.type === 'text').map(p => p.text).join('\n\n');
function Tool({ t, cwd, builder }: { t: ToolPart; cwd: string; builder: boolean }) {
  const has = t.output || t.diffs?.length, word = { running: 'working', done: '', error: 'failed', denied: 'not allowed' }[t.status];
  if (builder) {
    const plain = describeTool(t);
    const head = <><i className={`tick ${t.status}`} /><span className="plain-title">{plain.headline}</span>{plain.detail && <small className="plain-sub">{plain.detail}</small>}{word && <em>{word}</em>}</>;
    return has ? <details className="tool plain-tool"><summary>{head}</summary><div className="plain-tech"><small className="hint">Technical details</small>{t.diffs?.map((d, i) => <Diff key={i} d={d} open={false} />)}{t.output && !t.diffs?.length && <pre className="out">{t.output}</pre>}</div></details> : <div className="tool plain-tool"><div className="row">{head}</div></div>;
  }
  const head = <><i className={`tick ${t.status}`} /><span className={t.kind === 'command' ? 'mono' : ''} title={t.title}>{short(t.title, cwd)}</span>{t.diffs?.map((d, i) => <small key={i}><b className="add">+{d.added}</b> <b className="del">−{d.removed}</b></small>)}{word && <em>{word}</em>}</>;
  return has ? <details className="tool"><summary>{head}</summary>{t.diffs?.map((d, i) => <Diff key={i} d={d} />)}{t.output && !t.diffs?.length && <pre className="out">{t.output}</pre>}</details> : <div className="tool"><div className="row">{head}</div></div>;
}
function VerifyBadge({ s, m }: { s: Session; m: Message }) {
  const v = m.verification;
  if (!v) return null;
  if (v.status === 'checking') {
    return <div className="verify checking"><i className="spin" /><span><b>Rival Verification:</b> {modelName(v.brain)} is independently checking this work…</span></div>;
  }
  const good = v.status === 'pass';
  const inconclusive = v.status === 'inconclusive';
  const selfCheck = v.independent === false;
  const heading = good
    ? (selfCheck ? `Self-checked by ${modelName(v.brain)} (same provider)` : `Verified by ${modelName(v.brain)}`)
    : inconclusive
      ? `Verification inconclusive (${modelName(v.brain)})`
      : v.status === 'warn'
        ? (v.issues.length ? `${v.issues.length} warning${v.issues.length === 1 ? '' : 's'} from ${modelName(v.brain)}` : `Double-check suggested by ${modelName(v.brain)}`)
        : `${v.issues.length || 1} issue${v.issues.length === 1 ? '' : 's'} flagged by ${modelName(v.brain)}`;
  return (
    <details className={`verify ${v.status}`} open={!good}>
      <summary>
        {good ? <ShieldCheck size={14} className="good" /> : inconclusive ? <AlertCircle size={14} className="warn" /> : <ShieldAlert size={14} className={v.status === 'fail' ? 'bad' : 'warn'} />}
        <b>{heading}</b>
        <span>{v.summary}</span>
      </summary>
      <div className="verify-body">
        {!!v.issues.length && <ul>{v.issues.map((x, i) => <li key={i}>{x}</li>)}</ul>}
        {good && <p className="hint">{selfCheck ? 'No second provider was configured, so the same provider checked its own work. Connect a second provider in Settings for independent cross-checking.' : 'Automated second-opinion check — helpful for catching mistakes, not a guarantee of correctness or security.'}</p>}
        <div className="acts">
          {!good && (!inconclusive || v.issues.length > 0) && (
            <button className="primary" onClick={() => void tryCall('verify.fix', { id: s.id, message: m.id })}><Wrench size={13} />Send back to fix</button>
          )}
          <button className={inconclusive ? 'primary' : 'ghost'} onClick={() => void tryCall('verify.run', { id: s.id, message: m.id })}><RotateCw size={13} />{inconclusive ? 'Run verification again' : 'Re-verify'}</button>
        </div>
      </div>
    </details>
  );
}
const Image = ({ sid, p }: { sid: string; p: Extract<Part, { type: 'image' }> }) => { const [src, set] = useState(''); useEffect(() => { void call<string>('image', { id: sid, path: p.path }).then(set, () => {}); }, [p.path]); return src ? <img className="shot" src={src} alt="Attached image" /> : null; };
function ErrorCard({ s, m }: { s: Session; m: Message }) {
  const e = m.error!, from = m.brain!.provider, others = e.code === 'limit' || e.code === 'credit' || e.code === 'auth' ? available(from) : [], name = provider(from)?.name ?? from; if (e.code === 'stopped') return <p className="hint">Stopped. {s.flowAt && s.messages.at(-1) === m && <button className="link" onClick={() => void tryCall('session.retry', { id: s.id })}>Go on with the flow</button>}</p>;
  const retry = (brain?: Brain) => void tryCall('session.retry', { id: s.id, brain });
  return <div className="card bad"><b>{e.code === 'limit' ? `${name} is out${e.resetsAt ? ` until ${when(e.resetsAt)}` : ' for now'}` : e.code === 'auth' ? `${name} needs you to sign in` : e.code === 'missing' ? `${name} is not installed` : e.code === 'guard' ? 'Kept you off a paid model' : 'That did not finish'}</b><p>{e.message}</p>
    <div className="acts">{others.map(b => <button key={b.provider} onClick={() => retry(b)}><Dot id={b.provider} />Continue with {modelName(b)}</button>)}<button className="ghost" onClick={() => retry()}><RotateCcw size={14} />{s.flowAt ? 'Go on from this step' : 'Try again'}</button></div></div>;
}
const branch = (s: Session, m: Message) => void tryCall<{ id: string; text: string }>('session.branch', { id: s.id, message: m.id }).then(r => { if (r) { if (r.text) S.drafts.set(r.id, r.text); go({ name: 'session', id: r.id }); toast(r.text ? 'This is a copy that starts before your message. Change it and send.' : 'This is a copy. The original thread stays as it was.'); } });
/** The files one reply touched, with a way back. */
function Undo({ s, m }: { s: Session; m: Message }) {
  const [list, set] = useState<{ path: string; how: string }[] | null>(null), [clash, setClash] = useState<string[]>([]), x = m.snap!, act = (force = false) => void tryCall<{ done: number; conflicts: string[] }>('session.undo', { id: s.id, message: m.id, force }).then(r => { if (!r) return; setClash(r.conflicts); if (!r.conflicts.length) toast(`${r.done} file${r.done === 1 ? '' : 's'} put back.`); });
  return <div className={`snap ${x.undone ? 'off' : ''}`}><button className="link" onClick={() => list ? set(null) : void tryCall<{ path: string; how: string }[]>('session.changed', { id: s.id, message: m.id }).then(l => l && set(l))}>{x.files} file{x.files === 1 ? '' : 's'} changed</button><button className="chip" onClick={() => act()}>{x.undone ? <RotateCw size={12} /> : <Undo2 size={12} />}{x.undone ? 'Bring back' : 'Undo'}</button>{x.undone && <span className="hint">Undone</span>}
    {list && <ul>{list.map(c => <li key={c.path}><em className={{ added: 'good', deleted: 'bad' }[c.how] ?? ''}>{c.how}</em> <span className="mono">{c.path}</span></li>)}</ul>}
    {!!clash.length && <div className="card bad"><b>These files changed again since then</b><p>{clash.join(', ')}. Putting the old version back would lose those later changes.</p><div className="acts"><button className="danger" onClick={() => act(true)}>Put the old version back anyway</button><button className="ghost" onClick={() => setClash([])}>Leave them</button></div></div>}</div>;
}
const Turn = memo(function Turn({ s, m, prev, live }: { s: Session; m: Message; prev?: string; live: boolean; v: number }) {
  const set = S.boot!.settings;
  if (m.step) return <article className="turn step" data-mid={m.id}><details><summary><b>{m.step.label}</b>{m.step.n && <span>step {m.step.n} of {m.step.of}</span>}</summary><p>{textOf(m)}</p></details></article>;
  if (m.role === 'user') return <article className="turn user" data-mid={m.id}><div className="tail"><button className="ghost" title="Change this message in a copy of the thread" aria-label="Change this message" onClick={() => branch(s, m)}><PenLine size={13} /></button><CopyButton text={textOf(m)} />{set.showTime && <span>{when(m.at)}</span>}</div><div className="bubble">{m.parts.map((p, i) => p.type === 'text' ? p.text && <p key={i}>{p.text}</p> : p.type === 'image' ? <Image key={i} sid={s.id} p={p} /> : p.type === 'file' ? <span key={i} className="filechip"><FileText size={14} />{p.name}<small>{p.size > 1e6 ? `${(p.size / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(p.size / 1000))} KB`}</small></span> : null)}</div></article>;
  const c = brainColor(m.brain?.provider), switched = prev && prev !== m.brain?.provider, builder = set.viewMode === 'builder';
  return <article className={`turn ai c-${c} ${switched ? `from-${brainColor(prev)}` : ''}`} data-mid={m.id}><i className={`knot ${live ? 'live' : ''}`} />
    <header><b>{modelName(m.brain!)}</b><span>{provider(m.brain!.provider)?.name}</span>{m.routed && <em className="routed-pill" title={m.routed.reason}><Sparkles size={11} />Auto-Pilot{m.routed.savedQuota ? ' · Quota saved' : ''}</em>}{set.showTime && <span>{when(m.at)}</span>}</header>
    {m.routed && builder && <p className="hint routed-note">{m.routed.reason}</p>}
    {m.parts.map((p, i) => p.type === 'text' ? <Markdown key={i} text={p.text} /> : p.type === 'thinking' ? set.showThinking && !builder && <details key={i} className="think"><summary>{live && i === m.parts.length - 1 ? 'Thinking…' : 'Thought about it'}</summary><p>{p.text}</p></details> : p.type === 'tool' ? <Tool key={p.id} t={p} cwd={s.cwd} builder={builder} /> : p.type === 'notice' ? <p key={i} className={`hint ${p.tone}`}>{p.text}</p> : null)}
    {live && !m.parts.length && <p className="hint pulse">Waiting for {modelName(m.brain!)}…</p>}{m.error && <ErrorCard s={s} m={m} />}
    {!live && m.verification && <VerifyBadge s={s} m={m} />}
    {!live && m.snap && <Undo s={s} m={m} />}
    {!live && <footer><CopyButton text={textOf(m)} /><button className="ghost" title="Verify this reply with a second independent AI" aria-label="Verify with rival AI" onClick={() => void tryCall('verify.run', { id: s.id, message: m.id })}><ShieldCheck size={14} /></button><button className="ghost" title={S.speaking === m.id ? 'Stop reading' : 'Read aloud'} aria-label={S.speaking === m.id ? 'Stop reading' : 'Read aloud'} onClick={() => S.speaking === m.id ? hush() : speak(m)}>{S.speaking === m.id ? <VolumeX size={14} /> : <Volume2 size={14} />}</button><button className="ghost" title="Go another way from here, in a copy" aria-label="Go another way from here" onClick={() => branch(s, m)}><GitBranch size={14} /></button>{set.showUsage && m.usage && <span title={`${m.usage.cached ?? 0} of these were cached`}>{(m.usage.input + m.usage.output).toLocaleString()} tokens</span>}{set.showUsage && m.ms && <span>{(m.ms / 1000).toFixed(1)}s</span>}</footer>}
  </article>;
});
export function AskCard({ a }: { a: PendingAsk }) {
  const [why, setWhy] = useState(''), [ans, setAns] = useState<Record<string, string[]>>({}), [other, setOther] = useState<Record<string, string>>({}), shown = useRef(performance.now());
  // Cards can follow each other in the same spot, so a double-click must not answer one you have not seen.
  const say = (decision: Decision) => { if (performance.now() - shown.current > 500) void tryCall('answer', { id: a.id, decision }); };
  if (a.questions) return <div className="ask"><div className="ask-head"><b>A question for you</b></div>{a.questions.map(q => <fieldset key={q.id}><legend>{q.question}</legend><div className="opts">{q.options.map(o => <button key={o.label} className={ans[q.id]?.includes(o.label) ? 'on' : ''} onClick={() => setAns({ ...ans, [q.id]: q.multi ? (ans[q.id]?.includes(o.label) ? ans[q.id].filter(x => x !== o.label) : [...(ans[q.id] ?? []), o.label]) : [o.label] })}><b>{o.label}</b>{o.description && <small>{o.description}</small>}</button>)}</div><input placeholder="Or write your own answer" value={other[q.id] ?? ''} onChange={e => setOther({ ...other, [q.id]: e.target.value })} /></fieldset>)}
    <div className="acts"><button className="primary" disabled={!a.questions.every(q => ans[q.id]?.length || other[q.id]?.trim())} onClick={() => say({ allow: true, answers: Object.fromEntries(a.questions!.map(q => [q.id, other[q.id]?.trim() ? [other[q.id].trim()] : ans[q.id] ?? []])) })}>Send answer</button><button className="ghost" onClick={() => say({ allow: false })}>Skip</button></div></div>;
  const what = { command: 'Run this command?', edit: 'Make this change?', fetch: 'Open this page?', read: 'Read this?', desktop: 'Take over your mouse and keyboard?', mcp: 'Use this tool?', other: 'Allow this?' }[a.kind];
  return <div className="ask" role="alertdialog" aria-label={what}><div className="ask-head"><b>{what}</b><span>{a.reason}</span></div>
    {a.command ? <pre className="cmd">{a.command}</pre> : <p className="path">{a.url ?? short(a.title, S.open.get(a.sessionId)?.cwd ?? '\0')}</p>}{a.diffs?.map((d, i) => <Diff key={i} d={d} />)}{a.detail && a.detail !== a.command && <pre className="out">{a.detail}</pre>}
    <div className="acts"><button className="primary" onClick={() => say({ allow: true })}>Allow</button>{a.canAlways && <button onClick={() => say({ allow: true, always: true })}>{a.kind === 'edit' ? 'Allow edits for this session' : a.kind === 'command' ? 'Always allow this exact command here' : 'Allow for this session'}</button>}<input placeholder="Decline, and say what to do instead" value={why} onChange={e => setWhy(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') say({ allow: false, reason: why || undefined }); }} /><button className="danger" onClick={() => say({ allow: false, reason: why || undefined })}>Decline</button></div></div>;
}
export function Messages({ id }: { id: string }) {
  const st = useStore(), s = st.open.get(id), box = useRef<HTMLDivElement>(null), stick = useRef(true), top = useRef(0), rope = useRef<HTMLDivElement>(null), [away, setAway] = useState(false), running = st.boot!.sessions.find(x => x.id === id)?.running ?? false;
  const size = s?.messages.reduce((n, m) => n + m.parts.length + m.parts.reduce((k, p) => k + ('text' in p ? p.text?.length ?? 0 : 0), 0), 0) ?? 0;
  const follow = () => { if (stick.current && box.current) box.current.scrollTop = box.current.scrollHeight; }, sent = s?.messages.filter(m => m.role === 'user').length ?? 0;
  useLayoutEffect(() => { stick.current = true; follow(); }, [sent, id]); useLayoutEffect(follow, [size, running]);
  useEffect(() => { if (!rope.current) return; const o = new ResizeObserver(follow); o.observe(rope.current); o.observe(box.current!); return () => o.disconnect(); }, [id, !s]); // pictures and cards change the height late
  // A word picked from the finder scrolls its message into the middle of the thread, once.
  useEffect(() => {
    const mid = S.find; if (!mid || !s || !box.current) return;
    const el = box.current.querySelector(`[data-mid="${CSS.escape(mid)}"]`);
    if (el) { stick.current = false; const h = el.getBoundingClientRect().height, room = box.current.clientHeight; el.scrollIntoView({ block: h > room * 0.75 ? 'start' : 'center' }); S.find = ''; bump(); }
    else if (s.messages.some(m => m.id === mid)) { S.find = ''; bump(); }
  }, [st.find, s]);
  if (!s) return <div className="messages" />; let prev: string | undefined;
  return <div className="messages" ref={box} onScroll={e => { const b = e.currentTarget, near = b.scrollHeight - b.scrollTop - b.clientHeight < 80; if (near) stick.current = true; else if (b.scrollTop < top.current - 2) stick.current = false; top.current = b.scrollTop; setAway(!near); }}><div className="rope" ref={rope}>{s.messages.map((m, i) => { const p = prev; if (m.brain) prev = m.brain.provider; const last = i === s.messages.length - 1; return <Turn key={m.id} s={s} m={m} prev={p} live={running && last && m.role === 'assistant'} v={last ? size : m.parts.length + (m.error ? 1 : 0) + (m.ms ?? 0) + (m.verification ? m.verification.checkedAt + m.verification.status.length : 0) + (S.boot!.settings.viewMode === 'builder' ? 1 : 0)} />; })}</div>
    {away && <button className="down" aria-label="Go to the latest message" onClick={() => { stick.current = true; box.current!.scrollTo({ top: box.current!.scrollHeight, behavior: 'smooth' }); }}><ArrowDown size={16} /></button>}</div>;
}
export function Thread({ id }: { id: string }) {
  const st = useStore(), s = st.open.get(id), asks = st.boot!.asks.filter(a => a.sessionId === id); useEffect(() => { if (!st.open.has(id)) void load(id); }, [id]);
  const panel = (p: PanelName) => { S.panel = S.panel === p ? null : p; bump(); }, meta = st.boot!.sessions.find(x => x.id === id); if (!s) return <main />;
  const lastDone = s.messages.at(-1)?.role === 'assistant' && !s.messages.at(-1)?.error, set = st.boot!.settings, builder = set.viewMode === 'builder', verifyOn = s.verify ?? set.rivalVerify;
  return <main className="thread"><header className="bar"><div className="where"><b title={s.title}>{s.title}</b><button className="link" title={`Open ${s.cwd}`} onClick={() => void tryCall('openFolder', { id })}>{folder(s.cwd)}</button></div>
      <nav>{meta?.flow && <span className="flowing" title={`${meta.flow.name}: ${meta.flow.label}`}><i>{Array.from({ length: Math.min(12, meta.flow.of) }, (_, i) => <u key={i} className={i + 1 < meta.flow!.n ? 'done' : i + 1 === meta.flow!.n ? 'now' : ''} />)}</i>{meta.flow.label}</span>}
        <button className={`chip ${builder ? 'on' : ''}`} title="Switch between Plain-English Builder View and full Developer View" onClick={() => void save({ viewMode: builder ? 'developer' : 'builder' })}>{builder ? 'Plain English' : 'Developer View'}</button>
        <button className={`chip ${verifyOn ? 'on good-chip' : ''}`} title="Automatically have an independent second AI verify file edits" onClick={() => { s.verify = !verifyOn; void tryCall('session.update', { id: s.id, patch: { verify: !verifyOn } }); bump(); }}><ShieldCheck size={13} />{verifyOn ? 'Rival Verify: On' : 'Rival Verify'}</button>
        {lastDone && <SecondOpinion s={s} />}
        <button className={`ghost ${st.panel === 'changes' ? 'on' : ''}`} title="Changes" aria-label="Changes" onClick={() => panel('changes')}><FD size={16} /></button>
        <button className={`ghost ${st.panel === 'files' ? 'on' : ''}`} title="Files" aria-label="Files" onClick={() => panel('files')}><Files size={16} /></button>
        <button className={`ghost ${st.panel === 'preview' ? 'on' : ''}`} title="Preview" aria-label="Preview" onClick={() => panel('preview')}><MonitorPlay size={16} /></button>
        <button className="ghost" title="Share or publish this project" aria-label="Share or publish" onClick={() => { S.publishCwd = s.cwd; bump(); }}><Globe size={16} /></button>
        <Pop className="bare" title="Save this thread as a file" label={<Download size={16} />}>{close => <div className="menu">{([['html', 'Web page', 'Opens in any browser'], ['md', 'Markdown', 'For notes and documents'], ['json', 'Data', 'Everything, for programs']] as const).map(([as, n, d]) => <button key={as} onClick={() => { close(); void tryCall<string>('export.session', { id, as }).then(f => f && toast('Saved.')); }}><b>{n}</b><small>{d}</small></button>)}</div>}</Pop>
        <button className="ghost" title="Open a terminal here" aria-label="Open a terminal here" onClick={() => void tryCall('terminal', { id })}><TerminalSquare size={16} /></button></nav></header>
    <Timeline s={s} />
    <div className="split"><section className="talk"><Messages id={id} /><div className="dock">{asks.map(a => <AskCard key={a.id} a={a} />)}<Composer session={s} /></div></section>{st.panel === 'preview' ? <Preview s={s} /> : st.panel && <Panel id={id} kind={st.panel} />}</div></main>;
}
function SecondOpinion({ s }: { s: Session }) {
  const [open, set] = useState(false), [b, setB] = useState<Brain>(available(s.brain.provider)[0] ?? s.brain);
  return <div className="pop"><button className="chip" onClick={() => set(!open)}>Second opinion</button>{open && <div className="sheet right opinion"><p>Ask another brain to check the last answer. It sees the whole thread, and your main brain stays the same.</p><BrainPicker value={b} onChange={setB} /><button className="primary" onClick={() => { set(false); void tryCall('session.send', { id: s.id, brain: b, text: 'Check the last answer and any changes made in this thread. Say what is right, what is wrong or missing, and what you would do differently. Do not change anything.' }); }}>Ask {modelName(b)}</button></div>}</div>;
}
interface Entry { name: string; dir: boolean; path: string }
function Tree({ id, dir, pick }: { id: string; dir: string; pick: (p: string) => void }) { const [list, set] = useState<Entry[]>([]), [open, setOpen] = useState<Record<string, boolean>>({}); useEffect(() => { void call<Entry[]>('files', { id, dir }).then(set, () => set([])); }, [id, dir]); return <ul className="tree">{list.map(e => <li key={e.path}><button onClick={() => e.dir ? setOpen({ ...open, [e.path]: !open[e.path] }) : pick(e.path)}>{e.dir ? <FolderOpen size={13} /> : <i />}{e.name}</button>{open[e.path] && <Tree id={id} dir={e.path} pick={pick} />}</li>)}</ul>; }
function Panel({ id, kind }: { id: string; kind: 'changes' | 'files' }) {
  const st = useStore(), [c, setC] = useState<{ session: FileDiff[]; git: string | null } | null>(null), [git, setGit] = useState(false), [file, setFile] = useState<{ path: string; text: string } | null>(null), running = st.boot!.sessions.find(s => s.id === id)?.running, n = st.open.get(id)?.messages.length;
  useEffect(() => { if (kind === 'changes') void call('changes', { id }).then(setC, () => setC(null)); }, [id, kind, running, n]); useEffect(() => setFile(null), [id]);
  return <aside className="panel"><header><b>{kind === 'changes' ? 'Changes' : 'Files'}</b>{kind === 'changes' && c?.git != null && <div className="seg"><button className={git ? '' : 'on'} onClick={() => setGit(false)}>This session</button><button className={git ? 'on' : ''} onClick={() => setGit(true)}>All uncommitted</button></div>}<button className="ghost" aria-label="Close panel" onClick={() => { S.panel = null; bump(); }}><X size={15} /></button></header>
    {kind === 'changes' ? git ? <pre className="out gitdiff">{c?.git ? c.git.split('\n').map((l, i) => <span key={i} className={/^\+(?!\+\+)/.test(l) ? 'add' : /^-(?!--)/.test(l) ? 'del' : /^(@@|diff )/.test(l) ? 'hunk' : ''}>{l}{'\n'}</span>) : 'Nothing uncommitted.'}</pre> : c?.session.length ? c.session.map(d => <Diff key={d.path} d={d} />) : <p className="empty">Edits made in this session show up here.</p>
      : file ? <div className="viewer"><button className="link" onClick={() => setFile(null)}>← {file.path}</button><pre className="out">{file.text}</pre></div> : <Tree id={id} dir="." pick={p => void tryCall<string>('file.read', { id, path: p }).then(t => t !== undefined && setFile({ path: p, text: t }))} />}</aside>;
}
/** Pages, games and pictures from the project, or a site running on this computer, shown beside the thread. */
function Preview({ s }: { s: Session }) {
  const st = useStore(), snap = st.snapPreview?.sessionId === s.id ? st.snapPreview : null;
  const last = S.preview.get(s.id), [path, setPath] = useState(last ?? ''), [box, setBox] = useState(last ?? ''), [n, again] = useState(0), [md, setMd] = useState<string | null>(null), running = st.boot!.sessions.find(x => x.id === s.id)?.running, open = (p: string) => { S.snapPreview = null; S.preview.set(s.id, p); setPath(p); setBox(p); again(k => k + 1); bump(); };
  useEffect(() => { if (last || snap) return; void (async () => { const touched = s.messages.flatMap(m => m.parts.flatMap(p => p.type === 'tool' ? p.diffs?.map(d => short(d.path, s.cwd).replaceAll('\\', '/')) ?? [] : [])).filter(p => /\.(html?|svg|png|md)$/i.test(p) && !/^([a-z]:|\/)/i.test(p)); const pick = touched.findLast(p => /\.html?$/i.test(p)) ?? (await call<string[]>('findFiles', { cwd: s.cwd, q: 'index.html' }).catch(() => []))[0] ?? touched.at(-1); if (pick) open(pick); })(); }, [s.id]);
  useEffect(() => { if (path && !running && !snap) again(k => k + 1); }, [running]); // show the new version as soon as the reply is done
  const activePath = snap ? snap.file : path;
  const site = !snap && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(activePath), text = !snap && /\.(md|markdown)$/i.test(activePath); useEffect(() => { setMd(null); if (text) void tryCall<string>('file.read', { id: s.id, path: activePath }).then(t => setMd(t ?? '')); }, [activePath, n, text]);
  const src = (() => {
    if (snap) {
      return `apex-preview://snap.${encodeURIComponent(snap.sessionId)}.${encodeURIComponent(snap.snapId)}/${snap.file.split('/').map(encodeURIComponent).join('/')}`;
    }
    if (!activePath) return '';
    if (site) {
      try {
        const u = new URL(activePath);
        if ((u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) {
          const proto = u.protocol === 'https:' ? 'https:' : 'http:';
          const host = u.hostname === '127.0.0.1' ? '127.0.0.1' : 'localhost';
          const port = /^\d+$/.test(u.port) ? `:${u.port}` : '';
          const p = u.pathname.split('/').map(seg => { try { return encodeURIComponent(decodeURIComponent(seg)); } catch { return encodeURIComponent(seg); } }).join('/');
          const qs = new URLSearchParams(u.search).toString();
          const hash = u.hash ? `#${encodeURIComponent(u.hash.slice(1))}` : '';
          return `${proto}//${host}${port}${p}${qs ? `?${qs}` : ''}${hash}`;
        }
      } catch {}
      return '';
    }
    return `apex-preview://${encodeURIComponent(s.id)}/${activePath.split('/').map(encodeURIComponent).join('/')}`;
  })();
  return <aside className="panel preview"><header><form onSubmit={e => { e.preventDefault(); const v = box.trim(); open(/^(localhost|127\.0\.0\.1)/i.test(v) ? `http://${v}` : v.replaceAll('\\', '/').replace(/^\.?\//, '')); }}><input aria-label="What to preview" className="mono" value={snap ? `${snap.label}: ${snap.file}` : box} placeholder="index.html or localhost:5173" readOnly={!!snap} onChange={e => setBox(e.target.value)} /></form><button className="ghost" title="Load again" aria-label="Load again" onClick={() => again(n + 1)}><RotateCw size={14} /></button>{activePath && !snap && <button className="ghost" title={site ? 'Open in your browser' : 'Show the file'} aria-label={site ? 'Open in your browser' : 'Show the file'} onClick={() => void tryCall(site ? 'web' : 'openFile', site ? { url: activePath } : { id: s.id, path: activePath })}><ExternalLink size={14} /></button>}<button className="ghost" aria-label="Close panel" onClick={() => { S.snapPreview = null; S.panel = null; bump(); }}><X size={15} /></button></header>
    {snap && <div className="snap-banner"><span><b>Time Machine:</b> viewing {snap.label}. Your live files are untouched.</span><button className="chip" onClick={() => { S.snapPreview = null; bump(); }}>Back to live files</button></div>}
    {!activePath ? <p className="empty">Pages, pictures and games from this project show up here. Type a file name, or the address of a site running on this computer.</p> : text ? <div className="viewer"><Markdown text={md ?? ''} /></div> : <iframe key={src + n} src={src} title="Preview" sandbox="allow-scripts allow-same-origin allow-forms allow-pointer-lock allow-modals" allow="fullscreen; gamepad; autoplay" />}</aside>;
}
