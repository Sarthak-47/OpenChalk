"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "./Icon";
import type { Deck } from "@/lib/slides";
import { chatHref, startChat } from "@/lib/useChats";

/** Files to go through with the tutor. One gone through before opens where it was left. */
export function Decks({ decks }: { decks: Deck[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  async function open(d: Deck) {
    if (d.thread) return router.push(chatHref({ setId: d.setId, thread: d.thread }));
    setBusy(d.source);
    try {
      router.push(chatHref(await startChat({ setId: d.setId, type: "slide", title: d.name.replace(/\.\w{2,5}$/, ""), source: d.source })));
    } catch (e) {
      setError((e as Error).message);
      setBusy("");
    }
  }
  return (
    <>
      <ul className="rows">
        {decks.map((d) => (
          <li key={d.source}>
            <button disabled={Boolean(busy)} onClick={() => void open(d)}>
              {busy === d.source ? <span className="spinner" /> : <Icon name={d.kind === "image" ? "picture" : "slide"} />}
              <b>{d.name}</b>
              <span>{d.thread ? `On ${d.kind === "pdf" ? "page" : "slide"} ${d.page}` : `${d.pages} ${d.kind === "pptx" ? "slide" : "page"}${d.pages === 1 ? "" : "s"}`}</span>
            </button>
          </li>
        ))}
      </ul>
      {error && <p className="notice bad small" role="alert">{error}</p>}
    </>
  );
}
