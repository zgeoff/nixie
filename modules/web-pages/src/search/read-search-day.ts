import type { ReadTx } from '@heynixie/kernel';
import type { ReadZone, WebScope } from '../types.ts';
import { toZonedDate } from '../utils/to-zoned-date.ts';

export interface SearchDay {
  readonly date: string;

  // the searches of the day so far, those that failed too
  readonly count: number;

  // the day after, when the count starts again
  readonly nextDate: string;
}

const DAY_MS = 24 * 60 * 60_000;

// The user's day so far.
export async function readSearchDay(tx: ReadTx<WebScope>, readZone: ReadZone): Promise<SearchDay> {
  const zone = await readZone(tx.wired);

  const date = toZonedDate(tx.nowMs, zone);

  const row = await tx.db
    .selectFrom('web_search_days')
    .select('count')
    .where('date', '=', date)
    .executeTakeFirst();

  const nextMs = Date.parse(`${date}T00:00:00Z`) + DAY_MS;

  return {
    date,
    count: row?.count ?? 0,
    nextDate: new Date(nextMs).toISOString().slice(0, 'YYYY-MM-DD'.length),
  };
}
