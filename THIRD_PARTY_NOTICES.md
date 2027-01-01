# Third-party notices

OpenChalk is Apache-2.0. These parts are other people's work and keep their own licenses.

## Included in this repository

| What | License |
|---|---|
| Kalam font (`apps/web/src/app/fonts`) | SIL Open Font License 1.1 |
| Schibsted Grotesk font (`apps/web/src/app/fonts`) | SIL Open Font License 1.1 |
| KaTeX Typewriter font (`apps/web/src/app/fonts`) | MIT, © Khan Academy and other contributors |

The full license of Kalam and Schibsted Grotesk is in `apps/web/src/app/fonts/OFL.txt`.

## Installed or downloaded when you set it up

| What | Used for | License |
|---|---|---|
| Next.js, React, KaTeX, Rough.js, marked, mathjs, ts-fsrs, JSZip, fzstd and others | The app | See `package.json` and each package |
| SymPy, NumPy, FastAPI | Checked maths | BSD, BSD, MIT |
| Kokoro-82M, kokoro-onnx | Speaking (optional) | Apache-2.0, MIT |
| Moonshine, useful-moonshine-onnx | Listening (optional) | MIT |
| ONNX Runtime, tokenizers | Running the voice (optional) | MIT, Apache-2.0 |
| phonemizer, eSpeak NG | Pronunciation for Kokoro (optional) | **GPL-3.0** |
| SQLite WASM | The website's library | Public domain, Apache-2.0 |
| Pyodide, Python | The Code pages, and the website's checked maths | MPL-2.0, PSF License 2.0 (`apps/web/public/code/PYTHON-LICENSE.txt`) |
| FFmpeg, or PyAV with FFmpeg inside it | Reading recordings (optional) | LGPL or GPL, depending on the build; PyAV itself is BSD |
| Microsoft Visual C++ runtime | The voice in the Windows app | Microsoft Software License Terms |

## Inside the Windows app

| What | License |
|---|---|
| Electron, Chromium | MIT, BSD and others: see `LICENSES.chromium.html` in the app's folder |
| Python (python-build-standalone) | PSF License 2.0; its parts are listed in `resources/python` |
| SymPy, mpmath, NumPy, FastAPI, Starlette, Pydantic, Uvicorn and what they need | BSD, MIT and similar: each license is in `resources/python/Lib/site-packages` |
| The npm packages above | All in `resources/web/apps/web/LICENSES.txt`. The website has the same list at `/licenses.txt` |

The Windows app does not include the voice models, phonemizer or eSpeak NG. When a student presses "Download the voice", the app fetches them from their makers' own sites; the exact files are listed in `services/engine/openchalk_engine/voice_pack.json`.

phonemizer and eSpeak NG come in with the engine's optional `[voice]` extra. They are not part of this repository, but anyone who gives out a ready-made package with the voice included has to follow the GPL for them.
