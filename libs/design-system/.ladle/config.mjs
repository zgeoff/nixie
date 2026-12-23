const config = {
  addons: { theme: { defaultState: 'dark', enabled: true } },
  stories: 'src/**/*.stories.tsx',
  viteConfig: new URL('../vite.config.ts', import.meta.url).pathname,
};

export default config;
