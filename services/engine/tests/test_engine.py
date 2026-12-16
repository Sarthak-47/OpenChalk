from itertools import pairwise

from fastapi.testclient import TestClient

from openchalk_engine import mathcheck
from openchalk_engine.main import app
from openchalk_engine.speech import read_wav, to_wav_b64, word_timings

client = TestClient(app)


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
