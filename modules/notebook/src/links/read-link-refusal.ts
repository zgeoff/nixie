import type { Actor, ReadTx, SubjectRef } from '@heynixie/kernel';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import type { LinkInput } from '../inputs/link-input.ts';
import { readAsker } from '../reads/read-asker.ts';
import { readNote } from '../reads/read-note.ts';
import type { CurrentNote } from '../reads/read-note.ts';
import type { LinkRefusal } from '../refusals/note-refusals.ts';
import type { NotebookOptions, NotebookScope } from '../types.ts';
import { hasPartOfPath } from './has-part-of-path.ts';
import { pickLinkRefusal } from './pick-link-refusal.ts';

export interface LinkRequest {
  readonly actor: Pick<Actor, 'id'>;

  // null for a note that nixie never had, or that is out of the actor's reach
  readonly from: CurrentNote | null;
  readonly input: LinkInput;
}

type LinkOptions = Pick<NotebookOptions, 'linksTo' | 'agents' | 'readIsHidden'>;

// The first reason that a note can't take a link, or null.
export async function readLinkRefusal(
  tx: ReadTx<NotebookScope>,
  options: LinkOptions,
  request: LinkRequest,
): Promise<LinkRefusal | null> {
  const from = request.from;
  const input = request.input;

  if (from === null) {
    return { kind: 'not-found' };
  }

  if (input.item !== undefined) {
    const item = from.content.checklist?.[input.item - 1];

    if (item === undefined || item.isRemoved === true) {
      return { kind: 'no-item', item: input.item };
    }
  }

  const isLinkable = await readIsLinkable(tx, options, { actor: request.actor, to: input.to });

  if (!isLinkable) {
    return { kind: 'no-target' };
  }

  const refusal = pickLinkRefusal({ ...input, linksTo: options.linksTo });

  return refusal ?? readLoopRefusal(tx, input);
}

interface Target {
  readonly actor: Pick<Actor, 'id'>;
  readonly to: SubjectRef;
}

// A retired note is out of use, so a new link to it is refused. Another feature's record has to be
// there, and within the actor's reach.
async function readIsLinkable(
  tx: ReadTx<NotebookScope>,
  options: LinkOptions,
  target: Target,
): Promise<boolean> {
  if (target.to.type === NOTE_SUBJECT_TYPE) {
    const asker = await readAsker(tx, options, target.actor);
    const note = await readNote(tx, target.to.id, asker);

    return note !== null && !note.row.isRetired;
  }

  if ((await tx.readSubjectState(target.to)) !== 'present') {
    return false;
  }

  const isHidden = await options.readIsHidden?.(tx.wired, target.actor, target.to);

  return isHidden !== true;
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
