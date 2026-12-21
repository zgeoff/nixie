import { FILE_SUBJECT_TYPE } from '@heynixie/files';
import type { ShortIDs } from '@heynixie/kernel';
import type { FieldSlot, ReadShownFile } from '../types.ts';
import { buildReplacedValue } from './build-replaced-value.ts';
import type { Replacement } from './build-replaced-value.ts';
import { collectFieldSlots } from './collect-field-slots.ts';

export interface ShownFilesRead {
  readonly threadID: string | null;
  readonly readFile: ReadShownFile | null;
  readonly shortIDs: ShortIDs;
}

export interface ShownFiles {
  readonly value: unknown;

  // Each file's name, which came from outside nixie, so the model reads it fenced.
  readonly nameSlots: readonly FieldSlot[];
}

// Each file a result shows reads as its short ID, name, type and size, when the thread may open it.
// A file the thread may not open, or a result read outside a thread, shows only its short ID.
export async function resolveShownFiles(
  schema: unknown,
  value: unknown,
  read: ShownFilesRead,
): Promise<ShownFiles> {
  const replacements: Replacement[] = [];
  const nameSlots: FieldSlot[] = [];

  for (const slot of collectFieldSlots(schema, value, 'file', 'first-branch')) {
    const fileID = slot.value;

    if (typeof fileID !== 'string') {
      continue;
    }

    const shortID = await read.shortIDs.readShortID({ type: FILE_SUBJECT_TYPE, id: fileID });

    if (shortID === null) {
      continue;
    }

    const file =
      read.threadID === null || read.readFile === null
        ? null
        : await read.readFile(read.threadID, fileID);

    if (file === null) {
      replacements.push({ path: slot.path, value: shortID });
    } else {
      replacements.push({
        path: slot.path,
        value: { file: shortID, name: file.name, mediaType: file.mediaType, bytes: file.bytes },
      });

      nameSlots.push({ path: [...slot.path, 'name'], value: file.name, subjectTypes: [] });
    }
  }

  return { value: buildReplacedValue(value, replacements), nameSlots };
}
