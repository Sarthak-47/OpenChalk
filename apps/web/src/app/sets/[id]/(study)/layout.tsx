import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getDb, getStudySet } from "@/lib/db";
import { SetNav } from "./SetNav";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const title = getStudySet(getDb(), (await params).id)?.title ?? "OpenChalk";
  return { title: { absolute: `${title} · OpenChalk`, template: `%s · ${title} · OpenChalk` } };
}

export default async function SetLayout({ children, params }: { children: ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const set = getStudySet(getDb(), id);
  if (!set) notFound();
  return (
    <div className="shell">
      <a className="skip" href="#main">Skip to the page</a>
      <SetNav id={id} title={set.title} />
      <main className="main" id="main" tabIndex={-1}>{children}</main>
    </div>
  );
}
