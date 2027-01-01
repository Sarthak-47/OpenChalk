# Contributing

Thanks for helping. Bug reports from real coursework are as useful as code: a problem the solver got wrong, a lesson that confused you, a PDF that did not read.

## Set up

Follow [Get it](README.md#get-it) in the README, then use `npm run dev`. For the engine, install the development tools with `pip install -e ".[dev]"` inside `services/engine/.venv`.

To try things without touching your own library, point the app at another folder:

```bash
OPENCHALK_DATA_DIR=/tmp/openchalk-dev npm run dev
```

## Before you open a pull request

```bash
npm run lint && npm run typecheck && npm test && npm run build
cd services/engine && .venv/bin/ruff check . && .venv/bin/pytest -q
```

If you touched `apps/web`, also run `npm run test:site -w apps/web`: it opens the website in Chrome. `apps/desktop` has its own tests, in its README.

- Keep one change per pull request and say what a student will notice.
- Add a test when you fix a bug. Tests do not call a real model; pass a fake `fetch` or stub the call.
- Changes to a prompt need an example of the answer before and after, from a small local model such as `qwen3.5:9b`.

## How the code is arranged

- `apps/web/src/lib` holds the logic, `src/app` the pages and routes, `src/components` shared parts.
- **One app, two editions.** The website builds the same files; where the browser needs something else, `name.web.ts` sits next to `name.ts`.
- **The website checks maths with the engine's own files.** `site/maths` packs them with Python for the browser, so `compute.py` and `mathcheck.py` may use only SymPy and mpmath.
- **Numbers come from the calculator, not the model.** The model writes calculator input; `lib/solve.ts` and `lib/tutor/live-turn.ts` run it.
- **Citations are checked.** A quote has to be found in the student's file (`lib/rag.ts`).
- The live tutor streams one JSON event per line (`lib/whiteboard/events.ts`), which the board draws in time with the voice.

## Good places to start

- **A practice problem for the Code page.** Copy one in `apps/web/src/lib/code/problems/`, change its text, tests, three hints and solution, and run `npm test`. That runs your solution in real Python against its tests and measures that it grows as you say. Problems from engineering courses are the most useful: a scheduler, a numerical method, a protocol.
- A new drawing for the board: a schema in `events.ts`, the lines in `shapes.ts`, and a line in the live tutor's prompt.
- A new calculator function in `services/engine/openchalk_engine/compute.py`.
- Anything marked "still to do" or without a tick in [docs/FEATURES.md](docs/FEATURES.md).

## Checking the solver

`bench/maths.json` holds 66 machine learning and data science problems with known answers. With the app and the engine running, `node bench/maths.mjs <study set id>` solves them with your model and counts what comes out right. `bench/engineering.json` holds 52 more from circuits, mechanics, heat, chemistry and other courses, most of them with units: put the file name after the id. `bench/mixed.json` has 108 further ones. Problems that were used to fix a bug say little about new ones, so write a few fresh ones before you quote a score. Run it before and after changing `solve.ts` or `compute.py`; results vary by a few problems between runs.
