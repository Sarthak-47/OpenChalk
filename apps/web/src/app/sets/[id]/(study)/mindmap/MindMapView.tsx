"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Cite } from "@/components/Cite";
import { useGenerate } from "@/components/Generate";
import { Icon } from "@/components/Icon";
import { Md } from "@/components/Md";
import { NeedSources, PageHead } from "@/components/PageHead";
import { layoutMindMap, MAP_W, SIZES, type MapLeaf, type MindMap } from "@/lib/mindmap-shared";

export function MindMapView({ setId, title, initial, hasSources }: { setId: string; title: string; initial: MindMap | null; hasSources: boolean }) {
  const [map, setMap] = useState(initial);
  const [open, setOpen] = useState<MapLeaf | null>(null);
  const gen = useGenerate<MindMap>(setId);
  const layout = useMemo(() => (map ? layoutMindMap(map) : null), [map]);
  const make = async () => {
    const m = await gen.run({ kind: "mindmap" });
    if (m) {
      setMap(m);
      setOpen(null);
    }
  };
  const box = (x: number, y: number, w: number) => ({ x, y: y - SIZES.h / 2, width: w, height: SIZES.h });

  return (
    <>
      <PageHead title="Mind map" sub="The whole subject on one board. Pick any idea to see what it means and where it comes from.">
        {map && <button disabled={gen.busy} onClick={make}>Draw it again</button>}
      </PageHead>
      <div className="stack">
        {gen.status}
        {!map && !hasSources && <NeedSources setId={setId} what="The mind map is drawn" />}
        {!map && hasSources && !gen.busy && (
          <div className="empty">
            <p>See how the topics in your material fit together.</p>
            <button className="primary" onClick={make}>Draw my mind map</button>
          </div>
        )}
        {map && layout && (
          <>
            <svg className="mindmap" viewBox={`0 0 ${MAP_W} ${layout.h}`} role="group" aria-label={`Mind map of ${title}`}>
              {layout.links.map((d, i) => <path key={i} d={d} />)}
              <foreignObject {...box(MAP_W / 2 - SIZES.centre / 2, layout.h / 2, SIZES.centre)} style={{ overflow: "visible" }}>
                <div className="mm centre">{title}</div>
              </foreignObject>
              {layout.nodes.map((n) => (
                <foreignObject key={n.key} {...box(n.x, n.y, n.w)}>
                  {n.leaf ? (
                    <button className={`mm leaf ${n.side < 0 ? "left" : ""}`} aria-pressed={open === n.leaf} onClick={() => setOpen(open === n.leaf ? null : n.leaf!)}><span>{n.label}</span></button>
                  ) : (
                    <div className="mm branch"><span>{n.label}</span></div>
                  )}
                </foreignObject>
              ))}
            </svg>
            <div className="mindmap-list">
              {map.branches.map((b) => (
                <section key={b.label}>
                  <h2 className="hand">{b.label}</h2>
                  <ul>{b.children.map((c) => <li key={c.label}><button className="ghost" aria-pressed={open === c} onClick={() => setOpen(open === c ? null : c)}>{c.label}</button></li>)}</ul>
                </section>
              ))}
            </div>
            {open && (
              <aside className="mm-detail" aria-live="polite">
                <div className="row between top">
                  <h2>{open.label}</h2>
                  <button className="ghost icon-only" aria-label="Close" onClick={() => setOpen(null)}><Icon name="cross" /></button>
                </div>
                <Md text={open.detail} />
                <div className="row">
                  <Link className="btn primary" href={`/sets/${setId}/live?topic=${encodeURIComponent(open.label)}`}>Learn it with the live tutor</Link>
                  <Link className="btn" href={`/sets/${setId}/teach?topic=${encodeURIComponent(open.label)}`}>Teach it back</Link>
                  <Cite c={open.citation} />
                </div>
              </aside>
            )}
          </>
        )}
      </div>
    </>
  );
}
