import { expect, test } from 'bun:test';
import { collectWatchedOperations } from '../../system/modules/collect-watched-operations.ts';
import { vaultModule } from './vault-module.ts';

test('it leaves vault entries alone when a file is erased', () => {
  expect(
    collectWatchedOperations(vaultModule.watches ?? [], 'events.erased', 'files.file'),
  ).toStrictEqual([]);
});
