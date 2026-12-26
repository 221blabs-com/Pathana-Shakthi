# Running Pathana Shakthi without outside services

Two different things are called "offline". Both are covered here.

## 1. A phone or computer with no internet

Website (after it has been opened once while online):
- The app reopens and the child stays signed in.
- A book saved with **⬇️ Save offline** opens with its text, pictures, workbook, lesson, activities and flashcards.
- Work done offline is queued and sent when the connection returns.
- Read-aloud cannot be checked without the server; the child is told to read it aloud and go on.

Android app: chapters are fetched ahead, opened screens are saved, heard voice clips replay, new text uses the
phone's own voice, and results are queued. See the app's README.

Signing in for the first time needs the server.

## 2. A server that uses no outside AI service

With `OFFLINE_MODE=true` the web server reads textbooks, writes questions, listens and speaks using programs on
the same computer (or school network), and ignores any cloud AI keys.

**Limit:** sign-in and the database are Firebase. The server still needs a connection to Firebase. A school with
no internet at all would need the database and sign-in replaced; that has not been done (the Firebase emulators
used for testing are not meant for real data).

### What has to run

| Part | Folder / program | Port |
|---|---|---|
| Web server | this repository (`npm run build && npm start`) | 3000 |
| Speech (listen, speak) | `backend/speech` | 8002 |
| Textbook OCR | `backend/ocr` | 8001 |
| Text AI | [Ollama](https://ollama.com) with `qwen2.5:3b` | 11434 |

### Set up once (needs internet)

```bash
# Speech
cd backend/speech
pip install torch --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt -r requirements-setup.txt
python download_models.py            # add --include-hindi-voice after reading its licence

# OCR (the models download on the first job: run one while online, once per language)
cd ../ocr
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements.txt

# Text AI
ollama pull qwen2.5:3b
```

### Run

```bash
(cd backend/speech && uvicorn main:app --port 8002) &
(cd backend/ocr && HF_HUB_OFFLINE=1 uvicorn main:app --port 8001) &
ollama serve &
OFFLINE_MODE=true npm start
```

Without `OFFLINE_MODE`, setting `SPEECH_SERVICE_URL` makes the local speech service the last fallback when
Sarvam and Gemini cannot answer. `SPEECH_PROVIDER=local` uses it alone.

### How well it works

Measured on a 4-core CPU with no GPU, using computer-generated speech. **Test with children's voices before
relying on it**; expect lower accuracy than these figures.

| | Time | Words heard correctly |
|---|---|---|
| Telugu listening | about 3 s a sentence | high; a few look-alike words (పిల్లి) are misheard |
| Hindi listening | about 2 s | high |
| English listening | about 2 s | high |
| Narration | under 1 s | |

The local text AI is much slower than the cloud on a CPU and its questions are weaker: in one test a marked
answer was wrong and two questions repeated, so **a teacher should read them before children do**. A textbook can take
many minutes per chapter. Where it is too slow, the app falls back to text made from the chapter itself.

### Licences of the models

| Model | Licence |
|---|---|
| Telugu, Hindi listening (`vasista22/whisper-*-small`) | Apache-2.0 |
| English listening (`faster-whisper-small.en`) | MIT |
| Telugu voices (Piper `padmavathi`, `venkatesh`) | CC-BY-4.0: credit AI4Bharat IndicVoices |
| English voices (Piper `ljspeech`, `john`) | public domain |
| Hindi voice (Piper `rohan`) | IIT Madras Indic TTS licence, **not checked**; not downloaded unless asked for |
| Piper itself (`piper-tts`) | GPL-3.0; runs as a separate service |

Without a Hindi voice on the server, the browser or phone uses its own Hindi voice.
