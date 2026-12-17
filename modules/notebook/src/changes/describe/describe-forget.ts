import type { Description, ReadTx } from '@heynixie/kernel';
import type { ForgetNoteInput } from '../../inputs/note-id-input.ts';
import type { NotebookScope } from '../../types.ts';
import { UNSEEN_NOTE, readSeenNote } from './read-seen-note.ts';

// A forget erases the version the asker read. When the note has moved on since, the card says so,
// and approving it changes nothing, because the forget itself is refused as stale.
export async function describeForget(
  tx: ReadTx<NotebookScope>,
  input: ForgetNoteInput,
): Promise<Description> {
  const current = await readSeenNote(tx, input.noteID);

  if (current === null) {
    return { sentence: `Forget ${UNSEEN_NOTE}`, fields: [], approveLabel: 'Forget note' };
  }

  const hasMoved = input.version !== current.row.version;

  return {
    sentence: hasMoved
      ? `Forget the note “${current.title}”, which changed after it was read; approving changes nothing`
      : `Forget the note “${current.title}” and every version of it`,
    fields: [
      { label: 'Read at version', value: String(input.version) },
      ...(hasMoved ? [{ label: 'Now at version', value: String(current.row.version) }] : []),
    ],
    approveLabel: 'Forget note',
    basis: current.basis,
    ...(hasMoved ? { approvingChangesNothing: true as const } : {}),
  };
}
