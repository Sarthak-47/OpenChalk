# OpenChalk — Feature Spec

What OpenChalk does and plans to do. A ✅ is built. Free forever: runs on local models (Ollama) or the user's own API key. No accounts, ads, limits or payments.

Legend: **[+]** = asked for by students in our research · **[E]** = engineering-first feature · Phase = build order (see bottom).

**Primary audience: engineering students.** Every feature is designed and tested first against engineering coursework (maths, physics, circuits, mechanics, programming, semester exams and GATE), then generalised to other subjects.

---

## 0. Engineering first

| Feature | Notes | Phase |
|---|---|---|
| Step-by-step numerical problem solving **[E]** | Givens → formula → substitution → units → answer; attempt-first hints | 1 |
| Answers checked by computation, not guessed **[E]** | ✅ Solve and the live tutor: the model writes calculator input, SymPy gives the numbers, and a second route checks the final answer. Textbook algorithms (Dijkstra, paging, scheduling, CRC, VLSM, TCP, backprop, traffic and availability sums and more) are run by code; checked facts on about 45 classic topics steer the explanations | 2 |
| Maths for machine learning and data science **[E]** | ✅ Matrices, eigenvalues, SVD, gradients, Hessians, integrals, probability, entropy, intervals. With `qwen3.5:9b`, 61 of the 66 problems in `bench/maths.json` came out right; 46 got a tick, and one of those was wrong | 2 |
| Unit and dimension checking on every numeric step **[E]** | Flags mismatched units in the student's work and the AI's | 2 |
| LaTeX everywhere: notes, cards, quizzes, whiteboard **[E]** | KaTeX; derivations written line by line on the board | 1 |
| Whiteboard draws engineering diagrams **[E]** | Free-body diagrams, circuits, beams and supports, block diagrams, flowcharts, function plots, code, and systems drawn as nodes and arrows | 2 |
| Formula sheet per study set, auto-built from notes **[E]** | Each formula links to where it was derived | 2 |
| Handwritten derivations and numericals read from photos **[E]** | Find the exact line where the student's working went wrong | 2 |
| Previous-year question papers (PYQs) → exam map **[E]** | ✅ Papers are recognised on upload (or tick "Past paper"); topics ranked by share of marks, with how many papers asked and the questions themselves | 4 |
| Semester exam, GATE and university-syllabus modes **[E]** | ✅ GATE-style papers: one right, several right and number answers, real pace and negative marks, every key worked out twice, and what guessing cost or brought in. ✅ Long answers with marking schemes: written test and mock exam. ✅ Syllabus: pasted as printed, read without a model, each topic matched with the material and the flashcards | 4 |
| Programming courses: run and explain code **[E]** | ✅ Python that runs on the student's device and plays back line by line on the board: lists with their pointers, tables, trees, linked lists, graphs, the tree of recursive calls, and numpy arrays with their shapes. SQL in SQLite, each query played in the order a database works it out: joins, WHERE, groups, HAVING, windows, with the rows at every step. 94 practice problems with tests and three hints each, ten of them machine learning on numpy and 18 in SQL, checked on two or three sets of rows. Python solutions have their growth measured. Still missing: C, C++ and Java, and packages other than numpy | 4 |
| Endless numericals **[E]** | ✅ 44 kinds of exam question in nine courses at three levels, made, marked and worked out step by step by code: no model, and every answer is checked by a second calculation in the tests. Wrong answers name the slip behind them. Mixed practice by course, and spaced returns | 4 |
| Lab and viva prep **[E]** | ✅ Viva practice: questions from your material, asked out loud, one follow-up on a thin answer, and a report at the end with the points made and missed. Credit needs the student's own words behind it | 3 |
| Derivation practice cards **[E]** | Recall each step of a derivation in order | 2 |
| Datasheets, standards and tables (steam tables, IS codes) as sources **[E]** | Parsed tables queryable by the tutor | 4 |

## 1. Study sets and inputs

| Feature | Notes | Phase |
|---|---|---|
| Study set: one workspace per subject/topic | Up to many files per set (no 10-file cap) | 1 |
| PDF (text + scanned via OCR / vision model) | Chunked processing with progress for 100+ page files **[+]** | 1 |
| Slides (PPTX), Word (DOCX), pasted text | Keep speaker notes **[+]** | 1 |
| Images and photos of handwritten notes | Vision model | 1 |
| Web pages | ✅ Main text only (no menus or reference lists), maths kept as LaTeX, PDF links read as PDFs | 3 |
| YouTube links | ✅ Captions with timestamps when YouTube shares them; otherwise shows how to copy the transcript, and keeps its times | 3 |
| Audio and video files (MP4, MOV, WebM…) | ✅ Transcribed on your computer (Moonshine; the Windows app needs no FFmpeg), one-minute passages stamped "at 12:30". Speaker labels later **[+]** | 3 |
| Record a lecture in the app | ✅ Saved to disk every few seconds; after a crash or reload, what was recorded can be added or downloaded **[+]** | 3 |
| Import from Anki, Quizlet, CSV **[+]** | ✅ Anki decks (.apkg, .colpkg, old and new format) with pictures, fill-in and covered-picture cards, and study progress; Anki plain text, Quizlet, CSV, TSV, JSON | 3 |
| Multiple languages in one study set **[+]** | | 5 |

## 2. Notes and summaries

| Feature | Notes | Phase |
|---|---|---|
| Structured AI notes in a rich-text editor | Editable, exportable (Markdown, PDF) | 1 |
| Every claim cites page / slide / timestamp **[+]** | Quote is verified to exist before shown; weak support flagged | 1 |
| Explain at several levels: "I missed class" → exam depth **[+]** | | 2 |
| LaTeX math and diagrams render properly **[+]** | KaTeX | 1 |
| Mind map of the study set **[+]** | ✅ Branches and key ideas, each cited; opens the live tutor or teach-back on any idea. A list on phones | 4 |

## 3. Practice

| Feature | Notes | Phase |
|---|---|---|
| Flashcards with mastery levels (unfamiliar → mastered) | | 1 |
| **FSRS spaced repetition** on all cards and missed questions **[+]** | Target 90% recall, adjustable | 1 |
| Small, prioritised card sets you accept or reject (no card dumps) **[+]** | Tagged by topic and yield | 1 |
| Image-occlusion cards for diagrams **[+]** | ✅ Drag over labels, one card per label, the rest stay covered. Goes to Anki and comes from it; not in CSV | 4 |
| Multiple-choice quizzes with explanations for wrong answers | | 1 |
| Fill-in-the-blank | | 1 |
| Written tests with AI grading and feedback (e.g. 8/10, what was missing) | Grades meaning, accepts paraphrases, appeal button **[+]** | 2 |
| Confidence rating before answers + calibration chart **[+]** | | 2 |
| Interleaved review of confusable topics **[+]** | ✅ No topic twice in a row while others are due, and topics that are easily mixed up come next to each other. Reviews before new cards, and at most ten new ones in a sitting | 4 |
| Error log: "why I got it wrong" **[+]** | ✅ My mistakes: what you answered, why it went wrong (five kinds), and what most of them have in common. Fixed by a right answer later or a card recalled after days | 4 |
| Export to Anki, CSV, JSON **[+]** | ✅ Anki as a deck file (.apkg) with pictures and study progress; exported again, it updates the cards in Anki | 1 |

## 4. Tutor

| Feature | Notes | Phase |
|---|---|---|
| Tutor lessons: structured lesson built from your upload | Worked example → faded → solo **[+]** | 2 |
| Tutor chat grounded in your material | ✅ Answers drawn on a board, chats kept by subject. Attempt first → hint → partial step → solution **[+]** | 1 |
| Go through lecture slides with the tutor **[+]** | ✅ PDF pages and photos as they are, with the tutor's pen on them; the words of PowerPoint slides | 4 |
| **Live voice tutor** ("talk it through") | ✅ Unlimited, local, interruptible (barge-in) **[+]**. Lessons with questions, explanation only, or a quiz; follows a plan and judges each answer before replying | 2 |
| **Whiteboard pen draws in sync with the voice** **[+]** | ✅ The chalk follows the strokes of each letter and symbol; earlier boards are kept | 2 |
| Two-way board: you write or circle, tutor reads it **[+]** | ✅ Circles, underlines and crossings-out from their position; handwriting by the vision model, shown back to you | 4 |
| Teach-back mode: you explain, AI plays a confused student **[+]** | ✅ By typing or speaking; a report checked against your material; gaps → cards | 4 |
| Tutor mistakes become review cards automatically **[+]** | | 2 |
| Post-call summary **[+]** | | 2 |
| Solve: homework step-by-step, "learn the method" | Photo of a problem; hints before answers **[+]** | 2 |
| Hindi, Hinglish and regional-language voice **[+]** | | 5 |

## 5. Podcast

| Feature | Notes | Phase |
|---|---|---|
| Two-host AI podcast of your material | ✅ Maya explains, Dev asks (and gets things wrong to be corrected). Every line cited; formulas on screen. Kokoro voices when installed, browser voices otherwise | 3 |
| Ask a question out loud mid-episode | ✅ Pause, ask by voice or text, the tutor answers from your material, then carry on | 3 |
| Recall pauses every 3–5 minutes + quiz after **[+]** | ✅ A question about what was just said, about every three minutes. Waits for you, or runs hands-free. Misses become flashcards; the episode ends with how you did and a link to the quiz | 3 |
| Length, style, speed controls; saved playback position **[+]** | ✅ 5/10/15 min, focus topic, speed, script download. Resumes where you stopped, on each device | 3 |
| Episode turns into flashcards automatically **[+]** | | 3 |

## 6. Exam prep and planning

| Feature | Notes | Phase |
|---|---|---|
| Exam map: topics ranked by likelihood with % weight | 🚧 From past papers (questions can be moved to the right topic), next to how well you know each topic, and it steers the daily plan. Shows what has been asked, not a prediction. The syllabus has its own page | 4 |
| Day-by-day plan to the exam date (15 min – 2 h/day) | ✅ Built from due cards, new cards and weakest topics; rebuilt from your progress every time you open it **[+]** | 4 |
| Timed mock exam with partial-credit marking | ✅ Paper from across all material, clock survives reloads, marked against a scheme | 4 |
| Citations back to source files | | 4 |
| Backlog triage planner: must-clear vs skip/merge **[+]** | ✅ Learn, skim or leave, by marks per hour; "I know this"; the daily plan can follow it | 4 |
| "First 5 minutes" button: turns the goal into one tiny task **[+]** | | 2 |
| Syllabus → high-yield map: master / skim / skip **[+]** | | 4 |
| Indian exams: NCERT chapter tracker, boards vs JEE/NEET overlap **[+]** | | 5 |

## 7. 3D simulations

| Feature | Notes | Phase |
|---|---|---|
| Human body atlas, cell explorer, chemistry explorer, solar system | three.js; openly licensed models only (e.g. NASA public domain, BodyParts3D CC-BY-SA) | 6 |
| Quiz yourself inside a model; turn exploration into a study set | | 6 |

## 8. Progress, focus and wellbeing

| Feature | Notes | Phase |
|---|---|---|
| Progress tracking by mastery | Counts only delayed recall, never "watched it" **[+]** | 1 |
| Progress vs your own past, no leaderboards **[+]** | | 2 |
| Focus mode for ADHD: visible timer, micro-tasks, 3–5 min chunks **[+]** | ✅ 5–25 minutes on one task, menus hidden; then carry on, break or tick off | 4 |
| Virtual body doubling (AI study companion) **[+]** | | 5 |
| Gentle restart, no streak shaming; burnout check-ins + helplines **[+]** | | 4 |

## 9. Sharing and library

| Feature | Notes | Phase |
|---|---|---|
| Share a study set by link (recipient gets a copy, progress private) | ✅ As an exported `.openchalk` file, source text optional. A link needs a hosted instance | 4 |
| Back up everything and move between devices **[+]** | ✅ One `.openchalk-backup` file with subjects, cards, reviews and chats, never keys. Adding it joins both copies: every review is kept and card schedules are worked out again | 4 |
| Public library of free study guides | Community study sets in a GitHub repo | 6 |
| Explore section | Browse the community library | 6 |

## 10. Platforms and privacy

| Feature | Notes | Phase |
|---|---|---|
| Web app | Self-host with one `docker compose up` | 1 |
| Website that needs no install or account **[+]** | ✅ The whole app in the browser, with your own API key and the same checked maths. Copies go to a folder you pick (Chrome, Edge) | 5 |
| Desktop app, fully offline with a local model **[+]** | ✅ Windows (Electron), with checked maths inside and help setting up Ollama. Mac and Linux later | 5 |
| iOS and Android apps | Expo; uses BYOK (phones can't run big local models) | 6 |
| Sync across devices | Optional, via the user's self-hosted server | 6 |
| Local-first: data on your device, never used for training **[+]** | | 1 |
| Any AI provider: Ollama, LM Studio, OpenAI, Claude, OpenRouter, Groq **[+]** | Keys entered in the UI | 1 |
| MCP server so AI agents can use your study sets **[+]** | | 6 |
| Multi-user classrooms with login (SSO) **[+]** | | 6 |
| Plugin system: subjects, quiz types, prompt packs **[+]** | | 6 |

---

## Build phases

1. ✅ **Core** (built) — study sets, PDF/slides/Word/images/text input, cited notes, FSRS flashcards, quizzes, fill-in-the-blank, text tutor (attempt-first), provider switch, Anki/CSV export, web app + Docker, progress.
2. ✅ **Live tutor** (built; local Kokoro/Moonshine voice, one download in the Windows app, browser voice otherwise) — voice tutor with barge-in, whiteboard pen in sync, Solve, tutor lessons, written tests with grading, calibration, mistakes → cards, "first 5 minutes".
3. 🚧 **More inputs + podcast + launch** — ✅ a redesign for college students (today's plan and the week ahead across subjects, light and dark, a Today page per subject, chats by subject in a sidebar, full-screen live tutor, phone layout), web pages, YouTube captions, audio/video files, card imports, podcast with voice Q&A, recall pauses and saved position, recording a lecture in the app. **Public launch here.**
4. ✅ **Exam prep + depth** (built) — daily plan, timed mock exams, exam map from past papers, backlog triage, two-way board, teach-back, picture cards, mind maps, focus mode, sharing. Left for later: burnout check-ins.
5. 🚧 **Two editions + languages** — ✅ a website for people with an API key and a Windows app for local models. Next: Hindi/Hinglish/regional, multilingual sets, NCERT/JEE/NEET mapping, body doubling.
6. **Ecosystem** — 3D simulations, community library, mobile apps, sync, MCP server, classrooms, plugins.
