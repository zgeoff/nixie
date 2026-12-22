import { writeRecords } from '@heynixie/log/records';
import invariant from 'tiny-invariant';
import type { AllowedBy } from '../record/allowed-by-schema';
import { purchaseRecordedCodec } from '../record/purchase-recorded-codec';
import type { WalletContext } from '../types';

export interface SeededPurchase {
  readonly purchase: string;
  readonly item: string;
  readonly repeats: 'monthly' | 'yearly' | null;
  readonly allowedBy: AllowedBy;
  readonly status: 'paid' | 'unconfirmed';
  readonly merchant: string;

  // the fingerprint of the card that paid
  readonly card: string;

  // USD micros, or null when no exchange rate was known
  readonly chargedMicros: number | null;
}

const defaults = {
  purchase: 'pq3z8w1n5v',
  item: 'one font licence',
  repeats: null,
  allowedBy: { kind: 'rule', rule: 'allow-spending', revision: 1 },
  status: 'paid',
  merchant: 'fonts.example.com',
  card: 'fingerprint-of-a-card',
  chargedMicros: 8_980_000,
} as const satisfies SeededPurchase;

// Writes the record of a purchase that clicked submit, because no tool writes one until the wallet
// pays. Returns the sequence of the record.
export async function seedPurchase(
  context: WalletContext,
  overrides: Partial<SeededPurchase> = {},
): Promise<number> {
  const fields = { ...defaults, ...overrides };

  const [written] = await writeRecords(context.log, [
    {
      kind: purchaseRecordedCodec.kind,
      definitions: context.definitions(),
      payload: purchaseRecordedCodec.encode({
        purchase: fields.purchase,
        actionID: `action-${fields.purchase}`,
        attempt: 1,
        amountMicros: 8_000_000,
        currency: 'EUR',
        pageTotalMicros: 8_000_000,
        chargedMicros: fields.chargedMicros,
        rate: '1.09 on 2026-12-04',
        merchant: fields.merchant,
        status: fields.status,
        allowedBy: fields.allowedBy,
        card: fields.card,
        repeats: fields.repeats,
      }),
      erasable: { item: fields.item },
    },
  ]);

  invariant(written, 'the purchase record is written');

  return written.sequence;
}
