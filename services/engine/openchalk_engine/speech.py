"""On-device speech for the live tutor.

TTS: Kokoro-82M (Apache-2.0) through kokoro-onnx. STT: Moonshine (MIT) through
its ONNX package. Both are optional: model files live in the models folder
(OPENCHALK_MODELS_DIR, default ./models). The engine never downloads them:
run `python -m openchalk_engine.get_models` once, or press "Download the voice"
in the Windows app, which fetches the packages too (voice_pack.py). Without them,
/health reports them off and the browser's speech is used.
"""

from __future__ import annotations

import base64
import io
import os
import re
import threading
import wave
from pathlib import Path

import numpy as np

MODELS = Path(os.environ.get("OPENCHALK_MODELS_DIR", Path(__file__).resolve().parent.parent / "models"))
KOKORO_MODEL = MODELS / "kokoro" / "kokoro-v1.0.onnx"
KOKORO_VOICES = MODELS / "kokoro" / "voices-v1.0.bin"
MOONSHINE_DIR = MODELS / "moonshine"


#: More threads than this only get in each other's way: on 28 cores the default
#: took 2.5 times as long as 4.
THREADS = max(1, min(4, (os.cpu_count() or 2) // 2))
#: Pieces of a lecture worked on at the same time.
TOGETHER = max(1, min(4, (os.cpu_count() or 2) // (2 * THREADS)))


def _session(path: Path, threads: int = THREADS):
    import onnxruntime

    options = onnxruntime.SessionOptions()
    options.intra_op_num_threads = threads
    # Waiting threads would otherwise keep a core busy.
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return onnxruntime.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


def word_timings(text: str, duration: float) -> list[dict]:
    """Spread the audio's duration over the words, weighting long words and
    pauses after punctuation. Good enough to cue the board pen."""
    words = text.split()
    if not words or duration <= 0:
        return []
    weights = []
    for w in words:
        core = re.sub(r"[^\w]", "", w)
        pause = 2.5 if re.search(r"[.!?]$", w) else 1.2 if re.search(r"[,;:]$", w) else 0
        weights.append(max(1, len(core)) + 1.5 + pause)
    total = sum(weights)
    out, t = [], 0.0
    for w, wt in zip(words, weights):
        span = duration * wt / total
        out.append({"word": w, "start": round(t, 3), "end": round(t + span, 3)})
        t += span
    return out


def to_wav_b64(samples: np.ndarray, rate: int) -> str:
    pcm = (np.clip(samples, -1, 1) * 32767).astype("<i2")
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(pcm.tobytes())
    return base64.b64encode(buf.getvalue()).decode()


def read_wav(data: bytes) -> tuple[np.ndarray, int]:
    with wave.open(io.BytesIO(data), "rb") as w:
        rate = w.getframerate()
        raw = w.readframes(w.getnframes())
        width = w.getsampwidth()
        channels = w.getnchannels()
    if width != 2:
        raise ValueError("Expected 16-bit WAV")
    audio = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768
    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1)
    return audio, rate


class Tts:
    def __init__(self) -> None:
        self._k = None
        self._loading = threading.Lock()

    @property
    def available(self) -> bool:
        if not (KOKORO_MODEL.exists() and KOKORO_VOICES.exists()):
            return False
        try:
            import kokoro_onnx  # noqa: F401
        except ImportError:
            return False
        return True

    def _engine(self):
        with self._loading:  # two sentences often arrive together
            if self._k is None:
                from kokoro_onnx import Kokoro

                threads = max(1, min(8, (os.cpu_count() or 2) // 2))
                self._k = Kokoro.from_session(_session(KOKORO_MODEL, threads), str(KOKORO_VOICES))
        return self._k

    def speak(self, text: str, voice: str = "af_heart", speed: float = 1.0) -> dict:
        samples, rate = self._engine().create(text, voice=voice, speed=speed, lang="en-us")
        return {"audio": to_wav_b64(np.asarray(samples), rate), "rate": rate, "words": word_timings(text, len(samples) / rate)}


class Stt:
    def __init__(self) -> None:
        self._m = None
        self._loading = threading.Lock()

    @property
    def available(self) -> bool:
        if not (MOONSHINE_DIR / "decoder_model_merged.onnx").exists():
            return False
        try:
            import moonshine_onnx  # noqa: F401
        except ImportError:
            return False
        return True

    def transcribe(self, audio: np.ndarray, rate: int) -> str:
        import moonshine_onnx

        if rate != 16000:
            # Linear resample to 16 kHz.
            n = int(len(audio) * 16000 / rate)
            audio = np.interp(np.linspace(0, len(audio) - 1, n), np.arange(len(audio)), audio).astype(np.float32)
        with self._loading:
            if self._m is None:
                m = moonshine_onnx.MoonshineOnnxModel(models_dir=str(MOONSHINE_DIR), model_name="moonshine/base")
                m.encoder = _session(MOONSHINE_DIR / "encoder_model.onnx")
                m.decoder = _session(MOONSHINE_DIR / "decoder_model_merged.onnx")
                self._m = m
        tokens = self._m.generate(audio[None, :])
        return moonshine_onnx.load_tokenizer().decode_batch(tokens)[0].strip()
