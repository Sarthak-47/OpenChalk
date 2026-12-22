import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { getStudySet, saveArtifact } from "./db";
import { topicKey } from "./exam-map";
import { contextWindows } from "./generate";
import { chatJson, type ProviderConfig } from "./llm/providers";
import type { MapBranch, MindMap } from "./mindmap-shared";
import { CITE_RULES, resolveCitation } from "./rag";

const MAX_BRANCHES = 8;
const MAX_LEAVES = 6;
const MAX_LABEL = 48;

const Out = z.object({
  branches: z.array(
    z.object({
      label: z.string().describe("Main topic, one to four words"),
      children: z.array(
        z.object({
          label: z.string().describe("Key idea, two to six words, no LaTeX"),
          detail: z.string().describe("One or two sentences that explain it. LaTeX for maths"),
          ref: z.string(),
          quote: z.string(),
        }),
      ),
    }),
  ),
});

const Groups = z.object({ groups: z.array(z.object({ label: z.string().describe("One to four words"), items: z.array(z.number().int()) })) });

const short = (s: string) => {
  const t = s.replace(/\$|\\/g, "").replace(/\s+/g, " ").trim();
  return t.length <= MAX_LABEL ? t : `${t.slice(0, MAX_LABEL - 1).replace(/\s+\S*$/, "")}…`;
};

/** Join branches on the same topic from different parts of the material, dropping repeats. */
export function mergeBranches(branches: MapBranch[]): MapBranch[] {
  const by = new Map<string, MapBranch>();
  const seen = new Set<string>();
  for (const b of branches) {
    const key = topicKey(b.label);
    if (!key) continue;
    const at = by.get(key) ?? { label: short(b.label), children: [] };
    for (const c of b.children) {
      const k = topicKey(c.label);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      at.children.push({ ...c, label: short(c.label) });
    }
    by.set(key, at);
  }
  return [...by.values()].filter((b) => b.children.length > 0);
}

export async function generateMindMap(db: DatabaseSync, cfg: ProviderConfig, setId: string, progress: (m: string) => void = () => {}): Promise<MindMap> {
  const title = getStudySet(db, setId)?.title ?? "";
  const wins = contextWindows(db, setId);
  const found: MapBranch[] = [];
  for (let i = 0; i < wins.length; i++) {
    progress(`Mapping the ideas: part ${i + 1} of ${wins.length}…`);
    const { branches } = await chatJson(
      cfg,
      [
        {
          role: "system",
          content: `You draw a mind map of a student's material. Give 3 to 6 main branches, each with 2 to 5 key ideas. A branch is a topic; its ideas are the laws, methods, conditions and results a student must know about it. Do not repeat an idea in two branches.\n${CITE_RULES}`,
        },
        { role: "user", content: `Subject: ${title}\n\nPassages:\n${wins[i].text}` },
      ],
      Out,
      { temperature: 0.2 },
    );
    found.push(...branches.map((b) => ({ label: b.label, children: b.children.map((c) => ({ label: c.label, detail: c.detail, citation: resolveCitation(wins[i], c.ref, c.quote) })) })));
  }
  let branches = mergeBranches(found);
  if (branches.length === 0) throw new Error("The model found nothing to map. Try again, or add more material.");
  if (branches.length > MAX_BRANCHES) {
    progress("Grouping the branches…");
    branches = await group(cfg, title, branches);
  }
  const map: MindMap = {
    generatedAt: new Date().toISOString(),
    branches: branches.slice(0, MAX_BRANCHES).map((b) => ({ ...b, children: b.children.slice(0, MAX_LEAVES) })),
  };
  saveArtifact(db, setId, "mindmap", map);
  return map;
}

/** Long material: the topics become ideas under a few wider branches. */
async function group(cfg: ProviderConfig, title: string, topics: MapBranch[]): Promise<MapBranch[]> {
  const { groups } = await chatJson(
    cfg,
    [
      { role: "system", content: "Group these topics of one subject into 4 to 8 wider branches for a mind map. Put every topic in exactly one branch, at most 6 topics in each." },
      { role: "user", content: `Subject: ${title}\n${topics.map((b, i) => `${i + 1}. ${b.label}`).join("\n")}` },
    ],
    Groups,
    { temperature: 0 },
  );
  const used = new Set<number>();
  const out = groups.map((g) => ({
    label: short(g.label),
    children: g.items.flatMap((n) => {
      const t = topics[n - 1];
      if (!t || used.has(n)) return [];
      used.add(n);
      return [{ label: t.label, detail: t.children.map((c) => `- **${c.label}**: ${c.detail}`).join("\n"), citation: t.children[0].citation }];
    }),
  }));
  return out.filter((b) => b.children.length > 0);
}
