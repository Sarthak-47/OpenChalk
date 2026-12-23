import io
import json
import shutil
import subprocess
import wave
from itertools import pairwise

import numpy as np
import pytest
from fastapi.testclient import TestClient

from openchalk_engine import lecture, mathcheck
from openchalk_engine.main import app
from openchalk_engine.speech import read_wav, to_wav_b64, word_timings

client = TestClient(app, base_url="http://localhost:8765")


def test_health_reports_components():
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["sympy"] is True
    assert set(body) >= {"tts", "stt"}


def test_equivalent_algebra():
    assert mathcheck.equivalent("(x+1)^2", "x^2 + 2x + 1") is True
    assert mathcheck.equivalent("V/R", "V*R") is False
    assert mathcheck.equivalent("sin(x)^2 + cos(x)^2", "1") is True
    assert mathcheck.equivalent("I = V_s/(R_1+R_2)", "V_s/(R_2+R_1)") is True


def test_endpoint_and_unsafe_input():
    r = client.post("/math/equivalent", json={"a": "2*a*b", "b": "a*b*2"})
    assert r.json() == {"equivalent": True}
    for bad in ["__import__(os)", "x.real", "open('f')", "a[0]"]:
        assert client.post("/math/equivalent", json={"a": bad, "b": "1"}).status_code == 422


def test_speech_off_without_models():
    if not client.get("/health").json()["tts"]:
        assert client.post("/tts", json={"text": "hello"}).status_code == 503
    if not client.get("/health").json()["stt"]:
        assert client.post("/stt", content=b"x").status_code == 503


def test_word_timings_cover_the_audio():
    t = word_timings("Ohm's law, stated simply. Next.", 3.0)
    assert [w["word"] for w in t] == ["Ohm's", "law,", "stated", "simply.", "Next."]
    assert t[0]["start"] == 0 and abs(t[-1]["end"] - 3.0) < 1e-6
    assert all(a["end"] <= b["start"] + 1e-9 for a, b in pairwise(t))


def test_wav_round_trip():
    import base64

    import numpy as np

    wav = base64.b64decode(to_wav_b64(np.zeros(1600, dtype=np.float32), 16000))
    audio, rate = read_wav(wav)
    assert rate == 16000 and len(audio) == 1600


# ---------------- lecture recordings ----------------



def _speechy(seconds: float, gaps: list[float]) -> np.ndarray:
    """A tone with silent gaps at the given times, standing in for speech."""
    t = np.arange(int(seconds * lecture.RATE)) / lecture.RATE
    audio = 0.3 * np.sin(2 * np.pi * 220 * t).astype(np.float32)
    for g in gaps:
        a = int(g * lecture.RATE)
        audio[a : a + int(0.4 * lecture.RATE)] = 0
    return audio


def _wav(audio: np.ndarray, rate: int = lecture.RATE) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((audio * 32767).astype("<i2").tobytes())
    return buf.getvalue()


def test_cuts_land_in_quiet_moments():
    audio = _speechy(70, gaps=[18.5, 41.0, 61.5])
    cuts = lecture.split_points(audio)
    assert cuts[0] == 0 and cuts[-1] == len(audio)
    for c in cuts[1:-1]:
        assert np.abs(audio[c : c + 100]).max() == 0  # inside a gap


def test_passages_are_timestamped_and_skip_silence():
    audio = np.concatenate([_speechy(130, gaps=[]), np.zeros(30 * lecture.RATE, dtype=np.float32)])
    calls = []

    def fake(piece):
        calls.append(len(piece))
        return f"piece{len(calls)}"

    seen = []
    passages = lecture.transcribe_lecture(audio, fake, seen.append)
    assert passages[0]["locator"] == "at 0:00"
    assert passages[1]["locator"].startswith("at 1:")
    assert " ".join(p["text"] for p in passages).split() == [f"piece{i + 1}" for i in range(len(calls))]
    assert len(calls) == 7  # 130 s of sound in ~20 s pieces; the silent tail is skipped
    assert seen[-1] == 1.0


def test_decode_wav_resamples_without_ffmpeg():
    audio = _speechy(2, gaps=[])
    out = lecture.decode(_wav(audio[::2], 8000), "a.wav")
    assert abs(len(out) - len(audio)) < 10


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="FFmpeg not installed")
def test_decode_compressed_audio_with_ffmpeg(tmp_path, monkeypatch):
    monkeypatch.setattr(lecture, "TMP", tmp_path)
    src = tmp_path / "in.wav"
    src.write_bytes(_wav(_speechy(3, gaps=[])))
    mp3 = tmp_path / "in.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(src), str(mp3)], check=True)
    out = lecture.decode(mp3.read_bytes(), "talk.mp3")
    assert 2.8 * lecture.RATE < len(out) < 3.3 * lecture.RATE
    assert sorted(p.name for p in tmp_path.iterdir()) == ["in.mp3", "in.wav"]  # temp copy removed


def test_unreadable_recording_is_a_clear_error(tmp_path, monkeypatch):
    monkeypatch.setattr(lecture, "TMP", tmp_path)
    if not shutil.which("ffmpeg"):
        monkeypatch.setattr(lecture, "ffmpeg_path", lambda: None)
    with pytest.raises(lecture.AudioError):
        lecture.decode(b"not audio at all", "x.mp3")


def test_transcribe_needs_the_speech_model():
    if client.get("/health").json()["stt"]:
        pytest.skip("speech model installed")
    assert client.post("/transcribe?name=a.wav", content=b"RIFF").status_code == 503


def test_transcribe_endpoint_streams_progress_then_passages(monkeypatch):
    from openchalk_engine import main

    class FakeStt:
        available = True

        def transcribe(self, audio, rate):
            return "words"

    monkeypatch.setattr(main, "stt", FakeStt())
    r = client.post("/transcribe?name=lecture.wav", content=_wav(_speechy(45, gaps=[19.0])))
    events = [json.loads(line) for line in r.text.splitlines()]
    assert events[0]["type"] == "progress"
    assert events[-1]["type"] == "done"
    assert events[-1]["segments"][0]["locator"] == "at 0:00"
    assert events[-1]["seconds"] == 45.0
    bad = client.post("/transcribe?name=x.mp3", content=b"junk")
    assert [json.loads(x)["type"] for x in bad.text.splitlines()] == ["error"]


def test_equal_only_for_positive_numbers_is_not_called_equal():
    assert mathcheck.equivalent("sqrt(x^2)", "x") is None
    assert mathcheck.equivalent("log(x*y)", "log(x) + log(y)") is True
    assert mathcheck.equivalent("1/sqrt(L*C)", "1/(sqrt(L)*sqrt(C))") is True
