import type { Reference } from '@heynixie/events';
import type { V1Source } from '@heynixie/v1-import/extension';
import { ITEM_SUBJECT_TYPE } from '@heynixie/wallet/import';
import { z } from 'zod';

const sequence = z.union([z.int(), z.bigint()]).transform(Number);
const recordRows = z.array(z.object({ sequence, purchase: z.string() }));

// The record of a purchase, and the call, the queued action and the outcome of its payment, each say
// what was bought. So their history events name the item as copied, and a forget of it erases them.
export function buildHistoryCopies(source: V1Source): ReadonlyMap<number, readonly Reference[]> {
  const rows = recordRows.parse(
    source.all(
      `SELECT DISTINCT records.sequence AS sequence, purchase
      FROM wallet_purchases
        LEFT JOIN actions ON actions.action_id = wallet_purchases.action_id
        JOIN records ON records.sequence IN (
          record_sequence, call_sequence, queued_sequence, outcome_sequence)
          OR (records.kind = 'tool_result' AND records.parent = call_sequence)
      ORDER BY records.sequence`,
    ),
  );

  const copies = Map.groupBy(rows, (row) => row.sequence);

  return new Map(
    [...copies].map(([at, held]) => [
      at,
      held.map((row) => ({
        role: 'copies',
        target: { type: ITEM_SUBJECT_TYPE, id: row.purchase },
      })),
    ]),
  );
}
