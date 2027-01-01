"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Composer } from "@/components/Composer";
import { Icon } from "@/components/Icon";
import { toast } from "@/components/Toast";
import { unlockSpeech } from "@/lib/live/speaker";
import { chatHref, startChat } from "@/lib/useChats";
import { readLocal } from "@/lib/useLocal";

/** Where a new chat begins. It files itself under a subject unless one is chosen. */
export function StartChat({ subjects, setId, stt, hint }: { subjects?: { id: string; title: string }[]; setId?: string; stt: boolean; hint: string }) {
  const router = useRouter();
  const [subject, setSubject] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<string>();
  const [error, setError] = useState("");

  async function begin(ask: string) {
    if (readLocal("openchalk:voice", false)) unlockSpeech();
    setBusy(true);
    setError("");
    try {
      const chat = await startChat({ setId: setId ?? (subject || undefined), ask });
      if (!setId && !subject) toast(`Filed under ${chat.subject}`);
      router.push(chatHref(chat));
    } catch (e) {
      setDraft(ask);
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <Composer hint={hint} onSend={begin} busy={busy} stt={stt} draft={draft} autoFocus={!setId} />
      {error && <p className="notice bad small" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
      {subjects && (
        <div className="quick">
          <select aria-label="Subject for this chat" value={subject} onChange={(e) => setSubject(e.target.value)}>
            <option value="">Pick the subject for me</option>
            {subjects.map((s) => <option key={s.id} value={s.id}>{s.title}</option>)}
          </select>
          <Link className="btn" href="/slides"><Icon name="slide" /> Go through my slides</Link>
          <Link className="btn" href={subject ? `/sets/${subject}/solve` : "/check"}><Icon name="check" /> Check my working</Link>
          <Link className="btn" href="/code"><Icon name="code" /> Code</Link>
          <Link className="btn" href="/numericals"><Icon name="numericals" /> Numericals</Link>
        </div>
      )}
    </>
  );
}
