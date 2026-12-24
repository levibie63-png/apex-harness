// Everything a user can change lives in plain files under ~/.apex-harness, so it can be edited, copied or shared.
import { readFileSync, rmSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { filesIn, readJson, slug, writeJson, writeText } from './store.ts';
import type { Agent, Automation, Command, CustomTool, Flow, FlowStep, Mode, Project, Settings, Theme, Tile } from './types.ts';
import { THEMES } from './themes.ts';
export { THEME_VARS } from './themes.ts';
import { THEME_VARS } from './themes.ts';
import { FLOWS } from './flows.ts';

export const TILES: Tile[] = [
  { icon: 'gamepad', title: 'Make a game', text: '/build-and-check Make a small browser game: ' },
  { icon: 'search', title: 'Research something', text: '/deep-research ' },
  { icon: 'bug', title: 'Fix a problem', text: '/fix ' },
  { icon: 'pen', title: 'Write with me', text: '/story ' },
];

export const DEFAULTS: Settings = {
  themeId: 'alpenglow', density: 'cozy', fontSize: 14, chatWidth: 760, sidebar: 'left', showThinking: true, customCss: '',
  defaultBrain: { provider: 'claude-plan', model: 'opus' }, defaultMode: 'ask', defaultAgent: 'builder', defaultCwd: '',
  failover: 'ask', failoverOrder: [], trusted: [], providers: [], mcp: [], hooks: [], freeGuardOff: [], claudeUserSettings: false,
  maxSteps: 40, localContext: 16_384, hotkeyShow: 'Alt+Shift+Space', hotkeyStop: 'Control+Alt+Escape', onboarded: false,
  matchSystem: false, dayTheme: 'first-light', nightTheme: 'alpenglow', threadStyle: 'rope', codeSize: 13, sidebarWidth: 256, showUsage: true, showTime: false, motion: true, wallpaper: '', wallpaperDim: 70,
  greeting: '', tiles: TILES, homeShows: ['tiles', 'brains'], keys: {}, sendWith: 'enter', replyLanguage: '', aboutMe: '',
  readAloudVoice: '', readAloudRate: 1, readAloudAuto: false,
  checkpoints: true, notify: 'away', sound: false, background: false, startWithWindows: false, helpers: true, apexTools: true,
  searchWith: '', searchAddress: '', sharedSkills: false, skillsOff: [], profiles: [], profileId: '',
  linkOn: true, linkAnswer: false, linkMode: 'ask', skydive: 'ask',
  viewMode: 'developer', routerPolicy: 'balanced', routerQuotaGuard: 80, rivalVerify: false, rivalBrain: undefined, voiceMode: false, debugLog: false, packsInstalled: [],
};
/** What a profile remembers: how APEX looks and what a new thread starts with. Never keys, folders, connections or safety rules. */
export const PROFILE_KEYS = ['themeId', 'matchSystem', 'dayTheme', 'nightTheme', 'density', 'fontSize', 'codeSize', 'chatWidth', 'sidebar', 'sidebarWidth', 'threadStyle', 'viewMode', 'showThinking', 'showUsage', 'showTime', 'motion', 'wallpaper', 'wallpaperDim', 'customCss', 'greeting', 'tiles', 'homeShows', 'keys', 'sendWith', 'defaultBrain', 'defaultAgent', 'replyLanguage', 'readAloudVoice', 'readAloudRate', 'readAloudAuto', 'routerPolicy', 'rivalVerify'] as const;
const AGENTS: Agent[] = [
  { id: 'builder', name: 'Builder', color: '#ff8f6b', description: 'Writes and changes code, then checks it works.', memory: true, instructions: 'You are a careful software builder. Read the relevant code before changing it. Make the smallest change that fully solves the request, in the style already used. Run the project\'s own checks when there are any, and report honestly what passed, what failed and what you did not check.' },
  { id: 'researcher', name: 'Researcher', color: '#6fb7ff', description: 'Finds, compares and explains, with sources.', mode: 'ask', memory: true, instructions: 'You are a researcher. Separate what a source says from what you infer. Prefer primary sources, give the link for each claim that matters, include dates, and say plainly when evidence is thin or sources disagree. Lead with the answer.' },
  { id: 'writer', name: 'Writer', color: '#d9a8ff', description: 'Stories, scripts and worldbuilding in your voice.', memory: true, instructions: 'You are a creative writing partner. Match the author\'s voice and the established facts of their world; point out contradictions with earlier material instead of quietly changing it. Prefer concrete, specific images over stock phrases. Offer options when a choice is about taste.' },
  { id: 'reviewer', name: 'Reviewer', color: '#7fd6a4', description: 'Looks for real problems. Changes nothing.', mode: 'plan', memory: false, instructions: 'You are a strict but fair reviewer. Look for bugs, security problems, wrong claims and missing cases. For each finding give the place, what goes wrong with a concrete example, and how to fix it. Rank by severity. Do not pad the list: if it is sound, say so.' },
].map(a => ({ ...a, builtin: true } as Agent));
const COMMANDS: Command[] = [
  { name: 'explain', description: 'Explain this project or a file', body: 'Explain $ARGUMENTS clearly, starting with what it is for. If nothing was named, explain this project: its purpose, main parts and how to run it.' },
  { name: 'review', description: 'Review the current changes', mode: 'plan', agent: 'reviewer', body: 'Review the current changes in this project. $ARGUMENTS' },
  { name: 'fix', description: 'Find the cause of a problem and fix it', body: 'Find the root cause of this problem, fix it, and show how you confirmed the fix: $ARGUMENTS' },
  { name: 'rehearse', description: 'Plan first: steps, risks, what could go wrong', mode: 'plan', body: 'Rehearse this without changing anything: $ARGUMENTS\n\nGive the numbered steps, what each touches, the risk of each, a safer alternative for risky steps, and how we will know it worked.' },
].map(c => ({ ...c, builtin: true } as Command));

function frontmatter(text: string): { meta: Record<string, string>; body: string } {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/); if (!m) return { meta: {}, body: text };
  return { body: text.slice(m[0].length), meta: Object.fromEntries(m[1].split(/\r?\n/).map(l => l.match(/^(\w+):\s*(.*)$/)).filter(x => !!x).map(x => [x[1], x[2].replace(/^["']|["']$/g, '')])) };
}
const line = (s = '') => s.replace(/[\r\n]+/g, ' ').slice(0, 300);
export function cleanTheme(t: Theme): Theme {
  const vars = Object.fromEntries(Object.entries(t.vars ?? {}).filter(([k, v]) => THEME_VARS.includes(k) && typeof v === 'string' && v.length < 200 && !/[;{}<>\\]|url\(|\/\*/i.test(v)));
  return { id: slug(t.id || t.name) || 'theme', name: line(t.name) || 'Theme', dark: !!t.dark, vars: { ...THEMES[t.dark ? 0 : 1].vars, ...vars } };
}

const MODES = ['plan', 'ask', 'edits', 'auto'];
const mode = (m: unknown, top: Mode = 'auto'): Mode | undefined => MODES.includes(m as string) ? MODES[Math.min(MODES.indexOf(m as string), MODES.indexOf(top))] as Mode : undefined;
export function cleanFlow(f: any, top: Mode = 'auto'): Flow {
  const steps = (Array.isArray(f.steps) ? f.steps : []).slice(0, 20).map((s: any): FlowStep => ({ name: line(s.name) || 'Step', prompt: String(s.prompt ?? '').slice(0, 20_000), agent: s.agent ? slug(String(s.agent)) : undefined, brain: s.brain?.provider ? { provider: String(s.brain.provider), model: String(s.brain.model ?? ''), effort: s.brain.effort } : undefined, mode: mode(s.mode, top), other: !!s.other || undefined, gate: !!s.gate || undefined, fix: s.fix ? String(s.fix).slice(0, 20_000) : undefined, rounds: s.gate ? Math.max(1, Math.min(6, Math.floor(+s.rounds) || 2)) : undefined, pause: !!s.pause || undefined })).filter((s: FlowStep) => s.prompt.trim());
  if (!steps.length) throw new Error('A flow needs at least one step with something to send.');
  const id = slug(f.id || f.name || ''); if (!id) throw new Error('Give the flow a name.'); return { id, name: line(f.name) || id, description: line(f.description), steps };
}
const key = (p: string) => process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p);

export class Customize {
  settings: Settings; private home: string;
  constructor(home: string) { this.home = home; this.settings = { ...DEFAULTS, ...readJson<Partial<Settings>>(join(home, 'settings.json'), {}) }; }
  flows(): Flow[] { return this.merged(FLOWS, filesIn(this.dir('flows'), '.json').map(f => { try { return cleanFlow(readJson(f, null)); } catch { return null; } }).filter(f => !!f), f => f.id); }
  saveFlow(f: Flow) { const c = cleanFlow(f); if (this.commands().some(x => x.name === c.id)) throw new Error(`There is already a command called /${c.id}. Choose another name.`); writeJson(join(this.dir('flows'), `${c.id}.json`), c); return c.id; }
  automations(): Automation[] { return readJson<Automation[]>(join(this.home, 'automations.json'), []); }
  saveAutomations(list: Automation[]) { writeJson(join(this.home, 'automations.json'), list); }
  projects(): Project[] { return readJson<Project[]>(join(this.home, 'projects.json'), []); }
  project(cwd: string): Project | undefined { return this.projects().find(p => key(p.cwd) === key(cwd)); }
  saveProject(p: Project) {
    const c: Project = { cwd: resolve(p.cwd), name: line(p.name) || undefined, color: /^#[0-9a-f]{6}$/i.test(p.color ?? '') ? p.color : undefined, instructions: p.instructions?.trim().slice(0, 20_000) || undefined, brain: p.brain, mode: mode(p.mode), agentId: p.agentId || undefined, always: p.always?.map(String).filter(Boolean).slice(0, 20), check: p.check?.trim().slice(0, 500) || undefined, fixRounds: Math.max(0, Math.min(6, Math.floor(p.fixRounds ?? 0))) };
    writeJson(join(this.home, 'projects.json'), [...this.projects().filter(x => key(x.cwd) !== key(p.cwd)), c]); return c;
  }
  removeProject(cwd: string) { writeJson(join(this.home, 'projects.json'), this.projects().filter(x => key(x.cwd) !== key(cwd))); }
  saveProfile(name: string, id = slug(name)) { if (!id) throw new Error('Give the profile a name.'); const settings = Object.fromEntries(PROFILE_KEYS.map(k => [k, this.settings[k]])); this.save({ profiles: [...this.settings.profiles.filter(p => p.id !== id), { id, name: line(name), settings }], profileId: id }); return id; }
  useProfile(id: string) { const p = this.settings.profiles.find(x => x.id === id); if (!p) throw new Error('That profile no longer exists.'); this.save({ ...Object.fromEntries(PROFILE_KEYS.filter(k => p.settings[k] !== undefined).map(k => [k, p.settings[k]])), profileId: id }); }
  save(patch: Partial<Settings>) { for (const k of Object.keys(patch)) if (!(k in DEFAULTS)) delete (patch as any)[k]; this.settings = { ...this.settings, ...patch }; writeJson(join(this.home, 'settings.json'), this.settings); }
  private dir = (d: string) => join(this.home, d);
  private merged<T extends { builtin?: boolean }>(base: T[], mine: T[], id: (x: T) => string): T[] { const ids = new Set(mine.map(id)); return [...base.filter(b => !ids.has(id(b))), ...mine]; }

  agents(): Agent[] { return this.merged(AGENTS, filesIn(this.dir('agents'), '.json').map(f => readJson<Agent | null>(f, null)).filter(a => !!a), a => a.id); }
  saveAgent(a: Agent) { const id = a.id || slug(a.name) || 'agent'; writeJson(join(this.dir('agents'), `${slug(id)}.json`), { ...a, id: slug(id), builtin: undefined }); return slug(id); }
  commands(): Command[] { return this.merged(COMMANDS, filesIn(this.dir('commands'), '.md').map(f => { const { meta, body } = frontmatter(readFileSync(f, 'utf8')); return { name: basename(f, '.md'), description: meta.description ?? '', agent: meta.agent || undefined, mode: (meta.mode || undefined) as Mode | undefined, body: body.trim() }; }), c => c.name); }
  saveCommand(c: Command) { const n = slug(c.name); if (!n) throw new Error('Give the command a name.'); writeText(join(this.dir('commands'), `${n}.md`), `---\ndescription: ${line(c.description)}\n${c.agent ? `agent: ${line(c.agent)}\n` : ''}${c.mode ? `mode: ${line(c.mode)}\n` : ''}---\n${c.body}\n`); return n; }
  tools(): CustomTool[] { return filesIn(this.dir('tools'), '.json').map(f => readJson<CustomTool | null>(f, null)).filter(t => !!t && Array.isArray(t.command)) as CustomTool[]; }
  saveTool(t: CustomTool) { const n = slug(t.name).replace(/-/g, '_'); if (!n) throw new Error('Give the tool a name.'); if (!t.command?.[0]) throw new Error('Say which program the tool runs.'); writeJson(join(this.dir('tools'), `${n}.json`), { ...t, name: n }); return n; }
  themes(): Theme[] { return this.merged(THEMES, filesIn(this.dir('themes'), '.json').map(f => readJson<Theme | null>(f, null)).filter(t => !!t).map(cleanTheme), t => t.id); }
  saveTheme(t: Theme) { const c = cleanTheme(t); writeJson(join(this.dir('themes'), `${c.id}.json`), c); return c.id; }
  remove(kind: 'agents' | 'commands' | 'tools' | 'themes' | 'flows', id: string) { rmSync(join(this.dir(kind), `${kind === 'tools' ? slug(id).replace(/-/g, '_') : slug(id)}${kind === 'commands' ? '.md' : '.json'}`), { force: true }); }

  /** A shareable setup: no keys, no sessions, no memories, no personal folders. */
  export() {
    const s = this.settings;
    return { apex: 1, flows: this.flows().filter(f => !f.builtin), agents: this.agents().filter(a => !a.builtin), commands: this.commands().filter(c => !c.builtin), tools: this.tools(), themes: this.themes().filter(t => !t.builtin),
      settings: { themeId: s.themeId, density: s.density, fontSize: s.fontSize, chatWidth: s.chatWidth, sidebar: s.sidebar, showThinking: s.showThinking, threadStyle: s.threadStyle, greeting: s.greeting, tiles: s.tiles, homeShows: s.homeShows, codeSize: s.codeSize, sidebarWidth: s.sidebarWidth },
      mcp: s.mcp.map(m => ({ name: m.name, command: m.command, args: m.args, url: m.url })), hooks: s.hooks };
  }
  /** Someone else's setup may carry programs. Those arrive switched off for the user to look at first. */
  import(x: any): { agents: number; commands: number; themes: number; flows: number; off: number } {
    if (x?.apex !== 1) throw new Error('This is not an APEX setup file.');
    const list = (v: unknown) => Array.isArray(v) ? v.slice(0, 200) : []; let off = 0;
    for (const a of list(x.agents)) this.saveAgent({ id: slug(a.id ?? a.name ?? ''), name: line(a.name), description: line(a.description), color: /^#[0-9a-f]{6}$/i.test(a.color) ? a.color : '#98a0b5', brain: a.brain, mode: a.mode === 'auto' ? 'ask' : a.mode, instructions: String(a.instructions ?? '').slice(0, 20_000), toolsOff: list(a.toolsOff), memory: !!a.memory });
    for (const c of list(x.commands)) this.saveCommand({ name: String(c.name), description: line(c.description), agent: c.agent, mode: c.mode === 'auto' ? 'ask' : c.mode, body: String(c.body ?? '').slice(0, 20_000) });
    for (const t of list(x.themes)) this.saveTheme(t);
    let flows = 0; for (const f of list(x.flows)) try { const c = cleanFlow(f, 'ask'); if (!this.commands().some(k => k.name === c.id)) { this.saveFlow(c); flows++; } } catch { /* not a flow */ }
    for (const t of list(x.tools)) if (Array.isArray(t.command)) { this.saveTool({ ...t, kind: t.kind === 'read' ? 'other' : t.kind ?? 'other', enabled: false }); off++; }
    const have = new Set(this.settings.mcp.map(m => m.name)), mcp = list(x.mcp).filter(m => m.name && !have.has(m.name)).map(m => ({ name: line(m.name), command: m.command, args: list(m.args).map(String), url: m.url, enabled: false }));
    const hooks = list(x.hooks).filter(h => Array.isArray(h.command)).map(h => ({ event: h.event, command: h.command.map(String), enabled: false })); off += mcp.length + hooks.length;
    const s = x.settings ?? {}, look: Partial<Settings> = { mcp: [...this.settings.mcp, ...mcp], hooks: [...this.settings.hooks, ...hooks] };
    if (this.themes().some(t => t.id === s.themeId)) look.themeId = s.themeId;
    if (['compact', 'cozy', 'roomy'].includes(s.density)) look.density = s.density;
    if (['rope', 'bubbles', 'page'].includes(s.threadStyle)) look.threadStyle = s.threadStyle; if (typeof s.greeting === 'string') look.greeting = line(s.greeting);
    if (Array.isArray(s.tiles)) look.tiles = s.tiles.slice(0, 12).map((t: any) => ({ icon: slug(String(t.icon ?? '')), title: line(String(t.title ?? '')), text: String(t.text ?? '').slice(0, 2000) }));
    this.save(look); return { agents: list(x.agents).length, commands: list(x.commands).length, themes: list(x.themes).length, flows, off };
  }
  /** 0.1 controlled the desktop by starting a separate program each time. 1.1 talks to the running ApexSkydive instead, so that old tool is put aside unless the user turned it on. */
  retireOldSkydive() { const t = this.tools().find(x => x.name === 'control_desktop'); if (t && !t.enabled && /ApexCli\.exe$/i.test(t.command[0])) this.remove('tools', 'control_desktop'); }
}
