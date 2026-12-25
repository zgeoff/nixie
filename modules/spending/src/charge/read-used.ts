import type { ReadTx } from '@heynixie/kernel';
import { getPeriodBounds } from '../period/get-period-bounds.ts';
import type { Period, SpendingScope } from '../types.ts';

// What a tool charged in the day, the week and the month that a date falls in, without what was given
// back.
export async function readUsed(
  tx: Pick<ReadTx<SpendingScope>, 'db'>,
  tool: string,
  today: string,
): Promise<Readonly<Record<Period, number>>> {
  const readPeriod = async (period: Period): Promise<number> => {
    const bounds = getPeriodBounds(today, period);

    const row = await tx.db
      .selectFrom('spending_charges')
      .select((builder) => builder.fn.sum<number | null>('micros').as('micros'))
      .where('tool', '=', tool)
      .where('is_credited', '=', 0)
      .where('date', '>=', bounds.from)
      .where('date', '<', bounds.next)
      .executeTakeFirst();

    return row?.micros ?? 0;
  };

  return {
    day: await readPeriod('day'),
    week: await readPeriod('week'),
    month: await readPeriod('month'),
  };
}
