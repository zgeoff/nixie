import { join } from 'node:path';
import { readTestTemplate } from '@heynixie/testing';
import { $ } from 'bun';

const repoRoot = join(import.meta.dir, '..', '..', '..', '..');

// Panda rewrites generated JavaScript during a build. Hashing it would invalidate the server
// bundle between test preparation and the first test that reads it.
export const devicePreviewInputs = ['apps/web/src/**/*.{ts,tsx,css}', 'apps/web/*.{json,ts,js}'];

// The test and release bundles use the same browser files. Share the build under the template
// lock so concurrent builds never write into the web app's output directory.
export function readDevicePreviewBuild(): Promise<string> {
  return readTestTemplate({
    name: 'nixie-device-preview',
    root: repoRoot,
    inputs: [
      'apps/server/src/release/read-device-preview-build.ts',
      ...devicePreviewInputs,
      'libs/*/src/**/*',
      '*/*/package.json',
      'tsconfig.base.json',
      'bun.lock',
    ],
    write: async (folder) => {
      await $`bun src/run-device-preview-build.ts ${folder}`
        .cwd(join(repoRoot, 'apps', 'web'))
        .quiet();
    },
  });
}
