import { expect, test } from 'bun:test';
import { dirname, join } from 'node:path';
import { nixieSchema } from '@heynixie/db/migration';
import { readTestBundle } from '../test-utils/read-test-bundle';
import { testBuildIDs } from '../test-utils/test-build-ids';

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

  const script = await Bun.file(join(directory, 'screen.js')).text();
  const styles = await Bun.file(join(directory, 'screen.css')).text();

  expect(script).toInclude('#preview-data');
  expect(script).not.toInclude('import(');
  expect(styles).toInclude('--colors-canvas');
  expect(styles).toInclude('data-theme');
  expect(bundle.mainText).not.toInclude('run-device-preview-build.ts');
});

test.each([
  { kind: 'release', isTestBuild: false },
  { kind: 'test', isTestBuild: true },
])(
  'it bundles every migration of the schema in number order into the $kind bundle',
  async (row) => {
    const bundle = await readTestBundle(row.isTestBuild);

    const positions = nixieSchema.migrations.map((migration) =>
      bundle.mainText.indexOf(JSON.stringify(migration.name).slice(1, -1)),
    );

    expect(positions).toSatisfyAll((position: number) => position >= 0);
    expect(positions).toStrictEqual(positions.toSorted((left, right) => left - right));
  },
);
