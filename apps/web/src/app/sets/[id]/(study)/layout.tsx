import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getDb, getStudySet } from "@/lib/db";
import { SetNav } from "./SetNav";

export const dynamic = "force-dynamic";

export default async function SetLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const set = getStudySet(getDb(), id);
  if (!set) notFound();
  return (
    <div className="shell">
      <SetNav id={id} title={set.title} />
      <main className="main">{children}</main>
    </div>
  );
}
