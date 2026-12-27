// Class 1–10 student roster for class + roll number login
// (POST /api/auth/student-login). Replaces the old sample `students` docs
// (which carried invented stats) with real, zeroed records.
//   npm run seed:students
import 'dotenv/config';
import { getFirebaseAdmin } from '../server/firebaseAdmin';
import { ROSTER, studentIdFor } from './sampleRoster';

const SCHOOL_ID = 'school_telangana_ktr';
const SCHOOL_NAME = 'Zilla Parishad Primary School, Kothur';

async function main() {
  const { db } = getFirebaseAdmin();
  const wanted = new Set<string>();
  for (const [grade, entries] of Object.entries(ROSTER)) {
    for (const e of entries) wanted.add(e.id || studentIdFor(grade, e.roll));
  }

  // Remove old sample students (and their login profiles) not in the roster.
  const existing = await db.collection('students').get();
  let removed = 0;
  for (const doc of existing.docs) {
    // Children added by a teacher or headmaster in the app are real; only
    // old sample records are removed.
    if (wanted.has(doc.id) || doc.get('addedBy')) continue;
    await db.collection('users').doc(`student_${doc.id}`).delete().catch(() => undefined);
    await doc.ref.delete();
    removed += 1;
  }

  const now = new Date().toISOString();
  let created = 0;
  for (const [grade, entries] of Object.entries(ROSTER)) {
    for (const e of entries) {
      const id = e.id || studentIdFor(grade, e.roll);
      const ref = db.collection('students').doc(id);
      const snap = await ref.get();
      // Identity fields are (re)written; progress fields only when new, so
      // re-running the seed never wipes a child's real progress.
      const identity = {
        id,
        name: e.name,
        grade,
        section: 'A',
        rollNumber: String(e.roll),
        avatar: e.avatar,
        gender: e.gender,
        schoolId: SCHOOL_ID,
        schoolName: SCHOOL_NAME,
        active: true,
        updatedAt: now,
      };
      const seeded = snap.exists && snap.get('seedVersion') === 2;
      const fresh = seeded
        ? {}
        : {
            seedVersion: 2,
            createdAt: now,
            stars: 0,
            streakDays: 0,
            lastActiveDate: '',
            completedStoryIds: [],
            totalMinutesRead: 0,
            overallAccuracy: 0,
            averageWPM: 0,
            sessionsCount: 0,
            labProgress: {},
            wordsPracticed: 0,
            dailyActivity: {},
            struggledWords: {},
          };
      // Old sample docs are replaced outright (their stats were invented).
      await ref.set({ ...identity, ...fresh }, { merge: seeded });
      created += 1;
    }
  }
  console.log(`Roster ready: ${created} students in Class 1–10 (${removed} old sample records removed).`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
