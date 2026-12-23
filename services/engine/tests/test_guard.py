import pytest
from fastapi.testclient import TestClient

from openchalk_engine.main import app

HERE = "http://localhost:8765"
client = TestClient(app, base_url=HERE)


@pytest.mark.parametrize("url", [HERE, "http://127.0.0.1:8765", "http://[::1]:8765"])
def test_answers_on_this_computer(url):
    assert TestClient(app, base_url=url).get("/health").status_code == 200


@pytest.mark.parametrize("host", ["evil.example", "localhost.evil.example", "evil.example:8765", "192.168.1.5:8765", ""])
def test_refuses_other_names(host):
    assert client.get("/health", headers={"host": host}).status_code == 403


@pytest.mark.parametrize("path", ["/transcribe", "/stt", "/tts", "/math/compute", "/math/equivalent"])
@pytest.mark.parametrize(
    "headers",
    [
        {"origin": "https://evil.example"},
        {"origin": "null"},
        {"origin": "http://localhost:5000"},
        {"sec-fetch-site": "cross-site"},
        {"sec-fetch-site": "same-site"},
    ],
)
def test_refuses_other_websites(path, headers):
    assert client.post(path, content=b"x", headers=headers).status_code == 403


def test_its_own_docs_page_still_works():
    headers = {"origin": HERE, "sec-fetch-site": "same-origin"}
    assert client.post("/math/equivalent", json={"a": "x+x", "b": "2x"}, headers=headers).json() == {"equivalent": True}


def test_a_container_name_can_be_allowed(monkeypatch):
    headers = {"host": "engine:8765"}
    assert client.get("/health", headers=headers).status_code == 403
    monkeypatch.setenv("OPENCHALK_ALLOWED_HOSTS", "engine")
    assert client.get("/health", headers=headers).status_code == 200
    assert client.post("/transcribe", headers={**headers, "origin": "https://evil.example"}).status_code == 403
