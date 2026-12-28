import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import type { SubjectRef } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';

// A forgotten message can still lead expiry to the transcript input that quoted it.
// The expiry write skips events already erased and keeps their original reason.
export async function readQuotes(tx: ReadTransaction, subject: SubjectRef): Promise<string[]> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select('event_id')
    .where('kind', '<>', ERASED_KIND)
    .where((eb) =>
      eb(
        'event_id',
        'in',
        eb
          .selectFrom('events_references')
          .select('event_id')
          .where('role', '=', 'quotes')
          .where('target_type', '=', subject.type)
          .where('target_id', '=', subject.id),
      ),
    )
    .orderBy('seq')
    .execute();

  return rows.map((row) => row.event_id);
}
