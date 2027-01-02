import { join } from 'node:path';
import { defineConfig } from '@pandacss/dev';
import {
  designSystemExcludes,
  designSystemSources,
  sharedConfig,
} from '../src/panda/shared-config.ts';

// Builds the CSS of the gallery, which draws every part and some layout of its own. A client sets the
// height of its own top bar, and the gallery has none.
export default defineConfig({
  ...sharedConfig,
  exclude: [designSystemExcludes],
  include: [designSystemSources, join(import.meta.dirname, '**/*.tsx')],
  theme: { extend: { tokens: { sizes: { appBar: { value: '0px' } } } } },
});
