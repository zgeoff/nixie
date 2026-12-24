import type { ReadTx } from '@heynixie/kernel';
import { addDays } from '../period/add-days.ts';
import { readToday } from '../period/read-today.ts';
import type { ReadZone, SpendingScope } from '../types.ts';
import { readNewestDate } from './read-newest-date.ts';

// Two zones are never further apart than this, so a charge dated later came from a wrong clock.
const MOST_DAYS_AHEAD = 2;

// The date a tool's next charge falls on. It never goes back past a charge that stands, so a trip west
// or a device in another zone never opens a day that the tool already used.
export async function readChargingDay(
  tx: Pick<ReadTx<SpendingScope>, 'db' | 'wired' | 'nowMs'>,
  readZone: ReadZone,
  tool: string,
): Promise<string> {
  const today = await readToday(tx, readZone);

  const until = addDays(today, MOST_DAYS_AHEAD);

  const newest = await readNewestDate(tx, { tool, until });

  return newest !== null && newest > today ? newest : today;
}
