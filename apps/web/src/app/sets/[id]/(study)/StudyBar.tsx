"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@/components/Icon";
import { MenuButton } from "@/components/TopBar";

/** The subject's name above its pages: the title on its own page, the way back on the others. */
export function StudyBar({ id, title }: { id: string; title: string }) {
  const root = usePathname() === `/sets/${id}`;
  return (
    <header className="top">
      <MenuButton />
      <div className="crumbs">{root ? <h1>{title}</h1> : <Link href={`/sets/${id}`}>{title}</Link>}</div>
      {root && <Link className="btn" href={`/sets/${id}/share`}><Icon name="share" /><span className="btn-label">Share</span><span className="sr-only"> this subject</span></Link>}
    </header>
  );
}
