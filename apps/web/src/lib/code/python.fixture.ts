import { readFileSync } from "node:fs";
import { loadPyodide } from "pyodide";

/** The same Python and tracer.py as in the browser, for tests. */
export async function startPython() {
  const py = await loadPyodide({ jsglobals: {} as never });
  py.FS.writeFile("/tracer.py", readFileSync(new URL("../../../public/code/tracer.py", import.meta.url), "utf8"));
  const handle = py.runPython("import sys; sys.path.insert(0, '/'); import tracer; tracer.handle") as (job: string, tell?: (n: number) => void) => string;
  return <T>(job: object, tell: (n: number) => void = () => {}): T => JSON.parse(handle(JSON.stringify(job), tell)) as T;
}
