import { expect, test } from 'bun:test';
import { buildMockBackups } from './build-mock-backups.ts';

test('it stands for backups with nothing wrong unless told otherwise', () => {
  expect(buildMockBackups({ forget: 'pending' })).toStrictEqual({
    state: 'on',
    lastReceivedAtMs: 1_800_000_000_000,
    waiting: null,
    failure: null,
    lastCheck: null,
    forget: 'pending',
    restoredCopyTakenAtMs: null,
    waitsForResume: false,
    notice: null,
  });
});
