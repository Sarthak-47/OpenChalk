/**
 * Writes services/engine/openchalk_engine/voice_pack.json: every file the voice download fetches, with its size and hash.
 *   node scripts/lock-voice.mjs
 * The smallest set that works. librosa, SciPy and the like are only for parts of these packages the engine does not call.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import path from "node:path";

// For the Python the app ships (see python.mjs): 3.13, 64-bit Windows.
const WHEELS = [
  "onnxruntime==1.32.0", "tokenizers==0.23.3", "kokoro-onnx==0.6.1", "useful-moonshine-onnx==20251121",
  "phonemizer==3.6.0", "espeakng-loader==0.2.4", "joblib==1.6.0", "cloudpickle==3.1.3", "attrs==26.1.0", "dlinfo==2.0.0",
  "av==19.1.0", // reads MP3, M4A and video, so nobody has to install FFmpeg
  "msvc-runtime==14.51.36231", // onnxruntime needs msvcp140.dll, which a new Windows may not have
];
const ONLY = { "msvc-runtime": ["msvcp140.dll", "msvcp140_1.dll"].map((f) => `msvc_runtime-14.51.36231.data/data/${f}`) };
const fits = (f) => /-(cp313-cp313|cp3\d+-abi3|py3-none|py2\.py3-none)-(win_amd64|any)\.whl$/.test(f);

const KOKORO = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0";
const MOONSHINE = "https://huggingface.co/UsefulSensors/moonshine/resolve/48b4e427b587bcf67797a5be706d6ddc4a298149/onnx/merged/base/float";
const MODELS = [
  [`${KOKORO}/kokoro-v1.0.onnx`, "models/kokoro"],
  [`${KOKORO}/voices-v1.0.bin`, "models/kokoro"],
  [`${MOONSHINE}/encoder_model.onnx`, "models/moonshine"],
  [`${MOONSHINE}/decoder_model_merged.onnx`, "models/moonshine"],
];

const files = [];
for (const spec of WHEELS) {
  const [name, version] = spec.split("==");
  const { urls } = await fetch(`https://pypi.org/pypi/${name}/${version}/json`).then((r) => r.json());
  const wheel = urls.find((u) => u.packagetype === "bdist_wheel" && fits(u.filename));
  if (!wheel) throw new Error(`No wheel of ${spec} fits`);
  files.push({ kind: "wheel", url: wheel.url, size: wheel.size, sha256: wheel.digests.sha256, ...(ONLY[name] && { only: ONLY[name] }) });
}
for (const [url, dir] of MODELS) {
  const hash = createHash("sha256");
  let size = 0;
  for await (const chunk of (await fetch(url)).body) { hash.update(chunk); size += chunk.length; }
  files.push({ kind: "model", to: `${dir}/${url.split("/").at(-1)}`, url, size, sha256: hash.digest("hex") });
}
writeFileSync(path.join(import.meta.dirname, "../../../services/engine/openchalk_engine/voice_pack.json"), `${JSON.stringify({ files }, null, 1)}\n`);
console.log(`${files.length} files, ${Math.round(files.reduce((n, f) => n + f.size, 0) / 1e6)} MB`);
