import { SolveView } from "./SolveView";

export const metadata = { title: "Solve" };

export default async function SolvePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ topic?: string }> }) {
  return <SolveView setId={(await params).id} topic={(await searchParams).topic?.slice(0, 200)} />;
}
