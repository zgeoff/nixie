import type { WriterLock } from '@heynixie/log/storage';
import { WriterLockHeldError, claimWriterLock } from '@heynixie/log/storage';

export function claimLockOrNull(dataDir: string): WriterLock | null {
  try {
    return claimWriterLock(dataDir);
  } catch (error) {
    if (error instanceof WriterLockHeldError) {
      return null;
    }

    throw error;
  }
}
