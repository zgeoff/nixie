import type { ReadTx } from '@heynixie/kernel';
import type { NotebookScope } from '../../types.ts';

// Whether an event is a version, or the history record a version was copied from, that was written
// while its note was private. Its text stays the assistant's even after the note becomes public, so
// a link to it stays hidden from every other actor.
export async function probePrivateVersionEvent(
  tx: ReadTx<NotebookScope>,
  eventID: string,
): Promise<boolean> {
  const found = await tx.db
    .selectFrom('notebook_version_privacy')
    .select('event_id')
    .where('is_private', '=', 1)
    .where((where) =>
      where.or([where('event_id', '=', eventID), where('copied_from', '=', eventID)]),
    )
    .limit(1)
    .executeTakeFirst();

  return found !== undefined;
}
