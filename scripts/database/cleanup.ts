// Removes the made-up records the setup scripts added. Only lists them unless
// --delete is given, and only works with a complete backup of the same project.
//   npx tsx scripts/database/cleanup.ts --key key.json --backup backups/<folder>
//   ... --delete                 remove what was listed
//   ... --include-used-sample    also seeded children that were used (e.g. in demos)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DocumentReference } from 'firebase-admin/firestore';
import { FILES, args, openProject, type Manifest, type Project } from './common';
import { SEEDED_SCHOOL, judgeStudent } from './sample';

/** Collections whose documents belong to one child (`studentId`). */
const CHILD_RECORDS = ['readingSessions', 'wordPractice', 'unitResponses', 'practiceResponses', 'flnChecks', 'teacherMessages'];

export async function findSampleRecords(project: Project, includeUsed: boolean) {
  const { db } = project;
  const records = new Map<string, DocumentReference[]>();
  for (const name of CHILD_RECORDS) {
    for (const doc of (await db.collection(name).get()).docs) {
      const id = String(doc.get('studentId') || '');
      records.set(id, [...(records.get(id) || []), doc.ref]);
    }
  }
  const remove: { why: string; ref: DocumentReference }[] = [];
  const undecided: string[] = [];
  const students = (await db.collection('students').get()).docs;
  const goneStudents = new Set<string>();
  for (const doc of students) {
    const verdict = judgeStudent(doc.id, doc.data(), records.has(doc.id));
    if (verdict === 'sample-used' && !includeUsed) undecided.push(`${doc.get('grade')} roll ${doc.get('rollNumber')}: ${doc.get('name')}`);
    if (verdict === 'sample' || (verdict === 'sample-used' && includeUsed)) {
      goneStudents.add(doc.id);
      remove.push({ why: 'sample child', ref: doc.ref });
      const login = db.collection('users').doc(`student_${doc.id}`);
      if ((await login.get()).exists) remove.push({ why: 'sample child sign-in', ref: login });
      for (const ref of records.get(doc.id) || []) remove.push({ why: 'sample child record', ref });
    }
  }
  // Sample classes: the app no longer reads this collection at all.
  for (const doc of (await db.collection('classes').get()).docs) remove.push({ why: 'sample class', ref: doc.ref });
  // Sample schools: the seeded accounts' school stays; others go only if nothing points at them.
  const used = new Set<string>([SEEDED_SCHOOL]);
  for (const name of ['users', 'students', 'publishedReadings', 'faculty']) {
    for (const doc of (await db.collection(name).get()).docs) {
      if (!(name === 'students' && goneStudents.has(doc.id))) used.add(String(doc.get('schoolId') || ''));
    }
  }
  for (const doc of (await db.collection('schools').get()).docs) {
    if (!used.has(doc.id)) remove.push({ why: 'unused sample school', ref: doc.ref });
  }
  return { remove, undecided };
}

export function readBackup(folder: string): Manifest {
  try {
    return JSON.parse(readFileSync(join(folder, FILES.manifest), 'utf8'));
  } catch {
    throw new Error(`No complete backup in ${folder}. Run scripts/database/backup.ts first.`);
  }
}

if (process.argv[1]?.endsWith('cleanup.ts')) {
  (async () => {
    const a = args();
    if (!a.backup) throw new Error('Give --backup <folder>: nothing is removed without one.');
    const project = openProject(a.key, a.project);
    const manifest = readBackup(a.backup);
    if (manifest.project !== project.id) throw new Error(`That backup is of ${manifest.project}, not ${project.id}.`);
    if (Date.now() - Date.parse(manifest.takenAt) > 24 * 3_600_000) throw new Error('That backup is over a day old. Take a new one.');
    const { remove, undecided } = await findSampleRecords(project, a['include-used-sample'] === 'true');
    for (const item of remove) console.log(`${item.why.padEnd(22)} ${item.ref.path}`);
    console.log(`\n${remove.length} records to remove from ${project.id}.`);
    if (undecided.length) {
      console.log(`\nKept, because they have been used (check them; --include-used-sample removes them):\n  ${undecided.join('\n  ')}`);
    }
    if (a.delete !== 'true') return console.log('\nNothing was changed. Add --delete to remove them.');
    const writer = project.db.bulkWriter();
    for (const item of remove) void writer.delete(item.ref);
    await writer.close();
    console.log('Removed. Do not run `npm run seed:students` again: it would add the sample children back.');
  })().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
  });
}
