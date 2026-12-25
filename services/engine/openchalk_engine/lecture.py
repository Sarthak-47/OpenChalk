"""Lecture recordings as study sources: decode any audio or video, cut it at
quiet moments, transcribe each piece on this computer, and group the text
into timestamped passages.

Decoding uses FFmpeg when it is installed (OPENCHALK_FFMPEG or on PATH), else
PyAV, which the Windows app downloads with the voice; plain 16-bit WAV needs
nothing extra. Temporary files go in the engine's own
folder (OPENCHALK_TMP_DIR, default ./.tmp) and are deleted straight away.
"""

from __future__ import annotations

import io
import os
import shutil
import subprocess
import uuid
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from itertools import pairwise
from pathlib import Path

import numpy as np

from .speech import read_wav

RATE = 16000
PIECE_SECONDS = 20  # what the speech model handles well in one go
PASSAGE_SECONDS = 60  # how much text goes in one study passage
TMP = Path(os.environ.get("OPENCHALK_TMP_DIR", Path(__file__).resolve().parent.parent / ".tmp"))


class AudioError(ValueError):
    """A recording we cannot read; the message is shown to the student."""


def ffmpeg_path() -> str | None:
    return os.environ.get("OPENCHALK_FFMPEG") or shutil.which("ffmpeg")


def decode(data: bytes, filename: str = "") -> np.ndarray:
    """Any audio or video file → mono float32 samples at 16 kHz."""
    if data[:4] == b"RIFF":
        try:
            audio, rate = read_wav(data)
            return resample(audio, rate)
        except (ValueError, EOFError):
            pass  # not 16-bit PCM: let FFmpeg try
    ffmpeg = ffmpeg_path()
    if not ffmpeg:
        if (audio := decode_av(data)) is not None:
            return audio
        raise AudioError(
            "To read this kind of file, install FFmpeg (ffmpeg.org) and restart the engine, "
            "or convert the recording to WAV first."
        )
    TMP.mkdir(parents=True, exist_ok=True)
    suffix = Path(filename).suffix.lower()[:8] or ".bin"
    path = TMP / f"{uuid.uuid4().hex}{suffix}"
    path.write_bytes(data)
    try:
        out = subprocess.run(
            [
                ffmpeg,
                "-nostdin",
                "-v",
                "error",
                "-i",
                str(path),
                "-vn",
                "-ac",
                "1",
                "-ar",
                str(RATE),
                "-f",
                "s16le",
                "-",
            ],
            capture_output=True,
            timeout=1800,
            check=False,
        )
    finally:
        path.unlink(missing_ok=True)
    if out.returncode != 0 or not out.stdout:
        detail = out.stderr.decode(errors="replace").strip().splitlines()[-1:] or ["no audio track"]
        raise AudioError(f"Could not read the audio in this file ({detail[0][:160]}).")
    return np.frombuffer(out.stdout, dtype="<i2").astype(np.float32) / 32768


def decode_av(data: bytes) -> np.ndarray | None:
    """The same through PyAV, FFmpeg as a Python package. None when it is not installed."""
    try:
        import av
    except ImportError:
        return None
    pieces = []
    try:
        with av.open(io.BytesIO(data)) as file:
            if not file.streams.audio:
                raise AudioError("Could not read the audio in this file (no audio track).")
            to_mono = av.AudioResampler(format="s16", layout="mono", rate=RATE)
            for packet in file.demux(audio=0):
                try:
                    frames = packet.decode()
                except av.InvalidDataError:
                    continue  # a damaged moment in the recording
                pieces += [f.to_ndarray()[0] for frame in frames for f in to_mono.resample(frame)]
            pieces += [f.to_ndarray()[0] for f in to_mono.resample(None)]
    except av.FFmpegError as e:
        raise AudioError(f"Could not read the audio in this file ({e.strerror}).") from e
    if not pieces:
        raise AudioError("Could not read the audio in this file (no sound in it).")
    return np.concatenate(pieces).astype(np.float32) / 32768


def resample(audio: np.ndarray, rate: int) -> np.ndarray:
    if rate == RATE:
        return audio.astype(np.float32)
    n = int(len(audio) * RATE / rate)
    return np.interp(np.linspace(0, len(audio) - 1, n), np.arange(len(audio)), audio).astype(np.float32)


def split_points(audio: np.ndarray, piece: float = PIECE_SECONDS, search: float = 3.0) -> list[int]:
    """Sample offsets that cut the audio into pieces of about `piece` seconds,
    each cut moved to the quietest 30 ms within `search` seconds, so words are
    not cut in half."""
    frame = int(0.03 * RATE)
    n_frames = len(audio) // frame
    if n_frames == 0:
        return [0, len(audio)]
    energy = np.sqrt(np.mean(audio[: n_frames * frame].reshape(n_frames, frame) ** 2, axis=1))
    cuts = [0]
    target = piece * RATE
    while len(audio) - cuts[-1] > (piece + search) * RATE:
        lo = int((cuts[-1] + target - search * RATE) // frame)
        hi = int((cuts[-1] + target + search * RATE) // frame)
        window = energy[lo:hi]
        # Among equally quiet frames, prefer the one nearest the target length.
        nearness = np.abs(np.arange(len(window)) - len(window) / 2) / max(1, len(window))
        best = lo + int(np.argmin(window + 1e-4 * nearness))
        cuts.append(best * frame)
    cuts.append(len(audio))
    return cuts


def fmt_time(seconds: float) -> str:
    s = int(seconds)
    return f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" if s >= 3600 else f"{s // 60}:{s % 60:02d}"


def transcribe_lecture(
    audio: np.ndarray,
    transcribe: Callable[[np.ndarray], str],
    on_progress: Callable[[float], None] = lambda _f: None,
    together: int = 1,
) -> list[dict]:
    """Transcribe in pieces, a few at a time, and group the text into passages of
    about a minute, each labelled with where it starts ("at 12:30")."""
    cuts = split_points(audio)
    passages: list[dict] = []
    words: list[str] = []
    start = 0.0

    def read(span: tuple[int, int]) -> str:
        piece = audio[span[0] : span[1]]
        loud = len(piece) > RATE // 2 and float(np.sqrt(np.mean(piece**2))) > 0.003
        return transcribe(piece).strip() if loud else ""  # skip silence

    spans = list(pairwise(cuts))
    with ThreadPoolExecutor(together) as pool:
        for (a, b), text in zip(spans, pool.map(read, spans), strict=True):
            if text:
                if not words:
                    start = a / RATE
                words.append(text)
            if words and (b - start * RATE) / RATE >= PASSAGE_SECONDS:
                passages.append({"locator": f"at {fmt_time(start)}", "text": " ".join(words)})
                words = []
            on_progress(b / max(1, len(audio)))
    if words:
        passages.append({"locator": f"at {fmt_time(start)}", "text": " ".join(words)})
    return passages
