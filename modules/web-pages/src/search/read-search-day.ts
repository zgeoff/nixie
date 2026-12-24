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

// The user's day so far. With no zone that can be read it is the day in UTC, so a search always has a
// day to count in.
export async function readSearchDay(tx: ReadTx<WebScope>, readZone: ReadZone): Promise<SearchDay> {
  const date = await readDate(tx, readZone);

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

async function readDate(tx: ReadTx<WebScope>, readZone: ReadZone): Promise<string> {
  try {
    const zone = await readZone(tx.wired);

    return toZonedDate(tx.nowMs, zone);
  } catch {
    return toZonedDate(tx.nowMs, 'UTC');
  }
}
