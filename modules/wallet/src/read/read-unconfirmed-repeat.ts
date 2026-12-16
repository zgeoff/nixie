import { collectSameMarkCurrencies } from '@heynixie/wire/computer';
import type { WalletContext, WalletTables } from '../types';

export interface RepeatFacts {
  readonly merchant: string;
  readonly amountMicros: number;
  readonly currency: string;
}

// The log sequence of the newest unconfirmed purchase from the same merchant for the same amount, or
// null for none. A dollar amount matches in every dollar, because a page in bare dollars lets the
// call name any of them.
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
    .where('currency', 'in', collectSameMarkCurrencies(facts.currency))
    .executeTakeFirst();

  return row?.sequence ?? null;
}
