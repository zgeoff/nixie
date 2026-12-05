import { expect, test } from 'bun:test';
import { join, normalize } from 'node:path';
import { collectCorePackageDirs } from '../test-utils/collect-core-package-dirs';
import { collectImportFaults } from '../test-utils/collect-import-faults';
import { collectImportLeaks } from '../test-utils/collect-import-leaks';
import { collectNeedlessLeakingTags } from '../test-utils/collect-needless-leaking-tags';
import { collectStaleImportExceptions } from '../test-utils/collect-stale-import-exceptions';
import { isInside } from '../test-utils/is-inside';
import { readRepoPackages } from '../test-utils/read-repo-packages';
import { leakExceptions } from './leak-exceptions';

async function setupTest() {
  const root = join(import.meta.dir, '../../../..');

  const modules = await readRepoPackages(root, 'modules');

  return {
    modules,
    corePackageDirs: collectCorePackageDirs(modules).map((directory) => normalize(directory)),
  };
}

// `chex name-leaks` reads only the src folder of each core package, and it reads an exception whose
// place is `.` as covering the whole repo, so an entry elsewhere would hide a leak or go unchecked.
// chex normalizes each place, so the test does too: `modules/tools/../..` is the repo root.
test('it places each name exception inside a core module or the contract', async () => {
  const ctx = await setupTest();

  expect(leakExceptions.names.map((exception) => exception.where)).toSatisfyAll((where: string) =>
    ctx.corePackageDirs.some((directory) => isInside(normalize(where), directory)),
  );
});

test('it places each owned path inside the src folder of a core module or the contract', async () => {
  const ctx = await setupTest();

  expect(Object.values(leakExceptions.owned).flat()).toSatisfyAll((path: string) =>
    ctx.corePackageDirs.some((directory) => isInside(normalize(path), `${directory}/src`)),
  );
});

test('it finds no core module that depends on a feature module, beyond the exceptions', async () => {
  const ctx = await setupTest();

  expect(
    collectImportFaults(collectImportLeaks(ctx.modules), leakExceptions.imports),
  ).toStrictEqual([]);
});

test('it finds no import exception that matches nothing', async () => {
  const ctx = await setupTest();

  expect(
    collectStaleImportExceptions(collectImportLeaks(ctx.modules), leakExceptions.imports),
  ).toStrictEqual([]);
});

test('it tags a module leaking only while it depends on a feature or a leaking module', async () => {
  const ctx = await setupTest();

  expect(collectNeedlessLeakingTags(ctx.modules)).toStrictEqual([]);
});
