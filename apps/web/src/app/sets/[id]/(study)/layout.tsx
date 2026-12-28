import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { CSSProperties, ReactNode } from "react";
import { boardOf } from "@/lib/chats";
import { getDb, getStudySet } from "@/lib/db";
import { StudyBar } from "./StudyBar";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const title = getStudySet(getDb(), (await params).id)?.title ?? "OpenChalk";
  return { title: { absolute: `${title} · OpenChalk`, template: `%s · ${title} · OpenChalk` } };
}

export default async function SetLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const set = getStudySet(db, id);
  if (!set) notFound();
  return (
    <>
      <StudyBar id={id} title={set.title} />
      <main className="main" id="main" tabIndex={-1} style={{ "--slate": boardOf(db, id) } as CSSProperties}>{children}</main>
    </>
  );
}
