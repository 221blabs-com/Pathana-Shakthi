// Optional 4-digit sign-in PIN for a child. The school code keeps outsiders
// out; the PIN stops one child signing in as a classmate. Only a salted hash is
// stored, and five wrong tries lock that child's sign-in for five minutes.
import { randomInt, randomBytes, scryptSync, timingSafeEqual } from "crypto";

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MS = 5 * 60_000;

export const isPin = (value: unknown): value is string => typeof value === "string" && /^\d{4}$/.test(value);

// "1111" and "1234"/"4321" are the first things a classmate tries.
export const isGuessablePin = (pin: string) => /^(\d)\1{3}$/.test(pin) || "0123456789".includes(pin) || "9876543210".includes(pin);

export function generatePin(): string {
  let pin = "";
  do pin = String(randomInt(10_000)).padStart(4, "0");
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
  | { ok: false; status: number; code: "pin_required" | "pin_wrong" | "pin_locked"; error: string; update: Record<string, unknown> | null };

/** Decides one sign-in attempt against the child's record; `update` is what to save. */
export function checkPin(student: { pinHash?: string; pinFails?: number; pinLockedUntil?: number }, pin: unknown, now = Date.now()): PinCheck {
  if (!student.pinHash) return { ok: true, update: null };
  if ((student.pinLockedUntil || 0) > now) {
    const minutes = Math.ceil(((student.pinLockedUntil || 0) - now) / 60_000);
    return { ok: false, status: 429, code: "pin_locked", error: `Too many wrong PINs. Wait ${minutes} minute${minutes === 1 ? "" : "s"} or ask your teacher.`, update: null };
  }
  if (!isPin(pin)) return { ok: false, status: 401, code: "pin_required", error: "Type your 4-number PIN.", update: null };
  if (pinMatches(pin, student.pinHash)) {
    return { ok: true, update: student.pinFails || student.pinLockedUntil ? { pinFails: 0, pinLockedUntil: 0 } : null };
  }
  const fails = (student.pinFails || 0) + 1;
  if (fails >= PIN_MAX_FAILS) {
    return { ok: false, status: 429, code: "pin_locked", error: "Too many wrong PINs. Wait 5 minutes or ask your teacher.", update: { pinFails: 0, pinLockedUntil: now + PIN_LOCK_MS } };
  }
  return { ok: false, status: 401, code: "pin_wrong", error: "That PIN is not right. Try again.", update: { pinFails: fails } };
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
