import { preset } from '@heynixie/panda-preset';
import { defineConfig } from '@pandacss/dev';

// libs/design-system/panda.config.ts repeats each option that changes a class name. Keep them the
// same, or a part's classes have no CSS.
export default defineConfig({
  exclude: [],
  include: [],
  jsxFramework: 'react',
  outdir: 'src/generated',
  preflight: true,
  presets: [preset],
  shorthands: false,
  strictPropertyValues: true,
  strictTokens: true,
});
