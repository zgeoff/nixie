import type { ReadTx } from '@heynixie/kernel';
import type { TimeScope, TimeTables } from '../types.ts';

export function readTimerRow(
  tx: Pick<ReadTx<TimeScope>, 'db'>,
  waitID: string,
): Promise<TimeTables['time_timers'] | undefined> {
  return tx.db
    .selectFrom('time_timers')
    .selectAll()
    .where('wait_id', '=', waitID)
    .executeTakeFirst();
}
