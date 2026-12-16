"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { postJson } from "@/lib/client";

/** One click to a ready-made study set, so a new user can try everything. */
export function DemoButton({ primary = false }: { primary?: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <button
        className={primary ? "primary" : ""}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const { id } = await postJson<{ id: string }>("/api/demo", {});
            router.push(`/sets/${id}/cards`);
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        {busy && <span className="spinner" />} Try a demo set
      </button>
      {error && <span className="small bad">{error}</span>}
    </>
  );
}
