# OpenChalk

**A free, open-source AI tutor that talks and draws.** Upload your notes, slides and past papers; get cited notes, spaced-repetition flashcards, quizzes, and a live voice tutor that explains on a whiteboard while it speaks. Built for engineering students first.

- **Free forever.** No accounts, ads, limits or payments.
- **Local or bring your own key.** Runs on Ollama on your machine, or on your own Groq, Gemini, OpenRouter or OpenAI key.
- **Teaches, doesn't answer.** The tutor makes you try first, then hints, then a partial step.

> Status: early development (Phase 1). See [docs/FEATURES.md](docs/FEATURES.md) for the full feature plan.

## Quick start

With Docker:

```bash
docker compose up
```

Then open http://localhost:3000.

From source (Node 22+, Python 3.11+):

```bash
npm install          # npm cache stays in .cache/npm inside the project
npm run dev          # web app on http://localhost:3000
```

Voice service:

```bash
cd services/voice
python -m venv .venv
.venv/Scripts/pip install -e ".[dev]"   # macOS/Linux: .venv/bin/pip
.venv/Scripts/uvicorn openchalk_voice.main:app --port 8765
```

## Layout

| Path | What |
|---|---|
| `apps/web` | Next.js app: study sets, notes, flashcards (FSRS), quizzes, tutor, whiteboard |
| `services/voice` | Python voice service (Pipecat, Moonshine, Kokoro) for the live tutor |
| `docs/` | Feature spec and design notes |

## Checks

```bash
npm run lint && npm run typecheck && npm test && npm run build
```

CI runs the same on every push and pull request.

## License

[Apache-2.0](LICENSE)
