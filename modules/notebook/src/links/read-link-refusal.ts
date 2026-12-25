import type { ReadTx } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinkInput } from '../inputs/link-input.ts';
import { readNoteContent } from '../reads/read-note-contents.ts';
import type { LinkRefusal } from '../refusals/note-refusals.ts';
import type { NoteRow, NotebookOptions, NotebookScope } from '../types.ts';
import { hasPartOfPath } from './has-part-of-path.ts';
import { pickLinkRefusal } from './pick-link-refusal.ts';

// The first reason that a note can't take a link, or null.
export async function readLinkRefusal(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'mayBeDisputed'>,
  row: NoteRow | null,
  input: LinkInput,
): Promise<LinkRefusal | null> {
  if (row === null) {
    return { kind: 'not-found' };
  }

  if (input.item !== undefined) {
    const content = await readNoteContent(tx, row.noteID);

    if (content === null) {
      return { kind: 'damaged' };
    }

    if (input.item > (content.checklist?.length ?? 0)) {
      return { kind: 'no-item', item: input.item };
    }
  }

  if ((await tx.readSubjectState(input.to)) !== 'present') {
    return { kind: 'no-target' };
  }

  const refusal = pickLinkRefusal({ ...input, mayBeDisputed: options.mayBeDisputed });

  return refusal ?? readLoopRefusal(tx, input);
}

async function readLoopRefusal(
  tx: ReadTx<NotebookScope>,
  input: LinkInput,
): Promise<LinkRefusal | null> {
  if (input.type !== 'part-of') {
    return null;
  }

  const edges = await tx.db
    .selectFrom('notebook_links')
    .select(['from_id', 'to_id'])
    .where('type', '=', 'part-of')
    .where('to_type', '=', NOTE_SUBJECT_TYPE)
    .execute();

  return hasPartOfPath(edges, input.to.id, input.fromNoteID) ? { kind: 'loop' } : null;
}
