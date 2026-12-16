"""Download the local voice models into the models folder (about 570 MB).

    python -m openchalk_engine.get_models

Kokoro-82M (Apache-2.0) for speaking, from the kokoro-onnx releases, and
Moonshine base (MIT) for listening and transcribing recordings, from
Hugging Face. The engine itself never downloads anything; this runs only
when you ask for it. Files already present are skipped.
"""

from __future__ import annotations

import sys
import urllib.request
from pathlib import Path

from .speech import KOKORO_MODEL, KOKORO_VOICES, MOONSHINE_DIR

KOKORO = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"
MOONSHINE = "https://huggingface.co/UsefulSensors/moonshine/resolve/main/onnx/merged/base/float"

FILES: list[tuple[str, Path]] = [
    (f"{KOKORO}/kokoro-v1.0.onnx", KOKORO_MODEL),
    (f"{KOKORO}/voices-v1.0.bin", KOKORO_VOICES),
    (f"{MOONSHINE}/encoder_model.onnx", MOONSHINE_DIR / "encoder_model.onnx"),
    (f"{MOONSHINE}/decoder_model_merged.onnx", MOONSHINE_DIR / "decoder_model_merged.onnx"),
]


def download(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(url, timeout=60) as res, part.open("wb") as out:
        total = int(res.headers.get("content-length") or 0)
        done = 0
        while chunk := res.read(1 << 20):
            out.write(chunk)
            done += len(chunk)
            if total:
                print(f"\r  {dest.name}: {done * 100 // total}% of {total >> 20} MB", end="", flush=True)
    part.replace(dest)
    print()


def main() -> int:
    for url, dest in FILES:
        if dest.exists() and dest.stat().st_size > 0:
            print(f"  {dest.name}: already there")
            continue
        download(url, dest)
    print(f"Done. Models are in {KOKORO_MODEL.parent.parent}. Restart the engine to use them.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
