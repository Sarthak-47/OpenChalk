import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getDb, getStudySet } from "@/lib/db";
import { SetTabs } from "./SetTabs";

export const dynamic = "force-dynamic";

export default async function SetLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const set = getStudySet(getDb(), id);
  if (!set) notFound();
  return (
    <main className="page wide">
      <div className="set-head">
        <h1 style={{ margin: 0 }}>{set.title}</h1>
        {set.subject && <span className="muted">{set.subject}</span>}
      </div>
      <SetTabs id={id} />
      {children}
    </main>
  );
}
