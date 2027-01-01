import React, { useEffect, useState } from 'react';
import { Eye, EyeOff, Hash, Loader2, Lock, School } from 'lucide-react';
import { t, UiLang } from '../../data/uiStrings';
import { deviceUiLang, setDeviceUiLang } from '../../services/kidPrefs';
import { LanguageSwitch } from '../easy/EasyBits';

const SCHOOL_KEY = 'ps_school_id';
const remembered = () => {
  try {
    return localStorage.getItem(SCHOOL_KEY) || '';
  } catch {
    return '';
  }
};

const FIELD = 'w-full rounded-2xl border-2 border-stone-200 bg-white py-2.5 pl-11 pr-4 text-lg font-black text-stone-900 outline-none transition-all focus:border-orange-400 focus:ring-4 focus:ring-orange-100';
const LABEL = 'block text-xs font-black uppercase tracking-wide text-stone-600';

// Student sign-in: choose the school (remembered on the device), then roll
// number and password. The class is asked only when two children share both.
export const StudentSignInFields: React.FC<{
  schoolId: string;
  onSchoolChange: (schoolId: string) => void;
  rollNumber: string;
  onRollChange: (roll: string) => void;
  password: string;
  onPasswordChange: (password: string) => void;
  classNeeded: boolean;
  grade: string;
  onGradeChange: (grade: string) => void;
}> = ({ schoolId, onSchoolChange, rollNumber, onRollChange, password, onPasswordChange, classNeeded, grade, onGradeChange }) => {
  const [schools, setSchools] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState('');
  const [show, setShow] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [lang, setLang] = useState<UiLang>(() => deviceUiLang());

  useEffect(() => {
    let cancelled = false;
    setError('');
    fetch('/api/auth/schools')
      .then(async (r) => {
        const data = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(data.error || 'Could not load the schools.');
        if (cancelled) return;
        const list: { id: string; name: string }[] = data.schools || [];
        setSchools(list);
        const saved = remembered();
        onSchoolChange(list.some((s) => s.id === saved) ? saved : list.length === 1 ? list[0].id : '');
      })
      .catch((e) => !cancelled && setError(e instanceof Error ? e.message : 'Could not load the schools.'));
    return () => {
      cancelled = true;
    };
    // Loaded once per screen (and again on "Try again").
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-black uppercase tracking-wide text-stone-500">🗣️ {t(lang, 'chooseLanguage')}</span>
        <LanguageSwitch
          id="login-language"
          lang={lang}
          onChange={(l) => {
            setLang(l);
            setDeviceUiLang(l);
          }}
        />
      </div>

      <label className={LABEL}>
        School
        <span className="relative mt-1 block">
          <School className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400" />
          <select
            id="student-school"
            value={schoolId}
            onChange={(e) => {
              onSchoolChange(e.target.value);
              try {
                localStorage.setItem(SCHOOL_KEY, e.target.value);
              } catch {
                /* remembering the school is optional */
              }
            }}
            className={FIELD}
          >
            <option value="">{schools ? 'Choose your school' : 'Loading…'}</option>
            {(schools || []).map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
          {!schools && !error && <Loader2 className="absolute right-8 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-stone-400" />}
        </span>
      </label>
      {error && (
        <p className="text-xs font-bold text-rose-700">
          {error}{' '}
          <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </p>
      )}

      <label className={LABEL}>
        Roll number
        <span className="relative mt-1 block">
          <Hash className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400" />
          <input
            id="student-roll-input"
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            value={rollNumber}
            onChange={(e) => onRollChange(e.target.value)}
            placeholder="e.g. 7"
            className={FIELD}
          />
        </span>
      </label>

      <label className={LABEL}>
        Password
        <span className="relative mt-1 block">
          <Lock className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-stone-400" />
          <input
            id="student-password-input"
            type={show ? 'text' : 'password'}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={password}
            onChange={(e) => onPasswordChange(e.target.value)}
            placeholder="From your sign-in card"
            className={`${FIELD} pr-12`}
          />
          <button type="button" aria-label={show ? 'Hide password' : 'Show password'} onClick={() => setShow((v) => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-stone-500">
            {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </span>
      </label>

      {classNeeded && (
        <label className={LABEL}>
          Your class
          <select id="student-class" value={grade} onChange={(e) => onGradeChange(e.target.value)} className={`${FIELD} mt-1 pl-4`}>
            <option value="">Choose your class</option>
            {Array.from({ length: 10 }, (_, i) => `Class ${i + 1}`).map((g) => (
              <option key={g} value={g}>{g}</option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
};
