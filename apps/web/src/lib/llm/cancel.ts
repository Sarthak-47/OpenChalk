import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Work done for a request stops when the browser goes away. The signal
 * travels along by itself, so every model call inside picks it up.
 */
const current = new AsyncLocalStorage<AbortSignal>();

export const withCancel = <T>(signal: AbortSignal, work: () => Promise<T>): Promise<T> => current.run(signal, work);
export const cancelSignal = (): AbortSignal | undefined => current.getStore();
