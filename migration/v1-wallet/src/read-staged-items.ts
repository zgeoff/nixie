import type { StagedStore } from '@heynixie/v1-import/extension';
import { z } from 'zod';
import type { V1Purchase } from './types.ts';

export interface StagedItems {
  // what each purchase bought, by its short ID
  readonly items: ReadonlyMap<string, string>;
  readonly forgottenCount: number;

  // how many v1 holds no key for, with no forget behind it
  readonly lostCount: number;

  // the v1 records that hold no item where one belongs
  readonly damaged: readonly number[];
}

const boughtPayload = z.object({ fields: z.object({ item: z.string() }) });

// v1 wrote this when the payment's own record was forgotten before the purchase was written.
const FORGOTTEN = '[forgotten]';

// What each purchase bought, from the history event of its record.
export function readStagedItems(
  target: Pick<StagedStore, 'eventIDOf' | 'read'>,
  purchases: readonly V1Purchase[],
): Promise<StagedItems> {
  return target.read(async (tx, log) => {
    const items = new Map<string, string>();

    const damaged: number[] = [];
    let forgottenCount = 0;
    let lostCount = 0;

    for (const purchase of purchases) {
      const payload = await log.readPayload(tx, target.eventIDOf(purchase.sequence));

      if (payload.kind === 'erased') {
        forgottenCount += payload.erasedAtMs === null ? 0 : 1;
        lostCount += payload.erasedAtMs === null ? 1 : 0;
        continue;
      }

      const content = payload.kind === 'present' ? payload.payload : null;
      const bought = boughtPayload.safeParse(content);

      if (!bought.success) {
        damaged.push(purchase.sequence);
      } else if (bought.data.fields.item === FORGOTTEN) {
        forgottenCount += 1;
      } else {
        items.set(purchase.purchase, bought.data.fields.item);
      }
    }

    return { items, forgottenCount, lostCount, damaged };
  });
}
