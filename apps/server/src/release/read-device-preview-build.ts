import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readTestTemplate } from '@heynixie/testing';
import { $ } from 'bun';

const repoRoot = join(import.meta.dir, '..', '..', '..', '..');

// Panda rewrites generated JavaScript during a build. Hashing it would invalidate the server
// bundle between test preparation and the first test that reads it.
export function readDevicePreviewInputs(): string[] {
  const entries = readdirSync(join(repoRoot, 'apps/web/src'), { withFileTypes: true });

  return [
    'apps/web/*.{json,ts,js}',
    ...entries
      .filter((entry) => entry.name !== 'styled-system')
      .map((entry) => `apps/web/src/${entry.name}${entry.isDirectory() ? '/**/*' : ''}`),
  ];
}

// The test and release bundles use the same browser files. Share the build under the template
// lock so concurrent builds never write into the web app's output directory.
export function readDevicePreviewBuild(): Promise<string> {
  return readTestTemplate({
    name: 'nixie-device-preview',
    root: repoRoot,
    inputs: [
      'apps/server/src/release/read-device-preview-build.ts',
      ...readDevicePreviewInputs(),
      'libs/*/src/**/*',
      '*/*/package.json',
      'tsconfig.base.json',
      'bun.lock',
    ],

    // Panda scans all web sources for styles, but library tests contribute no assets.
    exclude: ['libs/*/src/**/*.test.{ts,tsx}'],
    write: async (folder) => {
      const web = join(repoRoot, 'apps', 'web');
      const script = join(web, 'src/start-device-preview-build.ts');

      await $`bun ${script} ${folder}`.cwd(web).quiet();
    },
  });
}
