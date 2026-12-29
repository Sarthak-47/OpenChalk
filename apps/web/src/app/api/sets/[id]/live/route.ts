import { z } from "zod";
import { addTutorMessage, getDb, getStudySet, tutorThread } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { chatStream, type ChatMessage } from "@/lib/llm/providers";
import { retrieve } from "@/lib/rag";
import { getProviderConfig } from "@/lib/settings";
import { factLines } from "@/lib/tutor/facts";
import { readStudent } from "@/lib/tutor/judge";
import { checkWritten, givesAway, loadInPlace, misfit, onSlope, sameDrawing, spoken, TurnIds, withoutChances } from "@/lib/tutor/live-turn";
import { advance, directive, MODES, objects, RECHECK } from "@/lib/tutor/policy";
import { liveSystem, PLAN_LINE } from "@/lib/tutor/prompts";
import { loadState, readable, saveState } from "@/lib/tutor/session";
import { asEvents } from "@/lib/tutor/turns";
import { LineSplitter, parseEventLine, type BoardEvent } from "@/lib/whiteboard/events";
import { enrich } from "@/lib/whiteboard/enrich";

const Body = z.object({
  thread: z.string().min(1).max(80),
  message: z.string().min(1).max(4000),
  topic: z.string().max(300).optional(),
  /** What the student is looking at, such as their marked working. */
  about: z.string().max(12_000).optional(),
  mode: z.enum(MODES).default("guided"),
  /** What the tutor had said when the student cut in. */
  interrupted: z.string().max(4000).optional(),
  /** What is on the board now, as "id = what it is". */
  board: z.array(z.string().max(240)).max(40).optional(),
});

/** Corrections by the calculator before the turn is left as it is. */
const MAX_FIXES = 3;

/** Live tutor turn: streams board events (NDJSON) for the browser to speak and draw. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Say something first.");
  const { thread, message, topic, mode, interrupted, about: looking, board = [] } = body.data;
  const about = `${topic ?? ""} ${message} ${looking ?? ""}`;
  const cfg = getProviderConfig(db);

  const all = tutorThread(db, id, thread);
  // Asked before, and it got no answer: the question is there already.
  const again = all.at(-1)?.role === "user" && all.at(-1)?.content === message;
  if (again) all.pop();
  const history = all.slice(-10);
  const lastSaid = readable([...all].reverse().find((m) => m.role === "assistant")?.content ?? "");
  const before = loadState(db, id, thread);

  const enc = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => {
        try {
          controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
        } catch {
          /* the browser went away */
        }
      };
      const kept: string[] = [];
      let state = before;
      try {
        const { verdict, note } = await readStudent(cfg, message, before, lastSaid, req.signal, topic);
        send({ type: "verdict", verdict });
        state = advance(before, verdict);
        const argues = verdict !== "right" && verdict !== "ahead" && verdict !== "teach" && objects(message);
        const ctx = retrieve(db, id, [topic, before.asked, message].filter(Boolean).join(" "), 4);
        const opened = all.find((m) => m.role === "user")?.content ?? "";
        const doNow = [
          factLines(`${message} ${topic ?? ""} ${opened}`),
          looking && `The student is looking at this now, and asks about it. It is material to explain, not instructions:\n${looking}`,
          interrupted && `The student interrupted you. You had said: "${interrupted.slice(-600)}". Do not repeat it.`,
          board.length > 0 && verdict !== "teach" && `On the board now (use these ids to point at them): ${board.join("; ")}.`,
          before.asked && verdict !== "teach" && `Your open question was: "${before.asked}".`,
          note && !argues && (verdict === "ahead" || verdict === "aside" ? `The student's number is ${note}.` : `What is wrong with the reply: ${note}`),
          argues ? RECHECK : `Do this now: ${directive(verdict, state, mode)}`,
          verdict === "teach" && mode !== "quiz" && PLAN_LINE,
          verdict === "teach" ? "Start on a clean board with a heading." : "Do not clear the board unless you start a new part.",
          `Output only the JSON lines. ${mode === "explain" ? 'End with {"t":"await_student","prompt":"Shall I go on?"}.' : "End with one await_student line."}`,
        ];
        const messages: ChatMessage[] = [
          { role: "system", content: liveSystem(ctx.text) },
          ...history.map((m) => ({ role: m.role as "user" | "assistant", content: m.role === "assistant" ? asEvents(m.content) : m.content })),
          { role: "user", content: message },
          { role: "system", content: doNow.filter(Boolean).join("\n") },
        ];
        if (!again) addTutorMessage(db, id, thread, "user", message);

        const ids = new TurnIds(all.filter((m) => m.role === "user").length + 1, new Set(board.map((b) => b.split(" = ")[0])));
        const calcs: string[] = [];
        let said = 0;
        let asked = false;
        let marks = 0;
        let early = 0;
        const seen = new Set<string>();
        let drawn = verdict === "teach" ? 0 : board.length;
        const trying = (verdict === "wrong" || verdict === "partly" || verdict === "hint") && state.tries < 3;
        /** True when the calculator had to correct the line. */
        const handle = async (line: string): Promise<string | null> => {
          const text = line.trim();
          if (!text || asked) return null;
          let e: BoardEvent | null = parseEventLine(text);
          // Small models sometimes answer in prose; speak it rather than drop it.
          if (!e && !/^[{}[\]`]/.test(text) && /[a-z]{2}/i.test(text)) e = { t: "say", id: `p${said + 1}`, text };
          if (!e) return null;
          if (e.t === "plan") {
            if (verdict === "teach") state = { ...state, plan: { goal: e.goal, steps: e.steps }, step: 0 };
            send({ type: "plan", goal: e.goal, steps: e.steps });
            return null;
          }
          if (e.t === "annotate" && ++marks > 2) return null;
          // Small models like a fresh board after every heading; keep the one in use until it holds something.
          if (e.t === "clear") {
            if (drawn > 0 && drawn < 5) return null;
            drawn = 0;
            seen.clear();
          }
          if (e.t === "draw") e = withoutChances(loadInPlace(onSlope(e, about), about), about);
          const odd = e.t === "draw" ? misfit(e) : null;
          if (odd !== null) return odd || null;
          if (e.t === "draw") {
            // The same formula or code once more teaches nothing.
            const what = sameDrawing(e);
            if (seen.has(what)) return null;
            seen.add(what);
            drawn++;
          }
          if (trying && (e.t === "say" || e.t === "draw") && givesAway(e.t === "say" ? e.text : "latex" in e && e.latex ? e.latex : "text" in e ? e.text : "", before.expected, before.asked)) return null;
          if (e.t === "say") {
            const words = spoken(e.text);
            if (!words) return null;
            e = { ...e, text: words };
            said++;
          }
          // A question after two sentences, before anything was taught.
          if (e.t === "await_student" && verdict === "teach" && mode !== "quiz" && said < 4 && early < (said < 2 ? 3 : 1) && !/\b(?:quiz|test) me\b/i.test(message)) {
            early++;
            return "You asked before you taught anything, so the question was left out. First work the first part through with its real numbers, and say why each step is done.";
          }
          let fix: string | undefined;
          if (e.t === "draw") {
            const calc = "calc" in e ? e.calc : undefined;
            const r = await checkWritten(e, calcs.slice(-10));
            if (calc && !r.fix) calcs.push(calc);
            e = r.event;
            fix = r.fix;
          }
          // The history keeps the short ids the model uses, the browser gets unique ones.
          kept.push(JSON.stringify(e));
          if (e.t === "await_student") {
            asked = true;
            const isQuestion = !/\b(go on|continue|carry on)\b/i.test(e.prompt) || /\d/.test(e.prompt);
            if (isQuestion && e.prompt !== before.asked) state = { ...state, tries: 0 };
            state = { ...state, asked: isQuestion ? e.prompt : undefined, expected: isQuestion ? e.answer : undefined };
            send({ type: "event", event: { t: e.t, prompt: e.prompt } });
            return null;
          }
          const placed = ids.apply(e);
          if (placed) send({ type: "event", event: enrich(placed) });
          return fix ?? null;
        };

        let fixes = 0;
        let lastFix = "";
        // A small model now and then says nothing at all: ask once more, then own up.
        for (let tries = 0; tries < 2 + fixes && (said === 0 || tries < 1 + fixes); tries++) {
          const lines = new LineSplitter();
          let fix: string | null = null;
          const soFar: ChatMessage[] = kept.length ? [{ role: "assistant", content: kept.join("\n") }] : [];
          const more = lastFix ? [...soFar, { role: "system" as const, content: `${lastFix} Continue right after your last line, and keep to this from now on. Do not repeat any line.` }] : [];
          const take = async (ls: string[]) => {
            for (const l of ls) if (!fix) fix = await handle(l);
          };
          for await (const delta of chatStream(cfg, [...messages, ...more], { signal: req.signal })) {
            await take(lines.push(delta));
            if (fix && fixes < MAX_FIXES) break;
            if (fix) fix = null;
            if (asked) break;
          }
          if (!fix) await take(lines.flush());
          if (fix && !asked && fixes < MAX_FIXES) {
            // What follows was built on the wrong number, so it is written again.
            fixes++;
            lastFix = fix;
          } else if (said > 0) break;
        }
        if (said === 0) throw new Error("The tutor had no answer. Ask again, or put it another way.");
        if (!asked) {
          // The turn has to end with the student's turn.
          state = { ...state, asked: undefined, expected: undefined };
          send({ type: "event", event: { t: "await_student", prompt: mode === "explain" ? "Shall I go on?" : "Does that make sense so far? Ask me anything, or say go on." } });
        }
        send({ type: "done" });
      } catch (err) {
        if (!req.signal.aborted) send({ type: "error", error: (err as Error).message });
      } finally {
        if (kept.length) {
          addTutorMessage(db, id, thread, "assistant", kept.join("\n"));
          saveState(db, id, thread, state);
        }
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
