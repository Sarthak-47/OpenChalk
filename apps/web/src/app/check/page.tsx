import { SolveStart } from "@/components/SolveStart";
import { TopBar } from "@/components/TopBar";

export const metadata = { title: "Check my working" };

export default function CheckPage() {
  return (
    <>
      <TopBar title="New chat" heading={false} />
      <main className="start" id="main" tabIndex={-1} style={{ paddingTop: 10 }}>
        <h1>Check my working</h1>
        <p className="lead">Give the problem and what you have so far. Each line gets a tick or a cross, and the first slip is pointed out without giving the answer away.</p>
        <SolveStart />
      </main>
    </>
  );
}
