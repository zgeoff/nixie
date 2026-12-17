import { expect, test } from 'bun:test';
import { collectLockFaults } from './collect-lock-faults.ts';

test('it finds no fault when every workspace in bun.lock has its folder', () => {
  expect(
    collectLockFaults(
      ['', 'modules/core', 'migration/v1-import'],
      ['modules/core', 'migration/v1-import'],
    ),
  ).toStrictEqual([]);
});

test('it reports a workspace that bun.lock names after its folder was deleted', () => {
  expect(
    collectLockFaults(['', 'modules/core', 'migration/v1-import'], ['modules/core']),
  ).toStrictEqual([
    'bun.lock names the workspace migration/v1-import, whose folder is gone; run bun install and commit bun.lock',
  ]);
});

test('it reports a workspace folder that bun.lock does not name', () => {
  expect(collectLockFaults(['', 'modules/core'], ['modules/core', 'modules/kettle'])).toStrictEqual(
    ['bun.lock does not name the workspace modules/kettle; run bun install and commit bun.lock'],
  );
});
