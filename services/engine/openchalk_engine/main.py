"""OpenChalk engine: a small local service the web app calls for

- SymPy checks of symbolic answers (/math/equivalent)
- exact working for matrices, calculus, statistics and ML (/math/compute)
- on-device speech for the live tutor (/tts, /stt), when models are present
- lecture recordings as study sources (/transcribe), with the same speech model

Run: uvicorn openchalk_engine.main:app --port 8765
"""

from __future__ import annotations

import json
import queue
import threading
from typing import Annotated

from fastapi import FastAPI, HTTPException, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import compute, mathcheck
from .guard import LocalOnly
from .lecture import RATE, AudioError, decode, transcribe_lecture
from .speech import TOGETHER, Stt, Tts, read_wav
from .worker import TooSlow, Worker

app = FastAPI(title="OpenChalk engine", version="1.0.0")
app.add_middleware(LocalOnly)
tts = Tts()
stt = Stt()
worker = Worker()

VOICES = ["af_heart", "af_bella", "am_michael", "bf_emma", "bm_george"]


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "sympy": True, "compute": True, "tts": tts.available, "stt": stt.available}


class Pair(BaseModel):
    a: str = Field(max_length=mathcheck.MAX_LEN)
    b: str = Field(max_length=mathcheck.MAX_LEN)


@app.post("/math/equivalent")
def math_equivalent(p: Pair) -> dict:
    try:
        return {"equivalent": worker.call("equivalent", p.a, p.b, timeout=4)}
    except mathcheck.UnsafeExpression as e:
        raise HTTPException(422, str(e)) from e
    except (TooSlow, ValueError):
        return {"equivalent": None}


class Steps(BaseModel):
    steps: list[Annotated[str, Field(max_length=2000)]] = Field(min_length=1, max_length=compute.MAX_STEPS)


@app.post("/math/compute")
def math_compute(p: Steps) -> dict:
    """Work out each step exactly; names set in one step can be used in the next."""
    try:
        return {"results": worker.call("compute", p.steps)}
    except TooSlow as e:
        return {"results": [{"ok": False, "error": str(e)} for _ in p.steps]}


class SpeakIn(BaseModel):
    text: str = Field(min_length=1, max_length=1000)
    voice: str = "af_heart"
    speed: float = Field(1.0, ge=0.5, le=2.0)


@app.get("/voices")
def voices() -> dict:
    return {"voices": VOICES if tts.available else []}


@app.post("/tts")
def speak(body: SpeakIn) -> dict:
    if not tts.available:
        raise HTTPException(503, "Local voice is not installed.")
    voice = body.voice if body.voice in VOICES else "af_heart"
    return tts.speak(body.text, voice, body.speed)


@app.post("/stt")
async def transcribe(req: Request) -> dict:
    if not stt.available:
        raise HTTPException(503, "Local speech recognition is not installed.")
    data = await req.body()
    if len(data) > 20 * 1024 * 1024:
        raise HTTPException(413, "Audio too long.")
    try:
        audio, rate = read_wav(data)
    except Exception as e:  # any bad upload is a 400
        raise HTTPException(400, "Send 16-bit WAV audio.") from e
    return {"text": await run_in_threadpool(stt.transcribe, audio, rate)}


MAX_RECORDING = 500 * 1024 * 1024


@app.post("/transcribe")
async def transcribe_recording(req: Request, name: str = "") -> StreamingResponse:
    """Transcribe a lecture recording (any audio or video file). Streams NDJSON:
    {"type": "progress", "fraction": 0.4} lines, then {"type": "done",
    "segments": [{"locator": "at 1:00", "text": ...}], "seconds": ...} or
    {"type": "error", "error": ...}."""
    if not stt.available:
        raise HTTPException(503, "Local speech recognition is not installed.")
    data = await req.body()
    if len(data) > MAX_RECORDING:
        raise HTTPException(413, "Recording is larger than 500 MB.")
    events: queue.Queue = queue.Queue()

    def work() -> None:
        try:
            audio = decode(data, name)
            passages = transcribe_lecture(
                audio,
                lambda piece: stt.transcribe(piece, RATE),
                lambda f: events.put({"type": "progress", "fraction": round(f, 3)}),
                TOGETHER,
            )
            events.put({"type": "done", "segments": passages, "seconds": round(len(audio) / RATE, 1)})
        except AudioError as e:
            events.put({"type": "error", "error": str(e)})
        except Exception as e:  # noqa: BLE001 - any model failure is reported, not raised
            events.put({"type": "error", "error": f"Transcription failed: {e}"})

    threading.Thread(target=work, daemon=True).start()

    def stream():
        while True:
            ev = events.get()
            yield json.dumps(ev) + "\n"
            if ev["type"] != "progress":
                return

    return StreamingResponse(stream(), media_type="application/x-ndjson")
