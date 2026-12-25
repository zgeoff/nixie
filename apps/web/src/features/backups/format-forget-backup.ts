import { match } from 'ts-pattern';
import type { BackupsRead } from './types.ts';

// How the backup of a forget stands, in one line. null stands for backups that nixie could not read.
export function formatForgetBackup(read: BackupsRead | null): string {
  return match(read)
    .with(
      { state: 'off' },
      () =>
        'Key backups: off. nixie stages no backup, so a backup copied before the forget still holds the record.',
    )
    .with(
      { state: 'on', forget: 'pending' },
      () =>
        'Key backups: pending. The next backup job run removes the old key, within the backup interval.',
    )
    .with({ state: 'on', forget: 'failed' }, (failed) => {
      const reason = failed.failure === null ? '' : `: ${failed.failure}`;

      return `Key backups: failed${reason}. The next scheduled backup set removes the old key again.`;
    })
    .with(
      { state: 'on', forget: 'complete' },
      () => "Key backups: complete. No key backup holds the record's key.",
    )
    .with(
      null,
      { state: 'on', forget: 'unknown' },
      () =>
        'Key backups: unknown. nixie could not read the backup state, and the forget still finished.',
    )
    .exhaustive();
}
