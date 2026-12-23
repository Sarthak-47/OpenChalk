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
| Next.js, React, KaTeX, Rough.js, marked, mathjs, ts-fsrs and others | The app | See `package.json` and each package |
| SymPy, NumPy, FastAPI | Checked maths | BSD, BSD, MIT |
| Kokoro-82M, kokoro-onnx | Speaking (optional) | Apache-2.0, MIT |
| Moonshine | Listening (optional) | MIT |
| phonemizer, eSpeak NG | Pronunciation for Kokoro (optional) | **GPL-3.0** |
| FFmpeg | Reading recordings (optional) | LGPL or GPL, depending on the build |

phonemizer and eSpeak NG come in with the engine's optional `[voice]` extra. They are not part of this repository, but anyone who gives out a ready-made package with the voice included has to follow the GPL for them.
