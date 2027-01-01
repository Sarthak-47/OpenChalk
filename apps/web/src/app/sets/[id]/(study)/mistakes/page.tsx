import { getDb } from "@/lib/db";
import { mistakesOf } from "@/lib/mistakes";
import { MistakesView } from "./MistakesView";

export const metadata = { title: "My mistakes" };

export default async function MistakesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <MistakesView setId={id} initial={mistakesOf(getDb(), id)} />;
}
