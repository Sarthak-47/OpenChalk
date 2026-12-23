declare module "virtual:client-components" {
  const modules: Record<string, () => Promise<Record<string, unknown>>>;
  export default modules;
}
