import Link from "next/link";

export const metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <main className="page stack">
      <h1>This page has been wiped</h1>
      <p className="muted">There is nothing at this address. The subject may have been deleted, or the link is from another computer.</p>
      <Link className="btn primary" href="/">Go to your subjects</Link>
    </main>
  );
}
