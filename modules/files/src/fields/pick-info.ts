import type { DamagedRecord, SavedFile } from '../state/read-saved-file.ts';
import type { DamagedFile, FileInfo } from '../types.ts';

export function pickInfo(saved: SavedFile | DamagedRecord | null): FileInfo | DamagedFile | null {
  if (saved === null) {
    return null;
  }

  return saved.kind === 'saved' ? saved.info : { kind: 'damaged' };
}
