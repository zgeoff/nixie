import { expect, test } from 'bun:test';
import { collectLockFaults } from './collect-lock-faults.ts';

test('it finds no fault when every workspace in bun.lock has its folder', () => {
  expect(
    collectLockFaults(
      ['', 'packages/core', 'migration/v1-import'],
      ['packages/core', 'migration/v1-import'],
    ),
  ).toStrictEqual([]);
});

test('it reports a workspace that bun.lock names after its folder was deleted', () => {
  expect(
    collectLockFaults(['', 'packages/core', 'migration/v1-import'], ['packages/core']),
  ).toStrictEqual([
    'bun.lock names the workspace migration/v1-import, whose folder is gone; run bun install and commit bun.lock',
  ]);
});
