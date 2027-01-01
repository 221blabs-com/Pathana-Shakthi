import { test } from "node:test";
import assert from "node:assert/strict";
import { checkPin, generatePin, hashPin, isGuessablePin, isChildPassword, matchPassword, passwordProblem, PIN_LOCK_MS, PIN_MAX_FAILS, pinMatches } from "./studentPin";

test("generated passwords are six digits and not the easy ones", () => {
  for (let i = 0; i < 300; i++) {
    const pin = generatePin();
    assert.ok(/^\d{6}$/.test(pin) && isChildPassword(pin) && !isGuessablePin(pin), pin);
  }
  for (const easy of ["0000", "1111", "1234", "4321", "6789"]) assert.ok(isGuessablePin(easy), easy);
});

test("only a salted hash is kept and it verifies", () => {
  const a = hashPin("2580");
  assert.ok(!a.includes("2580"));
  assert.notEqual(a, hashPin("2580"));
  assert.ok(pinMatches("2580", a));
  assert.ok(!pinMatches("2581", a));
  assert.ok(!pinMatches("2580", "garbage"));
});

test("a child without a password cannot sign in", () => {
  const r = checkPin({}, "123456");
  assert.ok(r.ok === false && r.code === "no_password");
});

test("the password picks the child when a roll number is shared", () => {
  const children = [{ pinHash: hashPin("111222") }, { pinHash: hashPin("333444") }];
  const right = matchPassword(children, "333444");
  assert.deepEqual(right.matches, [1]);
  assert.deepEqual(right.updates, [null, null], "the classmate gets no miss");
  const wrong = matchPassword(children, "999999");
  assert.deepEqual(wrong.matches, []);
  assert.deepEqual(wrong.updates, [{ pinFails: 1 }, { pinFails: 1 }]);
  assert.equal(wrong.failure?.code, "pin_wrong");
});

test("a PIN is asked for, checked, and locks after repeated misses", () => {
  const student: { pinHash: string; pinFails?: number; pinLockedUntil?: number } = { pinHash: hashPin("2580") };
  const missing = checkPin(student, undefined);
  assert.ok(missing.ok === false && missing.code === "pin_required");
  const now = 1_000_000;
  for (let i = 1; i < PIN_MAX_FAILS; i++) {
    const r = checkPin(student, "0001", now);
    assert.ok(r.ok === false && r.code === "pin_wrong");
    Object.assign(student, r.update);
  }
  const last = checkPin(student, "0001", now);
  assert.ok(last.ok === false && last.code === "pin_locked");
  Object.assign(student, last.update);
  const locked = checkPin(student, "2580", now + 1000);
  assert.ok(locked.ok === false && locked.code === "pin_locked", "even the right PIN waits");
  const later = checkPin(student, "2580", now + PIN_LOCK_MS + 1);
  assert.ok(later.ok);
  assert.deepEqual(later.ok && later.update, { pinFails: 0, pinLockedUntil: 0 });
});

test("staff passwords need length, letters and a number", () => {
  assert.equal(passwordProblem("school2026"), null);
  for (const bad of ["short1", "onlyletters", "12345678", " spaced1234"]) assert.ok(passwordProblem(bad), bad);
});
