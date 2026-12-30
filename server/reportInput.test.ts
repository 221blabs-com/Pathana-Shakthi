import test from "node:test";
import assert from "node:assert/strict";
import { cleanDeletionRequest, cleanReport } from "./reportInput";

test("a report needs the answer it is about", () => {
  assert.equal(cleanReport({ reason: "bad" }), null);
  assert.deepEqual(cleanReport({ kind: "x", answer: " a ".repeat(3000) })?.kind, "tutor");
  assert.equal(cleanReport({ answer: "x".repeat(9000) })!.answer.length, 4000);
});

test("a deletion request needs who, which school and a way to reply", () => {
  const form = { name: "Anu", school: "ZPPS Kothur", contact: "98480 12345" };
  assert.equal(cleanDeletionRequest(form)?.name, "Anu");
  assert.ok(cleanDeletionRequest({ ...form, contact: "a@b.in" }));
  assert.equal(cleanDeletionRequest({ ...form, contact: "call me" }), null);
  assert.equal(cleanDeletionRequest({ ...form, school: "" }), null);
});
