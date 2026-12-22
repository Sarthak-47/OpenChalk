import type { Occlusion } from "@/lib/occlusion-shared";

/** A picture with its labels covered. The one being asked is yellow, and opens with the answer. */
export function Occluded({ o, title, open }: { o: Occlusion; title: string; open: boolean }) {
  return (
    <div className="occluded">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/api/images/${o.image}`} alt={`${title}, with its labels covered`} />
      {o.boxes.map((b, i) => (
        <span
          key={i}
          className={i === o.target ? (open ? "cover open" : "cover target") : "cover"}
          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
        >
          {i === o.target && !open ? "?" : ""}
        </span>
      ))}
    </div>
  );
}
