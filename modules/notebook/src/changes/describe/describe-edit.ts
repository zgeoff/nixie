import type { Description, ReadTx } from '@heynixie/kernel';
import type { EditNoteInput } from '../../inputs/note-id-input.ts';
import type { NotebookScope } from '../../types.ts';
import { listTagFields } from './list-tag-fields.ts';
import { UNSEEN_NOTE, readSeenNote } from './read-seen-note.ts';

// An edit that makes the note private shows only that, since its new words go into a private version.
export async function describeEdit(
  tx: ReadTx<NotebookScope>,
  input: EditNoteInput,
): Promise<Description> {
  const current = await readSeenNote(tx, input.noteID);

  if (current === null) {
    return { sentence: `Change ${UNSEEN_NOTE}`, fields: [], approveLabel: 'Change note' };
  }

  const sentence = `Change the note “${current.title}”`;

  if (input.isPrivate === true) {
    return {
      sentence: `${sentence} and make it private`,
      fields: [],
      approveLabel: 'Change note',
      basis: current.basis,
    };
  }

  return {
    sentence,
    fields: [
      ...(input.title === undefined ? [] : [{ label: 'New title', value: input.title }]),
      ...(input.body === undefined ? [] : [{ label: 'New text', value: input.body }]),
      ...(input.tags === undefined ? [] : listTagFields(input.tags)),
    ],
    approveLabel: 'Change note',
    basis: current.basis,
  };
}
