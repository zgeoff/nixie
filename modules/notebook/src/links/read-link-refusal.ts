import type { ReadTx, SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinkInput } from '../inputs/link-input.ts';
import { readNote } from '../reads/read-note.ts';
import type { CurrentNote } from '../reads/read-note.ts';
import type { LinkRefusal } from '../refusals/note-refusals.ts';
import type { NotebookOptions, NotebookScope } from '../types.ts';
import { hasPartOfPath } from './has-part-of-path.ts';
import { pickLinkRefusal } from './pick-link-refusal.ts';

// The first reason that a note can't take a link, or null.
export async function readLinkRefusal(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'linksTo'>,
  from: CurrentNote | null,
  input: LinkInput,
): Promise<LinkRefusal | null> {
  if (from === null) {
    return { kind: 'not-found' };
  }

  if (input.item !== undefined) {
    const item = from.content.checklist?.[input.item - 1];

    if (item === undefined || item.isRemoved === true) {
      return { kind: 'no-item', item: input.item };
    }
  }

  if (!(await readIsLinkable(tx, input.to))) {
    return { kind: 'no-target' };
  }

  const refusal = pickLinkRefusal({ ...input, linksTo: options.linksTo });

  return refusal ?? readLoopRefusal(tx, input);
}

// A retired note is out of use, so a new link to it is refused. Another feature's record only has to
// be there.
async function readIsLinkable(tx: ReadTx<NotebookScope>, to: SubjectRef): Promise<boolean> {
  if (to.type === NOTE_SUBJECT_TYPE) {
    const target = await readNote(tx, to.id);

    return target !== null && !target.row.isRetired;
  }

  return (await tx.readSubjectState(to)) === 'present';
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
