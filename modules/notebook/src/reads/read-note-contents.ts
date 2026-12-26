import type { ReadTx } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import type { NoteContent, NotebookScope } from '../types.ts';

// The current content of each note, in a few statements for them all, or null for one that can't be read.
export async function readNoteContents(
  tx: ReadTx<NotebookScope>,
  noteIDs: readonly string[],
): Promise<ReadonlyMap<string, NoteContent | null>> {
  if (noteIDs.length === 0) {
    return new Map();
  }

  const reads = await NOTEBOOK_NOTES.readMany(
    tx,
    noteIDs.map((id) => ({ type: NOTE_SUBJECT_TYPE, id })),
  );

  return new Map(
    reads.map((read, index) => [
      noteIDs[index] ?? '',
      read.kind === 'found' ? read.item.body : null,
    ]),
  );
}

export async function readNoteContent(
  tx: ReadTx<NotebookScope>,
  noteID: string,
): Promise<NoteContent | null> {
  const contents = await readNoteContents(tx, [noteID]);

  return contents.get(noteID) ?? null;
}
