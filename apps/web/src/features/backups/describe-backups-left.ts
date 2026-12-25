import type { ForgetDescription } from '../../system/modules/types.ts';
import type { BackupsRead } from './types.ts';

// What the backups in storage still hold once you forget something, whatever it is. null with backups
// off, because the confirmation itself speaks of the copies you made by hand.
export function describeBackupsLeft(read: BackupsRead): ForgetDescription | null {
  if (read.state === 'off') {
    return null;
  }

  const sentences = ['Backups in storage hold it until the next one goes out.'];

  if (read.waitsForResume) {
    sentences.push('Nothing is backed up until you resume nixie after the restore.');
  } else if (read.failure !== null) {
    sentences.push('The newest backup failed, so that can take longer.');
  }

  return { lines: sentences.map((sentence) => ({ sentence, items: [] })) };
}
