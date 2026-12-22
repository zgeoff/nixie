import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';
import { nixieSchema } from '@heynixie/db/migration';
import { readTestBundle } from '../test-utils/read-test-bundle';
import { testBuildIDs } from '../test-utils/test-build-ids';
import { readDevicePreviewBuild } from './read-device-preview-build';

test('it builds a release bundle with no fault point, no test rule and no test sandbox', async () => {
  const bundle = await readTestBundle(false);

  expect(bundle.testBuildIDs).toStrictEqual([]);
});

test('it builds a test bundle with every test-build ID the server reaches', async () => {
  const bundle = await readTestBundle(true);

  expect(bundle.testBuildIDs).toStrictEqual(testBuildIDs);
});

test.each([
  { kind: 'release', isTestBuild: false },
  { kind: 'test', isTestBuild: true },
])('it ships the offline screen and Panda styles beside the $kind server', async (row) => {
  const bundle = await readTestBundle(row.isTestBuild);

  const directory = dirname(bundle.entry);

  const preview = await readDevicePreviewBuild(() =>
    Promise.reject(new Error('the test prep builds the preview, so the test only reads it')),
  );

  const script = await Bun.file(join(directory, 'screen.js')).bytes();
  const styles = await Bun.file(join(directory, 'screen.css')).bytes();
  const originalScript = await Bun.file(join(preview, 'screen.js')).bytes();
  const originalStyles = await Bun.file(join(preview, 'screen.css')).bytes();

  expect(Buffer.from(script).equals(originalScript)).toBeTrue();
  expect(Buffer.from(styles).equals(originalStyles)).toBeTrue();
});

test.each([
  { kind: 'release', isTestBuild: false },
  { kind: 'test', isTestBuild: true },
])(
  'it bundles every migration of the schema in number order into the $kind bundle',
  async (row) => {
    const bundle = await readTestBundle(row.isTestBuild);
    const mainText = await Bun.file(bundle.entry).text();

    const positions = nixieSchema.migrations.map((migration) =>
      mainText.indexOf(JSON.stringify(migration.name).slice(1, -1)),
    );

    expect(positions).toSatisfyAll((position: number) => position >= 0);
    expect(positions).toStrictEqual(positions.toSorted((left, right) => left - right));
  },
);

test.each([
  { kind: 'release', isTestBuild: false },
  { kind: 'test', isTestBuild: true },
])('it keeps the message of each failed invariant in the $kind bundle', async (row) => {
  const bundle = await readTestBundle(row.isTestBuild);
  const mainText = await Bun.file(bundle.entry).text();

  expect(mainText.includes('isProduction = false, prefix = "Invariant failed";')).toBeTrue();
});
