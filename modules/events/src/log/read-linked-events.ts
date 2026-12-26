import type { ReadTransaction } from '@heynixie/storage';
import { match } from 'ts-pattern';
import { ERASED_KIND } from '../constants.ts';
import type { SubjectRef, TracedEvent } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

export interface FoundEvent extends TracedEvent {
  readonly seq: number;
  readonly isErased: boolean;
}

type EventLink =
  | { readonly kind: 'own' | 'copies' | 'quotes'; readonly subject: SubjectRef }

  // The imported events that an event was copied from, or that were copied from it.
  | { readonly kind: 'origins' | 'imported'; readonly eventID: string };

// The events that stand in the link, in seq order. It takes only stored rows, so it finds a record
// that is damaged, or whose words are gone.
export async function readLinkedEvents(
  tx: ReadTransaction,
  link: EventLink,
): Promise<readonly FoundEvent[]> {
  const found = EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select(['events_log.event_id', 'seq', 'kind', 'subject_type', 'subject_id', 'erased'])
    .where('kind', '<>', ERASED_KIND)
    .orderBy('seq');

  const query = match(link)
    .with({ kind: 'own' }, (own) =>
      found.where('subject_type', '=', own.subject.type).where('subject_id', '=', own.subject.id),
    )
    .with({ kind: 'copies' }, { kind: 'quotes' }, (holding) =>
      found.where('event_id', 'in', (eb) =>
        eb
          .selectFrom('events_references')
          .select('events_references.event_id')
          .where('role', '=', holding.kind)
          .where('target_type', '=', holding.subject.type)
          .where('target_id', '=', holding.subject.id),
      ),
    )
    .with({ kind: 'origins' }, (copy) =>
      found.where('event_id', 'in', (eb) =>
        eb
          .selectFrom('events_references')
          .select('events_references.target_id')
          .where('events_references.event_id', '=', copy.eventID)
          .where('role', '=', 'copied-from')
          .where('target_type', '=', 'event'),
      ),
    )
    .with({ kind: 'imported' }, (origin) =>
      found.where('event_id', 'in', (eb) =>
        eb
          .selectFrom('events_references')
          .select('events_references.event_id')
          .where('role', '=', 'copied-from')
          .where('target_type', '=', 'event')
          .where('target_id', '=', origin.eventID),
      ),
    )
    .exhaustive();

  const rows = await query.execute();

  return rows.map((row) => ({
    eventID: row.event_id,
    seq: row.seq,
    kind: row.kind,
    subject: { type: row.subject_type, id: row.subject_id },
    isErased: row.erased === 1,
  }));
}
