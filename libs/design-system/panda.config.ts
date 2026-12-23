import { preset } from '@heynixie/panda-preset';
import { defineConfig } from '@pandacss/dev';

// libs/styled-system/panda.config.ts generates the functions that name each class. Keep the options
// both files have the same, or a part's classes have no CSS.
export default defineConfig({
  exclude: ['./src/generated/**'],

  // Panda reads the styles of a file only when it imports them by this name
  importMap: {
    css: '@heynixie/styled-system',
    jsx: '@heynixie/styled-system',
    patterns: '@heynixie/styled-system',
    recipes: '@heynixie/styled-system',
  },
  include: ['./src/**/*.{ts,tsx}', './.ladle/**/*.tsx'],
  jsxFramework: 'react',
  outdir: 'src/generated',
  preflight: true,
  presets: [preset],
  shorthands: false,
  strictPropertyValues: true,
  strictTokens: true,
});
