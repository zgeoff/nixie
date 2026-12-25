import type { StagedStore } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import type { V1Purchase } from './types.ts';

const boughtPayload = z.object({ fields: z.object({ item: z.string() }) });

// v1 wrote this when the payment's own record was forgotten before the purchase was written.
const FORGOTTEN = '[forgotten]';

// What each purchase bought, by its short ID, from the history event of its record. One whose event
// is erased has none.
export function readStagedItems(
  target: Pick<StagedStore, 'eventIDOf' | 'read'>,
  purchases: readonly V1Purchase[],
): Promise<ReadonlyMap<string, string>> {
  return target.read(async (tx, log) => {
    const items = new Map<string, string>();

    for (const purchase of purchases) {
      const payload = await log.readPayload(tx, target.eventIDOf(purchase.sequence));

      if (payload.kind === 'erased') {
        continue;
      }

      if (payload.kind !== 'present') {
        throw new Error(
          `the history event of v1 record ${String(purchase.sequence)} reads as ${payload.kind}`,
        );
      }

      const item = boughtPayload.parse(payload.payload).fields.item;

      if (item !== FORGOTTEN) {
        items.set(purchase.purchase, item);
      }
    }

    return items;
  });
}
