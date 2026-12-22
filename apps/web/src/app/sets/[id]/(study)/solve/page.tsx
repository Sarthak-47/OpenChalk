import { SolveView } from "./SolveView";

export default async function SolvePage({ params }: { params: Promise<{ id: string }> }) {
  return <SolveView setId={(await params).id} />;
}
