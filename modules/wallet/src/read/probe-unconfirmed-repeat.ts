import type { WalletContext, WalletTables } from '../types';

export interface RepeatFacts {
  readonly merchant: string;
  readonly amountMicros: number;
  readonly currency: string;
}

// True while an earlier purchase from the same merchant for the same amount is unconfirmed. nixie
// can't tell whether that one charged the card, so paying again may pay twice.
export async function probeUnconfirmedRepeat(
  context: WalletContext,
  facts: RepeatFacts,
): Promise<boolean> {
  const row = await context.log.writer.db
    .$extendTables<WalletTables>()
    .selectFrom('wallet_purchases')
    .select('purchase')
    .where('status', '=', 'unconfirmed')
    .where('merchant', '=', facts.merchant)
    .where('amount_micros', '=', facts.amountMicros)
    .where('currency', '=', facts.currency)
    .executeTakeFirst();

  return row !== undefined;
}
