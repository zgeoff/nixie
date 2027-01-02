import {
  designSystemExcludes,
  designSystemSources,
  sharedConfig,
} from '@heynixie/design-system/panda';
import { defineConfig } from '@pandacss/dev';

// The app's own tokens. libs/design-system generates the style functions, so this config only
// builds the CSS.
export default defineConfig({
  ...sharedConfig,
  exclude: [designSystemExcludes],
  include: ['./src/**/*.{ts,tsx}', designSystemSources],
  theme: { extend: { tokens: { sizes: { appBar: { value: '3.75rem' } } } } },
});
