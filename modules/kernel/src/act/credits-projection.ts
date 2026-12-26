import type { Projection } from '../core-tier/types.ts';
import { REACH_RULED } from '../reach/constants.ts';
import { parseReachRuledClear } from '../reach/parse-reach-ruled-clear.ts';
import type { KernelTables } from '../schema/kernel-tables.ts';
import { ACTION_RULED } from './constants.ts';
import { parseActionClear } from './parse-action-clear.ts';

// When each item last decided a ruling, on an action or on a place that background work names. A
// ruling names an item by its ID and version, so a forget leaves its time.
export const CREDITS_PROJECTION: Projection<KernelTables> = {
  name: 'kernel-credits',
  version: 2,
  kinds: [ACTION_RULED, REACH_RULED],
  reset: async (db) => {
    await db.deleteFrom('kernel_credits').execute();
  },
  apply: async (db, event) => {
    const clear =
      event.kind === ACTION_RULED
        ? parseActionClear(ACTION_RULED, event.clear)
        : parseReachRuledClear(event.clear);

    const credits = clear.credits ?? [];

    if (credits.length === 0) {
      return;
    }

    await db
      .insertInto('kernel_credits')
      .values(
        credits.map((credit) => ({
          subject_type: credit.item.type,
          subject_id: credit.item.id,
          last_at_ms: event.atMs,
        })),
      )
      .onConflict((conflict) =>
        conflict.columns(['subject_type', 'subject_id']).doUpdateSet((eb) => ({
          last_at_ms: eb.fn('max', ['kernel_credits.last_at_ms', 'excluded.last_at_ms']),
        })),
      )
      .execute();
  },
  forget: () => Promise.resolve(),
};
