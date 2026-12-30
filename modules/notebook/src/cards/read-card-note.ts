import type { ReadTx } from '@heynixie/kernel';
import { readNote } from '../reads/read-note.ts';
import type { CurrentNote } from '../reads/read-note.ts';
import type { NotebookOptions, NotebookScope } from '../types.ts';

export interface CardNote extends CurrentNote {
  readonly title: string;
}

// A note as a card names it, or null when it is gone. Only the user reads a card, so it reaches every
// note.
export async function readCardNote(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'agents'>,
  noteID: string,
): Promise<CardNote | null> {
  const note = await readNote(tx, noteID, { agents: options.agents, reach: { kind: 'every' } });

  return note === null ? null : { ...note, title: note.content.title };
}
