/**
 * Writes requirements.txt: what the engine needs for maths, every version fixed and every file's hash listed.
 *   node scripts/lock-python.mjs <python.exe>
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const here = import.meta.dirname;
const project = readFileSync(path.join(here, "../../../services/engine/pyproject.toml"), "utf8");
const wants = [...project.match(/^dependencies = \[([\s\S]*?)^\]/m)[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
const report = JSON.parse(execFileSync(process.argv[2], ["-I", "-X", "utf8", "-m", "pip", "install", "--dry-run", "--ignore-installed", "--quiet", "--only-binary", ":all:", "--report", "-", ...wants], { encoding: "utf8", maxBuffer: 1e8 }));

const lines = [];
for (const { metadata } of report.install.sort((a, b) => a.metadata.name.localeCompare(b.metadata.name))) {
  const { urls } = await fetch(`https://pypi.org/pypi/${metadata.name}/${metadata.version}/json`).then((r) => r.json());
  const hashes = urls.filter((u) => u.packagetype === "bdist_wheel").map((u) => `--hash=sha256:${u.digests.sha256}`).sort();
  lines.push([`${metadata.name}==${metadata.version}`, ...hashes].join(" \\\n    "));
}
writeFileSync(path.join(here, "../requirements.txt"), `# Made by scripts/lock-python.mjs from services/engine/pyproject.toml. Do not edit.\n${lines.join("\n")}\n`);
console.log(`${lines.length} packages`);
