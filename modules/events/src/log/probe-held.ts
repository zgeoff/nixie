import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import type { SubjectRef } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

// Whether any event belongs to the subject, also one whose words are gone.
export async function probeHeld(tx: ReadTransaction, subject: SubjectRef): Promise<boolean> {
  const row = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select('event_id')
    .where('kind', '<>', ERASED_KIND)
    .where('subject_type', '=', subject.type)
    .where('subject_id', '=', subject.id)
    .limit(1)
    .executeTakeFirst();

  return row !== undefined;
}
