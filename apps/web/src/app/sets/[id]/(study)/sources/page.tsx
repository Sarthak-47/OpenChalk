import { PageHead } from "@/components/PageHead";
import { getDb, listSources } from "@/lib/db";
import { Sources } from "./Sources";

export const metadata = { title: "Sources" };

export default async function SourcesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sources = listSources(getDb(), id);
  return (
    <>
      <PageHead title="Sources" sub="Your own material. Notes, cards, quizzes and the tutor are all built from it and cite it." />
      <Sources setId={id} initial={sources.map((s) => ({ id: s.id, name: s.name, kind: s.kind, chunks: s.chunks, paper: Boolean(s.is_paper) }))} />
    </>
  );
}
