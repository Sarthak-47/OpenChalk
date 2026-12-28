"use client";

import { useState } from "react";
import { Icon } from "./Icon";
import { shrinkPhoto } from "@/lib/photo";

/** Pick or snap a photo; returns a downscaled JPEG data URL. */
export function PhotoInput({ onChange, label = "Add a photo" }: { onChange: (dataUrl: string | null) => void; label?: string }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function pick(file: File | undefined) {
    if (!file) return;
    setError("");
    try {
      const url = await shrinkPhoto(file);
      setPreview(url);
      onChange(url);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="row">
      <label className="btn file-btn">
        <Icon name="camera" /> {label}
        <input type="file" accept="image/*" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void pick(f); }} />
      </label>
      {error && <p className="small notice bad" role="alert">{error}</p>}
      {preview && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt="Selected photo" style={{ height: 48, borderRadius: 6 }} />
          <button type="button" className="ghost" onClick={() => { setPreview(null); onChange(null); }}>Remove</button>
        </>
      )}
    </div>
  );
}
