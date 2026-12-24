import { app, BrowserWindow, dialog, globalShortcut, ipcMain, Menu, nativeImage, net, Notification, protocol, safeStorage, session, shell, Tray } from 'electron';
import { spawn } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Harness, type HarnessEvent, type Vault } from '../core/harness.ts';
import { claudeEnv } from '../core/engines/claude.ts';
import { cleanEnv, findProgram, SECRET_ENV } from '../core/proc.ts';
import { inside, isSecretFile } from '../core/policy.ts';
import { sayWhen } from '../core/schedule.ts';
import { readJson, writeJson } from '../core/store.ts';
import { realPath } from '../core/tools/toolbox.ts';

const here = dirname(fileURLToPath(import.meta.url)), ui = join(here, '..', 'ui');
const home = process.env.APEX_HOME || join(homedir(), '.apex-harness');
app.setName('APEX Harness'); app.setPath('userData', join(home, 'window'));
// Previews live in an address space of their own, one per thread, so a page from a project can never reach the app around it.
protocol.registerSchemesAsPrivileged([{ scheme: 'apex', privileges: { standard: true, secure: true, supportFetchAPI: true } }, { scheme: 'apex-preview', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

/** Keys are encrypted by Windows for this user account and never sent to the interface. */
class SafeVault implements Vault {
  private file = join(home, 'vault.json'); private data = readJson<Record<string, string>>(this.file, {});
  has(id: string) { return id in this.data; }
  get(id: string) { try { return id in this.data ? safeStorage.decryptString(Buffer.from(this.data[id], 'base64')) : undefined; } catch { return undefined; } }
  set(id: string, key: string) { if (!safeStorage.isEncryptionAvailable()) throw new Error('This computer cannot encrypt keys, so the key was not saved.'); this.data[id] = safeStorage.encryptString(key).toString('base64'); writeJson(this.file, this.data, 0o600); }
  clear(id: string) { delete this.data[id]; writeJson(this.file, this.data, 0o600); }
}

let win: BrowserWindow | null = null, h: Harness, tray: Tray | null = null, quitting = false;
const tell = (e: object) => { if (win && !win.isDestroyed()) win.webContents.send('apex-event', e); };
const emit = (e: HarnessEvent) => {
  tell(e); if (e.type === 'ask' && win && !win.isFocused()) win.flashFrame(true);
  if (e.type === 'ask') notify(h.get(e.ask.sessionId).title, `Needs you: ${e.ask.questions?.[0]?.question ?? e.ask.title}`, e.ask.sessionId);
  if (e.type === 'done' && e.error?.code !== 'stopped' && !e.meta.compareId) notify(e.meta.title, e.error ? `Stopped: ${e.error.message}` : e.text || 'Finished.', e.meta.id);
};
function notify(title: string, body: string, id: string) {
  const n = h?.settings.notify; if (!n || n === 'never' || n === 'away' && win?.isFocused() || !Notification.isSupported()) return;
  const x = new Notification({ title: title.slice(0, 80), body: body.replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').slice(0, 220), silent: !h.settings.sound, icon: join(here, 'icon.png') }); x.on('click', () => { show(); tell({ type: 'open-session', id }); }); x.show();
}
function show() { if (!win) open(); else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } }
/** Close button keeps APEX working in the tray when the user chose that, so automations and local companions can still reach it. */
function setTray() {
  const s = h.settings; if (!s.background) { tray?.destroy(); tray = null; }
  else if (!tray) { tray = new Tray(nativeImage.createFromPath(join(here, 'icon.png')).resize({ width: 16, height: 16 })); tray.setToolTip('APEX Harness'); tray.on('click', show); tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open APEX', click: show }, { label: 'Stop everything', click: () => { void h.stopAll(); } }, { type: 'separator' }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }])); }
  if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: s.startWithWindows, args: ['--hidden'] });
}
const NAME = /[<>:"/\\|?*\x00-\x1f]/g;
/** Windows' own voice typing. It writes into whichever box has the cursor. */
const dictate = () => { if (process.platform !== 'win32') return; const ps = findProgram('powershell'); if (ps) spawn(ps[0], ['-NoProfile', '-NonInteractive', '-Command', "$k=Add-Type -MemberDefinition '[DllImport(\"user32.dll\")]public static extern void keybd_event(byte v,byte s,uint f,System.UIntPtr e);' -Name K -Namespace W -PassThru;$z=[UIntPtr]::Zero;$k::keybd_event(0x5B,0,0,$z);$k::keybd_event(0x48,0,0,$z);$k::keybd_event(0x48,0,2,$z);$k::keybd_event(0x5B,0,2,$z)"], { windowsHide: true, stdio: 'ignore' }).unref(); };
const web = (u: string) => { try { const x = new URL(u); if (x.protocol === 'https:' || x.protocol === 'http:') void shell.openExternal(x.href); } catch { /* ignore */ } };
/** A new console window. `line` is only ever one of the fixed commands below, never text from a model or a page. */
function terminal(cwd: string, line?: string, env = cleanEnv(SECRET_ENV)) {
  if (process.platform === 'win32') {
    const ps = findProgram('powershell')?.[0] ?? 'powershell.exe';
    // Pass cwd and optional fixed command via environment variables to avoid cmd.exe/PowerShell quoting injection on paths containing & or ".
    const script = line
      ? 'Start-Process powershell.exe -WorkingDirectory $env:APEX_TERM_CWD -ArgumentList @("-NoLogo","-NoExit","-Command",$env:APEX_TERM_CMD)'
      : 'Start-Process powershell.exe -WorkingDirectory $env:APEX_TERM_CWD -ArgumentList @("-NoLogo")';
    spawn(ps, ['-NoProfile', '-NonInteractive', '-Command', script], {
      cwd: homedir(),
      env: { ...env, APEX_TERM_CWD: cwd, ...(line ? { APEX_TERM_CMD: line } : {}) },
      windowsHide: true,
      detached: true,
      stdio: 'ignore',
    }).unref();
    return;
  }
  if (process.platform === 'darwin') {
    if (!line) { spawn('open', ['-a', 'Terminal', cwd], { env, detached: true, stdio: 'ignore' }).unref(); return; }
    const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    spawn('osascript', ['-e', `tell application "Terminal" to do script "cd \\"${esc(cwd)}\\" && ${esc(line)}"`, '-e', 'tell application "Terminal" to activate'], { env, detached: true, stdio: 'ignore' }).unref();
    return;
  }
  const terms: [string, (c: string, l?: string) => string[]][] = [
    ['x-terminal-emulator', (c, l) => l ? ['-e', '/bin/sh', '-c', `cd "$1" && ${l}; exec "$SHELL"`, '_', c] : ['--working-directory', c]],
    ['gnome-terminal', (c, l) => l ? ['--working-directory', c, '--', '/bin/sh', '-c', `${l}; exec "$SHELL"`] : ['--working-directory', c]],
    ['konsole', (c, l) => l ? ['--workdir', c, '-e', '/bin/sh', '-c', `${l}; exec "$SHELL"`] : ['--workdir', c]],
    ['xfce4-terminal', (c, l) => l ? ['--working-directory', c, '-e', `/bin/sh -c "${l}; exec $SHELL"`] : ['--working-directory', c]],
    ['xterm', (c, l) => l ? ['-e', '/bin/sh', '-c', `cd "$1" && ${l}; exec "$SHELL"`, '_', c] : ['-e', '/bin/sh', '-c', 'cd "$1" && exec "$SHELL"', '_', c]],
  ];
  for (const [bin, make] of terms) {
    const exe = findProgram(bin);
    if (exe) { spawn(exe[0], [...exe.slice(1), ...make(cwd, line)], { cwd, env, detached: true, stdio: 'ignore' }).unref(); return; }
  }
  throw new Error(line ? `Open a terminal and run: ${line}` : 'No supported terminal emulator was found.');
}
const SIGN_IN: Record<string, () => void> = {
  'claude-plan': () => terminal(homedir(), 'claude --setting-sources= auth login', claudeEnv()),
  'chatgpt-plan': () => terminal(homedir(), 'codex login'),
  'google-plan': () => terminal(homedir(), 'agy login'),
};
const GET_APP: Record<string, string> = { 'claude-plan': 'https://code.claude.com/docs/en/setup', 'chatgpt-plan': 'https://learn.chatgpt.com/docs/codex/cli', 'google-plan': 'https://antigravity.google/download' };
let hotkeys: Record<string, boolean> = {};
function bindHotkeys() {
  globalShortcut.unregisterAll(); const s = h.settings;
  const bind = (name: string, keys: string, fn: () => void) => { try { hotkeys[name] = !keys || globalShortcut.register(keys, fn); } catch { hotkeys[name] = false; } };
  hotkeys = {}; bind('show', s.hotkeyShow, () => { if (!win) return show(); if (win.isFocused()) win.minimize(); else { show(); tell({ type: 'focus-composer' }); } });
  bind('stop', s.hotkeyStop, () => { void h.stopAll(); });
}

const API: Record<string, (p: any) => unknown> = {
  state: () => ({ ...h.state(), version: app.getVersion(), hotkeys }),
  'session.get': p => h.get(p.id), 'session.create': p => h.create(p), 'session.update': p => h.update(p.id, p.patch), 'session.remove': p => h.remove(p.id),
  'session.send': p => { h.send(p.id, { text: String(p.text ?? ''), images: p.images, files: p.files, brain: p.brain, queue: !!p.queue }).catch(e => emitError(e)); }, 'session.unqueue': p => h.unqueue(p.id, p.index, p.now), 'session.undo': p => h.undo(p.id, p.message, p.force), 'session.changed': p => h.changedBy(p.id, p.message), 'session.branch': p => h.branch(p.id, p.message), 'session.retry': p => { h.retry(p.id, p.brain).catch(e => emitError(e)); }, 'session.stop': p => h.stop(p.id), stopAll: () => h.stopAll(), answer: p => h.answer(p.id, p.decision),
  probe: p => h.probe(p.id), models: p => h.models(p.id, p.fresh), 'key.set': p => h.setKey(p.id, p.key), 'key.clear': p => h.clearKey(p.id), 'provider.save': p => h.saveProvider(p), 'provider.remove': p => h.removeProvider(p.id),
  'settings.save': p => { const { trusted: _t, providers: _p, ...patch } = p; h.custom.save(patch); if ('debugLog' in patch) h.logger.enabled = !!patch.debugLog || /^(1|true|yes)$/i.test(process.env.APEX_DEBUG ?? ''); if ('hotkeyShow' in patch || 'hotkeyStop' in patch) bindHotkeys(); if ('background' in patch || 'startWithWindows' in patch) setTray(); if ('linkOn' in patch) return h.openLink(); },
  trust: p => h.trust(p.cwd), untrust: p => h.custom.save({ trusted: h.settings.trusted.filter(t => t !== p.cwd) }),
  'agent.save': p => h.custom.saveAgent(p), 'command.save': p => h.custom.saveCommand(p), 'tool.save': p => h.custom.saveTool(p), 'theme.save': p => h.custom.saveTheme(p), 'flow.save': p => h.custom.saveFlow(p), 'project.save': p => { const x = h.custom.saveProject(p); emit({ type: 'state' }); return x; }, 'project.remove': p => { h.custom.removeProject(p.cwd); emit({ type: 'state' }); }, 'profile.save': p => h.custom.saveProfile(p.name), 'profile.use': p => h.custom.useProfile(p.id),
  'automation.save': p => h.saveAutomation(p), 'automation.remove': p => h.removeAutomation(p.id), 'automation.run': p => h.runAutomation(p.id), 'automation.say': p => sayWhen(p.when),
  search: p => h.search(String(p.q ?? '')), findFiles: p => h.findFiles(p.cwd, String(p.q ?? '')), usage: p => h.ledger.since(Math.min(366, +p.days || 30)), apps: () => h.apps(), 'process.stop': p => h.processes.stop(p.id), skills: p => h.allSkills(p.cwd), 'skill.new': p => { const n = String(p.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); if (!n) throw new Error('Give the skill a name.'); const f = join(home, 'skills', n, 'SKILL.md'); if (!existsSync(f)) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, `---\nname: ${n}\ndescription: ${String(p.description ?? '').replace(/[\r\n]+/g, ' ').slice(0, 400) || 'Say here when a brain should use this skill'}\n---\n${String(p.body ?? '').slice(0, 100_000) || 'Write the instructions here.'}\n`); } return f; },
  'skill.open': p => { const k = h.allSkills(p.cwd).find(x => x.id === p.id); if (k) void shell.openPath(dirname(k.path)); }, 'search.key': p => h.setSearchKey(p.id, String(p.key ?? '')), 'search.test': () => h.testSearch(), combine: p => h.combine(p.id, p.brain), dictate,
  'export.session': async p => { const as = p.as === 'html' || p.as === 'json' ? p.as : 'md', text = h.exportText(p.id, as), r = await dialog.showSaveDialog(win!, { defaultPath: `${h.get(p.id).title.replace(NAME, '').slice(0, 80) || 'thread'}.${as}`, filters: [{ name: { md: 'Markdown', html: 'Web page', json: 'Data' }[as as 'md'], extensions: [as] }] }); if (r.canceled) return null; writeFileSync(r.filePath, text); return r.filePath; },
  wallpaper: async () => { const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'Pictures', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'] }] }); if (r.canceled) return null; if (statSync(r.filePaths[0]).size > 30_000_000) throw new Error('Choose a picture smaller than 30 MB.'); const n = `w${Date.now()}${extname(r.filePaths[0]).toLowerCase()}`; mkdirSync(join(home, 'wallpapers'), { recursive: true }); copyFileSync(r.filePaths[0], join(home, 'wallpapers', n)); h.custom.save({ wallpaper: n }); return n; },
  openFile: p => { const cwd = h.get(p.id).cwd, f = realPath(cwd, p.path); if (!inside(realPath(cwd, '.'), f)) throw new Error('Outside the project folder.'); shell.showItemInFolder(f); },
  'custom.remove': p => { if (['agents', 'commands', 'tools', 'themes', 'flows'].includes(p.kind)) h.custom.remove(p.kind, p.id); },
  'mcp.test': p => h.testMcp(p.name), 'memory.list': () => h.memory.list(), 'memory.add': p => h.memory.add(p.text, p.project), 'memory.remove': p => h.memory.remove(p.id),
  compare: p => h.compare(p), changes: p => h.changes(p.id), files: p => h.files(p.id, p.dir), 'file.read': p => h.readFile(p.id, p.path), image: p => h.image(p.id, p.path),
  'arena.start': p => h.startArena(p), 'arena.list': () => h.arenasList(), 'arena.get': p => h.getArena(p.id), 'arena.details': p => h.arenaDetails(p.id), 'arena.adopt': p => h.adoptArena(p.id, p.sessionId, !!p.force), 'arena.synthesize': p => h.synthesizeArena(p.id, p.brain), 'arena.remove': p => h.removeArena(p.id),
  'verify.run': p => h.verifyMessage(p.id, p.message, p.brain), 'verify.fix': p => h.fixVerification(p.id, p.message),
  'blueprint.create': p => h.createFromBlueprint(p), 'pack.install': p => h.installStarterPack(p.id), 'pack.uninstall': p => h.uninstallStarterPack(p.id),
  'publish.inspect': p => h.inspectPublish(p.cwd), 'publish.export': async p => { const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], title: 'Choose where to save the clean share copy' }); if (r.canceled) return null; return { dest: r.filePaths[0], ...h.exportPublishCopy(p.cwd, r.filePaths[0]) }; },
  'checkpoint.files': p => h.listCheckpointFiles(p.id, p.snapId), 'logs.open': () => { mkdirSync(join(home, 'logs'), { recursive: true }); void shell.openPath(join(home, 'logs')); },
  pickFolder: async () => { const r = await dialog.showOpenDialog(win!, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a project folder' }); return r.canceled ? null : r.filePaths[0]; },
  export: async () => { const r = await dialog.showSaveDialog(win!, { defaultPath: 'my-setup.apex.json', filters: [{ name: 'APEX setup', extensions: ['json'] }] }); if (r.canceled) return null; writeFileSync(r.filePath, JSON.stringify(h.custom.export(), null, 2)); return r.filePath; },
  import: async () => { const r = await dialog.showOpenDialog(win!, { properties: ['openFile'], filters: [{ name: 'APEX setup', extensions: ['json'] }] }); return r.canceled ? null : h.custom.import(JSON.parse(readFileSync(r.filePaths[0], 'utf8'))); },
  signIn: p => { const f = SIGN_IN[p.id]; if (!f) throw new Error('Open that program once to sign in.'); f(); }, getApp: p => { if (GET_APP[p.id]) web(GET_APP[p.id]); },
  openFolder: p => { void shell.openPath(p.id ? h.get(p.id).cwd : home); }, terminal: p => terminal(h.get(p.id).cwd), web: p => web(p.url),
  titleBar: p => { if (/^#[0-9a-f]{6}$/i.test(p.bg) && /^#[0-9a-f]{6}$/i.test(p.fg)) win?.setTitleBarOverlay?.({ color: p.bg, symbolColor: p.fg, height: 44 }); },
};
const emitError = (e: Error) => tell({ type: 'error', message: e.message });
const MIME: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8', '.wasm': 'application/wasm' };
/** A file of a trusted project (or a historical checkpoint snapshot), for the preview panel. */
function preview(req: Request): Response | Promise<Response> {
  try {
    const u = new URL(req.url);
    const snapMatch = /^snap\.([0-9a-f-]+)\.([0-9a-z-]+)$/i.exec(u.host);
    if (snapMatch) {
      const [, sid, snapId] = snapMatch;
      const cwd = h.get(sid).cwd;
      if (!h.trusted(cwd)) return new Response('Trust this folder first.', { status: 403 });
      const hit = h.readCheckpointFile(sid, snapId, decodeURIComponent(u.pathname));
      if (!hit) return new Response('File not found in this snapshot.', { status: 404 });
      return new Response(new Uint8Array(hit.data), { headers: { 'content-type': MIME[extname(hit.path).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store' } });
    }
    const cwd = h.get(u.host).cwd; if (!h.trusted(cwd)) return new Response('Trust this folder first.', { status: 403 });
    const f = realPath(cwd, '.' + normalize(decodeURIComponent(u.pathname))), file = existsSync(f) && statSync(f).isDirectory() ? join(f, 'index.html') : f;
    return inside(realPath(cwd, '.'), file) && !isSecretFile(file) && existsSync(file) ? net.fetch(pathToFileURL(file).href, { headers: req.headers }) : new Response(`${basename(file)} is not here.`, { status: 404 });
  } catch { return new Response('', { status: 404 }); }
}

function open(hidden = false) {
  const box = readJson<{ width?: number; height?: number; x?: number; y?: number }>(join(home, 'window.json'), {});
  win = new BrowserWindow({
    width: 1280, height: 820, ...box, minWidth: 760, minHeight: 520, show: false, title: 'APEX Harness', backgroundColor: '#14171f', icon: join(here, 'icon.png'),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#14171f', symbolColor: '#98a0b5', height: 44 },
    webPreferences: { preload: join(here, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: true },
  });
  win.once('ready-to-show', () => { if (!hidden) win?.show(); }); win.on('close', e => { if (win && !win.isMinimized()) writeJson(join(home, 'window.json'), win.getNormalBounds()); if (h.settings.background && !quitting) { e.preventDefault(); win?.hide(); } }); win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { web(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', e => { e.preventDefault(); web(e.url); });
  win.webContents.on('will-frame-navigate', e => { if (!e.isMainFrame && !/^(apex-preview:|about:blank$|blob:|https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$))/i.test(e.url)) { e.preventDefault(); } });
  void win.loadURL('apex://app/index.html');
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => show());
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'editMenu' }, { label: 'View', submenu: [{ role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }, ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' as const }, { role: 'reload' as const }])] }]));
    protocol.handle('apex', req => { const u = new URL(req.url); if (u.host === 'app' && /^\/wallpaper\/w\d+\.\w+$/.test(u.pathname)) return net.fetch(pathToFileURL(join(home, 'wallpapers', u.pathname.slice(11))).href); const f = normalize(join(ui, decodeURIComponent(u.pathname))); return u.host === 'app' && f.startsWith(ui + sep) ? net.fetch(pathToFileURL(f).href) : new Response('', { status: 404 }); });
    protocol.handle('apex-preview', preview);
    session.defaultSession.setPermissionRequestHandler((_w, p, ok) => ok(p === 'clipboard-sanitized-write')); session.defaultSession.setPermissionCheckHandler((_w, p) => p === 'clipboard-sanitized-write');
    h = new Harness({ home, vault: new SafeVault(), emit }); h.custom.retireOldSkydive(); if (!h.settings.onboarded) h.custom.save({ onboarded: true });
    ipcMain.handle('apex', async (e, method: string, params: unknown) => {
      if (!e.senderFrame?.url?.startsWith('apex://app/')) throw new Error('Not allowed');
      const f = Object.hasOwn(API, method) ? API[method] : null; if (!f) throw new Error(`Unknown: ${method}`);
      try { return { ok: await f(params ?? {}) }; } catch (x: any) { return { error: x.message ?? String(x) }; }
    });
    bindHotkeys(); setTray(); h.openLink().catch(e => console.error('link', e)); h.startClock(); open(process.argv.includes('--hidden') && h.settings.background);
  });
  let closing = false;
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', e => { quitting = true; if (closing || !h) return; e.preventDefault(); closing = true; globalShortcut.unregisterAll(); void h.close().finally(() => app.exit(0)); });
}
