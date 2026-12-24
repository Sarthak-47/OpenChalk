"""The voice for the Windows app, fetched once when the student asks for it.

    python -m openchalk_engine.voice_pack <folder>

Everything comes from its makers' own sites and is listed in voice_pack.json
(made by apps/desktop/scripts/lock-voice.mjs), with the size and hash each file
must have. Two of the packages, phonemizer and eSpeak NG, are GPL-3.0, which is
one reason they are fetched and not shipped with the app.

Progress goes to stdout as JSON lines. Stopping half way loses nothing: the next
run carries on. The packages are only used once all of them are in place.
"""

from __future__ import annotations

import contextlib
import hashlib
import json
import os
import shutil
import sys
import time
import urllib.error
import urllib.request
import zipfile
from collections.abc import Callable
from pathlib import Path

LIST = Path(__file__).with_name("voice_pack.json")
RETRIES = 5


class PackError(RuntimeError):
    """Shown to the student as it is."""


def files(listing: Path = LIST) -> list[dict]:
    return json.loads(listing.read_text("utf8"))["files"]


def packages_id(entries: list[dict]) -> str:
    return hashlib.sha256("".join(sorted(e["sha256"] for e in entries if e["kind"] == "wheel")).encode()).hexdigest()


def _digest(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def ready(folder: Path, entries: list[dict] | None = None) -> bool:
    """Whether everything this version of the app needs is there."""
    entries = files() if entries is None else entries
    try:
        if (folder / "packages" / "id.txt").read_text("utf8") != packages_id(entries):
            return False
        return all((folder / e["to"]).stat().st_size == e["size"] for e in entries if e["kind"] == "model")
    except OSError:
        return False


def activate(folder: Path) -> bool:
    """Make the packages importable in this process."""
    if not ready(folder):
        return False
    packages = folder / "packages"
    # After the app's own packages, so nothing here can replace one of those.
    sys.path.append(str(packages))
    if sys.platform == "win32":
        import ctypes

        # Not every Windows has these, or has them new enough. Loaded once by full path, they serve everything after.
        for dll in ("msvcp140.dll", "msvcp140_1.dll"):
            with contextlib.suppress(OSError):
                ctypes.WinDLL(str(packages / dll))
    return True


def fetch(url: str, dest: Path, size: int, sha256: str, on_bytes: Callable[[int], None] = lambda _n: None) -> None:
    """Download to dest, carrying on from an earlier try. on_bytes gets how much of this file is there."""
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    failures = 0
    while True:
        have = part.stat().st_size if part.exists() else 0
        if have > size:
            part.unlink()
            have = 0
        if have < size:
            try:
                req = urllib.request.Request(url, headers={"Range": f"bytes={have}-"} if have else {})
                with urllib.request.urlopen(req, timeout=30) as res, part.open("ab" if res.status == 206 else "wb") as out:
                    have = out.tell()
                    while chunk := res.read(1 << 18):
                        out.write(chunk)
                        have += len(chunk)
                        failures = 0
                        on_bytes(have)
            except (urllib.error.URLError, OSError) as e:
                if isinstance(e, OSError) and e.errno == 28:
                    raise PackError("The disk is full. Free some space, then carry on.") from e
                have = part.stat().st_size if part.exists() else 0
            if have < size:
                failures += 1
                if failures >= RETRIES:
                    raise PackError("The download stopped. Check your internet connection, then carry on: what arrived is kept.")
                time.sleep(failures)
                continue
        if _digest(part) != sha256:
            part.unlink()
            raise PackError(f"{dest.name} did not arrive as it should, so it was thrown away. Try again.")
        part.replace(dest)
        on_bytes(size)
        return


def unpack(wheel: Path, into: Path, only: list[str] | None = None) -> None:
    """A wheel is a zip. With `only`, just those files, without their folders."""
    with zipfile.ZipFile(wheel) as z:
        if only is None:
            z.extractall(into)
            return
        for name in only:
            (into / Path(name).name).write_bytes(z.read(name))


def install(folder: Path, report: Callable[[dict], None], entries: list[dict] | None = None) -> None:
    entries = files() if entries is None else entries
    need_packages = not (folder / "packages" / "id.txt").exists() or (folder / "packages" / "id.txt").read_text("utf8") != packages_id(entries)
    todo = [
        e
        for e in entries
        if (need_packages if e["kind"] == "wheel" else not (folder / e["to"]).exists() or (folder / e["to"]).stat().st_size != e["size"])
    ]
    total = sum(e["size"] for e in todo)
    downloads = folder / "download"
    downloads.mkdir(parents=True, exist_ok=True)
    here = sum(f.stat().st_size for f in downloads.iterdir())
    # Unpacked, the packages take about three times their download.
    if shutil.disk_usage(folder).free < total - here + 3 * sum(e["size"] for e in todo if e["kind"] == "wheel"):
        raise PackError(f"The voice needs about {(total + 5e8) / 1e9:.1f} GB of free space on this disk.")

    done = 0
    last = 0.0

    def tell(n: int) -> None:
        nonlocal last
        if time.monotonic() - last > 0.2:
            last = time.monotonic()
            report({"status": "downloading", "fraction": round(0.98 * (done + n) / max(1, total), 4)})

    for e in todo:
        kept = downloads / e["url"].rsplit("/", 1)[1]
        if not (kept.exists() and kept.stat().st_size == e["size"] and _digest(kept) == e["sha256"]):
            fetch(e["url"], kept, e["size"], e["sha256"], tell)
        done += e["size"]
        if e["kind"] == "model":
            dest = folder / e["to"]
            dest.parent.mkdir(parents=True, exist_ok=True)
            kept.replace(dest)

    if need_packages:
        report({"status": "unpacking", "fraction": 0.98})
        fresh = folder / "packages.new"
        shutil.rmtree(fresh, ignore_errors=True)
        fresh.mkdir(parents=True)
        for e in entries:
            if e["kind"] == "wheel":
                unpack(downloads / e["url"].rsplit("/", 1)[1], fresh, e.get("only"))
        (fresh / "id.txt").write_text(packages_id(entries), "utf8")
        shutil.rmtree(folder / "packages", ignore_errors=True)
        os.replace(fresh, folder / "packages")
    shutil.rmtree(downloads, ignore_errors=True)
    report({"status": "done", "fraction": 1})


def main() -> int:
    def report(line: dict) -> None:
        print(json.dumps(line), flush=True)

    try:
        install(Path(sys.argv[1]), report)
    except PackError as e:
        report({"error": str(e)})
        return 1
    except OSError as e:
        report({"error": f"The voice could not be saved: {e.strerror or e}."})
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
