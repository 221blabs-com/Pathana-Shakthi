// Permanently removes one person's data, for a deletion request (server/reportRoutes.ts).
import { FieldValue } from "firebase-admin/firestore";
import type { Auth } from "firebase-admin/auth";
import type { Firestore } from "firebase-admin/firestore";

/** Collections whose documents belong to one child (`studentId`). */
const CHILD_RECORDS = ["readingSessions", "wordPractice", "unitResponses", "practiceResponses", "flnChecks", "teacherMessages"];

const dropAccount = (auth: Auth, uid: string) =>
  auth.deleteUser(uid).catch((error: any) => {
    if (error?.code !== "auth/user-not-found") throw error;
  });

/** A child: record, sign-in, readings, answers, and their place in registers. */
export async function eraseStudent(db: Firestore, auth: Auth, studentId: string): Promise<number> {
  const uid = `student_${studentId}`;
  const student = await db.collection("students").doc(studentId).get();
  const writer = db.bulkWriter();
  let removed = 0;
  const remove = (ref: FirebaseFirestore.DocumentReference) => {
    removed += 1;
    void writer.delete(ref);
  };
  for (const name of CHILD_RECORDS) {
    for (const doc of (await db.collection(name).where("studentId", "==", studentId).get()).docs) remove(doc.ref);
  }
  for (const doc of (await db.collection("aiReports").where("uid", "==", uid).get()).docs) remove(doc.ref);
  // Registers keep other children's rows; only this child is taken out.
  for (const list of ["present", "absent"]) {
    for (const doc of (await db.collection("attendance").where(list, "array-contains", studentId).get()).docs) {
      void writer.update(doc.ref, { [list]: FieldValue.arrayRemove(studentId) });
    }
  }
  const schoolId = student.get("schoolId");
  if (schoolId) {
    for (const doc of (await db.collection("assessmentRounds").where("schoolId", "==", schoolId).get()).docs) {
      if (doc.get(`entries.${studentId}`) !== undefined) void writer.update(doc.ref, { [`entries.${studentId}`]: FieldValue.delete() });
    }
  }
  const login = db.collection("users").doc(uid);
  if ((await login.get()).exists) remove(login);
  if (student.exists) remove(student.ref);
  await writer.close();
  await dropAccount(auth, uid);
  return removed;
}

/**
 * A teacher or headmaster: account and profile. Chapters they published belong
 * to the class and stay, with their name taken off.
 */
export async function eraseStaff(db: Firestore, auth: Auth, uid: string): Promise<number> {
  const profile = db.collection("users").doc(uid);
  const snap = await profile.get();
  if (!snap.exists || !["faculty", "admin"].includes(snap.get("role"))) {
    throw new Error("Only a teacher or headmaster account can be removed this way.");
  }
  const writer = db.bulkWriter();
  let removed = 1;
  for (const name of ["publishedReadings", "teacherMessages"]) {
    for (const doc of (await db.collection(name).where("teacherId", "==", uid).get()).docs) {
      void writer.update(doc.ref, { teacherName: "A former teacher" });
    }
  }
  const email = snap.get("email");
  if (email) {
    for (const doc of (await db.collection("faculty").where("email", "==", email).get()).docs) {
      removed += 1;
      void writer.delete(doc.ref);
    }
  }
  for (const doc of (await db.collection("aiReports").where("uid", "==", uid).get()).docs) {
    removed += 1;
    void writer.delete(doc.ref);
  }
  void writer.delete(profile);
  await writer.close();
  await dropAccount(auth, uid);
  return removed;
}
