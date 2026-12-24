import { useEffect, useState } from 'react';
import { CheckCircle2, FolderOutput, Globe, ShieldAlert, X } from 'lucide-react';
import { bump, folder, S, toast, tryCall } from './store.ts';
import type { PublishReport } from '../core/publish.ts';

export function PublishModal({ cwd }: { cwd: string }) {
  const [report, setReport] = useState<PublishReport | null>(null);
  const [exporting, setExporting] = useState(false);
  const close = () => { S.publishCwd = null; bump(); };

  useEffect(() => {
    void tryCall<PublishReport>('publish.inspect', { cwd }).then(r => r && setReport(r));
  }, [cwd]);

  const exportClean = async () => {
    setExporting(true);
    try {
      const r = await tryCall<{ dest: string; copied: number; skippedSecrets: number } | null>('publish.export', { cwd });
      if (r) toast(`Exported ${r.copied} clean file${r.copied === 1 ? '' : 's'} to ${r.dest}${r.skippedSecrets ? ` (${r.skippedSecrets} secret file skipped safely)` : ''}.`);
    } finally { setExporting(false); }
  };

  return (
    <div className="veil" onMouseDown={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="modal" role="dialog" aria-label="Publish or share project">
        <header>
          <div>
            <b><Globe size={16} style={{ verticalAlign: '-3px', marginRight: 6 }} />Share or Publish “{folder(cwd)}”</b>
            <small className="mono">{cwd}</small>
          </div>
          <button className="ghost" aria-label="Close" onClick={close}><X size={16} /></button>
        </header>

        {!report ? (
          <p className="hint">Checking your project folder…</p>
        ) : (
          <div className="modal-body">
            <section>
              <h4>Safety &amp; Readiness Check ({report.fileCount} files scanned)</h4>
              {report.checks.map(c => (
                <div key={c.label} className="pub-check">
                  {c.ok ? <CheckCircle2 size={15} className="good" /> : <ShieldAlert size={15} className="warn" />}
                  <div><b>{c.label}</b><small>{c.note}</small></div>
                </div>
              ))}
            </section>

            <section>
              <h4>Ways to Share It</h4>
              {report.recipes.map(r => (
                <div key={r.id} className="pub-recipe">
                  <b>{r.title}</b>
                  <p>{r.summary}</p>
                  <ol>{r.steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
                </div>
              ))}
            </section>

            <div className="acts">
              <button className="primary" disabled={exporting} onClick={() => void exportClean()}>
                <FolderOutput size={14} />{exporting ? 'Exporting…' : 'Export Clean Share Copy…'}
              </button>
              <button className="ghost" onClick={close}>Close</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
