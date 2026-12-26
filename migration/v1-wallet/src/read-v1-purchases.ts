import type { V1Source } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import type { V1Purchase } from './types.ts';

const text = z.string().min(1);
const whole = z.union([z.int(), z.bigint()]).transform(Number);

const rate = z
  .string()
  .regex(/^\d+(?:\.\d+)?(?:e-?\d+)? on \d{4}-\d{2}-\d{2}$/u)
  .transform((value) => {
    const [dollars = '', date = ''] = value.split(' on ');

    return { dollars, date };
  });

const purchaseRows = z.array(
  z.object({
    purchase: text,
    action_id: text,
    record_sequence: whole,
    recorded_at: whole,
    amount_micros: whole,
    currency: text,
    page_total_micros: whole.nullable(),
    charged_micros: whole.nullable(),
    rate: rate.nullable(),
    merchant: text,
    status: z.enum(['not_charged', 'paid', 'unconfirmed']),
    allowed_by_kind: z.enum(['approval', 'lift', 'rule']),
    origin_kind: z.enum(['conversation', 'task']).nullable(),
    origin_task: text.nullable(),
    entry_id: text.nullable(),
    repeats: z.enum(['monthly', 'yearly']).nullable(),
    not_charged_at: whole.nullable(),
    cancelled_at: whole.nullable(),
  }),
);

// Every purchase that v1 made, oldest first. A card that was added again after a forget has two
// entries, and the one that v1 still holds comes first. Throws for a value that v1 never writes.
export function readV1Purchases(source: V1Source): readonly V1Purchase[] {
  const rows = purchaseRows.parse(
    source.all(
      `SELECT purchase, action_id, record_sequence, recorded_at, amount_micros, currency,
        page_total_micros, charged_micros, rate, merchant, status, allowed_by_kind, origin_kind,
        origin_task, repeats, cancelled_at,
        (SELECT entry_id FROM vault_entries WHERE kind = 'card' AND fingerprint = card
          ORDER BY state = 'forgotten', updated_sequence DESC LIMIT 1) AS entry_id,
        (SELECT min(recorded_at) FROM records WHERE kind = 'purchase.not_charged'
          AND json_extract(payload, '$.purchase') = purchase) AS not_charged_at
      FROM wallet_purchases ORDER BY recorded_at, record_sequence`,
    ),
  );

  return rows.map((row) => ({
    purchase: row.purchase,
    actionID: row.action_id,
    sequence: row.record_sequence,
    purchasedAtMs: row.recorded_at,
    amountMicros: row.amount_micros,
    currency: row.currency,
    pageTotalMicros: row.page_total_micros,
    chargedMicros: row.charged_micros,
    rate: row.rate,
    merchant: row.merchant,
    status: row.status,
    allowedBy: row.allowed_by_kind,
    thread: row.origin_kind === 'task' ? row.origin_task : row.origin_kind,
    entryID: row.entry_id,
    repeats: row.repeats,
    notChargedAtMs: row.not_charged_at,
    cancelledAtMs: row.cancelled_at,
  }));
}
