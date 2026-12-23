"use client";

import { useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { chooseFolder, forgetFolder, keeping, wakeFolder } from "../../site/keep";
import { Icon } from "./Icon";

const useKeeping = () => useSyncExternalStore(keeping.subscribe, keeping.get);
const when = (iso: string) => new Date(iso).toLocaleString(undefined, { day: "numeric", month: "long", hour: "numeric", minute: "2-digit" });

function useWork() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const go = (work: () => Promise<void>) => async () => {
    setBusy(true);
    setError("");
    await work().catch((e: Error) => setError(e.message));
    setBusy(false);
  };
  return { busy, error, go };
}

/** In Settings: a folder that always holds a copy. */
export function FolderCopies() {
  const k = useKeeping();
  const { busy, error, go } = useWork();
  const wrong = error || k.error;
  return (
    <div className="stack">
      <p>
        Your work is saved in this browser only. Clearing the browser&apos;s data removes it.{" "}
        {k.able
          ? "Choose a folder and OpenChalk will keep a copy there. If Drive, OneDrive or Dropbox syncs that folder, choose it on your other computer too and your work joins up."
          : "Save a copy now and then. OpenChalk reminds you when it has been a week."}
      </p>
      {k.folder && !k.folder.asleep && (
        <p className="notice small" role="status">
          Copies go to “{k.folder.name}”{k.lastCopy ? `. Last saved ${when(k.lastCopy)}.` : "."}
        </p>
      )}
      {k.able && (
        <div className="row">
          {k.folder?.asleep && <button className="primary" disabled={busy} onClick={go(wakeFolder)}>Keep saving in “{k.folder.name}”</button>}
          <button disabled={busy} onClick={go(chooseFolder)}>{busy && <span className="spinner" />} {k.folder ? "Choose another folder" : "Choose a folder"}</button>
          {k.folder && <button className="ghost" disabled={busy} onClick={go(forgetFolder)}>Stop</button>}
        </div>
      )}
      {wrong && <p className="notice bad small" role="alert">{wrong}</p>}
    </div>
  );
}

/** On the home page, and only when there is something to do. */
export function CopyReminder() {
  const k = useKeeping();
  const { busy, error, go } = useWork();
  if (k.folder?.asleep)
    return (
      <div className="notice warn small stack" role="status">
        <p>Your browser wants your OK before OpenChalk can go on saving copies in “{k.folder.name}”.</p>
        <div><button disabled={busy} onClick={go(wakeFolder)}><Icon name="check" /> Keep saving there</button></div>
        {error && <p>{error}</p>}
      </div>
    );
  if (k.error) return <p className="notice bad small" role="alert">{k.error} <Link href="/settings">Open Settings</Link></p>;
  if (!k.overdue) return null;
  return (
    <p className="notice warn small" role="status">
      {k.lastCopy ? `Your last copy is from ${when(k.lastCopy)}, and you have done more since.` : "Your work is saved in this browser only, and there is no copy of it yet."}{" "}
      <Link href="/settings">Save a copy</Link>
    </p>
  );
}
