import { expect, test } from 'bun:test';
import { describeBackupsLeft } from './describe-backups-left.ts';
import { buildMockBackups } from './test-utils/build-mock-backups.ts';

test.each([
  ['while all is well', {}, ['Backups in storage hold it until the next one goes out.']],
  [
    'once the newest backup failed',
    { failure: 'no room' },
    [
      'Backups in storage hold it until the next one goes out.',
      'The newest backup failed, so that can take longer.',
    ],
  ],
  [
    'while a restore waits for you, also after a failure',
    { waitsForResume: true, failure: 'no room' },
    [
      'Backups in storage hold it until the next one goes out.',
      'Nothing is backed up until you resume nixie after the restore.',
    ],
  ],
])('it says what the backups still hold %s', (_when, backups, sentences) => {
  expect(describeBackupsLeft(buildMockBackups(backups))).toStrictEqual({
    lines: sentences.map((sentence) => ({ sentence, items: [] })),
  });
});

test('it adds nothing with backups off', () => {
  expect(describeBackupsLeft({ state: 'off' })).toBeNull();
});
