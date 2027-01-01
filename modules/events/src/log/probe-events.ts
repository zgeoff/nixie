import type { ReadTransaction } from '@heynixie/storage';
import { EVENTS_OWNER } from './events-owner.ts';

export async function probeEvents(tx: ReadTransaction): Promise<boolean> {
  const first = await EVENTS_OWNER.toTables(tx)
    .selectFrom('events_log')
    .select('seq')
    .limit(1)
    .executeTakeFirst();

  return first !== undefined;
}
