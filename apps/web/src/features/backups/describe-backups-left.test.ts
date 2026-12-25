import { expect, test } from 'bun:test';
import { describeBackupsLeft } from './describe-backups-left.ts';
import { buildMockBackups } from './test-utils/build-mock-backups.ts';

test('it says that backups in storage hold it until the next one goes out', () => {
  expect(describeBackupsLeft(buildMockBackups())).toStrictEqual({
    lines: [{ sentence: 'Backups in storage hold it until the next one goes out.', items: [] }],
  });
});

test('it adds nothing with backups off', () => {
  expect(describeBackupsLeft({ state: 'off' })).toBeNull();
});
