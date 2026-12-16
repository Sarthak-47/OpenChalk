import { z } from "zod";
import { addTutorMessage, getDb, getStudySet, tutorThread } from "@/lib/db";
import { jsonError } from "@/lib/http";
import { chatStream, type ChatMessage } from "@/lib/llm/providers";
import { sampleFunction } from "@/lib/math/verify";
import { retrieve } from "@/lib/rag";
import { getProviderConfig } from "@/lib/settings";
import { helpReminder, liveSystem } from "@/lib/tutor/prompts";
import { loadState, saveState, stepState } from "@/lib/tutor/session";
import { LineSplitter, parseEventLine, type BoardEvent } from "@/lib/whiteboard/events";

const Body = z.object({
  thread: z.string().min(1).max(80),
  message: z.string().min(1).max(4000),
  /** What the tutor had said when the student cut in. */
  interrupted: z.string().max(4000).optional(),
});

/** Plots get their points computed here, so the browser needs no maths engine. */
function enrich(e: BoardEvent): BoardEvent & { points?: unknown } {
  if (e.t === "draw" && e.shape === "plot") {
    try {
      return { ...e, points: sampleFunction(e.fn, e.domain) };
    } catch {
      return { ...e, points: [] };
    }
  }
  return e;
}

function describe(e: BoardEvent): string {
  if (e.t !== "draw") return "";
  const what = e.shape === "math" ? e.latex : e.shape === "text" ? e.text : "label" in e ? e.label ?? e.shape : e.shape;
  return `${e.id}=${e.shape}(${String(what).slice(0, 40)})`;
}

/** Live tutor turn: streams board events (NDJSON) for the browser to speak and draw. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  if (!getStudySet(db, id)) return jsonError("Study set not found", 404);
  const body = Body.safeParse(await req.json().catch(() => null));
  if (!body.success) return jsonError("Say something first.");
  const { thread, message, interrupted } = body.data;

  const history = tutorThread(db, id, thread).slice(-10);
  const ctx = retrieve(db, id, message, 5);
  const { help, state } = stepState(loadState(db, id, thread), message);
  saveState(db, id, thread, state);

  const userTurn = interrupted ? `(I interrupted you. You had said: "${interrupted}")\n${message}` : message;
  const messages: ChatMessage[] = [
    { role: "system", content: liveSystem(ctx.text, help) },
    ...history.map((m) => ({ role: m.role as "user" | "assistant", content: m.content })),
    { role: "user", content: userTurn },
    { role: "system", content: `${helpReminder(help)} Output NDJSON board events only.` },
  ];
  addTutorMessage(db, id, thread, "user", userTurn);
  const cfg = getProviderConfig(db);
  const enc = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      const send = (o: unknown) => controller.enqueue(enc.encode(JSON.stringify(o) + "\n"));
      const lines = new LineSplitter();
      const said: string[] = [];
      const drawn: string[] = [];
      let n = 0;
      const handle = (line: string) => {
        const text = line.trim();
        if (!text) return;
        let e = parseEventLine(text);
        // Small models sometimes answer in prose; speak it rather than drop it.
        if (!e && !text.startsWith("{") && !text.startsWith("```")) {
          const plain = text.replace(/[*_#`$\\]/g, "").trim();
          if (plain) e = { t: "say", id: `p${++n}`, text: plain };
        }
        if (!e) return;
        if (e.t === "say") said.push(e.text);
        if (e.t === "draw") drawn.push(describe(e));
        send({ type: "event", event: enrich(e) });
      };
      try {
        for await (const delta of chatStream(cfg, messages, { signal: req.signal })) lines.push(delta).forEach(handle);
        lines.flush().forEach(handle);
        send({ type: "done" });
      } catch (err) {
        if (!req.signal.aborted) send({ type: "error", error: (err as Error).message });
      } finally {
        const record = [said.join(" "), drawn.length ? `[board: ${drawn.join("; ")}]` : ""].filter(Boolean).join("\n");
        if (record) addTutorMessage(db, id, thread, "assistant", record);
        controller.close();
      }
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" } });
}
