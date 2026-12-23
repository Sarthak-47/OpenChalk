"use client";

import { HERE } from "@/lib/edition";
import Link from "next/link";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="page stack">
      <h1>Something broke on this page</h1>
      <p className="muted">Your subjects and results are saved {HERE} and are not affected.</p>
      {error.message && <p className="notice bad small" role="alert">{error.message}</p>}
      <div className="row">
        <button className="primary" onClick={reset}>Try again</button>
        <Link className="btn" href="/">Home</Link>
      </div>
    </main>
  );
}
