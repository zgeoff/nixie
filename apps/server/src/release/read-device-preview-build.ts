import { join } from 'node:path';
import { readTestTemplate } from '@heynixie/testing';
import { $ } from 'bun';

const repoRoot = join(import.meta.dir, '..', '..', '..', '..');

// The test and release bundles use the same browser files. Share the build under the template
// lock so concurrent builds never write into the web app's output directory.
export function readDevicePreviewBuild(): Promise<string> {
  return readTestTemplate({
    name: 'nixie-device-preview',
    root: repoRoot,
    inputs: [
      'apps/server/src/release/read-device-preview-build.ts',
      'apps/web/src/**/*',
      'apps/web/*.{json,ts,js}',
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
