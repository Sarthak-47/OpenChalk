"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "./Icon";
import { PhotoInput } from "./PhotoInput";
import { postJson } from "@/lib/client";
import type { WorkState } from "@/lib/solve-chat";
import { chatApi, chatHref, startChat, useLibrary } from "@/lib/useChats";

/** A problem, and the student's working if there is some. Both go into a chat of their own. */
export function SolveStart({ setId, topic }: { setId?: string; /** From the study plan. */ topic?: string }) {
  const router = useRouter();
  const [problem, setProblem] = useState("");
  const [working, setWorking] = useState("");
  const [photo, setPhoto] = useState<string | null>(null);
  const [workPhoto, setWorkPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const before = useLibrary()?.chats.filter((c) => c.type === "solve" && (!setId || c.setId === setId)).slice(0, 6) ?? [];

  async function run(what: string, job: () => Promise<void>) {
    setBusy(what);
    setError("");
    try {
      await job();
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }
  const invent = () => run("Writing a problem…", async () => {
    setProblem((await postJson<{ problem: string }>(`/api/sets/${setId}/solve`, { action: "problem", topic })).problem);
    setBusy("");
  });
  const read = async (text: string, image: string | null) => [text.trim(), image && (await postJson<{ text: string }>("/api/read", { image })).text].filter(Boolean).join("\n");
  const begin = () => run(photo || workPhoto ? "Reading your photo…" : "Opening it…", async () => {
    const work: WorkState = { problem: await read(problem, photo), working: await read(working, workPhoto) };
    const chat = await startChat({ setId, type: "solve", ask: work.problem });
    await postJson(`${chatApi(chat)}/work`, work, "PUT");
    router.push(chatHref(chat));
  });
  const hasWork = Boolean(working.trim() || workPhoto);

  return (
    <form className="stack" onSubmit={(e) => { e.preventDefault(); void begin(); }}>
      {topic && setId && <button type="button" disabled={!!busy} onClick={invent} style={{ justifySelf: "start" }}>Give me a problem on {topic}</button>}
      <div className="field">
        <label htmlFor="problem">The problem</label>
        <textarea id="problem" value={problem} maxLength={6000} onChange={(e) => setProblem(e.target.value)} placeholder="Type it in, or add a photo of it" />
      </div>
      <PhotoInput onChange={setPhoto} label="Photo of the problem" />
      <div className="field" style={{ marginTop: 10 }}>
        <label htmlFor="working">Your working, if you have started</label>
        <div className="squared blank"><textarea id="working" value={working} maxLength={8000} onChange={(e) => setWorking(e.target.value)} placeholder="One line for each step" /></div>
      </div>
      <PhotoInput onChange={setWorkPhoto} label="Photo of my working" />
      <div className="actions">
        <button className="primary" disabled={!!busy || (!problem.trim() && !photo)}>{busy && <span className="spinner" />} {busy || (hasWork ? "Check my working" : "Set it up")}</button>
      </div>
      {error && <p className="notice bad small" role="alert">{error}</p>}
      {before.length > 0 && (
        <section style={{ marginTop: 20 }}>
          <h2>Earlier</h2>
          <ul className="rows">{before.map((c) => <li key={c.thread}><Link href={chatHref(c)}><Icon name="check" /><b>{c.title}</b></Link></li>)}</ul>
        </section>
      )}
    </form>
  );
}
