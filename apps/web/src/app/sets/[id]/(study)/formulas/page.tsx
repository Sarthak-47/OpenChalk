import { getArtifact, getDb, listSources } from "@/lib/db";
import type { Formula } from "@/lib/generate";
import { FormulasView } from "./FormulasView";

export const metadata = { title: "Formula sheet" };

export default async function FormulasPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = getDb();
  const f = getArtifact<{ formulas: Formula[] }>(db, id, "formulas");
  return <FormulasView setId={id} initial={f?.formulas ?? []} hasSources={listSources(db, id).length > 0} />;
}
