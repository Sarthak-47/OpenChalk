import { NeedSources, PageHead } from "@/components/PageHead";
import { StartChat } from "@/app/StartChat";
import { getDb, listSources } from "@/lib/db";
import { engineHealth } from "@/lib/math/engine";
import { Lessons } from "./Lessons";

export const metadata = { title: "Worked examples" };

export default async function TutorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { stt } = await engineHealth();
  return (
    <>
      <PageHead title="Worked examples" sub="First the tutor shows you one, then you finish one, then you do one alone. When you are stuck it gives a hint, then a step." />
      <div className="read stack">
        {listSources(getDb(), id).length > 0 ? <Lessons setId={id} /> : <NeedSources setId={id} what="The tutor teaches" />}
        <StartChat setId={id} stt={stt} hint="Or paste a problem you are stuck on" />
      </div>
    </>
  );
}
