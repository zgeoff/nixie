import { FILE_SUBJECT_TYPE } from '../constants.ts';
import type { BoundShortIDs, DamagedFile, OutsideWords, ThreadFileInfo } from '../types.ts';
import type { Replacement } from './build-replaced-value.ts';
import { collectFieldSlots } from './collect-field-slots.ts';

export interface ShownFilesRead {
  readonly shortIDs: BoundShortIDs;

  // null for a file that shows by its ID alone.
  readonly readFile: (fileID: string) => Promise<ThreadFileInfo | DamagedFile | null>;
}

export interface ShownFiles {
  readonly replacements: readonly Replacement[];

  // Each file's name, which came from outside nixie, so a model reads it fenced.
  readonly names: readonly OutsideWords[];
}

// Each file a value names reads as its short ID, name, type and size, when the thread may open it. A
// file the thread may not open shows only its short ID, and a damaged one says that it is.
export async function resolveShownFiles(
  schema: unknown,
  value: unknown,
  read: ShownFilesRead,
): Promise<ShownFiles> {
  const replacements: Replacement[] = [];
  const names: OutsideWords[] = [];

  for (const slot of collectFieldSlots(schema, value, 'file', 'first-branch')) {
    const fileID = slot.value;

    if (typeof fileID !== 'string') {
      continue;
    }

    const shortID = await read.shortIDs.readShortID({ type: FILE_SUBJECT_TYPE, id: fileID });

    if (shortID === null) {
      continue;
    }

    const file = await read.readFile(fileID);

    if (file === null) {
      replacements.push({ path: slot.path, value: shortID });
    } else if ('kind' in file) {
      replacements.push({ path: slot.path, value: { file: shortID, isDamaged: true } });
    } else {
      replacements.push({
        path: slot.path,
        value: { file: shortID, name: file.name, mediaType: file.mediaType, bytes: file.bytes },
      });

      names.push({ path: [...slot.path, 'name'], value: file.name });
    }
  }

  return { replacements, names };
}
