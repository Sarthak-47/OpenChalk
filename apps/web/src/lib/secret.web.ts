/** The website has no place safer than the library itself, so a key is kept as it is. Settings says where. */
export const isSealed = (_value: string) => false;
export const canSeal = () => false;
export const seal = (value: string) => value;
export const unseal = (value: string): string | undefined => value;
