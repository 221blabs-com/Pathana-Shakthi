"""Which models the speech service uses, and under what licence."""

LANGUAGES = ("te", "hi", "en")

STT_DIRS = {"te": "stt-te", "hi": "stt-hi", "en": "stt-en"}

# Whisper models. The Telugu and Hindi ones are fine-tuned for those languages
# (Apache 2.0, converted to CTranslate2 during setup); general Whisper models
# of this size cannot follow Telugu at all.
STT_SOURCES = {
    "te": {"repo": "vasista22/whisper-telugu-small", "convert": True, "licence": "Apache-2.0"},
    "hi": {"repo": "vasista22/whisper-hindi-small", "convert": True, "licence": "Apache-2.0"},
    "en": {"repo": "Systran/faster-whisper-small.en", "convert": False, "licence": "MIT"},
}

# Piper voices, first choice first for each gender.
VOICES = {
    "te_IN-padmavathi-medium": {"language": "te", "gender": "female", "licence": "CC-BY-4.0 (AI4Bharat IndicVoices)"},
    "te_IN-venkatesh-medium": {"language": "te", "gender": "male", "licence": "CC-BY-4.0 (AI4Bharat IndicVoices)"},
    "en_US-ljspeech-medium": {"language": "en", "gender": "female", "licence": "public domain (LJ Speech)"},
    "en_US-john-medium": {"language": "en", "gender": "male", "licence": "public domain (LibriVox)"},
    # Not downloaded unless asked for: its dataset is under IIT Madras's own
    # licence, which has not been checked for use in a product.
    "hi_IN-rohan-medium": {"language": "hi", "gender": "male",
                           "licence": "IIT Madras Indic TTS licence: read it before using", "optional": True},
}


def voice_path(name: str) -> str:
    """Path of a voice inside the rhasspy/piper-voices repository."""
    region, speaker, quality = name.split("-")
    return f"{region.split('_')[0]}/{region}/{speaker}/{quality}/{name}"


def pick_voice(installed: list, language: str, gender: str):
    """The installed voice for a language: the asked gender if there is one."""
    usable = [n for n, v in VOICES.items() if v["language"] == language and n in installed]
    for name in usable:
        if VOICES[name]["gender"] == gender:
            return name
    return usable[0] if usable else None
