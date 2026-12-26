import type { Rate, WalletReadTx } from '../types.ts';

const TOO_OLD_AFTER_MS = 24 * 60 * 60_000;

// The rate of a currency, or null when nixie has read none in the last 24 hours.
export async function readRate(
  tx: Pick<WalletReadTx, 'db' | 'nowMs'>,
  currency: string,
): Promise<Rate | null> {
  const row = await tx.db
    .selectFrom('wallet_rates')
    .select(['dollars', 'date'])
    .where('currency', '=', currency)
    .where('read_at_ms', '>=', tx.nowMs - TOO_OLD_AFTER_MS)
    .executeTakeFirst();

  return row ?? null;
}
