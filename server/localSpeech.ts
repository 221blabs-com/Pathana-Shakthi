// Client for backend/speech: listening and narration on this computer.
export type SpeechLanguage = "te" | "hi" | "en";

/** "te-IN", "Telugu" or "te" -> "te". Anything else is English. */
export function localLanguage(value: string): SpeechLanguage {
  const v = String(value || "").toLowerCase();
  if (v === "te" || v.startsWith("te-") || v === "telugu") return "te";
  if (v === "hi" || v.startsWith("hi-") || v === "hindi") return "hi";
  return "en";
}

/** The app's voice names, by the gender of the local voice to use. */
export function localGender(speaker: string): "male" | "female" {
  return /^(shubh|ratan)$/i.test(speaker) ? "male" : "female";
}

export function speechServiceUrl(env: NodeJS.ProcessEnv = process.env): string {
  return String(env.SPEECH_SERVICE_URL || "").trim().replace(/\/+$/, "");
}

async function call(path: string, body: unknown, doFetch: typeof fetch, url: string) {
  if (!url) throw new Error("SPEECH_SERVICE_URL is not set");
  let response: Response;
  try {
    response = await doFetch(`${url}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(60 * 1000),
    });
  } catch (error: any) {
    throw new Error(`Local speech service unreachable: ${error?.message || error}`);
  }
  const data: any = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`Local speech service: ${data?.detail || `HTTP ${response.status}`}`);
  return data;
}

export async function localTranscribe(
  audioBase64: string,
  language: string,
  doFetch: typeof fetch = fetch,
  url = speechServiceUrl()
): Promise<string> {
  const data = await call("/transcribe", { audioBase64, language: localLanguage(language) }, doFetch, url);
  return String(data.transcript || "");
}

export async function localSynthesize(
  text: string,
  language: string,
  speaker: string,
  pace: number,
  doFetch: typeof fetch = fetch,
  url = speechServiceUrl()
): Promise<{ audioBase64: string; voice: string }> {
  const body = { text, language: localLanguage(language), gender: localGender(speaker), pace };
  const data = await call("/synthesize", body, doFetch, url);
  if (!data.audioBase64) throw new Error("Local speech service returned no audio");
  return { audioBase64: data.audioBase64, voice: String(data.voice || "local") };
}
