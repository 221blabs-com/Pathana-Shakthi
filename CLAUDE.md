# Pathana Shakthi — CLAUDE.md

AI reading tutor for Indian primary schools (Telugu / Hindi / English), built by 221B Labs.
Students read along with narrated stories, get pronunciation feedback, and teachers can turn
a scanned textbook into read-along content. This file orients Claude Code (or any future
contributor) quickly — it is not marketing copy, it is setup + architecture truth.

## Repo layout

```
src/                 React 19 + Vite 6 frontend (TypeScript)
  components/        UI. TeacherDashboard/ has the OCR + story-generator modals.
                      Pages/ has the routed top-level screens (Login, Faculty, SuperAdmin...).
  services/          Client-side logic: firebase.ts (Auth), offlineStorage.ts (local
                      persistence + sync), speechSynthesis.ts / speechRecognition.ts
                      (Sarvam TTS/STT wrappers), backendApi.ts, publishedReadingToStory.ts
                      (converts a published textbook reading into the Story shape the
                      reader already knows how to show).
  types.ts           Shared TypeScript types for the whole frontend + informally mirrored
                      by server.ts's `any`-typed JSON shapes (server.ts does not import
                      from here — keep both in sync by hand when changing OCR/analysis shapes).
server.ts             Single Express server: serves the Vite app AND the JSON API. Owns
                      Sarvam TTS/STT, Ollama-based textbook/story/pronunciation AI, and the
                      OCR job-orchestration layer that talks to backend/ocr.
server/               Firebase Admin routes (auth verification, curriculum, reading-session
                      sync, analytics) — mounted into server.ts as a sub-router.
backend/ocr/          Standalone Python FastAPI microservice (port 8001) that does the actual
                      OCR. Runs Docling. See "OCR service (Docling)" below — this is not
                      Firebase Functions or anything cloud-hosted, it's a local process.
scripts/              One-off Firebase seed scripts (schools/students/faculty/curriculum).
```

## Dev commands

```bash
npm install
cp .env.example .env        # fill in the values you have; see below for what's required per feature
npm run dev                  # tsx server.ts — serves API + Vite dev middleware on :3000
npm run lint                 # tsc --noEmit
npm run build                # vite build + esbuild bundle of server.ts -> dist/server.cjs
npm run start                # node dist/server.cjs (production, after build)
npm run seed:firebase        # tsx scripts/seedFirebase.ts && seedCurriculum.ts
```

There is no JS test framework installed (no jest/vitest). Node 22 ships a built-in test
runner; TypeScript test files run directly via `npx tsx --test <file>`, no extra dependency
needed. Python OCR tests use stdlib `unittest` for the same reason.

```bash
npm run test        # both suites below
npm run test:unit   # server/*.test.ts + src/services/*.test.ts + src/data/learnPlay.test.ts —
                     # pure OCR-mapping + reading-to-Story conversion logic, no server needed
npm run test:ocr    # backend/ocr/test_main.py — needs backend/ocr's deps installed
                     # (pip install -r backend/ocr/requirements.txt in whatever env/venv
                     # python3 resolves to); does NOT need the EasyOCR model download,
                     # it only exercises build_chapters()/picture_to_payload()/table_to_payload()
                     # against hand-built DoclingDocument objects, never DocumentConverter.convert()
```

## The three backend services

This app talks to three separate local processes. All three are optional in the sense that
the app degrades feature-by-feature if one is missing (see each section), but nothing works
end-to-end without all three running.

### 1. Express server (`server.ts`, port 3000)

Always required — this is the only thing the browser talks to. Serves the frontend and all
`/api/*` routes, and proxies to the other two services below.

### 2. Ollama (local LLM, default `http://127.0.0.1:11434`)

Powers textbook chapter analysis (subject/grade/summary/vocabulary extraction), Read-Along
story generation, and pronunciation evaluation. Install from https://ollama.com, then:

```bash
ollama pull qwen2.5:3b   # or set OLLAMA_MODEL to whatever you pull
```

`OLLAMA_BASE_URL` / `OLLAMA_MODEL` in `.env` control this. If Ollama is unreachable, textbook
analysis falls back to a lightweight local summary per chapter (see
`buildFallbackChapterResult` in `server.ts`) rather than failing outright — OCR'd text and
images are never lost, only the AI-authored summary/vocabulary/objectives are skipped.

### 3. OCR service (`backend/ocr/main.py`, port 8001) — **Docling + EasyOCR**

OCR runs on **IBM Docling** (`docling` PyPI package) for layout/table/picture extraction,
with **EasyOCR** as the text-recognition backend (switched from Tesseract — see below).
Docling's `mode=OcrMode.FULL_PAGE` (the modern, engine-agnostic form of the old
`force_full_page_ocr` flag) avoids a specific failure mode common to Indian-language
textbook PDFs: legacy DTP fonts remap glyphs to arbitrary Unicode code points, so trusting a
PDF's embedded text layer (instead of always rendering + OCRing every page) can silently
produce confident-looking garbage text. Docling also extracts embedded pictures
(`generate_picture_images`) and tables (`do_table_structure`) per chapter.

**Why EasyOCR, not Tesseract:** Tesseract's default trained data struggles with Telugu/Hindi
conjuncts and ligatures common in SCERT textbook fonts. EasyOCR's deep-learning recognizers
are meaningfully more accurate for these scripts, at the cost of a real dependency (PyTorch)
instead of a small CLI binary. **Important constraint:** EasyOCR cannot combine two Indic
scripts in one `Reader` — Telugu and Hindi each need their own recognizer, each paired with
English (which EasyOCR can combine with almost anything). See `EASYOCR_LANG_GROUPS` in
`backend/ocr/main.py`: `"telugu" -> [["te","en"]]`, `"hindi" -> [["hi","en"]]`,
`"english" -> [["en"]]`, and `"auto"` (no language picked) runs **both** the Telugu+English
and Hindi+English passes and keeps whichever recognized more text
(`_chapters_text_volume`/`run_docling_job`) — slower, but only on that fallback path; the
teacher's normal per-upload language pick (`TextbookOCRModal.tsx`) stays a single fast pass.

**Setup:**

```bash
cd backend/ocr
# CPU-only torch/torchvision FIRST, as its own step — plain `pip install torch`
# (which easyocr, in requirements.txt, would otherwise pull in transitively)
# resolves to a CUDA build on Linux and drags in several GB of unused nvidia-*
# CUDA runtime packages, wasted space on a CPU-only host.
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8001
```

No system package (no `apt-get install tesseract-ocr...`) is needed anymore — EasyOCR ships
as a Python dependency, not a CLI binary.

**First run downloads models** — Docling's layout model (`docling-project/docling-layout-heron`)
from Hugging Face, and EasyOCR's CRAFT text-detector + per-language recognizer weights from
GitHub (`JaidedAI/EasyOCR` releases) — a few hundred MB combined, one-time, then cached
locally (`~/.cache/docling`, `~/.cache/huggingface`, `~/.EasyOCR`). This needs a real internet
connection on first run; after that it works fully offline. If you're behind a restrictive
proxy/firewall, the OCR service will start fine but every OCR job will fail with a
`403`/connection error the first time — this is the model download, not a bug in the app.

`OCR_SERVICE_URL` in `.env` points the Express server at this service (defaults to
`http://127.0.0.1:8001`, i.e. same machine).

**Contract between server.ts and this service** (`POST /ocr`, `GET /ocr/status/:jobId`):
async job pattern — `POST /ocr` returns a `jobId` immediately, `server.ts` polls
`/ocr/status/:jobId` until `status` is `completed`/`failed`. A completed job's `chapters`
field is the important part:

```jsonc
{
  "success": true,
  "filename": "textbook.pdf",
  "pages": 42,
  "languagesUsed": ["te", "en"],
  "chapters": [
    {
      "heading": "Chapter 3: The Clever Crow",
      "pageNumber": 12,
      "paragraphs": ["...", "..."],
      "images": [
        { "base64": "...", "mimeType": "image/jpeg", "pageNumber": 12, "caption": "..." }
      ],
      "tables": [
        { "markdown": "| Item | Count |\n|---|---|\n| Apples | 5 |", "pageNumber": 13, "caption": "..." }
      ]
    }
  ]
}
```

Extracted images are downscaled (`PICTURE_MAX_DIMENSION`, 1600px longest side) and encoded as
JPEG (`PICTURE_JPEG_QUALITY`, 82), not PNG — these are photos/illustrations, not line art, so
JPEG is a large space saving at no visible quality loss. Tables are exported as GFM markdown
via Docling's `TableItem.export_to_markdown()` — `do_table_structure=True` was already
computing them, but they used to be silently dropped entirely (`build_chapters` had no branch
for `TableItem`); they're now attached to their chapter like images are.

`server.ts`'s `chaptersFromDoclingResult()` reshapes this into the `DetectedChapter[]` shape
the rest of the pipeline (`analyzeChapterBatch`, `normalizeChapterResult`,
`buildFallbackChapterResult`, all in `server/textbookOcr.ts`/`server.ts`) already expects.
Chapter analysis is **batched**, not one Ollama call per chapter: `buildChapterBatches` groups
3-4 chapters (up to a combined character budget) into a single Ollama call
(`analyzeChapterBatch`), matching each result back to its chapter by an explicit
`chapterIndex` the model is asked to echo (`matchChapterBatchResults`) — a garbled or
reordered batch response only degrades that batch's chapters to the same per-chapter
OCR-backed fallback a single failed call would use, never the whole book.

**Language selection:** the teacher picks Telugu/Hindi/English in the OCR upload UI
(`TextbookOCRModal.tsx`); `server.ts` sends the matching lowercase word
(`"telugu"|"hindi"|"english"`) to the OCR service, which resolves it to an EasyOCR language
group via `EASYOCR_LANG_GROUPS` (`backend/ocr/main.py`) — see above for why Telugu/Hindi can't
be combined in one pass. EasyOCR uses ISO 639-1 codes (`te`/`hi`/`en`), unlike Tesseract's old
ISO 639-2 (`tel`/`hin`/`eng`).

## Deploying (Vercel, from Oct 2026)

Production moved from Render to the Vercel project `pathana-shakthi` (team
`pranaytadakamallas-projects`, framework preset Vite, Git-connected: every push builds,
`master` is production). `npm run build` writes the static app to `dist/` and the API bundle
to `dist/server.cjs`; `api/index.js` (an ESM file, the package is `"type": "module"`)
re-exports that bundle's Express app as one serverless function, and `vercel.json` rewrites
`/api/*` to it and every other path to `index.html` (so `/student`, `/faculty` and refreshes
work). `server.ts` exports `app` and only calls `listen` when `VERCEL` is unset; on Vercel it
skips the once-per-deploy system/pronunciation checks (SuperAdmin → System check still runs
them) and looks up the Sarvam pronunciation dictionaries once per instance. Vite is imported
dynamically (dev only) so it is not traced into the function. The build also writes
`dist/app-assets.json` for the service worker.
Vercel's Node runtime does not allow `require()` of an ES module, and `firebase-admin` 14 pulls
in `jwks-rsa` 4, which `require`s the ESM-only `jose` 6 (`ERR_REQUIRE_ESM`, every API request
crashed). `package.json` `overrides` pins `jwks-rsa` to `^3.2.2` (same `jwks()`/`getSigningKey`
API that `firebase-admin/lib/utils/jwt.js` uses, CommonJS `jose` 4). Check new dependencies with
`node --no-experimental-require-module` against the built function
(`.vercel/output/functions/api/index.func` after `vercel build`).

**Environment variables** go in the Vercel project settings (Production + Preview): the
`VITE_FIREBASE_*` web config is needed at **build** time (without it the bundle has no
Firebase config and nobody can sign in), plus `FIREBASE_PROJECT_ID`,
`FIREBASE_SERVICE_ACCOUNT_JSON`, `GEMINI_API_KEY`, `SARVAM_API_KEY`, `OCR_PROVIDER=gemini`,
`AI_TEXT_PROVIDER=gemini` (and `OXFORD_APP_ID`/`OXFORD_APP_KEY` if used).

**Limits on Vercel:** a request or response body is at most 4.5 MB, a function runs at most
300 s (`maxDuration`), and nothing is kept between requests (rate limits and the TTS clip cache
are per instance). So textbooks are processed **in steps driven by the browser**
(`src/services/textbookSteps.ts`, server routes under "TEXTBOOK OCR, ONE STEP PER REQUEST" in
`server.ts`), used when `GET /api/ocr/steps/config` says `stepwise` (on Vercel, or with
`OCR_PROVIDER=gemini`; a server with the local Docling service keeps the one-request background
job):
- the browser cuts the PDF with `pdf-lib` into 4-page pieces (single pages when a piece is over
  4 MB; a page over 4 MB is reported as unreadable) and posts each as the raw body of
  `POST /api/ocr/steps/pages` (3 at a time): `readPagesWithGemini` (`server/geminiAi.ts`, the
  page-reading half of `runGeminiOcr`) returns that piece's page blocks and pictures, renumbered
  to book pages. A piece can't tell a logo from a picture, so it returns repeated images on every
  page (`extractPdfImages(pdf, keepRepeated)`) and the browser drops any picture on 3+ pages;
  a response carries at most ~3.4 MB of pictures. A PDF `pdf-lib` can't split is sent whole when
  it is under 4 MB (the server's pdf.js reads it), otherwise the teacher is asked to re-save it;
- pictures stay in the browser and the AI steps get `ref:n` placeholders instead:
  `structure` (sections + book-structure pass) → `cleanup` → `analyze` (one batch per request) →
  `finish` (metadata, past-limit fallbacks, `combineTextbookAnalysis`); the browser swaps the
  pictures back in. The same stage functions (`structureBookStage`, `bookMetadataStage`,
  `analysisBatchesFor`, `analysedBook`) run inside `processTextbookJob`;
- publishing (always in steps now, any host): `POST /api/readings/publish-book/prepare` (joins
  page breaks, splits long chapters, gives a `bookId`), then `publish-book/chapter` per chapter
  (2 at a time, quiz written there; refuses a `bookId` that belongs to another teacher), then
  `POST /api/readings/:id/images` adds its pictures in ≤3 MB batches (`imageCount` incremented).
  Single-chapter publish sends the text first and its pictures the same way;
- "Fix questions" (`fill-quizzes`) answers within ~200 s with `more: true` and the panel asks
  again; "Clean up book" stops starting new analysis batches after ~150 s (the rest are analysed
  on the next clean-up).

**Function files:** Vercel only packs what its file tracer finds, and `vercel.json`
`includeFiles` was not applied (tested with `vercel build`). pdf.js (rendering/cropping pictures
of scanned books, damaged PDFs) is loaded with a runtime `import()`, reads its data folders by
computed paths and loads `pdf.worker.mjs` itself, so `api/index.js` has a never-run block that
imports `pdf.mjs`, `pdf.worker.mjs` and `@napi-rs/canvas` (now a direct dependency at pdf.js's
version, deduped to one copy) and calls `api/_pdfjs-files.cjs` (wildcard reads of `cmaps/`,
`standard_fonts/`, `wasm/`, `iccs/`). The function is ~95 MB (limit 250 MB).

**Testing the steps locally:** `vercel build` in a copy of the repo with a hand-written
`.vercel/project.json`, then run `.vercel/output/functions/api/index.func/api/index.js` behind a
small HTTP wrapper that rejects bodies over 4.5 MB, with `node --no-experimental-require-module`,
the Firebase Auth + Firestore emulators (`FIREBASE_AUTH_EMULATOR_HOST`,
`FIRESTORE_EMULATOR_HOST`, project `demo-…`) and a stand-in Gemini server
(`GOOGLE_GEMINI_BASE_URL`). Drive `textbookSteps.ts` from Node with `node --import tsx
--experimental-test-module-mocks` (mock `backendApi`'s `authHeaders`, prefix relative `fetch`
URLs). Done on 19 Oct: a 10-page book (logo on every page dropped, illustration kept and stored),
a 17.5 MB scan (pieces split to single pages, a 5 MB page reported), drawn pictures cropped by
pdf.js inside the function, and the old background job on a normal server.

## Deploying (Render, until Oct 2026)

Three Render services, one per local process above:

- **Express server** — plain Node web service (`npm install && npm run build`,
  `npm run start`), no Dockerfile needed.
- **Docling OCR** — `backend/ocr/Dockerfile` (Docker runtime, build context = repo root,
  CPU-only torch/torchvision installed as their own step before `requirements.txt` — see
  above). Listens on `$PORT`, not a fixed 8001.
- **Ollama** — `backend/ollama/Dockerfile` wraps the official `ollama/ollama` image;
  `backend/ollama/start.sh` reads `$PORT` into `OLLAMA_HOST` (Ollama binds a fixed port by
  default, which doesn't work on a platform that assigns it at runtime) and pulls
  `OLLAMA_MODEL` (default `qwen2.5:3b`) on boot.

Point the Express server's `OCR_SERVICE_URL`/`OLLAMA_BASE_URL` at the other two services'
Render URLs (private networking between services if available, public URLs otherwise).
Neither Docker service has a persistent disk attached by default (add one per service in
the Render dashboard if you want the Docling layout model and the pulled Ollama model to
survive a restart instead of re-downloading each time) — this is not something the current
Render MCP tooling can provision. Render's Free tier (512MB RAM) is almost certainly too
small for Docling's model loading or for Ollama serving a 3B model; both want real headroom
(2GB+ RAM) to avoid OOM crashes under load. Free-tier services also sleep after 15 idle
minutes and answer `429`/`503` while waking; `server.ts`'s `waitForOcrServiceAwake` pings the
OCR service awake (with backoff) before creating a job for that reason. On free-tier hosts,
set `OCR_PROVIDER=gemini` / `AI_TEXT_PROVIDER=gemini` on the web service so every upload
doesn't first wait for a local service that can't run there (see below).

**Current production setup (Oct 2026):** only `pathana-shakthi-web` runs, with
`OCR_PROVIDER=gemini` and `AI_TEXT_PROVIDER=gemini`; `pathana-shakthi-ocr` and
`pathana-shakthi-ollama` are **suspended** in Render (unused, and too big for the free plan).
The startup banner prints "not used" for a local service whose provider is `gemini`. Resume
both and switch the providers back to `auto` only after moving them to a plan with real RAM.

## Gemini fallback (`server/geminiAi.ts`)

Cloud fallback for both local AI services, so the textbook pipeline works on hosts too small
to run them. `GEMINI_API_KEY` enables it; `OCR_PROVIDER` / `AI_TEXT_PROVIDER` choose
`auto` (default: local first, Gemini when the local service is unreachable, crashes, or reads
nothing), `local` (never Gemini), or `gemini` (skip the local service).

- **Text AI:** `generateWithOllama()` in `server.ts` is the single entry point for every text
  generation (chapter analysis, metadata, quiz, stories, pronunciation), so the fallback lives
  there. After one Ollama failure it goes straight to Gemini for 5 minutes
  (`OLLAMA_COOLDOWN_MS`) instead of paying Ollama's connection/timeout cost on every batch.
  The Ollama JSON schema (`format`) is passed through as Gemini's `responseJsonSchema`.
- **OCR:** `runOcrWithFallback()` → `runGeminiOcr()`. PDFs are split with `pdf-lib` into
  4-page requests (`PAGES_PER_REQUEST`; dense Telugu costs many output tokens per page), 3 in
  parallel. Each returns per-page blocks (`chapter_heading`/`subheading`/`paragraph`/`table`/
  `caption`) through a response schema; `doclingChaptersFromOcrPages()`
  (`server/textbookOcr.ts`, pure + unit tested) turns them into exactly the
  `{heading, pageNumber, paragraphs, images, tables}` chapters backend/ocr returns, so
  `chaptersFromDoclingResult` and everything after it (analysis, publish, student reader) is
  unchanged. A failed or truncated 4-page request is retried page by page; pages that still
  fail are reported as `ocr.failedPages` and shown to the teacher in `TextbookOCRModal.tsx`
  rather than silently missing. **Damaged PDFs:** pdf-lib cannot split some files (broken
  cross-reference table, invalid objects — "Expected instance of PDFDict" on a real upload);
  then `openPdfPageRenderer` (`server/pdfFigures.ts`, pdf.js, which rebuilds what it can)
  renders each page to a 2000px JPEG and the same 4-page requests carry images instead. A page
  pdf-lib can't copy is rendered on its own, and a page that comes back with no text is retried
  once as an image (up to 60 pages; pages that render blank are skipped, never sent). A file
  with under 40 characters of text in total is reported to the teacher ("Almost no readable
  text…") instead of becoming an empty book — an 85-page Hindi PDF once came back as 20
  characters. A file neither library can open asks the teacher to save/print it as a new PDF.
- **Pictures:** Gemini can't return image crops, so `extractPdfImages()` copies embedded JPEG
  streams straight out of the PDF (a PDF JPEG stream is a complete JPEG file — no image
  library). It skips logos repeated on 3+ pages, CMYK/non-JPEG images, images over 700 KB
  (Firestore's 1 MiB/doc limit after base64), and **scanned books entirely** (≥50% of pages
  are one full-page image — extracting those would just duplicate the text as a photo).
  Scanned books therefore publish text-only through the fallback; the Docling path does crop
  pictures out of scans.
- **Models:** a comma-separated chain (`GEMINI_MODEL`, `GEMINI_OCR_MODEL`; default
  `gemini-3.6-flash, gemini-3.5-flash, gemini-flash-lite-latest, gemini-3-flash-preview,
  gemini-3.5-flash-lite, gemini-3.8-flash` — each model has its own free quota and its own
  overload spells, so a long chain keeps a book moving). A 154-page book took 27 min on the old
  3-model chain (3.5-flash out of daily quota, 3.5-flash-lite and 3.8-flash answering 503);
  on 30 Sep 3.6-flash read a test page exactly in ~5 s vs 26 s for 3.5-flash-lite.
  `OCR_CONCURRENCY` is 4. `gemini-2.5-*` is retired for new keys
  (404). A model that refuses (429 quota, 503 overload, 404) is skipped for a cooldown (an
  hour for a daily quota) and the next model is tried immediately.
- **Quota:** on the free tier `gemini-3.5-flash` allows only ~20 requests/day per project; a
  200-page book is ~50 OCR + ~15 analysis requests. Real use needs billing enabled on the
  key's Google AI Studio project, otherwise everything quietly runs on flash-lite (or fails
  once every model's daily quota is gone).
- **Known limitation:** Gemini reads PDFs partly from their embedded text layer. The prompt
  tells it to trust the visible glyphs over a (legacy-font, garbage) text layer, but unlike
  Docling's forced full-page OCR this is not a guarantee.

## Firebase

See `FIREBASE_SETUP.md` for the full walkthrough (project creation, Auth providers,
Firestore, service account, seeding).

### SuperAdmin auth

The SuperAdmin portal (`SuperAdminPortalPage.tsx`, mounted at the obscure URL path
`/superadmin221b`) used to gate itself with a **client-side hardcoded passkey**
(`SUPERADMIN_DEFAULT_KEY` in `authService.ts`, plus two other hardcoded strings) — since
that's frontend source, the "secret" was compiled straight into the public JS bundle and
`grep`-able by anyone, and `/api/superadmin/telemetry` had zero server-side auth check on
top of it. This has been fixed: SuperAdmin login is now real Firebase email/password auth
(`firebaseAuthService.loginWithPassword(email, password, 'superadmin')`, same call faculty/
admin already used), verified server-side by `requireFirebaseUser` + `requireRole(['superadmin'])`
middleware on `/api/superadmin/telemetry`. The account itself comes from
`npm run seed:firebase` (`FIREBASE_SUPERADMIN_EMAIL`, password `FIREBASE_SEED_PASSWORD`),
same as the seeded faculty/admin accounts, with a Firestore `users/{uid}` doc carrying
`role: 'superadmin'`.

The `/superadmin221b` URL itself is still unauthenticated at the route level (App.tsx's
`ROUTE_REQUIRED_ROLE` deliberately does NOT gate `'superadmin'`) — this is intentional, not
an oversight: `SuperAdminPortalPage` self-gates by rendering its own login form when there's
no superadmin session, the same way `/login` itself isn't gated. Adding an App.tsx-level
guard here would break that (it would redirect away before the login form could ever render).
The hidden URL is obscurity on top of real auth, not a substitute for it — don't add a
client-side secret back here if you touch this again.

## Published readings (real OCR content reaching students)

Before this, OCR'd textbook content was a dead end: `TextbookOCRModal.tsx` showed a teacher
the extracted chapters once, then the only "save" action (`StoryGeneratorModal.tsx`) had
Ollama **invent a brand-new fictional story** from a one-line chapter summary — the real OCR
paragraphs and images were discarded, and whatever got saved only ever lived in the browser's
`localStorage` (`offlineStorage.ts`), shown to every student regardless of grade. That's
fixed: a teacher can now publish the actual OCR'd chapter — real paragraphs, real images, real
tables — as something a student in a specific grade actually reads.

**Data model (Firestore, via `server/firebaseAdmin.ts`'s `getFirebaseAdmin()`):**

- `publishedReadings/{id}` — one doc per published chapter: `grade`, `subject`, `language`,
  `bookTitle`, `chapterNumber`/`chapterTitle`, `paragraphs: string[]`, `tables`
  (`DetectedChapterTable[]`, markdown), the per-chapter AI fields already produced by OCR
  analysis (`summary`, `keyVocabulary`, `learningObjectives`, ...), a `comprehensionQuiz`
  generated **from the real paragraphs** (see below), `teacherId`/`teacherName`, `schoolId`,
  `imageCount`, `createdAt`.
- `publishedReadings/{id}/images/{imageId}` — **images live in a subcollection**, one document
  each, not inline on the main doc. A chapter with several compressed JPEGs could otherwise get
  close to Firestore's 1MiB-per-document limit; keeping them separate also means a student's
  list view never has to pull full image payloads for readings they haven't opened yet.

**Routes (`server.ts`, all under `requireFirebaseUser`, publish/delete also under
`requireRole(['faculty','admin','superadmin'])`):**

- `POST /api/readings/publish` — validates `grade` against the five supported grades, calls
  `generateQuizFromRealText()` (Ollama, grounded in the real paragraphs — see below), then
  writes the main doc + image subcollection. An Ollama failure here does **not** block
  publishing (same "don't lose already-extracted content" principle as
  `buildFallbackChapterResult`) — the reading is published without a quiz instead.
- `GET /api/readings?grade=...&subject=...` — lightweight list (`PublishedReadingSummary`, no
  paragraphs/images), scoped to the requesting user's own `schoolId` when known.
- `GET /api/readings/:id` — full reading detail (paragraphs, tables, quiz, vocabulary — still
  no images).
- `GET /api/readings/:id/images` — that reading's images, fetched only when a student actually
  opens it.
- `DELETE /api/readings/:id` — the publishing teacher or a school admin/superadmin only.

**Ollama's role here is deliberately narrow:** `generateQuizFromRealText()` (`server.ts`) asks
for exactly 3 comprehension questions **grounded in the real chapter text**, with the same
closing-remark guardrail used elsewhere — a local model asked for "comprehension questions"
will sometimes produce a meta remark like "shall we read another one?" instead of a real
question; the prompt forbids it and `stripClosingRemarkQuestions()` (`server/textbookOcr.ts`)
filters it out as a safety net. This function **never invents narrative content** — that's the
one remaining thing `/api/stories/generate-from-summary` still does, kept as a secondary,
explicitly-labeled "Or Build an AI Story Instead" option in `TextbookOCRModal.tsx`, not the
primary path anymore.

**Reaching the student:** `src/services/publishedReadingToStory.ts` converts a
`PublishedReading` (+ its images) into the existing `Story` shape, so it reuses
`ReadAlongReader`/`StudentLibraryPage` rather than needing a second reader UI. Paragraphs are
paginated by a per-grade word budget (`paginateParagraphs`/`wordsPerPageForGrade`: 15 words for
Class 1-2, 20 for Class 3, 25 above) so one page fits in a single ~29 s read-aloud attempt; long
paragraphs split at sentence ends (`.!?।॥`) or poem line breaks; images and tables are attached to pages by index, and
any image/table left over once the text pages run out gets **its own page** rather than being
dropped (see the "never dropped" comments in that file — same principle the OCR pipeline
itself follows for a chapter's real content). `StoryPage` gained `imageBase64`/`imageMimeType`/
`imageCaption`/`tableMarkdown`/`tableCaption` for this; `ReadAlongReader.tsx` renders a real
`<img>` in place of the emoji+illustration-prompt banner when `imageBase64` is present, and a
parsed HTML `<table>` (`parseMarkdownTable()`, a small GFM-pipe-table-only parser — that's the
one table shape OCR ever emits) below the text when `tableMarkdown` is present. `Story` gained
`isTextbookReading`/`sourceReadingId` so the reader/library can tell a real reading apart from
an AI-invented one if needed.

`StudentLibraryPage.tsx` fetches `backendApi.readings.list(student.grade)` and shows them in
their own "Published Textbook Readings" section; opening one fetches the full reading + images
and calls the existing `onSelectStory` callback with the converted `Story` — no changes needed
in `App.tsx`'s routing, since it already just holds whatever `Story` object it's given.
**Also fixed in the same pass:** the AI-generated `Story[]` library (`offlineStorage.ts`) was
previously shown to every student regardless of grade; `subjectGroups` in
`StudentLibraryPage.tsx` now filters by `story.gradeLevel === student.grade` first.

**Known remaining gap:** there is still a *third*, separate content system — the static
Firestore `lessons` collection (`server/firebaseRoutes.ts`'s `/api/curriculum`, seeded by
`scripts/seedCurriculum.ts` from `src/data/curriculumData.ts`), shown in its own "Class
Curriculum" section of `StudentLibraryPage.tsx` with a stub, non-interactive lesson experience.
`publishedReadings` does not unify with it — that would be a further, separate piece of work.

## Books, chapters and subjects (AI book structure)

OCR sections are not chapters: a scanned book's raw sections include the cover, contents page,
every sub-heading ("Let us think", "Exercise") and index. `processTextbookJob` therefore runs one
**book-structure pass** (`structureBookWithAi` in `server.ts`) over a compact outline of the raw
sections (`buildBookOutline`), asking for each real chapter's section range, title, number,
`kind` (lesson/story/poem/... or front_matter/contents/index/back_matter) and subject (one of
`BOOK_SUBJECTS` = the six Subject Hub tiles). `applyBookStructure` (`server/textbookOcr.ts`,
unit tested) merges the ranges into chapters (sub-headings kept as paragraphs), drops the
front/back-matter kinds, never loses an unplanned section (appended to the previous chapter),
and falls back to the raw sections if the plan is empty or unusable. Per-chapter analysis then
adds key points, themes, message, difficulty, teaching tips, discussion questions and reading
time on top of summary/vocabulary/objectives.

**Cleanup pass** (`cleanUpBookChapters` in `server.ts`, after the structure pass): OCR reads a
page's decorations as text — a real book published "9 P O E M S", "ENGLISH · LONGING",
"— U N F I N I S H E D —", page numbers and an About page/URL as lines a child had to read.
First rules, no AI (`cleanBookChapters` in `server/textbookOcr.ts`, unit tested on those exact
lines): letter-spaced capitals are collapsed, then counters, dash-wrapped markers, caps
category labels, page numbers, link-only lines and short lines repeated across chapters are
dropped — per paragraph and per line inside a paragraph. Then one AI request per ~40 chapters
(`refineBookWithAi` → `applyChapterRefinements`): section title pages (kind
`section_divider`, also recognised by the structure pass) are dropped and name the **part** of
the chapters after them; front matter found mid-book is treated as a section page; non-body
paragraphs are removed (never all of them) and a title's translation becomes the **subtitle**;
auto-numbered chapters are renumbered. Each chapter's **language comes from its script**
(`scriptLanguage`), also enforced at publish — every chapter of a book uploaded as "English"
used to be listened to in English, even Telugu ones. Latin-script Hindi (Hinglish) stays
English for the microphone, since Hindi STT would answer in Devanagari.
`POST /api/readings/books/:key/clean` ("Clean up book" in My published books) runs the same
pass over an already-published book, keeps chapter ids (student progress survives), deletes the
dropped chapters and fills in deep analysis for chapters published without it. Students see
parts as headings in the book's chapter list and the subtitle under the title in the reader.

Teacher UI (`TextbookOCRModal.tsx`): book header, subject filter chips, chapter list + detail,
per-chapter subject override, and **Publish whole book** (`POST /api/readings/publish-book`: one
`bookId`, `chapterOrder`, `chapterCount` for every chapter; quiz per chapter; 3 at a time).
Single-chapter publish still exists. `DELETE /api/readings/book/:bookId` removes a whole book.
The publish class defaults to the class chosen on the faculty dashboard (`defaultGrade`); the
AI's grade guess is only shown as a hint (it once sent a Class 5 book to Class 3).

**My published books** (`PublishedBooksPanel.tsx` on the faculty dashboard) lets a teacher fix a
publish without re-uploading: `GET /api/readings/books/mine`, `PATCH /api/readings/books/:key`
(`{grade}` — move to another class), `POST /api/readings/books/:key/clean` (see Cleanup pass above),
`POST /api/readings/books/:key/fill-quizzes` (generate the
comprehension questions that failed at publish time, one chapter at a time), `DELETE
/api/readings/books/:key`. `key` is the `bookId`, or `reading:<id>` for older single-chapter
publishes. Faculty manage their own; admins their school's; superadmin all. On the free Gemini
tier a 40-chapter book bursts past flash-lite's 15 requests/minute, so the model chain now waits
out short cooldowns up to 4 times (`MAX_ROUNDS` in `generateWithModelChain`) and whole-book
publishing runs 2 chapters at a time; any chapters still left without a quiz are reported in
the publish result.

Student UI (`SubjectStoriesPage.tsx`): each subject tile shows its books
(`groupReadingsIntoBooks`: by `bookId`, older publishes by title; chapters ordered by
`chapterOrder`, then chapter number) with progress, Start/Continue (first unread chapter) and
the chapter list. Opening a chapter passes the book's chapter list (`bookContextFor`) into the
`Story`, so after the quiz `RewardChestModal` offers **Next Chapter** (`nextChapterOf` →
`App.tsx`'s `handleNextChapter`). The reader is keyed by story id so the next chapter starts at
page 1. In the reader, Next unlocks at 70%+ **or** after one scored attempt / two unscored ones
(mic errors), so a hard page never traps a child; stars are still only for 70%+ pages. Closing
the quiz, certificate or rewards never leaves the child on a finished reader.

TTS language comes from the text's script (`server/speechLanguage.ts`): Sarvam rejects text
with no characters of the requested language, e.g. an English word inside a Telugu story.

## Pages, paragraphs and pictures

- **Page breaks and long chapters** (`server/textbookOcr.ts`, unit tested): at publish,
  `joinPageBreakParagraphs` rejoins a sentence the OCR split at a page break (no sentence end +
  lowercase start on the next page), and `publish-book` runs `splitLongChapter` with
  `maxChapterWordsForGrade` (Class 1: 150 words … Class 5: 550) so a long story becomes
  "Title (Part k of n)" chapters cut at printed-page boundaries, pictures/tables going with their
  page. An 11-page, 2,500-word story had become one 156-step reading.

- **One reader page per paragraph/stanza** (`paragraphPieces` in `publishedReadingToStory.ts`):
  paragraphs are never merged; a blank line inside an OCR block also starts a new page; a
  paragraph longer than one read-aloud attempt (`wordsPerPageForGrade`) continues on the next
  page.
- **Printed page numbers per paragraph** (`paragraphPages`, parallel to `paragraphs`) flow from
  Gemini OCR (`doclingChaptersFromOcrPages`) through structure/cleanup (`pagesOf`) to Firestore;
  the reader's counter shows "📖 Book p. N · step x/y" (`bookProgress`), never "Page 37 / 156". Pictures and tables go on the reader page whose text came
  from their printed page (`targetPageIndex`); a second picture from the same page gets its own
  page right after, never at the end.
- **Pictures in scanned books** (`server/pdfFigures.ts`): Gemini OCR also returns `figure`
  blocks with a 0-1000 box; for pages with no embedded JPEG, the page is rendered with
  `pdfjs-dist` (its bundled `@napi-rs/canvas`, prebuilt, no system libs — always draw with
  `doc.canvasFactory`, a separately installed canvas package fails with "Value is none of these
  types") and each box is cropped to JPEG (`figureCropRect`: padded, skips tiny and whole-page
  boxes, ≤700 KB). `getDocument` gets `wasmUrl`/`iccUrl` (pdfjs-dist's `wasm/`, `iccs/`):
  scanned school books often store pages as JBig2 images, and without the decoder pdf.js
  skipped them ("JBig2 failed to initialize") and crops came out blank; a crop that is still
  blank (`isBlank`) is dropped rather than published. pdf.js is loaded with a `new Function` import because the esbuild CJS bundle
  would otherwise turn `import()` into `require()`.

## Quizzes, scripts and fonts

- `generateQuizFromRealText` writes 5 candidates in the chapter's own language **and script**
  (Telugu script / Devanagari, English translation in `questionEnglish`) under strict rules
  (one defensible answer, options of one kind, unambiguous wording), then a second AI pass
  checks each against the passage (keep/fix/drop). Quizzes carry `quizVersion` (2);
  `quizIsStale` flags missing, pre-v2 or wrong-script quizzes, and "Fix questions" in My
  published books remakes them (`fill-quizzes`, mode `stale`). This came from a real quiz that
  asked "Whose role in Missamma…" with the actress and her characters mixed as options.
- **Never a chapter without questions:** when the AI can't write them (on 4 Oct the free Gemini
  quota ran out mid-publish and 31 of 35 chapters got none), `buildFallbackQuiz`
  (`server/textbookOcr.ts`, unit tested) makes up to 3 "fill in the missing word" questions
  from the chapter's own sentences, in its own script, with wrong options taken from other words
  of the chapter (`quizSource: "text"`, AI ones `"ai"`). Publish and "Fix questions" both use it.
- **Romanized Hindi/Telugu** (e.g. "Woh ladki ek khwab thi") is flagged by the refinement pass
  (`script: romanized_hindi`) and transliterated — never translated — into Devanagari/Telugu
  script (`transliterateChapters`), titles too; the chapter's language/subject become Hindi.
  Hindi STT answers in Devanagari, so Latin text could never be matched word for word.
- Fonts: `index.html` loads Noto Sans Devanagari + Telugu, and both are in the body stack and in
  Tailwind's `--font-sans` (`src/index.css` `@theme`) — `font-sans` is on most pages and used to
  drop to the system font, which breaks conjuncts/matras on many phones.

## My English Book · Class 1 (`src/data/class1English.ts`)

A full Class 1 English course, shown to Class 1 children as a banner at the top of their English
subject page (`EnglishCourseBanner`) and to teachers in **Teaching materials** when Class 1 is
selected (`EnglishCourseTeacherPanel`). 8 units on the themes reported for the SCERT Class 1 book
(family, school, friendship, good habits, health, environment, travel, festivals); all 26 letter
sounds (x by its ending sound), 24 sight words. Stories, rhymes and pictures are our own: the SCERT
book could not be opened when this was written (see `curriculum-research/`), so swap in the
book's real content when it can be read. Unit tested (`class1English.test.ts`).
- **Student** (`src/components/class1english/`, route `english_course`, URL `/english1[/<unitId>]`):
  each unit is the steps of a Tholimettu English period — 🖼️ Picture talk (tap to hear names,
  spoken prompts) → 👂 Listen (story read line by line, then tap-the-picture questions) → 🎵 Rhyme
  (sing along, say a line with the mic) → 🔤 Sounds (letter cards, then "which picture starts with…")
  → ✍️ Write (trace each capital and small letter on a canvas; passes at 60% of the letter covered
  with most strokes on it, so scribbling over the box doesn't count) → 🧩 Words (hear-and-tap sight
  words, fill the missing letter) → 🎤 Read (the reading lines + quiz through the normal reader,
  story id `eng1_<unitId>`; after it the reader returns to the unit). A unit opens once the one before
  has 4 of 7 steps done. Progress per child on the device (`ps_eng1_<student>`); games go through
  `recordGame` (stars for improvements only) and `progressSync` as `game` activity
  `eng1-<unitId>-<step>`.
- **Teacher**: outcomes ("the learner…"), content, a 40-minute period plan per unit
  (`periodPlanFor`: picture talk, listening, rhyme, one period per letter, sight words, reading,
  review), and printables (`src/services/class1EnglishPrint.ts`): unit plan, worksheet (trace, circle
  the beginning sound, missing letter, match, colour the sight words, draw and write) and flashcards.

- **Teacher progress** (`EnglishClassProgressPanel`, Learn & Play progress tab when Class 1 is
  selected): every step reaches the server as a `game` (`englishStepGameId` = `eng1-<unit>-<step>`;
  steps without a score are sent as 1 of 1 with no stars, the Read step is scored by reading
  accuracy out of 10 from `handleStoryComplete`), and `englishClassProgress` (unit tested) turns the
  class's `labProgress` into per-unit finished/started counts, average score per step, a child x
  unit grid (tap for that child's steps and scores), each child's next unit and games under 50%.
  "Give to n not finished" sends the unit as work (kind `english1`, opened through
  `OPEN_ENGLISH_COURSE_EVENT`).

## Book activities: the textbook's own exercises as games (`src/data/bookActivities.ts`)

A published chapter's printed exercises (Match the following, Fill in the blanks, Tick the right
answer, True or false, Put in order, Look at the picture and talk, Read aloud, Write...) are games
with the book's own instruction wording and pictures. Same pattern as the workbook:
`GET /api/readings/:id/activities` answers at once with a text-only version
(`buildTextActivities`: exercise blocks found by their heading, English/Telugu/Hindi; "word - word"
lines under a Match heading become a matching game) and starts one AI request (`makeAiActivities`,
`[ACTIVITIES]` log line, at most every 6 h per chapter) that sees the numbered paragraphs and the
chapter's picture captions (tags P1..., mapped back to image ids). `normalizeAiActivities` (unit
tested) keeps only what the book has: the instruction must be mostly words of the chapter, match
pairs need a side printed in the chapter or a picture, fill answers must be in the text (other
blanks' answers become the wrong options), choose answers must be an option, order steps must be
in the text; nothing usable keeps the text version. Stored as `bookActivities`
(`BOOK_ACTIVITIES_VERSION`).
- **Student** (`BookActivitiesPanel.tsx`, `openBookActivities()` -> `BookActivitiesHost` in
  `App.tsx`; a puzzle-piece button next to every chapter on the subject page): the instruction is
  read aloud, then one animated game per kind (tap-to-match with the book's crops, a blank that
  fills in, true/false, tap in order, picture talk with "Check the answer", SayIt lines, "I wrote it
  in my notebook"). Scores per activity on the device (`ps_bookact_<student>_<reading>`); the
  chapter's total is a `game` `book-<readingid>` (`bookActivitiesGameId`). Saved offline with the book.
- **Teacher**: TLM -> "Book activities (projector)", "Book activities sheet" with/without answers
  (`bookActivitiesHtml`, with the book's pictures); work kind `activities`.
- **Keeping the exercises:** the cleanup pass used to drop short lines repeated in 3+ chapters,
  which removed "Match the following." from every chapter; exercise headings
  (`isExerciseHeading`) are now exempt, and the AI refinement prompt is told to keep exercises.

**Mitra agent:** `english1_progress` (read), `give_work` kinds `activities` and `english1` (unit id,
number or title), `print_material` kinds `book_activities(_answers)`, `english1_plan`,
`english1_worksheet`, `english1_flashcards`, and `play_book_activities` (a projector button).

## Learn & Play (built-in chapters)

`src/data/learnPlay.ts` defines 23 chapters across all six Subject Hub tiles, each tagged with the
classes it is written for (`grades: [from, to]`; `labChaptersFor(subject, grade)` filters), e.g.
Maths: counting (1-2), clock (2-4), multiplication and fractions (3-5); Science: senses (1-2),
food groups (3-5); Social: festivals (1-3), states of India (4-5); English: opposites, nouns and
verbs. `subjectsForGrade` gives Class 1-2 English/Maths/Science/Telugu and Class 3-5 all six;
a tile also appears when a book is published for it. Each is
Learn (animated cards, `LearnScene.tsx`) → Play (a game in `src/components/learnplay/games/`) →
Read (the chapter's lines as a `Story` through the normal mic reader + quiz, id `lab_<id>`).
Maths numbers scale by class (`mathsLimitForGrade`; Class 3+ addition uses tens rods/ones cubes
with visible regrouping). The shapes game is a real three.js scene (drag to spin, emoji
fallback without WebGL). Progress/stars per student in localStorage (`learnPlayProgress.ts`,
only improvements add stars) and on the server (`progressSync`, see Students below). Each
flashcard reads itself aloud; its words are tappable (`SayIt`, slow pace). Saying the card is
encouraged, never required — Next is always open (a teacher asked for this). Route `learn_play`, URL `/learn/<id>`. Shakthi Mitra
(`/shakthi-face-256.png`, `MitraGuide`) guides Learn & Play, the quiz and rewards;
`MascotBuddy` in the reader is the tiger too. 3D look: `.btn-3d`, `.card-3d` in `index.css`.

## Field feedback round 2 (8 Oct)

- **Counting animations** (`src/components/learnplay/CountingScene.tsx`, `LabCard.count`): maths
  cards show their example being counted — things appear one at a time while a big number
  flashes the count, two baskets join and are recounted ("3 + 2 = 5"), balloons fly away one by
  one and what is left is counted, plates are filled then skip-counted (2, 4, 6), frog hops on
  the number line are numbered. `stage` picks which part of the chapter's example a card shows.
- **Picture text is not lesson text:** speech/thought bubbles (even a whole conversation), labels
  drawn on illustrations, signboards and words on objects are their own OCR block kind,
  `picture_text` (in `OCR_RESPONSE_SCHEMA`, with a box). Only telling the model "don't put it in
  paragraphs" was not enough — with nowhere else to put it, bubble dialogue still came back as
  lesson text, captions, or a bubble cropped as a picture (19 Oct). `isLessonText`
  (`server/textbookOcr.ts`) leaves `picture_text` and `figure` out of paragraphs, captions and the
  text counts; a "figure" is only a real drawing/photo/diagram (never a bubble, text box, label,
  banner or icon), and a figure whose box is ≥60% covered by `picture_text` boxes is not cropped
  (`isPictureTextOnly`, `server/pdfFigures.ts`), while a drawing that contains a bubble is kept.
  Books published before this keep what they have; re-upload them to get clean text.
- **Resume everywhere** (`src/services/resumePoints.ts`): every story/textbook chapter remembers
  the reader page plus the scores of pages already read (`story_<storyId>`), and every Learn &
  Play chapter its step and card (`lab_<chapterId>`). Saved per child on the device and synced as
  activity `position` (only the latest place per key stays queued) to `students/{id}.positions`;
  `/student/me` returns them and `applyServerStudent` merges newer ones, so a place follows the
  child to another device. The reader shows "Welcome back" + "Start from the beginning"; a
  finished story clears its place (`done`). The book's chapter list shows "Continue · n% done".

## Chapter workbook (unit structure)

Every published chapter has a workbook in the order teachers asked for: 📖 Lesson → ✏️ Fill in
the blanks → ❓ Questions & answers (→ SCERT exercises, below) → 🎯 I can… (learning outcomes) → 💭 What I learned
(reflection + "I need help from my teacher") → 🎨 Activity.
- **Server** (`server/unitWorkbook.ts`, unit tested; `GET /api/readings/:id/workbook`): a
  text-only workbook is always built from what publishing stored (key points, vocabulary, the
  chapter's own sentences as blanks via `buildFallbackQuiz`, quiz + discussion questions,
  objectives as "I can…", reflection/activity templates in English/Telugu/Hindi). The first
  request also starts one AI request (`makeAiWorkbook`, `[WORKBOOK]` log line, at most every 6 h
  per chapter) whose result is checked by `normalizeAiWorkbook` (a blank's answer must be in the
  chapter text, one blank, 3 wrong options; a section with fewer than 2 good items keeps the
  text version) and stored on the reading as `workbook` (`WORKBOOK_VERSION`).
- **Student** (`UnitWorkbookPanel.tsx`, opened with `openWorkbook()` → `UnitWorkbookHost` in
  `App.tsx`): from 📝 next to each chapter in the book's chapter list and from the rewards after
  reading a textbook chapter. Every line has 🔊, Next is always open, blanks score the first
  try, answers are "Check the answer" then "I knew it / Still learning". Answers are kept per
  child on the device (`ps_workbook_<student>_<reading>`, including the workbook itself, so a
  later AI version never mixes with answers given to the old one) and sent as activity `unit`
  → `unitResponses/{studentId}_{readingId}` (scores, self-rating 0-2 per outcome, feeling,
  note, `needHelp` + `helpQuestion`, activity done); finishing gives 10 stars once a day.
- **SCERT textbook exercises** (`src/data/workbookExercises.ts`, unit tested; `WorkbookExercises.tsx`):
  the end-of-lesson exercise pattern of the SCERT books, as extra workbook steps shown only when a
  chapter has them — ❓ Comprehension (A. answer the questions, B. **match the following**),
  📚 Vocabulary (rhyming words — English, a **mind map** with two blank bubbles for the notebook,
  words under heads), ✍️ Grammar & writing (grammar e.g. naming words, **conventions of writing** —
  which sentence has its capital letter / full stop, writing tasks incl. "describe the picture in
  4-5 sentences" when the chapter has pictures, oral skills), 🧩 Fun with words (jumbled words;
  Telugu/Hindi by aksharas) or 🔢 Try these (maths: new sums of the same size as the chapter's).
  `buildTextExercises` makes them from the chapter alone (vocabulary, sentences, the built-in
  dictionary's categories, `mathsScenesFromText`; seeded, so the printed sheet matches the screen);
  text-made naming words are `lenient` (only the listed words are asked, other taps are not wrong —
  the dictionary is small). The AI workbook asks for them too (`EXERCISES_SCHEMA`) and
  `normalizeAiExercises` checks each section (a grammar answer must be in its sentence, classify
  heads must be used, a rhyme must rhyme, maths answers are numbers). `WORKBOOK_VERSION` stays 1:
  older stored workbooks get the text exercises added when served (`withExercises`), and a child's
  saved workbook picks up just the exercises. Answers are kept per child under `ex`
  (`${section}:${index}`) and sent as `exercisesRight/Total`, `exerciseSections`, `writingDone`,
  `oralDone` on the `unit` activity (`unitResponses`), shown in the Support board's workbook card.
  Real SCERT workbook PDFs were not available; when they are, compare section names/order here.
- **Print** (`src/services/printWorkbook.ts`): 🖨️ prints the workbook as a worksheet (name/roll
  line, blanks with word options, writing lines, I-can faces) through a hidden frame.

## FLN practice per chapter (19 Oct)

The short exercises SCERT/NIPUN Bharat foundational workbooks use, made from each published
chapter's own words with no AI (instant, offline, and the same set every time, so the printed
sheet matches what the child played).
- **Builder** (`src/data/practice.ts`, shared, unit tested): `buildPractice(reading, DICTIONARY_WORDS)`
  makes 🖼️ picture and word (chapter words the dictionary has a picture for), 👂 listen and choose,
  🔤 first sound (heard, never shown — the written word gives it away; Telugu/Hindi: the base
  letter), 🧩 missing letter (English wrong options are the other vowel/consonant class and
  Telugu/Hindi ones another base letter, so a wrong choice never makes another real word),
  🔀 words in order (short sentences whose words are all different) and 📖 word and meaning
  (key vocabulary). `aksharas()` splits Telugu/Hindi words into aksharas (conjuncts kept
  together); `practicePlan(grade)` gives Class 1-2 pictures and sounds, Class 3-5 a mix,
  Class 6+ meanings and sentences; items alternate kinds; seeded by the reading id.
- **Child** (`PracticePanel.tsx`, `openPractice()` → `PracticeHost` in `App.tsx`): 🎯 next to every
  chapter (🏅 once done on this device, `ps_practice_<student>_<reading>`); one item at a time,
  big buttons, the instruction said aloud in the child's screen language (`practice_*` keys in
  `uiStrings.ts`), listening items then say the word; two misses show the answer; first tries
  are sent as activity `practice` (`practiceResults`).
- **Server** (`server/studentRoutes.ts`): `practiceResponses/{student}_{reading}` keeps the latest try
  per chapter; the first try of a chapter each day adds `students.practice.<kind>.right/total` and a
  star per right answer (≤12). `studentView.practice` reaches every competency check
  (`competencies.ts`): first sound + missing letter → phonics (now shown for Class 1-3 without
  labs), picture-word + meaning → vocabulary, words in order → comprehension, listen and choose →
  decoding (at most "developing" without reading aloud).
- **Teacher:** TLM → 🎯 FLN practice sheet ± answers (`printPractice.ts`; read-aloud items are
  numbered and listed for the teacher), the child drawer's "FLN practice" panel (per skill + latest
  chapters), work kind `practice` in the Support board, messages and the agent's `give_work`, and
  `print_material` kinds `practice_sheet`/`practice_answers`.
- Tested on 19 Oct in Chromium (phone size) on a test page with the real panel and a stand-in API:
  11 items for a Class 1 chapter, a deliberate miss counted as not first try, the queued activity
  exactly as the server expects.

## FLN check per chapter (1 Nov)

From the teacher's "Teacher Dashboard and few other changes" document: every published chapter has
a four-part FLN check, evaluated from what the child does and shown to the teacher.
- **Shared logic** (`src/data/flnCheck.ts`, unit tested): 📖 *reading sentences* —
  `pickSentences` takes 3 sentences from the chapter (length by class, spread through it);
  ⏱️ *oral reading fluency* — `pickPassage` (≈30 words Class 1 … 160 Class 9-10), words correct per
  minute (`wordsCorrectPerMinute`) against `orfNorm(grade, language)`: NIPUN Bharat Class 2 45-60,
  Class 3 60; Tholimettu Telugu Class 1 20, Class 2 25; other classes use the app goal and say so
  (`govt: false`); bands meets / approaching (≥ half) / below; ❓ *reading comprehension* on that
  passage — direct (answer in the passage), indirect (think) and open (own answer) questions;
  ✍️ *writing* — the chapter's first picture and SCERT-style prompts ("Describe the picture in 4-5
  sentences"), written on paper, marked by the teacher with a 10-mark rubric (`WRITING_RUBRIC`:
  ideas 4, sentences 3, spelling/capitals/full stops 3). `buildTextFlnCheck` (no AI: cloze direct
  questions from the passage + a discussion/template open question) answers at once; the AI
  version (`FLN_CHECK_SCHEMA`, `normalizeAiFlnCheck`: a direct answer must be in the passage) is
  made in the background like the workbook and stored on the reading as `flnCheck`.
- **Routes** (`server/flnRoutes.ts`, `createFlnRouter(generate)`): `GET /api/readings/:id/fln-check`
  (`pending` while AI questions are made, `[FLN]` log line); `POST /api/student/fln/:readingId`
  `{part: sentences|orf|comprehension|writing}` → `flnChecks/{student}_{reading}` (tries counted by
  the server; open answers marked 0-2 by AI with a reason, `OPEN_EVAL_SCHEMA`, interactive — the
  browser's own score and "expected" points are ignored; no AI = "your teacher will mark it");
  `GET /api/student/fln` (own results); `GET /api/class/:grade/fln[?readingId=]` (staff: chapter
  summaries via `classChapterFln`, or each child with results); `PATCH
  /api/class/:grade/fln/:studentId/:readingId` `{answers: {index: mark|null}, writing: {rubric, note}}`
  (the teacher's mark always wins, `answerScore`).
- **Child** (`FlnCheckPanel.tsx`, `openFlnCheck()` → `FlnCheckHost` in `App.tsx`): 🧪 next to every
  chapter; parts menu, each part saved when finished; reading uses `speechRecognition` word by
  word (missed words in red, tries). Sarvam transcribes ≤ ~29 s, so ORF is a timed read of up to
  29 s scaled to a minute (time = the longer of wall clock and heard speech). Results show beside
  every chapter title (`FlnChips`) and on My progress ("My reading checks").
- **Teacher**: class dashboard → 🧪 FLN checks (`FlnPanel.tsx`): per chapter checked / median ORF /
  % meeting the norm / comprehension / writing marked; per child sentences with missed words and
  tries, ORF with missed words, every answer with the AI mark and reason and a mark to change,
  writing rubric + note, Excel, "Writing sheet" print. The curriculum map shows the class's FLN
  results under each lesson; the FLN assessment round's suggestion (`suggestEntry`) uses each
  child's latest measured ORF and comprehension first; work kind `fln` (Support board, messages,
  agent `give_work`); agent read tool `fln_results`; `open_screen class_fln`.

## Maths chapters: a test, not read-aloud (7 Nov)

The owner asked for no read-along in maths and direct tests with questions & answers instead.
- **Per-subject chapter plan** (`src/data/chapterActions.ts`, unit tested): `chapterPlan(chapter)` →
  maths (`isMathsReading`) = primary `test`, buttons Watch · Q&A · Workbook; every other subject =
  primary `read`, buttons Watch · Practice · Reading check · Workbook. `ChapterActionButtons.tsx`
  renders the buttons (moved out of `SubjectStoriesPage.tsx`); the page's `openChapter` sends a
  maths chapter (row tap, book Start/Continue) to the test, and `TeacherMessagesCard` does the same
  for maths work a teacher gives.
- **Test builder** (`src/data/mathsTest.ts`, unit tested, no AI, seeded by reading id):
  `buildMathsTest(reading)` takes the sums, products, shares, fractions, money, times, lengths,
  patterns, place values, graphs and shapes the chapter writes out (`mathsScenesFromText`) — the
  chapter's own example first ("From your chapter"), then new ones of the same kind and number size,
  then the chapter's own quiz questions, filled to 6 with class-level sums (`mathsLimitForGrade`).
  Each question has 4 options and a worked answer (column steps with carries/borrows, place names in
  English/Telugu/Hindi); word problems follow the chapter's script.
- **Child** (`MathsTestPanel.tsx`, `openMathsTest()` → `MathsTestHost` in `App.tsx`): tabs Test / Q&A;
  one question at a time, two misses show the answer, the worked answer after every question; Q&A
  lists all questions with "Show the answer"; 🖨️ prints the test (Test tab) or the answer key (Q&A tab,
  `printMathsTest.ts`). Finishing records `quiz` with `maths: {kind: {right, total}}`; the server keeps
  `students.mathsTests.<kind>` (first try of the day) instead of the reading-comprehension counters, and
  a local `ps_mathstest_<student>_<reading>` marks the chapter done in the book list.
- **Teacher:** numeracy competencies (`competencies.ts`) take the better of Learn & Play stars and
  maths test first tries (`MATHS_TEST_COMPETENCY_KINDS`: operations = sums/differences/products/shares,
  number sense = patterns/place value/graphs, shapes, measurement = time/length/money, fractions).

## Teacher Handbook and TLM library (1 Nov)

- **TLM library** (teacher tab "TLM & materials" opens on 📚 TLM library; printables are the second
  view; `src/data/tlmLibrary.ts`, `TlmLibrary.tsx`, unit tested): 20 low-cost materials (picture-word
  cards, letter–sound wheel, word wall, sentence strips, picture chart, story sequence cards,
  puppets, vowel-sign chart, question dice, bundles and sticks, number line, ten frame, abacus,
  place-value pocket chart, clock, play money, fraction kit, shapes/tangram, hanger balance,
  pictograph, germination jar, weather calendar). Each has a drawing (`TlmPicture.tsx`, plain SVG,
  offline), what children learn, competencies (`competencies.ts` ids), materials, how to make,
  how to use, a version per reading level, what to look for, and the app printable that goes with
  it. `tlmsFor({grade, subject, competency, query})` filters; "Print this card" (`tlmCardHtml`) and
  "Ask Mitra how to use it". These are common FLN classroom practices, not SCERT handbook text.
- **Teacher Handbook** (teacher tab "Teacher Handbook", `src/data/teacherHandbook.ts`,
  `HandbookPanel.tsx`): FLN goals and norms (the ORF table is generated from `orfNorm`), SCERT
  period steps, the chapter FLN check and its rubric, multi-level teaching, the assessment year
  (baseline/midline/endline dates, FA tools), Need Help / Go Ahead / Very Good, using TLM, remedial
  ideas per competency (`CLASSROOM_IDEAS`), the daily routine, the curriculum's aims (SCF 2011,
  NCF-FS). Every section names its source (summaries in `curriculum-research/`), has buttons that
  open the matching screen (`TEACHER_OPEN_EVENT`) and questions for Mitra; "Print handbook".
- **Agent**: read tools `handbook {topic?}` and `tlm_library {grade, subject?, competency?, query?}`,
  `print_material` kind `tlm_card` (`id`), `open_screen handbook`.

## Reading levels (multi-level teaching)

`src/data/readingLevels.ts` (shared by browser and server, unit tested): every child is 🌱
Beginner, 🌿 Developing or 🌳 Proficient. After two readings the level is automatic
(`autoReadingLevel`: accuracy < 50% or speed < 40% of the class ORF goal → beginner; ≥ 85% and
≥ 80% of the goal → proficient; `orfTargetWpm` follows NIPUN Bharat for Class 2-3: 45/60 wcpm);
a teacher can override it (`students/{id}.readingLevel`, `PATCH /api/school/students/:id`
`{readingLevel: level | "auto"}`). `studentView` returns `readingLevel` (effective) and
`readingLevelSet` (the teacher's choice), so it reaches the child at sign-in and the class
dashboard. The class dashboard shows **Reading-level groups** (tap a child → drawer → change
level), a Level column and level counts in the AI week plan prompt. The reader adapts
(`readerSettingsFor`): beginners get pages ×0.6 long (min 6 words) and **Listen first** — each page
is read to them with the words lighting up, then "Now you read"; hearing it once opens Next.
Proficient readers get pages ×1.4 (max 40 words, one ~29 s attempt; `scaledWordsPerPage`).

## Teacher support loop (Need Help / Go Ahead / Very Good)

The Teacher Handbook flow: Progress → 🙋 Need Help → child → their question in an overlay → the
teacher's answer. `supportFor` (`server/classSupport.ts`, unit tested) puts each child in one
group with plain reasons: **Need Help** = an open "I need help" from a workbook, ≥2 readings
under 50% correct, mostly "not yet" on the last workbook's "I can…", or "hard" with < half the
blanks; **Very Good** = proficient (or ≥85% over ≥2 readings) and the last workbook's outcomes
average ≥1.5; otherwise **Go Ahead**. `server/supportRoutes.ts`:
`GET /api/class/:grade/support` (staff, own school), `POST /api/class/:grade/support/:id/reply`
`{text, readingId?, assign?}` (marks that workbook request `resolved` + `teacherReply`),
`POST /api/class/:grade/assign` `{studentIds, text, assign}` (work for a group); work is
`{kind: reading|workbook|lab|dictionary, id, title}`. Messages live in `teacherMessages`
(`seenAt`, `doneAt`); `GET /api/student/messages` + `POST /api/student/messages/:id {seen|done}`
are the child's own only. UI: `SupportBoard.tsx` at the top of the class dashboard (three big
buttons, child cards with their question, the overlay with workbook answers, hard words, quick
replies and `WorkPicker`, "📌 Give work to this group"; reading-level groups also have
"📌 Give work"). The child sees `TeacherMessagesCard` on their home: 🔊 reads the message aloud,
one big button opens the work (reader at their level, workbook, Learn & Play, dictionary).

## Teacher's operating tool (Today, competencies, reports, TLM, Mitra, unlocking)

- **Competencies** (`src/data/competencies.ts`, shared, unit tested): FLN literacy (decoding,
  ORF, vocabulary, comprehension, reflection, phonics 1-3), numeracy (number sense, operations,
  shapes, measurement, fractions; Class 1-5), EVS (1-5) and SCERT subject outcomes (Maths /
  Science / Social, 6-10), each with its framework and how it is measured. `competencyStatus`
  gives not started / beginning / developing / achieved from accuracy, words-correct-per-minute
  vs `orfTargetWpm`, quiz scores (`students.quizCorrect/quizTotal`, first try of each quiz a
  day), workbook blanks/answers/finished, word practice and Learn & Play stars of the labs the
  class has (`competencyLabs`; every lab at 2+ stars = achieved). `practiceFor` suggests the
  weakest lab or word practice; `CLASSROOM_IDEAS` holds a remediation idea per competency.
  `GET /api/class/:grade/competencies` → `CompetencyPanel.tsx` (class bars, child × competency
  grid, details, "Give practice to the n not achieved yet", print).
- **Today** (`TodayPanel.tsx`, first teacher tab; `GET /api/teacher/today?grades=&day=` with the
  teacher's local day; `buildDayPlan` in `server/dayPlan.ts`, unit tested): one card per picked
  class (multi-grade: pick several), today's goals for every child (read / workbook / words /
  game, from `dailyActivity` markers and workbook days) with a per-child checklist, questions
  waiting, work not done, children away 3+ days, the next chapter of each book (first one fewer
  than half the class has read), what to teach each reading-level group with "📌 Give", and
  the two focus competencies. "Print day plan".
- **Report** (class dashboard → 📋 Report; `GET /api/class/:grade/report?period=day|week|month`;
  `buildClassReport` in `server/classReport.ts`, unit tested): readings, minutes, accuracy vs
  the period before, children practised per day, workbooks and help answered, work given/done
  and **follow-up** (each child's reading accuracy before vs after the first work given),
  who needs attention, priorities next; printable with signature lines.
- **TLM** (teacher tab "Teaching materials", `TlmPanel.tsx`, `src/services/tlm.ts`, unit
  tested): from a chapter — big-print chapter, word cards, reading cards per level, question
  cards, worksheet with/without answers; FLN kit — number cards, 1-100 chart, + − × fact cards
  sized by `mathsLimitForGrade`, clock face, English / Telugu / Hindi alphabet charts.
- **Shakthi Mitra for teachers is an agent** — see the next section (it replaced the one-shot
  `/api/class/:grade/ask`).
- **Module unlocking** (class dashboard → Levels & competencies → "Unlock chapters in order";
  `classSettings/{schoolId}_{grade}.unlockInOrder`, `GET/PATCH /api/class/:grade/settings`,
  `GET /api/student/class-settings`): when on, chapters after the first unread one in each book
  show 🔒 "Finish … first" on the subject page (work the teacher gives still opens).
- The class dashboard is split into views: 🙋 Support today, 🧭 Levels & competencies,
  📋 Report, 📈 Progress & students.
- **Registers** (teacher tab "Registers", `RegistersPanel.tsx`; pure logic in
  `src/data/registers.ts`, unit tested; routes in `server/registerRoutes.ts`, staff, own school):
  - *Attendance*: everyone starts present, the teacher taps who is away; 📱 marks children who
    used the app that day (`suggestPresent`, from `dailyActivity` — a hint, never the record).
    `GET/PUT /api/class/:grade/attendance` (`{day, present}`, only children of that class, no
    future days) → `attendance/{school}_{grade}_{day}`; `GET .../attendance/month?month=` feeds
    the monthly register (`monthRegister`: P/A per day, % per child, print + Excel) and the
    "away the last 3 days" follow-up list (`absentStreak`).
  - *FLN assessment rounds* (baseline / midline / endline per academic year, June-May,
    `academicYear`): reading level (beginner / letters / words / paragraph / story), words correct
    per minute, comprehension of 3, maths level (beginner / 1-9 / 10-99 / + − / × ÷), absent,
    note. A round not saved yet is pre-filled ✨ by `suggestEntry` from the app (reading aloud
    accuracy × speed vs `orfTargetWpm`; practice first-sound/missing-letter/listen when a child
    has not read aloud; quiz share; numeracy competency statuses); the teacher listens to each
    child and changes anything. `GET /api/class/:grade/assessments?year=`,
    `PUT .../assessments/:round` (`cleanEntry` clamps) → `assessmentRounds/{school}_{grade}_{year}_{round}`.
    Shows level bars and ▲/▼ change since the earlier round; print + Excel. The official
    Telangana sheet could not be read (see `curriculum-research/`), so these are the common level
    ladders and the page says the official sheet may ask for more.
  - *Period plan*: any published chapter → `periodPlan` fills the SCERT period steps (English:
    face sheet → listening → reading → post-reading → editing; Telugu/Hindi: oral language →
    … → story time) with the chapter's words, sentences and questions; other subjects get a
    sequence marked "suggested". Printable. The agent can open the tab (`open_screen registers`).
- **Curriculum map** (teacher tab "Curriculum", `CurriculumPanel.tsx`; pure logic in
  `src/data/curriculumMap.ts`, unit tested; `server/curriculumRoutes.ts`, staff, own school):
  every chapter of the class's year per Subject Hub tile — the SCERT textbook chapters for
  Classes 6-10 (`telanganaSyllabus.ts`, a published chapter linked by `matchByTitle`, also used by
  `SyllabusPanel`), then published chapters not in the syllabus, then Learn & Play labs not
  already on a syllabus chapter (`buildCurriculumMap`). Each row has the teacher's plan (month of
  the June-April year, `academicMonths`; "Taught" date) and its pace (taught / this month /
  behind plan / later / no month), plus what the class did: read by n of the class
  (`completedStoryIds`), accuracy, workbooks done, practice share, lab played / 2+ stars
  (`chapterStats`, `labStats`). "Spread the unplanned chapters" fills the months left
  (`spreadOverYear`); "Print year plan" prints month by month (`planByMonth`).
  `GET /api/class/:grade/curriculum?year=` (chapters with their workbook "I can…" statements,
  `workbookOutcomes` in `server/unitWorkbook.ts`, stats, plan) and
  `PUT /api/class/:grade/curriculum/plan` `{year, entries: {key: {month?, taughtOn?}}}` (null
  clears; `cleanPlanUpdate`) → `curriculumPlans/{school}_{grade}_{year}.entries`. Row keys are
  `syl:<book>:<unit>:<no>`, `reading:<id>`, `lab:<id>`.
  - *Learning outcomes* view (`outcomeRows`): for each chapter, every "I can…" statement with how
    many children rated it 🟢 I can / 🟡 a little / 🔴 not yet in the workbook (`unitResponses.outcomes`),
    weakest first; under half "I can" (2+ ratings) is marked ⚠️, and "📌 Give the workbook again"
    sends it to the children whose ratings average under "a little" (`needHelp`). A workbook
    whose AI version arrived after a child answered the text version may have different
    statements; ratings are matched by position.
  - Official coded SCERT learning outcomes per class could not be read (`curriculum-research/`),
    so outcomes come from each chapter's own objectives / workbook.
- **Headmaster roll-up** (headmaster tab "Registers & FLN", `SchoolRegistersPanel.tsx`;
  `buildSchoolRegisters` in `server/schoolRegisters.ts`, unit tested; `GET /api/school/registers?month=`,
  admins only, own school or superadmin's `?schoolId=`): for every class with children, the
  month's attendance (% of child-days present, days marked, children under 75%, away the last 3
  days), the latest FLN round saved this academic year (share reading words+ / a paragraph+ /
  story, maths + − or more, children who moved up/down a reading level since the round before)
  and the curriculum pace (taught / total, behind plan, this month — the same
  `buildCurriculumMap` as the teacher's tab, from `curriculumPlans`). School totals, Mitra's notes
  (no attendance marked, under 75%, children away 3 days, no FLN round, behind plan, no year plan,
  more children moving down than up), "Open class" → that class's dashboard, print (signature
  line) and Excel. The agent's `open_screen registers`/`curriculum` opens this tab for a headmaster.

## Shakthi Mitra, the teacher's agent

A floating 🐯 **Shakthi Mitra · AI agent** button on the teacher and headmaster dashboards
(`MitraAgentLauncher`, `MitraAgent.tsx`) opens a drawer; `MitraPromptCard` on Today and the
class Support view opens it with a starter question (`askMitra()`).
- **Loop** (`server/agentLoop.ts`, provider-independent, unit tested): each step the model returns
  JSON `{thought, tool, args (JSON string), answer, followUps}` through `AGENT_SCHEMA` (Gemini
  `responseJsonSchema` / Ollama `format`, via `generateWithOllama(..., interactive)`); a **read**
  tool runs and its result (≤3,500 chars) goes into the next step's prompt; **action** and **ui**
  tools are never run by the loop — `prepare()` checks/completes their arguments and turns them
  into a proposal with a plain-words label. Unknown tools, errors and repeated identical calls
  are reported back to the model; at most 7 steps, the last must answer.
- **Tools** (`server/teacherAgent.ts`, `TEACHER_TOOLS`): read — `class_summary`,
  `find_students` (group / competency / name), `student_detail`, `competency_detail`,
  `class_report`, `list_chapters`, `list_labs`; action (teacher taps **Confirm**) — `give_work`,
  `reply_to_child`, `set_reading_level`, `set_unlock_in_order`; ui (a button) — `print_material`
  (day plan, report, competencies, chapter, word/reading/question cards, worksheet ± answers,
  number cards, 1-100 chart, fact cards, clock, alphabet), `play_explainer` (a chapter's animated
  lesson) and `open_screen`. Every class must be
  one of the teacher's (`gradesForUser`), children/chapters/labs must exist in that class and
  school; ids may come as `id`/`readingId`/`labId`. One class snapshot per request is cached.
- **Routes:** `POST /api/teacher/agent {message, history, day}` streams NDJSON events
  (`step`, `proposal` with an id, `answer`, `error`; flushed through `compression()`),
  8 runs/min; `POST /api/teacher/agent/actions/:id/confirm` runs a proposed action (kept in memory
  30 min per teacher, re-checked against the teacher's classes and school) and returns what was
  done. `[AGENT]` log lines show model calls and time. ui actions run in the browser
  (`runUiAction` in `src/services/teacherAgent.ts`: printing via `printHtml`; screens via the
  `pathana:teacher-open` event that `FacultyPortalPage`/`SchoolAdminPage` handle, including the
  class dashboard view through `viewRequest`).
- **Chat:** steps appear as they happen (🔎 read, 📝 proposal, 🖨️ print, 🔗 open) with the model's
  thought, answers render **bold** and bullets and can be read aloud, follow-ups are tappable,
  voice input uses the browser's speech recognition (en-IN) where available, Stop aborts, and the
  conversation is kept per teacher on the device (`ps_mitra_agent_<uid>`, last 20 turns; the last
  4 go back as history). Tested on 9 Oct: answered a waiting question, gave a workbook (after
  recovering from a wrong argument), printed word cards, moved a child's level, opened a report,
  and planned "practice for the weakest competency" over 4 tool steps.

## Animated lessons and downloads (Phase 5)

- **Animated lesson per chapter** (`src/data/explainer.ts`, shared, unit tested;
  `GET /api/readings/:id/explainer`): every published chapter can be watched as a narrated,
  animated lesson — title, a few scenes, real-life examples from a Telangana village/town
  child's day, then a 🎯 quick check. Same pattern as the workbook: a text-only version
  (`buildTextExplainer`, from key points, vocabulary and the quiz) answers at once with
  `pending: true`, and one AI request (`makeAiExplainer`, `[EXPLAINER]` log line, at most every
  6 h per chapter) writes scenes through `EXPLAINER_SCHEMA`; `normalizeAiExplainer` checks them
  (fewer than 3 good scenes keeps the text version) and the result is stored on the reading as
  `explainer` (`EXPLAINER_VERSION`). Scene visuals: `count` (maths — `countSpecFrom` turns
  op/a/b into a `CountingScene`, numbers clamped: sums ≤ 20, counts ≤ 20), `fact`, `word`,
  `compare`, `cycle`, `sequence`, `parts`, `sort`, `change`.
- **Maths chapters animate their method** (`src/data/mathsScenes.ts`, unit tested;
  `src/components/learnplay/MathsScenes.tsx`): besides `count` (≤ 20), the templates `numberline`
  (jumps, skip counting, patterns, integers), `placevalue` (thousands/hundreds/tens/ones blocks +
  expanded form), `column` (column addition/subtraction with carries and borrows, `columnSteps`),
  `array` (multiplication rows), `share` (division by dealing out, remainder shown), `fraction`
  (circle/bar, optional second fraction compared), `shape` (sides/corners counted; square/rectangle
  perimeter + area; `angle` with degrees and type), `clock`, `money` (notes and coins counted,
  `moneyPieces`), `measure` (ruler), `bars` (bar graph) and `graph` (y = ax + b with a table of
  values). `mathsVisualFrom` checks the AI's numbers (impossible ones drop the scene). Without the
  AI, `mathsScenesFromText` finds a maths chapter's own sums, products, shares, fractions,
  rupees, times, cm, number patterns, place values, y = mx + c and shape words (Telugu/Hindi digits
  and shape words too) and animates them with that sentence as narration. `EXPLAINER_VERSION` 2;
  `explainerUpToDate` keeps stored version-1 explainers of non-maths chapters, so only maths
  chapters get a new AI request.
- **Player** (`ExplainerPlayer.tsx`, `openExplainer()` → `ExplainerHost` in `App.tsx`): narrates
  each scene (kidSpeech) and moves on by itself; Back/Pause/Next; while `pending` it re-asks
  every 12 s (4 times) and swaps in the AI version (or offers it if the child is mid-way).
  Opened from 🎬 next to each chapter (subject page), the workbook's Lesson step, TLM
  ("Play animated lesson (projector)") and the agent's `play_explainer`.
- **Downloads** (`BookDownloads.tsx` under every book on the subject page; TLM "📥 Downloads —
  whole books"): **Save offline** keeps every chapter's text, pictures, workbook and animated
  lesson in Cache Storage (`ps-books-v1`, `src/services/offlineCache.ts`; list of saved books in
  `ps_offline_books`, `src/services/offlineBooks.ts`); **Book PDF** prints the whole book with
  its pictures (`bookHtml`), teachers also get **All workbooks** ± answers (`printDocument`
  joins every chapter's worksheet). Whole-book downloads call the workbook/explainer routes with
  `?ai=0` so a 40-chapter book never starts 40 AI requests.
- **Offline:** `backendApi.readings.list/get/images/workbook/explainer` go through
  `withOffline` — network first, the saved copy (`offline: true`) when the request fails; the
  class's chapter list is always refreshed. `public/sw.js` (registered in `main.tsx`, production
  only) keeps the app shell: `/` network-first with the cached copy offline, the built JS/CSS
  pre-cached from `/app-assets.json` (cache first, they are hashed), other static files
  stale-while-revalidate; `/api/*` is never cached by it. Google Fonts (Noto Telugu/Devanagari) go
  network-first into `ps-fonts-v1` so Indic text still renders offline, and the dotLottie
  player's engine (`dotlottie-player.wasm`, 1.2 MB) is served from `/assets` and pre-cached
  (`src/services/lottieSetup.ts` → `setWasmUrl`) — it used to come from jsdelivr/unpkg, so the
  mascot and learning tree failed on weak school connections. Tested on 9 Oct: saved a Class 5 book
  (703 KB), reloaded with the network off, the subject page listed it and the chapter opened in
  the reader.

## Easy mode for non-readers (Phase 6)

For children who can't read yet: pictures and voice first, screens in English, Telugu or Hindi.
- **Words and rules** (`src/data/uiStrings.ts`, shared, unit tested): `UI_STRINGS` holds every
  child-facing label/instruction in all three languages (test: each in its own script, same
  `{name}`/`{n}` placeholders); `t(lang, key, vars)`, `subjectLabel`. `easyModeOn(student)`: the
  child's/teacher's choice (`students.easyMode` = `on`/`off`), else **automatic for Class 1-2 and
  beginner readers**. Screen language = `students.appLanguage`, else the device's choice
  (`ps_ui_lang`, picked on the sign-in screen), else English.
- **Setting it:** the child — 🧸 Easy mode / A అ अ switch on the home header, "All features" and
  the switch at the bottom of the easy home (`kidPrefs` in `src/services/kidPrefs.ts`, saved
  locally and via `POST /api/student/prefs`); the teacher — class dashboard → Levels → tap a child
  → drawer "Easy mode" (Automatic/On/Off) and "Screen language" (`PATCH /api/school/students/:id`
  `{easyMode, appLanguage}`, `prefsUpdate` in `server/studentRoutes.ts`); 🧸 marks easy-mode
  children in the level groups. `studentView` returns both, so they follow the child.
- **Easy home** (`src/components/easy/EasyHome.tsx`, replaces `StudentLibraryPage` when on): big
  subject pictures (🔤 🔢 🌱 🌏 అ अ + 📖 words) with one word each in the child's language, ⭐ and
  🔥 as pictures with numbers, the teacher's messages, and Shakthi Mitra saying "Hi, Arjun! Tap
  a picture to start." Every tile says its name when tapped; 🔊 says it without opening
  (`SayButton`, `MitraSays`, `useVoiceGuide` in `easy/EasyBits.tsx` — a screen's instruction is
  said once when it opens, not again within 90 s).
- **Elsewhere:** subject page — spoken guide ("Tap the green button to read, the film to watch,
  the pencil for your workbook"), no syllabus list, Start/Continue/Chapters/Watch/Workbook/Keep on
  phone in the child's language (also when easy mode is off); Learn & Play says the chapter's
  name; reader — easy mode always **listens first** and then says "First listen. Then tap the
  microphone and read." / "Now you read" in the child's language. Content (stories, quizzes)
  stays in its own language, and Mitra's cheers stay English.
- **Sign-in talks:** A / అ / अ buttons, Mitra says "First, tap your class", a class tap says
  "Class 5. Now find your name", a name tap says "Arjun, is this you? Tap the button below."
  The voice API needs an account, so `isPublicSpeech` (uiStrings) lets exactly these sign-in
  sentences through `/api/speech/synthesize` without one (`tts-public`, 40/min); anything else
  is still 401.

## Classes 6-10 (Telangana syllabus and simulation labs)

- **Classes everywhere:** `src/data/grades.ts` (`ALL_GRADES` = Class 1-10, `gradeNum`, `isHighSchool`)
  feeds every class picker (login tiles, roster, teachers, dashboards, OCR publish); the server
  accepts Class 1-10 (`VALID_GRADES` in `server.ts`, `server/studentRoutes.ts`). Reader pages hold
  32 words for Class 6-8 and 40 for 9-10; `maxChapterWordsForGrade` keeps growing past Class 5.
  `seed:students` gives Class 6-10 five children each (ids `PS2026<class><roll>`, e.g.
  `PS202610001`), and Sri. Rajeshwar Rao (`fac_4`) teaches Class 1-10. The dictionary has
  Class 6-10 textbook words (science, maths, social; English/Telugu/Hindi, `grades: [6, 10]`,
  `dictionary.test.ts`); older classes still see the easier words too.
- **Syllabus** (`src/data/telanganaSyllabus.ts`): SCERT Telangana textbooks per class and subject
  tile — books (Science splits into Physical/Biological Science from Class 8), units (English,
  Telugu, Hindi, Social) and chapters. A few lists are partial and say so in comments (Class 10
  English units 5 and 8, an untitled Class 8 English unit). `SyllabusPanel` on the subject page lists them with
  🎮 Lab (when the chapter has a `labId`), 📘 Read (a published chapter whose title matches,
  `matchReading`/`syllabusTitleKey`) and 🐯 Ask (opens Ask Mitra about that chapter, kind `chapter`).
- **Simulation labs** (`src/data/learnPlayHigh.ts`, 23 chapters, game kind `sim`): each Learn card
  carries a live simulation (`sim: {kind, variant}`) and cards can be limited to some classes
  (`grades`, `labCardsFor`), so hs-circuits teaches Class 6 conductors and Class 10 Ohm's law.
  `labChaptersFor` shows a lab only in the classes whose syllabus names it. Simulations live in
  `src/components/learnplay/sims/` (one lazily loaded chunk per group, `sims/index.tsx`):
  maths (integers, fractions, equation balance, triangle angles, line/pair/parabola graphs, unit
  circle, probability, Venn), physics (circuits + Ohm's law/series/parallel, magnets + field of a
  current, motion + d-t/v-t graphs + equations of motion, Snell's law + total internal reflection,
  lens ray diagrams from 1/v − 1/u = 1/f), chemistry/biology (indicators + pH, Rutherford gold
  foil + Bohr shells Z 1-20 with valency/group/period, Hydrilla photosynthesis, double
  circulation), earth/history (three.js solar system with true period ratios and an SVG
  fallback, orthographic globe with Hyderabad and IST, seasons with real Hyderabad day lengths,
  National Movement and Telangana formation timelines). The Play step is `ChallengeRunner`:
  5 generated, animated questions. `sims.test.ts` checks every round maker (distinct options,
  no NaN) and the physics/chemistry/astronomy helpers against textbook values.

## Students, classes and security

- **Roster and login:** `scripts/seedStudents.ts` (`npm run seed:students`) keeps `students`
  docs for Class 1-10 (roll numbers as strings; ids `PS2026<class><roll>`, Arjun Kumar keeps
  `PS20260017`, Class 5 roll 17). Re-running it rewrites names/classes but never a child's progress.
  Students sign in on `LoginPage` with the **school sign-in code** (once per device), then by
  tapping their class, then their name (or typing their roll number). The code
  (`server/schoolCode.ts`, `schools/{id}.signInCode`, 6 characters without 0/O/1/I/L) exists because
  class + roll alone let anyone on the internet sign in as any child, and the class list was public
  for every school (20 Nov audit). The device remembers it (`ps_school_code`,
  `src/services/schoolCode.ts`); `/login?school=CODE` fills it in; a changed code sends the device
  back to the code step. Teachers see it in Students & roll numbers and on the printed sign-in
  cards; headmasters can make a new one (`GET /api/school/sign-in-code`, `POST
  /api/school/sign-in-code/reset`, admins only); `seed:firebase` creates and prints one. **A school
  has no code until a teacher opens Students & roll numbers (or the seed runs), and no child can
  sign in until then.** `GET /api/auth/school?code=` checks a code; `GET /api/auth/class-roster?code=&grade=`
  (rate limited, cached per school: first name + surname initial, roll, avatar — no ids or full
  names) and `POST /api/auth/student-login` `{schoolCode, grade, rollNumber}` search only that
  school. Wrong codes are counted per client IP (60 per 10 min, then 429); right sign-ins never
  count, since a whole class shares the school's IP (sign-in 120/min, roster 150/min per IP, the
  global `/api` limit 3000/min per IP). The client confirms "name · class · roll" before signing
  in; `student-login` (`server/studentRoutes.ts`) finds the child, upserts `users/student_<id>` (role `student`) and returns a Firebase
  **custom token** → `signInWithCustomToken` (`firebaseAuthService.loginStudentByRoll`). The
  browser therefore never says which student it is; the anonymous session and
  `/auth/student-session` are gone, and so are `/reading-sessions` + `/sync/reading-sessions`,
  which trusted a `studentId` in the body.
- **Quiz bonus stars** (`src/services/quizBonus.ts`, activity type `quiz`): 5 per right
  answer + 10, once per story per day (server checks `quiz_<storyId>` in that day's
  activity). The quiz screen used to promise "+15 Bonus Stars" that were never added; now they
  are recorded and shown in the treasure chest, and a retake says the bonus is already earned.
- **Progress:** `src/services/progressSync.ts` queues each reading/game/word/quiz activity in
  localStorage and posts it to `POST /api/student/activity` (values clamped, reading ids
  de-duplicated, streak and `dailyActivity.<child's local day>` kept server side), then folds the
  server record back into the local student (`applyServerStudent`; `STUDENT_UPDATED_EVENT`).
  `App.tsx` calls `progressSync.refresh()` at sign-in. The queue is re-read before every
  change, so an activity recorded while a flush is sending (the quiz right after its reading)
  is never overwritten, and `record` flushes again after a running flush. The learning tree grows from any three
  activities a day (`offlineStorage.recordDailyActivity`: `read_<story>`, `game_<chapter>`,
  `words_<day>`).
- **Scoping:** a student's `/api/readings*` requests only ever return their own class and school
  (`studentMayRead`); `/api/class/*` is staff only.
- **Class dashboard** (`ClassDashboard.tsx` on the faculty page, `server/classRoutes.ts`):
  `GET /api/class/:grade/overview` (totals, 14-day readings + accuracy, reading-level bands,
  subjects, hard words, every student, Shakthi Mitra's plain-language notes) and
  `/api/class/:grade/students/:id` (drawer: accuracy per reading, recent readings, hard words,
  Learn & Play stars, dictionary practice). Charts are plain SVG in `TeacherDashboard/charts.tsx`
  (one hue, hover tooltips, a table view). The sidebar (`Navbar.tsx`) is per role — teachers get
  Class Dashboard, never the student portal.
- **Word Dictionary** (`WordDictionaryPage.tsx`, route `dictionary`, URL `/dictionary`):
  `src/data/dictionary.ts` (English/Telugu/Hindi words by class with meaning, emoji and how
  Telugu/Hindi sounds), the `keyVocabulary` of the class's published books (now in the
  `/api/readings` list) and the child's own hard words; tap = slow pronunciation, then `SayIt`.
  Practice is recorded as `word` activity (`wordPractice` collection). **Only real dictionary
  words with a meaning appear:** book words and hard words are shown only if they are in the
  built-in list or are Oxford headwords (`server/dictionary.ts`: Oxford Dictionaries API v2,
  `OXFORD_APP_ID`/`OXFORD_APP_KEY`, lemma fallback for "mangoes" → "mango", cached in
  Firestore `dictionaryCache`; `POST /api/dictionary/lookup`). Without Oxford keys only the
  built-in list shows. With them, the Oxford definition also appears next to the child-friendly
  meaning of built-in English words. Built-in meanings are written for children, not copied
  from Oxford.
- **AI tutor — "Ask Shakthi Mitra"** (`AskMitra.tsx`, `server/tutorRoutes.ts`,
  `POST /api/tutor/ask`): a button on the student home, reader, Learn & Play and dictionary.
  Suggested questions come from what is on screen (explain this page, what does "X" mean, help
  me say "X", quiz me), so a child who can't type can still ask; answers are short, grounded in
  the on-screen text, in simple English (Telugu/Hindi if the child writes in that script),
  learning-only, spoken aloud, with 2-3 tappable follow-ups. Uses `generateWithOllama`
  (Gemini fallback); 12/min per child plus `TUTOR_DAILY_LIMIT` (80) a day; questions are not
  stored, only a `[TUTOR] role grade kind -> ms` log line.
- **Hardening** (`server/security.ts`): per-client in-memory rate limits (global 600/min, plus
  login, OCR, story AI, publish, speech), security headers, `trust proxy`, 1 MB default JSON
  bodies (100 MB only for OCR upload and publish, 15 MB for `/api/speech/*`), auth + staff role
  on OCR/story generation/OCR status, and a 60 s cache of `users/{uid}` profiles in
  `requireFirebaseUser`. Rate limits are per instance — use a shared store if the web service is
  ever scaled out. Firestore rules stay deny-all (server-only access).

## Teacher and headmaster dashboards

- **Teacher** (`FacultyPortalPage.tsx`): tabs Class dashboard / Students & roll numbers /
  Published books / Learn & Play progress, opening on the teacher's own class
  (`GET /api/school/my-classes`: `users.grades`, or `faculty/{id}.assignedGrades` for seeded
  teachers). The old static "Class-wise Lessons" library (invented lessons, a no-op Start button)
  was removed. The class dashboard gained **"Plan my week"** (`ClassPlanCard.tsx` →
  `POST /api/class/:grade/plan`, `createClassPlanRouter` in `server/classRoutes.ts`): the AI gets
  only that class's numbers and first names (`buildClassPlanPrompt`), names in the answer are
  filtered to real students, cached 10 min per class, 6/min — and **Download (Excel)**
  (`src/services/csv.ts`, formula cells escaped, UTF-8 BOM for Telugu/Hindi names).
- **Headmaster** (`SchoolAdminPage.tsx`, `/admin`; it used to read empty localStorage): live
  `GET /api/school/overview` (`server/schoolRoutes.ts`, `buildSchoolOverview` unit tested) — Mitra's
  notes (classes without a book/teacher/activity, children below 50%), totals, readings per day,
  active children per class, classes side by side (Open → that class's dashboard, CSV export);
  tabs for class dashboards, **Teachers**, students and published books.
- **Class lists** (`RosterPanel.tsx`, teachers and admins, own school only): `GET/POST
  /api/school/students`, `PATCH /api/school/students/:id` (name, roll, class, picture, active).
  Roll numbers are unique per class **within a school** among active children (sign-in is
  school code + class + roll). "Left school" deactivates (progress kept, `users/student_<id>`
  marked `active:false`, tokens revoked); the public class roster cache is cleared on every
  change (`forgetRoster`). "Sign-in cards" prints each child's name, class and roll number.
  Children added in the app carry `addedBy`, and `seed:students` never deletes them (it still
  rewrites the seeded children's names/classes).
- **Teacher accounts** (`TeachersPanel.tsx`, admin/superadmin): `POST /api/school/teachers`
  creates a Firebase Auth user + `users/{uid}` (`role: faculty`, `grades`) and shows a temporary
  password once (`tempPassword`, no look-alike characters); `PATCH /api/school/teachers/:uid`
  changes classes, resets the password (old one revoked) or deactivates (Auth `disabled` + tokens
  revoked). `requireFirebaseUser` rejects any profile with `active: false` (within the 60 s
  profile cache), so a deactivated account stops working before its ID token expires.
  Superadmin acts on `?schoolId=` or the first school.

## English first

English is the default everywhere (landing, voice setup, OCR language, story generator, speech
recognition, server language defaults) and is listed first; Shakthi Mitra's cheers and reader
prompts are always English (easy mode's spoken instructions follow the child's screen language) (`playEncouragement` ignores the story language). Content itself —
a Telugu story, Hindi quiz — stays in its own language and script.

## Layout and resilience notes

- **Home** (`homeRouteFor` in `src/services/homeRoute.ts`) is each role's own page — student
  library, class dashboard, school admin, superadmin — for the sidebar, `/` and any in-app jump
  to `landing` while signed in. The public landing page shows the signed-out navbar, so "Home"
  used to look like a logout.
- **My progress** (`StudentProfilePage.tsx`, route `student_profile`, URL `/profile`, sidebar
  "My progress"): the child's stars / streak / stories, quick actions (word struggles, voice and
  mic, reward chest, certificates) and the reading garden (`StudentProgressHub.tsx`) moved here
  from the student home (a teacher asked for the home page to be only for choosing what to learn).
- The signed-in sidebar is fixed at 76px; `App.tsx`'s `<main>` offsets every screen except
  landing/login/reader — pages must not add their own `pl-[76px]`.
- **One sign-in per browser:** the session (localStorage) and the Firebase account (IndexedDB)
  are shared by every tab, so a student signing in on a second tab signed the teacher's tab in
  as that student too (its upload was refused "not authorized"). `authService.watchOtherTabs`
  reloads a tab into the new account's home when another tab signs in as someone else or signs
  out, and `requireRole` says so when a student token reaches a staff route. To test teacher and
  student side by side, use a separate browser profile or an Incognito window.
- API calls and the SuperAdmin telemetry wait for `firebaseAuth.authStateReady()`; right after a
  reload the user is not restored yet and requests went out without a token (401).
- **Printing** always goes through `printHtml` (a hidden frame): "Sign-in cards" used a pop-up
  window, which phones block, so it silently did nothing there (found in the 9 Oct QA sweep).
- `kidSpeech.speakSarvamAudio` falls back to the device voice (`speakNativeBrowser`) when the
  narration API or Web Audio fails instead of throwing an unhandled error.

## Teammate fixes (3 Oct)

- **OCR upload survives a restart/sleep:** `TextbookOCRModal.tsx` retries the upload POST on
  502/503/504 ("Waking up the server…") and treats a 502/503/504 or non-JSON status poll as a
  temporary outage (reconnects for up to 60 tries, restarts a lost job at most twice). A Render
  deploy or wake-up used to show "invalid status response (HTTP 502)" mid-book.
- **Device-voice fallback** (`speakNativeBrowser`): picks a device voice of the selected
  narrator's gender (`voiceGender`, `wantedGender`), shifts pitch when only the other gender
  exists, and, when the device has no Telugu/Hindi voice, speaks the dictionary's romanized
  `sounds` with an English voice instead of mangling the script. Sarvam itself still gives the
  right voice; these are what teammates heard while Sarvam had no credits.
- **Dictionary:** every Telugu/Hindi word has a simple sentence (`INDIC_EXAMPLES` in
  `src/data/dictionary.ts`), so "Read the sentence" shows for all three languages; cards show
  "sounds like …"; Indic words get extra line height so matras/conjuncts aren't clipped.
  The voice-setup try-out no longer prints the romanized word under each word.
- **Punctuation is not a word:** a "–" or "—" token is shown as plain grey text in the reader
  and `SayIt`, and `speechRecognition.ts` skips punctuation-only tokens (they used to count as
  missed words). English articles ("a"/"the", heard as "uh"/"duh") are matched leniently.
- **Duplicate publishes / glyph boxes:** `dropDuplicatePublishes` hides a chapter published
  both as a whole book and on its own (same class + book + chapter); `stripUnreadableGlyphs`
  removes ■/�/private-use characters (legacy-font OCR) from paragraphs and tables, at publish
  and when a student opens an older reading; `cleanTableMarkdown` drops columns left empty.
- **Learn & Play:** Maths cards are listen-only (`SayIt listenOnly`); the game result says
  "Game rating: n of 3 stars", "x of y answers right on the first try" and, separately,
  how many ⭐ were added to the collection (or that they were already earned).

## Field-test hardening (4 Oct)

- **Crash screen + error log:** `AppErrorBoundary` (`src/main.tsx`) shows "Oops! Something went
  wrong" with Try again / Go home instead of a blank page; `src/services/clientErrors.ts`
  reports render errors, `error` and `unhandledrejection` events (noise filtered, ≤10 per page
  load) to `POST /api/client-error`, logged as `[CLIENT-ERROR] kind at /path: message | stack`.
  Read these in the Render logs after a classroom session.
- **Speech endpoints need sign-in:** `/api/speech/synthesize`, `/transcribe` and
  `/evaluate-pronunciation` use `requireFirebaseUser` (they used `optionalFirebaseUser`, so
  anyone could spend Sarvam credits). The browser already sends the token via `authHeaders()`.
- **Hindi/Telugu spelling variants** in read-aloud matching (`cleanWord` in
  `speechRecognition.ts`): हूं = हूँ, मां = माँ (anusvara/chandrabindu), पेड = पेड़ (nukta),
  zero-width joiners and all Unicode punctuation ignored. A child reading "हूँ" correctly was
  marked wrong because STT wrote "हूं".
- **Load speed:** `compression()` gzips responses (app JS 1.8 MB → ~0.5 MB); hashed `/assets/*`
  are cached for a year, `index.html` is `no-cache`. The 1254px mascot PNG (896 KB) is
  `shakthi-face-512.png` (186 KB) where it is shown large.

## Offline (docs/OFFLINE.md)

- `OFFLINE_MODE=true` (`server/offlineMode.ts`) forces OCR, text AI and speech to this computer and drops cloud AI keys.
  Firebase Auth/Firestore are still cloud.
- `backend/speech` (FastAPI, port 8002): faster-whisper listening (Telugu/Hindi fine-tunes) and Piper voices; models
  from `download_models.py`; `npm run test:speech`. `server/localSpeech.ts` is its client. `SPEECH_PROVIDER=local` uses
  only it; in `auto`, a set `SPEECH_SERVICE_URL` is the last fallback.
- The Hindi Piper voice's licence is unchecked: opt-in only (`--include-hindi-voice`).
- Fonts ship with the app (`src/services/fonts.ts`, fontsource); don't add Google Fonts links to app pages.
- Devices: saved books (`offlineBooks`, `offlineCache`), queued progress (`progressSync`), and the dialog
  `OfflineSyncModal` shows both.

## Database backup, cleanup, move (docs/DATABASE.md)

`scripts/database/` (`npm run db:backup|db:cleanup|db:restore`): backup of every document and account, removal of
the seed scripts' sample records (dry run unless `--delete`, needs a same-day backup), and restore into another
project. Sample children are listed in `scripts/sampleRoster.ts`. Never commit `backups/` or key files.

## Voice (Sarvam AI)

TTS is Sarvam Bulbul v3, STT is Sarvam Saaras v4 — `SARVAM_API_KEY` in `.env`
(https://dashboard.sarvam.ai). Language codes are `te-IN`/`hi-IN`/`en-IN`; the speaker map
(priya/shubh/neha/ratan/ishita/suhani) is in `server.ts`'s speech routes.

**Instant voice:** `/api/speech/synthesize` caches clips in memory (LRU, `TTS_CACHE_MB`, 64 MB)
and shares identical in-flight requests; the browser keeps clips in memory and in Cache Storage
(`ps-tts-v4`) and `kidSpeech.prefetch`/`prefetchWords` fetch the next flashcards, the reader's
next page ahead of time, **one at a time** (fetching every word on screen, 3 at a time, hit
Sarvam's rate limit in production and pushed real taps onto the robotic fallbacks). The server
gates Sarvam (`acquireSarvamSlot`: `SARVAM_TTS_CONCURRENCY`, default 3; a rate-limit answer
pauses Sarvam 15 s doubling to 2 min; prefetches run only when Sarvam is idle and never wait).
The browser always waits for Sarvam's clip (the 2 s switch to the device voice was removed on
4 Oct: a teacher heard a robotic, non-Indian voice mixed into lessons). Tapped words play at
`SLOW_WORD_PACE` 0.8. Prefetches send `prefetch: true`; a prefetch the server skips is answered `204` (not an error), never shares an
in-flight request with a clip a child is waiting for (server `flightKey`, client
`prefetchKeys`), and a waited-for clip whose prefetch was skipped is requested again for real.

**When Sarvam's account fails** (402 no credits, 401/403 bad key — production ran out of
credits on 3 Oct): `noteSarvamAccountProblem` logs one `[SARVAM]` warning and skips Sarvam for
10 minutes (`SARVAM_ACCOUNT_PAUSE_MS`) for both TTS and STT, so every word goes straight to
the fallbacks instead of paying a failed round trip. A rate-limited key (429) hands the request
to the next key not tried yet (`SarvamKeyPool.another`) before Sarvam is paused. When no Sarvam
key can answer, the server answers `502` with one log line a minute (`logVoiceOutage`) and the
browser uses the device voice for 15 s without asking again (`CLOUD_VOICE_RETRY_MS` in
`speechSynthesis.ts`). A transcription no service can do
returns a friendly 502 message instead of a stack trace. **Fail fast for people waiting:**
`generateWithModelChain(..., { waitForCooldowns: false })` (reading checks, the tutor and the
class plan, via `interactive: true`) tries each available Gemini model once and never sleeps
through cooldowns; on 3 Oct a book being read used up the free quota and reading checks queued
behind it for 20-70 s. Book processing (OCR, analysis, quizzes) still waits patiently.

**Several keys:** `SARVAM_API_KEY` and `GEMINI_API_KEY` both take a comma-separated list.
Sarvam (`server/sarvamKeys.ts`, unit tested): one key is used at a time; a key answering
402/401/403 is skipped for 10 minutes and the next key answers the same request, and at
startup one tiny request per key logs `[SARVAM] key n of m (…abcd): ok` or its error (whole
keys are never logged). Gemini (`expandModelRoutes` in `server/geminiAi.ts`): each model is
tried on every key before the next model (`model`, `model#2`, `model#3`…), with cooldowns per
model+key, so one free key's daily quota running out leaves the same model usable on the
others. Free-tier keys only add quota when they come from different Google projects.

**System check** (`server/systemCheck.ts`, unit tested; SuperAdmin overview → "System check",
`GET/POST /api/superadmin/system-check`): Firestore read, every Sarvam and Gemini key, each
language × female/male voice at pace 1 and 0.8 (spoken by Sarvam, then transcribed back by
Sarvam STT and scored by `wordMatchPercent`), the words teachers reported (माँ कुत्ता पेड़ आँख
పిల్లి river garden forest) at the slow tap pace, and the Gemini STT fallback. Runs once per
deploy (fingerprint of commit + keys in Firestore `systemChecks/latest`, so a free-tier wake-up
doesn't repeat it; `RUN_SYSTEM_CHECK=1` locally) and logs `[CHECK] PASS|WARN|FAIL …` lines.
~40 short Sarvam calls per run; manual runs are 2 minutes apart.

**Voice settings** (`server/ttsSettings.ts`, `server/pronunciationCheck.ts`, both unit tested):
every clip uses **Sarvam's default temperature** (none sent), the same request as the other
branches. On 4 Oct lone words were sent at temperature 0.01 and sentences at 0.55 — slightly
more exact when transcribed back (lone words 82% -> 87%), but a teacher testing it found the voice
much worse, flat and robotic, so it was reverted. Do not lower the temperature again for
accuracy; fix single words with the dictionary below instead. A tapped word / flashcard word (no
spaces) still ends with a full stop (`.`, Hindi `।`) so it is said as a complete word.
`TTS_SETTINGS_VERSION` (4) and the pronunciation dictionary's hash are in the server clip-cache
key, and the browser cache is `ps-tts-v4` (older ones are deleted), so a clip made under old
settings is never replayed.

**Pronunciation dictionary** (`server/pronunciationDictionary.ts`, unit tested; Sarvam's
pronunciation dictionary API, bulbul:v3): `PRONUNCIATION_FIXES` respells the English words Sarvam
said wrongly on their own (star -> "sstar", bird -> "burd", hand -> "hannd", brave, cube, den,
whoosh, yellow; also as "Star" and "STAR"). A dictionary belongs to one Sarvam account, so at
startup `SarvamDictionaries.ensure` creates one per key (or updates it in place when the fixes
change; ids remembered in Firestore `systemChecks/sarvamDictionaries`), logs `[SARVAM]
pronunciation key n of m: dictionary p_… created|updated|up to date`, and the TTS route sends
the `dict_id` of the key it uses (`SARVAM_PRONUNCIATION_DICT_ID` is only a fallback). Every entry
was measured: four respellings each (`PRONUNCIATION_CHECK=experiment-respell`), then the word
without vs with the live dictionary plus every sentence containing it
(`PRONUNCIATION_CHECK=confirm-dictionary`, `[DICT-CHECK]` lines); ear, sad, police and important
were dropped because the respelling did not help or made it worse. Hindi/Telugu words tested
(पिता, चाँद, हाथ, వాన) were already right.

**Pronunciation check:** every dictionary word and sentence, Learn & Play card/line/game word and voice sample (447 items; lone words twice in both
voices) is spoken, transcribed back by Sarvam STT, Gemini gives a second opinion on misses, and each
try is "exact", "other spelling" (`phoneticKey`) or a miss — SuperAdmin → System check → "Check
every word" (≈10 min, 30 min apart), or after a deploy with env `PRONUNCIATION_CHECK=verify`
(`experiment`, `experiment-telugu`, `experiment-telugu-endings` compare settings; the
experiments' low-temperature variants are for measurement only, see Voice settings); logged as
`[PRONUNCIATION]` lines. Remove the env var afterwards (each run is ~1,900 Sarvam calls). **These
spend real Sarvam credits:** on 4 Oct the day's experiments emptied one of the three keys, so
never run them (or "Check every word") just before classroom use.
**Read-aloud matching** also accepts another spelling of the same Telugu/Hindi word
(`src/services/phonetic.ts`: చేయి = చెయ్యి, వానా = వాన, doubled consonants, long/short vowels) and
words STT joined or split ("పిల్లిపాలు" = "పిల్లి పాలు"), numbers STT wrote as digits ("5" = "five",
"28" = "twenty eight", Telugu/Hindi 0-10) and English sound-alikes ("I" = "eye", `canonicalWord`);
different words (పెళ్లి / పిల్లి, "6" / "five") still fail. Still weak as lone English words (4 Oct):
"ear" and "eat" — fine inside sentences.

**Gemini voice fallback:** when Sarvam fails (no credits — which is what broke read-aloud in
production once — outage, or no key), `/api/speech/transcribe` falls back to Gemini
(`transcribeAudioWithGemini` in `server/geminiAi.ts`). Narration does **not**: children hear only
Sarvam's Indian voices, and `synthesizeSpeechWithGemini` speaks only with `SPEECH_PROVIDER=gemini`
or when no Sarvam key is configured (its voices are not Indian and the free quota is ~3/min). `SPEECH_PROVIDER` = `auto` (default) / `sarvam` / `gemini`. Measured on
browser-recorded webm/opus: `gemini-3.5-flash-lite` transcribes Telugu/English word-for-word in
~1-4 s (chain overridable with `GEMINI_STT_MODEL`); TTS uses `gemini-3.8-flash-tts`
(`GEMINI_TTS_MODEL`) mapped to same-gender voices, returned as WAV like Sarvam's. Responses
carry `provider` so logs/UI can tell which engine answered; every STT call logs a
`[STT] <engine> <lang> <KB> -> ...` line.

**Microphone diagnostics (`speechRecognition.ts`):** a recording whose speech-band level never
rises above `SILENT_MIC_RMS` shows "your microphone isn't picking up any sound" instead of
marking every word wrong (a real production report was exactly this: 1-2 KB of audio in 7 s —
real speech is ~16 KB/s), and an empty transcript asks the child to read louder. Live
(interim) checks run every 4 s (each re-sends the whole recording, billed per audio second)
and are skipped until the voice detector hears speech.

## Working on this repo (branch policy)

**From 19 Oct 2026 development happens directly on `master`** (the owner's instruction), which
is also what the Vercel production deploy builds. `Pranay's-Branch` was the day-to-day
integration branch until then and is fully merged into `master` (PRs #7, #9-#11); don't keep
working on it. `working-branch-v2` and `BackEnd_Test` are older long-lived branches under
independent development. **Do not push to any branch other than the one you were explicitly
told to work on.** When another branch gets new
commits, evaluate each change on its own merits before pulling it in — a same-named file
changing elsewhere does not mean it's an improvement (see this branch's OCR migration commit
for a concrete example: a same-day `working-branch-v2` commit added a PyMuPDF "native PDF
text" fast path to the old PaddleOCR service that reintroduces the exact embedded-text-trust
bug this migration exists to avoid — it was correctly left un-merged).

**`working-branch-v2` was merged into this branch** (see the merge commit's message for the
full file-by-file resolution). Short version: this branch's Docling+EasyOCR OCR pipeline and
Firestore `publishedReadings` publish pipeline were kept as-is (V2 never moved off PaddleOCR
and never persisted publishes server-side); V2's frontend navigation redesign (the
`StudentLibraryPage` → `SubjectStoriesPage` "Subject Hub" flow, `Navbar.tsx`, `LoginPage.tsx`)
and its `speechRecognition.ts`/`speechSynthesis.ts` accuracy fixes were adopted. The Published
Readings UI now lives in `SubjectStoriesPage.tsx` (filtered by subject + grade), not
`StudentLibraryPage.tsx`, since stories are no longer listed on that page directly.
A later V2 push (30 Sep: GSAP login pill, no navbar on `/login`) was merged the same way; its
`backend/ocr/main.py` change (PaddleOCR + Tesseract) was again left out.

**Where a published reading shows up for a student:** under the Subject Hub tile
(`HUB_SUBJECTS` in `publishedReadingToStory.ts`: English/Maths/Science/Social/Hindi/Telugu)
for the student's grade. The teacher picks the tile when publishing (`TextbookOCRModal.tsx`,
defaulted by `hubSubjectForReading()` from the AI-detected subject/language);
`SubjectStoriesPage.tsx` fetches by grade only and matches subjects with the same function, so
older readings saved with AI labels like "Environmental Studies" still land on a tile.

## No sample data (real accounts, empty data)

All sample content was removed: `src/data/studentsData.ts`, `classesData.ts` and
`defaultStories.ts` are empty; `schoolsData.ts` keeps only the school the seeded accounts
belong to (counts 0); `facultyData.ts` keeps the 4 faculty **accounts** (seed data only — each teacher signs in with their
own school email + password, remembered on the device as `ps_last_faculty_email`) with zeroed counts. `offlineStorage.ts` no longer seeds
students/classes/logs/audit entries, and `purgeSampleData()` (keyed by `DATA_VERSION`) wipes
what older builds cached in each browser's localStorage once, keeping teacher-created stories.
A student's record is created blank on login (`createBlankStudent` / `signInStudent`, from
`App.tsx`'s auth subscription) — previously the demo student silently showed another sample
student's stats. `/api/superadmin/telemetry` returns only real values (in-memory counters since
restart + Firestore counts, `null` when unreachable) and the SuperAdmin page shows "—"
instead of inventing numbers. Firestore itself still holds the seed script's `students`/
`classes`/extra `schools` docs; nothing in the app reads them, and they were left in place.

## End-to-end testing recipe

Run `npm run build` and `node dist/server.cjs` with `NODE_ENV=production`, then drive it with
Playwright (`/opt/node22/lib/node_modules/playwright`, Chromium at `/opt/pw-browsers/chromium`).
For read-aloud, launch Chromium with `--use-fake-device-for-media-stream
--use-file-for-fake-audio-capture=<speech.wav>%noloop` (make the WAV with Gemini TTS). In a
sandbox whose egress proxy Chromium can't CONNECT through, relay `googleapis.com` /
`firebaseapp.com` requests via `context.route()` + Node `fetch`. Faculty/admin password is
`FIREBASE_SEED_PASSWORD`; students sign in with the school code `seed:firebase` printed, then
class + roll number (e.g. Class 5, roll 17 = Arjun Kumar). Local emulators: build with
`VITE_FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099` (`src/services/firebase.ts`) and run the server
with `FIREBASE_AUTH_EMULATOR_HOST`/`FIRESTORE_EMULATOR_HOST`; a stand-in Gemini
(`GOOGLE_GEMINI_BASE_URL`, `SPEECH_PROVIDER=gemini`) can return a fixed transcript to test read-aloud
scoring. For API tests, exchange the custom token from `/api/auth/student-login` for an ID token
with Identity Toolkit's `accounts:signInWithCustomToken`. Reset any test activity afterwards —
the class dashboard shows everything in `readingSessions`/`wordPractice`.

## Audit fixes (20 Nov)

- **Student sign-in needs the school code** (see Students, classes and security).
- **School scoping fails closed:** `requireRole` refuses a teacher/headmaster profile without
  `schoolId` (every scoped query used to treat "no school" as "all schools"); an admin manages only
  readings stamped with their own school (`canManageReadings`); staff read a reading, its images,
  workbook, explainer only in their own school (`studentMayRead` now covers every role);
  `/api/lessons/:id` diagnostics are the caller's school only; an OCR job is readable only by the
  teacher who uploaded it (`ownerUid`, UUID job ids).
- `/api/ai/providers`, `/api/ollama/health`, `/api/ocr/health` are superadmin-only;
  `/api/server-health` no longer shows the OCR service URL.
- **Pictures are checked** (`server/imageCheck.ts`, unit tested): only real JPEG/PNG/WebP
  (magic bytes; the type is taken from the bytes, not the request) under ~700 KB are stored.
- `GET /api/readings` fetches only the list fields (`select`) up to 3,000 chapters; it used to
  stop at 200 documents in index order, silently dropping chapters of bigger schools.
- `vercel.json` sends security headers for the static app too (the Express headers only reach
  `/api/*` on Vercel) and a **report-only** Content-Security-Policy: check the browser console on
  the real domain, then switch it to `Content-Security-Policy`.
- **No-AI fallbacks** for the three AI features that used to fail without Gemini/Ollama: the week
  plan (`buildTextClassPlan`, `source: "text"`), Ask Shakthi Mitra (`server/tutorFallback.ts`:
  meaning, saying, sentence, explain, quiz, new word from the dictionary and the page) and the
  teacher agent (`classSummaryAnswer`: need help, questions waiting, not read, not practised,
  next chapter). Unit tested in `server/tutorFallback.test.ts`.
- **English read-aloud is no longer over-lenient** (`englishNearMatch` in `src/services/phonetic.ts`):
  the edit-distance rule accepted "thirty" for "thirsty", "ship" for "shop", "seven" for
  "seventy". English speech recognition writes real words, so a near spelling is a misread; only a
  one-letter variant in an 8+ letter word (neighbour/neighbor) is forgiven. Telugu/Hindi keep their
  spelling-variant rules. Words per minute are never above 250 (`MAX_READ_ALOUD_WPM`): a voice
  detector that caught part of the reading showed 312 words/min.
- The landing page said "Class 1–5"; the app, brochure and deck are Class 1–10.
- `seed:firebase` refuses to run without `FIREBASE_SEED_PASSWORD` (it used to fall back to a
  password written in this public repository).

## Known non-blocking inconsistencies

- `src/types.ts`'s `SarvamNeuralVoiceId` union lists far more voice names than `server.ts`'s
  actual speaker map supports — the type is permissive (`| (string & {})`), so this doesn't
  break anything, but a name accepted by the type isn't guaranteed to be a real voice.

## Sign-in PINs, passwords, slide decks and flashcards (Dec)

- **Child PINs** (`server/studentPin.ts`, unit tested): optional per child; `students.pinHash`
  (salted scrypt), five wrong tries lock that child for 5 minutes (`pinFails`,
  `pinLockedUntil`, counted in a transaction). The roster returns `hasPin`; `student-login`
  answers `code: pin_required|pin_wrong|pin_locked`. Staff set them per child (`PATCH
  /api/school/students/:id {pin:"new"|"remove"}`) or per class (`POST /api/school/students/pins`);
  a PIN is shown only when made.
- **Staff passwords:** forgot password uses Firebase's reset mail; `POST /api/auth/change-password`
  needs a sign-in from the last 5 minutes. New and reset teacher accounts carry
  `users.mustChangePassword`, which opens the change dialog until done. The headmaster types
  their email (it was fixed to one school's address).
- **Teaching kit** (`src/data/teachingKit.ts`, unit tested; `GET /api/readings/:id/teaching-kit`):
  slides and flashcards from a published chapter; a teacher's first open also starts one AI pass
  (stored as `teachingKit`), students never start it. UI: `TeachingKitPanel.tsx` (present,
  PowerPoint via `pptxgenjs`, print), 🃏 beside each chapter, TLM "Slide deck"/"Flashcards".
  `image-size` is overridden to a fixed version (pptxgenjs pulls a vulnerable one).
- **End-to-end tests locally:** Firebase emulators (`npx firebase emulators:start --only
  auth,firestore --project demo-ps`), build with all `VITE_FIREBASE_*` set to dummy values plus
  `VITE_FIREBASE_AUTH_EMULATOR_HOST`, run `dist/server.cjs` with `FIREBASE_PROJECT_ID`,
  `FIRESTORE_EMULATOR_HOST` and `FIREBASE_AUTH_EMULATOR_HOST`.
- **Android app handoff:** the app (`221blabs-com/Pathana-Shakthi-Mobile`) opens this site inside
  itself for features it has no native screen for. `POST /api/auth/handoff` gives a signed-in user
  a custom token; the app loads `/#handoff=<token>`, and `src/services/appHandoff.ts` accepts it
  only when the user agent contains `PathanaShakthiApp`. Because of this, `change-password` also
  requires `sign_in_provider === "password"`. **Deploy this site before releasing an app build
  that uses PINs, password change, slides or "All features".**

## Privacy, AI reports and data deletion (Play Store)

- `/privacy` and `/delete-data` are static pages (`public/*.html`); the privacy text must be kept true when data handling changes.
- AI answers can be reported (`POST /api/reports`), a signed-in user or the public form can ask for deletion
  (`server/reportRoutes.ts`; collections `aiReports`, `deletionRequests`). SuperAdmin → "Reports & requests" handles both;
  erasing goes through `server/erasePerson.ts` (child or teacher/headmaster only).
- `npm run db:review-accounts -- --key <key.json>` creates the store reviewer's school, headmaster, teacher and child
  (`--remove` deletes them); sign-ins go to the git-ignored `review-access.txt`.
