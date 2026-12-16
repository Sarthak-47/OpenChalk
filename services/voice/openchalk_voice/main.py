"""OpenChalk voice service.

Phase 2 adds the Pipecat pipeline here: Silero VAD + Smart Turn, Moonshine
speech-to-text, the tutor model, and Kokoro text-to-speech with word
timestamps that drive the whiteboard pen. For now it exposes health and the
pipeline plan so the web app can detect it.
"""

from fastapi import FastAPI

app = FastAPI(title="OpenChalk voice", version="0.1.0")

PIPELINE = {
    "vad": "silero",
    "turn_detection": "smart-turn-v3",
    "stt": "moonshine-streaming",
    "tts": "kokoro-82m",
    "board_sync": "word-timestamps",
}


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/pipeline")
def pipeline() -> dict[str, str]:
    return PIPELINE
