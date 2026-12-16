import type { WalletContext, WalletTables } from '../types';

export interface RepeatFacts {
  readonly merchant: string;
  readonly amountMicros: number;
  readonly currency: string;
}

// The log sequence of the newest unconfirmed purchase from the same merchant for the same amount, or
// null for none. nixie can't tell whether that one charged the card, so paying again may pay twice.
export async function readUnconfirmedRepeat(
  context: WalletContext,
  facts: RepeatFacts,
): Promise<number | null> {
  const row = await context.log.writer.db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_purchases')
    .select((builder) => builder.fn.max('record_sequence').as('sequence'))
    .where('status', '=', 'unconfirmed')
    .where('merchant', '=', facts.merchant)
    .where('amount_micros', '=', facts.amountMicros)
    .where('currency', '=', facts.currency)
    .executeTakeFirst();

  return row?.sequence ?? null;
}
