import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import type { SubjectRef } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { hasContentLeft } from './has-content-left.ts';

// The events not yet erased that hold the subject's words under the role: a forget follows copies,
// and expiry follows quotes.
export async function readCopies(
  tx: ReadTransaction,
  subject: SubjectRef,
  role: 'copies' | 'quotes',
): Promise<string[]> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select('event_id')
    .where(hasContentLeft)
    .where('kind', '<>', ERASED_KIND)
    .where((eb) =>
      eb(
        'event_id',
        'in',
        eb
          .selectFrom('events_references')
          .select('event_id')
          .where('role', '=', role)
          .where('target_type', '=', subject.type)
          .where('target_id', '=', subject.id),
      ),
    )
    .orderBy('seq')
    .execute();

  return rows.map((row) => row.event_id);
}
