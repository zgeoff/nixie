import { match } from 'ts-pattern';
import type { ForgetDescription } from '../../system/modules/types.ts';
import type { BackupsRead } from './types.ts';

// What the backups in storage still hold once you forget something, whatever it is. null with backups
// off, because the confirmation itself speaks of the copies you made by hand.
export function describeBackupsLeft(read: BackupsRead): ForgetDescription<'backups'> | null {
  return match(read)
    .with({ state: 'off' }, () => null)
    .with({ state: 'on' }, () => ({
      lines: [{ sentence: 'Backups in storage hold it until the next one goes out.', items: [] }],
    }))
    .exhaustive();
}
