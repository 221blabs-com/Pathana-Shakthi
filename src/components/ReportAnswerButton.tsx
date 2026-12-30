import React, { useState } from 'react';
import { Flag } from 'lucide-react';
import { backendApi } from '../services/backendApi';

/** "This answer is wrong or not nice": sends the answer to the superadmin to check. */
export const ReportAnswerButton: React.FC<{ kind: 'tutor' | 'agent'; answer: string; question?: string }> = ({ kind, answer, question }) => {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'failed'>('idle');
  const report = async () => {
    setState('sending');
    try {
      await backendApi.reports.answer({ kind, answer, question });
      setState('sent');
    } catch {
      setState('failed');
    }
  };
  if (state === 'sent') return <span className="report-sent ml-2 text-[11px] font-bold text-emerald-700">Reported. Thank you.</span>;
  return (
    <button type="button" onClick={() => void report()} disabled={state === 'sending'} aria-label="Report this answer" title="Report this answer" className="report-answer ml-2 inline-flex items-center gap-1 align-middle text-[11px] font-bold text-stone-400 hover:text-rose-600">
      <Flag className="h-3.5 w-3.5" />
      {state === 'failed' ? 'Try again' : ''}
    </button>
  );
};
