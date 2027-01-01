import { piecesOf } from "@/lib/pictures";
import { Md } from "./Md";
import { StoredImage } from "./StoredImage";

/** A side of a flashcard: text, maths, and pictures from the library. */
export function CardText({ text, className }: { text: string; className?: string }) {
  const pieces = piecesOf(text);
  if (pieces.length === 1 && "text" in pieces[0]) return <Md className={className} text={text} />;
  return (
    <div className="stack tight">
      {pieces.map((p, i) => ("id" in p ? <div key={i} className="card-picture"><StoredImage id={p.id} alt={p.words || "Picture on this card"} /></div> : <Md key={i} className={className} text={p.text} />))}
    </div>
  );
}
