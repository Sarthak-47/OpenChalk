/**
 * Work done for a request stops when the browser goes away. The signal rides
 * on the provider config, which every model call already receives. (It used to
 * be AsyncLocalStorage, which browsers do not have.) A symbol key survives
 * {...cfg} and is left out of JSON.
 */
const SIGNAL = Symbol("cancel");

export const withCancel = <T extends object>(cfg: T, signal?: AbortSignal): T => (signal ? { ...cfg, [SIGNAL]: signal } : cfg);
export const cancelSignal = (cfg: object): AbortSignal | undefined => (cfg as { [SIGNAL]?: AbortSignal })[SIGNAL];
