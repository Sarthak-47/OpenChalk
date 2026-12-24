"""Starts the OpenChalk engine for the desktop app.

- answers only requests that carry this launch's secret
- stops when the app stops, even if the app is killed
- on Windows, a job object takes the SymPy worker process down with it
"""

import hmac
import json
import os
import socket
import sys
import threading


def _kernel32():
    import ctypes
    from ctypes import wintypes

    k = ctypes.WinDLL("kernel32", use_last_error=True)
    k.CreateJobObjectW.restype = wintypes.HANDLE
    k.CreateJobObjectW.argtypes = [ctypes.c_void_p, wintypes.LPCWSTR]
    k.SetInformationJobObject.argtypes = [wintypes.HANDLE, ctypes.c_int, ctypes.c_void_p, wintypes.DWORD]
    k.AssignProcessToJobObject.argtypes = [wintypes.HANDLE, wintypes.HANDLE]
    k.GetCurrentProcess.restype = wintypes.HANDLE
    k.OpenProcess.restype = wintypes.HANDLE
    k.OpenProcess.argtypes = [wintypes.DWORD, wintypes.BOOL, wintypes.DWORD]
    k.WaitForSingleObject.argtypes = [wintypes.HANDLE, wintypes.DWORD]
    return ctypes, wintypes, k


def tie_children(memory: int) -> object:
    """Windows ends every process in the job when the last handle to it closes, which is when this process ends."""
    ctypes, w, k = _kernel32()

    class Basic(ctypes.Structure):
        _fields_ = [("t1", ctypes.c_int64), ("t2", ctypes.c_int64), ("LimitFlags", w.DWORD), ("a", ctypes.c_size_t),
                    ("b", ctypes.c_size_t), ("c", w.DWORD), ("d", ctypes.c_size_t), ("e", w.DWORD), ("f", w.DWORD)]

    class Extended(ctypes.Structure):
        _fields_ = [("Basic", Basic), ("Io", ctypes.c_uint64 * 6), ("ProcessMemoryLimit", ctypes.c_size_t),
                    ("JobMemoryLimit", ctypes.c_size_t), ("p", ctypes.c_size_t), ("q", ctypes.c_size_t)]

    info = Extended()
    info.Basic.LimitFlags = 0x2000 | 0x200  # kill on close, job memory
    info.JobMemoryLimit = memory
    job = k.CreateJobObjectW(None, None)
    if not (job and k.SetInformationJobObject(job, 9, ctypes.byref(info), ctypes.sizeof(info)) and k.AssignProcessToJobObject(job, k.GetCurrentProcess())):
        print("no job object:", ctypes.get_last_error(), file=sys.stderr)
    return job


def follow(parent: int) -> None:
    """Exit when the app does."""
    if sys.platform == "win32":
        _, _, k = _kernel32()
        handle = k.OpenProcess(0x00100000, False, parent)
        if handle:
            k.WaitForSingleObject(handle, 0xFFFFFFFF)
    else:
        import time

        while os.getppid() == parent:
            time.sleep(1)
    os._exit(0)


class LaunchSecret:
    def __init__(self, app, header: str, secret: str) -> None:
        self.app, self.header, self.secret = app, header.encode(), secret.encode()

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "http" and not hmac.compare_digest(dict(scope["headers"]).get(self.header, b""), self.secret):
            await send({"type": "http.response.start", "status": 403, "headers": []})
            await send({"type": "http.response.body", "body": b""})
            return
        await self.app(scope, receive, send)


def main() -> None:
    cfg = json.loads(sys.stdin.readline())
    from pathlib import Path

    from openchalk_engine import voice_pack

    voice = bool(cfg.get("voice")) and voice_pack.activate(Path(cfg["voice"]))
    # 2 GB is the cap worker.py sets on Linux; the voice and a long lecture need room beside that.
    job = tie_children((6 if voice else 2) * 1024**3) if sys.platform == "win32" else None
    threading.Thread(target=follow, args=(cfg["parent"],), daemon=True).start()

    import uvicorn
    from openchalk_engine.main import app, worker

    sock = socket.socket()
    sock.bind(("127.0.0.1", cfg.get("port") or 0))
    print(json.dumps({"port": sock.getsockname()[1]}), flush=True)
    # Load SymPy now, so the first check is quick.
    threading.Thread(target=lambda: worker.call("equivalent", "x", "x"), daemon=True).start()
    guarded = LaunchSecret(app, cfg["header"], cfg["secret"])
    uvicorn.Server(uvicorn.Config(guarded, log_level="warning", access_log=False)).run(sockets=[sock])
    del job


if __name__ == "__main__":
    main()
