import React, { useState } from 'react';
import { X } from 'lucide-react';
import { backendApi } from '../services/backendApi';

/** The privacy policy, and asking for one's own data to be deleted. */
export const PrivacyDialog: React.FC<{ isStudent: boolean; onClose: () => void }> = ({ isStudent, onClose }) => {
  const [state, setState] = useState<'idle' | 'confirm' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  const send = async () => {
    setState('sending');
    setError('');
    try {
      await backendApi.reports.requestDeletion();
      setState('sent');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The request could not be sent.');
      setState('confirm');
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-900/60 p-4" id="privacy-dialog">
      <div role="dialog" aria-modal="true" aria-label="Privacy and my data" className="relative w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl">
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 rounded-full bg-stone-100 p-2">
          <X className="h-4 w-4" />
        </button>
        <h2 className="text-lg font-black text-stone-800">Privacy and my data</h2>
        <a href="/privacy.html" target="_blank" rel="noreferrer" className="mt-3 block text-sm font-bold text-sky-700 underline">
          Read the privacy policy
        </a>
        {state === 'sent' ? (
          <p className="mt-4 text-sm font-bold text-emerald-700" id="deletion-sent">Your request is in. The school will be contacted before anything is deleted.</p>
        ) : state === 'idle' ? (
          <button type="button" id="btn-ask-delete" onClick={() => setState('confirm')} className="mt-4 w-full rounded-xl border border-rose-200 bg-rose-50 py-2 text-sm font-black text-rose-700">
            Ask to delete my data
          </button>
        ) : (
          <div className="mt-4">
            <p className="text-sm font-bold text-stone-700">
              {isStudent ? 'Ask a grown-up first. This asks for your account and all your reading work to be deleted.' : 'This asks for your account to be deleted. Chapters you published stay for your class.'}
            </p>
            {error && <p className="mt-2 text-sm font-bold text-rose-700">{error}</p>}
            <button type="button" id="btn-confirm-delete" disabled={state === 'sending'} onClick={() => void send()} className="mt-3 w-full rounded-xl bg-rose-600 py-2 text-sm font-black text-white disabled:opacity-50">
              {state === 'sending' ? 'Sending…' : 'Send the request'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
