import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { collectImportFaults } from '../test-utils/collect-import-faults';
import { collectImportLeaks } from '../test-utils/collect-import-leaks';
import { collectNeedlessLeakingTags } from '../test-utils/collect-needless-leaking-tags';
import { collectStaleImportExceptions } from '../test-utils/collect-stale-import-exceptions';
import { readRepoPackages } from '../test-utils/read-repo-packages';
import { leakExceptions } from './leak-exceptions';

async function setupTest() {
  const root = join(import.meta.dir, '../../../..');

  return { modules: await readRepoPackages(root, 'modules') };
}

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
