import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Server,
  Activity,
  Cpu,
  Database,
  Building,
  Users,
  BookOpen,
  Lock,
  Mail,
  RefreshCw,
  Terminal,
  FileCheck,
  AlertTriangle,
  LogOut,
  Loader2,
} from 'lucide-react';
import { Flag } from 'lucide-react';
import { ReportsPanel } from './ReportsPanel';
import { authService } from '../../services/authService';
import { firebaseAuthService } from '../../services/firebaseAuthService';
import { firebaseAuth } from '../../services/firebase';
import { offlineStorage } from '../../services/offlineStorage';
import { soundEffects } from '../../services/soundEffects';
import { SchoolInfo, SystemTelemetry, AuditLog } from '../../types';
import { SystemCheckPanel } from './SystemCheckPanel';

interface SuperAdminPortalProps {
  onNavigate: (route: string) => void;
}

export const SuperAdminPortalPage: React.FC<SuperAdminPortalProps> = ({ onNavigate }) => {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [schools, setSchools] = useState<SchoolInfo[]>([]);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'schools' | 'telemetry' | 'audit_logs' | 'reports'>('overview');

  // Check if session is already superadmin
  useEffect(() => {
    const session = authService.getSession();
    if (session && session.role === 'superadmin') {
      setIsAuthorized(true);
      loadSystemData();
    }
  }, []);

  const loadSystemData = () => {
    setAuditLogs(offlineStorage.getAuditLogs());
    setSchools(offlineStorage.getSchools());

    // Fetch server telemetry. This endpoint is Firebase-auth-protected
    // (requireFirebaseUser + requireRole(['superadmin']) in server.ts), so
    // the current Firebase user's ID token has to go with it.
    (async () => {
      try {
        // After a reload Firebase restores the session asynchronously.
        await firebaseAuth?.authStateReady?.().catch(() => undefined);
        const idToken = await firebaseAuth?.currentUser?.getIdToken();
        const res = await fetch('/api/superadmin/telemetry', {
          headers: idToken ? { Authorization: `Bearer ${idToken}` } : {},
        });
        if (!res.ok) throw new Error(`Telemetry request failed (HTTP ${res.status}).`);
        setTelemetry(await res.json());
        setTelemetryError(null);
      } catch (error: any) {
        // Show that the numbers are unavailable rather than inventing any.
        setTelemetry(null);
        setTelemetryError(error?.message || 'Server telemetry is unavailable.');
      }
    })();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    soundEffects.playWordPop();
    setIsSubmitting(true);

    try {
      // Real Firebase Authentication, verified server-side by
      // requireFirebaseUser + requireRole(['superadmin']) — not a
      // client-side passkey comparison. The account must exist in
      // Firebase Auth with a Firestore users/{uid} doc carrying
      // role: 'superadmin' (see scripts/seedFirebase.ts).
      const session = await firebaseAuthService.loginWithPassword(
        email,
        password,
        'superadmin'
      );

      authService.saveSession(session);
      setIsAuthorized(true);
      soundEffects.playVictoryFanfare();
      loadSystemData();
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : 'Access Denied: Invalid SuperAdmin credentials.'
      );
      soundEffects.playTryAgain();
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogoutSuperadmin = () => {
    authService.logout();
    void firebaseAuthService.logout();
    setIsAuthorized(false);
    onNavigate('landing');
  };

  // Locked Gate View
  if (!isAuthorized) {
    return (
      <div className="min-h-screen bg-stone-950 text-stone-100 flex flex-col items-center justify-center p-4">
        <div className="max-w-md w-full bg-stone-900 border border-stone-800 rounded-3xl p-8 shadow-2xl space-y-6">
          <div className="flex flex-col items-center text-center space-y-3">
            <div className="w-16 h-16 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
              <ShieldAlert className="w-8 h-8" />
            </div>
            <div>
              <span className="text-[10px] font-black uppercase tracking-widest text-amber-500 bg-amber-500/10 px-2.5 py-0.5 rounded-full border border-amber-500/20">
                RESTRICTED SYSTEM ACCESS
              </span>
              <h1 className="text-xl font-black text-white mt-2">
                SuperAdmin Command Node (221B)
              </h1>
              <p className="text-xs text-stone-400 mt-1">
                Authorised State Directorate & System Architects only. Sign in
                with your Firebase SuperAdmin account.
              </p>
            </div>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold text-stone-300 uppercase mb-1">
                SuperAdmin Email
              </label>
              <div className="relative">
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="director@example.edu"
                  className="w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 text-sm focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500 font-mono"
                  autoFocus
                  autoComplete="username"
                  disabled={isSubmitting}
                />
                <Mail className="w-4 h-4 text-stone-500 absolute right-3.5 top-3.5" />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-stone-300 uppercase mb-1">
                Password
              </label>
              <div className="relative">
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 bg-stone-950 border border-stone-800 rounded-xl text-stone-100 text-sm focus:outline-hidden focus:border-amber-500 focus:ring-1 focus:ring-amber-500 font-mono"
                  autoComplete="current-password"
                  disabled={isSubmitting}
                />
                <Lock className="w-4 h-4 text-stone-500 absolute right-3.5 top-3.5" />
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3.5 bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-stone-950 font-black text-sm rounded-xl transition-all shadow-lg cursor-pointer flex items-center justify-center gap-2"
              id="btn-superadmin-auth"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Verifying...</span>
                </>
              ) : (
                <span>Sign In to SuperAdmin Node</span>
              )}
            </button>
          </form>

          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => onNavigate('landing')}
              className="text-xs text-stone-500 hover:text-stone-300 cursor-pointer"
            >
              ← Return to Public Homepage
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-stone-950 text-stone-100 flex flex-col font-sans">
      {/* SuperAdmin Header */}
      <header className="bg-stone-900 border-b border-stone-800 px-6 py-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500 text-stone-950 flex items-center justify-center font-black text-lg">
            🛡️
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-black text-white">Pathana Shakthi SuperAdmin</h1>
              <span className="text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40 px-2 py-0.5 rounded-md">
                URI: /superadmin221b
              </span>
            </div>
            <p className="text-xs text-stone-400">
              State Directorate Primary Literacy Telemetry & System Infrastructure
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={loadSystemData}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stone-800 hover:bg-stone-700 text-stone-200 text-xs font-semibold border border-stone-700 transition-all cursor-pointer"
            title="Refresh Real-Time Telemetry"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Refresh</span>
          </button>

          <button
            type="button"
            onClick={handleLogoutSuperadmin}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-950/80 hover:bg-rose-900 text-rose-200 text-xs font-semibold border border-rose-800 transition-all cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Exit Node</span>
          </button>
        </div>
      </header>

      {/* Navigation Sub-bar */}
      <div className="bg-stone-900/60 border-b border-stone-800/80 px-4 sm:px-6 py-2 flex gap-2 overflow-x-auto">
        {(
          [
            { id: 'overview', label: 'System Overview', icon: Activity },
            { id: 'schools', label: 'Multi-School Network', icon: Building },
            { id: 'telemetry', label: 'Gemini AI Telemetry', icon: Cpu },
            { id: 'audit_logs', label: 'System Audit Logs', icon: Terminal },
            { id: 'reports', label: 'Reports & requests', icon: Flag },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                soundEffects.playWordPop();
                setActiveTab(tab.id);
              }}
              className={`flex shrink-0 items-center gap-2 whitespace-nowrap px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                isActive
                  ? 'bg-amber-500 text-stone-950 font-black'
                  : 'text-stone-400 hover:text-stone-100 hover:bg-stone-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* Main Content Area */}
      <main className="flex-1 p-6 max-w-7xl mx-auto w-full space-y-6">
        {activeTab === 'reports' && <ReportsPanel />}
        {activeTab === 'overview' && (
          <div className="space-y-6">
            <SystemCheckPanel />
            {/* Top Stat Bento Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-2xl bg-stone-900 border border-stone-800 space-y-1">
                <div className="flex items-center justify-between text-stone-400 text-xs font-semibold">
                  <span>Server Status</span>
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-ping" />
                </div>
                <p className={`text-2xl font-black ${telemetry ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {telemetry ? 'OPERATIONAL' : 'UNREACHABLE'}
                </p>
                <p className="text-[11px] text-stone-500">
                  {telemetry
                    ? `Up ${Math.floor((telemetry.uptimeSeconds || 0) / 60)} min since last restart`
                    : telemetryError || 'Loading…'}
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-stone-900 border border-stone-800 space-y-1">
                <div className="flex items-center justify-between text-stone-400 text-xs font-semibold">
                  <span>AI Engines</span>
                  <Cpu className="w-4 h-4 text-amber-400" />
                </div>
                <p className="text-lg font-black text-amber-400 truncate">
                  {telemetry?.lastTextModelUsed || '—'}
                </p>
                <p className="text-[11px] text-stone-500">
                  {telemetry
                    ? `OCR: ${telemetry.providers?.ocr} · Text AI: ${telemetry.providers?.text} · Voice: ${telemetry.providers?.speech}`
                    : '—'}
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-stone-900 border border-stone-800 space-y-1">
                <div className="flex items-center justify-between text-stone-400 text-xs font-semibold">
                  <span>Schools with Accounts</span>
                  <Building className="w-4 h-4 text-sky-400" />
                </div>
                <p className="text-2xl font-black text-sky-400">{telemetry?.schoolsWithAccounts ?? '—'}</p>
                <p className="text-[11px] text-stone-500">
                  {telemetry?.facultyAccounts ?? '—'} faculty accounts
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-stone-900 border border-stone-800 space-y-1">
                <div className="flex items-center justify-between text-stone-400 text-xs font-semibold">
                  <span>Published Textbook Chapters</span>
                  <Activity className="w-4 h-4 text-purple-400" />
                </div>
                <p className="text-2xl font-black text-purple-400">{telemetry?.publishedReadings ?? '—'}</p>
                <p className="text-[11px] text-stone-500">Available to students</p>
              </div>
            </div>

            {/* Infrastructure Details */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-4">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <Database className="w-4 h-4 text-amber-400" />
                  <span>Published Chapters by Language</span>
                </h2>
                <div className="space-y-3 text-xs">
                  {(['English', 'Telugu', 'Hindi'] as const).map((language) => (
                    <div
                      key={language}
                      className="flex items-center justify-between p-3 rounded-xl bg-stone-950 border border-stone-800"
                    >
                      <p className="font-bold text-stone-200">{language}</p>
                      <span className="px-2 py-0.5 rounded bg-stone-800 text-stone-200 border border-stone-700 font-bold">
                        {telemetry ? telemetry.publishedByLanguage?.[language] ?? 0 : '—'} chapters
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-4">
                <h2 className="text-base font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <span>Security & System Health Controls</span>
                </h2>
                <div className="space-y-3 text-xs">
                  <div className="p-3 rounded-xl bg-stone-950 border border-stone-800 space-y-1">
                    <p className="font-bold text-stone-200">SuperAdmin Security Isolation</p>
                    <p className="text-stone-400 text-[11px]">
                      Every session here is a real Firebase-authenticated account verified
                      server-side against a superadmin role claim — not a client-side
                      passkey. The <code>/superadmin221b</code> URI just keeps this login
                      form out of the public navbars; it is not itself the access control.
                    </p>
                  </div>
                  <div className="p-3 rounded-xl bg-stone-950 border border-stone-800 space-y-1">
                    <p className="font-bold text-stone-200">Voice Engine</p>
                    <p className="text-stone-400 text-[11px]">
                      {telemetry
                        ? `Sarvam ${telemetry.sarvamConfigured ? 'configured' : 'not configured'} · Gemini fallback ${telemetry.geminiConfigured ? 'configured' : 'not configured'}`
                        : '—'}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Multi-School Network Tab */}
        {activeTab === 'schools' && (
          <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-white">Registered Multi-School Nodes</h2>
                <p className="text-xs text-stone-400">
                  Government & Model Primary Schools under State Literacy Supervision
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {schools.map((s) => (
                <div key={s.id} className="p-4 rounded-2xl bg-stone-950 border border-stone-800 space-y-2.5">
                  <div className="flex items-start justify-between">
                    <div>
                      <h3 className="text-sm font-black text-white">{s.name}</h3>
                      <p className="text-[11px] text-stone-400">{s.district}, {s.state} • Code: {s.code}</p>
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/30">
                      {s.type}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-stone-800 text-[11px]">
                    <div>
                      <span className="text-stone-500 block">Students:</span>
                      <span className="font-bold text-stone-200">{s.totalStudents} enrolled</span>
                    </div>
                    <div>
                      <span className="text-stone-500 block">Teachers:</span>
                      <span className="font-bold text-stone-200">{s.totalTeachers} staff</span>
                    </div>
                    <div>
                      <span className="text-stone-500 block">Headmaster:</span>
                      <span className="font-bold text-stone-200 truncate block">{s.headmasterName}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Telemetry Tab */}
        {activeTab === 'telemetry' && (
          <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-6">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Cpu className="w-4 h-4 text-amber-400" />
              <span>OCR & AI Processing (since last server restart)</span>
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-stone-950 border border-stone-800">
                <span className="text-xs text-stone-500 block">Textbook OCR Scans</span>
                <span className="text-2xl font-black text-white">{telemetry?.totalOcrScans ?? '—'}</span>
              </div>
              <div className="p-4 rounded-xl bg-stone-950 border border-stone-800">
                <span className="text-xs text-stone-500 block">AI Stories Generated</span>
                <span className="text-2xl font-black text-amber-400">{telemetry?.totalStoriesGenerated ?? '—'}</span>
              </div>
              <div className="p-4 rounded-xl bg-stone-950 border border-stone-800">
                <span className="text-xs text-stone-500 block">Pronunciation Evaluations</span>
                <span className="text-2xl font-black text-emerald-400">{telemetry?.totalSpeechEvaluations ?? '—'}</span>
              </div>
            </div>
            {telemetryError && <p className="text-xs text-rose-400">{telemetryError}</p>}
          </div>
        )}

        {/* Audit Logs Tab */}
        {activeTab === 'audit_logs' && (
          <div className="bg-stone-900 border border-stone-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Terminal className="w-4 h-4 text-amber-400" />
                <span>Live System Audit Logs</span>
              </h2>
            </div>

            <div className="space-y-2 font-mono text-xs max-h-96 overflow-y-auto pr-2">
              {auditLogs.map((log) => (
                <div key={log.id} className="p-3 rounded-xl bg-stone-950 border border-stone-800 space-y-1">
                  <div className="flex items-center justify-between text-stone-400 text-[11px]">
                    <span className="text-amber-400 font-bold">{log.action}</span>
                    <span>{new Date(log.timestamp).toLocaleString()}</span>
                  </div>
                  <p className="text-stone-300">{log.details}</p>
                  <div className="flex items-center gap-2 text-[10px] text-stone-500">
                    <span>User: {log.user}</span>
                    <span>•</span>
                    <span>Role: {log.role}</span>
                    <span>•</span>
                    <span className="text-emerald-400">{log.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
