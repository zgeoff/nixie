import type { ReadTx } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { NoteRow, NotebookScope } from '../types.ts';

// When the user last opened a private note, on its page or as the private lines of a card.
export async function readPrivateOpened(
  tx: ReadTx<NotebookScope>,
  note: NoteRow,
): Promise<number | null> {
  const onCardAtMs = await tx.readPrivateOpenedAtMs({ type: NOTE_SUBJECT_TYPE, id: note.noteID });

  const opened = [note.openedAtMs, onCardAtMs].filter((atMs) => atMs !== null);

  return opened.length === 0 ? null : Math.max(...opened);
}
