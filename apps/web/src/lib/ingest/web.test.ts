import { describe, expect, it } from "vitest";
import { captionsToSegments, decodeEntities, htmlToSegments, transcriptToSegments, youtubeId } from "./web";

describe("web sources", () => {
  it("keeps the article, drops navigation, splits at headings", () => {
    const html = `<html><head><title>Thevenin &amp; Norton</title><script>evil()</script></head><body>
      <nav>Home | About | Login</nav>
      <article><h1>Thevenin's theorem</h1><p>${"Any linear circuit with sources and resistors can be replaced by a voltage source in series with a resistance. ".repeat(4)}</p>
      <h2>Finding R<sub>th</sub></h2><p>Turn off independent sources: short voltage sources, open current sources, then find the resistance seen from the terminals. 10&nbsp;k&Omega;</p></article>
      <footer>© 2026</footer></body></html>`;
    const { title, segments } = htmlToSegments(html);
    expect(title).toBe("Thevenin & Norton");
    expect(segments.map((s) => s.locator)).toEqual(["§ Thevenin's theorem", "§ Finding Rth"]);
    const all = segments.map((s) => s.text).join(" ");
    expect(all).not.toMatch(/Login|evil|© 2026/);
    expect(all).toContain("10 kΩ");
  });

  it("keeps Wikipedia maths as TeX and drops references and attribute junk", () => {
    const html = `<title>T</title><div><h2>Calculating<span>[edit]</span></h2><p>The resistance <span data-mw='{"a":"</sub>"}'><math><semantics><annotation encoding="application/x-tex">{\\displaystyle R_{\\text{Th}}}</annotation></semantics></math></span><img class="mwe-math-fallback-image-inline" alt="R"> is measured across A and B with all independent sources turned off.</p>
      <h2>References</h2><p>{{cite book |title=Circuits |publisher=McGraw-Hill}} and a long list of other references here.</p></div>`;
    const { segments } = htmlToSegments(html);
    expect(segments).toHaveLength(1);
    expect(segments[0].locator).toBe("§ Calculating");
    expect(segments[0].text).toContain("$R_{\\text{Th}}$");
    expect(segments[0].text).not.toMatch(/sub>|\[edit\]|cite book/);
  });

  it("reads a transcript copied from YouTube, with the times", () => {
    const copied = "Transcript\n0:00\nWelcome to the lecture\n0:05\n5 seconds\ntoday we look at beams\n0:40\nfirst the supports\n1:02\n1 minute, 2 seconds\nthen the loads\n1:15\nand the reactions\n1:59\nlet us begin";
    expect(transcriptToSegments(copied)).toEqual([
      { locator: "at 0:00", text: "Welcome to the lecture today we look at beams first the supports then the loads" },
      { locator: "at 1:15", text: "and the reactions let us begin" },
    ]);
    expect(transcriptToSegments("0:00 a\n0:10 b\n0:20 c\n0:30 d\n1:00:05 e")).toHaveLength(1 + 0);
    expect(transcriptToSegments("Lecture at 9:30\nBring the notes.\nExam at 14:00")).toBeNull();
  });

  it("reads TeX from Wikipedia's data-mw", () => {
    const html = `<title>T</title><div><h2>Norton</h2><p>The current is <math class="mwe-math-element" data-mw='{"name":"math","body":{"extsrc":"\\\\frac{V_\\\\mathrm{th}}{R_\\\\mathrm{th}}"}}'><mi>V</mi></math> for the short-circuited terminals of the network.</p></div>`;
    expect(htmlToSegments(html).segments[0].text).toContain("$\\frac{V_\\mathrm{th}}{R_\\mathrm{th}}$");
  });

  it("recognises YouTube links", () => {
    expect(youtubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(youtubeId("https://example.com/watch?v=x")).toBeNull();
  });

  it("groups captions into timestamped passages", () => {
    const lines = Array.from({ length: 30 }, (_, i) => ({ start: i * 5, text: `line ${i}` }));
    const segs = captionsToSegments(lines);
    expect(segs[0].locator).toBe("at 0:00");
    expect(segs[1].locator).toBe("at 1:05");
    expect(decodeEntities("&#8486; &#x3A9;")).toBe("Ω Ω");
  });

  it("is not held up by a page made to be slow", () => {
    const t = performance.now();
    for (const tag of ["<math>", "<script>", "<!--", "<h2>", "<title>", "<svg>", '<a "']) htmlToSegments(`<body>${tag.repeat(60_000)}</body>`);
    expect(performance.now() - t).toBeLessThan(4000);
  });
});
