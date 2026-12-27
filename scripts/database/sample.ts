// Decides which records are the setup scripts' made-up ones. Pure, unit tested.
import { ROSTER, studentIdFor } from '../sampleRoster';

export const SEEDED_SCHOOL = 'school_telangana_ktr';

const SEEDED = new Map(
  Object.entries(ROSTER).flatMap(([grade, entries]) =>
    entries.map((e) => [e.id || studentIdFor(grade, e.roll), { grade, roll: String(e.roll), name: e.name }] as const),
  ),
);

export type StudentVerdict = 'sample' | 'sample-used' | 'real';

/**
 * `sample`: exactly as the seed wrote it and never used. `sample-used`: still
 * the seeded name, class and roll number, but something was done with it (a
 * demo, or a real child given that login), so a person has to decide.
 */
export function judgeStudent(id: string, data: Record<string, any>, hasRecords: boolean): StudentVerdict {
  const seeded = SEEDED.get(id);
  if (!seeded || data.addedBy) return 'real';
  if (data.name !== seeded.name || data.grade !== seeded.grade || String(data.rollNumber) !== seeded.roll) return 'real';
  const used =
    hasRecords ||
    Boolean(data.pinHash) ||
    [data.stars, data.sessionsCount, data.totalMinutesRead, data.wordsPracticed].some((n) => Number(n) > 0) ||
    (data.completedStoryIds?.length || 0) > 0 ||
    Object.keys(data.dailyActivity || {}).length > 0 ||
    Object.keys(data.labProgress || {}).length > 0 ||
    Object.keys(data.positions || {}).length > 0;
  return used ? 'sample-used' : 'sample';
}
