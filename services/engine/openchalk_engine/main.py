"""OpenChalk engine: a small local service the web app calls for

- SymPy checks of symbolic answers (/math/equivalent)
- on-device speech for the live tutor (/tts, /stt), when models are present

Run: uvicorn openchalk_engine.main:app --port 8765
"""

from __future__ import annotations

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel, Field

from . import mathcheck
from .speech import Stt, Tts, read_wav

app = FastAPI(title="OpenChalk engine", version="0.2.0")
tts = Tts()
stt = Stt()

VOICES = ["af_heart", "af_bella", "am_michael", "bf_emma", "bm_george"]


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "sympy": True, "tts": tts.available, "stt": stt.available}


class Pair(BaseModel):
    a: str = Field(max_length=mathcheck.MAX_LEN)
    b: str = Field(max_length=mathcheck.MAX_LEN)


@app.post("/math/equivalent")
def math_equivalent(p: Pair) -> dict:
    try:
        return {"equivalent": mathcheck.equivalent(p.a, p.b)}
    except mathcheck.UnsafeExpression as e:
        raise HTTPException(422, str(e)) from e
    except (SyntaxError, TypeError, ValueError):
        return {"equivalent": None}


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
    return {"text": stt.transcribe(audio, rate)}
