import { join } from 'node:path';
import { readTestTemplate } from '@heynixie/testing';
import { z } from 'zod';
import { readDevicePreviewInputs } from '../release/read-device-preview-build';
import type { ReleaseBundle } from '../release/write-release-bundle';
import { writeReleaseBundle } from '../release/write-release-bundle';
import { startPreviewBuild } from '../start-preview-build';

export interface TestBundle extends ReleaseBundle {
  readonly entry: string;
}

const bundles = new Map<boolean, Promise<TestBundle>>();

// The test script writes both bundles before the unit run, because a build runs past the unit limit.
// Finding one hashes every source file, 1.7 s on a loaded host, so a process finds each bundle once.
export async function readTestBundle(isTestBuild: boolean): Promise<TestBundle> {
  const known = bundles.get(isTestBuild);

  if (known !== undefined) {
    return known;
  }

  const reading = readBundleFiles(isTestBuild);

  bundles.set(isTestBuild, reading);

  try {
    return await reading;
  } catch (error) {
    bundles.delete(isTestBuild);
    throw error;
  }
}

const bundleSchema = z.object({
  files: z.array(z.string()),
  testBuildIDs: z.array(z.string()),
});

async function readBundleFiles(isTestBuild: boolean): Promise<TestBundle> {
  const directory = await writeBundleTemplate(isTestBuild);

  const entry = join(directory, 'out', 'main.js');

  // The preload keeps this result for the worker's lifetime. Check that main.js is
  // readable here and let only the tests that inspect its source load the text.
  const [bundle] = await Promise.all([
    Bun.file(join(directory, 'bundle.json'))
      .json()
      .then((value: unknown) => bundleSchema.parse(value)),
    Bun.file(entry).slice(0, 1).bytes(),
  ]);

  return { ...bundle, entry };
}

const repoRoot = join(import.meta.dir, '..', '..', '..', '..');

function writeBundleTemplate(isTestBuild: boolean): Promise<string> {
  const name = isTestBuild ? 'nixie-test-bundle' : 'nixie-release-bundle';

  // The test bundle bakes in the paths of its checkout, as `sourceDirPlugin` rewrites
  // `import.meta.dir` in it, so it keys by checkout. The release bundle embeds no path, so every
  // checkout shares it.
  return readTestTemplate({
    name,
    ...(isTestBuild ? { checkout: repoRoot } : {}),
    root: repoRoot,
    inputs: [
      'apps/{server,backup-job,model-gateway}/src/**/*',
      '{modules,libs,adapters,guests}/*/src/**/*',
      ...readDevicePreviewInputs(),
      '*/*/package.json',
      'tsconfig.base.json',
      'bun.lock',
    ],

    // Panda scans web tests for styles. Other test suites are not bundle inputs.
    exclude: [
      'apps/{server,backup-job,model-gateway}/src/**/*.test.{ts,tsx}',
      '{modules,libs,adapters,guests}/*/src/**/*.test.{ts,tsx}',
    ],
    write: async (building) => {
      const bundle = await writeReleaseBundle(
        join(building, 'out'),
        isTestBuild,
        startPreviewBuild,
      );

      await Bun.write(join(building, 'bundle.json'), JSON.stringify(bundle));
    },
  });
}
