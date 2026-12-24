import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { marked } from 'marked'; import DOMPurify from 'dompurify'; import hljs from 'highlight.js/lib/common';
import { Check, ChevronDown, Copy } from 'lucide-react';
import { brainColor, go, modelName, models, provider, save, status, S, toast, tryCall, when } from './store.ts';
import { AUTO_BRAIN, AUTO_PROVIDER_ID } from '../core/router.ts';
import type { Brain, FileDiff, Mode, Provider, RouterPolicy } from '../core/types.ts';

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
marked.use({ gfm: true, breaks: true, renderer: { code: ({ text, lang }) => { const l = lang?.split(/\s/)[0]; const body = l && hljs.getLanguage(l) ? hljs.highlight(text, { language: l }).value : esc(text); return `<div class="code"><div class="code-bar"><span>${esc(l ?? 'text')}</span><button type="button" data-copy>Copy</button></div><pre><code>${body}</code></pre></div>`; } } });
DOMPurify.addHook('afterSanitizeAttributes', n => { if (n.tagName === 'A') { const h = n.getAttribute('href') ?? ''; if (!/^https?:/i.test(h)) n.removeAttribute('href'); else n.setAttribute('title', h); } });
export function Markdown({ text }: { text: string }) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(text, { async: false }), { FORBID_TAGS: ['style', 'form', 'input', 'textarea', 'select', 'iframe', 'video', 'audio', 'img'], FORBID_ATTR: ['style', 'id'], ADD_ATTR: ['data-copy'] }), [text]);
  return <div className="md" dangerouslySetInnerHTML={{ __html: html }} onClick={e => { const b = (e.target as HTMLElement).closest('[data-copy]'); if (b) { void navigator.clipboard.writeText(b.closest('.code')!.querySelector('code')!.textContent ?? ''); b.textContent = 'Copied'; setTimeout(() => { b.textContent = 'Copy'; }, 1500); } }} />;
}
export function CopyButton({ text }: { text: string }) { const [ok, set] = useState(false); return <button className="ghost" title="Copy" aria-label="Copy" onClick={() => { void navigator.clipboard.writeText(text); set(true); setTimeout(() => set(false), 1500); }}>{ok ? <Check size={14} /> : <Copy size={14} />}</button>; }
export function Diff({ d, open = true }: { d: FileDiff; open?: boolean }) {
  return <details className="diff" open={open}><summary><span className="path">{d.path}</span><span className="add">+{d.added}</span><span className="del">−{d.removed}</span></summary>
    <pre>{d.diff.split('\n').slice(0, 600).map((l, i) => <span key={i} className={l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : l.startsWith('@@') ? 'hunk' : ''}>{l || ' '}{'\n'}</span>)}</pre></details>;
}
export const Dot = ({ id }: { id: string }) => <i className={`dot c-${brainColor(id)}`} />;

/** A button that opens a small panel where there is room for it. Closes on outside click or Escape. */
export function Pop({ label, children, className = '', title }: { label: ReactNode; children: (close: () => void) => ReactNode; className?: string; title?: string }) {
  const [open, set] = useState(false), ref = useRef<HTMLDivElement>(null), sheet = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { const el = sheet.current; if (!open || !el) return; const b = ref.current!.getBoundingClientRect(), above = b.top - 52, below = innerHeight - b.bottom - 14, up = below < Math.min(el.offsetHeight, 385) && above > below; el.classList.toggle('up', up); el.style.setProperty('--room', `${up ? above : below}px`); const over = b.left + el.offsetWidth - innerWidth + 10; if (over > 0) el.style.left = `${-over}px`; }, [open]);
  useEffect(() => { if (!open) return; const out = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) set(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') { set(false); ref.current?.querySelector('button')?.focus(); } }; addEventListener('mousedown', out); addEventListener('keydown', key); return () => { removeEventListener('mousedown', out); removeEventListener('keydown', key); }; }, [open]);
  return <div className="pop" ref={ref}><button type="button" className={`chip ${className}`} title={title} aria-expanded={open} onClick={() => set(!open)}>{label}<ChevronDown size={13} /></button>{open && <div className="sheet" ref={sheet}>{children(() => set(false))}</div>}</div>;
}
export const MODES: Record<Mode, [string, string]> = { plan: ['Plan', 'Looks and thinks. Changes nothing.'], ask: ['Ask', 'You approve every edit and command.'], edits: ['Edits', 'Edits flow. Commands still ask.'], auto: ['Auto', 'Works alone. Stops for anything risky.'] };
export function ModePicker({ value, onChange }: { value: Mode; onChange: (m: Mode) => void }) {
  return <Pop className={`mode-${value}`} title="How much it may do without asking" label={MODES[value][0]}>{close => <div className="menu">{(Object.keys(MODES) as Mode[]).map(m => <button key={m} className={m === value ? 'on' : ''} onClick={() => { onChange(m); close(); }}><b>{MODES[m][0]}</b><small>{MODES[m][1]}</small></button>)}</div>}</Pop>;
}
export function AgentPicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const list = S.boot!.agents, cur = list.find(a => a.id === value) ?? list[0];
  return <Pop title="Agent: the instructions it follows" label={cur.name}>{close => <div className="menu">{list.map(a => <button key={a.id} className={a.id === cur.id ? 'on' : ''} onClick={() => { onChange(a.id); close(); }}><b>{a.name}</b><small>{a.description}</small></button>)}<button className="add" onClick={() => { close(); go({ name: 'settings', tab: 'agents' }); }}>Make your own agent…</button></div>}</Pop>;
}
export const usable = (p: Provider) => { const st = status(p.id); return p.kind === 'local' ? !!S.probes[p.id]?.signedIn || !!p.custom : p.kind === 'api' ? !!st?.hasKey || !!p.noKey : !!st?.installed; };
export function BrainPicker({ value, onChange, allowAuto = true }: { value: Brain; onChange: (b: Brain) => void; allowAuto?: boolean }) {
  return <Pop className={`brain ${value.provider === AUTO_PROVIDER_ID ? 'auto-on' : ''}`} title="Brain: the model that answers" label={<><Dot id={value.provider} />{modelName(value) || 'Choose a model'}{value.effort && <small>{value.effort}</small>}</>}>{close => <BrainSheet value={value} onChange={onChange} close={close} allowAuto={allowAuto} />}</Pop>;
}
function BrainSheet({ value, onChange, close, allowAuto }: { value: Brain; onChange: (b: Brain) => void; close: () => void; allowAuto: boolean }) {
  const [pid, setPid] = useState(value.provider === AUTO_PROVIDER_ID ? (S.boot!.providers[0]?.id ?? 'claude-plan') : value.provider), [q, setQ] = useState(''), list = S.models[pid], p = provider(pid), st = status(pid), policy = S.boot!.settings.routerPolicy;
  useEffect(() => { if (pid !== AUTO_PROVIDER_ID) void models(pid); setQ(''); }, [pid]);
  const groups: [string, Provider[]][] = [['Your plans', S.boot!.providers.filter(p => p.kind === 'plan')], ['This computer', S.boot!.providers.filter(p => p.kind === 'local' && usable(p))], ['Your keys', S.boot!.providers.filter(p => p.kind === 'api' && usable(p))], ['Other agents', S.boot!.providers.filter(p => p.kind === 'agent' && usable(p))]];
  const guard = p?.freeOnly && !S.boot!.settings.freeGuardOff.includes(pid), shown = Array.isArray(list) ? list.filter(m => (!guard || m.free) && (m.id + m.name).toLowerCase().includes(q.toLowerCase())) : [];
  const efforts = Array.isArray(list) ? list.find(m => m.id === value.model)?.efforts : undefined;
  return <div className="brains-wrap">
    {allowAuto && <div className={`autopilot-bar ${value.provider === AUTO_PROVIDER_ID ? 'on' : ''}`}>
      <button type="button" className="autopilot-pick" onClick={() => { onChange(AUTO_BRAIN); close(); }}><Dot id={AUTO_PROVIDER_ID} /><span><b>Auto-Pilot (Smart Router)</b><small>Automatically picks the right model per message &amp; protects your plan limits</small></span></button>
      <div className="seg">{([['quality', 'Quality'], ['balanced', 'Balanced'], ['frugal', 'Save limits']] as [RouterPolicy, string][]).map(([k, n]) => <button key={k} type="button" className={policy === k ? 'on' : ''} onClick={() => { void save({ routerPolicy: k }); onChange(AUTO_BRAIN); }}>{n}</button>)}</div>
    </div>}
    <div className="brains">
    <div className="brains-left">{groups.map(([g, ps]) => ps.length > 0 && <section key={g}><h4>{g}</h4>{ps.map(p => <button key={p.id} className={p.id === pid ? 'on' : ''} onClick={() => setPid(p.id)}><Dot id={p.id} /><span>{p.name}</span>{status(p.id)?.limit && <em>limit</em>}</button>)}</section>)}<button className="add" onClick={() => { close(); go({ name: 'settings', tab: 'brains' }); }}>Add a service…</button></div>
    <div className="brains-right">
      {st?.limit && <p className="hint warn">Limit reached{st.limit.resetsAt ? `. Back ${when(st.limit.resetsAt)}` : ''}.</p>}
      {Array.isArray(list) && list.length > 8 && <input autoFocus placeholder="Find a model" value={q} onChange={e => setQ(e.target.value)} />}
      <div className="models">{list === 'loading' || !list ? <p className="hint">Asking {p?.name}…</p> : !Array.isArray(list) ? <p className="hint bad">{list.error} <button className="link" onClick={() => void models(pid, true)}>Try again</button></p> : shown.slice(0, 200).map(m => <button key={m.id} className={m.id === value.model && pid === value.provider ? 'on' : ''} title={m.id} onClick={() => { onChange({ provider: pid, model: m.id, effort: m.efforts?.includes(value.effort ?? '') ? value.effort : undefined }); if (!m.efforts?.length) close(); }}><span>{m.name}</span>{m.free && <em className="good">free</em>}</button>)}{Array.isArray(list) && !shown.length && <p className="hint">No models match.</p>}</div>
      {!!efforts?.length && pid === value.provider && <div className="effort"><h4>Thinking</h4><div className="seg">{['', ...efforts].map(e => <button key={e} className={(value.effort ?? '') === e ? 'on' : ''} onClick={() => onChange({ ...value, effort: (e || undefined) as Brain['effort'] })}>{e || 'default'}</button>)}</div></div>}
    </div></div></div>;
}
export function Toggle({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) { return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? 'on' : ''}`} onClick={() => set(!on)}><i /></button>; }
/** Two clicks for anything that cannot be undone. */
export function Danger({ children, run, title }: { children: ReactNode; run: () => void; title?: string }) { const [sure, set] = useState(false); return <button type="button" title={title} className={sure ? 'danger sure' : 'danger'} onBlur={() => set(false)} onClick={() => { if (sure) run(); set(!sure); }}>{sure ? 'Click again to confirm' : children}</button>; }
export async function pickFolder(): Promise<string | undefined> { return (await tryCall<string | null>('pickFolder')) ?? undefined; }
export function BrainRow({ id }: { id: string }) {
  const p = provider(id)!, s = status(id), seen = !!S.probes[id] || s?.installed === false;
  const say = s?.installed === false ? 'Not installed' : !seen ? 'Checking…' : s?.limit ? `Out until ${when(s.limit.resetsAt) || 'later'}` : s?.signedIn === false ? 'Not signed in' : !s?.ready ? s?.note ?? 'Not available' : `Ready${s.plan ? `, ${s.plan[0].toUpperCase()}${s.plan.slice(1)} plan` : ''}`;
  const tone = s?.limit ? 'warn' : seen && s?.ready && s.signedIn !== false ? 'good' : 'off';
  return <div className="brainrow"><Dot id={id} /><b>{p.name}</b><span className={tone}>{say}</span>{s?.windows?.map(w => <span key={w.label} className="meter" title={`${w.label}: ${w.used}% used${w.resetsAt ? `, resets ${when(w.resetsAt)}` : ''}`}><i><u ref={e => { e?.style.setProperty('width', `${Math.min(100, w.used)}%`); }} className={w.used >= 100 ? 'full' : ''} /></i>{w.label}</span>)}
    {s?.installed === false ? <button className="link" onClick={() => void tryCall('getApp', { id })}>Get it</button> : s?.signedIn === false && p.kind === 'plan' ? <button className="link" onClick={() => { void tryCall('signIn', { id }); toast('Finish signing in, then press Check again in Settings.'); }}>Sign in</button> : null}</div>;
}
