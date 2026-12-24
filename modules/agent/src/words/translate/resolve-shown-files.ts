import type { SubjectRef } from '@heynixie/kernel';
import type { ThreadFileInfo } from '../../types.ts';
import { FILE_SUBJECT_TYPE } from '../constants.ts';
import type { BoundShortIDs, DamagedFile, OutsideWords } from '../types.ts';
import type { Replacement } from './build-replaced-value.ts';
import { collectFileSlots } from './collect-file-slots.ts';

export interface ShownFilesRead {
  readonly shortIDs: BoundShortIDs;

  // null for a file that shows by its ID alone.
  readonly readFile: (fileID: string) => Promise<ThreadFileInfo | DamagedFile | null>;
}

export interface ShownFiles {
  readonly replacements: readonly Replacement[];

  // Each file's name, which came from outside nixie, so a model reads it fenced.
  readonly names: readonly OutsideWords[];

  // Each file that the replacements name, once.
  readonly namedFiles: readonly SubjectRef[];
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

  const namedIDs = new Set<string>();

  for (const slot of collectFileSlots(schema, value)) {
    const fileID = slot.value;

    const shortID = await read.shortIDs.readShortID({ type: FILE_SUBJECT_TYPE, id: fileID });

    if (shortID === null) {
      continue;
    }

    if (slot.isName) {
      replacements.push({ path: slot.path, value: shortID, isName: true });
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
      namedIDs.add(fileID);
    }
  }

  return {
    replacements,
    names,
    namedFiles: Array.from(namedIDs, (id) => ({ type: FILE_SUBJECT_TYPE, id })),
  };
}
