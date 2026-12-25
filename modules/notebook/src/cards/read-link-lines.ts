import type { Description, ReadTx, SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinkInput } from '../inputs/link-input.ts';
import { readTarget } from '../reads/read-target.ts';
import type { NotebookOptions, NotebookScope } from '../types.ts';
import { buildNoteLines } from './build-note-lines.ts';
import { readCardNote } from './read-card-note.ts';

export interface CardLink extends Omit<LinkInput, 'to'> {
  // null for an unlink that names no link of the note
  readonly to: SubjectRef | null;
}

// The lines of a card about a link. The words of a private note, and the reason beside them, are
// folded.
export async function readLinkLines(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'describeRecord'>,
  input: CardLink,
): Promise<Description['fields']> {
  const from = await readEnd(tx, options, { type: NOTE_SUBJECT_TYPE, id: input.fromNoteID });

  const to =
    input.to === null
      ? { title: 'no such link', isPrivate: false }
      : await readEnd(tx, options, input.to);

  return [
    ...buildNoteLines([{ label: 'From', value: from.title }], from.isPrivate),
    ...(input.item === undefined ? [] : [{ label: 'Item', value: String(input.item) }]),
    ...buildNoteLines([{ label: 'To', value: to.title }], to.isPrivate),
    { label: 'Type', value: input.type },
    ...(input.reason === undefined
      ? []
      : buildNoteLines(
          [{ label: 'Reason', value: input.reason, path: ['reason'] }],
          from.isPrivate || to.isPrivate,
        )),
  ];
}

interface CardEnd {
  readonly title: string;
  readonly isPrivate: boolean;
}

async function readEnd(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'describeRecord'>,
  subject: SubjectRef,
): Promise<CardEnd> {
  if (subject.type === NOTE_SUBJECT_TYPE) {
    const note = await readCardNote(tx, subject.id);

    return { title: note?.title ?? 'gone', isPrivate: note?.row.isPrivate === true };
  }

  const target = await readTarget(tx, options, null, subject);

  return { title: target.isGone ? 'gone' : (target.title ?? subject.type), isPrivate: false };
}
