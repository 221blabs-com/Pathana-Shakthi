// Every child signs in with school, roll number and a password. Generated ones
// are 6 digits (easy to type); only a salted hash is stored, and five wrong
// tries lock that child's sign-in for five minutes. The field names keep the
// older word "pin" (`pinHash`, `pinFails`, `pinLockedUntil`).
import { randomInt, randomBytes, scryptSync, timingSafeEqual } from "crypto";

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MS = 5 * 60_000;

export const isChildPassword = (value: unknown): value is string => typeof value === "string" && value.length >= 4 && value.length <= 40;

// "1111" and "1234"/"4321" are the first things a classmate tries.
export const isGuessablePin = (pin: string) => /^(\d)\1{3}$/.test(pin) || "0123456789".includes(pin) || "9876543210".includes(pin);

export function generatePin(): string {
  let pin = "";
  do pin = String(randomInt(1_000_000)).padStart(6, "0");
  while (isGuessablePin(pin));
  return pin;
}

export function hashPin(pin: string, salt = randomBytes(12).toString("hex")): string {
  return `${salt}:${scryptSync(pin, salt, 32).toString("hex")}`;
}

export function pinMatches(pin: string, stored: string): boolean {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const given = scryptSync(pin, salt, 32);
  const want = Buffer.from(hash, "hex");
  return given.length === want.length && timingSafeEqual(given, want);
}

export type PinCheck =
  | { ok: true; update: Record<string, unknown> | null }
  | { ok: false; status: number; code: "no_password" | "pin_required" | "pin_wrong" | "pin_locked"; error: string; update: Record<string, unknown> | null };

type ChildSecret = { pinHash?: string; pinFails?: number; pinLockedUntil?: number };

/** Decides one sign-in attempt against the child's record; `update` is what to save. */
export function checkPin(student: ChildSecret, password: unknown, now = Date.now()): PinCheck {
  if (!student.pinHash) return { ok: false, status: 403, code: "no_password", error: "You don't have a password yet. Ask your teacher.", update: null };
  if ((student.pinLockedUntil || 0) > now) {
    const minutes = Math.ceil(((student.pinLockedUntil || 0) - now) / 60_000);
    return { ok: false, status: 429, code: "pin_locked", error: `Too many wrong passwords. Wait ${minutes} minute${minutes === 1 ? "" : "s"} or ask your teacher.`, update: null };
  }
  if (!isChildPassword(password)) return { ok: false, status: 401, code: "pin_required", error: "Type your password.", update: null };
  if (pinMatches(password, student.pinHash)) {
    return { ok: true, update: student.pinFails || student.pinLockedUntil ? { pinFails: 0, pinLockedUntil: 0 } : null };
  }
  const fails = (student.pinFails || 0) + 1;
  if (fails >= PIN_MAX_FAILS) {
    return { ok: false, status: 429, code: "pin_locked", error: "Too many wrong passwords. Wait 5 minutes or ask your teacher.", update: { pinFails: 0, pinLockedUntil: now + PIN_LOCK_MS } };
  }
  return { ok: false, status: 401, code: "pin_wrong", error: "That roll number or password is not right. Try again.", update: { pinFails: fails } };
}

/**
 * Children of one school who share a roll number (one per class at most): the
 * password says which one. Misses are counted only when nobody matches.
 */
export function matchPassword(children: ChildSecret[], password: unknown, now = Date.now()) {
  const checks = children.map((c) => checkPin(c, password, now));
  const matches = checks.flatMap((c, i) => (c.ok ? [i] : []));
  const updates = checks.map((c) => (matches.length && !c.ok ? null : c.update));
  // The most useful reason to show: a wrong password before "locked" or "none yet".
  const order = ["pin_wrong", "pin_locked", "pin_required", "no_password"];
  const failure = checks.filter((c): c is Extract<PinCheck, { ok: false }> => !c.ok).sort((a, b) => order.indexOf(a.code) - order.indexOf(b.code))[0];
  return { matches, updates, failure };
}

/** What a new staff password must have. Returns the problem, or null. */
export function passwordProblem(password: unknown): string | null {
  const p = String(password ?? "");
  if (p.length < 8) return "Use at least 8 characters.";
  if (p.length > 100) return "Use 100 characters or fewer.";
  if (!/[A-Za-z]/.test(p) || !/\d/.test(p)) return "Use letters and at least one number.";
  if (p !== p.trim()) return "Remove the space at the start or end.";
  return null;
}
