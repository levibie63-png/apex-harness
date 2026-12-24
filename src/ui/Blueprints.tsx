import { useState } from 'react';
import { Check, Download, Layers, PackageCheck, Rocket, Sparkles, Trash2 } from 'lucide-react';
import { begin, bump, go, refresh, S, toast, tryCall, useStore } from './store.ts';
import { pickFolder } from './bits.tsx';
import { ICONS } from './icons.ts';
import type { SessionMeta } from '../core/types.ts';

export function BlueprintsPage() {
  const b = useStore().boot!;
  const [busy, setBusy] = useState<string | null>(null);
  const installed = new Set(b.settings.packsInstalled ?? []);

  const launchBlueprint = async (blueprintId: string) => {
    const cwd = await pickFolder();
    if (!cwd) return;
    setBusy(blueprintId);
    try {
      const r = await tryCall<{ session: SessionMeta; created: string[]; starterPrompt: string; previewFile?: string }>('blueprint.create', { blueprintId, cwd });
      if (!r) return;
      await refresh();
      S.drafts.set(r.session.id, r.starterPrompt);
      if (r.previewFile) { S.preview.set(r.session.id, r.previewFile); S.panel = 'preview'; }
      S.focus++;
      go({ name: 'session', id: r.session.id });
      toast(r.created.length ? `Starter ready (${r.created.length} file${r.created.length === 1 ? '' : 's'} created). Finish the prompt and hit Send!` : 'Project ready! Finish the prompt and hit Send.');
      bump();
    } finally { setBusy(null); }
  };

  const togglePack = async (id: string, isOn: boolean) => {
    setBusy(id);
    try {
      await tryCall(isOn ? 'pack.uninstall' : 'pack.install', { id });
      await refresh();
      toast(isOn ? 'Starter pack removed.' : 'Starter pack installed! New skills and flows are ready.');
    } finally { setBusy(null); }
  };

  return (
    <main className="settings">
      <header className="bar"><div className="where"><b>Blueprints &amp; Starter Packs</b></div></header>
      <div className="page wide">
        <section>
          <h2><Rocket size={20} style={{ verticalAlign: '-3px', marginRight: 8 }} />1-Click Project Blueprints</h2>
          <p className="hint">Pick what you want to make and choose an empty folder. Apex sets up clean starter files, live preview, automatic checks, and instructions for you.</p>
          <div className="grid big">
            {b.blueprints.map(bp => {
              const Icon = ICONS[bp.icon] ?? Sparkles;
              return (
                <div className="tile bp-tile" key={bp.id}>
                  <div className="bp-head"><Icon size={18} /><b>{bp.name}</b></div>
                  <p>{bp.tagline}</p>
                  <div className="bp-tags">
                    {bp.previewFile && <span className="pill">Live Preview</span>}
                    {bp.check && <span className="pill good">Auto-Tests</span>}
                    <span className="pill">{Object.keys(bp.files).length} starter files</span>
                  </div>
                  <div className="acts">
                    <button className="primary" disabled={busy === bp.id} onClick={() => void launchBlueprint(bp.id)}>
                      {busy === bp.id ? 'Creating…' : 'Start in folder…'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section>
          <h2><Layers size={20} style={{ verticalAlign: '-3px', marginRight: 8 }} />Skill &amp; Flow Starter Packs</h2>
          <p className="hint">Curated local packs of expert guides (Skills), multi-step Flows, and specialist Agents. Turn any pack on or off in one click.</p>
          <div className="grid big">
            {b.packs.map(pk => {
              const on = installed.has(pk.id);
              return (
                <div className={`tile bp-tile ${on ? 'on' : ''}`} key={pk.id}>
                  <div className="bp-head">{on ? <PackageCheck size={18} className="good" /> : <Download size={18} />}<b>{pk.name}</b></div>
                  <p>{pk.tagline}</p>
                  <div className="bp-tags">
                    {pk.skills.map(s => <span key={s.name} className="pill">Skill: {s.name}</span>)}
                    {pk.flows.map(f => <span key={f.id} className="pill">Flow: /{f.id}</span>)}
                    {(pk.agents ?? []).map(a => <span key={a.id} className="pill">Agent: {a.name}</span>)}
                  </div>
                  <div className="acts">
                    {on ? (
                      <>
                        {pk.flows[0] && <button className="primary" onClick={() => begin(`/${pk.flows[0].id} `)}>Try /{pk.flows[0].id}</button>}
                        <button className="ghost" disabled={busy === pk.id} onClick={() => void togglePack(pk.id, true)}><Trash2 size={13} />Remove</button>
                      </>
                    ) : (
                      <button className="primary" disabled={busy === pk.id} onClick={() => void togglePack(pk.id, false)}><Check size={13} />Install pack</button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </main>
  );
}
