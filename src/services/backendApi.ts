import {
  PublishedReading,
  PublishedReadingImage,
  PublishedBookSummary,
  PublishedReadingSummary,
  TextbookChapterAnalysis,
  UnitWorkbook,
  UserSession,
} from '../types';
import { firebaseAuth } from './firebase';
import { withOffline } from './offlineCache';
import type { BookActivities } from '../data/bookActivities';
import type { TeachingKit } from '../data/teachingKit';
import type { AssessmentEntry, AssessmentRound } from '../data/registers';
import type { ChapterStats, LabStats, MapReading, PlanEntry, PlanUpdate } from '../data/curriculumMap';
import type { FlnCheck, FlnResult, FlnSummary, OrfNorm, WRITING_RUBRIC } from '../data/flnCheck';
import { addReadingImages, publishBookInSteps } from './textbookSteps';
import type { ReadingLevel } from '../data/readingLevels';
import type { UiLang } from '../data/uiStrings';
import type { Competency, CompetencyStatus } from '../data/competencies';
import type { ChapterExplainer } from '../data/explainer';

export async function authHeaders(): Promise<Record<string, string>> {
  // Right after a page load Firebase is still restoring the signed-in user;
  // without waiting, the first requests go out with no token (401).
  await firebaseAuth?.authStateReady?.().catch(() => undefined);
  const user = firebaseAuth?.currentUser;
  if (!user) return {};
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  const auth = await authHeaders();
  Object.entries(auth).forEach(([key, value]) => headers.set(key, value));

  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, { ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || `Request failed: ${response.status}`);
  return data as T;
}

export interface ClassStudentRow {
  id: string;
  name: string;
  grade: string;
  rollNumber: string;
  avatar: string;
  stars: number;
  streakDays: number;
  lastActiveDate: string;
  totalMinutesRead: number;
  overallAccuracy: number;
  averageWPM: number;
  sessionsCount: number;
  wordsPracticed: number;
  gamesCompleted: number;
  labProgress: Record<string, { stars: number; bestScore: number; total: number; plays: number; subject?: string }>;
  /** Chapter practice, first tries per kind (src/data/practice.ts). */
  practice?: Record<string, { right: number; total: number }>;
  struggledWords: { word: string; count: number }[];
  /** Level the reader uses, and the teacher's choice (null = automatic). */
  readingLevel?: ReadingLevel;
  readingLevelSet?: ReadingLevel | null;
  /** Easy mode ("on"/"off", null = automatic) and the child's screen language. */
  easyMode?: 'on' | 'off' | null;
  appLanguage?: UiLang | null;
}

export type SupportStatus = 'need_help' | 'go_ahead' | 'very_good';

export interface WorkAssignment {
  kind: 'reading' | 'workbook' | 'activities' | 'practice' | 'fln' | 'lab' | 'english1' | 'dictionary';
  id: string;
  title: string;
}

export interface UnitResponseSummary {
  readingId: string;
  chapterTitle?: string;
  subject?: string;
  step?: string;
  blanksCorrect?: number;
  blanksTotal?: number;
  questionsKnown?: number;
  questionsTotal?: number;
  exercisesRight?: number;
  exercisesTotal?: number;
  exerciseSections?: Record<string, [number, number]>;
  writingDone?: number;
  oralDone?: number;
  outcomes?: number[];
  reflection?: { feeling?: string; note?: string };
  needHelp?: boolean;
  helpQuestion?: string;
  resolved?: boolean;
  teacherReply?: { text: string; at: string; by?: string } | null;
  activityDone?: boolean;
  done?: boolean;
  updatedAt?: string;
}

export interface SupportStudent {
  id: string;
  name: string;
  avatar: string;
  rollNumber: string;
  readingLevel: ReadingLevel;
  overallAccuracy: number;
  averageWPM: number;
  sessionsCount: number;
  lastActiveDate: string;
  stars: number;
  struggledWords: string[];
  status: SupportStatus;
  reasons: string[];
  questions: { readingId: string; chapterTitle: string; question: string; at: string }[];
  latestUnit: UnitResponseSummary | null;
  units: UnitResponseSummary[];
  messages: { id: string; text: string; assign: WorkAssignment | null; createdAt: string; seenAt: string | null; teacherName?: string }[];
}

export interface ClassCompetencies {
  grade: string;
  competencies: (Competency & { labs: string[]; idea: string })[];
  students: {
    id: string;
    name: string;
    avatar: string;
    rollNumber: string;
    readingLevel: ReadingLevel;
    labProgress: Record<string, { stars?: number }>;
    status: Record<string, CompetencyStatus>;
  }[];
  summary: Record<string, Record<CompetencyStatus, number>>;
}

export type TodayGoalId = 'read' | 'workbook' | 'words' | 'play';
export interface TodayClass {
  grade: string;
  day: string;
  counts: { children: number; activeToday: number; openQuestions: number; childrenWithQuestions: number; pendingWork: number; awayThreeDays: number };
  goals: { id: TodayGoalId; icon: string; name: string; done: number; total: number }[];
  children: {
    id: string;
    name: string;
    avatar: string;
    rollNumber: string;
    readingLevel: ReadingLevel;
    done: Record<TodayGoalId, boolean>;
    doneCount: number;
    openQuestions: number;
    pendingWork: number;
    daysAway: number | null;
  }[];
  nextChapters: { readingId: string; bookTitle: string; chapterTitle: string; subject: string; readBy: number }[];
  groups: { level: ReadingLevel; studentIds: string[]; plan: string; work: WorkAssignment | null }[];
  focus: { id: string; icon: string; short: string; idea: string; practice: WorkAssignment | null; notAchieved: number; beginning: number }[];
}

export interface ClassReport {
  grade: string;
  period: 'day' | 'week' | 'month';
  from: string;
  to: string;
  reading: { sessions: number; readers: number; minutes: number; accuracy: number | null; prevAccuracy: number | null; wpm: number | null; chapters: { title: string; times: number }[] };
  activeChildren: number;
  totalChildren: number;
  perDay: { day: string; readings: number; active: number }[];
  workbooks: { worked: number; finished: number; helpAsked: number; helpAnswered: number };
  work: { messages: number; given: number; done: number; seen: number };
  followUps: { studentId: string; name: string; given: number; done: number; accuracyBefore: number | null; accuracyAfter: number | null; improved: boolean | null }[];
  attention: { studentId: string; name: string; reasons: string[] }[];
  competencies: { short: string; icon: string; achieved: number; total: number }[];
  priorities: string[];
}

export interface SupportBoard {
  grade: string;
  groups: Record<SupportStatus, SupportStudent[]>;
}

export interface TeacherMessage {
  id: string;
  text: string;
  assign: WorkAssignment | null;
  teacherName: string;
  chapterTitle: string | null;
  createdAt: string;
  seenAt: string | null;
  doneAt: string | null;
}

export interface ClassOverview {
  grade: string;
  totals: {
    students: number;
    activeThisWeek: number;
    sessions: number;
    minutes: number;
    averageAccuracy: number | null;
    averageWPM: number | null;
    stars: number;
    gamesCompleted: number;
    wordsPracticed: number;
  };
  daily: { day: string; sessions: number; readers: number; accuracy: number | null }[];
  subjects: { subject: string; sessions: number; accuracy: number }[];
  bands: { band: string; students: number }[];
  levels?: { level: ReadingLevel; students: number }[];
  struggledWords: { word: string; count: number }[];
  students: ClassStudentRow[];
  insights: { tone: 'cheer' | 'think' | 'happy'; text: string }[];
}

export interface RegisterStudent {
  id: string;
  name: string;
  rollNumber: string;
  avatar: string;
}

export interface ClassStudentDetail {
  student: ClassStudentRow;
  sessions: {
    date: string;
    storyTitle: string;
    subject: string;
    language: string;
    accuracyRate: number;
    wpm: number;
    durationSeconds: number;
    starsEarned: number;
    struggledWords: string[];
  }[];
  words: { word: string; language: string; accuracy: number; date: string }[];
  /** Latest chapter practice tries (first tries right / items). */
  practice?: { chapterTitle: string; right: number; total: number; results: Record<string, { right: number; total: number }>; day: string }[];
  accuracyTrend: { date: string; accuracy: number }[];
  averageAccuracy: number;
}

export interface ClassPlan {
  summary: string;
  actions: { title: string; detail: string; students: string[] }[];
  wordsToPractise: string[];
  generatedAt: string;
}

export interface RosterStudent {
  id: string;
  name: string;
  grade?: string;
  rollNumber: string;
  avatar: string;
  active: boolean;
  lastActiveDate: string;
  sessionsCount: number;
  hasPin?: boolean;
}

export interface SchoolTeacher {
  uid: string;
  name: string;
  email: string;
  avatar: string;
  designation: string;
  grades: string[];
  active: boolean;
  lastSignInAt: string | null;
  books?: number;
  chapters?: number;
  lastPublishedAt?: string | null;
}

// GET /api/class/:grade/fln (server/flnRoutes.ts).
export interface ClassFlnChapter {
  readingId: string;
  chapterTitle: string;
  checked: number;
  medianWcpm: number | null;
  meetsNorm: number | null;
  comprehension: number | null;
  writingDone: number;
  writingMarked: number;
}

export interface ClassFlnChild {
  id: string;
  name: string;
  rollNumber: string;
  avatar: string;
  result: FlnResult | null;
  summary: FlnSummary;
}

// GET /api/school/registers (server/schoolRegisters.ts, keep in sync by hand).
export interface ClassRegisterRollup {
  grade: string;
  children: number;
  attendance: { days: number; percent: number | null; below75: number; awayLast3: string[] };
  fln: {
    round: AssessmentRound | null;
    assessed: number;
    readingWordPlus: number;
    readingParagraphPlus: number;
    readingStory: number;
    mathsAddSubPlus: number;
    reading: Record<string, number>;
    maths: Record<string, number>;
    movedUp: number | null;
    movedDown: number | null;
    since: AssessmentRound | null;
  };
  curriculum: { total: number; taught: number; now: number; late: number; unplanned: number };
}

export interface SchoolRegisters {
  school: { id: string; name: string };
  month: string;
  year: string;
  classes: ClassRegisterRollup[];
  totals: {
    children: number;
    attendancePercent: number | null;
    assessed: number;
    readingParagraphPlus: number;
    mathsAddSubPlus: number;
    taught: number;
    chapters: number;
  };
  notes: string[];
}

export interface SchoolOverview {
  school: { id: string; name: string; code: string; district: string; state: string; board: string; headmasterName: string };
  totals: {
    students: number;
    activeThisWeek: number;
    readings14d: number;
    readingsTotal: number;
    averageAccuracy: number | null;
    minutes: number;
    stars: number;
    books: number;
    chapters: number;
    teachers: number;
  };
  daily: { day: string; sessions: number; readers: number }[];
  classes: {
    grade: string;
    students: number;
    activeThisWeek: number;
    readings14d: number;
    averageAccuracy: number | null;
    needHelp: number;
    books: number;
    chapters: number;
    teachers: string[];
  }[];
  teachers: SchoolTeacher[];
  insights: { tone: 'cheer' | 'think' | 'happy'; text: string }[];
}

export interface OxfordEntry {
  word: string;
  partOfSpeech: string;
  definition: string;
  example?: string;
  phonetic?: string;
  source: 'oxford';
}

export interface TutorReply {
  answer: string;
  followUps: string[];
}

export interface DeletionMatch { type: 'student' | 'staff'; id: string; label: string }
export interface ReportsInbox {
  reports: Array<{ id: string; kind: string; role: string; question: string; answer: string; status: string; createdAt: string }>;
  requests: Array<{ id: string; name?: string; role?: string; school?: string; classAndRoll?: string; contact?: string; note?: string; signedIn?: boolean; status: string; createdAt: string }>;
}

export const backendApi = {
  // AI answers people report, and data deletion requests (server/reportRoutes.ts).
  reports: {
    answer: (report: { kind: 'tutor' | 'agent'; answer: string; question?: string }) =>
      apiFetch<{ ok: boolean }>('/api/reports', { method: 'POST', body: JSON.stringify(report) }),
    requestDeletion: () => apiFetch<{ ok: boolean }>('/api/account/deletion-request', { method: 'POST', body: '{}' }),
    inbox: () => apiFetch<ReportsInbox>('/api/superadmin/reports'),
    close: (kind: 'report' | 'request', id: string) =>
      apiFetch<{ ok: boolean }>(`/api/superadmin/reports/${kind}/${encodeURIComponent(id)}`, { method: 'PATCH', body: '{}' }),
    matches: (id: string) => apiFetch<{ matches: DeletionMatch[] }>(`/api/superadmin/deletion-requests/${encodeURIComponent(id)}/matches`),
    erase: (id: string, person: DeletionMatch) =>
      apiFetch<{ ok: boolean; removed: number }>(`/api/superadmin/deletion-requests/${encodeURIComponent(id)}/erase`, {
        method: 'POST',
        body: JSON.stringify({ type: person.type, personId: person.id }),
      }),
  },

  dictionary: {
    lookup: (words: string[]) =>
      apiFetch<{ oxford: boolean; entries: Record<string, OxfordEntry | null> }>('/api/dictionary/lookup', {
        method: 'POST',
        body: JSON.stringify({ words }),
      }),
  },
  tutor: {
    ask: (payload: { question: string; context?: { kind: string; title?: string; text?: string; word?: string; language?: string } }) =>
      apiFetch<TutorReply>('/api/tutor/ask', { method: 'POST', body: JSON.stringify(payload) }),
  },
  classDashboard: {
    overview: (grade: string) => apiFetch<ClassOverview>(`/api/class/${encodeURIComponent(grade)}/overview`),
    student: (grade: string, id: string) =>
      apiFetch<ClassStudentDetail>(`/api/class/${encodeURIComponent(grade)}/students/${encodeURIComponent(id)}`),
  },

  // FLN checks (server/flnRoutes.ts): the child's own results and parts, the teacher's view and marks.
  fln: {
    mine: () => apiFetch<{ results: Record<string, FlnResult> }>('/api/student/fln'),
    save: (readingId: string, body: Record<string, unknown>) =>
      apiFetch<{ success: boolean; result: FlnResult }>(`/api/student/fln/${encodeURIComponent(readingId)}`, { method: 'POST', body: JSON.stringify(body) }),
    classChapters: (grade: string) =>
      apiFetch<{ classSize: number; chapters: ClassFlnChapter[] }>(`/api/class/${encodeURIComponent(grade)}/fln`),
    classChapter: (grade: string, readingId: string) =>
      apiFetch<{ readingId: string; rubric: typeof WRITING_RUBRIC; children: ClassFlnChild[] }>(
        `/api/class/${encodeURIComponent(grade)}/fln?readingId=${encodeURIComponent(readingId)}`
      ),
    mark: (
      grade: string,
      studentId: string,
      readingId: string,
      body: { answers?: Record<string, number | null>; writing?: { rubric: Record<string, number>; note?: string } }
    ) =>
      apiFetch<{ success: boolean; result: FlnResult; summary: FlnSummary }>(
        `/api/class/${encodeURIComponent(grade)}/fln/${encodeURIComponent(studentId)}/${encodeURIComponent(readingId)}`,
        { method: 'PATCH', body: JSON.stringify(body) }
      ),
  },

  // The teacher's registers (server/registerRoutes.ts, src/data/registers.ts).
  registers: {
    attendance: (grade: string, day: string) =>
      apiFetch<{
        day: string;
        students: RegisterStudent[];
        record: { present: string[]; markedAt: string | null } | null;
        suggested: string[];
      }>(`/api/class/${encodeURIComponent(grade)}/attendance?day=${encodeURIComponent(day)}`),
    saveAttendance: (grade: string, day: string, present: string[]) =>
      apiFetch<{ success: boolean; present: number; absent: number }>(`/api/class/${encodeURIComponent(grade)}/attendance`, {
        method: 'PUT',
        body: JSON.stringify({ day, present }),
      }),
    attendanceMonth: (grade: string, month: string) =>
      apiFetch<{ month: string; students: RegisterStudent[]; records: Record<string, string[]> }>(
        `/api/class/${encodeURIComponent(grade)}/attendance/month?month=${encodeURIComponent(month)}`
      ),
    assessments: (grade: string, year?: string) =>
      apiFetch<{
        grade: string;
        year: string;
        students: RegisterStudent[];
        suggested: Record<string, AssessmentEntry>;
        rounds: Record<AssessmentRound, { entries: Record<string, AssessmentEntry>; language: string; savedAt: string | null } | null>;
      }>(`/api/class/${encodeURIComponent(grade)}/assessments${year ? `?year=${encodeURIComponent(year)}` : ''}`),
    saveAssessment: (grade: string, round: AssessmentRound, year: string, language: string, entries: Record<string, AssessmentEntry>) =>
      apiFetch<{ success: boolean; saved: number }>(`/api/class/${encodeURIComponent(grade)}/assessments/${round}`, {
        method: 'PUT',
        body: JSON.stringify({ year, language, entries }),
      }),
  },

  // The class's curriculum map and year plan (server/curriculumRoutes.ts, src/data/curriculumMap.ts).
  curriculumMap: {
    get: (grade: string, year?: string) =>
      apiFetch<{
        grade: string;
        year: string;
        classSize: number;
        readings: (MapReading & { language: string })[];
        stats: Record<string, ChapterStats>;
        labStats: Record<string, LabStats>;
        plan: Record<string, PlanEntry>;
        fln?: Record<string, ClassFlnChapter>;
      }>(`/api/class/${encodeURIComponent(grade)}/curriculum${year ? `?year=${encodeURIComponent(year)}` : ''}`),
    savePlan: (grade: string, year: string, entries: Record<string, PlanUpdate>) =>
      apiFetch<{ success: boolean; changed: number }>(`/api/class/${encodeURIComponent(grade)}/curriculum/plan`, {
        method: 'PUT',
        body: JSON.stringify({ year, entries }),
      }),
  },

  // The teacher's support loop: Need Help / Go Ahead / Very Good, answers and work.
  support: {
    board:(grade: string) => apiFetch<SupportBoard>(`/api/class/${encodeURIComponent(grade)}/support`),
    reply: (grade: string, studentId: string, body: { text: string; readingId?: string; chapterTitle?: string; assign?: WorkAssignment | null }) =>
      apiFetch<{ ok: boolean }>(`/api/class/${encodeURIComponent(grade)}/support/${encodeURIComponent(studentId)}/reply`, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    report: (grade: string, period: 'day' | 'week' | 'month', day: string) =>
      apiFetch<ClassReport>(`/api/class/${encodeURIComponent(grade)}/report?period=${period}&day=${encodeURIComponent(day)}`),
    competencies: (grade: string) => apiFetch<ClassCompetencies>(`/api/class/${encodeURIComponent(grade)}/competencies`),
    assign: (grade: string, body: { studentIds: string[]; text: string; assign: WorkAssignment | null }) =>
      apiFetch<{ ok: boolean; sent: number }>(`/api/class/${encodeURIComponent(grade)}/assign`, { method: 'POST', body: JSON.stringify(body) }),
  },

  // Plan the Day for one or more classes (multi-grade), on the teacher's own day.
  teacherToday: (grades: string[], day: string) =>
    apiFetch<{ day: string; classes: TodayClass[] }>(
      `/api/teacher/today?grades=${encodeURIComponent(grades.join(','))}&day=${encodeURIComponent(day)}`
    ),

  classSettings: {
    get: (grade: string) => apiFetch<{ unlockInOrder: boolean }>(`/api/class/${encodeURIComponent(grade)}/settings`),
    set: (grade: string, change: { unlockInOrder: boolean }) =>
      apiFetch<{ unlockInOrder: boolean }>(`/api/class/${encodeURIComponent(grade)}/settings`, { method: 'PATCH', body: JSON.stringify(change) }),
    mine: () => apiFetch<{ unlockInOrder: boolean }>('/api/student/class-settings'),
  },

  studentMessages: {
    list: () => apiFetch<{ messages: TeacherMessage[] }>('/api/student/messages'),
    mark: (id: string, change: { seen?: boolean; done?: boolean }) =>
      apiFetch<{ ok: boolean }>(`/api/student/messages/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify(change) }),
  },

  classPlan: (grade: string, refresh = false) =>
    apiFetch<ClassPlan>(`/api/class/${encodeURIComponent(grade)}/plan`, { method: 'POST', body: JSON.stringify({ refresh }) }),
  school: {
    overview: () => apiFetch<SchoolOverview>('/api/school/overview'),
    registers: (month: string) => apiFetch<SchoolRegisters>(`/api/school/registers?month=${encodeURIComponent(month)}`),
    myClasses: () => apiFetch<{ grades: string[] }>('/api/school/my-classes'),
    signInCode: () => apiFetch<{ code: string; schoolName: string }>('/api/school/sign-in-code'),
    resetSignInCode: () => apiFetch<{ code: string; schoolName: string }>('/api/school/sign-in-code/reset', { method: 'POST', body: '{}' }),
    roster: (grade: string) =>
      apiFetch<{ grade: string; students: RosterStudent[]; nextRoll: string }>(`/api/school/students?grade=${encodeURIComponent(grade)}`),
    addStudent: (input: { grade: string; name: string; rollNumber: string; avatar: string }) =>
      apiFetch<{ student: RosterStudent }>('/api/school/students', { method: 'POST', body: JSON.stringify(input) }),
    updateStudent: (
      id: string,
      changes: Partial<{
        name: string; grade: string; rollNumber: string; avatar: string; active: boolean; readingLevel: ReadingLevel | 'auto';
        easyMode: 'on' | 'off' | 'auto'; appLanguage: UiLang | 'auto' | string;
        pin: 'new' | 'remove';
      }>
    ) =>
      apiFetch<{ student: RosterStudent; pin?: string }>(`/api/school/students/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) }),
    classPins: (grade: string, action: 'new' | 'remove') =>
      apiFetch<{ grade: string; pins: { id: string; rollNumber: string; pin: string }[]; count: number }>('/api/school/students/pins', { method: 'POST', body: JSON.stringify({ grade, action }) }),
    addTeacher: (input: { name: string; email: string; grades: string[]; designation?: string }) =>
      apiFetch<{ teacher: SchoolTeacher; temporaryPassword: string }>('/api/school/teachers', { method: 'POST', body: JSON.stringify(input) }),
    updateTeacher: (uid: string, changes: Partial<{ grades: string[]; active: boolean; resetPassword: boolean }>) =>
      apiFetch<{ teacher: SchoolTeacher | null; temporaryPassword: string | null }>(`/api/school/teachers/${encodeURIComponent(uid)}`, {
        method: 'PATCH',
        body: JSON.stringify(changes),
      }),
  },

  me: () => apiFetch<{ session: UserSession }>('/api/auth/me'),

  curriculum: (grade?: string, subject?: string) => {
    const query = new URLSearchParams();
    if (grade) query.set('grade', grade);
    if (subject) query.set('subject', subject);
    return apiFetch<{ classes: unknown[]; lessons: unknown[] }>(`/api/curriculum?${query.toString()}`);
  },

  lesson: (lessonId: string) =>
    apiFetch<{ lesson: unknown; diagnostics: unknown }>('/api/lessons/' + encodeURIComponent(lessonId)),

  readings: {
    // Real OCR'd textbook chapters a teacher has published — see
    // PublishedReading. Distinct from the AI-generated Story[] the app also
    // keeps in localStorage.
    list: (grade?: string, subject?: string) => {
      const query = new URLSearchParams();
      if (grade) query.set('grade', grade);
      if (subject) query.set('subject', subject);
      // The class's chapter list is kept for the subject page without internet.
      return withOffline(
        `list/${grade || 'all'}/${subject || ''}`,
        () => apiFetch<{ success: boolean; readings: PublishedReadingSummary[] }>(`/api/readings?${query.toString()}`),
        { save: true }
      );
    },

    get: (id: string) =>
      withOffline(`reading/${id}`, () => apiFetch<{ success: boolean; reading: PublishedReading }>('/api/readings/' + encodeURIComponent(id))),

    images: (id: string) =>
      withOffline(`images/${id}`, () =>
        apiFetch<{ success: boolean; images: PublishedReadingImage[] }>('/api/readings/' + encodeURIComponent(id) + '/images')
      ),

    // The chapter's FLN check (src/data/flnCheck.ts; pending: AI questions are being made).
    flnCheck: (id: string) =>
      apiFetch<{ check: FlnCheck; norm: OrfNorm; pending: boolean }>('/api/readings/' + encodeURIComponent(id) + '/fln-check'),

    // The chapter's animated explainer (pending: a better AI version is being made).
    // bulk: a whole-book download, which must not start an AI request per chapter.
    explainer: (id: string, bulk = false) =>
      withOffline(`explainer/${id}`, () =>
        apiFetch<{ success: boolean; explainer: ChapterExplainer; pending: boolean }>('/api/readings/' + encodeURIComponent(id) + '/explainer' + (bulk ? '?ai=0' : ''))
      ),

    // The chapter as a slide deck and flashcards (src/data/teachingKit.ts).
    teachingKit: (id: string, bulk = false) =>
      withOffline(`teaching-kit/${id}`, () =>
        apiFetch<{ success: boolean; kit: TeachingKit; pending: boolean }>('/api/readings/' + encodeURIComponent(id) + '/teaching-kit' + (bulk ? '?ai=0' : ''))
      ),

    // The chapter's own exercises as interactive activities (src/data/bookActivities.ts).
    activities: (id: string, bulk = false) =>
      withOffline(`activities/${id}`, () =>
        apiFetch<{ success: boolean; activities: BookActivities; pending: boolean }>('/api/readings/' + encodeURIComponent(id) + '/activities' + (bulk ? '?ai=0' : ''))
      ),
    // The chapter's unit workbook (blanks, questions, outcomes, reflection, activity).
    workbook: (id: string, bulk = false) =>
      withOffline(`workbook/${id}`, () =>
        apiFetch<{ success: boolean; workbook: UnitWorkbook }>('/api/readings/' + encodeURIComponent(id) + '/workbook' + (bulk ? '?ai=0' : ''))
      ),

    // Publishes every chapter of an analysed book in reading order; each
    // chapter carries its own subject.
    // One request per chapter (and its pictures a few at a time), so a big
    // book fits serverless request limits; see textbookSteps.ts.
    publishBook: (
      chapters: Array<TextbookChapterAnalysis & { subject: string }>,
      grade: string,
      language: string,
      bookTitle: string,
      onProgress?: (done: number, total: number) => void
    ) => publishBookInSteps(chapters, grade, language, bookTitle, onProgress),

    myBooks: () =>
      apiFetch<{ success: boolean; books: PublishedBookSummary[] }>('/api/readings/books/mine'),

    moveBook: (key: string, grade: string) =>
      apiFetch<{ success: boolean; updated: number; grade: string }>(
        '/api/readings/books/' + encodeURIComponent(key),
        { method: 'PATCH', body: JSON.stringify({ grade }) }
      ),

    fillQuizzes: (key: string, mode: 'stale' | 'missing' = 'stale') =>
      apiFetch<{ success: boolean; missing: number; filled: number; stillMissing: number; more?: boolean; error?: string }>(
        '/api/readings/books/' + encodeURIComponent(key) + '/fill-quizzes',
        { method: 'POST', body: JSON.stringify({ mode }) }
      ),

    cleanBook: (key: string) =>
      apiFetch<{ success: boolean; before: number; after: number; removed: number; reanalysed: number; parts: string[] }>(
        '/api/readings/books/' + encodeURIComponent(key) + '/clean',
        { method: 'POST' }
      ),

    deleteBook: (key: string) =>
      apiFetch<{ success: boolean; deleted: number }>('/api/readings/books/' + encodeURIComponent(key), {
        method: 'DELETE',
      }),

    removeBook: (bookId: string) =>
      apiFetch<{ success: boolean; deleted: number }>('/api/readings/book/' + encodeURIComponent(bookId), {
        method: 'DELETE',
      }),

    publish: async (chapter: TextbookChapterAnalysis, grade: string, subject: string, language: string, bookTitle: string) => {
      const result = await apiFetch<{ success: boolean; id: string; quizGenerated: boolean }>('/api/readings/publish', {
        method: 'POST',
        body: JSON.stringify({
          grade,
          subject,
          language,
          bookTitle,
          chapterNumber: chapter.chapterNumber,
          chapterTitle: chapter.chapterTitle,
          paragraphs: chapter.paragraphs,
          // Pictures follow in small batches (request size limits).
          images: [],
          tables: chapter.tables,
          primaryTopic: chapter.primaryTopic,
          summary: chapter.summary,
          importantConcepts: chapter.importantConcepts,
          keyVocabulary: chapter.keyVocabulary,
          learningObjectives: chapter.learningObjectives,
          keyPoints: chapter.keyPoints,
          themes: chapter.themes,
          moralOrMessage: chapter.moralOrMessage,
          difficulty: chapter.difficulty,
          discussionQuestions: chapter.discussionQuestions,
          kind: chapter.kind,
          estimatedReadingMinutes: chapter.estimatedReadingMinutes,
        }),
      });
      await addReadingImages(result.id, chapter.images || []);
      return result;
    },

    remove: (id: string) =>
      apiFetch<{ success: boolean }>('/api/readings/' + encodeURIComponent(id), {
        method: 'DELETE',
      }),
  },
};
