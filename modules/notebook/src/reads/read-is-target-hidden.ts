import type { Actor, ReadTx, SubjectRef } from '@heynixie/kernel';
import { readHeldItems } from '@heynixie/versions';
import { NOTE_SUBJECT_TYPE } from '../constants.ts';
import { NOTEBOOK_NOTES } from '../notes/notebook-notes.ts';
import type { NotebookOptions, NotebookScope } from '../types.ts';
import { readAsker } from './read-asker.ts';

// Whether a record at the end of a link is out of this actor's reach. A forgotten record keeps the
// reach it had, so forgetting one tells no reader more than they saw before. A note that nixie never
// had counts as out of reach too.
export async function readIsTargetHidden(
  tx: ReadTx<NotebookScope>,
  options: Pick<NotebookOptions, 'agents' | 'readIsHidden'>,
  actor: Pick<Actor, 'id'>,
  subject: SubjectRef,
): Promise<boolean> {
  if (subject.type !== NOTE_SUBJECT_TYPE) {
    const isHidden = await options.readIsHidden?.(tx.wired, actor, subject);

    return isHidden === true;
  }

  const asker = await readAsker(tx, options, actor);
  const owners = await NOTEBOOK_NOTES.readOwners(tx, [subject.id]);
  const held = await readHeldItems(tx.wired, owners, asker);

  return !held.has(subject.id);
}
