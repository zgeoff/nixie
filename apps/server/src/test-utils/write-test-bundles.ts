import { join } from 'node:path';
import { readDevicePreviewBuild } from '../release/read-device-preview-build';
import { startPreviewBuild } from '../start-preview-build';
import { collectSourceDirFaults } from './collect-source-dir-faults';
import { readTestBundle } from './read-test-bundle';

// One bundle at a time, because a host with little memory runs the script too. The bundle test
// reads the preview too, and a cached bundle never reads it, so the cache would drop it as unused.
export async function writeTestBundles(): Promise<void> {
  await readDevicePreviewBuild(startPreviewBuild);
  await readTestBundle(false);
  await readTestBundle(true);
}

if (import.meta.main) {
  await writeTestBundles();

  const [release, testBuild] = await Promise.all([readTestBundle(false), readTestBundle(true)]);

  const faults = collectSourceDirFaults(
    { test: await Bun.file(testBuild.entry).text(), release: await Bun.file(release.entry).text() },
    join(import.meta.dir, '..', '..', '..', '..', 'modules', 'sessions', 'src', 'task'),
  );

  if (faults.length > 0) {
    console.error(faults.join('\n'));
    process.exit(1);
  }
}
