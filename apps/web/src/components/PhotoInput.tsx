"use client";

import { useState } from "react";
import { Icon } from "./Icon";

/** Pick or snap a photo; returns a downscaled JPEG data URL. */
export function PhotoInput({ onChange, label = "Add a photo", camera = true }: { onChange: (dataUrl: string | null) => void; label?: string; /** Open the camera first on phones. */ camera?: boolean }) {
  const [preview, setPreview] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
    const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
    canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", 0.85);
    setPreview(url);
    onChange(url);
  }

  return (
    <div className="row">
      <label className="btn">
        <Icon name="camera" /> {label}
        <input type="file" accept="image/*" capture={camera ? "environment" : undefined} hidden onChange={(e) => pick(e.target.files?.[0])} />
      </label>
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
