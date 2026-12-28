import { resolve } from 'node:path';
import babel from '@rolldown/plugin-babel';
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react';
import type { Plugin } from 'vite';
import { defineConfig } from 'vite';
import { themeStorageKey } from './src/system/theme/theme-storage-key.ts';
import { updateDocumentTheme } from './src/system/theme/update-document-theme.ts';

// The app calls the API on its own origin, and the dev server has no API. In development, put a proxy
// in front of both.
const webEntry: Plugin = {
  name: 'web-entry',
  transformIndexHtml: {
    order: 'pre',
    handler: (_html, context) => {
      const named = process.env['WEB_ENTRY'];

      if (named === undefined || named === '') {
        throw new Error(
          "set WEB_ENTRY to a distribution's web entry, such as WEB_ENTRY=../nixie/web/main.ts",
        );
      }

      const entry = resolve(import.meta.dirname, named);
      const path = context.server === undefined ? entry : `/@fs${entry}`;

      return [
        // The page is never blank in the wrong theme while the app loads.
        {
          tag: 'script',
          children: `(${updateDocumentTheme.toString()})(${JSON.stringify(themeStorageKey)});`,
          injectTo: 'head-prepend',
        },
        {
          tag: 'script',
          attrs: { type: 'module' },
          children: `import ${JSON.stringify(path)};`,
          injectTo: 'body',
        },
      ];
    },
  },
};

// The build is a folder of static files: index.html and hashed assets, which the distribution
// serves on the same origin as the API.
export default defineConfig({
  plugins: [webEntry, viteReact(), babel({ presets: [reactCompilerPreset()] })],
});
