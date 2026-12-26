// OFFLINE_MODE=true: every AI and voice pipeline runs on this computer and no
// outside AI service is called, whatever keys are in the environment.
// Sign-in and the database are still Firebase and still need the internet.
export const DEFAULT_SPEECH_SERVICE_URL = "http://127.0.0.1:8002";

export function isOfflineMode(env: NodeJS.ProcessEnv = process.env): boolean {
  return /^(true|1|yes)$/i.test(String(env.OFFLINE_MODE || "").trim());
}

/** Call once, right after the .env file is read and before any key is used. */
export function applyOfflineMode(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!isOfflineMode(env)) return false;
  env.OCR_PROVIDER = "local";
  env.AI_TEXT_PROVIDER = "local";
  env.SPEECH_PROVIDER = "local";
  env.SPEECH_SERVICE_URL ||= DEFAULT_SPEECH_SERVICE_URL;
  for (const name of [
    "GEMINI_API_KEY",
    "SARVAM_API_KEY",
    "OXFORD_APP_ID",
    "OXFORD_APP_KEY",
    "PRONUNCIATION_CHECK",
    "RUN_SYSTEM_CHECK",
  ]) {
    delete env[name];
  }
  return true;
}
