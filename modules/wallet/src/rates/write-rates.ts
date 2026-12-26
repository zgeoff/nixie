import { RATES_KINDS, RATES_SUBJECT_TYPE } from '../constants.ts';
import type { DayRates, WalletWriteTx } from '../types.ts';

// Keeps the day's rates in place of the ones before. It notes each read, also one that brings the same
// rates, because a payment goes by when nixie last read them.
export async function writeRates(
  tx: Pick<WalletWriteTx, 'append' | 'db' | 'newSubject'>,
  rates: DayRates,
): Promise<void> {
  const before = await tx.db
    .selectFrom('wallet_rates')
    .select('subject_id')
    .limit(1)
    .executeTakeFirst();

  await tx.append({
    kind: RATES_KINDS.read,
    subject:
      before === undefined
        ? tx.newSubject(RATES_SUBJECT_TYPE)
        : { type: RATES_SUBJECT_TYPE, id: before.subject_id },
    clear: { dollars: { ...rates.dollars }, date: rates.date },
  });
}
