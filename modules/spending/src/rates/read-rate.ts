import type { ReadTx } from '@heynixie/kernel';
import type { Rate, SpendingScope } from '../types.ts';

// The last rate that nixie read for a currency, or null before the first one.
export async function readRate(
  tx: Pick<ReadTx<SpendingScope>, 'db'>,
  currency: string,
): Promise<Rate | null> {
  const row = await tx.db
    .selectFrom('spending_rates')
    .select(['dollars', 'date'])
    .where('currency', '=', currency)
    .executeTakeFirst();

  return row ?? null;
}
