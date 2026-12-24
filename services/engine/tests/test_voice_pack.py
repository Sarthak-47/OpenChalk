import hashlib
import io
import re
import threading
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import pytest

from openchalk_engine import voice_pack as vp


def wheel(name: str) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr(f"{name}/__init__.py", "x = 1")
        z.writestr(f"{name}.data/data/{name}.dll", "dll")
    return buf.getvalue()


@pytest.fixture
def site():
    """Two packages and a model, on a server that drops the connection when told to."""
    content = {"/one.whl": wheel("one"), "/two.whl": wheel("two"), "/voice.onnx": bytes(range(256)) * 4000}
    state = {"drop": 0, "asked": []}

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            data = content[self.path]
            m = re.match(r"bytes=(\d+)-", self.headers.get("range", ""))
            start = int(m[1]) if m else 0
            state["asked"].append((self.path, start))
            self.send_response(206 if m else 200)
            self.send_header("content-length", str(len(data) - start))
            self.end_headers()
            if state["drop"]:
                state["drop"] -= 1
                self.wfile.write(data[start : start + (len(data) - start) // 2])
                return
            self.wfile.write(data[start:])

        def log_message(self, *_):
            pass

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    entries = [{"url": base + p, "size": len(d), "sha256": hashlib.sha256(d).hexdigest()} for p, d in content.items()]
    entries[0] |= {"kind": "wheel"}
    entries[1] |= {"kind": "wheel", "only": ["two.data/data/two.dll"]}
    entries[2] |= {"kind": "model", "to": "models/voice.onnx"}
    yield entries, state, content
    server.shutdown()


@pytest.fixture(autouse=True)
def no_waiting(monkeypatch):
    monkeypatch.setattr(vp.time, "sleep", lambda _s: None)


def test_installs_everything_and_then_has_nothing_to_do(site, tmp_path):
    entries, state, _ = site
    seen = []
    assert not vp.ready(tmp_path, entries)
    vp.install(tmp_path, seen.append, entries)
    assert vp.ready(tmp_path, entries)
    assert (tmp_path / "packages/one/__init__.py").exists() and (tmp_path / "packages/two.dll").exists()
    assert not (tmp_path / "packages/two").exists() and not (tmp_path / "download").exists()
    fractions = [s["fraction"] for s in seen]
    assert fractions == sorted(fractions) and seen[-1] == {"status": "done", "fraction": 1}
    state["asked"].clear()
    vp.install(tmp_path, seen.append, entries)
    assert state["asked"] == []


def test_carries_on_where_a_broken_download_stopped(site, tmp_path):
    entries, state, content = site
    vp.install(tmp_path, lambda _l: None, entries[:2])
    state["asked"].clear()
    state["drop"] = 2
    vp.install(tmp_path, lambda _l: None, entries)
    starts = [start for path, start in state["asked"] if path == "/voice.onnx"]
    assert len(starts) == 3 and 0 == starts[0] < starts[1] < starts[2]
    assert (tmp_path / "models/voice.onnx").read_bytes() == content["/voice.onnx"]


def test_gives_up_with_a_reason_and_keeps_what_came(site, tmp_path):
    entries, state, _ = site
    state["drop"] = 99
    gone = entries[2] | {"url": "http://127.0.0.1:9/voice.onnx"}
    with pytest.raises(vp.PackError, match="internet connection"):
        vp.install(tmp_path, lambda _l: None, [gone])
    assert not vp.ready(tmp_path, [gone])


def test_a_changed_file_is_refused(site, tmp_path):
    entries, _, _ = site
    bad = [entries[0] | {"sha256": "0" * 64}, *entries[1:]]
    with pytest.raises(vp.PackError, match="thrown away"):
        vp.install(tmp_path, lambda _l: None, bad)
    assert not (tmp_path / "packages").exists()


def test_a_new_list_fetches_only_the_packages_again(site, tmp_path):
    entries, state, _ = site
    vp.install(tmp_path, lambda _l: None, entries)
    state["asked"].clear()
    newer = [entries[0], entries[2]]
    assert not vp.ready(tmp_path, newer)
    vp.install(tmp_path, lambda _l: None, newer)
    assert [p for p, _ in state["asked"]] == ["/one.whl"] and vp.ready(tmp_path, newer)


def test_the_real_list_is_complete():
    entries = vp.files()
    assert {e["to"] for e in entries if e["kind"] == "model"} == {
        "models/kokoro/kokoro-v1.0.onnx", "models/kokoro/voices-v1.0.bin",
        "models/moonshine/encoder_model.onnx", "models/moonshine/decoder_model_merged.onnx",
    }
    assert all(e["url"].startswith("https://") and re.fullmatch(r"[0-9a-f]{64}", e["sha256"]) and e["size"] > 0 for e in entries)
