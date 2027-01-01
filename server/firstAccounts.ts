// The first sign-ins of a brand-new database: one school with a superadmin, a
// headmaster, a teacher, one child and one chapter. Runs only while there is no
// school at all, and only once. Only password hashes are kept here; change or
// remove these accounts before real schools use the project.
import { getFirebaseAdmin } from "./firebaseAdmin";

const SCHOOL = { id: "school_221b_demo", name: "221B Demo School" };

const STAFF = [
  { uid: "first_superadmin", role: "superadmin", name: "Super Admin", email: "superadmin@221blabs.com",
    salt: "zMpRAW08Gsr4qlrqkwJhkQ==", hash: "P94nMFBNYYbDzk0kP50deYLIlw3x35P4KeZ7XictUGItKesGfsQeUQB5hkHJH9gMWsVamiemCOg1Yn9V/jFvJA==" },
  { uid: "first_headmaster", role: "admin", name: "Demo Headmaster", email: "headmaster@221blabs.com",
    salt: "zeyyWOwU/+mcZG+1poEBqA==", hash: "AVj83fnFwqN6Uo7qMsRvpQROvJ4jVvnMsL3VWRQHs+O7vL9Iik11yGKJhrq/bYAGFPCUeNfKv9sNN+i2eraDKA==" },
  { uid: "first_teacher", role: "faculty", name: "Demo Teacher", email: "teacher@221blabs.com",
    salt: "52GmDmDYolbZGPjaJYkJrQ==", hash: "7mprlI2xWlDpFbPDeXkKn+McpXjHTMimVSo6v6WGTdElU5vTyVjts7DTRKRGhhB5A2dcQBBFo1HzYG3Zjd9Uwg==" },
];
const CHILD_HASH = "4b663a7a3211f76580933793:697bb7b52332e1bb03ef726996cbc3dad5caf5555687a10ce00de566632d9e46";

export async function ensureFirstAccounts(): Promise<boolean> {
  const { db, auth } = getFirebaseAdmin();
  if (!(await db.collection("schools").limit(1).get()).empty) return false;
  const marker = db.collection("system").doc("firstAccounts");
  // create() fails if it exists, so only one request ever does this.
  const claimed = await marker.create({ at: new Date().toISOString() }).then(() => true, () => false);
  if (!claimed) return false;
  try {
    const now = new Date().toISOString();
    const result = await auth.importUsers(
      STAFF.map((s) => ({ uid: s.uid, email: s.email, emailVerified: true, displayName: s.name, passwordHash: Buffer.from(s.hash, "base64"), passwordSalt: Buffer.from(s.salt, "base64") })),
      { hash: { algorithm: "STANDARD_SCRYPT", memoryCost: 16384, parallelization: 1, blockSize: 8, derivedKeyLength: 64 } },
    );
    if (result.failureCount) throw new Error(result.errors[0]?.error?.message || "Could not create the accounts.");
    const batch = db.batch();
    for (const s of STAFF) {
      batch.set(db.collection("users").doc(s.uid), {
        id: s.uid, uid: s.uid, role: s.role, name: s.name, email: s.email, schoolId: SCHOOL.id, schoolName: SCHOOL.name, active: true, createdAt: now,
        ...(s.role === "faculty" ? { grades: Array.from({ length: 10 }, (_, i) => `Class ${i + 1}`) } : {}),
      });
    }
    batch.set(db.collection("students").doc("DEMO001"), {
      id: "DEMO001", name: "Demo Student", grade: "Class 3", rollNumber: "1", avatar: "🧒", schoolId: SCHOOL.id, schoolName: SCHOOL.name,
      active: true, pinHash: CHILD_HASH, addedBy: "first_teacher", createdAt: now, updatedAt: now,
    });
    batch.set(db.collection("publishedReadings").doc("demo_chapter_1"), {
      grade: "Class 3", subject: "English", language: "English", bookTitle: "Demo Reader", bookId: "demo_book",
      chapterNumber: "1", chapterOrder: 1, chapterCount: 1, chapterTitle: "The Clever Crow",
      teacherId: "first_teacher", teacherName: "Demo Teacher", schoolId: SCHOOL.id, imageCount: 0, createdAt: now,
      paragraphs: [
        "A crow was very thirsty. He looked for water everywhere.",
        "He saw a pot with a little water at the bottom. His beak could not reach it.",
        "He dropped small stones into the pot one by one. The water came up and he drank it.",
      ],
      summary: "A thirsty crow drops stones into a pot until he can drink.", tables: [], primaryTopic: "Thinking", importantConcepts: [],
      learningObjectives: ["Tell the story in your own words"],
      keyVocabulary: [{ word: "thirsty", meaning: "wanting water", phonetic: "" }, { word: "beak", meaning: "a bird's hard mouth", phonetic: "" }],
      comprehensionQuiz: [{ question: "What did the crow drop into the pot?", options: ["Stones", "Leaves", "Sticks", "Sand"], correctOptionIndex: 0, explanation: "He dropped small stones." }],
      quizVersion: 2,
    });
    batch.set(db.collection("schools").doc(SCHOOL.id), { id: SCHOOL.id, name: SCHOOL.name, headmasterName: "Demo Headmaster" });
    await batch.commit();
    console.log("[SETUP] First accounts created.");
    return true;
  } catch (error) {
    await marker.delete().catch(() => undefined);
    throw error;
  }
}

// The owner's chosen demo sign-ins (1 Jan 2027), applied once. Staff passwords
// were set in Firebase itself and are not in this file; the demo child's short
// password is public knowledge, so remove the demo child before real use.
const DEMO_EMAILS = { first_teacher: "shailaja.devi@school.gov.in", first_headmaster: "headmaster@mpps.tgedu.in" };
const DEMO_CHILD_HASH = "0086bfd9bae6103a0998c2ca:68b3831cf91c48666105262ef714a8b88902153cae793db4a933ddc34d05283f";

export async function ensureDemoSignIns(): Promise<void> {
  const { db, auth } = getFirebaseAdmin();
  const child = db.collection("students").doc("DEMO001");
  if (!(await child.get()).exists) return;
  const marker = db.collection("system").doc("demoSignIns");
  const claimed = await marker.create({ at: new Date().toISOString() }).then(() => true, () => false);
  if (!claimed) return;
  try {
    for (const [uid, email] of Object.entries(DEMO_EMAILS)) {
      await auth.updateUser(uid, { email, emailVerified: true });
      await db.collection("users").doc(uid).set({ email }, { merge: true });
    }
    await child.update({ pinHash: DEMO_CHILD_HASH, pinFails: 0, pinLockedUntil: 0 });
    console.log("[SETUP] Demo sign-ins updated.");
  } catch (error) {
    await marker.delete().catch(() => undefined);
    throw error;
  }
}
