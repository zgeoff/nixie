import type { Description, ReadTx } from '@heynixie/kernel';
import type { ForgetNoteInput } from '../../inputs/note-id-input.ts';
import type { NotebookScope } from '../../types.ts';
import { UNSEEN_NOTE, readSeenNote } from './read-seen-note.ts';

// A forget erases the version the asker read. Once the note moves on, the forget is refused and its
// card is withdrawn, so no card has to say so.
export async function describeForget(
  tx: ReadTx<NotebookScope>,
  input: ForgetNoteInput,
): Promise<Description> {
  const current = await readSeenNote(tx, input.noteID);

  if (current === null) {
    return { sentence: `Forget ${UNSEEN_NOTE}`, fields: [], approveLabel: 'Forget note' };
  }

  return {
    sentence: `Forget the note “${current.title}” and every version of it`,
    fields: [{ label: 'Read at version', value: String(input.version) }],
    approveLabel: 'Forget note',
    basis: current.basis,
  };
}
