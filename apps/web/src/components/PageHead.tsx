import Link from "next/link";
import type { ReactNode } from "react";

/** Page title, one line on what the page is for, and its main actions. */
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      {children && <div className="row">{children}</div>}
    </header>
  );
}

/** Shown on every tool that needs material, with the way to fix it. */
export function NeedSources({ setId, what }: { setId: string; what: string }) {
  return (
    <div className="empty">
      <p>{what} from your own material, so add some first: lecture notes, slides or a past paper.</p>
      <Link className="btn primary" href={`/sets/${setId}/sources`}>Add material</Link>
    </div>
  );
}
