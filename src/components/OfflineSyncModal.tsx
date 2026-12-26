import React, { useState } from 'react';
import { RefreshCw, Trash2, Wifi, WifiOff, X } from 'lucide-react';
import { offlineBooks } from '../services/offlineBooks';
import { progressSync } from '../services/progressSync';

interface OfflineSyncModalProps {
  onClose: () => void;
  onSyncComplete: () => void;
}

/** What is kept on this device for reading without internet, and what is still to be sent. */
export const OfflineSyncModal: React.FC<OfflineSyncModalProps> = ({ onClose, onSyncComplete }) => {
  const [books, setBooks] = useState(() => Object.entries(offlineBooks.list()));
  const [pending, setPending] = useState(() => progressSync.pendingCount());
  const [sending, setSending] = useState(false);
  const online = navigator.onLine !== false;

  const sendNow = async () => {
    setSending(true);
    await progressSync.flush().catch(() => undefined);
    setPending(progressSync.pendingCount());
    setSending(false);
    onSyncComplete();
  };

  const remove = async (key: string) => {
    await offlineBooks.remove(key);
    setBooks(Object.entries(offlineBooks.list()));
  };

  return (
    <div className="fixed inset-0 z-50 bg-stone-900/60 flex items-center justify-center p-4 overflow-y-auto" id="offline-sync-modal">
      <div role="dialog" aria-modal="true" aria-label="Offline reading" className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl relative my-auto max-h-[90vh] overflow-y-auto" id="offline-sync-card">
        <button type="button" onClick={onClose} aria-label="Close" id="btn-close-offline-modal" className="absolute top-4 right-4 p-2 rounded-full bg-stone-100 hover:bg-stone-200 cursor-pointer">
          <X className="w-4 h-4" />
        </button>
        <h2 className="text-lg font-black text-stone-800 flex items-center gap-2">
          {online ? <Wifi className="w-5 h-5 text-emerald-600" /> : <WifiOff className="w-5 h-5 text-amber-600" />}
          Offline reading
        </h2>
        <p className="text-xs text-stone-500 mt-1">
          {online ? 'This device has a connection.' : 'This device has no internet.'} To keep a book, open its subject and tap ⬇️ Save offline.
        </p>

        <h3 className="text-xs font-black text-stone-700 mt-5 mb-2">Books on this device</h3>
        {books.length === 0 ? (
          <p className="text-xs text-stone-500" id="offline-no-books">No books saved yet.</p>
        ) : (
          <ul className="space-y-2">
            {books.map(([key, book]) => (
              <li key={key} className="offline-book flex items-center justify-between gap-3 rounded-2xl border border-stone-200 p-3">
                <span className="min-w-0">
                  <span className="block text-sm font-black text-stone-800 truncate">{book.title}</span>
                  <span className="block text-[11px] text-stone-500">
                    {book.chapterIds.length} {book.chapterIds.length === 1 ? 'chapter' : 'chapters'} · {Math.max(1, Math.round(book.bytes / 1024))} KB
                  </span>
                </span>
                <button type="button" onClick={() => void remove(key)} aria-label={`Remove ${book.title}`} className="p-2 rounded-xl text-rose-600 hover:bg-rose-50 cursor-pointer">
                  <Trash2 className="w-4 h-4" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="mt-5 flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3">
          <span className="text-xs font-bold text-amber-950" id="offline-pending">
            {pending === 0 ? 'All your work has been sent.' : `${pending} waiting to be sent. It goes by itself when you are online.`}
          </span>
          {pending > 0 && (
            <button type="button" id="btn-sync-now" disabled={sending || !online} onClick={() => void sendNow()} className="shrink-0 flex items-center gap-1.5 rounded-xl bg-stone-800 text-white text-xs font-black px-3 py-2 disabled:opacity-50 cursor-pointer">
              <RefreshCw className={`w-3.5 h-3.5 ${sending ? 'animate-spin' : ''}`} /> Send now
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
