"""Local speech service: read-aloud listening and narration with no outside API.

Listening is Whisper run by faster-whisper (CTranslate2); narration is Piper.
Models are read from MODELS_DIR (see download_models.py); nothing is fetched
while the service runs.
"""
import base64
import io
import os
import threading
import wave
from pathlib import Path

os.environ.setdefault("HF_HUB_OFFLINE", "1")

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field

from voices import LANGUAGES, STT_DIRS, pick_voice

MODELS_DIR = Path(os.environ.get("MODELS_DIR", Path(__file__).parent / "models"))
CPU_THREADS = int(os.environ.get("SPEECH_CPU_THREADS", "4"))
BEAM_SIZE = int(os.environ.get("SPEECH_BEAM_SIZE", "3"))
MAX_AUDIO_BYTES = 10 * 1024 * 1024

app = FastAPI(title="Pathana Shakthi speech")
_load_lock = threading.Lock()
_stt: dict = {}
_tts: dict = {}


def stt_ready(language: str) -> bool:
    return (MODELS_DIR / STT_DIRS[language] / "model.bin").is_file()


def installed_voices() -> list:
    folder = MODELS_DIR / "voices"
    return sorted(p.stem for p in folder.glob("*.onnx") if Path(f"{p}.json").is_file())


def stt_model(language: str):
    with _load_lock:
        if language not in _stt:
            from faster_whisper import WhisperModel

            _stt[language] = (
                WhisperModel(str(MODELS_DIR / STT_DIRS[language]), device="cpu", compute_type="int8",
                             cpu_threads=CPU_THREADS, local_files_only=True),
                threading.Lock(),
            )
        return _stt[language]


def tts_voice(name: str):
    with _load_lock:
        if name not in _tts:
            from piper import PiperVoice

            _tts[name] = (PiperVoice.load(str(MODELS_DIR / "voices" / f"{name}.onnx")), threading.Lock())
        return _tts[name]


class Listen(BaseModel):
    audioBase64: str
    language: str


class Speak(BaseModel):
    text: str = Field(min_length=1, max_length=2500)
    language: str
    gender: str = "female"
    pace: float = 1.0


def check_language(language: str) -> None:
    if language not in LANGUAGES:
        raise HTTPException(400, "language must be te, hi or en")


@app.get("/health")
def health():
    voices = installed_voices()
    return {
        "ok": True,
        "listening": [lang for lang in LANGUAGES if stt_ready(lang)],
        "narration": [lang for lang in LANGUAGES if pick_voice(voices, lang, "female")],
        "voices": voices,
    }


@app.post("/transcribe")
def transcribe(body: Listen):
    check_language(body.language)
    if not stt_ready(body.language):
        raise HTTPException(503, f"No listening model installed for {body.language}")
    try:
        audio = base64.b64decode(body.audioBase64, validate=True)
    except ValueError:
        raise HTTPException(400, "audioBase64 is not valid base64")
    if not audio or len(audio) > MAX_AUDIO_BYTES:
        raise HTTPException(400, "The recording is empty or too large")
    model, lock = stt_model(body.language)
    try:
        with lock:
            # vad_filter: Whisper invents sentences when given silence.
            segments, _ = model.transcribe(
                io.BytesIO(audio), language=body.language, beam_size=BEAM_SIZE, vad_filter=True,
                condition_on_previous_text=False, without_timestamps=True,
            )
            transcript = " ".join(segment.text.strip() for segment in segments).strip()
    except Exception as error:  # an unreadable recording, not a server fault
        print(f"[speech] could not read a recording: {error}", flush=True)
        raise HTTPException(400, "Could not read the recording")
    return {"transcript": transcript}


@app.post("/synthesize")
def synthesize(body: Speak):
    check_language(body.language)
    name = pick_voice(installed_voices(), body.language, body.gender)
    if not name:
        raise HTTPException(503, f"No voice installed for {body.language}")
    from piper import SynthesisConfig

    voice, lock = tts_voice(name)
    pace = min(2.0, max(0.5, body.pace))
    out = io.BytesIO()
    with lock, wave.open(out, "wb") as wav:
        voice.synthesize_wav(body.text, wav, syn_config=SynthesisConfig(length_scale=1.0 / pace))
    return {"audioBase64": base64.b64encode(out.getvalue()).decode("ascii"), "voice": name}
