// Student accounts: login with class + roll number (server-issued Firebase
// custom token, so the student's identity comes from a signed token and not
// from anything the browser says), the student's own progress, and recording
// activity (readings, games, word practice) into Firestore. Teachers read it
// through the class dashboard (classRoutes.ts).
import { Router, Response } from "express";
import { FieldValue } from "firebase-admin/firestore";
import { effectiveReadingLevel, isReadingLevel } from "../src/data/readingLevels";
import { isEasySetting, isUiLang } from "../src/data/uiStrings";
import { PRACTICE_KIND_LIST } from "../src/data/practice";
import { MATHS_TEST_KINDS } from "../src/data/mathsTest";
import { getFirebaseAdmin, isFirebaseAdminConfigured } from "./firebaseAdmin";
import { AuthenticatedRequest, requireFirebaseUser, requireProfile, requireRole } from "./firebaseRoutes";
import { forgetProfile, rateLimit } from "./security";
import { schoolForCode } from "./schoolCode";
import { checkPin, passwordProblem } from "./studentPin";

// Primary (1-5) and high school (6-10), Telangana State Board.
export const VALID_GRADES = Array.from({ length: 10 }, (_, i) => `Class ${i + 1}`);
const router = Router();

const clampNumber = (value: unknown, min: number, max: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
};
const cleanString = (value: unknown, max: number) => String(value ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max);
const EXERCISE_SECTIONS = new Set(["match", "rhymes", "classify", "grammar", "conventions", "jumbles", "problems"]);
export const todayKey = (date = new Date()) => date.toISOString().slice(0, 10);

export function studentUid(studentId: string) {
  return `student_${studentId}`;
}

// The public part of a student record (no internal fields).
export function studentView(id: string, s: any) {
  return {
    id,
    name: s.name,
    grade: s.grade,
    rollNumber: String(s.rollNumber ?? ""),
    avatar: s.avatar || "🧒",
    schoolId: s.schoolId || null,
    schoolName: s.schoolName || "",
    stars: s.stars || 0,
    streakDays: s.streakDays || 0,
    lastActiveDate: s.lastActiveDate || "",
    completedStoryIds: s.completedStoryIds || [],
    totalMinutesRead: s.totalMinutesRead || 0,
    overallAccuracy: s.overallAccuracy || 0,
    averageWPM: s.averageWPM || 0,
    sessionsCount: s.sessionsCount || 0,
    labProgress: s.labProgress || {},
    wordsPracticed: s.wordsPracticed || 0,
    dailyActivity: s.dailyActivity || {},
    positions: s.positions || {},
    quizCorrect: s.quizCorrect || 0,
    quizTotal: s.quizTotal || 0,
    // Chapter practice, first tries per kind (src/data/practice.ts).
    practice: s.practice || {},
    // Maths chapter tests, first tries per kind of question (src/data/mathsTest.ts).
    mathsTests: s.mathsTests || {},
    // The teacher's choice (null = automatic) and the level the reader uses.
    readingLevelSet: isReadingLevel(s.readingLevel) ? s.readingLevel : null,
    readingLevel: effectiveReadingLevel(s, s.grade),
    // Easy mode ("on"/"off", null = automatic) and the language of the
    // child's screens (null = English), set by the child or the teacher.
    easyMode: isEasySetting(s.easyMode) ? s.easyMode : null,
    appLanguage: isUiLang(s.appLanguage) ? s.appLanguage : null,
  };
}

/* ---------------------------------------------------------------
   Sign-in screen: school code → class list → student sign-in.
---------------------------------------------------------------- */
const rosterCache = new Map<string, { at: number; students: any[] }>();
// Clears every school's cached list for that class (rare: a teacher edited it).
export const forgetRoster = (grade: string) => {
  for (const key of rosterCache.keys()) if (key.endsWith(`|${grade}`)) rosterCache.delete(key);
};
export const shortName = (name: string) => {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return parts[0] || "";
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
};
const WRONG_CODE = "That school code is not right. Ask your teacher for your school's sign-in code.";
// Guessing codes: a client (one school's shared IP, so only wrong codes
// count, never the class's normal sign-ins) gets 60 wrong codes per 10 min (31^6 codes: guessing stays hopeless).
const wrongCodes = new Map<string, { count: number; resetAt: number }>();
const WRONG_CODE_MAX = 60;
const WRONG_CODE_WINDOW_MS = 10 * 60_000;
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of wrongCodes) if (v.resetAt <= now) wrongCodes.delete(k);
}, 60_000).unref?.();
const codeClient = (req: any) => String(req.ip || req.socket?.remoteAddress || "unknown");
function codeGuessLimit(req: any, res: Response, next: () => void) {
  const entry = wrongCodes.get(codeClient(req));
  if (entry && entry.resetAt > Date.now() && entry.count >= WRONG_CODE_MAX) {
    const retryAfter = Math.ceil((entry.resetAt - Date.now()) / 1000);
    res.setHeader("Retry-After", String(retryAfter));
    return res.status(429).json({ error: `Too many wrong school codes. Please wait ${Math.ceil(retryAfter / 60)} minutes and ask your teacher.` });
  }
  next();
}
function noteWrongCode(req: any) {
  const key = codeClient(req);
  const now = Date.now();
  const entry = wrongCodes.get(key);
  if (!entry || entry.resetAt <= now) wrongCodes.set(key, { count: 1, resetAt: now + WRONG_CODE_WINDOW_MS });
  else entry.count += 1;
  console.warn(`[AUTH] Wrong school code from ${key}.`);
}

/* ---------------------------------------------------------------
   GET /api/auth/school?code=AB3K9P — checks a school code before the
   device remembers it, and gives the school's name to show.
---------------------------------------------------------------- */
router.get("/auth/school", codeGuessLimit, async (req, res: Response) => {
  if (!isFirebaseAdminConfigured()) return res.status(503).json({ error: "Student login is not available right now." });
  try {
    const school = await schoolForCode(req.query.code);
    if (!school) {
      noteWrongCode(req);
      return res.status(404).json({ error: WRONG_CODE });
    }
    return res.json({ school: { name: school.name } });
  } catch (error: any) {
    console.error("School code error:", error?.message || error);
    return res.status(500).json({ error: "Could not check the school code." });
  }
});

/* ---------------------------------------------------------------
   GET /api/auth/class-roster?code=AB3K9P&grade=Class 3
   Who is in a class of that school, for the sign-in screen: first name +
   initial, roll number and avatar only (no ids, no full names, no progress).
---------------------------------------------------------------- */
router.get("/auth/class-roster", rateLimit("class-roster", 150, 60_000), codeGuessLimit, async (req, res: Response) => {
  if (!isFirebaseAdminConfigured()) return res.status(503).json({ error: "Student login is not available right now." });
  const grade = cleanString(req.query.grade, 20);
  if (!VALID_GRADES.includes(grade)) return res.status(400).json({ error: "Unknown class." });
  try {
    const school = await schoolForCode(req.query.code);
    if (!school) {
      noteWrongCode(req);
      return res.status(401).json({ error: WRONG_CODE, code: "school_code" });
    }
    const key = `${school.id}|${grade}`;
    const hit = rosterCache.get(key);
    if (hit && Date.now() - hit.at < 60_000) return res.json({ grade, schoolName: school.name, students: hit.students });
    const { db } = getFirebaseAdmin();
    const snap = await db.collection("students").where("schoolId", "==", school.id).where("grade", "==", grade).get();
    const students = snap.docs
      .filter((d) => d.get("active") !== false)
      .map((d) => ({ rollNumber: String(d.get("rollNumber") || ""), name: shortName(d.get("name")), avatar: d.get("avatar") || "🧒", hasPin: !!d.get("pinHash") }))
      .filter((s) => s.rollNumber)
      .sort((a, b) => Number(a.rollNumber) - Number(b.rollNumber));
    rosterCache.set(key, { at: Date.now(), students });
    return res.json({ grade, schoolName: school.name, students });
  } catch (error: any) {
    console.error("Class roster error:", error?.message || error);
    return res.status(500).json({ error: "Could not load the class list." });
  }
});

/* ---------------------------------------------------------------
   POST /api/auth/student-login  { schoolCode: "AB3K9P", grade: "Class 3", rollNumber: "2" }
---------------------------------------------------------------- */
router.post("/auth/student-login", rateLimit("student-login", 120, 60_000), codeGuessLimit, async (req, res: Response) => {
  if (!isFirebaseAdminConfigured()) return res.status(503).json({ error: "Student login is not available right now." });
  const grade = cleanString(req.body?.grade, 20);
  const roll = cleanString(req.body?.rollNumber, 10).replace(/^0+(?=\d)/, "");
  if (!VALID_GRADES.includes(grade) || !/^\d{1,4}$/.test(roll)) {
    return res.status(400).json({ error: "Choose your class and type your roll number." });
  }
  try {
    const school = await schoolForCode(req.body?.schoolCode);
    if (!school) {
      noteWrongCode(req);
      return res.status(401).json({ error: WRONG_CODE, code: "school_code" });
    }
    const { auth, db } = getFirebaseAdmin();
    const snap = await db
      .collection("students")
      .where("schoolId", "==", school.id)
      .where("grade", "==", grade)
      .where("rollNumber", "==", roll)
      .limit(5)
      .get();
    const doc = snap.docs.find((d) => d.get("active") !== false);
    if (!doc) {
      return res.status(404).json({ error: `No student with roll number ${roll} in ${grade}. Check with your teacher.` });
    }
    // Checked and counted in one transaction, so parallel guesses can't skip the lock.
    const pinResult = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      const result = checkPin((fresh.data() || {}) as { pinHash?: string }, req.body?.pin);
      if (result.update) tx.update(doc.ref, result.update);
      return result;
    });
    if (pinResult.ok === false) return res.status(pinResult.status).json({ error: pinResult.error, code: pinResult.code });
    const s = doc.data();
    const uid = studentUid(doc.id);
    // The users/{uid} profile is what every protected route authorizes on.
    await db.collection("users").doc(uid).set(
      {
        id: doc.id,
        uid,
        role: "student",
        name: s.name,
        grade: s.grade,
        rollNumber: roll,
        avatar: s.avatar || "🧒",
        schoolId: s.schoolId || null,
        schoolName: s.schoolName || "",
        lastLoginAt: new Date().toISOString(),
      },
      { merge: true }
    );
    forgetProfile(uid);
    const token = await auth.createCustomToken(uid, { role: "student", studentId: doc.id, grade: s.grade });
    console.log(`[AUTH] Student login ${grade} roll ${roll} (${doc.id}).`);
    return res.json({
      token,
      session: {
        id: doc.id,
        name: s.name,
        role: "student",
        rollNumber: roll,
        avatar: s.avatar || "🧒",
        schoolId: s.schoolId || null,
        schoolName: s.schoolName || "",
        grade: s.grade,
        createdAt: new Date().toISOString(),
      },
      student: studentView(doc.id, s),
    });
  } catch (error: any) {
    console.error("Student login error:", error?.message || error);
    return res.status(500).json({ error: "Could not sign in right now. Please try again." });
  }
});

// The child's own calendar day (India is UTC+5:30, so a UTC day would split
// a school morning). Accepted only within a day of the server's clock.
function clientDay(value: unknown, now: Date): string {
  const v = String(value || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const t = Date.parse(`${v}T12:00:00Z`);
    if (Number.isFinite(t) && Math.abs(t - now.getTime()) <= 36 * 3_600_000) return v;
  }
  return todayKey(now);
}

// Any activity on a new day extends (or restarts) the streak.
function nextStreak(s: any, day: string, _now: Date): number {
  const yesterday = todayKey(new Date(Date.parse(`${day}T12:00:00Z`) - 86_400_000));
  if (s.lastActiveDate === day) return s.streakDays || 1;
  return s.lastActiveDate === yesterday ? (s.streakDays || 0) + 1 : 1;
}

// Students may only act as themselves: the id comes from their profile.
export function ownStudentId(req: AuthenticatedRequest): string | null {
  return req.appUser?.role === "student" ? String(req.appUser.id || "") || null : null;
}

/* ---------------------------------------------------------------
   POST /api/auth/change-password { newPassword }: a signed-in teacher or
   headmaster picks a new password. The token must be from a sign-in in the
   last few minutes, so a borrowed open tab can't take over the account.
---------------------------------------------------------------- */
router.post("/auth/change-password", requireFirebaseUser, requireRole(["faculty", "admin", "superadmin"]), rateLimit("change-password", 5, 60_000), async (req: AuthenticatedRequest, res: Response) => {
  const problem = passwordProblem(req.body?.newPassword);
  if (problem) return res.status(400).json({ error: problem });
  // Only a sign-in with the password itself counts: a handoff token is also
  // "recent" but proves nothing about knowing the current password.
  if (req.firebaseUser?.firebase?.sign_in_provider !== "password" || Date.now() / 1000 - Number(req.firebaseUser?.auth_time || 0) > 5 * 60) {
    return res.status(401).json({ error: "Please type your current password again.", code: "reauth" });
  }
  try {
    const { auth, db } = getFirebaseAdmin();
    const uid = req.firebaseUser.uid;
    await auth.updateUser(uid, { password: String(req.body.newPassword) });
    await db.collection("users").doc(uid).set({ mustChangePassword: false, updatedAt: new Date().toISOString() }, { merge: true });
    await auth.revokeRefreshTokens(uid);
    forgetProfile(uid);
    console.log(`[AUTH] ${req.appUser?.role} ${uid} changed their password.`);
    return res.json({ ok: true });
  } catch (error: any) {
    console.error("Change password error:", error?.code || error?.message || error);
    return res.status(500).json({ error: "Could not change the password right now." });
  }
});

/* ---------------------------------------------------------------
   POST /api/auth/handoff: a signed-in person's Android app asks for a
   one-time sign-in token to open the website inside itself as the same
   account. A revoked or disabled account gets none.
---------------------------------------------------------------- */
router.post("/auth/handoff", requireFirebaseUser, requireProfile, rateLimit("handoff", 20, 60_000), async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { auth } = getFirebaseAdmin();
    const bearer = String(req.header("authorization") || "").slice(7);
    const decoded = await auth.verifyIdToken(bearer, true);
    const claims: Record<string, unknown> = { role: req.appUser!.role };
    if (req.appUser!.role === "student") {
      claims.studentId = req.appUser!.id;
      claims.grade = req.appUser!.grade;
    }
    return res.json({ token: await auth.createCustomToken(decoded.uid, claims) });
  } catch (error: any) {
    console.error("App handoff error:", error?.code || error?.message || error);
    return res.status(401).json({ error: "Please sign in again." });
  }
});

router.get("/student/me", requireFirebaseUser, requireRole(["student"]), async (req: AuthenticatedRequest, res) => {
  const id = ownStudentId(req);
  if (!id) return res.status(403).json({ error: "Not a student account." });
  const { db } = getFirebaseAdmin();
  const snap = await db.collection("students").doc(id).get();
  if (!snap.exists) return res.status(404).json({ error: "Student record not found." });
  return res.json({ student: studentView(snap.id, snap.data()) });
});

/* ---------------------------------------------------------------
   POST /api/student/prefs { easyMode?: "on"|"off"|"auto", appLanguage?: lang|"auto" }
   The child's own easy-mode and screen-language switches (a teacher can set
   the same fields from the class list).
---------------------------------------------------------------- */
router.post("/student/prefs", requireFirebaseUser, requireRole(["student"]), rateLimit("student-prefs", 20, 60_000), async (req: AuthenticatedRequest, res) => {
  const id = ownStudentId(req);
  if (!id) return res.status(403).json({ error: "Not a student account." });
  const update = prefsUpdate(req.body);
  if (typeof update === "string") return res.status(400).json({ error: update });
  const { db } = getFirebaseAdmin();
  const ref = db.collection("students").doc(id);
  await ref.update({ ...update, updatedAt: new Date().toISOString() });
  return res.json({ student: studentView(id, (await ref.get()).data()) });
});

/** Easy mode / screen language fields from a request body, or an error message. */
export function prefsUpdate(body: any): Record<string, unknown> | string {
  const update: Record<string, unknown> = {};
  if (body?.easyMode !== undefined) {
    if (body.easyMode === "auto") update.easyMode = FieldValue.delete();
    else if (isEasySetting(body.easyMode)) update.easyMode = body.easyMode;
    else return "Easy mode must be on, off or auto.";
  }
  if (body?.appLanguage !== undefined) {
    if (body.appLanguage === "auto") update.appLanguage = FieldValue.delete();
    else if (isUiLang(body.appLanguage)) update.appLanguage = body.appLanguage;
    else return "Choose English, Telugu or Hindi.";
  }
  return Object.keys(update).length ? update : "Nothing to change.";
}

/* ---------------------------------------------------------------
   POST /api/student/activity
   { type: "reading", id, storyId, storyTitle, subject, language, accuracyRate,
     wpm, durationSeconds, wordsRead, totalWords, starsEarned, struggledWords }
   { type: "game", chapterId, subject, score, total, stars }
   { type: "word", word, language, accuracy }
   { type: "quiz", storyId, correct, total, maths?: {kind: {right, total}} }
     (maths: a maths chapter test, counted for the numeracy competencies)
   { type: "unit", readingId, chapterTitle, subject, step, blanksCorrect, blanksTotal,
     questionsKnown, questionsTotal, outcomes[0-2], reflection{feeling,note}, needHelp,
     helpQuestion, activityDone, done }  (a chapter workbook; 10 stars once a day when done)
   { type: "practice", readingId, chapterTitle, subject, results: {kind: {right, total}} }
     chapter practice (src/data/practice.ts), first tries; counted once a chapter a day
   { type: "position", key: "story_<id>" | "lab_<id>", page, total, step?, done? }
     where the child stopped (done = finished: the place is removed)
   Values are clamped; the student and class come from the signed-in profile.
---------------------------------------------------------------- */
router.post(
  "/student/activity",
  requireFirebaseUser,
  requireRole(["student"]),
  rateLimit("student-activity", 90, 60_000),
  async (req: AuthenticatedRequest, res) => {
    const id = ownStudentId(req);
    if (!id) return res.status(403).json({ error: "Not a student account." });
    const body = req.body || {};
    const type = String(body.type || "");
    const { db } = getFirebaseAdmin();
    const studentRef = db.collection("students").doc(id);
    const grade = String(req.appUser.grade || "");
    const now = new Date();
    const day = clientDay(body.day, now);

    try {
      if (type === "reading") {
        const sessionId = cleanString(body.id, 80) || `log_${now.getTime()}`;
        const session = {
          id: sessionId,
          studentId: id,
          studentName: req.appUser.name || "",
          schoolId: req.appUser.schoolId || null,
          gradeLevel: grade,
          storyId: cleanString(body.storyId, 120),
          storyTitle: cleanString(body.storyTitle, 160),
          subject: cleanString(body.subject, 40),
          language: cleanString(body.language, 20),
          accuracyRate: Math.round(clampNumber(body.accuracyRate, 0, 100)),
          wpm: Math.round(clampNumber(body.wpm, 0, 300)),
          durationSeconds: Math.round(clampNumber(body.durationSeconds, 0, 3600)),
          wordsRead: Math.round(clampNumber(body.wordsRead, 0, 5000)),
          totalWords: Math.round(clampNumber(body.totalWords, 0, 5000)),
          starsEarned: Math.round(clampNumber(body.starsEarned, 0, 100)),
          struggledWords: (Array.isArray(body.struggledWords) ? body.struggledWords : [])
            .slice(0, 30)
            .map((w: unknown) => cleanString(w, 40))
            .filter(Boolean),
          date: now.toISOString(),
          day,
          synced: true,
          createdByUid: req.firebaseUser.uid,
        };
        if (!session.storyId) return res.status(400).json({ error: "storyId is required." });
        const sessionRef = db.collection("readingSessions").doc(`${id}_${sessionId}`.slice(0, 150));
        await db.runTransaction(async (tx) => {
          const [existing, studentSnap] = await Promise.all([tx.get(sessionRef), tx.get(studentRef)]);
          if (existing.exists) return; // replayed from the offline queue
          const s = studentSnap.data() || {};
          const count = (s.sessionsCount || 0) + 1;
          const mean = (old: number, value: number) => Math.round(((old || 0) * (count - 1) + value) / count);
          const struggled: Record<string, number> = { ...(s.struggledWords || {}) };
          for (const w of session.struggledWords) struggled[w] = (struggled[w] || 0) + 1;
          const top = Object.entries(struggled).sort((a, b) => b[1] - a[1]).slice(0, 60);
          const streak = nextStreak(s, day, now);
          tx.set(sessionRef, session);
          if (!studentSnap.exists) throw new Error("Student record not found.");
          // update() (not set) so the dotted dailyActivity key is a field path
          // and struggledWords is replaced by the pruned top-60 map.
          tx.update(
            studentRef,
            {
              sessionsCount: count,
              stars: (s.stars || 0) + session.starsEarned,
              totalMinutesRead: Math.round(((s.totalMinutesRead || 0) + session.durationSeconds / 60) * 10) / 10,
              overallAccuracy: mean(s.overallAccuracy, session.accuracyRate),
              averageWPM: mean(s.averageWPM, session.wpm),
              completedStoryIds: FieldValue.arrayUnion(session.storyId),
              struggledWords: Object.fromEntries(top),
              lastActiveDate: day,
              streakDays: streak,
              [`dailyActivity.${day}`]: FieldValue.arrayUnion(`read_${session.storyId}`),
              updatedAt: now.toISOString(),
            }
          );
        });
      } else if (type === "game") {
        const chapterId = cleanString(body.chapterId, 60);
        if (!/^[a-z0-9-]+$/.test(chapterId)) return res.status(400).json({ error: "Invalid chapter." });
        const total = Math.round(clampNumber(body.total, 1, 50));
        const score = Math.round(clampNumber(body.score, 0, total));
        const stars = Math.round(clampNumber(body.stars, 0, 3));
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(studentRef);
          if (!snap.exists) throw new Error("Student record not found.");
          const s = snap.data() || {};
          const previous = s.labProgress?.[chapterId] || {};
          const gained = Math.max(0, stars - (previous.stars || 0));
          tx.update(studentRef, {
            [`labProgress.${chapterId}`]: {
              stars: Math.max(previous.stars || 0, stars),
              bestScore: Math.max(previous.bestScore || 0, score),
              total,
              plays: (previous.plays || 0) + 1,
              subject: cleanString(body.subject, 30) || previous.subject || "",
              updatedAt: now.toISOString(),
            },
            stars: (s.stars || 0) + gained * 5,
            lastActiveDate: day,
            streakDays: nextStreak(s, day, now),
            [`dailyActivity.${day}`]: FieldValue.arrayUnion(`game_${chapterId}`),
            updatedAt: now.toISOString(),
          });
        });
      } else if (type === "quiz") {
        // Bonus for a story's quiz: 5 stars per right answer + 10 for
        // finishing, once per story per day (retakes earn nothing more).
        const storyId = cleanString(body.storyId, 120);
        if (!storyId) return res.status(400).json({ error: "storyId is required." });
        const total = Math.round(clampNumber(body.total, 1, 10));
        const correct = Math.round(clampNumber(body.correct, 0, total));
        const marker = `quiz_${storyId}`.slice(0, 140);
        // A maths chapter test: first tries per kind of question (numeracy
        // competencies), instead of the reading-comprehension counters.
        const maths: Record<string, { right: number; total: number }> = {};
        if (body.maths && typeof body.maths === "object") {
          for (const kind of MATHS_TEST_KINDS) {
            const r = body.maths[kind];
            if (!r) continue;
            const t = Math.round(clampNumber(r.total, 0, 10));
            if (t > 0) maths[kind] = { total: t, right: Math.round(clampNumber(r.right, 0, t)) };
          }
        }
        const isMaths = Object.keys(maths).length > 0;
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(studentRef);
          if (!snap.exists) throw new Error("Student record not found.");
          const s = snap.data() || {};
          const already = ((s.dailyActivity?.[day] || []) as string[]).includes(marker);
          const mathsUpdate: Record<string, number> = {};
          if (!already)
            for (const [kind, r] of Object.entries(maths)) {
              mathsUpdate[`mathsTests.${kind}.right`] = (Number(s.mathsTests?.[kind]?.right) || 0) + r.right;
              mathsUpdate[`mathsTests.${kind}.total`] = (Number(s.mathsTests?.[kind]?.total) || 0) + r.total;
            }
          tx.update(studentRef, {
            stars: (s.stars || 0) + (already ? 0 : correct * 5 + 10),
            // Comprehension (src/data/competencies.ts): first try of each quiz a day.
            ...(already || isMaths ? {} : { quizCorrect: (s.quizCorrect || 0) + correct, quizTotal: (s.quizTotal || 0) + total }),
            ...mathsUpdate,
            lastActiveDate: day,
            streakDays: nextStreak(s, day, now),
            [`dailyActivity.${day}`]: FieldValue.arrayUnion(marker),
            updatedAt: now.toISOString(),
          });
        });
      } else if (type === "word") {
        const word = cleanString(body.word, 40);
        if (!word) return res.status(400).json({ error: "word is required." });
        const accuracy = Math.round(clampNumber(body.accuracy, 0, 100));
        await db.collection("wordPractice").add({
          studentId: id,
          schoolId: req.appUser.schoolId || null,
          gradeLevel: grade,
          word,
          language: cleanString(body.language, 20),
          accuracy,
          date: now.toISOString(),
          day,
        });
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(studentRef);
          if (!snap.exists) throw new Error("Student record not found.");
          tx.update(studentRef, {
            wordsPracticed: FieldValue.increment(1),
            // A well-said word earns a star, at most 10 a day from words.
            stars: FieldValue.increment(accuracy >= 60 && ((snap.get(`dailyActivity.${day}`) || []) as string[]).filter((x) => x.startsWith("word_")).length < 10 ? 1 : 0),
            lastActiveDate: day,
            streakDays: nextStreak(snap.data() || {}, day, now),
            [`dailyActivity.${day}`]: FieldValue.arrayUnion(`words_${day}`, ...(accuracy >= 60 ? [`word_${word}`.slice(0, 50)] : [])),
            updatedAt: now.toISOString(),
          });
        });
      } else if (type === "unit") {
        // A chapter workbook (server/unitWorkbook.ts): how the child did, how they
        // rate themselves, their reflection and whether they asked for help.
        const readingId = cleanString(body.readingId, 80);
        if (!/^[A-Za-z0-9_-]+$/.test(readingId)) return res.status(400).json({ error: "readingId is required." });
        const done = Boolean(body.done);
        const outcomes = (Array.isArray(body.outcomes) ? body.outcomes : []).slice(0, 8).map((v: unknown) => Math.round(clampNumber(v, 0, 2)));
        const reflection = {
          feeling: ["easy", "ok", "hard"].includes(String(body.reflection?.feeling)) ? String(body.reflection.feeling) : "",
          note: cleanString(body.reflection?.note, 400),
        };
        const entry = {
          studentId: id,
          studentName: cleanString(req.appUser.name, 80),
          schoolId: req.appUser.schoolId || null,
          gradeLevel: grade,
          readingId,
          chapterTitle: cleanString(body.chapterTitle, 160),
          subject: cleanString(body.subject, 40),
          step: cleanString(body.step, 20),
          blanksCorrect: Math.round(clampNumber(body.blanksCorrect, 0, 20)),
          blanksTotal: Math.round(clampNumber(body.blanksTotal, 0, 20)),
          questionsKnown: Math.round(clampNumber(body.questionsKnown, 0, 20)),
          questionsTotal: Math.round(clampNumber(body.questionsTotal, 0, 20)),
          exercisesRight: Math.round(clampNumber(body.exercisesRight, 0, 60)),
          exercisesTotal: Math.round(clampNumber(body.exercisesTotal, 0, 60)),
          exerciseSections: Object.fromEntries(
            Object.entries(body.exerciseSections && typeof body.exerciseSections === "object" ? body.exerciseSections : {})
              .filter(([k, v]) => EXERCISE_SECTIONS.has(k) && Array.isArray(v))
              .map(([k, v]: [string, any]) => {
                const total = Math.round(clampNumber(v[1], 0, 20));
                return [k, [Math.min(total, Math.round(clampNumber(v[0], 0, 20))), total]];
              })
          ),
          writingDone: Math.round(clampNumber(body.writingDone, 0, 5)),
          oralDone: Math.round(clampNumber(body.oralDone, 0, 5)),
          outcomes,
          reflection,
          needHelp: Boolean(body.needHelp),
          helpQuestion: cleanString(body.helpQuestion, 400),
          activityDone: Boolean(body.activityDone),
          done,
          day,
          updatedAt: now.toISOString(),
        };
        await db.collection("unitResponses").doc(`${id}_${readingId}`).set(entry, { merge: true });
        if (done) {
          const marker = `unit_${readingId}`.slice(0, 60);
          await db.runTransaction(async (tx) => {
            const snap = await tx.get(studentRef);
            if (!snap.exists) throw new Error("Student record not found.");
            const s = snap.data() || {};
            const already = ((s.dailyActivity?.[day] || []) as string[]).includes(marker);
            tx.update(studentRef, {
              stars: (s.stars || 0) + (already ? 0 : 10),
              lastActiveDate: day,
              streakDays: nextStreak(s, day, now),
              [`dailyActivity.${day}`]: FieldValue.arrayUnion(marker),
              updatedAt: now.toISOString(),
            });
          });
        }
      } else if (type === "practice") {
        const readingId = cleanString(body.readingId, 80);
        if (!/^[A-Za-z0-9_-]+$/.test(readingId)) return res.status(400).json({ error: "readingId is required." });
        const results: Record<string, { right: number; total: number }> = {};
        for (const kind of PRACTICE_KIND_LIST) {
          const r = body.results?.[kind];
          if (!r) continue;
          const total = Math.round(clampNumber(r.total, 0, 10));
          if (!total) continue;
          results[kind] = { right: Math.round(clampNumber(r.right, 0, total)), total };
        }
        const kinds = Object.keys(results);
        if (!kinds.length) return res.status(400).json({ error: "results are required." });
        const right = kinds.reduce((n, k) => n + results[k].right, 0);
        const total = kinds.reduce((n, k) => n + results[k].total, 0);
        // The latest try of each chapter, for the teacher.
        await db.collection("practiceResponses").doc(`${id}_${readingId}`).set({
          studentId: id,
          studentName: cleanString(req.appUser.name, 80),
          schoolId: req.appUser.schoolId || null,
          gradeLevel: grade,
          readingId,
          chapterTitle: cleanString(body.chapterTitle, 160),
          subject: cleanString(body.subject, 40),
          results,
          right,
          total,
          day,
          updatedAt: now.toISOString(),
        });
        // Competency evidence and stars: the first try of a chapter each day.
        const marker = `practice_${readingId}`.slice(0, 60);
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(studentRef);
          if (!snap.exists) throw new Error("Student record not found.");
          const s = snap.data() || {};
          if (((s.dailyActivity?.[day] || []) as string[]).includes(marker)) return;
          const update: Record<string, unknown> = {
            stars: (s.stars || 0) + Math.min(right, 12),
            lastActiveDate: day,
            streakDays: nextStreak(s, day, now),
            [`dailyActivity.${day}`]: FieldValue.arrayUnion(marker),
            updatedAt: now.toISOString(),
          };
          for (const k of kinds) {
            update[`practice.${k}.right`] = FieldValue.increment(results[k].right);
            update[`practice.${k}.total`] = FieldValue.increment(results[k].total);
          }
          tx.update(studentRef, update);
        });
      } else if (type === "position") {
        const key = String(body.key || "");
        if (!/^(story|lab)_[A-Za-z0-9_-]{1,80}$/.test(key)) return res.status(400).json({ error: "Bad position key." });
        if (body.done) {
          await studentRef.update({ [`positions.${key}`]: FieldValue.delete() });
        } else {
          const total = Math.round(clampNumber(body.total, 1, 5000));
          const step = cleanString(body.step, 12);
          await studentRef.update({
            [`positions.${key}`]: {
              page: Math.round(clampNumber(body.page, 0, total - 1)),
              total,
              at: now.toISOString(),
              ...(step ? { step } : {}),
            },
          });
        }
      } else {
        return res.status(400).json({ error: "Unknown activity type." });
      }
      const updated = await studentRef.get();
      return res.json({ success: true, student: studentView(updated.id, updated.data()) });
    } catch (error: any) {
      console.error("Student activity error:", error?.message || error);
      return res.status(500).json({ error: "Could not save your progress right now." });
    }
  }
);

export default router;
