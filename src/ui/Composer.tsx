import { useEffect, useRef, useState } from 'react'; import { ArrowUp, AudioLines, FileText, Folder, Mic, Paperclip, Square, X } from 'lucide-react';
import { folder, go, hush as hushSpeech, isTrusted, keyOf, projectOf, S, save, sayKey, toast, tryCall, useStore } from './store.ts'; import { AgentPicker, BrainPicker, ModePicker, pickFolder } from './bits.tsx';
import type { Brain, Mode, Session, SessionMeta } from '../core/types.ts';
type Pick = { key: string; label: string; note: string; put: string };
interface Extra { name: string; data: string; size: number }
export function Composer({ session, cwd: startCwd }: { session?: Session; cwd?: string }) {
  const st = useStore(), b = st.boot!, set = b.settings, key = session?.id ?? 'new', [text, setText] = useState(S.drafts.get(key) ?? ''), [imgs, setImgs] = useState<{ data: string; mime: string; url: string }[]>([]), [files, setFiles] = useState<Extra[]>([]), area = useRef<HTMLTextAreaElement>(null), file = useRef<HTMLInputElement>(null), [pick, setPick] = useState(0), [hush, setHush] = useState(false), [found, setFound] = useState<string[]>([]);
  const start = (cwd: string) => { const p = projectOf(cwd), a = b.agents.find(x => x.id === (p?.agentId ?? set.defaultAgent)) ?? b.agents[0]; return { cwd, brain: a.brain ?? p?.brain ?? set.defaultBrain, mode: a.mode ?? p?.mode ?? set.defaultMode, agentId: a.id }; };
  const [neu, setNeu] = useState<{ cwd: string; brain: Brain; mode: Mode; agentId: string }>(() => start(startCwd || set.defaultCwd || b.scratch));
  useEffect(() => { setText(S.drafts.get(key) ?? ''); setImgs([]); setFiles([]); area.current?.focus(); }, [key]); useEffect(() => { if (st.focus) { const a = area.current; setText(S.drafts.get(key) ?? ''); a?.focus(); setTimeout(() => a?.setSelectionRange(a.value.length, a.value.length), 30); } }, [st.focus]);
  useEffect(() => { const a = area.current!; a.style.height = '0'; a.style.height = Math.min(a.scrollHeight, 280) + 'px'; }, [text]);
  const v = session ?? neu, meta = session && b.sessions.find(s => s.id === session.id), running = meta?.running, trusted = isTrusted(v.cwd), write = (t: string) => { setText(t); S.drafts.set(key, t); setHush(false); setPick(0); };
  const change = (p: Partial<typeof neu>) => { if (session) { Object.assign(session, p); void tryCall('session.update', { id: session.id, patch: p }); } else setNeu({ ...neu, ...p }); };
  const at = !hush && text.match(/(?:^|\s)@([\w./\\-]*)$/), want = at ? at[1] : null;
  useEffect(() => { if (want === null) { setFound([]); return; } const t = setTimeout(() => void tryCall<string[]>('findFiles', { cwd: v.cwd, q: want }).then(l => setFound(l ?? [])), 120); return () => clearTimeout(t); }, [want, v.cwd]);
  const menu: Pick[] = hush ? [] : /^\/[\w-]*$/.test(text) ? [...b.flows.map(f => ({ key: f.id, label: `/${f.id}`, note: `${f.description} (${f.steps.length} steps)`, put: `/${f.id} ` })), ...b.commands.map(c => ({ key: c.name, label: `/${c.name}`, note: c.description, put: `/${c.name} ` }))].filter(x => x.key.startsWith(text.slice(1))) : want !== null ? found.map(f => ({ key: f, label: f.split('/').at(-1)!, note: f, put: `${text.slice(0, text.length - want.length - 1)}@${/[^\w./-]/.test(f) ? `"${f}"` : f} ` })) : [];
  const attach = (fs: Iterable<File>) => { for (const f of fs) { const pic = /^image\/(png|jpeg|webp|gif)$/.test(f.type); if (f.size > (pic ? 8e6 : 25e6)) { toast(`${f.name} is too large. Pictures can be up to 8 MB, other files 25 MB.`, 'bad'); continue; } const r = new FileReader(); r.onload = () => { const url = String(r.result), data = url.slice(url.indexOf(',') + 1); if (pic) setImgs(i => [...i, { url, mime: f.type, data }].slice(0, 8)); else setFiles(l => [...l, { name: f.name, data, size: f.size }].slice(0, 10)); }; r.readAsDataURL(f); } };
  const [listening, setListening] = useState(false), recog = useRef<any>(null);
  const toggleListen = () => {
    if (listening) { recog.current?.stop(); setListening(false); return; }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) { area.current?.focus(); void tryCall('dictate'); return; }
    try {
      const r = new SR();
      r.continuous = false; r.interimResults = true; r.lang = navigator.language || 'en-US';
      const base = text;
      r.onresult = (ev: any) => { const spoken = [...ev.results].map((x: any) => x[0]?.transcript ?? '').join(' ').trim(); write(base ? `${base} ${spoken}` : spoken); };
      r.onerror = () => { setListening(false); area.current?.focus(); void tryCall('dictate'); };
      r.onend = () => setListening(false);
      recog.current = r; setListening(true); r.start();
    } catch { setListening(false); area.current?.focus(); void tryCall('dictate'); }
  };
  const toggleVoiceMode = () => {
    const next = !set.voiceMode;
    if (!next) hushSpeech();
    void save({ voiceMode: next });
    toast(next ? 'Voice Conversation Mode on: replies read aloud automatically.' : 'Voice Conversation Mode off.');
  };
  const send = async () => {
    if (!text.trim() && !imgs.length && !files.length) return; if (v.brain.provider !== 'auto' && !v.brain.model) return toast('Choose a model first.', 'bad'); const say = { text, images: imgs.map(({ data, mime }) => ({ data, mime })), files: files.map(({ name, data }) => ({ name, data })), queue: !!running }; let id = session?.id;
    if (!id) { const s = await tryCall<SessionMeta>('session.create', neu); if (!s) return; id = s.id; }
    S.drafts.delete(key); setText(''); setImgs([]); setFiles([]); if (!session) go({ name: 'session', id }); void tryCall('session.send', { id, ...say });
  };
  const sends = (e: { key: string; shiftKey: boolean; ctrlKey: boolean }) => e.key === 'Enter' && (set.sendWith === 'enter' ? !e.shiftKey : e.ctrlKey);
  return <div className="composer" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); attach(e.dataTransfer.files); }}>
    {!!meta?.queue?.length && <div className="queue">{meta.queue.map((q, i) => <div key={i}><span title={q}>{q || 'Attachment'}</span><button className="ghost" title="Stop the current reply and send this" onClick={() => void tryCall('session.unqueue', { id: session!.id, index: i, now: true })}>Send now</button><button className="ghost" aria-label="Take back" title="Take back" onClick={() => void tryCall<string>('session.unqueue', { id: session!.id, index: i }).then(t => { if (t && !text) write(t); })}><X size={13} /></button></div>)}</div>}
    {!trusted && <div className="trust"><p><b>Look-only.</b> APEX can read “{folder(v.cwd)}” but not change it. Trust it only if you know where its files came from: a trusted folder can also run its own project settings.</p><button onClick={() => void tryCall('trust', { cwd: v.cwd })}>Trust this folder</button></div>}
    {!!menu.length && <div className="slash">{menu.slice(0, 40).map((c, i) => <button key={c.key} ref={e => { if (e && i === pick % menu.length) e.scrollIntoView({ block: 'nearest' }); }} className={i === pick % menu.length ? 'on' : ''} onClick={() => { write(c.put); area.current?.focus(); }}><b>{c.label}</b><span>{c.note}</span></button>)}</div>}
    {(!!imgs.length || !!files.length) && <div className="thumbs">{imgs.map((i, n) => <span key={n}><img src={i.url} alt="" /><button aria-label="Remove image" onClick={() => setImgs(imgs.filter((_, k) => k !== n))}><X size={12} /></button></span>)}{files.map((f, n) => <span key={f.name + n} className="filechip"><FileText size={14} />{f.name}<button aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, k) => k !== n))}><X size={12} /></button></span>)}</div>}
    <textarea ref={area} rows={1} value={text} placeholder={running ? 'Type the next message. It waits its turn.' : session ? 'Reply. Type / for flows and commands, @ for files' : 'Describe what you want done. Type / for flows and commands, @ for files'} aria-label="Message" onChange={e => write(e.target.value)} onPaste={e => { const f = [...e.clipboardData.files]; if (f.length) { e.preventDefault(); attach(f); } }}
      onKeyDown={e => { if (menu.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setPick((pick + (e.key === 'ArrowDown' ? 1 : menu.length - 1)) % menu.length); } else if (menu.length && (e.key === 'Tab' || e.key === 'Enter')) { e.preventDefault(); write(menu[pick % menu.length].put); } else if (e.key === 'Escape') setHush(true); else if (sends(e) && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
    <div className="tools">{!session && <button className="chip" title={v.cwd} onClick={() => void pickFolder().then(c => c && setNeu({ ...neu, ...start(c) }))}><Folder size={13} />{folder(v.cwd)}</button>}<BrainPicker value={v.brain} onChange={brain => change({ brain })} /><AgentPicker value={v.agentId} onChange={agentId => { const a = S.boot!.agents.find(x => x.id === agentId); change(session ? { agentId } : { agentId, ...(a?.brain && { brain: a.brain }), ...(a?.mode && { mode: a.mode }) }); }} /><ModePicker value={v.mode} onChange={mode => change({ mode })} />
      <span className="grow" /><input ref={file} type="file" multiple hidden onChange={e => { attach(e.target.files ?? []); e.target.value = ''; }} /><button className={`ghost ${set.voiceMode ? 'on' : ''}`} title="Voice Conversation Mode (reads finished replies aloud)" aria-label="Voice Conversation Mode" onClick={toggleVoiceMode}><AudioLines size={16} /></button><button className={`ghost ${listening ? 'on pulse-mic' : ''}`} title={`Speak instead of typing (${sayKey(keyOf('dictate'))})`} aria-label="Speak instead of typing" onClick={toggleListen}><Mic size={16} /></button><button className="ghost" title="Attach files or pictures" aria-label="Attach files or pictures" onClick={() => file.current?.click()}><Paperclip size={16} /></button>
      {running && <button className="send stop" title="Stop" aria-label="Stop" onClick={() => void tryCall('session.stop', { id: session!.id })}><Square size={13} fill="currentColor" /></button>}{(!running || text.trim()) && <button className="send" title={running ? 'Send when it is done' : 'Send'} aria-label={running ? 'Send when it is done' : 'Send'} disabled={!text.trim() && !imgs.length && !files.length} onClick={() => void send()}><ArrowUp size={17} /></button>}</div></div>;
}
