"use client";

import { Copies, useLibraryState } from "@/components/Copies";
import { HERE } from "@/lib/edition";
import Link from "next/link";

/** React and Next replace the real message with one that says nothing to a student. */
const says = (m?: string) => (m && !/Minified React|Server Components render|react\.dev|digest/i.test(m) ? m : null);

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const library = useLibraryState();
  if (library && !library.whole) {
    return (
      <main className="page stack">
        <h1>Your library file is damaged</h1>
        <p>This can happen after a disk fault, or when another program changes the file. OpenChalk has not written anything to it since.</p>
        {library.copies.length > 0 ? (
          <>
            <p>These copies are whole. Going back to one keeps the damaged file beside it.</p>
            <Copies copies={library.copies} />
          </>
        ) : (
          <p>There is no copy of it {HERE}. If you saved one yourself, start with an empty library folder and add it in Settings.</p>
        )}
      </main>
    );
  }
  const text = library?.problem ?? says(error.message);
  return (
    <main className="page stack">
      <h1>Something broke on this page</h1>
      {library && !library.problem && <p className="muted">Your library was checked just now, and everything in it is fine.</p>}
      {text && <p className="notice bad small" role="alert">{text}</p>}
      <div className="row">
        <button className="primary" onClick={reset}>Try again</button>
        <Link className="btn" href="/">Home</Link>
      </div>
    </main>
  );
}
