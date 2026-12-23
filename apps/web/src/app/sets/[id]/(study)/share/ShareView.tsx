"use client";

import { WEBSITE } from "@/lib/edition";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageHead } from "@/components/PageHead";
import { postJson } from "@/lib/client";

export function ShareView({ setId, title, sources, cards }: { setId: string; title: string; sources: number; cards: number }) {
  const router = useRouter();
  const [withSources, setWithSources] = useState(false);
  const [sure, setSure] = useState(false);
  const [error, setError] = useState("");

  async function remove() {
    try {
      await postJson(`/api/sets/${setId}`, {}, "DELETE");
      router.push("/");
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <>
      <PageHead title="Share" sub="Give this subject to a classmate as one file. No account, and nothing is uploaded: send it any way you like." />
      <div className="read stack">
        <div className="card stack">
          <p>The file holds your notes, formula sheet, quiz, mind map, podcast script and {cards} flashcard{cards === 1 ? "" : "s"}. Your results, exam date, tutor chats and the cards made from your mistakes stay with you.</p>
          {sources > 0 && (
            <label className="check">
              <input type="checkbox" checked={withSources} onChange={(e) => setWithSources(e.target.checked)} />
              Include the text of {sources === 1 ? "my source" : `my ${sources} sources`} and the exam map
            </label>
          )}
          {sources > 0 && (
            <p className="small muted">
              {withSources
                ? "Your classmate can then use every tool on this material. Only include books, slides and papers you are allowed to pass on."
                : "Without the sources, your classmate gets everything already made, but has to add their own material for the tutor and for new notes."}
            </p>
          )}
          <a className="btn primary" href={`/api/sets/${setId}/export?what=share${withSources ? "&sources=1" : ""}`} download>Save the file</a>
          <p className="small muted">They open it with &ldquo;Open a shared subject&rdquo; on their home page.</p>
        </div>
        <section className="section stack">
          <h2 style={{ margin: 0 }}>Delete this subject</h2>
          <p className="muted">Removes {title} from {WEBSITE ? "this browser" : "this computer"}: sources, notes, flashcards and all your progress in it. It cannot be undone.</p>
          {sure ? (
            <div className="row">
              <button className="delete-now" onClick={() => void remove()}>Delete it for good</button>
              <button className="ghost" onClick={() => setSure(false)}>Keep it</button>
            </div>
          ) : (
            <div><button onClick={() => setSure(true)}>Delete this subject</button></div>
          )}
          {error && <p className="notice bad small" role="alert">{error}</p>}
        </section>
      </div>
    </>
  );
}
