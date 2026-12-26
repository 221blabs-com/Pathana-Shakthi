import test from "node:test";
import assert from "node:assert/strict";
import { localGender, localLanguage, localSynthesize, localTranscribe } from "./localSpeech";
import { applyOfflineMode } from "./offlineMode";

const reply = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

test("languages and voices map to the local service", () => {
  assert.deepEqual(["te-IN", "Telugu", "hi-IN", "Hindi", "en-IN", "", "ta-IN"].map(localLanguage), ["te", "te", "hi", "hi", "en", "en", "en"]);
  assert.equal(localGender("shubh"), "male");
  assert.equal(localGender("priya"), "female");
});

test("sends what the service expects and reads its answers", async () => {
  let sent: any;
  const doFetch = (async (url: string, init: RequestInit) => {
    sent = { url, body: JSON.parse(String(init.body)) };
    return new Response(JSON.stringify({ audioBase64: "QQ==", voice: "v" }));
  }) as unknown as typeof fetch;
  assert.deepEqual(await localSynthesize("నమస్తే", "te-IN", "ratan", 0.8, doFetch, "http://speech"), { audioBase64: "QQ==", voice: "v" });
  assert.deepEqual(sent, { url: "http://speech/synthesize", body: { text: "నమస్తే", language: "te", gender: "male", pace: 0.8 } });
  assert.equal(await localTranscribe("QQ==", "Hindi", reply(200, { transcript: "माँ" }), "http://speech"), "माँ");
});

test("failures say why", async () => {
  await assert.rejects(localTranscribe("QQ==", "te", reply(503, { detail: "No listening model installed for te" }), "http://speech"), /No listening model/);
  await assert.rejects(localTranscribe("QQ==", "te", reply(200, {}), ""), /SPEECH_SERVICE_URL/);
  const down = (async () => { throw new Error("ECONNREFUSED"); }) as unknown as typeof fetch;
  await assert.rejects(localSynthesize("a", "en", "priya", 1, down, "http://speech"), /unreachable/);
});

test("offline mode switches every pipeline to this computer and drops cloud keys", () => {
  const env: NodeJS.ProcessEnv = { OFFLINE_MODE: "true", GEMINI_API_KEY: "g", SARVAM_API_KEY: "s", AI_TEXT_PROVIDER: "gemini" };
  assert.equal(applyOfflineMode(env), true);
  assert.equal(env.OCR_PROVIDER, "local");
  assert.equal(env.AI_TEXT_PROVIDER, "local");
  assert.equal(env.SPEECH_PROVIDER, "local");
  assert.equal(env.SPEECH_SERVICE_URL, "http://127.0.0.1:8002");
  assert.equal(env.GEMINI_API_KEY, undefined);
  assert.equal(env.SARVAM_API_KEY, undefined);
  const other: NodeJS.ProcessEnv = { GEMINI_API_KEY: "g" };
  assert.equal(applyOfflineMode(other), false);
  assert.equal(other.GEMINI_API_KEY, "g");
});
