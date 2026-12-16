import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { chunkSegments } from "./chunk";
import { detectKind, extractPlainText, extractPptx } from "./extract";

describe("ingestion", () => {
  it("detects file kinds", () => {
    expect(detectKind("lecture.PDF")).toBe("pdf");
    expect(detectKind("slides.pptx")).toBe("pptx");
    expect(detectKind("lecture-3.mp4")).toBe("audio");
    expect(detectKind("voice memo.m4a")).toBe("audio");
    expect(detectKind("clip", "video/webm")).toBe("audio");
    expect(detectKind("notes.md")).toBe("text");
    expect(detectKind("board.jpg")).toBe("image");
    expect(detectKind("archive.zip")).toBeNull();
  });

  it("keeps locators when chunking and never mixes them", () => {
    const chunks = chunkSegments(
      [
        { locator: "p. 1", text: "Kirchhoff's current law.\n\nSum of currents is zero." },
        { locator: "p. 2", text: "Kirchhoff's voltage law." },
      ],
      40,
    );
    expect(chunks.map((c) => c.locator)).toEqual(["p. 1", "p. 1", "p. 2"]);
  });

  it("splits plain text into located segments", () => {
    const segs = extractPlainText("a\n\nb\n\nc");
    expect(segs[0]).toEqual({ locator: "¶ 1–3", text: "a\n\nb\n\nc" });
  });

  it("reads slide text and speaker notes from a .pptx in slide order", async () => {
    const zip = new JSZip();
    const slide = (t: string) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`;
    zip.file("ppt/slides/slide10.xml", slide("Thevenin &amp; Norton"));
    zip.file("ppt/slides/slide2.xml", slide("Ohm's law"));
    zip.file("ppt/notesSlides/notesSlide2.xml", slide("V = IR"));
    const data = await zip.generateAsync({ type: "uint8array" });
    const segs = await extractPptx(data);
    expect(segs.map((s) => s.locator)).toEqual(["slide 2", "slide 10"]);
    expect(segs[0].text).toContain("Speaker notes:\nV = IR");
    expect(segs[1].text).toBe("Thevenin & Norton");
  });
});
