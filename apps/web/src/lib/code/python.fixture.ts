import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { loadPyodide } from "pyodide";

/** The same Python and tracer.py as in the browser, for tests. */
export async function startPython() {
  const py = await loadPyodide({ jsglobals: {} as never });
  for (const f of ["tracer.py", "sqlsteps.py"]) py.FS.writeFile(`/${f}`, readFileSync(new URL(`../../../public/code/${f}`, import.meta.url), "utf8"));
  const numpy = new URL("../../../public/python/numpy.zip", import.meta.url);
  if (!existsSync(numpy)) execFileSync(process.execPath, [fileURLToPath(new URL("../../../python.mjs", import.meta.url))]);
  py.unpackArchive(new Uint8Array(readFileSync(numpy)), "wheel");
  const handle = py.runPython("import sys; sys.path.insert(0, '/'); import tracer, sqlsteps; tracer.JOBS.update(sqlsteps.JOBS); tracer.handle") as (job: string, tell?: (n: number) => void) => string;
  return <T>(job: object, tell: (n: number) => void = () => {}): T => JSON.parse(handle(JSON.stringify(job), tell)) as T;
}
