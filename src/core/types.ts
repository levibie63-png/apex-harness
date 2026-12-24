// Shared vocabulary. Every engine, whatever it talks to, speaks these events.

/** plan = look but don't touch · ask = approve each change · edits = edits flow, commands ask · auto = only risky things ask */
export type Mode = 'plan' | 'ask' | 'edits' | 'auto';
export type Effort = '' | 'low' | 'medium' | 'high' | 'xhigh' | 'max';

/** Which model answers, and through which service. */
export interface Brain { provider: string; model: string; effort?: Effort }
export type RouterPolicy = 'quality' | 'balanced' | 'frugal';
export type TaskTier = 'simple' | 'coding' | 'complex' | 'creative' | 'vision';
export interface RouteDecision {
  brain: Brain; tier: TaskTier; policy: RouterPolicy; reason: string;
  /** True when Auto-Pilot offloaded a turn to a local/free/fast brain to save premium quota. */
  savedQuota?: boolean;
}
export interface Verification {
  status: 'checking' | 'pass' | 'warn' | 'fail' | 'inconclusive';
  brain: Brain; summary: string; issues: string[]; checkedAt: number;
  /** False when no second provider was available and the same provider checked its own work. */
  independent?: boolean;
}
export interface ArenaSlot {
  slotId: string; sessionId: string; brain: Brain; sandboxCwd: string;
  status: 'running' | 'done' | 'error' | 'stopped';
  filesChanged: number; added: number; removed: number; ms?: number;
  check?: { command: string; passed: boolean; output: string };
  error?: string;
}
export interface Arena {
  id: string; title: string; prompt: string; sourceCwd: string; agentId: string; mode: Mode;
  check?: string; createdAt: number; updatedAt: number;
  baselineSnapId?: string; winnerSessionId?: string; adoptedAt?: number;
  skippedLarge?: { path: string; size: number }[];
  skippedSecrets?: number;
  skippedSymlinks?: number;
  slots: ArenaSlot[];
}

export type Wire = 'chat' | 'responses' | 'anthropic' | 'ollama';
export interface Provider {
  id: string; name: string;
  /** plan = a subscription through its official tool · agent = another installed agent · api = your key · local = this computer */
  kind: 'plan' | 'agent' | 'api' | 'local';
  engine: 'claude' | 'codex' | 'acp' | 'api';
  wire?: Wire; baseUrl?: string;
  /** Environment variable names that may hold the key. */
  env?: string[]; keyUrl?: string; note?: string;
  /** Regex source. When set, only matching models may run unless the user turns the guard off. */
  freeOnly?: string;
  models?: string[]; command?: string[]; custom?: boolean; noKey?: boolean;
}
export interface ModelInfo { id: string; name: string; efforts?: string[]; isDefault?: boolean; context?: number; free?: boolean }

export type ToolKind = 'read' | 'edit' | 'command' | 'fetch' | 'mcp' | 'desktop' | 'other';
export interface FileDiff { path: string; diff: string; added: number; removed: number }

export type Part =
  | { type: 'text'; text: string }
  | { type: 'thinking'; text: string }
  | { type: 'image'; path: string; mime: string }
  /** Something the user attached. Short text travels with the message; anything else is handed over by its path. */
  | { type: 'file'; name: string; path: string; size: number; text?: string }
  | { type: 'notice'; text: string; tone: 'info' | 'warn' | 'error' }
  | ToolPart;
export interface ToolPart {
  type: 'tool'; id: string; name: string; kind: ToolKind; title: string;
  status: 'running' | 'done' | 'error' | 'denied';
  input?: unknown; output?: string; diffs?: FileDiff[]; extra?: unknown; step?: number;
}
export interface Usage { input: number; output: number; cached?: number }
export interface Message {
  id: string; role: 'user' | 'assistant'; parts: Part[]; at: number;
  brain?: Brain; usage?: Usage; error?: TurnError; ms?: number;
  /** Written by a flow or an automatic check rather than typed by the user. */
  step?: { label: string; n?: number; of?: number };
  /** The project before and after this reply, when files changed. */
  snap?: { before: string; after: string; files: number; undone?: boolean; summary?: string; list?: { path: string; how: 'added' | 'changed' | 'deleted' }[] };
  /** Auto-Pilot routing decision metadata when provider was 'auto'. */
  routed?: RouteDecision;
  /** Cross-model Rival Verification result ("Trust, But Verify"). */
  verification?: Verification;
}
export type ErrorCode = 'limit' | 'auth' | 'credit' | 'missing' | 'model' | 'guard' | 'network' | 'stopped' | 'other';
export interface TurnError { code: ErrorCode; message: string; resetsAt?: number }

export interface Session {
  id: string; title: string; cwd: string; brain: Brain; mode: Mode; agentId: string;
  messages: Message[]; createdAt: number; updatedAt: number;
  /** Each engine keeps its own thread. `seen` is how many messages it already knows about. */
  native: Record<string, { id: string; seen: number }>;
  compareId?: string; arenaId?: string; pinned?: boolean; archived?: boolean;
  /** Override global Rival Verification toggle for this session. */
  verify?: boolean;
  /** The automation that started it, or the app that asked for it. */
  automationId?: string; origin?: string; branchOf?: string;
  /** Things that happened between turns that the next brain should know, such as an undo. */
  notes?: string[];
  /** A flow that has not reached its end, so it can go on after a failure. */
  flowAt?: { id: string; input: string; step: number };
}
export type SessionMeta = Omit<Session, 'messages' | 'native'> & { running: boolean; count: number; queue?: string[]; flow?: { name: string; label: string; n: number; of: number } };

export interface Question { id: string; question: string; header?: string; multi?: boolean; options: { label: string; description?: string }[] }
export interface Ask {
  tool: string; kind: ToolKind; title: string; detail?: string;
  command?: string; path?: string; url?: string; diffs?: FileDiff[]; questions?: Question[];
}
export interface PendingAsk extends Ask { id: string; sessionId: string; reason: string; canAlways: boolean }
export interface Decision { allow: boolean; always?: boolean; reason?: string; answers?: Record<string, string[]> }

export type EngineEvent =
  | { type: 'text'; delta: string } | { type: 'thinking'; delta: string }
  | { type: 'tool'; tool: ToolPart }
  | { type: 'notice'; text: string; tone: 'info' | 'warn' | 'error' }
  | { type: 'usage'; usage: Usage };

export interface McpServer { name: string; enabled: boolean; command?: string; args?: string[]; env?: Record<string, string>; url?: string; headers?: Record<string, string> }
export interface Agent {
  id: string; name: string; description: string; color: string; brain?: Brain; mode?: Mode; instructions: string;
  /** Built-in tool names to withhold. */
  toolsOff?: string[]; memory?: boolean; builtin?: boolean;
}
export interface Command { name: string; description: string; body: string; agent?: string; mode?: Mode; builtin?: boolean }
export interface CustomTool {
  name: string; description: string; enabled: boolean; parameters: Record<string, unknown>;
  /** argv, never a shell string. "{param}" is replaced inside one argument. */
  command: string[]; cwd?: string; timeoutSec?: number; kind: ToolKind;
}
/** Several steps, each with its own agent, brain and mode, run one after another in the same thread. */
export interface FlowStep {
  name: string; prompt: string; agent?: string; brain?: Brain; mode?: Mode;
  /** Use a different brain than the main one when another is available, so work is not checked by its own author. */
  other?: boolean;
  /** This step judges the work. When it says FIX, `fix` is sent to the main brain and the step runs again, up to `rounds` times. */
  gate?: boolean; fix?: string; rounds?: number;
  /** Stop here until the user says to go on. */
  pause?: boolean;
}
export interface Flow { id: string; name: string; description: string; steps: FlowStep[]; builtin?: boolean }
export type When = { kind: 'every'; minutes: number } | { kind: 'daily'; time: string; days: number[] } | { kind: 'once'; at: number };
export interface Automation {
  id: string; name: string; prompt: string; cwd: string; brain: Brain; agentId: string; mode: Mode; when: When; on: boolean;
  /** Run once at the next start when the computer was off at the planned time. */
  catchUp?: boolean; lastAt?: number; lastSession?: string; lastOk?: boolean; nextAt?: number;
}
export interface Project {
  cwd: string; name?: string; color?: string; instructions?: string; brain?: Brain; mode?: Mode; agentId?: string;
  /** Files whose text goes along with every new thread. */
  always?: string[];
  /** A command that proves the project still works. It runs after a reply that changed files. */
  check?: string; fixRounds?: number;
}
export interface Skill { id: string; name: string; description: string; path: string; from: 'apex' | 'project' | 'shared' }
export interface Tile { icon: string; title: string; text: string; agent?: string }
export interface Profile { id: string; name: string; settings: Partial<Settings> }
export interface Hook { event: 'turn-start' | 'before-tool' | 'after-tool' | 'turn-end'; command: string[]; enabled: boolean }
export interface Theme { id: string; name: string; dark: boolean; vars: Record<string, string>; builtin?: boolean }
export interface Settings {
  themeId: string; density: 'compact' | 'cozy' | 'roomy'; fontSize: number; chatWidth: number; sidebar: 'left' | 'right'; showThinking: boolean; customCss: string;
  defaultBrain: Brain; defaultMode: Mode; defaultAgent: string; defaultCwd: string;
  failover: 'off' | 'ask' | 'auto'; failoverOrder: Brain[];
  trusted: string[]; providers: Provider[]; mcp: McpServer[]; hooks: Hook[];
  freeGuardOff: string[]; claudeUserSettings: boolean; maxSteps: number; localContext: number;
  hotkeyShow: string; hotkeyStop: string; onboarded: boolean;
  /** Look and layout added in 1.1. */
  matchSystem: boolean; dayTheme: string; nightTheme: string; threadStyle: 'rope' | 'bubbles' | 'page'; codeSize: number; sidebarWidth: number; showUsage: boolean; showTime: boolean; motion: boolean; wallpaper: string; wallpaperDim: number;
  greeting: string; tiles: Tile[]; homeShows: ('brains' | 'tiles' | 'recent')[]; keys: Record<string, string>; sendWith: 'enter' | 'ctrl-enter'; replyLanguage: string; aboutMe: string;
  readAloudVoice: string; readAloudRate: number; readAloudAuto: boolean;
  /** What happens around a turn. */
  checkpoints: boolean; notify: 'away' | 'always' | 'never'; sound: boolean; background: boolean; startWithWindows: boolean; helpers: boolean; apexTools: boolean;
  searchWith: string; searchAddress: string; sharedSkills: boolean; skillsOff: string[]; profiles: Profile[]; profileId: string;
  /** The local link that companion apps on this computer can use. */
  linkOn: boolean; linkAnswer: boolean; linkMode: Mode; skydive: 'off' | 'ask' | 'on';
  /** 1.2 features: Builder View, Auto-Pilot Router, Rival Verification, Voice & Diagnostic logging. */
  viewMode: 'builder' | 'developer';
  routerPolicy: RouterPolicy;
  routerQuotaGuard: number;
  rivalVerify: boolean;
  rivalBrain?: Brain;
  voiceMode: boolean;
  debugLog: boolean;
  packsInstalled: string[];
}
export interface Memory { id: string; text: string; project?: string; at: number }

export interface TurnRequest {
  sessionId: string; cwd: string; prompt: string; images: { path: string; mime: string }[];
  brain: Brain; provider: Provider; mode: Mode; trusted: boolean;
  /** Agent instructions, relevant memories. Engines that load project files themselves do so on top. */
  instructions: string;
  resumeId?: string;
  /** What happened in this thread since this engine last saw it. */
  handoff: string; fullHandoff: string;
  history: Message[]; mcp: McpServer[]; toolsOff: string[];
  settings: Settings; key?: string; signal: AbortSignal; /** How many helpers deep this turn is. */ depth?: number;
  emit: (e: EngineEvent) => void; approve: (a: Ask) => Promise<Decision>;
}
export interface TurnResult { nativeId?: string; error?: TurnError }

export class EngineError extends Error {
  code: ErrorCode; resetsAt?: number;
  constructor(code: ErrorCode, message: string, resetsAt?: number) { super(message); this.code = code; this.resetsAt = resetsAt; }
}
