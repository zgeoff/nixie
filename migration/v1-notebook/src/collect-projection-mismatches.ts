import type { Mismatch } from '@heynixie/v1-import/extension';
import type { ImportedNote } from './types';

export interface ProjectedNote {
  readonly noteID: string;

  // undefined when the notebook holds no row for the note
  readonly row:
    | { readonly version: unknown; readonly state: unknown; readonly isPrivate: unknown }
    | undefined;
}

// Compares each note as the notebook projected it with the note v1 left: its latest version, its
// state and its privacy, so a read after the import shows what v1 showed.
export function collectProjectionMismatches(
  notes: readonly ImportedNote[],
  projected: readonly ProjectedNote[],
): Mismatch[] {
  return notes.flatMap((note) => {
    const last = note.versions.at(-1);
    const found = projected.find((candidate) => candidate.noteID === note.noteID)?.row;

    const wanted = {
      version: last?.version ?? 0,
      state: pickState(note),
      isPrivate: !note.isForgotten && last?.isPrivate === true ? 1 : 0,
    };

    return found !== undefined &&
      found.version === wanted.version &&
      found.state === wanted.state &&
      found.isPrivate === wanted.isPrivate
      ? []
      : [
          {
            what: `note ${note.noteID}`,
            detail: `the notebook shows ${JSON.stringify(found ?? null)} where v1 left ${JSON.stringify(wanted)}`,
          },
        ];
  });
}

function pickState(note: ImportedNote): string {
  if (note.isForgotten) {
    return 'forgotten';
  }

  return note.retirement === null ? 'active' : 'retired';
}
