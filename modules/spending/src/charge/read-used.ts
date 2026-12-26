import type { ReadTx } from '@heynixie/kernel';
import { toDollars } from '../money/to-dollars.ts';
import { getPeriodBounds } from '../period/get-period-bounds.ts';
import type { Period, SpendingScope } from '../types.ts';

export interface ToolUse {
  // In dollars, without the charges of an unknown price.
  readonly used: Readonly<Record<Period, number>>;

  // How many charges have an unknown price.
  readonly unpriced: Readonly<Record<Period, number>>;
}

// What a tool charged in the day, the week and the month that a date falls in, without what was taken
// back.
export async function readUsed(
  tx: Pick<ReadTx<SpendingScope>, 'db'>,
  tool: string,
  today: string,
): Promise<ToolUse> {
  const readPeriod = async (period: Period) => {
    const bounds = getPeriodBounds(today, period);

    const row = await tx.db
      .selectFrom('spending_charges')
      .select((builder) => [
        builder.fn.sum<number | null>('micros').as('micros'),
        builder.fn.countAll<number>().as('charges'),
        builder.fn.count<number>('micros').as('priced'),
      ])
      .where('tool', '=', tool)
      .where('is_credited', '=', 0)
      .where('date', '>=', bounds.from)
      .where('date', '<', bounds.next)
      .executeTakeFirstOrThrow();

    return { dollars: toDollars(row.micros ?? 0), unpriced: row.charges - row.priced };
  };

  const day = await readPeriod('day');
  const week = await readPeriod('week');
  const month = await readPeriod('month');

  return {
    used: { day: day.dollars, week: week.dollars, month: month.dollars },
    unpriced: { day: day.unpriced, week: week.unpriced, month: month.unpriced },
  };
}
