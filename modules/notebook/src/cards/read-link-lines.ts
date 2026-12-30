import type { Description, ReadTx, SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinkInput } from '../inputs/link-input.ts';
import { readTarget } from '../reads/read-target.ts';
import type { NotebookOptions, NotebookScope } from '../types.ts';
import { buildNoteLines } from './build-note-lines.ts';
import { readCardNote } from './read-card-note.ts';

interface CardLink extends Omit<LinkInput, 'to'> {
  // null for an unlink that names no link of the note
  readonly to: SubjectRef | null;
}

// The lines of a card about a link.
export async function readLinkLines(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'describeRecord' | 'agents'>,
  input: CardLink,
): Promise<Description['fields']> {
  const from = await readEndTitle(tx, options, { type: NOTE_SUBJECT_TYPE, id: input.fromNoteID });

  const to = input.to === null ? 'no such link' : await readEndTitle(tx, options, input.to);

  return buildNoteLines([
    { label: 'From', value: from },
    ...(input.item === undefined ? [] : [{ label: 'Item', value: String(input.item) }]),
    { label: 'To', value: to },
    { label: 'Type', value: input.type },
    ...(input.reason === undefined
      ? []
      : [{ label: 'Reason', value: input.reason, path: ['reason'] }]),
  ]);
}

async function readEndTitle(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'describeRecord' | 'agents'>,
  subject: SubjectRef,
): Promise<string> {
  if (subject.type === NOTE_SUBJECT_TYPE) {
    const note = await readCardNote(tx, options, subject.id);

    return note?.title ?? 'gone';
  }

  const target = await readTarget(tx, options, null, subject);

  return target.isGone ? 'gone' : (target.title ?? subject.type);
}
