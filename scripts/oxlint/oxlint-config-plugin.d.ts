// The shared lint config ships its plugin with no types.
declare module '@zgeoff/oxlint-config/plugin' {
  const plugin: unknown;

  export default plugin;
}
