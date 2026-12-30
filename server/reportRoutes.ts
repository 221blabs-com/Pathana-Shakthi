// Reports about AI answers, and requests to delete a person's data.
// Anyone signed in can file either; only the superadmin reads and acts on them.
import { Router, type Response } from "express";
import { getFirebaseAdmin } from "./firebaseAdmin";
import { requireFirebaseUser, requireProfile, requireRole, type AuthenticatedRequest } from "./firebaseRoutes";
import { forgetProfile, rateLimit } from "./security";
import { eraseStaff, eraseStudent } from "./erasePerson";
import { cleanDeletionRequest, cleanReport } from "./reportInput";

const router = Router();
const superadmin = [requireFirebaseUser, requireRole(["superadmin"])];

const fail = (res: Response, where: string, error: any) => {
  console.error(`[REPORTS] ${where}:`, error?.message || error);
  return res.status(500).json({ error: "That could not be saved just now. Please try again." });
};

const who = (req: AuthenticatedRequest) => ({
  uid: String(req.firebaseUser?.uid || ""),
  role: String(req.appUser?.role || ""),
  name: String(req.appUser?.name || ""),
  schoolId: String(req.appUser?.schoolId || ""),
});

router.post("/reports", requireFirebaseUser, requireProfile, rateLimit("ai-report", 10, 60_000), async (req: AuthenticatedRequest, res) => {
  const report = cleanReport(req.body);
  if (!report) return res.status(400).json({ error: "Nothing to report." });
  try {
    const { db } = getFirebaseAdmin();
    const { name, ...from } = who(req);
    await db.collection("aiReports").add({ ...report, ...from, status: "open", createdAt: new Date().toISOString() });
    console.log(`[REPORTS] AI answer reported (${report.kind}) by a ${from.role}.`);
    return res.json({ ok: true });
  } catch (error) {
    return fail(res, "report", error);
  }
});

async function fileRequest(res: Response, data: Record<string, unknown>) {
  try {
    const { db } = getFirebaseAdmin();
    await db.collection("deletionRequests").add({ ...data, status: "open", createdAt: new Date().toISOString() });
    console.log("[REPORTS] A data deletion request was filed.");
    return res.json({ ok: true });
  } catch (error) {
    return fail(res, "deletion request", error);
  }
}

router.post("/account/deletion-request", requireFirebaseUser, requireProfile, rateLimit("delete-request", 3, 60_000), async (req: AuthenticatedRequest, res) => {
  const note = String(req.body?.note || "").trim().slice(0, 1000);
  return fileRequest(res, { ...who(req), note, signedIn: true });
});

// The web form on /delete-data.html, for parents who have no account.
router.post("/public/deletion-request", rateLimit("delete-form", 3, 10 * 60_000), async (req, res) => {
  const form = cleanDeletionRequest(req.body);
  if (!form) return res.status(400).json({ error: "Please give the person's name, the school and a phone number or email." });
  return fileRequest(res, { ...form, signedIn: false });
});

router.get("/superadmin/reports", ...superadmin, async (_req, res) => {
  try {
    const { db } = getFirebaseAdmin();
    const list = async (name: string) =>
      (await db.collection(name).orderBy("createdAt", "desc").limit(100).get()).docs.map((d) => ({ id: d.id, ...d.data() }));
    return res.json({ reports: await list("aiReports"), requests: await list("deletionRequests") });
  } catch (error) {
    return fail(res, "list", error);
  }
});

router.patch("/superadmin/reports/:kind/:id", ...superadmin, async (req, res) => {
  const collection = req.params.kind === "request" ? "deletionRequests" : "aiReports";
  try {
    const { db } = getFirebaseAdmin();
    await db.collection(collection).doc(req.params.id).update({ status: "done", closedAt: new Date().toISOString() });
    return res.json({ ok: true });
  } catch (error) {
    return fail(res, "close", error);
  }
});

/** People who could be the one a request is about. */
router.get("/superadmin/deletion-requests/:id/matches", ...superadmin, async (req, res) => {
  try {
    const { db } = getFirebaseAdmin();
    const request = (await db.collection("deletionRequests").doc(req.params.id).get()).data();
    if (!request) return res.status(404).json({ error: "Request not found." });
    const name = String(request.name || "").trim().toLowerCase();
    const sameName = (value: unknown) => !!name && String(value || "").toLowerCase().includes(name);
    const matches: { type: "student" | "staff"; id: string; label: string }[] = [];
    const ownStudent = request.role === "student" && request.uid ? String(request.uid).replace(/^student_/, "") : "";
    for (const doc of (await db.collection("students").get()).docs) {
      if (ownStudent ? doc.id === ownStudent : !request.uid && sameName(doc.get("name"))) {
        matches.push({ type: "student", id: doc.id, label: `${doc.get("name")} · ${doc.get("grade")} roll ${doc.get("rollNumber")} · ${doc.get("schoolName") || doc.get("schoolId")}` });
      }
    }
    for (const doc of (await db.collection("users").where("role", "in", ["faculty", "admin"]).get()).docs) {
      if (request.uid ? doc.id === request.uid : sameName(doc.get("name"))) {
        matches.push({ type: "staff", id: doc.id, label: `${doc.get("name")} · ${doc.get("role")} · ${doc.get("email")}` });
      }
    }
    return res.json({ matches: matches.slice(0, 20) });
  } catch (error) {
    return fail(res, "matches", error);
  }
});

router.post("/superadmin/deletion-requests/:id/erase", ...superadmin, async (req: AuthenticatedRequest, res) => {
  const type = String(req.body?.type || "");
  const personId = String(req.body?.personId || "");
  if (!["student", "staff"].includes(type) || !personId || personId.includes("/")) {
    return res.status(400).json({ error: "Choose who to delete." });
  }
  try {
    const { db, auth } = getFirebaseAdmin();
    const ref = db.collection("deletionRequests").doc(req.params.id);
    if (!(await ref.get()).exists) return res.status(404).json({ error: "Request not found." });
    const removed = type === "student" ? await eraseStudent(db, auth, personId) : await eraseStaff(db, auth, personId);
    forgetProfile(type === "student" ? `student_${personId}` : personId);
    // The request itself keeps no personal details once it is carried out.
    await ref.set({ status: "done", closedAt: new Date().toISOString(), removed, closedBy: req.firebaseUser.uid });
    console.log(`[REPORTS] Deletion carried out: ${removed} records.`);
    return res.json({ ok: true, removed });
  } catch (error) {
    return fail(res, "erase", error);
  }
});

export default router;
