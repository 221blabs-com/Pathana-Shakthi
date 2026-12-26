"""One-time setup, the only step that needs the internet.

    pip install -r requirements.txt -r requirements-setup.txt
    python download_models.py [--include-hindi-voice]
"""
import argparse
import os
import shutil
from pathlib import Path

from huggingface_hub import hf_hub_download, snapshot_download

from voices import STT_DIRS, STT_SOURCES, VOICES, voice_path


def get_voice(name: str, folder: Path) -> None:
    for suffix in (".onnx", ".onnx.json"):
        if (folder / f"{name}{suffix}").is_file():
            continue
        cached = hf_hub_download("rhasspy/piper-voices", voice_path(name) + suffix)
        shutil.copy(cached, folder / f"{name}{suffix}")


def get_listening_model(language: str, target: Path) -> None:
    if (target / "model.bin").is_file() and (target / "tokenizer.json").is_file():
        return
    source = STT_SOURCES[language]
    if not source["convert"]:
        snapshot_download(source["repo"], local_dir=str(target))
        return
    from ctranslate2.converters import TransformersConverter
    from transformers import WhisperTokenizerFast

    TransformersConverter(source["repo"]).convert(str(target), quantization="int8", force=True)
    # faster-whisper would otherwise try to download a tokenizer at run time.
    WhisperTokenizerFast.from_pretrained(source["repo"]).backend_tokenizer.save(str(target / "tokenizer.json"))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models-dir", default=os.environ.get("MODELS_DIR", str(Path(__file__).parent / "models")))
    parser.add_argument("--include-hindi-voice", action="store_true",
                        help="also download the Hindi voice (check its licence first)")
    args = parser.parse_args()
    models = Path(args.models_dir)
    voices = models / "voices"
    voices.mkdir(parents=True, exist_ok=True)

    for language, folder in STT_DIRS.items():
        print(f"listening model: {language} ({STT_SOURCES[language]['repo']}, {STT_SOURCES[language]['licence']})")
        get_listening_model(language, models / folder)
    for name, voice in VOICES.items():
        if voice.get("optional") and not args.include_hindi_voice:
            print(f"skipped voice: {name} ({voice['licence']}); add --include-hindi-voice to get it")
            continue
        print(f"voice: {name} ({voice['licence']})")
        get_voice(name, voices)
    print(f"Done. Models are in {models}. The service now runs with no internet connection.")


if __name__ == "__main__":
    main()
