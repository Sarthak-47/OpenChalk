# OpenChalk

**A free, open-source AI tutor that talks and draws.** Upload your notes, slides and past papers, then learn from cited notes, spaced-repetition flashcards, quizzes, and a live voice tutor that writes on a chalkboard while it speaks. Built for engineering students first.

![A question about deadlocks, answered with a drawing on the board and code beside it](docs/assets/live-tutor.gif)

- **Free forever.** No accounts, ads, limits or payments to us.
- **Yours.** A Windows app that runs free models on your computer with Ollama, or a website that uses your own OpenAI, Claude, OpenRouter or Groq key. With a local model, your notes stay on your machine.
- **Teaches before it asks.** The tutor explains, works an example, then asks one question. If you are wrong it gives a hint, then a step, and only then the solution.
- **Sums come from a calculator.** The AI picks the method; a calculator (SymPy) does the arithmetic and keeps track of units, then works the answer out a second way. The method can still be wrong, so only answers where both ways agree get a tick, and the rest say that they were not checked. A tick is good evidence, not proof: on 120 problems it had never seen, the 9B model below got 96 right, and 73 of its 80 ticked answers were right.
- **Textbook algorithms run as code.** Dijkstra, page replacement, CPU scheduling, edit distance, LCS, 0/1 knapsack, candidate keys, CRC, VLSM, TCP Reno and Tahoe, convolution sizes, backprop through a small network, traffic and storage estimates and the availability of a system: the AI only reads the input out of your question, and code fills in the table. An answer gets a tick only when that input stands in the question.
- **Checked facts for the classics.** On about 45 topics that small models get wrong, from TIME_WAIT to MOSFET saturation, the tutor is given short facts to keep to. It can still slip, so trust your textbook over it.
- **Watch your code run.** Write Python and play it back line by line on the board: pointers move along the list, arrows turn in a linked list, calls grow into a tree, and each line shows its sum with the real numbers in it. numpy is there too, its arrays drawn with their shapes. SQL plays in the order a database works, from FROM to ORDER BY, with the rows at every step. 94 problems come with it, from binary search and Dijkstra to gradient descent, attention, CRC and joins, with tests, hints and a measurement of how your solution grows.
- **Numericals that never run out.** CPU and disk scheduling, page replacement, subnetting, Hamming codes, K-maps, normal forms, B+ trees, cache addresses, master theorem, eigenvalues, Thevenin: 44 kinds of exam question in nine courses, with new numbers every time. Code makes them, marks them and works them out on the board, without a model. A wrong answer is told where it came from: "that is the local miss rate", "count the way back as well".
- **Built from your material.** Notes, cards and answers cite the page, slide or minute they came from, and each quote is checked against your file.

![Python running on the board: the tree, the calls made so far and the line being run](docs/assets/code.gif)

> Early, but every tool below works. See the [roadmap](docs/FEATURES.md) for what is still missing.

| | |
|---|---|
| ![The home page: chats sorted by subject, a box to ask in, and what to do today](docs/assets/home.jpg) | ![Dijkstra's algorithm worked out as a table, one settled node per row](docs/assets/solve.jpg) |

## Get it

OpenChalk is free. The AI model behind it is separate: run one on your own computer for nothing, or use an online service with your own account there, which usually costs about a cent a lesson. Cards, reviews and imports need no model at all.

| | Good for | Your subjects are kept |
|---|---|---|
| **Windows app** | Free models on your own computer, checked maths included | In `%USERPROFILE%\OpenChalk` |
| **Website** | Any laptop, nothing to install, with your own API key. Checked maths included | In your browser, with copies in a folder you pick |
| **From source** | macOS, Linux, Docker, or changing the code | In `apps/web/data` |

**Windows app.** Installers go on the [releases page](https://github.com/Sarthak-47/OpenChalk/releases); if there is none yet, build it yourself as described in [apps/desktop](apps/desktop/README.md). They are not signed yet, so Windows may warn you before the first start; each release lists checksums to compare. The app helps you install [Ollama](https://ollama.com/download) and picks a model that fits your computer.

**Website.** It is a folder of plain files with no server behind it, so anyone can host a copy: `npm run build:site -w apps/web`, then publish `apps/web/dist/site`. For an address with a folder in it, such as `name.github.io/OpenChalk`, set `OPENCHALK_BASE=OpenChalk` when you build. Your browser talks to the AI service directly. Use Chrome or Edge if you can: they can keep a copy of your work in a folder.

**From source.** You need [Node.js 24+](https://nodejs.org).

```bash
git clone https://github.com/Sarthak-47/OpenChalk.git
cd OpenChalk
npm install
npm run build
npm start
```

Open <http://localhost:3000> and add your first subject.

### Which model?

| You have | Try | What to expect |
|---|---|---|
| 8 GB of graphics memory or more | `ollama pull qwen3.5:9b` | What OpenChalk is tuned and tested on. The live tutor takes about 5 seconds to start talking (2 to 22 in our tests). |
| Less | `ollama pull qwen3.5:4b` | Faster, but makes more mistakes. Not tested as much. |
| No graphics card | OpenAI, Claude, OpenRouter or Groq, with your own key | Quick on any laptop. Your text goes to that company. Free allowances, where there are any, cover a few lessons a day. |

Choose it in **Settings** and press **Save and test**. These companies have age limits, so Settings asks whether you are 18.

Grading written tests can use a second model. Photos and scanned pages need a model that reads images, which `qwen3.5` does.

### Turn on checked maths and the private voice

The Windows app and the website already check maths. From source, that is the engine: a small Python program that runs next to the app. **It is optional but recommended:** without it, matrices, calculus and statistics are not checked, and the tutor uses your browser's voice. It needs Python 3.11–3.13.

Windows (PowerShell):

```powershell
cd services\engine
py -3.13 -m venv .venv
.venv\Scripts\pip install -e ".[voice]"
.venv\Scripts\python -m openchalk_engine.get_models
.venv\Scripts\uvicorn openchalk_engine.main:app --port 8765
```

macOS and Linux:

```bash
cd services/engine
python3 -m venv .venv
.venv/bin/pip install -e ".[voice]"
.venv/bin/python -m openchalk_engine.get_models
.venv/bin/uvicorn openchalk_engine.main:app --port 8765
```

`get_models` downloads about 570 MB of speech models once. For checked maths only, use `pip install -e .` and skip that line. Settings shows which parts are running.

In the Windows app there is nothing to install: press **Download the voice** in Settings (about 660 MB, once).

From source, lecture recordings that are not WAV files also need [FFmpeg](https://ffmpeg.org) on your PATH (or set `OPENCHALK_FFMPEG`).

### With Docker

```bash
docker compose up
```

This starts the app and the engine at <http://localhost:3000>. It looks for Ollama on your computer; on Linux, start Ollama with `OLLAMA_HOST=0.0.0.0` so the container can reach it. For the private voice, put the speech models in `services/engine/models` first (see above).

## What it does

Open the app and you see **today's plan**: one short list of what to do across all your subjects, most urgent exam first. **The week ahead** shows every subject's plan together, so a mock paper or two exams close together do not catch you out. It follows your computer's light or dark setting, or the one you pick in Settings. Each subject has a **Today** page with one clear next step and what you know topic by topic.

| | |
|---|---|
| **Study sets** | PDFs (scanned ones too), slides with speaker notes, Word files, photos, pasted text, web pages, YouTube captions, and lecture recordings, transcribed on your computer. You can also record the lecture in the app; it is saved every few seconds. |
| **Cited notes and mind map** | Three depths: just what I missed, standard, exam cram. Every claim links to a quote. |
| **Flashcards** | FSRS scheduling and mastery levels. New cards are suggestions you keep or skip. Picture cards cover the labels on a diagram. Write your own, search and edit them. Import real Anki decks (`.apkg`) with their pictures and your progress, or start a subject from one. Quizlet, CSV and JSON work too; export to Anki, CSV or JSON. |
| **Quizzes** | Multiple choice and fill in the blank. You say how sure you are first, so you can see when you are over-confident. Misses become cards. |
| **Live tutor** | Talks while its chalk writes: equations, matrices, plots, circuits, free-body diagrams, beams, networks and tables. Interrupt with Space or by speaking. Choose lessons with questions, explanation only, or a quiz. Pick up the chalk yourself to circle what you do not follow or write your answer. |
| **Chats by subject** | Ask anything, and the answer is drawn on a board. Each question is filed under its subject, and the list at the side keeps them all to search, pin, rename and move. Or start a lesson: a worked example, one you finish, then one alone. |
| **Your slides, explained** | Go through a lecture PDF page by page. The tutor explains each one in plain words and circles or underlines what it is talking about, on your own slide. PowerPoint files show their words; save them as PDF to see the pictures. |
| **Solve** | Type or photograph a problem. You get the givens, a hint, then one step at a time, with every number from the calculator. Give it your working, typed or photographed, and every line gets a tick or a cross. It points at the first slip without giving the fix away, then goes through it with you on the board. |
| **Code** | Practise data structures, algorithms, numerical methods, operating systems and machine learning in Python, and databases in SQL, or write your own programs. Every run can be watched on the board, one step at a time. When a test fails, the tutor says where your code parts from what is wanted, without giving the fix away. Solved problems come back after days and weeks. Everything runs on your device, and only the tutor needs a model. |
| **Numericals** | Endless exam questions at three levels for operating systems, networks, databases, algorithms, computer organisation, digital logic, machine learning, maths and circuits. Practise one kind until two in a row are right, or mix a whole course. The levels move with you, and solid ones come back after days and weeks. Works without a model. |
| **Syllabus** | Paste your course's syllabus and see, unit by unit, which topics your material covers, which you know, and which you have nothing on yet. The daily plan picks up what you have not started. |
| **GATE-style paper** | 10 to 65 questions on your own material at the real pace: one right answer, several, or a number to type, with a third off for a wrong single choice. Every answer is worked out twice, numbers by the calculator, before a question gets in. Afterwards you see whether your guesses paid. |
| **Viva practice** | An examiner asks out loud about your own material, listens, and follows up when an answer is thin. At the end you see which points you made, what was wrong and how a good answer sounds. Misses become cards. |
| **My mistakes** | Every question you missed, with what you answered. Say why it went wrong in one click, and see what your mistakes have in common: a gap needs something else than a slip in the working. One is fixed once you answer it right later, or recall it after days. |
| **Teach it back** | Explain a topic to Dev, a classmate who missed the lecture and asks about whatever was vague. |
| **Written tests** | Semester-style questions marked against a scheme, point by point, with an appeal button. |
| **Podcast** | Two hosts talk through your material. Pause to ask your own question; every few minutes it checks what you remember. |
| **Exam prep** | A plan for every day until the exam, timed mock papers, and an **exam map** from past papers showing which topics carry the most marks. Short of time? It works out what to learn, skim and leave. |
| **Formula sheet, focus, progress** | A one-page formula sheet, a focus timer, a five-minute starter task, and progress against your own past. |
| **Sharing** | Save a subject as one file and send it to a classmate. Your results and chats never go in it. |

## Privacy

Your library stays on your computer: there is no OpenChalk server to send it to. There is no login either, so the app answers only on the computer it runs on, and refuses requests from other devices and websites. To put it behind your own login on another address, set `OPENCHALK_ALLOWED_HOSTS`. More in [SECURITY.md](SECURITY.md).

This is everything that can go out:

- **An online model, if you choose one:** the parts of your material it needs, your questions and answers, and pictures you want read.
- **Your speech**, if you use the browser's speech recognition instead of the engine.
- **Code you ask the tutor about:** your program and what it did. Running code sends nothing.
- **Links you add:** the page or video is fetched from its own site.
- **Downloads you start:** a model through Ollama, or the voice.
- **The Windows app** asks GitHub for the newest version number when you open Settings. Nothing about you or your work is in that request.

## If something does not work

| Problem | Try |
|---|---|
| "Ollama is not running" | Open the Ollama app, or run `ollama serve`. Check with `ollama list`. |
| The first answer takes a minute | The model is loading. Later answers are quicker. |
| Answers are very slow | The model may not fit your graphics memory. `ollama ps` shows how much runs on the GPU; try a smaller one. |
| A solution says "answer not checked" on matrices or calculus | Start the engine (see above). |
| The tutor cannot hear you | Allow the microphone in the address bar. You can always type. |
| A YouTube video has no captions | Add the link anyway: OpenChalk then shows where to copy the transcript and paste it. The times are kept. |

## Development

```bash
npm run dev                                                   # http://localhost:3000
npm run lint && npm run typecheck && npm test && npm run build
npm run test:site -w apps/web                                 # the website, in your Chrome
cd services/engine && .venv/Scripts/ruff check . && .venv/Scripts/pytest -q
```

| Path | What |
|---|---|
| `apps/web` | The app (Next.js, SQLite) |
| `apps/web/site` | The same app as a website: the server's code runs in the browser |
| `apps/desktop` | The Windows app (Electron) |
| `services/engine` | Checked maths (SymPy) and speech (Kokoro, Moonshine) |
| `docs/` | Roadmap and design notes |

Help is welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md). AI can make mistakes, so check anything important against your course material.

## License

[Apache-2.0](LICENSE). Fonts, speech models and libraries keep their own licenses: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
