import type { ReadTransaction } from '@heynixie/storage';
import { ERASED_KIND } from '../constants.ts';
import { EVENTS_OWNER } from './events-owner.ts';

export async function readLastForgetSeq(
  tx: ReadTransaction,
  types?: readonly string[],
): Promise<number> {
  if (types !== undefined) {
    const latest = await EVENTS_OWNER.toTables(tx)
      .selectFrom('events_log as record')
      .select('record.seq')
      .where('record.kind', '=', ERASED_KIND)
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('events_references as ref')
            .innerJoin('events_log as erased', 'erased.event_id', 'ref.target_id')
            .select('ref.event_id')
            .whereRef('ref.event_id', '=', 'record.event_id')
            .where('ref.role', '=', 'erases')
            .where('erased.subject_type', 'in', types)
            .where('erased.erased_why', '=', 'forget'),
        ),
      )
      .orderBy('record.seq', 'desc')
      .limit(1)
      .executeTakeFirst();

    return latest?.seq ?? 0;
  }

  const row = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_last_forget')
    .select('seq')
    .where('id', '=', 1)
    .executeTakeFirst();

  return row?.seq ?? 0;
}
