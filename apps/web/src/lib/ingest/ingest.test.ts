import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { chunkSegments } from "./chunk";
import { detectKind, extractDocx, extractPlainText, extractPptx } from "./extract";
import { maybeScanned } from "./index";
import { ommlToLatex } from "./omml";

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

  it("reads slides as they are shown, each with its own notes and equations", async () => {
    const zip = new JSZip();
    const slide = (t: string) => `<p:sld><a:p><a:r><a:t>${t}</a:t></a:r></a:p></p:sld>`;
    const rels = (...r: string[]) => `<Relationships>${r.join("")}</Relationships>`;
    // Made second, shown first. Notes are numbered in the order they were written.
    zip.file("ppt/presentation.xml", `<p:presentation><p:sldIdLst><p:sldId id="256" r:id="rId9"/><p:sldId id="257" r:id="rId8"/></p:sldIdLst></p:presentation>`);
    zip.file("ppt/_rels/presentation.xml.rels", rels(`<Relationship Id="rId8" Type="x/slide" Target="slides/slide1.xml"/>`, `<Relationship Id="rId9" Type="x/slide" Target="slides/slide2.xml"/>`));
    zip.file("ppt/slides/slide1.xml", `<p:sld><a:p><a:r><a:t>Power </a:t></a:r><mc:AlternateContent><mc:Choice><a14:m><m:oMath><m:r><m:t>P</m:t></m:r><m:r><m:t>=</m:t></m:r><m:sSup><m:e><m:r><m:t>I</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup><m:r><m:t>R</m:t></m:r></m:oMath></a14:m></mc:Choice><mc:Fallback><a:t>[image]</a:t></mc:Fallback></mc:AlternateContent></a:p></p:sld>`);
    zip.file("ppt/slides/slide2.xml", slide("Thevenin &amp; Norton"));
    zip.file("ppt/slides/_rels/slide1.xml.rels", rels(`<Relationship Id="rId2" Type="x/notesSlide" Target="../notesSlides/notesSlide1.xml"/>`));
    zip.file("ppt/slides/_rels/slide2.xml.rels", rels());
    zip.file("ppt/notesSlides/notesSlide1.xml", slide("Heat in the wire") + `<a:p><a:fld type="slidenum"><a:t>2</a:t></a:fld></a:p>`);
    const segs = await extractPptx(await zip.generateAsync({ type: "uint8array" }));
    expect(segs).toEqual([
      { locator: "slide 1", text: "Thevenin & Norton" },
      { locator: "slide 2", text: "Power $P=I^{2}R$\n\nSpeaker notes:\nHeat in the wire" },
    ]);
  });

  it("keeps the equations of a Word file, in their place", async () => {
    const zip = new JSZip();
    const r = (t: string) => `<m:r><m:t>${t}</m:t></m:r>`;
    zip.file("[Content_Types].xml", `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`);
    zip.file("_rels/.rels", `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`);
    zip.file("word/document.xml", `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body><w:p><w:r><w:t xml:space="preserve">Fourier law is </w:t></w:r><m:oMath>${r("q=-k")}<m:f><m:num>${r("dT")}</m:num><m:den>${r("dx")}</m:den></m:f></m:oMath><w:r><w:t xml:space="preserve"> for one dimension, when a &lt; b.</w:t></w:r></w:p></w:body></w:document>`);
    const segs = await extractDocx(await zip.generateAsync({ type: "uint8array" }));
    expect(segs[0].text).toBe("Fourier law is $q=-k\\frac{dT}{dx}$ for one dimension, when a < b.");
  });

  it("turns Office maths into LaTeX", () => {
    const r = (t: string) => `<m:r><m:t>${t}</m:t></m:r>`;
    const e = (x: string) => `<m:e>${x}</m:e>`;
    expect(ommlToLatex(`<m:oMath><m:nary><m:naryPr><m:chr m:val="∑"/></m:naryPr><m:sub>${r("i=1")}</m:sub><m:sup>${r("n")}</m:sup>${e(`<m:sSub>${e(r("𝑥"))}<m:sub>${r("i")}</m:sub></m:sSub>`)}</m:nary></m:oMath>`)).toBe("\\sum_{i=1}^{n} x_{i}");
    expect(ommlToLatex(`<m:oMath><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/>${e(r("2gh"))}</m:rad></m:oMath>`)).toBe("\\sqrt{2gh}");
    expect(ommlToLatex(`<m:oMath><m:d><m:dPr><m:begChr m:val="["/><m:endChr m:val="]"/></m:dPr>${e(`<m:m><m:mr>${e(r("1"))}${e(r("2"))}</m:mr><m:mr>${e(r("3"))}${e(r("4"))}</m:mr></m:m>`)}</m:d></m:oMath>`)).toBe("\\left[\\begin{matrix}1 & 2 \\\\ 3 & 4\\end{matrix}\\right]");
    expect(ommlToLatex(`<m:oMath><m:func><m:fName>${r("sin")}</m:fName>${e(r("θ"))}</m:func></m:oMath>`)).toBe("\\sin θ");
  });

  it("suspects a page with nothing but a footer, not a page of text", () => {
    const text = "Heat flows from hot to cold through the wall at a rate set by the conductivity. ".repeat(6);
    const footer = (n: number) => `Department of Mechanical Engineering, Heat Transfer notes, scanned 2019, page ${n}`;
    expect(maybeScanned(["", footer(2), footer(3), text])).toEqual([{ page: 0, sure: true }, { page: 1, sure: false }, { page: 2, sure: false }]);
  });

  it("cuts a long paragraph after a sentence, never inside a word", () => {
    const text = "Convection carries heat away. ".repeat(20).trim();
    const chunks = chunkSegments([{ locator: "p. 1", text }], 100);
    expect(chunks.map((c) => c.text).join(" ")).toBe(text);
    expect(chunks.every((c) => c.text.length <= 100 && c.text.endsWith("."))).toBe(true);
  });
});
