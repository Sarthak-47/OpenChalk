import { getDb, listSources } from "@/lib/db";
import { engineHealth } from "@/lib/math/engine";
import { LiveTutor } from "./LiveTutor";

export default async function LivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const engine = await engineHealth();
  return <LiveTutor setId={id} hasSources={listSources(getDb(), id).length > 0} engine={{ stt: engine.stt, tts: engine.tts }} />;
}
