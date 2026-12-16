from fastapi.testclient import TestClient

from openchalk_voice.main import app

client = TestClient(app)


def test_health():
    assert client.get("/health").json() == {"status": "ok"}


def test_pipeline_lists_local_components():
    plan = client.get("/pipeline").json()
    assert plan["stt"] == "moonshine-streaming"
    assert plan["tts"] == "kokoro-82m"
