/** No server, so nobody else can call the API: requests never leave the page. */
export const refusal = () => null;
export const refuse = (_req: Request): Response | null => null;
