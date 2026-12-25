import type { ReadTx } from '@heynixie/kernel';
import type { ChargeRow, SpendingScope } from '../types.ts';

export function readCharge(
  tx: Pick<ReadTx<SpendingScope>, 'db'>,
  tool: string,
  key: string,
): Promise<ChargeRow | undefined> {
  return tx.db
    .selectFrom('spending_charges')
    .selectAll()
    .where('tool', '=', tool)
    .where('key', '=', key)
    .executeTakeFirst();
}
