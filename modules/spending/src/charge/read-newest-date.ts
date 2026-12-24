import type { ReadTx } from '@heynixie/kernel';
import type { SpendingScope } from '../types.ts';

export interface DatedCharges {
  readonly tool: string;
  readonly until: string;
}

// The newest date of the charges that stand, of one tool up to a date, or of every tool, or null when
// there is none.
export async function readNewestDate(
  tx: Pick<ReadTx<SpendingScope>, 'db'>,
  only: DatedCharges | null,
): Promise<string | null> {
  const standing = tx.db
    .selectFrom('spending_charges')
    .select((builder) => builder.fn.max('date').as('date'))
    .where('is_credited', '=', 0);

  const query =
    only === null
      ? standing
      : standing.where('tool', '=', only.tool).where('date', '<=', only.until);

  const newest = await query.executeTakeFirst();

  return newest?.date ?? null;
}
