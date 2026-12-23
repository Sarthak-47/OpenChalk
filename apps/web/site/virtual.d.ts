/** When this copy of the website was built. */
declare const __BUILD__: number;
/** Which files under /maths belong to this build. */
declare const __MATHS__: string;

/** In Chrome and Edge, not yet in TypeScript's own list. */
interface FileSystemHandle {
  queryPermission(o: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(o: { mode: "readwrite" }): Promise<PermissionState>;
}
declare function showDirectoryPicker(o: { id: string; mode: "readwrite"; startIn: string }): Promise<FileSystemDirectoryHandle>;

declare module "virtual:client-components" {
  const modules: Record<string, () => Promise<Record<string, unknown>>>;
  export default modules;
}
