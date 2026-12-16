import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readTestTemplate } from '@heynixie/testing';

export interface PreviewBuildRun {
  // the build script, which a Bun process runs
  readonly script: string;

  // the web app's folder, where the process runs
  readonly directory: string;

  // the folder the build writes into
  readonly folder: string;
}

// starts the process that runs the preview build
export type StartPreviewBuild = (run: PreviewBuildRun) => Promise<void>;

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

// the files a change to which must rebuild the preview, which include both files that start it
export function readDevicePreviewBuildInputs(): string[] {
  return [
    'apps/server/src/release/read-device-preview-build.ts',
    'apps/server/src/start-preview-build.ts',
    ...readDevicePreviewInputs(),
    'libs/*/src/**/*',
    '*/*/package.json',
    'tsconfig.base.json',
    'bun.lock',
  ];
}

// The test and release bundles use the same browser files. Share the build under the template
// lock so concurrent builds never write into the web app's output directory.
export function readDevicePreviewBuild(startBuild: StartPreviewBuild): Promise<string> {
  return readTestTemplate({
    name: 'nixie-device-preview',
    root: repoRoot,
    inputs: readDevicePreviewBuildInputs(),

    // Panda scans all web sources for styles, but library tests contribute no assets.
    exclude: ['libs/*/src/**/*.test.{ts,tsx}'],
    write: (folder) => writeDevicePreviewBuild(startBuild, folder),
  });
}

// Starts the preview build of the web app through the launcher it is given, into the folder.
export async function writeDevicePreviewBuild(
  startBuild: StartPreviewBuild,
  folder: string,
): Promise<void> {
  const web = join(repoRoot, 'apps', 'web');
  const script = join(web, 'src/run-device-preview-build.ts');

  await startBuild({ script, directory: web, folder });
}
