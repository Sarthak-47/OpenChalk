# Contributing

Thanks for helping. Bug reports from real coursework are as useful as code: a problem the solver got wrong, a lesson that confused you, a PDF that did not read.

## Set up

Follow the [quick start](README.md#quick-start), then use `npm run dev`. For the engine, install the development tools with `pip install -e ".[dev]"` inside `services/engine/.venv`.

To try things without touching your own library, point the app at another folder:

```bash
OPENCHALK_DATA_DIR=/tmp/openchalk-dev npm run dev
```

## Before you open a pull request

```bash
npm run lint && npm run typecheck && npm test && npm run build
cd services/engine && .venv/bin/ruff check . && .venv/bin/pytest -q
```

- Keep one change per pull request and say what a student will notice.
- Add a test when you fix a bug. Tests do not call a real model; pass a fake `fetch` or stub the call.
- Changes to a prompt need an example of the answer before and after, from a small local model such as `qwen3.5:9b`.

## How the code is arranged

- `apps/web/src/lib` holds the logic, `src/app` the pages and routes, `src/components` shared parts.
- **Numbers come from the calculator, not the model.** The model writes calculator input; `lib/solve.ts` and `lib/tutor/live-turn.ts` run it.
- **Citations are checked.** A quote has to be found in the student's file (`lib/rag.ts`).
- The live tutor streams one JSON event per line (`lib/whiteboard/events.ts`), which the board draws in time with the voice.

## Good places to start

- A new drawing for the board: a schema in `events.ts`, the lines in `shapes.ts`, and a line in the live tutor's prompt.
- A new calculator function in `services/engine/openchalk_engine/compute.py`.
- Anything marked "still to do" or without a tick in [docs/FEATURES.md](docs/FEATURES.md).
