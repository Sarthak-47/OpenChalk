"use client";

import { useEffect, useState } from "react";

/** A picture kept in the library. There is no server to load it from, so it becomes a blob address. */
export function StoredImage({ id, alt }: { id: string; alt: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let url = "";
    let gone = false;
    void fetch(`/api/images/${id}`).then((r) => r.blob()).then((b) => {
      if (!gone) setSrc((url = URL.createObjectURL(b)));
    });
    return () => {
      gone = true;
      URL.revokeObjectURL(url);
    };
  }, [id]);
  return <img src={src} alt={alt} />;
}
