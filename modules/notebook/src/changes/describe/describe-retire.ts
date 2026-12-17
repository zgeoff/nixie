import type { Description, ReadTx } from '@heynixie/kernel';
import type { NoteIDInput } from '../../inputs/note-id-input.ts';
import type { NotebookScope } from '../../types.ts';
import { UNSEEN_NOTE, readSeenNote } from './read-seen-note.ts';

export async function describeRetire(
  tx: ReadTx<NotebookScope>,
  input: NoteIDInput,
): Promise<Description> {
  const current = await readSeenNote(tx, input.noteID);

  return current === null
    ? { sentence: `Retire ${UNSEEN_NOTE}`, fields: [], approveLabel: 'Retire note' }
    : {
        sentence: `Retire the note “${current.title}”`,
        fields: [],
        approveLabel: 'Retire note',
        basis: current.basis,
      };
}
