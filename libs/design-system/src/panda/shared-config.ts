import { join } from 'node:path';
import type { Config } from '@pandacss/dev';
import { preset } from './preset.ts';

const packageSource = join(import.meta.dirname, '..');

// Spread it into the Panda config of every web app. Each option here changes a class name or the
// reset, so an app that sets one of them itself gets classes with no CSS.
export const sharedConfig: Config = {
  importMap: { css: ['@heynixie/design-system/css', 'styled-system/css'] },
  jsxFramework: 'react',
  preflight: true,
  presets: [preset],
  shorthands: false,
};

// Put these beside the app's own globs, so the app's CSS holds the styles of each part.
export const designSystemSources = join(packageSource, '**/*.{ts,tsx}');
export const designSystemExcludes = join(packageSource, 'styled-system/**');
