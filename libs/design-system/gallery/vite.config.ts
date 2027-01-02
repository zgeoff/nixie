import { join } from 'node:path';
import panda from '@pandacss/dev/postcss';
import viteReact from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Serves a page that shows every part in both themes, for whoever builds one. Nothing deploys it.
export default defineConfig({
  css: {
    postcss: {
      plugins: [
        panda({ codegen: false, configPath: join(import.meta.dirname, 'panda.config.ts') }),
      ],
    },
  },
  plugins: [viteReact()],
  root: import.meta.dirname,
});
