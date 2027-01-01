import { getArtifact, getDb, listSources } from "@/lib/db";
import { syllabusFor, type Syllabus } from "@/lib/syllabus";
import { writeSyllabus } from "@/lib/syllabus-text";
import { SyllabusView } from "./SyllabusView";

export const metadata = { title: "Syllabus" };

export default async function SyllabusPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const saved = getArtifact<Syllabus>(db, id, "syllabus");
  const sources = listSources(db, id).filter((s) => !s.is_paper).map((s) => ({ id: s.id, name: s.name }));
  return <SyllabusView setId={id} initial={syllabusFor(db, id)} text={saved ? writeSyllabus(saved.units) : ""} sources={sources} />;
}
