"""Runs SymPy in a separate process that can be stopped. Some expressions take
forever, and a thread cannot be interrupted; a process can."""

from __future__ import annotations

import multiprocessing as mp
import threading

from . import compute, mathcheck

JOBS = {"compute": compute.run_steps, "equivalent": mathcheck.equivalent}


def _serve(conn) -> None:
    try:  # Linux and macOS: also cap memory.
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (2 * 1024**3, 2 * 1024**3))
    except (ImportError, ValueError, OSError):
        pass
    while True:
        try:
            job, args = conn.recv()
        except (EOFError, KeyboardInterrupt):
            return
        try:
            conn.send(("ok", JOBS[job](*args)))
        except mathcheck.UnsafeExpression as e:
            conn.send(("unsafe", str(e)))
        except Exception as e:  # noqa: BLE001 - reported to the caller
            conn.send(("error", type(e).__name__))


class TooSlow(RuntimeError):
    pass


class Worker:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._proc = None
        self._conn = None

    def _start(self) -> None:
        ctx = mp.get_context("spawn")
        self._conn, child = ctx.Pipe()
        self._proc = ctx.Process(target=_serve, args=(child,), daemon=True)
        self._proc.start()
        child.close()

    def stop(self) -> None:
        if self._proc is not None:
            self._proc.kill()
            self._proc.join()
            self._conn.close()
        self._proc = self._conn = None

    def call(self, job: str, *args, timeout: float = 15.0):
        with self._lock:
            fresh = self._proc is None or not self._proc.is_alive()
            if fresh:
                self.stop()
                self._start()
            try:
                self._conn.send((job, args))
                # A new process first has to load SymPy.
                if not self._conn.poll(timeout + (20 if fresh else 0)):
                    self.stop()
                    raise TooSlow("This took too long to work out.")
                kind, value = self._conn.recv()
            except (EOFError, BrokenPipeError, ConnectionResetError) as e:
                self.stop()
                raise TooSlow("This needed too much memory.") from e
        if kind == "ok":
            return value
        if kind == "unsafe":
            raise mathcheck.UnsafeExpression(value)
        raise ValueError(value)
