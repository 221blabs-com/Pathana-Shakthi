import React, { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Loader2, Maximize, Printer, Shuffle, Volume2, X } from 'lucide-react';
import { backendApi } from '../services/backendApi';
import { kidSpeech } from '../services/speechSynthesis';
import { printHtml } from '../services/printWorkbook';
import { deckHtml, downloadPptx, flashcardsHtml } from '../services/teachingKitExport';
import type { Flashcard, Slide, TeachingKit } from '../data/teachingKit';

// A chapter's slide deck (teachers) and flashcards (everyone), opened from
// anywhere with openTeachingKit().

const EVENT = 'pathana:teaching-kit';
export type KitTarget = { readingId: string; chapterTitle: string; tab?: 'slides' | 'cards' };
export const openTeachingKit = (target: KitTarget) => window.dispatchEvent(new CustomEvent<KitTarget>(EVENT, { detail: target }));

export const TeachingKitHost: React.FC<{ isStudent: boolean }> = ({ isStudent }) => {
  const [target, setTarget] = useState<KitTarget | null>(null);
  useEffect(() => {
    const open = (e: Event) => setTarget((e as CustomEvent<KitTarget>).detail);
    window.addEventListener(EVENT, open);
    return () => window.removeEventListener(EVENT, open);
  }, []);
  return target ? <TeachingKitDialog key={target.readingId} target={target} isStudent={isStudent} onClose={() => setTarget(null)} /> : null;
};

const TeachingKitDialog: React.FC<{ target: KitTarget; isStudent: boolean; onClose: () => void }> = ({ target, isStudent, onClose }) => {
  const [kit, setKit] = useState<TeachingKit | null>(null);
  const [fresh, setFresh] = useState<TeachingKit | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<'slides' | 'cards'>(isStudent ? 'cards' : target.tab || 'slides');

  useEffect(() => {
    let alive = true;
    let tries = 0;
    let timer = 0;
    const load = async () => {
      try {
        const r = await backendApi.readings.teachingKit(target.readingId);
        if (!alive) return;
        // Never swap a deck out from under a teacher: offer the improved one.
        setKit((current) => current || r.kit);
        if (tries > 0 && r.kit.source === 'ai') setFresh(r.kit);
        setPending(r.pending && tries < 4);
        if (r.pending && tries++ < 4) timer = window.setTimeout(load, 12_000);
      } catch (e) {
        if (alive) {
          setPending(false);
          setError(e instanceof Error ? e.message : 'Could not open this chapter.');
        }
      }
    };
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
      kidSpeech.stop();
    };
  }, [target.readingId]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !document.fullscreenElement && onClose();
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-stone-900/70 p-2 sm:p-4" role="dialog" aria-modal="true" aria-label={`Slides and flashcards: ${target.chapterTitle}`}>
      <div id="teaching-kit" className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div className="flex items-center gap-2 border-b border-stone-200 px-4 py-3">
          <h2 className="min-w-0 flex-1 truncate text-base font-black text-stone-900">{target.chapterTitle}</h2>
          {!isStudent &&
            (['slides', 'cards'] as const).map((t) => (
              <button key={t} type="button" id={`kit-tab-${t}`} onClick={() => setTab(t)} className={`rounded-xl px-3 py-1.5 text-xs font-black ${tab === t ? 'bg-orange-500 text-white' : 'border border-stone-200'}`}>
                {t === 'slides' ? 'Slides' : 'Flashcards'}
              </button>
            ))}
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg border border-stone-200 p-1.5">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto p-4">
          {pending && (
            <p className="mb-3 flex items-center gap-2 text-xs font-bold text-stone-500">
              <Loader2 className="h-4 w-4 animate-spin" /> Shakthi Mitra is improving this from the chapter…
            </p>
          )}
          {fresh && (
            <button type="button" onClick={() => { setKit(fresh); setFresh(null); }} className="mb-3 w-full rounded-xl border border-violet-300 bg-violet-50 py-2 text-xs font-black text-violet-900">
              ✨ A better version is ready — show it
            </button>
          )}
          {error && <p className="text-sm font-bold text-rose-700">{error}</p>}
          {!kit && !error && <Loader2 className="mx-auto my-10 h-6 w-6 animate-spin text-orange-500" />}
          {kit && (tab === 'slides' ? <SlideView key={kit.source} kit={kit} /> : <CardView key={kit.source} kit={kit} isStudent={isStudent} />)}
        </div>
      </div>
    </div>
  );
};

const SlideBody: React.FC<{ slide: Slide; shown: boolean; onShow: () => void }> = ({ slide, shown, onShow }) => (
  <>
    <h3 className={`font-black text-orange-900 ${slide.kind === 'title' ? 'text-center text-[2em] leading-snug' : 'text-[1.4em] leading-snug'}`}>{slide.title}</h3>
    <ul className={`mt-4 space-y-2 leading-relaxed ${slide.kind === 'title' ? 'text-center text-stone-600' : ''}`}>
      {slide.bullets.map((b, i) => (
        <li key={i} className={slide.kind === 'quiz' ? `rounded-xl border-2 px-3 py-1.5 ${shown && b === slide.answer ? 'border-emerald-500 bg-emerald-50 font-black' : 'border-stone-200'}` : slide.kind === 'title' || slide.kind === 'text' ? '' : 'ml-5 list-disc'}>
          {slide.kind === 'quiz' ? `${String.fromCharCode(65 + i)}. ` : ''}
          {b}
        </li>
      ))}
    </ul>
    {slide.kind === 'quiz' && !shown && (
      <button type="button" onClick={onShow} className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white">
        Show the answer
      </button>
    )}
  </>
);

const SlideView: React.FC<{ kit: TeachingKit }> = ({ kit }) => {
  const [n, setN] = useState(0);
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const stage = React.useRef<HTMLDivElement>(null);
  const slide = kit.slides[Math.min(n, kit.slides.length - 1)];
  const go = useCallback((d: number) => {
    setN((v) => Math.min(kit.slides.length - 1, Math.max(0, v + d)));
    setShown(false);
  }, [kit.slides.length]);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight' || e.key === 'PageDown') go(1);
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(-1);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [go]);

  return (
    <div className="space-y-3">
      <div ref={stage} id="kit-slide" className="flex min-h-[18rem] flex-col justify-center overflow-y-auto rounded-2xl border-2 border-orange-200 bg-orange-50/40 p-5 text-base fullscreen:rounded-none fullscreen:border-0 fullscreen:bg-white fullscreen:p-16 fullscreen:text-3xl">
        <SlideBody slide={slide} shown={shown} onShow={() => setShown(true)} />
        <div className="mt-4 hidden items-center justify-between text-base fullscreen:flex [:fullscreen_&]:flex">
          <button type="button" onClick={() => go(-1)} className="rounded-xl border-2 border-stone-300 px-6 py-2">‹ Back</button>
          <span>{n + 1} / {kit.slides.length}</span>
          <button type="button" onClick={() => go(1)} className="rounded-xl border-2 border-stone-300 px-6 py-2">Next ›</button>
        </div>
      </div>
      {slide.note && <p className="rounded-xl bg-stone-100 px-3 py-2 text-xs text-stone-600">🗒️ {slide.note}</p>}
      <div className="flex items-center justify-between">
        <button type="button" id="kit-prev" onClick={() => go(-1)} disabled={n === 0} className="rounded-xl border border-stone-200 p-2 disabled:opacity-30" aria-label="Previous slide"><ChevronLeft className="h-5 w-5" /></button>
        <span id="kit-count" className="text-xs font-black text-stone-500">Slide {n + 1} of {kit.slides.length}</span>
        <button type="button" id="kit-next" onClick={() => go(1)} disabled={n === kit.slides.length - 1} className="rounded-xl border border-stone-200 p-2 disabled:opacity-30" aria-label="Next slide"><ChevronRight className="h-5 w-5" /></button>
      </div>
      <div className="flex flex-wrap gap-2">
        {stage.current !== null || document.fullscreenEnabled ? (
          <button type="button" onClick={() => void stage.current?.requestFullscreen?.().catch(() => setError('Full screen is not available on this device.'))} className="inline-flex items-center gap-1.5 rounded-xl bg-stone-900 px-3 py-2 text-xs font-black text-white">
            <Maximize className="h-3.5 w-3.5" /> Present
          </button>
        ) : null}
        <button
          type="button"
          id="kit-pptx"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError('');
            try {
              await downloadPptx(kit);
            } catch {
              setError('Could not make the PowerPoint file. Check your connection and try again.');
            }
            setBusy(false);
          }}
          className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-xs font-black disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />} PowerPoint
        </button>
        <button type="button" onClick={() => printHtml(deckHtml(kit))} className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-xs font-black">
          <Printer className="h-3.5 w-3.5" /> Print / PDF
        </button>
      </div>
      {error && <p className="text-xs font-bold text-rose-700">{error}</p>}
    </div>
  );
};

const scriptOf = (text: string) => (/[\u0C00-\u0C7F]/.test(text) ? 'Telugu' : /[\u0900-\u097F]/.test(text) ? 'Hindi' : 'English');
const say = (text: string) => {
  kidSpeech.stop();
  void kidSpeech.speakText(text, scriptOf(text)).catch(() => undefined);
};

const CardView: React.FC<{ kit: TeachingKit; isStudent: boolean }> = ({ kit, isStudent }) => {
  // Cards still to learn; "I know it" takes one out, "Again" sends it to the back.
  const [queue, setQueue] = useState<Flashcard[]>(kit.flashcards);
  const [flipped, setFlipped] = useState(false);
  const card = queue[0];
  const answer = (known: boolean) => {
    setFlipped(false);
    setQueue((q) => (known ? q.slice(1) : [...q.slice(1), q[0]]));
  };

  if (!kit.flashcards.length) return <p className="py-8 text-center text-sm text-stone-500">This chapter has no word meanings or questions to make cards from yet.</p>;

  return (
    <div className="space-y-3">
      {card ? (
        <>
          <button type="button" id="kit-card" onClick={() => setFlipped((f) => !f)} aria-live="polite" className={`flex min-h-[14rem] w-full flex-col items-center justify-center rounded-3xl border-2 p-6 text-center ${flipped ? 'border-emerald-300 bg-emerald-50' : 'border-orange-300 bg-orange-50'}`}>
            <span className="text-2xl font-black leading-relaxed text-stone-900">{flipped ? card.back : card.front}</span>
            {flipped && card.hint && <span className="mt-2 text-sm text-stone-600">{card.hint}</span>}
            <span className="mt-4 text-[11px] font-bold uppercase text-stone-400">{flipped ? 'Tap to see the question' : 'Tap to turn over'}</span>
          </button>
          <div className="flex items-center justify-between gap-2">
            <button type="button" onClick={() => say(flipped ? card.back : card.front)} className="rounded-xl border border-stone-200 p-2" aria-label="Read aloud"><Volume2 className="h-5 w-5" /></button>
            <button type="button" id="kit-again" onClick={() => answer(false)} className="flex-1 rounded-xl border-2 border-amber-300 py-2 text-sm font-black text-amber-800">Again 🔁</button>
            <button type="button" id="kit-known" onClick={() => answer(true)} className="flex-1 rounded-xl bg-emerald-600 py-2 text-sm font-black text-white">I know it ✓</button>
          </div>
          <p className="text-center text-xs font-bold text-stone-500">{queue.length} of {kit.flashcards.length} to learn</p>
        </>
      ) : (
        <div className="py-8 text-center">
          <p className="text-4xl">🎉</p>
          <p className="mt-2 text-sm font-black">You know all {kit.flashcards.length} cards!</p>
          <button type="button" onClick={() => setQueue(kit.flashcards)} className="mt-3 rounded-xl bg-orange-500 px-4 py-2 text-sm font-black text-white">Start again</button>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => { setFlipped(false); setQueue((q) => [...q].sort(() => Math.random() - 0.5)); }} className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-xs font-black">
          <Shuffle className="h-3.5 w-3.5" /> Shuffle
        </button>
        {!isStudent && (
          <button type="button" id="kit-print-cards" onClick={() => printHtml(flashcardsHtml(kit.title, kit.flashcards))} className="inline-flex items-center gap-1.5 rounded-xl border border-stone-300 px-3 py-2 text-xs font-black">
            <Printer className="h-3.5 w-3.5" /> Print cut-out cards
          </button>
        )}
      </div>
    </div>
  );
};
