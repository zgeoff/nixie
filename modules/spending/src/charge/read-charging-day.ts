import type { ReadTx } from '@heynixie/kernel';
import { readToday } from '../period/read-today.ts';
import type { ReadZone, SpendingScope } from '../types.ts';

// The date a tool's next charge falls on. It never goes back past a charge that stands, so a trip west,
// a device in another zone or a clock set back never opens a day that the tool already used.
export async function readChargingDay(
  tx: Pick<ReadTx<SpendingScope>, 'db' | 'wired' | 'nowMs'>,
  readZone: ReadZone,
  tool: string,
): Promise<string> {
  const today = await readToday(tx, readZone);

  const newest = await tx.db
    .selectFrom('spending_charges')
    .select((builder) => builder.fn.max('date').as('date'))
    .where('tool', '=', tool)
    .where('is_credited', '=', 0)
    .executeTakeFirst();

  const charged = newest?.date ?? today;

  return charged > today ? charged : today;
}
