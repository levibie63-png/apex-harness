import { useSyncExternalStore } from 'react';
import type { Blueprint } from '../core/blueprints.ts';
import type { BrainState, HarnessEvent } from '../core/harness.ts';
import type { StarterPack } from '../core/packs.ts';
import { AUTO_PROVIDER_ID } from '../core/router.ts';
import type { Agent, Arena, Automation, Brain, Command, CustomTool, Flow, Message, ModelInfo, PendingAsk, Project, Provider, Session, SessionMeta, Settings, Theme, TurnError } from '../core/types.ts';

declare global { interface Window { apex: { call(m: string, p?: unknown): Promise<{ ok?: any; error?: string }>; on(f: (e: any) => void): () => void } } }
export async function call<T = any>(method: string, params?: unknown): Promise<T> { const r = await window.apex.call(method, params); if (r.error) throw new Error(r.error); return r.ok as T; }
/** Run something and show its error, if any, instead of failing silently. */
export async function tryCall<T = any>(method: string, params?: unknown): Promise<T | undefined> { try { return await call<T>(method, params); } catch (e: any) { toast(e.message, 'bad'); return undefined; } }

export type View = { name: 'home'; cwd?: string } | { name: 'session'; id: string } | { name: 'compare'; id?: string } | { name: 'arena'; id?: string } | { name: 'blueprints' } | { name: 'settings'; tab: string } | { name: 'flows' } | { name: 'automations' } | { name: 'usage' } | { name: 'project'; cwd: string };
export type PanelName = 'changes' | 'files' | 'preview';
export interface SnapPreview { sessionId: string; snapId: string; label: string; file: string }
interface Boot { home: string; scratch: string; version: string; hotkeys: Record<string, boolean>; settings: Settings; providers: Provider[]; brains: BrainState[]; agents: Agent[]; commands: Command[]; flows: Flow[]; automations: Automation[]; projects: Project[]; searchers: { id: string; name: string; note: string; keyUrl?: string; hasKey: boolean }[]; link: boolean; tools: CustomTool[]; builtinTools: { name: string; description: string; kind: string }[]; themes: Theme[]; sessions: SessionMeta[]; arenas: Arena[]; blueprints: Blueprint[]; packs: StarterPack[]; asks: PendingAsk[]; limits: Record<string, TurnError> }
export const S = {
  boot: null as Boot | null, view: { name: 'home' } as View, open: new Map<string, Session>(), probes: {} as Record<string, BrainState>, models: {} as Record<string, ModelInfo[] | 'loading' | { error: string }>,
  toasts: [] as { id: number; text: string; tone: string }[], panel: null as null | PanelName, focus: 0, palette: false, sideOff: false, speaking: '', find: '', drafts: new Map<string, string>(), preview: new Map<string, string>(), snapPreview: null as SnapPreview | null, publishCwd: null as string | null,
};
let version = 0, queued = false; const subs = new Set<() => void>();
export function bump() { if (queued) return; queued = true; setTimeout(() => { queued = false; version++; subs.forEach(f => f()); }, 24); }
export function useStore() { useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f); }, () => version); return S; }
export function go(v: View) { S.view = v; if (v.name === 'session') void load(v.id); bump(); }
export function toast(text: string, tone = 'info') { const id = Date.now() + Math.random(); S.toasts.push({ id, text, tone }); bump(); setTimeout(() => { S.toasts = S.toasts.filter(t => t.id !== id); bump(); }, tone === 'bad' ? 8000 : 3500); }
export async function refresh() { S.boot = await call<Boot>('state'); applyTheme(); bump(); }
export async function load(id: string) { try { S.open.set(id, await call<Session>('session.get', { id })); } catch (e: any) { toast(e.message, 'bad'); S.view = { name: 'home' }; } bump(); }
export async function save(patch: Partial<Settings>) { Object.assign(S.boot!.settings, patch); applyTheme(); bump(); await tryCall('settings.save', patch); }
export async function probe(id: string) { const r = await tryCall<BrainState>('probe', { id }); if (r) { S.probes[id] = r; bump(); } return r; }
export async function models(id: string, fresh = false) {
  if (!fresh && S.models[id] && !('error' in (S.models[id] as object))) return; S.models[id] = 'loading'; bump();
  try { S.models[id] = await call<ModelInfo[]>('models', { id, fresh }); } catch (e: any) { S.models[id] = { error: e.message }; } bump();
}

const own = (s: Session, id: string) => s.messages.find(m => m.id === id);
function onEvent(e: HarnessEvent | { type: 'focus-composer' } | { type: 'open-session'; id: string } | { type: 'error'; message: string }) {
  const b = S.boot; if (!b) return;
  if (e.type === 'session') { const i = b.sessions.findIndex(s => s.id === e.meta.id); if (i >= 0) b.sessions[i] = e.meta; else b.sessions.unshift(e.meta); b.sessions.sort((x, y) => y.updatedAt - x.updatedAt); const o = S.open.get(e.meta.id); if (o) Object.assign(o, { archived: e.meta.archived, title: e.meta.title, brain: e.meta.brain, mode: e.meta.mode, agentId: e.meta.agentId, compareId: e.meta.compareId }); }
  else if (e.type === 'gone') { b.sessions = b.sessions.filter(s => s.id !== e.id); S.open.delete(e.id); if (S.view.name === 'session' && S.view.id === e.id) S.view = { name: 'home' }; }
  else if (e.type === 'message') { const s = S.open.get(e.sessionId); if (s) { const i = s.messages.findIndex(m => m.id === e.message.id); if (i >= 0) s.messages[i] = e.message; else s.messages.push(e.message); } }
  else if (e.type === 'delta') { const s = S.open.get(e.sessionId), m = s && own(s, e.messageId); if (m) { const l = m.parts.at(-1); if (l?.type === e.kind) l.text += e.delta; else if (e.delta.trim()) m.parts.push({ type: e.kind, text: e.delta.replace(/^\s+/, '') }); } }
  else if (e.type === 'part') { const s = S.open.get(e.sessionId), m = s && own(s, e.messageId); if (m) { const p = e.part, i = p.type === 'tool' ? m.parts.findIndex(x => x.type === 'tool' && x.id === p.id) : -1; if (i >= 0) m.parts[i] = { ...m.parts[i], ...p } as typeof p; else m.parts.push(p); } }
  else if (e.type === 'ask') b.asks.push(e.ask); else if (e.type === 'answered') b.asks = b.asks.filter(a => a.id !== e.id);
  else if (e.type === 'limits') { b.limits = e.limits; for (const x of b.brains) x.limit = e.limits[x.id]; for (const x of Object.values(S.probes)) x.limit = e.limits[x.id]; }
  else if (e.type === 'arena') { const i = b.arenas.findIndex(a => a.id === e.arena.id); if (i >= 0) b.arenas[i] = e.arena; else b.arenas.unshift(e.arena); b.arenas.sort((x, y) => y.updatedAt - x.updatedAt); }
  else if (e.type === 'arena-gone') { b.arenas = b.arenas.filter(a => a.id !== e.id); if (S.view.name === 'arena' && S.view.id === e.id) S.view = { name: 'arena' }; }
  else if (e.type === 'done') { if ((b.settings.readAloudAuto || b.settings.voiceMode) && !e.error && S.view.name === 'session' && S.view.id === e.meta.id) { const m = S.open.get(e.meta.id)?.messages.at(-1); if (m) speak(m); } } else if (e.type === 'open-session') go({ name: 'session', id: e.id }); else if (e.type === 'reload') void load(e.sessionId); else if (e.type === 'state') void refresh(); else if (e.type === 'focus-composer') S.focus++; else if (e.type === 'error') toast(e.message, 'bad');
  bump();
}
const sheet = new CSSStyleSheet(), user = new CSSStyleSheet(); document.adoptedStyleSheets = [sheet, user];
const night = matchMedia('(prefers-color-scheme: dark)'); night.addEventListener('change', () => { applyTheme(); bump(); });
export const themeId = (s: Settings) => s.matchSystem ? night.matches ? s.nightTheme : s.dayTheme : s.themeId;
export function applyTheme(preview?: Theme) {
  const b = S.boot; if (!b) return; const s = b.settings, t = preview ?? b.themes.find(x => x.id === themeId(s)) ?? b.themes[0], pad = { compact: 0.75, cozy: 1, roomy: 1.3 }[s.density];
  sheet.replaceSync(`:root{${Object.entries(t.vars).map(([k, v]) => `--${k}:${v}`).join(';')};--pad:${pad};--size:${s.fontSize}px;--code:${s.codeSize}px;--width:${s.chatWidth}px;--side:${s.sidebarWidth}px;--veil:${s.wallpaperDim}%;color-scheme:${t.dark ? 'dark' : 'light'}}${/^w\d+\.\w+$/.test(s.wallpaper) ? `.app{background:linear-gradient(color-mix(in srgb,var(--bg) var(--veil),transparent),color-mix(in srgb,var(--bg) var(--veil),transparent)),url("apex://app/wallpaper/${s.wallpaper}") center/cover}` : ''}${s.motion ? '' : '*,*::before{animation:none!important;transition:none!important}'}`);
  user.replaceSync(s.customCss); void window.apex.call('titleBar', { bg: t.vars.bg, fg: t.vars.muted });
}
export async function boot() { window.apex.on(onEvent); await refresh(); for (const id of ['claude-plan', 'chatgpt-plan', 'google-plan', 'ollama', 'lmstudio']) if (S.boot!.brains.find(b => b.id === id)?.installed !== false) void probe(id); }

// ── Small shared helpers ──────────────────────────────────────────────────
export const provider = (id: string) => S.boot!.providers.find(p => p.id === id);
export function brainColor(id = ''): string {
  if (id === AUTO_PROVIDER_ID) return 'auto'; if (/^(claude-plan|anthropic)$/.test(id)) return 'claude'; if (/^(chatgpt-plan|openai)$/.test(id)) return 'chatgpt'; if (/^(google-plan|google|gemini-cli)$/.test(id)) return 'google'; return provider(id)?.kind === 'local' ? 'local' : 'service';
}
export const status = (id: string): BrainState | undefined => S.probes[id] ?? S.boot!.brains.find(b => b.id === id);
export function modelName(b: Brain) { if (b.provider === AUTO_PROVIDER_ID) return 'Auto-Pilot'; const l = S.models[b.provider], m = Array.isArray(l) ? l.find(x => x.id === b.model) : undefined; return m?.name.replace(/ \(latest\)/, '') ?? (b.provider === 'claude-plan' ? b.model[0]?.toUpperCase() + b.model.slice(1) : b.model.split('/').at(-1)) ?? ''; }
export function when(t?: number) { if (!t) return ''; const d = new Date(t), same = d.toDateString() === new Date().toDateString(), time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); return same ? time : `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`; }
export const folder = (p: string) => S.boot && p === S.boot.scratch ? 'Scratch' : S.boot && projectOf(p)?.name || (p.split(/[\\/]/).filter(Boolean).at(-1) ?? p);
/** Paths inside the project read better without the long way there. */
export function short(text: string, cwd: string) { const alt = cwd.replaceAll('\\', '/'); let t = text; for (const c of [cwd, alt]) { t = t.replaceAll(`cd "${c}" && `, '').replaceAll(`cd ${c} && `, ''); for (const s of ['\\', '/']) t = t.replaceAll(c + s, ''); t = t.replaceAll(c, '.'); } return t; }
export const isTrusted = (cwd: string) => { const n = (s: string) => s.replace(/[\\/]+$/, '').toLowerCase(), c = n(cwd); return [S.boot!.scratch, ...S.boot!.settings.trusted].some(t => c === n(t) || c.startsWith(n(t) + '\\') || c.startsWith(n(t) + '/')); };
/** The local model to suggest first: the largest that writes answers, not one made only for clicking on screens or for pictures. */
export const bestLocal = <T extends { id: string }>(list: T[]) => { const size = (id: string) => Number(/(\d+(?:\.\d+)?)b\b/i.exec(id)?.[1] ?? 0), talks = list.filter(m => !/mai-ui|ui-tars|holo\d|gui-|ground|wan\d|flux|diffusion|sdxl/i.test(m.id)); return [...(talks.length ? talks : list)].sort((a, b) => size(b.id) - size(a.id))[0]; };
/** Brains that could take over right now. */
export function available(except?: string): Brain[] {
  const out: Brain[] = []; for (const b of S.boot!.brains) { const st = status(b.id)!, p = provider(b.id)!; if (b.id === except || st.limit || !st.ready || st.signedIn === false || p.kind === 'local' && !S.probes[b.id]?.signedIn || p.kind === 'agent') continue; const l = S.models[b.id], list = Array.isArray(l) ? l : [], used = S.boot!.sessions.find(s => s.brain.provider === b.id)?.brain.model, pick = list.find(m => m.id === used) ?? list.find(m => m.isDefault) ?? (p.kind === 'local' ? bestLocal(list) : list[0]); if (b.id === 'claude-plan') out.push({ provider: b.id, model: 'opus' }); else if (pick) out.push({ provider: b.id, model: pick.id }); }
  return out.slice(0, 4);
}
export type { Message };

// ── Reading aloud, with the voices Windows already has ────────────────────
const spoken = (m: Message) => m.parts.filter(p => p.type === 'text').map(p => p.text).join('\n').replace(/```[\s\S]*?```/g, ' (code) ').replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/[*_`#>|]+/g, '');
export function hush() { speechSynthesis.cancel(); S.speaking = ''; bump(); }
export function speak(m: Message) {
  const was = S.speaking; hush(); if (was === m.id) return; const s = S.boot!.settings, text = spoken(m).trim(); if (!text) return; S.speaking = m.id;
  const voice = speechSynthesis.getVoices().find(v => v.voiceURI === s.readAloudVoice), parts = text.match(/[^.!?\n]+[.!?\n]*|[.!?\n]+/g) ?? [text]; // long texts are cut off by some voices, so they go in sentences
  parts.forEach((t, i) => { const u = new SpeechSynthesisUtterance(t); if (voice) { u.voice = voice; u.lang = voice.lang; } u.rate = s.readAloudRate; if (i === parts.length - 1) u.onend = () => { if (S.speaking === m.id) { S.speaking = ''; bump(); } }; speechSynthesis.speak(u); }); bump();
}

// ── Shortcuts the user can change ─────────────────────────────────────────
export const KEYS: Record<string, [label: string, combo: string]> = { new: ['New session', 'ctrl+n'], palette: ['Find anything', 'ctrl+k'], settings: ['Settings', 'ctrl+,'], stop: ['Stop this session', 'ctrl+.'], sidebar: ['Hide or show the sidebar', 'ctrl+b'], changes: ['Changes panel', 'ctrl+shift+c'], files: ['Files panel', 'ctrl+shift+e'], preview: ['Preview panel', 'ctrl+shift+p'], dictate: ['Speak instead of typing', 'ctrl+shift+d'], next: ['Next session', 'ctrl+tab'] };
export const keyOf = (id: string) => S.boot!.settings.keys[id] ?? KEYS[id][1];
export const combo = (e: Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'shiftKey' | 'key'>) => [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift', e.key.toLowerCase()].filter(Boolean).join('+');
export const sayKey = (c: string) => c.split('+').filter(Boolean).map(k => k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1)).join(' ');
export const projectOf = (cwd: string) => { const n = (s: string) => s.replace(/[\\/]+$/, '').toLowerCase(); return S.boot!.projects.find(p => n(p.cwd) === n(cwd)); };
/** Start typing something in a new session. */
export function begin(text: string, cwd?: string) { S.drafts.set('new', text); S.focus++; go({ name: 'home', cwd }); }
