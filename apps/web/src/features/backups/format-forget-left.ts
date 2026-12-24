import { match } from 'ts-pattern';
import type { BackupsOn } from './types.ts';

// Whether what you forgot has left the backups.
export function formatForgetLeft(backups: Pick<BackupsOn, 'forget' | 'failure'>): string {
  return match(backups.forget)
    .with('pending', () => 'Older backups still hold it. The next backup takes it out.')
    .with('failed', () => {
      const reason = backups.failure === null ? '.' : `: ${backups.failure}`;

      return `Older backups still hold it, because the backup that would take it out failed${reason}`;
    })
    .with('complete', () => 'No backup in storage can open it.')
    .with('unknown', () => "nixie can't read its backup folder, so it can't tell.")
    .exhaustive();
}
