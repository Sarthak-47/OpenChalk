/** The Python engine only exists in the desktop app. */
const none = { ok: false, stt: false, tts: false, sympy: false };
export type Computed = { ok: true; latex: string; text: string; numbers: number[] } | { ok: false; error: string };
export const engineHealth = async () => none;
export const NO_LOCAL_STT = "Recordings are transcribed on your own computer, which needs the OpenChalk app. Here, paste the transcript under Paste text.";
export async function transcribeRecording(): Promise<{ locator: string; text: string }[]> {
  throw new Error(NO_LOCAL_STT);
}
export const compute = async (_steps: string[]): Promise<Computed[] | null> => null;
export const symbolicEqual = async (_a: string, _b: string): Promise<boolean | null> => null;
