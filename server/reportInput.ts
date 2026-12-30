// Checks what arrives for an AI report or a deletion request. Pure, unit tested.
const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

export function cleanReport(body: any) {
  const answer = text(body?.answer, 4000);
  if (!answer) return null;
  const kind = ["tutor", "agent", "lesson"].includes(body?.kind) ? (body.kind as string) : "tutor";
  return { kind, answer, question: text(body?.question, 1000), reason: text(body?.reason, 500) };
}

export function cleanDeletionRequest(body: any) {
  const form = {
    name: text(body?.name, 100),
    school: text(body?.school, 150),
    classAndRoll: text(body?.classAndRoll, 60),
    contact: text(body?.contact, 120),
    note: text(body?.note, 1000),
  };
  const reachable = /\S+@\S+\.\S+/.test(form.contact) || form.contact.replace(/\D/g, "").length >= 8;
  return form.name.length >= 2 && form.school.length >= 2 && reachable ? form : null;
}
