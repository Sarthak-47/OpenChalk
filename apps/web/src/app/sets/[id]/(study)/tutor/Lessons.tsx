"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { STAGES } from "@/app/sets/[id]/chat/[thread]/ChatView";
import { Icon } from "@/components/Icon";
import { chatHref, startChat } from "@/lib/useChats";

/** The three steps of a lesson. Each starts a chat of its own. */
export function Lessons({ setId }: { setId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function begin(ask: string, title: string) {
    setBusy(true);
    try {
      router.push(chatHref(await startChat({ setId, ask, title })));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <>
      <ul className="rows" style={{ marginInline: 0 }}>
        {STAGES.map(([stage, label, ask]) => <li key={stage}><button disabled={busy} onClick={() => void begin(ask, { worked: "Worked example", faded: "Example to finish", solo: "Problem on my own" }[stage])}><Icon name="solve" /><b>{label}</b></button></li>)}
      </ul>
      {error && <p className="notice bad small" role="alert">{error}</p>}
    </>
  );
}
