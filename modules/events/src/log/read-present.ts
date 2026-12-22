import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import type { SubjectRef } from '../types.ts';
import { EVENTS_OWNER } from './events-owner.ts';
import { hasContentLeft } from './has-content-left.ts';

export async function readPresent(
  tx: ReadTransaction,
  subject: SubjectRef,
): Promise<readonly string[]> {
  const rows = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select('event_id')
    .where('subject_type', '=', subject.type)
    .where('subject_id', '=', subject.id)
    .where(hasContentLeft)
    .where('kind', '<>', ERASED_KIND)
    .orderBy('seq')
    .execute();

  return rows.map((row) => row.event_id);
}
