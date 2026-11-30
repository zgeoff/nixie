import { join } from 'node:path';
import { unfinishedBackupMarker } from '@heynixie/wire/backup';

export function getBackupMarkerPath(directory: string): string {
  return join(directory, unfinishedBackupMarker);
}
