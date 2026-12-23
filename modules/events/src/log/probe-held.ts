import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import type { SubjectRef } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

// Whether any event is about the subject, copies it or quotes it, also one whose words are gone.
export async function probeHeld(tx: ReadTransaction, subject: SubjectRef): Promise<boolean> {
  const row = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select('event_id')
    .where('kind', '<>', ERASED_KIND)
    .where((eb) =>
      eb.or([
        eb.and([eb('subject_type', '=', subject.type), eb('subject_id', '=', subject.id)]),
        eb(
          'event_id',
          'in',
          eb
            .selectFrom('events_references')
            .select('events_references.event_id')
            .where('role', 'in', ['copies', 'quotes'])
            .where('target_type', '=', subject.type)
            .where('target_id', '=', subject.id),
        ),
      ]),
    )
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}
