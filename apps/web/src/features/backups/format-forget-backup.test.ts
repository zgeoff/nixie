import { expect, test } from 'bun:test';
import { formatForgetBackup } from './format-forget-backup.ts';
import { buildMockBackups } from './test-utils/build-mock-backups.ts';

test.each([
  [
    'off',
    { state: 'off' as const },
    'Key backups: off. nixie stages no backup, so a backup copied before the forget still holds the record.',
  ],
  [
    'pending',
    buildMockBackups({ forget: 'pending' }),
    'Key backups: pending. The next backup job run removes the old key, within the backup interval.',
  ],
  [
    'failed',
    buildMockBackups({ forget: 'failed', failure: 'the storage refused the copy' }),
    'Key backups: failed: the storage refused the copy. The next scheduled backup set removes the old key again.',
  ],
  [
    'failed, with no reason left',
    buildMockBackups({ forget: 'failed' }),
    'Key backups: failed. The next scheduled backup set removes the old key again.',
  ],
  [
    'complete',
    buildMockBackups({ forget: 'complete' }),
    "Key backups: complete. No key backup holds the record's key.",
  ],
  [
    'unknown',
    buildMockBackups({ forget: 'unknown' }),
    'Key backups: unknown. nixie could not read the backup state, and the forget still finished.',
  ],
  [
    'unread',
    null,
    'Key backups: unknown. nixie could not read the backup state, and the forget still finished.',
  ],
])('it words the %s backup state as one line', (_label, read, line) => {
  expect(formatForgetBackup(read)).toBe(line);
});
