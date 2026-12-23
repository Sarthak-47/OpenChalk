"use client";

import { useState } from "react";
import { Icon } from "./Icon";

/** Pick or snap a photo; returns a downscaled JPEG data URL. */
export function PhotoInput({ onChange, label = "Add a photo" }: { onChange: (dataUrl: string | null) => void; label?: string }) {
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function pick(file: File | undefined) {
    if (!file) return;
    setError("");
    const img = await createImageBitmap(file).catch(() => null);
    if (!img) return setError("This picture could not be opened. Save it as JPG or PNG and try again.");
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.85);
    setPreview(url);
    onChange(url);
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
