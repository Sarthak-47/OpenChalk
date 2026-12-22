# OpenChalk

**A free, open-source AI tutor that talks and draws.** Upload your notes, slides and past papers; get cited notes, spaced-repetition flashcards, quizzes, and a live voice tutor that explains on a chalkboard while it speaks. Built for engineering students first.

- **Free forever.** No accounts, ads, limits or payments.
- **Local or bring your own key.** Runs on Ollama or LM Studio on your machine, or on your own Groq, Gemini, OpenRouter, OpenAI or Anthropic key.
- **Teaches, doesn't answer.** The tutor makes you try first, then gives a hint, then a partial step, and only then the solution.
- **Checks its own maths.** Every number in a worked solution is re-computed with units, and symbolic answers are checked with SymPy.

> Status: early development. Phases 1, 2 and 4 are built, and most of 3; see [docs/FEATURES.md](docs/FEATURES.md) for the full plan.
>
> New here? Open the app and click **Try a demo set**: a ready-made DC circuits set where every tool works.

## What it does

Open the app and you see **today's board**: one short list of what to do across all your subjects, most urgent exam first. Open a subject and its **Today** page gives you one clear next step, what you know topic by topic, and everything else grouped as Material, Learn, Practise and Exam.

| | |
|---|---|
| **Study sets** | Add PDFs (scanned ones too, read by a vision model), slides with speaker notes, Word files, photos, pasted text, web pages and PDF links, YouTube captions, and lecture recordings (audio or video, transcribed on your computer). Or record the lecture in the app: it is saved every few seconds, so a crash does not lose it. |
| **Cited notes and mind map** | Three depths (just what I missed, standard, exam cram). Every claim links to a quote, and each quote is checked against your file. The mind map puts the whole subject on one board, cited the same way. |
| **Flashcards** | FSRS scheduling, mastery levels, small suggested batches you keep or skip, derivation cards. **Picture cards**: cover the labels on a diagram and recall them one at a time. Import from Anki, Quizlet, CSV or JSON; export to Anki, CSV or JSON. |
| **Quizzes** | Multiple choice and fill in the blank. You rate your confidence first, so the Progress page can show calibration. Misses become cards. |
| **Tutor** | Text tutor grounded in your material, with lessons (worked example, then faded example, then you alone) and explanations at several levels. |
| **Live tutor** | Voice tutor with a chalk pen that writes and draws in sync with its words: equations, circuits, free-body diagrams, beams, block diagrams and plots. Interrupt any time with Space or by speaking. Pick up the chalk yourself: circle or underline what you do not follow, or write your answer on the board, and the tutor reads it. |
| **Teach it back** | Explain a topic to Dev, a classmate who missed the lecture and asks about whatever was vague. Then see which points were clear, missing or wrong, checked against your material. Gaps become flashcards. |
| **Solve** | Type or photograph a problem. Givens first, then a key-idea hint, then one step at a time. Your answer is checked with units. **Find my mistake** reads your working (typed or a photo of handwriting) and points at the first wrong line without giving the fix away. |
| **Written tests** | Semester-style questions marked against a scheme, with per-point feedback and an appeal button. |
| **Podcast** | Two hosts talk through your material: one explains, one asks what you would ask. Every line is cited, formulas show on screen, and you can pause to ask your own question. Every few minutes it stops to check what you remember, and it picks up where you left off. |
| **Exam prep** | Set the exam date and get a plan for every day until then, from what is due, what is new and your weakest topics, with timed mock papers a week and three days out. Add past papers and the **exam map** shows which topics carry the most marks and how well you know each one, and the plan puts those first. Short of time? It works out what to learn properly, what to skim and what to leave, by marks per hour. |
| **Formula sheet, focus, progress** | One-page formula sheet; a tiny task to beat procrastination; a focus timer that hides everything but the task; progress against your own past and confidence vs results. |
| **Sharing** | Save a subject as one file and send it to a classmate, with or without the source text. Your results, chats and mistake cards never go in it. |

## Quick start

With Docker:

```bash
docker compose up
```

Then open http://localhost:3000. Pick a model in **Settings** (Ollama on your machine is the default).

From source (Node 22+, Python 3.11+):

```bash
npm install          # npm cache stays in .cache/npm inside the project
npm run dev          # web app on http://localhost:3000
```

Engine (SymPy checks and local speech; optional, the app works without it):

```bash
cd services/engine
python -m venv .venv
.venv/Scripts/pip install -e ".[dev]"   # macOS/Linux: .venv/bin/pip
.venv/Scripts/uvicorn openchalk_engine.main:app --port 8765
```

### Local voice (optional)

Without the engine's voice models, the live tutor uses your browser's built-in voices, and listening uses the browser's speech recognition (which may go through your browser maker's servers) or typing. For fully private voice, install the extra and download the models once (about 570 MB) into `services/engine/models/`:

```bash
.venv/Scripts/pip install -e ".[voice]"
.venv/Scripts/python -m openchalk_engine.get_models
```

```
services/engine/models/kokoro/kokoro-v1.0.onnx            # Kokoro-82M (Apache-2.0): speaking
services/engine/models/kokoro/voices-v1.0.bin
services/engine/models/moonshine/encoder_model.onnx       # Moonshine base (MIT): listening
services/engine/models/moonshine/decoder_model_merged.onnx
```

Then restart the engine. On a laptop CPU, Kokoro speaks a sentence in about two seconds, and Moonshine transcribes a minute of lecture in about five.

The same speech model transcribes **lecture recordings** you add as sources (audio or video: MP3, M4A, WAV, MP4, MKV, WebM and more), in about one-minute passages stamped with where they start, so answers can cite "at 12:30". Formats other than WAV need [FFmpeg](https://ffmpeg.org) on your PATH (or set `OPENCHALK_FFMPEG`). Nothing is uploaded: the recording is read and transcribed on your computer.

Settings shows which parts of the engine are running.

## Layout

| Path | What |
|---|---|
| `apps/web` | Next.js app: study sets, notes, flashcards (FSRS), quizzes, tutor, live chalkboard, Solve, tests |
| `services/engine` | Python service: SymPy answer checks, Kokoro text-to-speech with word timings, Moonshine speech-to-text |
| `docs/` | Feature spec and design notes |

## Checks

```bash
npm run lint && npm run typecheck && npm test && npm run build
cd services/engine && .venv/Scripts/ruff check . && .venv/Scripts/pytest -q
```

CI runs the same on every push and pull request.

## License

[Apache-2.0](LICENSE)
