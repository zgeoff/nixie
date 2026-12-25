import type { ReadTx } from '@heynixie/kernel';
import type { ReadZone, WebScope } from '../types.ts';
import { getNextDate } from '../utils/get-next-date.ts';
import { toZonedDate } from '../utils/to-zoned-date.ts';

export interface SearchDay {
  readonly date: string;

  // the searches of the day so far, those that failed too
  readonly count: number;

  // the day after, when the count starts again
  readonly nextDate: string;
}

// The user's day so far.
export async function readSearchDay(tx: ReadTx<WebScope>, readZone: ReadZone): Promise<SearchDay> {
  const zone = await readZone(tx.wired);

  const date = toZonedDate(tx.nowMs, zone);

  const row = await tx.db
    .selectFrom('web_search_days')
    .select('count')
    .where('date', '=', date)
    .executeTakeFirst();

  return { date, count: row?.count ?? 0, nextDate: getNextDate(tx.nowMs, zone) };
}
