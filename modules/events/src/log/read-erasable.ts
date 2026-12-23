import type { WriteTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import type { EraseTarget, WhyErased } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { hasContentLeft } from './has-content-left.ts';
import { isForgettable } from './is-forgettable.ts';
import { readByChunk } from './read-by-chunk.ts';

// The events the target names that an erasure changes, in seq order: those with content left, and for
// a forget also those whose words went for another reason. The log's own records are never erased.
export async function readErasable(
  tx: WriteTransaction,
  target: EraseTarget,
  why: WhyErased,
): Promise<string[]> {
  const db = EVENTS_OWNER.toTables(tx);
  const isErasable = why === 'forget' ? isForgettable : hasContentLeft;

  if ('subject' in target && target.eventIDs !== undefined) {
    const named = await readByChunk(target.eventIDs, (chunk) =>
      db
        .selectFrom('events_log')
        .select(['event_id', 'seq'])
        .where('event_id', 'in', chunk)
        .where(isErasable)
        .where('kind', '<>', ERASED_KIND)
        .execute(),
    );

    return named.toSorted((left, right) => left.seq - right.seq).map((row) => row.event_id);
  }

  if ('eventID' in target) {
    const rows = await db
      .selectFrom('events_log')
      .select('event_id')
      .where('event_id', '=', target.eventID)
      .where(isErasable)
      .where('kind', '<>', ERASED_KIND)
      .execute();

    return rows.map((row) => row.event_id);
  }

  const subject = target.subject;

  const rows = await db
    .selectFrom('events_log')
    .select('event_id')
    .where(isErasable)
    .where('kind', '<>', ERASED_KIND)
    .where((eb) =>
      eb.or([
        eb.and([eb('subject_type', '=', subject.type), eb('subject_id', '=', subject.id)]),
        eb(
          'event_id',
          'in',
          eb
            .selectFrom('events_references')
            .select('event_id')
            .where('role', '=', 'copies')
            .where('target_type', '=', subject.type)
            .where('target_id', '=', subject.id),
        ),
      ]),
    )
    .orderBy('seq')
    .execute();

  return rows.map((row) => row.event_id);
}
