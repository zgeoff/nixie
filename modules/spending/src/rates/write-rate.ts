import type { WriteTx } from '@heynixie/kernel';
import { RATE_SUBJECT_TYPE, SPENDING_KINDS } from '../constants.ts';
import type { Rate, SpendingScope } from '../types.ts';

// Keeps the rate of a currency in place of the one before. The same rate of the same day adds nothing.
export async function writeRate(
  tx: WriteTx<SpendingScope>,
  currency: string,
  rate: Rate,
): Promise<void> {
  const before = await tx.db
    .selectFrom('spending_rates')
    .selectAll()
    .where('currency', '=', currency)
    .executeTakeFirst();

  if (before?.dollars === rate.dollars && before.date === rate.date) {
    return;
  }

  await tx.append({
    kind: SPENDING_KINDS.rateRead,
    subject:
      before === undefined
        ? tx.newSubject(RATE_SUBJECT_TYPE)
        : { type: RATE_SUBJECT_TYPE, id: before.subject_id },
    clear: { currency, dollars: rate.dollars, date: rate.date },
  });
}
