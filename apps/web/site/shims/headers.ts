/** The browser already keeps the student's own time, so there is no time zone cookie to read. */
export const cookies = async () => ({ get: (_name: string): { value: string } | undefined => undefined });
