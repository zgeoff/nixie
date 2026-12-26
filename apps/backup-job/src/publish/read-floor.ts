import { join } from 'node:path';
import { SHARED_FILES, parseFloor } from '@heynixie/backup-set';
import { readOptionalText } from '@zgeoff/std';

// The number at or below which nixie takes back every set, or 0 when there is none. It throws on a
// floor it can't read, because a set may be one that nixie took back.
export async function readFloor(backupDir: string): Promise<number> {
  const text = await readOptionalText(join(backupDir, SHARED_FILES.floor));

  const floor = text === undefined ? 0 : parseFloor(text);

  if (floor === null) {
    throw new Error(
      `${SHARED_FILES.floor} in the backup folder can't be read, so no set is published`,
    );
  }

  return floor;
}
