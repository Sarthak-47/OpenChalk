import { PageHead } from "@/components/PageHead";
import { SolveStart } from "@/components/SolveStart";

export const metadata = { title: "Solve" };

export default async function SolvePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ topic?: string }> }) {
  return (
    <>
      <PageHead title="Solve and check working" sub="Learn the method, not just the answer. Numbers come from a calculator, not from the AI, and are worked out a second way before they get a tick. A tick is good evidence, not proof." />
      <div className="read"><SolveStart setId={(await params).id} topic={(await searchParams).topic?.slice(0, 200)} /></div>
    </>
  );
}
