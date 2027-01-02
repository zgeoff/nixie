import { defineConfig } from '@pandacss/dev';
import { sharedConfig } from './src/panda/shared-config.ts';

// Writes the style functions that every web app shares. An app's own config writes none.
export default defineConfig({
  ...sharedConfig,
  exclude: ['./src/styled-system/**'],
  include: ['./src/**/*.{ts,tsx}', './gallery/**/*.{ts,tsx}'],
  outdir: 'src/styled-system',
});
