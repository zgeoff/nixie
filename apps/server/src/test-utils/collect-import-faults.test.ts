import { expect, test } from 'bun:test';
import { collectImportFaults } from './collect-import-faults';
import type { ImportLeak } from './types';

function setupTest() {
  return { collectImportFaults: (leaks: readonly ImportLeak[]) => collectImportFaults(leaks) };
}

test('it names the package and the import for a core module that depends on a feature module', () => {
  const ctx = setupTest();

  const faults = ctx.collectImportFaults([
    { directory: 'modules/api', importName: '@heynixie/calls' },
  ]);

  expect(faults).toStrictEqual([
    expect.stringMatching(/^modules\/api depends on @heynixie\/calls.*fill a core list/u),
  ]);
});
