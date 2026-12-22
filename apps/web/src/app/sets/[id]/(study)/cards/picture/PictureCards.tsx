"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { PageHead } from "@/components/PageHead";
import { PhotoInput } from "@/components/PhotoInput";
import { postJson } from "@/lib/client";
import { boxFrom, tooSmall, type Box } from "@/lib/occlusion-shared";

type Labelled = Box & { id: number; label: string };
type Point = { x: number; y: number };

/** Draw covers over the labels of a diagram, and name what is under each. */
export function PictureCards({ setId }: { setId: string }) {
  const router = useRouter();
  const [image, setImage] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [boxes, setBoxes] = useState<Labelled[]>([]);
  const [drag, setDrag] = useState<{ from: Point; to: Point } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const area = useRef<HTMLDivElement>(null);
  const inputs = useRef(new Map<number, HTMLInputElement>());
  const nextId = useRef(1);
  const newest = boxes.at(-1)?.id;

  useEffect(() => {
    if (newest) inputs.current.get(newest)?.focus({ preventScroll: true });
  }, [newest]);

  const at = (e: React.PointerEvent): Point => {
    const r = area.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const style = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` });
  const ready = title.trim() && boxes.length > 0 && boxes.every((b) => b.label.trim());

  async function save() {
    setBusy(true);
    setError("");
    try {
      await postJson(`/api/sets/${setId}/cards/occlusion`, { title, image, boxes: boxes.map(({ x, y, w, h, label }) => ({ x, y, w, h, label })) });
      router.push(`/sets/${setId}/cards`);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <>
      <PageHead title="Picture cards" sub="Cover the labels on a diagram. Each cover becomes a flashcard that asks what is underneath.">
        <Link className="btn ghost" href={`/sets/${setId}/cards`}><Icon name="back" /> Flashcards</Link>
      </PageHead>
      <div className="read stack">
        <PhotoInput label={image ? "Use another picture" : "Choose a picture"} camera={false} onChange={(url) => { setImage(url); setBoxes([]); }} />
        {image && (
          <>
            <p>Drag across a label to cover it, then type what it says.</p>
            <div
              ref={area}
              className="occluded drawing"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({ from: at(e), to: at(e) });
              }}
              onPointerMove={(e) => drag && setDrag({ ...drag, to: at(e) })}
              onPointerUp={(e) => {
                if (!drag) return;
                const b = boxFrom(drag.from, at(e));
                setDrag(null);
                if (!tooSmall(b)) setBoxes([...boxes, { ...b, id: nextId.current++, label: "" }]);
              }}
              onPointerCancel={() => setDrag(null)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={image} alt="The picture to cover" draggable={false} />
              {boxes.map((b, i) => <span key={b.id} className="cover numbered" style={style(b)}><b>{i + 1}</b></span>)}
              {drag && <span className="cover target" style={style(boxFrom(drag.from, drag.to))} />}
            </div>
            <div>
              <label htmlFor="pic-title">What is this a picture of?</label>
              <input id="pic-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Parts of a centrifugal pump" />
            </div>
            {boxes.length > 0 && (
              <ol className="cover-list">
                {boxes.map((b, i) => (
                  <li key={b.id} className="row">
                    <span className="hand" aria-hidden="true">{i + 1}</span>
                    <input
                      ref={(el) => { if (el) inputs.current.set(b.id, el); else inputs.current.delete(b.id); }}
                      className="grow"
                      value={b.label}
                      onChange={(e) => setBoxes(boxes.map((x) => (x.id === b.id ? { ...x, label: e.target.value } : x)))}
                      placeholder="What is under this cover?"
                      aria-label={`What is under cover ${i + 1}`}
                    />
                    <button className="ghost icon-only" aria-label={`Remove cover ${i + 1}`} onClick={() => setBoxes(boxes.filter((x) => x.id !== b.id))}><Icon name="cross" /></button>
                  </li>
                ))}
              </ol>
            )}
            {error && <p className="notice bad small">{error}</p>}
            <button className="primary" disabled={!ready || busy} onClick={save}>
              {busy && <span className="spinner" />} {boxes.length > 0 ? `Make ${boxes.length} card${boxes.length === 1 ? "" : "s"}` : "Make cards"}
            </button>
          </>
        )}
      </div>
    </>
  );
}
