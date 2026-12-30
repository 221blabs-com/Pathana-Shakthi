import React, { useCallback, useEffect, useState } from 'react';
import { backendApi, type DeletionMatch, type ReportsInbox } from '../../services/backendApi';

/** SuperAdmin: AI answers people reported, and data deletion requests. */
export const ReportsPanel: React.FC = () => {
  const [inbox, setInbox] = useState<ReportsInbox | null>(null);
  const [matches, setMatches] = useState<Record<string, DeletionMatch[]>>({});
  const [error, setError] = useState('');

  const run = async (work: () => Promise<unknown>) => {
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work.');
    }
  };
  const load = useCallback(() => run(async () => setInbox(await backendApi.reports.inbox())), []);
  useEffect(() => {
    void load();
  }, [load]);

  const erase = (requestId: string, person: DeletionMatch) => {
    if (!window.confirm(`Permanently delete ${person.label}? This cannot be undone.`)) return;
    void run(async () => {
      await backendApi.reports.erase(requestId, person);
      await load();
    });
  };

  const card = 'rounded-xl border border-stone-800 bg-stone-900 p-4 text-xs text-stone-200';
  const action = 'rounded-lg bg-stone-800 px-3 py-1.5 font-bold text-stone-100 hover:bg-stone-700';
  const open = inbox?.requests.filter((r) => r.status === 'open') || [];
  const reports = inbox?.reports.filter((r) => r.status === 'open') || [];

  return (
    <div className="space-y-6" id="reports-panel">
      {error && <p className="font-bold text-rose-300">{error}</p>}
      <section className="space-y-3">
        <h3 className="text-sm font-black text-stone-100">Deletion requests ({open.length})</h3>
        <p className="text-xs text-stone-400">Check with the school that a request is genuine before deleting.</p>
        {open.map((r) => (
          <div key={r.id} className={`${card} deletion-request`}>
            <p className="font-black">{r.name || 'No name'} {r.role ? `· ${r.role}` : ''}</p>
            <p className="text-stone-400">{[r.school, r.classAndRoll, r.contact, r.signedIn ? 'sent while signed in' : 'sent from the web form'].filter(Boolean).join(' · ')}</p>
            {r.note && <p className="mt-1">{r.note}</p>}
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={`${action} find-person`} onClick={() => void run(async () => {
                const found = (await backendApi.reports.matches(r.id)).matches;
                setMatches((m) => ({ ...m, [r.id]: found }));
              })}>Find the person</button>
              <button type="button" className={action} onClick={() => void run(async () => { await backendApi.reports.close('request', r.id); await load(); })}>Close without deleting</button>
            </div>
            {matches[r.id]?.length === 0 && <p className="mt-2 text-amber-300">No matching account found.</p>}
            {matches[r.id]?.map((p) => (
              <div key={p.id} className="mt-2 flex items-center justify-between gap-2">
                <span>{p.label}</span>
                <button type="button" className="erase-person shrink-0 rounded-lg bg-rose-800 px-3 py-1.5 font-bold text-white" onClick={() => erase(r.id, p)}>Delete data</button>
              </div>
            ))}
          </div>
        ))}
      </section>
      <section className="space-y-3">
        <h3 className="text-sm font-black text-stone-100">Reported AI answers ({reports.length})</h3>
        {reports.map((r) => (
          <div key={r.id} className={`${card} ai-report`}>
            <p className="text-stone-400">{r.kind} · {r.role} · {new Date(r.createdAt).toLocaleString()}</p>
            {r.question && <p className="mt-1 font-bold">{r.question}</p>}
            <p className="mt-1 whitespace-pre-wrap">{r.answer}</p>
            <button type="button" className={`${action} mt-2`} onClick={() => void run(async () => { await backendApi.reports.close('report', r.id); await load(); })}>Checked</button>
          </div>
        ))}
      </section>
    </div>
  );
};
