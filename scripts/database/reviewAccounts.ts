// Working sign-ins for an app-store reviewer (or a demo): a separate school with a headmaster, a teacher,
// a child and one chapter, so a reviewer never sees a real child. Running it again gives new passwords.
//   npm run db:review-accounts -- --key key.json
// Remove them after review with --remove.
import { randomInt } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { generateSchoolCode } from '../../server/schoolCode';
import { eraseStaff, eraseStudent } from '../../server/erasePerson';
import { args, openProject, type Project } from './common';

const SCHOOL = { id: 'school_app_review', name: '221B Review School' };
const CHILD = { id: 'PSREVIEW001', name: 'Review Child', grade: 'Class 3', roll: '1' };
const READING = 'review_chapter_1';

const password = () => {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  return Array.from({ length: 14 }, () => chars[randomInt(chars.length)]).join('');
};

export interface ReviewAccess {
  schoolCode: string;
  headmaster: { email: string; password: string };
  teacher: { email: string; password: string };
  child: { grade: string; roll: string };
}

async function account(project: Project, email: string, profile: Record<string, unknown>) {
  const secret = password();
  let user = await project.auth.getUserByEmail(email).catch(() => null);
  if (user) {
    const existing = await project.db.collection('users').doc(user.uid).get();
    // Never take over a real person's account.
    if (existing.exists && existing.get('schoolId') !== SCHOOL.id) throw new Error(`${email} already belongs to another account. Choose another address.`);
    await project.auth.updateUser(user.uid, { password: secret, disabled: false });
  } else {
    user = await project.auth.createUser({ email, password: secret, emailVerified: true });
  }
  await project.db.collection('users').doc(user.uid).set(
    { ...profile, id: user.uid, email, schoolId: SCHOOL.id, schoolName: SCHOOL.name, active: true, mustChangePassword: false, updatedAt: new Date().toISOString() },
    { merge: true },
  );
  return { uid: user.uid, password: secret };
}

export async function createReviewAccess(project: Project, teacherEmail: string, headEmail: string): Promise<ReviewAccess> {
  const { db } = project;
  const now = new Date().toISOString();
  const school = db.collection('schools').doc(SCHOOL.id);
  const schoolCode = (await school.get()).get('signInCode') || generateSchoolCode();
  await school.set({ id: SCHOOL.id, name: SCHOOL.name, signInCode: schoolCode, headmasterName: 'Review Headmaster', reviewOnly: true }, { merge: true });
  const head = await account(project, headEmail, { role: 'admin', name: 'Review Headmaster', avatar: '👨‍💼' });
  const teacher = await account(project, teacherEmail, { role: 'faculty', name: 'Review Teacher', avatar: '👩‍🏫', grades: ['Class 3'] });
  await db.collection('students').doc(CHILD.id).set(
    { id: CHILD.id, name: CHILD.name, grade: CHILD.grade, rollNumber: CHILD.roll, avatar: '🧒', schoolId: SCHOOL.id, schoolName: SCHOOL.name, active: true, addedBy: teacher.uid, updatedAt: now },
    { merge: true },
  );
  await db.collection('publishedReadings').doc(READING).set({
    grade: 'Class 3', subject: 'English', language: 'English', bookTitle: 'Review Reader', bookId: 'review_book',
    chapterNumber: '1', chapterOrder: 1, chapterCount: 1, chapterTitle: 'The Clever Crow',
    teacherId: teacher.uid, teacherName: 'Review Teacher', schoolId: SCHOOL.id, imageCount: 0, createdAt: now,
    paragraphs: [
      'A crow was very thirsty. He looked for water everywhere.',
      'He saw a pot with a little water at the bottom. His beak could not reach it.',
      'He dropped small stones into the pot one by one. The water came up and he drank it.',
    ],
    summary: 'A thirsty crow drops stones into a pot until he can drink.', tables: [], primaryTopic: 'Thinking', importantConcepts: [],
    learningObjectives: ['Tell the story in your own words'],
    keyVocabulary: [{ word: 'thirsty', meaning: 'wanting water', phonetic: '' }, { word: 'beak', meaning: "a bird's hard mouth", phonetic: '' }, { word: 'stones', meaning: 'small rocks', phonetic: '' }],
    comprehensionQuiz: [{ question: 'What did the crow drop into the pot?', options: ['Stones', 'Leaves', 'Sticks', 'Sand'], correctOptionIndex: 0, explanation: 'He dropped small stones.' }],
    quizVersion: 2,
  });
  return {
    schoolCode,
    headmaster: { email: headEmail, password: head.password },
    teacher: { email: teacherEmail, password: teacher.password },
    child: { grade: CHILD.grade, roll: CHILD.roll },
  };
}

export async function removeReviewAccess(project: Project) {
  const { db, auth } = project;
  await eraseStudent(db, auth, CHILD.id);
  for (const doc of (await db.collection('users').where('schoolId', '==', SCHOOL.id).get()).docs) {
    if (['faculty', 'admin'].includes(doc.get('role'))) await eraseStaff(db, auth, doc.id);
  }
  for (const doc of (await db.collection('publishedReadings').where('schoolId', '==', SCHOOL.id).get()).docs) await db.recursiveDelete(doc.ref);
  await db.collection('schools').doc(SCHOOL.id).delete();
}

if (process.argv[1]?.endsWith('reviewAccounts.ts')) {
  (async () => {
    const a = args();
    const project = openProject(a.key, a.project);
    if (a.remove === 'true') {
      await removeReviewAccess(project);
      return console.log(`Review school removed from ${project.id}.`);
    }
    const access = await createReviewAccess(project, a['teacher-email'] || 'review.teacher@221blabs.com', a['head-email'] || 'review.headmaster@221blabs.com');
    const text = [
      'Pathana Shakthi: sign-in for review',
      '',
      `Teacher     : ${access.teacher.email}  /  ${access.teacher.password}`,
      `Headmaster  : ${access.headmaster.email}  /  ${access.headmaster.password}`,
      `Student     : school code ${access.schoolCode}, then ${access.child.grade}, roll number ${access.child.roll} (Review Child)`,
      '',
      'Steps: open the app, choose Student, type the school code, tap the class, tap the name.',
      'Teacher and Headmaster: choose the role, type the email and password.',
    ].join('\n');
    writeFileSync('review-access.txt', text + '\n', { mode: 0o600 });
    console.log(text + '\n\nAlso saved in review-access.txt (not tracked by Git).');
  })().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
