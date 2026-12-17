import type { Description, ReadTx } from '@heynixie/kernel';
import type { LinkNotesInput } from '../../inputs/note-id-input.ts';
import type { NotebookScope } from '../../types.ts';
import { readSeenNote } from './read-seen-note.ts';

// The card names neither note; its basis follows each note the owner can read, so an answer to a
// card drawn before either changed is stale.
export async function describeLink(
  tx: ReadTx<NotebookScope>,
  input: LinkNotesInput,
): Promise<Description> {
  const from = await readSeenNote(tx, input.fromNoteID);

  const to = input.to.kind === 'note' ? await readSeenNote(tx, input.to.noteID ?? '') : null;
  const basis = `from ${from?.basis ?? 'unseen'}; to ${to?.basis ?? 'unseen'}`;

  return input.to.kind === 'event'
    ? { sentence: 'Link a note to an event', fields: [], approveLabel: 'Link note', basis }
    : { sentence: 'Link two notes', fields: [], approveLabel: 'Link notes', basis };
}
