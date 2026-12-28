"use client";

import type { TextBox } from "./slide-marks";

/** The pages of a PDF, drawn in the browser with the reader that also takes its text. */

export interface Pdf {
  pages: number;
  /** Draw a page `width` pixels wide. Returns its shape and where its words are, in a box 1000 wide. */
  draw: (page: number, canvas: HTMLCanvasElement, width: number, signal: AbortSignal) => Promise<{ ratio: number; words: TextBox[] }>;
  close: () => void;
}

export async function openPdf(data: Uint8Array): Promise<Pdf> {
  const { getDocumentProxy } = await import("unpdf");
  const doc = await getDocumentProxy(data);
  return {
    pages: doc.numPages,
    async draw(n, canvas, width, signal) {
      const page = await doc.getPage(n);
      const size = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: width / size.width });
      // Drawn aside and copied when ready, so the last page stays in view until then.
      const sheet = Object.assign(document.createElement("canvas"), { width: Math.round(viewport.width), height: Math.round(viewport.height) });
      const job = page.render({ canvas: sheet, viewport });
      signal.addEventListener("abort", () => job.cancel(), { once: true });
      await job.promise;
      signal.throwIfAborted();
      canvas.width = sheet.width;
      canvas.height = sheet.height;
      canvas.getContext("2d")!.drawImage(sheet, 0, 0);
      const { items } = await page.getTextContent();
      signal.throwIfAborted();
      const flat = page.getViewport({ scale: 1000 / size.width });
      const words = items.flatMap((i) => {
        if (!("str" in i) || !i.str.trim()) return [];
        const [x, y] = flat.convertToViewportPoint(i.transform[4], i.transform[5]);
        const h = (i.height || Math.hypot(i.transform[2], i.transform[3])) * flat.scale;
        return [{ text: i.str, x, y: y - h * 0.85, w: i.width * flat.scale, h: h * 1.1 }];
      });
      return { ratio: size.width / size.height, words };
    },
    close: () => void doc.loadingTask.destroy(),
  };
}
